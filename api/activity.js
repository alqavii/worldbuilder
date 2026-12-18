// Writing activity: how many words went into each page, and when. Drawn as the
// "What's being worked on" timeline in Project stats.
//   GET /api/activity  -> {pages: {<page path>: [[t, words, new?], ...]}}
// Each entry is one editing round: t is when it happened (ms), words the change in the
// page's word count (negative when text was cut), and new = 1 for the round that made the page.
//
// Built from each page's version history (api/db.js keeps a version per editing round, the
// last 60) plus the live page. A page's first version counts as written on the day it was made,
// except the original seed. The result is kept in Redis: a request only re-reads the pages
// changed since the last build, and rounds older than a page's kept history are carried forward,
// so the timeline outlasts the 60-version limit.
import { cmd, pipe, lrange, isSizeError, K, HIST_MAX } from '../lib/redis.js';

const KEY = '{sb}:activity';
const FORMAT = 1;                  // bump to rebuild every page after changing how rounds are counted
const PAGE_RE = /^(pages|books\/[A-Za-z0-9_-]+\/pages)\/[A-Za-z0-9_-]+$/;
const BATCH = 4;                   // pages read per round trip (each can carry 60 versions)
const json = (body, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
});

/* Word count, matching the app's own Project stats: runs of letters in text, timelines and tables. */
const ENT = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", rsquo: '’', lsquo: '‘', mdash: '—', ndash: '–', hellip: '…' };
const decode = s => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => e[0] === '#'
  ? String.fromCodePoint(parseInt(e[1] === 'x' || e[1] === 'X' ? e.slice(2) : e.slice(1), e[1] === 'x' || e[1] === 'X' ? 16 : 10) || 32)
  : ENT[e.toLowerCase()] ?? ' ');
function words(d) {
  let text = '';
  for (const b of (d && d.blocks) || []) {
    if (b.type === 'text') text += ' ' + decode(String(b.html || '').replace(/<[^>]+>/g, ' '));
    else if (b.type === 'timeline') for (const e of b.events || []) text += ' ' + [e.date, e.title, e.note].filter(Boolean).join(' ');
    else if (b.type === 'table') {
      text += ' ' + (b.title || '');
      for (const c of b.cols || []) text += ' ' + ((c && c.name) || '');
      for (const r of b.rows || []) if (Array.isArray(r)) text += ' ' + r.join(' ');
    }
  }
  return (text.match(/[A-Za-zÀ-ÿ][A-Za-zÀ-ÿ'’\-]*/g) || []).length;
}
const parse = s => { try { return JSON.parse(s); } catch (e) { return null; } };

/* hist: the page's saved versions, newest first ("<ms>|<json>"); cur: the live page (null when deleted);
   old: what the last build had for this page. */
function rounds(hist, cur, old) {
  if (cur == null) return null;
  const vers = hist.map(e => { const i = e.indexOf('|'); return { snap: Number(e.slice(0, i)), d: parse(e.slice(i + 1)) }; })
    .filter(v => v.d && v.d.blocks).reverse();
  const page = parse(cur); if (!page) return old || null;
  // each version was replaced at its snapshot time, so its own edit time (v) falls before that
  const seq = vers.map(v => ({ d: v.d, end: v.snap })).concat({ d: page, end: Infinity });
  const w = seq.map(x => words(x.d));
  const out = [];
  const first = seq[0].d;
  const trimmed = hist.length >= HIST_MAX;
  if (!trimmed && first.by !== 'seed') out.push([Math.min(first.v || Date.now(), seq[0].end), w[0], 1]);
  for (let i = 1; i < seq.length; i++) {
    const lo = seq[i - 1].end + 1, hi = seq[i].end;           // the round between snapshot i-1 and snapshot i
    const t = Math.max(lo, Math.min(seq[i].d.v || lo, hi));
    out.push([t, w[i] - w[i - 1]]);
  }
  // rounds from before the oldest kept version come from earlier builds
  const keep = trimmed && old ? old.filter(e => e[0] <= seq[0].end) : [];
  return keep.concat(out);
}

async function build() {
  const [seqS, cacheS] = await pipe([['GET', K.seq], ['GET', KEY]]);
  const seq = Number(seqS || 0);
  let cache = parse(cacheS || '');
  if (!cache || cache.format !== FORMAT || !(cache.seq <= seq)) cache = { format: FORMAT, seq: -1, pages: {} };   // first build, new format, or the store was reset
  if (cache.seq === seq) return cache;
  const changed = ((await cmd('ZRANGEBYSCORE', K.log, '(' + cache.seq, '+inf')) || []).filter(p => PAGE_RE.test(p));
  for (let i = 0; i < changed.length; i += BATCH) {
    const part = changed.slice(i, i + BATCH);
    let res;
    try {
      res = await pipe(part.flatMap(p => [['LRANGE', K.hist(p), 0, -1], ['GET', K.doc(p)]]));
    } catch (e) {
      if (!isSizeError(e)) throw e;
      res = [];
      for (const p of part) res.push(await lrange(K.hist(p)), await cmd('GET', K.doc(p)));
    }
    part.forEach((p, j) => {
      const r = rounds(res[j * 2] || [], res[j * 2 + 1], cache.pages[p]);
      if (r && r.length) cache.pages[p] = r; else delete cache.pages[p];
    });
  }
  cache.seq = seq;
  await cmd('SET', KEY, JSON.stringify(cache));
  return cache;
}

export async function GET() {
  try {
    const c = await build();
    return json({ pages: c.pages });
  } catch (e) {
    console.error(e);
    return json({ error: 'server' }, 500);
  }
}
