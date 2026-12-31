// Shared document store for the Scrapbook (Upstash Redis).
//   GET  ?path=a/b            one document              -> {seq, exists, data}
//   GET  ?col=a               every document under a    -> {docs:[{id, data}]}
//   GET  ?since=N&watch=a,b   changes to watched docs   -> {seq, changes:[{path, exists, data}]}
//   GET  ?hist=a/b            saved versions of a doc   -> {versions:[{t, words, bytes}]}
//   GET  ?hist=a/b&t=T        one saved version         -> {t, data}
//   POST {writes:[{path, data} | {path, del:true}, ...], since?, watch?[]}
//                                                      -> {seq, changes}
// Every write keeps the previous version in the doc's history when the last
// snapshot is over 10 minutes old (always on delete, or when snap:true).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cmd, pipe, mget, lrange, isSizeError, K, HIST_MAX, HIST_GAP } from '../lib/redis.js';
import { countDocWords, countWordsInText } from '../lib/words.js';

const PATH_RE = /^[A-Za-z0-9_-]+(\/[A-Za-z0-9_-]+)*$/;
const MAP_CHUNK_RE = /^maps\/[A-Za-z0-9_-]+-(prov|terr|blend|vec|land|env|env2)-\d+$/;
const MAX_DOC = 1_000_000, MAX_WRITES = 100, CHANGES_LIMIT = 200;
const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
});
const split = p => { const i = p.lastIndexOf('/'); return [i < 0 ? '' : p.slice(0, i), p.slice(i + 1)]; };

const WRITE = `
local now, n = tonumber(ARGV[1]), tonumber(ARGV[2])
local seq = 0
for i = 0, n - 1 do
  local k, a = 3 + i * 4, 3 + i * 4
  local doc, col, hist, hat = KEYS[k], KEYS[k + 1], KEYS[k + 2], KEYS[k + 3]
  local val, path, id, snap = ARGV[a], ARGV[a + 1], ARGV[a + 2], ARGV[a + 3]
  local old = redis.call('GET', doc)
  if snap == '-1' then
    if val == '' then redis.call('DEL', hist, hat) end
  elseif old and old ~= val and (snap == '1' or val == '' or now - tonumber(redis.call('GET', hat) or '0') >= ${HIST_GAP}) then
    redis.call('LPUSH', hist, now .. '|' .. old)
    redis.call('LTRIM', hist, 0, ${HIST_MAX - 1})
    redis.call('SET', hat, now)
  end
  seq = redis.call('INCR', KEYS[1])
  if val == '' then
    redis.call('DEL', doc); redis.call('SREM', col, id)
  else
    redis.call('SET', doc, val); redis.call('SADD', col, id)
  end
  redis.call('ZADD', KEYS[2], seq, path)
end
return seq`;

const WRITE_BATCH_BYTES = 4_000_000;

async function evalWrites(writes, now) {
  const keys = [K.seq, K.log], args = [now, writes.length];
  for (const w of writes) {
    const [col, id] = split(w.path);
    keys.push(K.doc(w.path), K.col(col), K.hist(w.path), K.histAt(w.path));
    args.push(w.str, w.path, id, w.nohist ? '-1' : (w.snap ? '1' : '0'));
  }
  try {
    return Number(await cmd('EVAL', WRITE, keys.length, ...keys, ...args));
  } catch (e) {
    if (writes.length > 1 && isSizeError(e)) {
      const mid = Math.ceil(writes.length / 2);
      await evalWrites(writes.slice(0, mid), now);
      return evalWrites(writes.slice(mid), now);
    }
    throw e;
  }
}

// writes: [{path, str ('' = delete), snap}]
async function writeMany(writes) {
  if (!writes.length) return 0;
  const now = Date.now();
  let seq = 0, batch = [], bytes = WRITE.length + 256;
  for (const w of writes) {
    // JSON.stringify accounts for escaping when lib/redis.js serializes the EVAL args
    const size = Buffer.byteLength(JSON.stringify(w.str), 'utf8') + w.path.length * 6 + 128;
    if (batch.length && bytes + size > WRITE_BATCH_BYTES) {
      seq = await evalWrites(batch, now);
      batch = []; bytes = WRITE.length + 256;
    }
    batch.push(w); bytes += size;
  }
  if (batch.length) seq = await evalWrites(batch, now);
  return seq;
}

/* First visit ever: fill the main scrapbook with the Vennsa notes.
   Also exported so the JS-free /read, /llms.txt and /sitemap.xml views seed
   the store on their first request instead of showing an empty site. */
export async function seedOnce() {
  const got = await cmd('SET', K.seeded, String(Date.now()), 'NX');
  if (got !== 'OK') return null;
  try {
    const seed = JSON.parse(readFileSync(join(process.cwd(), 'seed.json'), 'utf8'));
    const v = Date.now();
    const writes = Object.entries(seed.pages).filter(([, p]) => p.blocks.length)
      .map(([id, p]) => ({ path: 'pages/' + id, str: JSON.stringify({ blocks: p.blocks, v, by: 'seed' }) }));
    const tree = {
      items: seed.items.map(x => ({ ...x, collapsed: x.depth === 0, ...(x.depth === 0 ? { section: true } : {}) })),
      v, by: 'seed'
    };
    writes.push({ path: 'meta/tree', str: JSON.stringify(tree) });
    for (let i = 0; i < writes.length; i += 20) await writeMany(writes.slice(i, i + 20));
    return tree;
  } catch (e) {
    await cmd('DEL', K.seeded).catch(() => {});   // a half-written seed is retried next visit
    throw e;
  }
}

async function changesSince(since, watchList) {
  if (!(since >= 0)) return { seq: since, changes: [] };
  const watch = new Set(watchList.filter(p => PATH_RE.test(p)));
  // one command keeps the poll cheap; the returned seq is the highest score read, so a
  // client with an old seq walks forward a page at a time instead of loading everything
  const flat = await cmd('ZRANGEBYSCORE', K.log, '(' + since, '+inf', 'WITHSCORES', 'LIMIT', 0, CHANGES_LIMIT) || [];
  let seq = since; const changed = [];
  for (let i = 0; i < flat.length; i += 2) {
    const path = flat[i], score = Number(flat[i + 1]);
    if (score > seq) seq = score;
    if (watch.has(path)) changed.push(path);
  }
  if (!changed.length) return { seq, changes: [] };
  const vals = await mget(changed.map(K.doc));
  return { seq, changes: changed.map((path, i) => vals[i] == null ? { path, exists: false } : { path, exists: true, data: JSON.parse(vals[i]) }) };
}

function words(d) {
  return countDocWords(d) + (Array.isArray(d && d.items) ? d.items.reduce((a, it) => a + countWordsInText(it && it.title), 0) : 0);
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
    if (q.has('paths')) {
      const paths = (q.get('paths') || '').split(',').filter(Boolean);
      if (!paths.length || paths.length > 100 || paths.some(p => !PATH_RE.test(p))) return json({ error: 'bad paths' }, 400);
      const seq = q.get('noseq') === '1' ? undefined : Number(await cmd('GET', K.seq) || 0);
      const vals = await mget(paths.map(K.doc));
      const docs = paths.map((path, i) => vals[i] == null ? { path, exists: false } : { path, exists: true, data: JSON.parse(vals[i]) });
      return json(seq === undefined ? { docs } : { seq, docs });
    }
    if (q.has('col')) {
      const col = q.get('col');
      if (!PATH_RE.test(col)) return json({ error: 'bad path' }, 400);
      const ids = await cmd('SMEMBERS', K.col(col)) || [];
      if (!ids.length) return json({ docs: [] });
      const vals = await mget(ids.map(id => K.doc(col + '/' + id)));
      return json({ docs: ids.map((id, i) => vals[i] == null ? null : { id, data: JSON.parse(vals[i]) }).filter(Boolean) });
    }
    if (q.has('since')) return json(await changesSince(Number(q.get('since')), (q.get('watch') || '').split(',')));
    if (q.has('hist')) {
      const path = q.get('hist');
      if (!PATH_RE.test(path)) return json({ error: 'bad path' }, 400);
      const list = (await lrange(K.hist(path))).map(e => { const i = e.indexOf('|'); return { t: Number(e.slice(0, i)), s: e.slice(i + 1) }; });
      if (q.has('t')) {
        const hit = list.find(e => e.t === Number(q.get('t')));
        return hit ? json({ t: hit.t, data: JSON.parse(hit.s) }) : json({ error: 'not found' }, 404);
      }
      return json({ versions: list.map(e => ({ t: e.t, bytes: e.s.length, words: words(JSON.parse(e.s)) })) });
    }
    return json({ error: 'missing query' }, 400);
  } catch (e) {
    console.error(e);
    return json({ error: 'server' }, 500);
  }
}

export async function POST(req) {
  try {
    const body = JSON.parse(await req.text());
    const list = Array.isArray(body.writes) ? body.writes : body.path ? [body] : [];
    if (list.length > MAX_WRITES) return json({ error: 'too many writes' }, 413);
    const writes = [];
    for (const w of list) {
      if (!w || typeof w.path !== 'string' || !PATH_RE.test(w.path)) return json({ error: 'bad path', path: w && w.path }, 400);
      const nohist = !!w.nohist || MAP_CHUNK_RE.test(w.path);
      if (w.del) { writes.push({ path: w.path, str: '', snap: !nohist, nohist }); continue; }
      if (!w.data || typeof w.data !== 'object') return json({ error: 'bad data', path: w.path }, 400);
      const str = JSON.stringify(w.data);
      if (str.length > MAX_DOC) return json({ error: 'too large', path: w.path }, 413);
      writes.push({ path: w.path, str, snap: !!w.snap, nohist });
    }
    if (writes.length) await writeMany(writes);
    const watch = Array.isArray(body.watch) ? body.watch.map(String) : [];
    return json(await changesSince(typeof body.since === 'number' ? body.since : -1, watch));
  } catch (e) {
    console.error(e);
    return json({ error: 'server' }, 500);
  }
}
