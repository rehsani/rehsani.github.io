# rehsani.github.io

Source for my personal website and blog, hosted on GitHub Pages at
**https://rehsani.github.io**.

A static site (hand-written HTML + CSS, no build step) with a landing page and a
small technical blog on hydrometeorology, machine learning, and personal
finance.

## Structure

| File | Page |
|------|------|
| `index.html` | Landing page — bio, work, and contact |
| `blog.html` | Blog index |
| `blog/urmia.html` | *An Open-Source Tool for Watching Lakes from Space* (see [lake-area-gee](https://github.com/rehsani/lake-area-gee)) |
| `blog/alphacamels.html` | *An open dataset of dynamic AlphaEarth embeddings for 671 US basins* (see [alphacamels](https://github.com/rehsani/alphacamels)) |
| `blog/timing.html` | *Does Market Timing Matter?* |
| `blog/401k.html` | *What If You Had Maxed Your 401(k) Every Year?* |
| `blog/santa-rally.html` | *Is the Santa Claus Rally Real?* |
| `blog/tax-map.html` | *What Taxes Do You Actually Pay?* |
| `blog/trip-planner.html` | *Racing the Sunset: The Tool I Built for Our Coast-to-Coast Drive* |
| `blog/agentpair.html` | *Two Agents Are Better Than One* |
| `404.html` | Page shown for missing addresses |
| `feed.xml` | RSS feed |
| `sitemap.xml` | Page list for search engines |
| `redirects/` | Forwards from the old `blog-*.html` addresses to `blog/` |
| `_config.yml` | Turns on the GitHub Pages redirect plugin |
| `tax-tool/` | US Tax Map tool — total tax by county |
| `trip-planner/` | Road Trip Planner tool |
| `css/style.css` | Site styles |
| `images/` | Figures and assets |

## Adding a post

1. Copy a recent file in `blog/` and update its title, description, canonical and share tags, byline date, structured data (`application/ld+json`), and related posts.
2. List it in `blog.html`, under "Latest posts" in `index.html`, in `feed.xml`, and in `sitemap.xml`.
3. Keep the card on `blog.html` even with the others: title up to 56 characters, summary 60 to 75 characters, and a 960x600 picture at `images/thumb-<name>.webp`. The card title can be shorter than the title of the post itself.
   The latest post at the top of `blog.html` and the posts on `index.html` get one line each: title up to 30 characters, summary up to 45. They use a 1344x756 picture at `images/home-<name>.webp`.
4. Change `lastmod` in the sitemap only for pages whose content changed.

## Local preview

It's plain static HTML — open `index.html` directly, or serve the folder:

```bash
python -m http.server 8000
# then visit http://localhost:8000
```

Pushing to `main` publishes automatically via GitHub Pages.
