# worldbuilder

vennsa + zaraya

## Layout

| Path | What it is |
|---|---|
| `index.html` | The Scrapbook web app (the whole site): tabs you can drag to reorder and nest into sections, rich text or Markdown editing, images, checklists, timelines, and tables and charts. |
| `charts.js` | Tables and charts in the Scrapbook. **Table** and **Chart** on the toolbar add a block that holds a grid of cells; its *Show as* button draws the same cells as a table, columns, bars, line, area, pie, donut, scatter, progress bars or stat cards, and you can switch at any time. Cells are read as numbers where they look like numbers (1,200 · 3.5bn · 45% · $40 · 242,495 km²); the first column gives the labels (or pick another in ⚙ settings, where you can also leave number columns out, stack them, add a totals row, swap rows and columns, and import or download CSV). Tab and Enter move between cells and add rows; each column has a menu to sort, insert, move or delete. Pasting cells from a spreadsheet or a web page table into the text makes a table, and pasting into a table fills it from that cell. Charts have hover tooltips, a legend for two or more series, colours from a fixed colour-blind-checked order, and a *Show data* table. In Markdown mode a table is a `` ```table:pie Title `` block of `\| a \| b \|` rows (a plain Markdown table works too), and the AI read routes (`/read`, `/llms.txt`) show every table as a Markdown table, noting which chart it's drawn as. |
| `seed.json`, `images/` | The Vennsa notes in Scrapbook form. The shared store is filled from `seed.json` the first time anyone opens the site. |
| `api/`, `lib/` | The shared store and backups: `api/db.js` (pages, the page tree, scrapbook list, and per-page version history in Upstash Redis), `api/upload.js` (images into Vercel Blob), `api/blob.js` (serves `/_blob/<id>`), `api/asset.js` (restores image id → URL mappings), and `api/backup.js` (hourly GitHub backup to the `data` branch, plus `api/backup-status.js` for backup health). |
| `api/activity.js`, `activity.js` | The *What's being worked on* timeline in **Project stats**: words added each day, one lane per scrapbook, each bar split into one block per page (all in the scrapbook's colour) with small gaps between pages; pick a day to list its pages, plus the most worked-on pages for 14, 30 or 90 days. `api/activity.js` works this out from each page's version history (a page's first version counts as written the day it was made) and keeps the result in Redis (`{sb}:activity`), re-reading only pages changed since the last request and keeping days older than the 60 saved versions. |
| `scripts/restore-backup.mjs` | Loads a `data` branch backup back into the shared store (and re-uploads any missing images). |
| `vennsa-map/` | The Vennsa map editor: provinces, terrain and topography, rivers, cities and labels on Vennsa's coastline, with Harper Island as an inset. It renders on the GPU (WebGL2), so it stays sharp at any zoom. Open it at `/vennsa-map/`. Like the Scrapbook, it saves to the shared store (`maps/vennsa*` documents), so everyone edits the same map and sees each other's saves within a few seconds; it also keeps a copy in the browser. **Download map file** still works as a manual backup. |
| `zaraya-map/` | The Zaraya map editor, at `/zaraya-map/`: the same editor as Vennsa's (it loads the scripts from `vennsa-map/`) with Zaraya's own settings, saved to the shared store as `maps/zaraya*` (same layout as Vennsa's `maps/vennsa*`). Zaraya's land comes from `zaraya-map/data.js`, a vector outline traced once from the reference map (19 islands) and stored as lon/lat rings, plus 310 traced mountain peaks; no picture is used or shipped. The page fills the rings into a 1092 × 1100 grid of land cells covering the reference map's bounds, 10.5°S 75°E to 4°S 81.5°E (east of the Chagos Archipelago). As traced, that is 187,544 km² at about 0.66 km per cell; the page then scales every cell up to about 0.75 km, about Zaraya's centre of mass, so Zaraya covers the dossier's 242,495 km² (93,628 sq mi, the size of the United Kingdom) and reaches roughly 11°S 74.6°E to 3.6°S 82°E. Only the real-world scale changes (areas, distances, the scale bar and Zaraya's footprint on the world map); the cells, terrain and everything drawn on the map stay the same. Cells are equal-area like Vennsa's. The first time anyone opens it, with nothing saved yet, it builds Zaraya's terrain from the traced peaks with the *Equatorial Monsoon Isles* preset (relief, erosion, climate, biomes, rivers). The build is deterministic, so every browser gets the same map, and the first editor to open it saves it for everyone. In **Generate**, *Keep Zaraya's traced mountain ranges* puts the traced ranges back whenever the relief is rebuilt. |
| `world-map/` | Every country on a real 3D globe (MapLibre), at `/world-map/`, each drawn live by its own map editor running hidden (`/vennsa-map/?render=1`, `/zaraya-map/?render=1`), so it updates as the maps are edited. **Modular:** the countries are listed once in `world-map/lands.js` (name, editor, colour, arsenal country id, capital, landmasses, optional area/centre from the notes, optional time zone); every tool reads that list, so adding a country is one entry and no tool code. `core.js` holds the map, the renderers, the shared geometry, settings, places (each country's capital and cities) and the panel framework; each tool is its own file that registers itself with `tool()`: `tools/truesize.js`, `tools/flights.js`, `tools/rings.js`, `tools/reach.js` and `forces.js`. **Panel:** a Countries list (area, a familiar country of the same size, islands and provinces, Go to buttons for each landmass, a link to its editor), the basemap and Globe/Flat switch, one row of layer chips (cities, labels, province names, borders, roads, province colours, lat/long lines, date line), then the tools. Vennsa is placed and sized exactly from the notes (mainland 291,705 km² centred at 33.27°N 179°55′E, Harper Island 1,106 km² at 23.48°N 143°53′E, `notes` in `lands.js`); Zaraya uses its editor's own placement (242,495 km²). The International Date Line (Natural Earth) bends around any country near 180° that has a time zone in `lands.js` (Vennsa, UTC+11), with its capital's local time. **True size:** add real-size copies of any country or landmass (Vennsa, Harper Island, both, Zaraya, …), each with its own colour, place list (about 50 countries, states, islands and cities to compare with), turn slider and Back home; copies are carried by a rotation of the globe, so shape and area stay exact, and the map switches to the flat map while copies are out so they grow away from the equator like the land beneath. **Flight paths:** great-circle routes and times (850 km/h + 30 min) from any country's capital or city to 17 world hubs, the other countries' capitals, and the origin country's far-off ports and islands. **Distance rings:** km or flight hours around any capital, city or picked point. **Military reach:** pick a country with forces in `arsenal.js` and see every weapon its forces carry at maximum range, from anywhere in the country, one landmass, or its capital. **Military forces** places units from `world-map/arsenal.js` (13 countries including Vennsa: about 210 aircraft, tankers, ships, submarines and missile batteries, 134 missiles and 137 real bases, plus every country's capitals, ports and bases from its map) and draws combat radius, ferry range, strike reach, every missile's range, radar coverage, a day's sailing, and the extra reach a friendly tanker gives at its orbit (drag the gold orbit handle). Selecting a unit lists what can hit it, what it can hit and its air-defence cover; aircraft can draw any of their missiles' ranges from where they are, at a set altitude, speed and target altitude (air-to-air missiles show a head-on ring and a dashed no-escape zone), and anti-ship missiles can be set to fly low the whole way. The ranges come from `world-map/flyout.js`, a physics model (ISA standard atmosphere, drag, thrust, glide, Breguet cruise, radar horizon) anchored to each missile's published range. Deployments are named scenarios (each with its own sides), with presets for today's Western Pacific and the 2036 Vennsan order of battle; preset units are placed relative to their own country's capital, ports and islands. Scenarios are kept only in the browser; **Share link** copies a link with the scenario packed into it (after `#share=`), and **Files and backups** exports or imports them. All settings are kept in the browser, and settings from before the rebuild carry over. Real-world figures are open-source approximations. |
| `manifest.webmanifest`, `sw.js`, `icons/` | Makes the whole site an installable app (Android, desktop Chrome or Edge, iPhone via Add to Home Screen): the app manifest with shortcuts to the map editor and world map, the offline service worker, and the icons (Vennsa's coastline). |
| `vennsa/` | The Vennsa notes as Markdown, converted from OneNote (source material; not deployed). |

Zaraya's OneNote section had no content yet, so there's no `zaraya/` folder.

## Reading the site with AI agents (no JavaScript)

The root page is a single-page app: its notes live in the shared store and are fetched with JavaScript, so a plain `GET /` contains almost no text. Every note is therefore also published as a server-rendered page, generated from the same live store on each request:

| Path | What it returns |
|---|---|
| `/llms.txt` | The llms.txt guide: what the site is, the read routes, and a link for every note. |
| `/llms-full.txt` | Every note in one Markdown document (one fetch, complete wiki). |
| `/read` | All notes as semantic HTML, grouped by section, with JSON-LD. |
| `/read.md` | The same index as Markdown. |
| `/read/index.json` | All notes as JSON metadata (ids, titles, sections, word counts, URLs). |
| `/read/<id>` | One note as clean HTML with breadcrumbs, next/previous links, JSON-LD and links to the other formats. `Accept: text/markdown` selects Markdown instead. |
| `/read/<id>.md` | One note as Markdown with YAML front matter and absolute links/images. |
| `/read/<id>.json` | One note as JSON: title, section, blocks, `bodyMarkdown` and `bodyHtml`. |
| `/sitemap.xml` | All readable URLs with last-modified dates and Markdown/JSON alternates. |
| `/robots.txt` | Allows all crawlers, including the major AI bots, and points at the sitemap. |

The routes are served by `api/read.js`, `api/llms.js` and `api/sitemap.js`, with the conversion and rendering shared in `lib/ai-content.js`. They seed the store on first use just like the app does, and fall back to `seed.json` when there is no Redis configuration (handy locally). Editor HTML is converted to Markdown through a tag whitelist and re-escaped on the way back to HTML, so these pages cannot carry scripts. Every scrapbook is included (Vennsa, Zaraya, Cahaya and any book added later, listed in `meta/books`), with each section titled by its book, e.g. *Zaraya › Economy*. The views are rendered from the live store on each request and cached for at most 5 minutes, so new pages and edits appear within minutes without any rebuild.

## Installing it as an app (Android)

Open https://worldbuilder-zeta.vercel.app in Chrome on the phone, then tap **⋮ → Install app** (on some phones it says **Add to Home screen → Install**). Worldbuilder then appears in the app drawer and on the home screen. It opens full screen on the Scrapbook, with no browser bar, and shows up as its own app in recent apps. Long-press the icon for shortcuts straight to the **Map editor** and the **World map**. Inside the app, links between the three pages stay in the app window, and the map editor and world map get a **Scrapbook** button to go back.

Offline: the Scrapbook, map editor and world map open from the phone's cache. Edits are saved on the device and sync when the connection is back. Images you have viewed before stay available, and so do world map tiles you have looked at.

How it updates: `sw.js` loads pages network-first (falling back to the cache when offline or after 4 seconds), so a deploy shows up on the next launch. It never touches `/api/*`. To force everyone to drop the old cached files, change `V` at the top of `sw.js`.

## Deploying (Vercel)

https://worldbuilder-zeta.vercel.app opens straight into the Scrapbook. Edits are batched: the app waits for a 2-second pause in typing (10 seconds at most while you keep typing), then sends every changed document in one request, which also brings back other people's changes. Background checks for changes run every 5 seconds while you're active, every 30 seconds after 2 idle minutes, every 2 minutes after 15 idle minutes, and stop entirely in a hidden tab. There are no accounts: anyone with the link can read and edit.

The project needs the `KV_REST_API_URL` / `KV_REST_API_TOKEN` (Upstash for Redis, `worldbuilder-kv`) and `BLOB_READ_WRITE_TOKEN` (Blob store `worldbuilder-images`) environment variables, which the Vercel integrations set. Preview deployments use the same store as production.

Pushes to `main` deploy to production (pushes to `data` do not). `.vercelignore` keeps `vennsa/` out of CLI deploys, and `/scrapbook/` and `/vennsa/` redirect to `/`. The map editor stays at `/vennsa-map/`.

To start the shared store over from `seed.json`, delete every `{sb}:*` key in the Redis database (this also deletes the map, which lives under `{sb}:doc:maps/*`). The next visit re-seeds it.

The map editor's data lives in the same store as `maps/vennsa` (the map's settings, cities, labels and rivers) plus `maps/vennsa-{prov,terr,blend,vec,land}-<n>` (the painted layers, vector features and edited coastline in 200 KB chunks) and `maps/vennsa-env-0` / `maps/vennsa-env2-0` (the elevation and climate layers as PNGs). The first time someone opens the editor and the store has no map yet, the copy saved in their browser is uploaded. After that, the store's copy wins unless a browser holds newer unsaved edits.

### Version history

Before each new round of editing (at most one snapshot every 10 minutes, last 60 kept; always saved on delete or restore), the server keeps the page's previous version. Use the clock button in the top bar or **Version history** in the page menu to preview old versions and restore one (with **Undo**, while also keeping the pre-restore version).

### GitHub backups & restoring from a backup

An hourly scheduled job (`api/backup.js`) commits a snapshot of all pages, the page tree, the map (`data/maps/`), and copies of uploaded images to the `data` branch whenever something has changed.

To enable backups, create a fine-grained GitHub token with **Contents: read and write** on `alqavii/worldbuilder`, add it to Vercel, and optionally run the first backup right away:

```sh
vercel env add GITHUB_TOKEN production
vercel schedules invoke github-backup
```

To load a backup from the `data` branch back into the site:

```sh
git worktree add ../scrapbook-data data   # or: git checkout <commit> inside that worktree
node scripts/restore-backup.mjs ../scrapbook-data https://worldbuilder-zeta.vercel.app
```

Every document in the backup overwrites the live one (keeping the live version in its page history), every image id → URL mapping is restored, and any images whose Blob URL no longer works are re-uploaded from `data/images/`.

`GET /api/backup-status` reports whether the last backup succeeded and how far behind the store it is; the app shows a warning when backups look paused.

## Reading and editing the Vennsa notes

- **Quickest:** open `vennsa/index.html` in Chrome or Edge, click **Open folder** and pick the `vennsa` folder. You can browse, search and **Edit** (Visual or Markdown); **Save** writes straight into the `.md` file.
- **Any browser:** serve the folder (`cd vennsa && python -m http.server`) and open http://localhost:8000.
- **Any editor:** the files are plain Markdown and work in VS Code, Obsidian or on GitHub.

To add a page, create a `.md` file in a section folder and add a line for it to `vennsa/sidebar.md`.
