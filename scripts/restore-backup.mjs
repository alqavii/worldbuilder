// Load a GitHub backup (a checkout of the `data` branch) back into the site's shared store.
//   git worktree add ../scrapbook-data data        # or: git checkout <commit> in that worktree
//   node scripts/restore-backup.mjs ../scrapbook-data https://worldbuilder-zeta.vercel.app
// Every document in the backup overwrites the live one (the live one is kept in its history).
// Images whose Blob URL no longer works are re-uploaded from data/images/.
import fs from 'node:fs';
import path from 'node:path';

const [dir, site = 'https://worldbuilder-zeta.vercel.app'] = process.argv.slice(2);
if (!dir) { console.error('usage: node scripts/restore-backup.mjs <data-branch checkout> [site URL]'); process.exit(1); }
const root = path.join(dir, 'data');
const walk = d => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);

const assets = JSON.parse(fs.readFileSync(path.join(root, 'assets.json'), 'utf8'));
// restore the id -> Blob URL mappings first: /_blob/<id> needs them after a Redis loss
const assetEntries = Object.entries(assets);
for (let i = 0; i < assetEntries.length; i += 200) {
  const r = await fetch(site + '/api/asset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ assets: Object.fromEntries(assetEntries.slice(i, i + 200)) }) });
  if (!r.ok) throw new Error('asset restore failed: ' + r.status + ' ' + await r.text());
}
console.log(`restored ${assetEntries.length} image mappings`);
const remap = {};
for (const [id, url] of assetEntries) {
  const ok = await fetch(url, { method: 'HEAD' }).then(r => r.ok, () => false);
  if (ok) continue;
  const file = path.join(root, 'images', url.split('/').pop());
  if (!fs.existsSync(file)) { console.warn('missing image, skipped:', id); continue; }
  const ext = path.extname(file).slice(1).replace('jpg', 'jpeg').replace('svg', 'svg+xml');
  const r = await fetch(site + '/api/upload', { method: 'POST', headers: { 'Content-Type': 'image/' + ext }, body: fs.readFileSync(file) });
  if (!r.ok) throw new Error('upload failed for ' + id + ': ' + r.status);
  remap[id] = (await r.json()).id;
  console.log('re-uploaded image', id, '->', remap[id]);
}

const docs = walk(root).filter(f => f.endsWith('.json') && !f.startsWith(path.join(root, 'images')) && path.basename(f) !== 'assets.json');
const writes = docs.map(f => {
  let text = fs.readFileSync(f, 'utf8');
  for (const [a, b] of Object.entries(remap)) text = text.split(`"asset": "${a}"`).join(`"asset": "${b}"`).split(`"asset":"${a}"`).join(`"asset":"${b}"`);
  const data = JSON.parse(text); data.v = Date.now(); data.by = 'restore';
  return { path: path.relative(root, f).split(path.sep).join('/').replace(/\.json$/, ''), data, snap: true };
});
const MAX_BATCH_BYTES = 3_000_000;
let batch = [], bytes = 16;
async function flushBatch() {
  if (!batch.length) return;
  const r = await fetch(site + '/api/db', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ writes: batch }) });
  if (!r.ok) throw new Error('restore failed: ' + r.status + ' ' + await r.text());
  batch = []; bytes = 16;
}
for (const w of writes) {
  const size = Buffer.byteLength(JSON.stringify(w), 'utf8') + 1;
  if (batch.length && (bytes + size > MAX_BATCH_BYTES || batch.length >= 20)) await flushBatch();
  batch.push(w); bytes += size;
}
await flushBatch();
console.log(`restored ${writes.length} documents to ${site}`);
