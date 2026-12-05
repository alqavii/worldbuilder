# worldbuilder

vennsa + zaraya

## Layout

| Path | What it is |
|---|---|
| `index.html` | The Scrapbook web app (the whole site): tabs you can drag to reorder and nest into sections, rich text or Markdown editing, images, checklists and timelines. |
| `seed.json`, `images/` | The Vennsa notes in Scrapbook form. The shared store is filled from `seed.json` the first time anyone opens the site. |
| `api/`, `lib/` | The shared store: `api/db.js` (pages, the page tree and the scrapbook list, in Upstash Redis), `api/upload.js` (images, into Vercel Blob) and `api/blob.js` (serves `/_blob/<id>`). |
| `vennsa-map/` | The Vennsa map editor: provinces, terrain, rivers, roads, rail, cities and labels on Vennsa's coastline, with Harper Island as an inset. Open it at `/vennsa-map/`. It saves in the browser it's opened in; use **Download map file** to move a map between devices. |
| `vennsa/` | The Vennsa notes as Markdown, converted from OneNote (source material; not deployed). |

Zaraya's OneNote section had no content yet, so there's no `zaraya/` folder.

## Deploying (Vercel)

https://worldbuilder-zeta.vercel.app opens straight into the Scrapbook. Every change is saved to the shared store about a second after you stop typing, and every open copy checks for other people's changes every few seconds (every 15 seconds after 5 idle minutes, and not at all in a hidden tab). There are no accounts: anyone with the link can read and edit.

The project needs the `KV_REST_API_URL` / `KV_REST_API_TOKEN` (Upstash for Redis, `worldbuilder-kv`) and `BLOB_READ_WRITE_TOKEN` (Blob store `worldbuilder-images`) environment variables, which the Vercel integrations set. Preview deployments use the same store as production.

Pushes to `main` deploy to production. `.vercelignore` keeps `vennsa/` out of CLI deploys, and `/scrapbook/` and `/vennsa/` redirect to `/`. The map editor stays at `/vennsa-map/`.

To start the shared store over from `seed.json`, delete every `{sb}:*` key in the Redis database. The next visit re-seeds it.

## Reading and editing the Vennsa notes

- **Quickest:** open `vennsa/index.html` in Chrome or Edge, click **Open folder** and pick the `vennsa` folder. You can browse, search and **Edit** (Visual or Markdown); **Save** writes straight into the `.md` file.
- **Any browser:** serve the folder (`cd vennsa && python -m http.server`) and open http://localhost:8000.
- **Any editor:** the files are plain Markdown and work in VS Code, Obsidian or on GitHub.

To add a page, create a `.md` file in a section folder and add a line for it to `vennsa/sidebar.md`.
