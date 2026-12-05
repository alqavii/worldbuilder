# worldbuilder

vennsa + zaraya

## Layout

| Folder | What it is |
|---|---|
| `vennsa/` | The Vennsa notes, converted from OneNote: one Markdown file per page, in a folder per section. `sidebar.md` sets the section and page order, and `index.html` is a viewer and editor for them. |
| `scrapbook/` | The Scrapbook web app: tabs you can drag to reorder and nest into sections, rich text or Markdown editing, images, checklists and timelines. On claude.ai it autosaves and syncs. `seed.json` is a one-tap import of the Vennsa notes. |
| `vennsa-map/` | The Vennsa map editor: provinces, terrain, rivers, roads, rail, cities and labels on Vennsa's coastline, with Harper Island as an inset. Areas use the official sizes. Here it saves in the browser; use **Download map file** to move a map between devices or to the claude.ai copy, which saves to your account. |
| `tools/onenote/` | The OneNote → Markdown converter (`extract.py` and `build.py`, with a patched copy of pyOneNote in `vendor/`) and `seed.mjs`, which rebuilds the scrapbook seed from `vennsa/`. |

Zaraya's OneNote section had no content yet, so there's no `zaraya/` folder.

## Deploying (Vercel)

The repo deploys as a static site with no build step: `index.html` links to `/vennsa/`, `/vennsa-map/` and `/scrapbook/`. `vercel.json` adds trailing slashes so relative paths resolve, and `.vercelignore` leaves `tools/` out of the deploy.

The Vercel copy of the Scrapbook saves to the browser it's opened in. Sync across devices only happens in the claude.ai copy, because that's where its database lives.

## Reading and editing the Vennsa notes

- **Quickest:** open `vennsa/index.html` in Chrome or Edge, click **Open folder** and pick the `vennsa` folder. You can browse, search and **Edit** (Visual or Markdown); **Save** writes straight into the `.md` file.
- **Any browser:** serve the folder (`cd vennsa && python -m http.server`) and open http://localhost:8000.
- **Any editor:** the files are plain Markdown and work in VS Code, Obsidian or on GitHub.

To add a page, create a `.md` file in a section folder and add a line for it to `vennsa/sidebar.md`.

## Re-running the converter

```bash
cd tools/onenote
python -I extract.py "path/to/Section.one" out/section.json out/img section   # once per .one file
python -I build.py out out/img ../../vennsa                                   # writes the notes site
node seed.mjs                                                                  # optional: scrapbook seed (npm i marked)
```

`build.py` replaces the target folder, so commit your edits before you re-run it.

The converter reads the revision OneNote marks as current. OneNote also keeps page-history snapshots inside the same `.one` file, and those are ignored.
