// World map of site visitors: a dot per US state, and a dot per country elsewhere.
//
// Data comes from data/visitors.json, refreshed by .github/workflows/visitor-map.yml.
// Country counts are keyed by ISO 3166-1 numeric codes so they join directly to the
// world-atlas TopoJSON feature ids; region counts carry their own [lon, lat].
// Everything (d3, topojson, the 280KB map, the counts) is
// fetched only once the widget scrolls into view, so the landing page above it
// pays nothing for this.

(function () {
  "use strict";

  var MOUNT = "#visitor-map";
  var ASSETS = {
    d3: "js/vendor/d3.v7.min.js",
    topojson: "js/vendor/topojson-client.v3.min.js",
    world: "data/world-countries-50m.json",
    visitors: "data/visitors.json",
  };
  var LAND_FILL = "#2b4252";
  var DOT_FILL = "#f2b45a";
  // Countries that data/visitors.json can break down by region, numeric code to
  // the alpha-2 key used under "regions".
  var ALPHA2_OF = { "840": "US" };

  var mount = document.querySelector(MOUNT);
  if (!mount) return;

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      var s = document.createElement("script");
      s.src = src;
      s.onload = resolve;
      s.onerror = function () { reject(new Error("Failed to load " + src)); };
      document.head.appendChild(s);
    });
  }

  function status(msg) {
    mount.innerHTML = '<p class="visitors-status">' + msg + "</p>";
  }

  // Centre of a country's largest polygon, so a dot lands on the mainland and
  // not somewhere between it and overseas territories (France, Norway, the US).
  function mainCentroid(path, feature) {
    var g = feature.geometry;
    if (g.type !== "MultiPolygon") return path.centroid(feature);
    var best = g.coordinates.reduce(function (a, b) {
      return d3.geoArea({ type: "Polygon", coordinates: b }) >
        d3.geoArea({ type: "Polygon", coordinates: a }) ? b : a;
    });
    return path.centroid({ type: "Polygon", coordinates: best });
  }

  function render(world, data) {
    var counts = data.countries || {};
    var names = data.names || {};
    var regions = data.regions || {};
    var values = Object.keys(counts).map(function (k) { return counts[k]; });

    if (!values.length) {
      status("No visits recorded yet.");
      return;
    }

    var features = topojson.feature(world, world.objects.countries).features;
    var land = topojson.feature(world, world.objects.land);
    var width = 640, height = 333;

    var svg = d3.select(mount).html("").append("svg")
      .attr("viewBox", "0 0 " + width + " " + height)
      .attr("preserveAspectRatio", "xMidYMid meet")
      .attr("class", "visitors-svg")
      .attr("role", "img")
      .attr("aria-label", "World map with a dot for each US state and each country that site visitors came from, sized by visits");

    var projection = d3.geoNaturalEarth1().fitExtent([[8, 8], [width - 8, height - 8]], { type: "Sphere" });
    var path = d3.geoPath(projection);

    svg.append("path").datum(d3.geoGraticule10()).attr("d", path)
      .attr("fill", "none").attr("stroke", "rgba(255,255,255,0.05)").attr("stroke-width", 0.6);
    // One merged land shape, so no borders or seams show between countries.
    svg.append("path").datum(land).attr("d", path).attr("fill", LAND_FILL);

    // One dot per placed region, then one per country for whatever its regions
    // do not cover (every visit outside the US, and US visits with no state).
    var dots = [];
    Object.keys(regions).forEach(function (alpha2) {
      Object.keys(regions[alpha2]).forEach(function (name) {
        var r = regions[alpha2][name];
        dots.push({ label: name, count: r.count, xy: projection(r.lonlat), alpha2: alpha2 });
      });
    });
    var placedByCountry = {};
    dots.forEach(function (d) {
      placedByCountry[d.alpha2] = (placedByCountry[d.alpha2] || 0) + d.count;
    });
    // A few ids name more than one feature (Australia's "036" also covers its
    // Indian Ocean territories), so keep only the largest feature per id; one
    // country must get one dot.
    var byId = {};
    features.forEach(function (f) {
      if (!counts[f.id]) return;
      if (!byId[f.id] || d3.geoArea(f) > d3.geoArea(byId[f.id])) byId[f.id] = f;
    });
    Object.keys(byId).forEach(function (id) {
      var f = byId[id], n = counts[id];
      var alpha2 = regions[ALPHA2_OF[f.id]] ? ALPHA2_OF[f.id] : null;
      var rest = n - (alpha2 ? placedByCountry[alpha2] || 0 : 0);
      if (rest <= 0) return;
      var label = names[f.id] || (f.properties && f.properties.name) || "";
      if (alpha2) label += " (region unknown)";
      dots.push({ label: label, count: rest, xy: mainCentroid(path, f) });
    });

    // Areas, not radii, track counts, so a sqrt scale. Small counts get a floor
    // so a single visit is still visible on a phone.
    var radius = d3.scaleSqrt()
      .domain([0, d3.max(dots, function (d) { return d.count; })])
      .range([0, 11]);
    function dotRadius(d) { return Math.max(2.2, radius(d.count)); }

    // Bigger dots are more see-through, so the map shows under them; small ones stay bright.
    var coreOpacity = d3.scaleLinear().domain([2.2, 11]).range([0.8, 0.45]).clamp(true);

    // Each dot is a core inside a soft glow, like a city light at night. The glow
    // is empty behind the core (38% = 1 / 2.6), or the two would add up to a solid disc.
    var glow = svg.append("defs").append("radialGradient").attr("id", "visitor-glow");
    glow.append("stop").attr("offset", "38%").attr("stop-color", DOT_FILL).attr("stop-opacity", 0);
    glow.append("stop").attr("offset", "38%").attr("stop-color", DOT_FILL).attr("stop-opacity", 0.3);
    glow.append("stop").attr("offset", "100%").attr("stop-color", DOT_FILL).attr("stop-opacity", 0);

    var dot = svg.append("g").selectAll("g")
      .data(dots.sort(function (a, b) { return b.count - a.count; }))
      .join("g")
      .attr("class", "visitor-dot")
      .style("--delay", function (d, i) { return (i * 0.05).toFixed(2) + "s"; });
    dot.append("circle")
      .attr("cx", function (d) { return d.xy[0]; })
      .attr("cy", function (d) { return d.xy[1]; })
      .attr("r", function (d) { return dotRadius(d) * 2.6; })
      .attr("fill", "url(#visitor-glow)");
    dot.append("circle")
      .attr("cx", function (d) { return d.xy[0]; })
      .attr("cy", function (d) { return d.xy[1]; })
      .attr("r", dotRadius)
      .attr("fill", DOT_FILL).attr("fill-opacity", function (d) { return coreOpacity(dotRadius(d)); });
    dot.append("title")
      .text(function (d) {
        return d.label + ": " + d.count + (d.count === 1 ? " visitor" : " visitors");
      });

    replayDotAnimation(dot);

    // Visits with no joinable code at all (Kosovo) have no dot but stay in the
    // caption totals.
    var total = data.total || values.reduce(function (a, b) { return a + b; }, 0);
    var nCountries = values.length + Object.keys(data.unmatched || {}).length;
    var caption = total.toLocaleString("en-US") + (total === 1 ? " visit" : " visits") +
      " from " + nCountries + (nCountries === 1 ? " country" : " countries");
    d3.select(mount).append("p").attr("class", "visitors-caption").text(caption);
    lightUpWhenSeen();
  }

  function replayDotAnimation(dot) {
    var nodes = dot.nodes();
    var lastDot = nodes[nodes.length - 1];
    if (!lastDot) return;

    lastDot.addEventListener("animationend", function (event) {
      if (event.target !== lastDot || event.animationName !== "visitor-dot-appear") return;
      window.setTimeout(function () {
        window.requestAnimationFrame(function () {
          mount.classList.remove("is-lit");
          window.requestAnimationFrame(function () {
            mount.classList.add("is-lit");
          });
        });
      }, 1800);
    });
  }

  // The map loads a little before it is on screen, so the dots wait for this.
  function lightUpWhenSeen() {
    if (!("IntersectionObserver" in window)) {
      mount.classList.add("is-lit");
      return;
    }
    var seen = new IntersectionObserver(function (entries) {
      if (!entries.some(function (e) { return e.isIntersecting; })) return;
      seen.disconnect();
      mount.classList.add("is-lit");
    }, { threshold: 0.35 });
    seen.observe(mount);
  }

  function start() {
    status("Loading map…");
    Promise.all([loadScript(ASSETS.d3), loadScript(ASSETS.topojson)])
      .then(function () {
        return Promise.all([
          fetch(ASSETS.world).then(function (r) { return r.json(); }),
          fetch(ASSETS.visitors).then(function (r) { return r.json(); }),
        ]);
      })
      .then(function (res) { render(res[0], res[1]); })
      .catch(function (err) {
        // An honest empty state beats a blank box; the old widget failed silently.
        status("Visitor map unavailable.");
        console.error("visitor-map:", err);
      });
  }

  if ("IntersectionObserver" in window) {
    var io = new IntersectionObserver(function (entries) {
      if (entries.some(function (e) { return e.isIntersecting; })) {
        io.disconnect();
        start();
      }
    }, { rootMargin: "200px" });
    io.observe(mount);
  } else {
    start();
  }
})();
