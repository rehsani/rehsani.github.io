"""Fetch visitor-by-country stats from GoatCounter and write them for the site map.

Run by .github/workflows/visitor-map.yml on a schedule. Reads the GoatCounter
`/api/v0/stats/locations` endpoint, converts ISO 3166-1 alpha-2 country codes to
the numeric codes used as feature ids by the world-atlas TopoJSON that the
browser renders, and merges the result into a committed JSON file so history
accumulates in the repo rather than depending on the provider's retention.

The counts are cumulative since DEFAULT_START. That requires care on two points,
both of which silently under-report if left at the API's defaults:

  * `start` defaults to *one week ago* server-side, so it must always be sent
    explicitly. Querying the default window and then max-merging (see
    merge_with_existing) pins the file to the busiest single week ever observed
    rather than the running total.
  * `/api/v0/stats/locations` paginates at 20 rows by default and reports a
    `more` flag; every page has to be drained or countries past the first page
    are dropped from the total.

For each country listed in REGION_CENTROIDS it also reads the per-region
breakdown (`/api/v0/stats/locations/{alpha2}`) so the map can place a dot per
region rather than shading whole countries. GoatCounter returns region names, not
codes, and today only names them for the US; other countries come back as a
single unnamed row. Named regions are placed with REGION_CENTROIDS; visits
whose region is unnamed or not in that table stay in the country total, and
the page draws that remainder at the country's centre.

The output file is the single declared artifact: data/visitors.json.
"""

import argparse
import json
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

# GoatCounter's stats endpoints default `start` to one week ago. To accumulate a
# lifetime total we ask for everything from well before the site existed; the API
# simply returns nothing for the empty stretch.
DEFAULT_START = "2020-01-01"

# Rows per request. The endpoint's own default is 20; it is paginated with
# `offset` and signals continuation with a `more` flag in the response.
PAGE_SIZE = 100

# GoatCounter's API now and then answers a valid request with HTTP 404
# {"error":"not found"} and serves the same request fine a minute or two later.
# Retry that, rate limiting, server errors and network errors before failing.
RETRY_STATUSES = {404, 429, 500, 502, 503, 504}
RETRY_WAITS = (30, 60, 120)  # seconds before the 2nd, 3rd and 4th attempt

# GoatCounter reports locations as ISO 3166-1 alpha-2, optionally with a region
# suffix ("US-CA"). The world-atlas TopoJSON keys features by ISO 3166-1
# numeric. This table bridges the two; it covers every feature in the 110m file.
ALPHA2_TO_NUMERIC = {
    "AD": "020", "AE": "784", "AF": "004", "AG": "028", "AL": "008", "AM": "051",
    "AO": "024", "AQ": "010", "AR": "032", "AT": "040", "AU": "036", "AZ": "031",
    "BA": "070", "BB": "052", "BD": "050", "BE": "056", "BF": "854", "BG": "100",
    "BH": "048", "BI": "108", "BJ": "204", "BN": "096", "BO": "068", "BR": "076",
    "BS": "044", "BT": "064", "BW": "072", "BY": "112", "BZ": "084", "CA": "124",
    "CD": "180", "CF": "140", "CG": "178", "CH": "756", "CI": "384", "CL": "152",
    "CM": "120", "CN": "156", "CO": "170", "CR": "188", "CU": "192", "CY": "196",
    "CZ": "203", "DE": "276", "DJ": "262", "DK": "208", "DO": "214", "DZ": "012",
    "EC": "218", "EE": "233", "EG": "818", "EH": "732", "ER": "232", "ES": "724",
    "ET": "231", "FI": "246", "FJ": "242", "FK": "238", "FR": "250", "GA": "266",
    "GB": "826", "GE": "268", "GH": "288", "GL": "304", "GM": "270", "GN": "324",
    "GQ": "226", "GR": "300", "GT": "320", "GW": "624", "GY": "328", "HK": "344",
    "HN": "340", "HR": "191", "HT": "332", "HU": "348", "ID": "360", "IE": "372",
    "IL": "376", "IN": "356", "IQ": "368", "IR": "364", "IS": "352", "IT": "380",
    "JM": "388", "JO": "400", "JP": "392", "KE": "404", "KG": "417", "KH": "116",
    "KP": "408", "KR": "410", "KW": "414", "KZ": "398", "LA": "418", "LB": "422",
    "LK": "144", "LR": "430", "LS": "426", "LT": "440", "LU": "442", "LV": "428",
    "LY": "434", "MA": "504", "MD": "498", "ME": "499", "MG": "450", "MK": "807",
    "ML": "466", "MM": "104", "MN": "496", "MO": "446", "MR": "478", "MT": "470",
    "MU": "480", "MW": "454", "MX": "484", "MY": "458", "MZ": "508", "NA": "516",
    "NC": "540", "NE": "562", "NG": "566", "NI": "558", "NL": "528", "NO": "578",
    "NP": "524", "NZ": "554", "OM": "512", "PA": "591", "PE": "604", "PG": "598",
    "PH": "608", "PK": "586", "PL": "616", "PR": "630", "PS": "275", "PT": "620",
    "PY": "600", "QA": "634", "RO": "642", "RS": "688", "RU": "643", "RW": "646",
    "SA": "682", "SB": "090", "SD": "729", "SE": "752", "SG": "702", "SI": "705",
    "SK": "703", "SL": "694", "SN": "686", "SO": "706", "SR": "740", "SS": "728",
    "SV": "222", "SY": "760", "SZ": "748", "TD": "148", "TF": "260", "TG": "768",
    "TH": "764", "TJ": "762", "TL": "626", "TM": "795", "TN": "788", "TR": "792",
    "TT": "780", "TW": "158", "TZ": "834", "UA": "804", "UG": "800", "US": "840",
    "UY": "858", "UZ": "860", "VE": "862", "VN": "704", "VU": "548",
    "YE": "887", "ZA": "710", "ZM": "894", "ZW": "716",
}
# Deliberately absent: XK (Kosovo). It has no ISO numeric code and the world-atlas
# feature for it carries a null id, so it could never be joined; it is reported
# under "unmatched" instead of being silently dropped.

# Approximate geographic centre [lon, lat] of each region GoatCounter names,
# keyed by country alpha-2, then by the region name exactly as the API returns it.
# A region missing from this table is not lost: its visits stay in the country
# total and are drawn at the country's centre.
REGION_CENTROIDS = {
    "US": {
        "Alabama": [-86.8, 32.8], "Alaska": [-152.3, 64.2], "Arizona": [-111.7, 34.3],
        "Arkansas": [-92.4, 34.9], "California": [-119.4, 37.2], "Colorado": [-105.5, 39.0],
        "Connecticut": [-72.7, 41.6], "Delaware": [-75.5, 39.0],
        "District of Columbia": [-77.0, 38.9], "Florida": [-81.7, 28.6],
        "Georgia": [-83.4, 32.7], "Hawaii": [-157.5, 20.8], "Idaho": [-114.6, 44.4],
        "Illinois": [-89.2, 40.0], "Indiana": [-86.3, 39.9], "Iowa": [-93.5, 42.1],
        "Kansas": [-98.4, 38.5], "Kentucky": [-85.3, 37.5], "Louisiana": [-91.9, 31.1],
        "Maine": [-69.2, 45.4], "Maryland": [-76.8, 39.0], "Massachusetts": [-71.8, 42.3],
        "Michigan": [-84.7, 43.7], "Minnesota": [-94.3, 46.3], "Mississippi": [-89.7, 32.7],
        "Missouri": [-92.5, 38.4], "Montana": [-109.6, 47.0], "Nebraska": [-99.8, 41.5],
        "Nevada": [-116.6, 39.3], "New Hampshire": [-71.6, 43.7], "New Jersey": [-74.7, 40.2],
        "New Mexico": [-106.1, 34.4], "New York": [-75.5, 42.9],
        "North Carolina": [-79.4, 35.6], "North Dakota": [-100.5, 47.5], "Ohio": [-82.8, 40.3],
        "Oklahoma": [-97.5, 35.6], "Oregon": [-120.6, 43.9], "Pennsylvania": [-77.8, 40.9],
        "Rhode Island": [-71.5, 41.7], "South Carolina": [-80.9, 33.9],
        "South Dakota": [-100.2, 44.4], "Tennessee": [-86.4, 35.9], "Texas": [-99.3, 31.5],
        "Utah": [-111.7, 39.3], "Vermont": [-72.7, 44.1], "Virginia": [-78.8, 37.5],
        "Washington": [-120.5, 47.4], "West Virginia": [-80.6, 38.6],
        "Wisconsin": [-89.8, 44.6], "Wyoming": [-107.6, 43.0],
    },
}

# Pause between per-country region requests, to stay well clear of rate limits.
REGION_REQUEST_GAP = 0.5  # seconds


def parse_args():
    """Command-line interface."""
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--site", required=True,
                   help="GoatCounter site code, i.e. the SITE in https://SITE.goatcounter.com")
    p.add_argument("--token", required=True,
                   help="GoatCounter API token (pass via env, never hardcode)")
    p.add_argument("--out", type=Path, default=Path("data/visitors.json"),
                   help="Output JSON path (default: data/visitors.json)")
    p.add_argument("--start", default=DEFAULT_START,
                   help="Start date YYYY-MM-DD for the cumulative window "
                        "(default: %(default)s). Passing an empty string falls back to "
                        "the API's own default of one week ago, which is not cumulative.")
    p.add_argument("--timeout", type=int, default=30,
                   help="HTTP timeout in seconds (default: 30)")
    return p.parse_args()


def fetch_page(site, token, start, timeout, offset, alpha2=None):
    """Return one page of the locations endpoint as the decoded response dict.

    Args:
        site: GoatCounter site code (the SITE in https://SITE.goatcounter.com).
        token: API token with "Read statistics" permission.
        start: Start date YYYY-MM-DD, sent explicitly so the window is the whole
            history rather than the API's default of one week ago.
        timeout: HTTP timeout in seconds.
        offset: Row offset for pagination; 0 for the first page.
        alpha2: A country's alpha-2 code to get its per-region breakdown, or
            None for the per-country list.
    """
    params = {"limit": str(PAGE_SIZE)}
    if start:
        params["start"] = start
    if offset:
        params["offset"] = str(offset)
    path = "locations" + (f"/{urllib.parse.quote(alpha2)}" if alpha2 else "")
    url = (f"https://{site}.goatcounter.com/api/v0/stats/{path}"
           f"?{urllib.parse.urlencode(params)}")
    req = urllib.request.Request(url, headers={
        "Authorization": f"Bearer {token}",
        "Content-Type": "application/json",
    })
    for attempt, wait in enumerate((*RETRY_WAITS, None), start=1):
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                return json.load(resp)
        except urllib.error.HTTPError as e:
            problem = f"GoatCounter API returned HTTP {e.code}: {e.read().decode(errors='replace')[:300]}"
            retry = e.code in RETRY_STATUSES
        except urllib.error.URLError as e:
            problem = f"Could not reach the GoatCounter API: {e.reason}"
            retry = True
        # Fail loudly: a silent empty result would quietly blank the map.
        if not retry or wait is None:
            sys.exit(problem)
        print(f"Attempt {attempt} failed ({problem}); retrying in {wait} s.", file=sys.stderr)
        time.sleep(wait)


def fetch_locations(site, token, start, timeout, alpha2=None):
    """Return all location stats as a list of {id, name, count} dicts.

    Walks every page the endpoint offers. The response's `more` flag marks a
    truncated result; stopping at the first page would drop countries past the
    page size and under-report the total.

    Args:
        site: GoatCounter site code.
        token: API token with "Read statistics" permission.
        start: Start date YYYY-MM-DD for the cumulative window.
        timeout: HTTP timeout in seconds.
        alpha2: A country's alpha-2 code for its per-region rows (these carry a
            name and count but no id), or None for the per-country list.
    """
    rows, offset = [], 0
    while True:
        payload = fetch_page(site, token, start, timeout, offset, alpha2)
        stats = payload.get("stats")
        if stats is None:
            sys.exit(f"Unexpected API response, no 'stats' key. Got keys: {list(payload)}")
        rows.extend(stats)
        # Guard the `more` flag with a non-empty page: a truthy `more` alongside
        # zero rows would otherwise spin forever.
        if not payload.get("more") or not stats:
            return rows
        offset += len(stats)


def to_country_counts(stats):
    """Fold location rows into {numeric_code: count}, plus names and any unmatched ids.

    GoatCounter ids are alpha-2, sometimes with a region suffix ("US-CA"), so
    counts are summed per country. Unrecognised ids are returned rather than
    dropped, so a schema change on their side shows up instead of silently
    shrinking the map.
    """
    counts, names, unmatched = {}, {}, {}
    for row in stats:
        raw = (row.get("id") or "").strip()
        count = int(row.get("count") or 0)
        if not raw or count <= 0:
            continue
        alpha2 = raw.split("-")[0].upper()
        numeric = ALPHA2_TO_NUMERIC.get(alpha2)
        if numeric is None:
            unmatched[alpha2] = unmatched.get(alpha2, 0) + count
            # Keep the display name so the page can label it properly.
            names.setdefault(alpha2, (row.get("name") or alpha2).split(",")[0].strip())
            continue
        counts[numeric] = counts.get(numeric, 0) + count
        # Keep the first display name seen; region rows carry the same country.
        names.setdefault(numeric, (row.get("name") or alpha2).split(",")[0].strip())
    return counts, names, unmatched


def fetch_regions(site, token, start, timeout, stats):
    """Return {alpha2: {region name: {"count", "lonlat"}}} for countries with known regions.

    Only countries that have visits and an entry in REGION_CENTROIDS are asked
    for, which keeps the number of API calls small. Region names missing from
    the table (including GoatCounter's unnamed "unknown region" row) are left
    out; their visits stay in the country total.

    Args:
        site: GoatCounter site code.
        token: API token with "Read statistics" permission.
        start: Start date YYYY-MM-DD for the cumulative window.
        timeout: HTTP timeout in seconds.
        stats: The per-country rows from fetch_locations.
    """
    present = {(row.get("id") or "").split("-")[0].upper() for row in stats}
    regions = {}
    for alpha2 in sorted(present & REGION_CENTROIDS.keys()):
        time.sleep(REGION_REQUEST_GAP)
        table = REGION_CENTROIDS[alpha2]
        placed, unknown = {}, set()
        for row in fetch_locations(site, token, start, timeout, alpha2):
            name = (row.get("name") or "").strip()
            count = int(row.get("count") or 0)
            if count <= 0:
                continue
            if name not in table:
                if name:
                    unknown.add(name)
                continue
            entry = placed.setdefault(name, {"count": 0, "lonlat": table[name]})
            entry["count"] += count
        if unknown:
            print(f"WARNING: no centroid for {alpha2} region(s): {sorted(unknown)}",
                  file=sys.stderr)
        if placed:
            regions[alpha2] = placed
    return regions


def merge_regions(path, regions):
    """Take the per-region maximum against previously committed region counts.

    The same floor as merge_with_existing, applied per (country, region), so a
    region's count never shrinks when GoatCounter ages data out.

    Args:
        path: Existing output JSON to merge against; missing is fine.
        regions: Freshly fetched output of fetch_regions.
    """
    try:
        prev = json.loads(path.read_text()).get("regions") or {}
    except (FileNotFoundError, json.JSONDecodeError, OSError):
        prev = {}
    merged = {}
    for alpha2 in sorted(prev.keys() | regions.keys()):
        old, new = prev.get(alpha2) or {}, regions.get(alpha2) or {}
        out = {}
        for name in sorted(old.keys() | new.keys()):
            count = max((old.get(name) or {}).get("count", 0),
                        (new.get(name) or {}).get("count", 0))
            lonlat = (new.get(name) or old.get(name))["lonlat"]
            out[name] = {"count": count, "lonlat": lonlat}
        merged[alpha2] = out
    return merged


def merge_with_existing(path, counts, names):
    """Take the per-country maximum against any previously committed totals.

    With `start` pinned to DEFAULT_START the fetched counts are already
    cumulative, so this is purely a floor against GoatCounter aging data out:
    it keeps the larger of the stored and freshly fetched count so the file
    never shrinks when history expires upstream.

    This only behaves as a floor because the fetched value is a running total.
    Against a rolling window it would instead freeze the file at the busiest
    window ever seen, which is what it did before `start` was sent explicitly.

    Args:
        path: Existing output JSON to merge against; missing is fine.
        counts: Freshly fetched {numeric_code: count}.
        names: Freshly fetched {numeric_code: display name}.
    """
    if not path.exists():
        return counts, names
    try:
        prev = json.loads(path.read_text())
    except (json.JSONDecodeError, OSError):
        return counts, names
    merged = dict(prev.get("countries") or {})
    merged_names = dict(prev.get("names") or {})
    for code, count in counts.items():
        merged[code] = max(count, merged.get(code, 0))
    merged_names.update(names)
    return merged, merged_names


def main():
    """Fetch, transform, merge, and write the visitor-country JSON."""
    args = parse_args()
    stats = fetch_locations(args.site, args.token, args.start, args.timeout)
    print(f"Fetched {len(stats)} location row(s) since {args.start or 'one week ago (API default)'}")
    counts, names, unmatched = to_country_counts(stats)
    if unmatched:
        print(f"WARNING: {len(unmatched)} unrecognised location id(s): {unmatched}",
              file=sys.stderr)

    regions = merge_regions(
        args.out, fetch_regions(args.site, args.token, args.start, args.timeout, stats))
    counts, names = merge_with_existing(args.out, counts, names)
    doc = {
        "updated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "total": sum(counts.values()) + sum(unmatched.values()),
        "countries": dict(sorted(counts.items())),
        "names": dict(sorted(names.items())),
        # Locations with no joinable map feature (e.g. Kosovo). Kept so the page
        # can still account for them rather than under-reporting the total.
        "unmatched": dict(sorted(unmatched.items())),
        # Per-region counts with map positions, keyed by country alpha-2. Each
        # country's region counts can sum to less than its total; the page draws
        # the remainder at the country's centre.
        "regions": regions,
    }
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(doc, indent=2) + "\n")
    n_regions = sum(len(r) for r in regions.values())
    print(f"Wrote {args.out}: {doc['total']} visitors across {len(counts)} countries"
          f" and {n_regions} region(s)")


if __name__ == "__main__":
    main()
