// Shared document store for the Scrapbook.
//   GET  ?path=a/b            one document            -> {seq, exists, data}
//   GET  ?col=a               every document under a  -> {docs:[{id, data}]}
//   GET  ?since=N&watch=a,b   changes to watched docs -> {seq, changes:[{path, exists, data}]}
//   POST {path, data} | {path, del:true}             -> {seq}
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cmd, pipe, K } from '../lib/redis.js';

const PATH_RE = /^[A-Za-z0-9_-]+(\/[A-Za-z0-9_-]+)*$/;
const MAX = 1_000_000;
const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
});
const split = p => { const i = p.lastIndexOf('/'); return [i < 0 ? '' : p.slice(0, i), p.slice(i + 1)]; };

const WRITE = `
local seq = redis.call('INCR', KEYS[1])
if ARGV[1] == '' then
  redis.call('DEL', KEYS[3]); redis.call('SREM', KEYS[4], ARGV[3])
else
  redis.call('SET', KEYS[3], ARGV[1]); redis.call('SADD', KEYS[4], ARGV[3])
end
redis.call('ZADD', KEYS[2], seq, ARGV[2])
return seq`;

async function write(path, str) {
  const [col, id] = split(path);
  return cmd('EVAL', WRITE, 4, K.seq, K.log, K.doc(path), K.col(col), str, path, id);
}

/* First visit ever: fill the main scrapbook with the Vennsa notes. */
async function seedOnce() {
  const got = await cmd('SET', K.seeded, String(Date.now()), 'NX');
  if (got !== 'OK') return null;
  const seed = JSON.parse(readFileSync(join(process.cwd(), 'seed.json'), 'utf8'));
  const v = Date.now();
  for (const [id, p] of Object.entries(seed.pages)) {
    if (p.blocks.length) await write('pages/' + id, JSON.stringify({ blocks: p.blocks, v, by: 'seed' }));
  }
  const tree = {
    items: seed.items.map(x => ({ ...x, collapsed: x.depth === 0, ...(x.depth === 0 ? { section: true } : {}) })),
    v, by: 'seed'
  };
  await write('meta/tree', JSON.stringify(tree));
  return tree;
}

export async function GET(req) {
  try {
    const q = new URL(req.url).searchParams;
    if (q.has('path')) {
      const path = q.get('path');
      if (!PATH_RE.test(path)) return json({ error: 'bad path' }, 400);
      // read the counter first: any write after it will show up when polling since it
      let [seq, s] = await pipe([['GET', K.seq], ['GET', K.doc(path)]]);
      seq = Number(seq || 0);
      if (s == null && path === 'meta/tree') { const t = await seedOnce(); if (t) s = JSON.stringify(t); }
      return json(s == null ? { seq, exists: false } : { seq, exists: true, data: JSON.parse(s) });
    }
    if (q.has('col')) {
      const col = q.get('col');
      if (!PATH_RE.test(col)) return json({ error: 'bad path' }, 400);
      const ids = await cmd('SMEMBERS', K.col(col)) || [];
      if (!ids.length) return json({ docs: [] });
      const vals = await cmd('MGET', ...ids.map(id => K.doc(col + '/' + id)));
      return json({ docs: ids.map((id, i) => vals[i] == null ? null : { id, data: JSON.parse(vals[i]) }).filter(Boolean) });
    }
    if (q.has('since')) {
      const since = Number(q.get('since'));
      const seq = Number(await cmd('GET', K.seq) || 0);
      if (!(since >= 0) || seq <= since) return json({ seq, changes: [] });
      const watch = new Set((q.get('watch') || '').split(',').filter(p => PATH_RE.test(p)));
      const changed = (await cmd('ZRANGEBYSCORE', K.log, '(' + since, seq) || []).filter(p => watch.has(p));
      if (!changed.length) return json({ seq, changes: [] });
      const vals = await cmd('MGET', ...changed.map(K.doc));
      return json({ seq, changes: changed.map((path, i) => vals[i] == null ? { path, exists: false } : { path, exists: true, data: JSON.parse(vals[i]) }) });
    }
    return json({ error: 'missing query' }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: 'server' }, 500);
  }
}

export async function POST(req) {
  try {
    const text = await req.text();
    if (text.length > MAX) return json({ error: 'too large' }, 413);
    const body = JSON.parse(text);
    if (!body || typeof body.path !== 'string' || !PATH_RE.test(body.path)) return json({ error: 'bad path' }, 400);
    if (body.del) return json({ seq: await write(body.path, '') });
    if (!body.data || typeof body.data !== 'object') return json({ error: 'bad data' }, 400);
    return json({ seq: await write(body.path, JSON.stringify(body.data)) });
  } catch (e) {
    console.error(e);
    return json({ error: 'server' }, 500);
  }
}
