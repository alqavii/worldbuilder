# Scrapbook backups

This branch is written by the site's hourly backup job (`api/backup.js` on `main`).
Each commit is a full snapshot of the shared store, so the branch history is the version history.

- `data/meta/tree.json`, `data/pages/<id>.json`: the main (Vennsa) scrapbook
- `data/meta/books.json`, `data/books/<id>.json`, `data/books/<id>/pages/<page>.json`: the scrapbook list and the other scrapbooks
- `data/maps/`: the Vennsa and Zaraya maps (`vennsa.json`, `zaraya.json`, plus their layer chunks)
- `data/assets.json` and `data/images/`: uploaded images

To load a snapshot back into the site, see "Restoring from a backup" in the README on `main`.
