// Hourly backup of the shared store to GitHub (a private, scheduler-only function).
// Commits to the `data` branch only when something changed since the last backup:
//   data/<doc path>.json   every page, page tree and scrapbook list
//   data/assets.json       uploaded image id -> Blob URL
//   data/images/<file>     a copy of every uploaded image
// Needs GITHUB_TOKEN: a fine-grained token with Contents read/write on this repo.
import { createHash } from 'node:crypto';
import { handleSchedule } from '@vercel/schedules';
import { cmd, K, scanKeys } from '../lib/redis.js';

const REPO = process.env.GITHUB_REPO || (process.env.VERCEL_GIT_REPO_OWNER && process.env.VERCEL_GIT_REPO_SLUG
  ? process.env.VERCEL_GIT_REPO_OWNER + '/' + process.env.VERCEL_GIT_REPO_SLUG : '');
const BRANCH = process.env.GITHUB_BACKUP_BRANCH || 'data';

async function gh(path, { method = 'GET', body, allow404 } = {}) {
  const r = await fetch('https://api.github.com/repos/' + REPO + path, {
    method,
    headers: {
      Authorization: 'Bearer ' + process.env.GITHUB_TOKEN,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'scrapbook-backup',
      ...(body ? { 'Content-Type': 'application/json' } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  });
  if (allow404 && r.status === 404) return null;
  if (!r.ok) throw new Error(`GitHub ${method} ${path}: ${r.status} ${(await r.text()).slice(0, 300)}`);
  return r.json();
}
const gitSha = buf => createHash('sha1').update(`blob ${buf.length}\0`).update(buf).digest('hex');
const text = s => Buffer.from(s.endsWith('\n') ? s : s + '\n');

async function mget(keys) {
  const out = [];
  for (let i = 0; i < keys.length; i += 100) out.push(...await cmd('MGET', ...keys.slice(i, i + 100)));
  return out;
}

const README = `# Scrapbook backups

This branch is written by the site's hourly backup job (\`api/backup.js\` on \`main\`).
Each commit is a full snapshot of the shared store, so the branch history is the version history.

- \`data/meta/tree.json\`, \`data/pages/<id>.json\`: the main (Vennsa) scrapbook
- \`data/meta/books.json\`, \`data/books/<id>.json\`, \`data/books/<id>/pages/<page>.json\`: the scrapbook list and the other scrapbooks
- \`data/assets.json\` and \`data/images/\`: uploaded images

To load a snapshot back into the site, see "Restoring from a backup" in the README on \`main\`.
`;

async function runBackup({ force = false } = {}) {
  if (!process.env.GITHUB_TOKEN) return { skipped: 'GITHUB_TOKEN is not set' };
  if (!REPO) return { skipped: 'no repository (set GITHUB_REPO=owner/name)' };
  const [seq, last] = await Promise.all([cmd('GET', K.seq), cmd('GET', K.ghSeq)]);
  if (!force && String(seq || 0) === String(last || '')) return { skipped: 'no changes since the last backup' };

  const files = new Map([['README.md', text(README)]]);
  const docKeys = (await scanKeys('{sb}:doc:*')).sort();
  (await mget(docKeys)).forEach((v, i) => {
    if (v != null) files.set('data/' + docKeys[i].slice('{sb}:doc:'.length) + '.json', text(JSON.stringify(JSON.parse(v), null, 1)));
  });
  const assetKeys = (await scanKeys('{sb}:asset:*')).sort();
  const assets = {};
  (await mget(assetKeys)).forEach((v, i) => { if (v) assets[assetKeys[i].slice('{sb}:asset:'.length)] = v; });
  files.set('data/assets.json', text(JSON.stringify(assets, null, 1)));

  const ref = await gh(`/git/ref/heads/${BRANCH}`, { allow404: true });
  let parent = null, baseTree = null;
  const existing = new Map();
  if (ref) {
    parent = ref.object.sha;
    baseTree = (await gh(`/git/commits/${parent}`)).tree.sha;
    for (const e of (await gh(`/git/trees/${baseTree}?recursive=1`)).tree) if (e.type === 'blob') existing.set(e.path, e.sha);
  }
  for (const url of Object.values(assets)) {
    const name = 'data/images/' + url.split('/').pop();
    if (existing.has(name)) continue;
    const r = await fetch(url);
    if (r.ok) files.set(name, Buffer.from(await r.arrayBuffer()));
  }

  const tree = [];
  for (const [path, buf] of files) {
    if (existing.get(path) === gitSha(buf)) continue;
    const b = await gh('/git/blobs', { method: 'POST', body: { content: buf.toString('base64'), encoding: 'base64' } });
    tree.push({ path, mode: '100644', type: 'blob', sha: b.sha });
  }
  // documents deleted since the last backup (image copies are kept)
  for (const path of existing.keys()) {
    if (path.startsWith('data/') && !path.startsWith('data/images/') && !files.has(path)) tree.push({ path, mode: '100644', type: 'blob', sha: null });
  }
  if (!tree.length) { await cmd('SET', K.ghSeq, String(seq || 0)); return { skipped: 'store matches the last backup' }; }

  const t = await gh('/git/trees', { method: 'POST', body: baseTree ? { base_tree: baseTree, tree } : { tree } });
  const when = new Date().toISOString().slice(0, 16).replace('T', ' ');
  const commit = await gh('/git/commits', { method: 'POST', body: { message: `Backup ${when} UTC: ${tree.length} file${tree.length === 1 ? '' : 's'} changed`, tree: t.sha, parents: parent ? [parent] : [] } });
  if (ref) await gh(`/git/refs/heads/${BRANCH}`, { method: 'PATCH', body: { sha: commit.sha } });
  else await gh('/git/refs', { method: 'POST', body: { ref: 'refs/heads/' + BRANCH, sha: commit.sha } });
  await cmd('SET', K.ghSeq, String(seq || 0));
  return { commit: commit.sha, files: tree.length };
}

// Every run records its outcome so a stopped backup is visible instead of silent.
export async function backup(opts) {
  const started = Date.now();
  try {
    const r = await runBackup(opts);
    const ok = !r.skipped || r.skipped === 'no changes since the last backup' || r.skipped === 'store matches the last backup';
    await cmd('SET', K.backup, JSON.stringify({ at: Date.now(), ok, ms: Date.now() - started, skipped: r.skipped || null, commit: r.commit || null, files: r.files || 0 })).catch(() => {});
    return r;
  } catch (e) {
    await cmd('SET', K.backup, JSON.stringify({ at: Date.now(), ok: false, ms: Date.now() - started, error: String(e && e.message || e).slice(0, 300) })).catch(() => {});
    throw e;
  }
}

// GET /api/backup -> how far behind the GitHub snapshot is (used by the app to warn).
export async function GET() {
  try {
    const [seq, bseq, raw] = await Promise.all([cmd('GET', K.seq), cmd('GET', K.ghSeq), cmd('GET', K.backup)]);
    let last = null; try { last = raw ? JSON.parse(raw) : null; } catch (e) {}
    const pending = String(seq || 0) !== String(bseq || '');
    const age = last && last.at ? Date.now() - last.at : null;
    const healthy = !last ? true : !!last.ok && (!pending || age < 2 * 3600 * 1000);
    return Response.json({ seq: Number(seq || 0), backupSeq: Number(bseq || 0), pending, last, age, healthy });
  } catch (e) {
    console.error(e);
    return Response.json({ healthy: false, error: 'backup status unavailable' }, { status: 500 });
  }
}

export const POST = handleSchedule(async meta => {
  const r = await backup();
  console.log('backup', meta.executionId, JSON.stringify(r));
});
