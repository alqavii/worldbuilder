// Server-rendered, AI-friendly views of the shared Scrapbook store.
//
// The interactive app (index.html) is a single-page app: its notes are fetched
// from Redis with JavaScript, so a plain HTTP GET of "/" sees no content.
// Everything in this module turns the same store into static HTML, Markdown,
// JSON and XML that crawlers and agents can read without executing a script.
//
// Only whitelisted tags from the editor survive the HTML -> Markdown step, and
// the Markdown -> HTML step escapes all text, so editor content cannot inject
// scripts into these views.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cmd, mget, K } from './redis.js';
import { countDocWords } from './words.js';
import { seedOnce } from '../api/db.js';

const BASE = 'https://worldbuilder-zeta.vercel.app';
const SITE_NAME = 'Worldbuilder';
const DESC = 'The Worldbuilder Scrapbook: notes on fictional countries — the Republic of Vennsa, the Constitutional Sultanate of Zaraya and more — covering government, history, economy, military, culture, cities and maps.';
const PATH_RE = /^[A-Za-z0-9_-]+(\/[A-Za-z0-9_-]+)*$/;
const CACHE = 'public, max-age=0, s-maxage=300, stale-while-revalidate=86400';

export const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;')
  .replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const xesc = s => esc(s).replace(/"/g, '&quot;');

export function originOf(req) {
  const h = req.headers || {};
  const host = h.get ? (h.get('x-forwarded-host') || h.get('host')) : (h['x-forwarded-host'] || h.host);
  if (!host) return BASE;
  const proto = h.get ? (h.get('x-forwarded-proto') || 'https') : (h['x-forwarded-proto'] || 'https');
  return String(proto).split(',')[0].trim() + '://' + String(host).split(',')[0].trim();
}

/* ------------------------------------------------------------------ store */

let seedCache;
function seedFile() {
  if (!seedCache) seedCache = JSON.parse(readFileSync(join(process.cwd(), 'seed.json'), 'utf8'));
  return seedCache;
}
async function safeCmd(...args) {
  // With no KV env (local preview / tests) the committed seed is the source.
  if (!process.env.KV_REST_API_URL || !process.env.KV_REST_API_TOKEN) return null;
  return cmd(...args);
}

// Every scrapbook is included: "main" (Vennsa) keeps its original paths (meta/tree, pages/<id>), the others
// live under books/<id> and books/<id>/pages/<id>, listed in meta/books. Rendered on each request (cached
// for at most 5 minutes), so new books, pages and edits show up on their own.
export async function loadContent(origin = BASE) {
  let treeRaw = await safeCmd('GET', K.doc('meta/tree'));
  if (treeRaw == null) {
    const seeded = await seedOnce().catch(() => null);
    if (seeded) treeRaw = JSON.stringify(seeded);
  }
  let books, docs = {}, treeUpdated = 0;
  if (treeRaw != null) {
    const booksRaw = await cmd('GET', K.doc('meta/books'));
    let list = [];
    try { list = (JSON.parse(booksRaw || '{}').list || []).filter(b => b && PATH_RE.test(String(b.id || ''))); } catch (e) { list = []; }
    if (!list.some(b => b.id === 'main')) list.unshift({ id: 'main', name: 'Vennsa' });
    const others = list.filter(b => b.id !== 'main');
    const trees = others.length ? await mget(others.map(b => K.doc('books/' + b.id))) : [];
    const raw = { main: treeRaw };
    others.forEach((b, i) => { raw[b.id] = trees[i]; });
    books = list.map(b => {
      let tree = {};
      try { tree = JSON.parse(raw[b.id] || '{}'); } catch (e) { tree = {}; }
      treeUpdated = Math.max(treeUpdated, Number(tree.v) || 0);
      const items = (Array.isArray(tree.items) ? tree.items : []).filter(x => x && PATH_RE.test(String(x.id || '')));
      return { id: b.id, name: String(b.name || b.id), items, pagePath: id => b.id === 'main' ? 'pages/' + id : 'books/' + b.id + '/pages/' + id };
    });
    const paths = books.flatMap(b => b.items.map(x => b.pagePath(String(x.id))));
    const vals = paths.length ? await mget(paths.map(p => K.doc(p))) : [];
    paths.forEach((p, i) => { if (vals[i] != null) docs[p] = JSON.parse(vals[i]); });
  } else {
    const s = seedFile();
    books = [{ id: 'main', name: 'Vennsa', items: s.items.map(x => ({ ...x, section: x.depth === 0, collapsed: x.depth === 0 })), pagePath: id => 'pages/' + id }];
    for (const [id, p] of Object.entries(s.pages)) docs['pages/' + id] = { blocks: p.blocks, v: 0 };
  }

  const pages = [], items = [], seen = new Set(), multi = books.length > 1;
  for (const b of books) {
    // a section title is prefixed with its book (unless it already is the book's name) once there are several books
    const label = t => multi && t !== b.name ? b.name + ' › ' + t : t;
    let section = b.name, group = 'book-' + b.id;
    b.items.forEach((it, i) => {
      const id = String(it.id);
      if (seen.has(id)) return;
      seen.add(id);
      const depth = Number(it.depth) || 0;
      const next = b.items[i + 1];
      const isSection = depth === 0 && (!!it.section || (!!next && Number(next.depth) > 0));
      if (isSection) { section = label(it.title || 'Untitled'); group = id; }
      else if (depth === 0) { section = b.name; group = 'book-' + b.id; }
      const data = docs[b.pagePath(id)] || {};
      const blocks = Array.isArray(data.blocks) ? data.blocks : [];
      const bodyMarkdown = bodyMd(blocks, origin);
      items.push(it);
      pages.push({
        id, index: pages.length, title: isSection ? section : (it.title || 'Untitled'), depth,
        book: b.name, bookId: b.id, section, group, updated: Number(data.v) || 0, blocks, bodyMarkdown,
        words: countDocWords({ blocks }),
        images: blocks.filter(x => x && x.type === 'image' && imageUrl(x, origin)).length,
        isSection, collapsed: !!it.collapsed
      });
    });
  }
  return { items, pages, books: books.map(b => ({ id: b.id, name: b.name })), treeUpdated, origin };
}

export function findPage(data, id) {
  return data.pages.find(p => p.id === id && !p.isSection) || null;
}
export function siblingPages(data, page) {
  return data.pages.filter(p => !p.isSection && p.section === page.section && p.id !== page.id).slice(0, 12);
}
export function pageUrl(origin, id, ext = '') { return origin + '/read/' + encodeURIComponent(id) + ext; }

/* --------------------------------------------------------- editor -> md */

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', mdash: '—', ndash: '–', hellip: '…', laquo: '«', raquo: '»', lsquo: '\u2018', rsquo: '\u2019', ldquo: '\u201c', rdquo: '\u201d' };
function decodeEntities(s) {
  return String(s).replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === '#') {
      const cp = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return cp > 0 && cp <= 0x10ffff ? String.fromCodePoint(cp) : m;
    }
    return ENT[e.toLowerCase()] ?? m;
  });
}
function safeUrl(u) {
  const s = String(u || '').trim();
  if (!s || s.startsWith('//')) return '';
  if (/^(https?:\/\/|mailto:|data:image\/|\/|#|\.\/|\.\.\/)/i.test(s)) return s;
  return '';
}
function mdText(s) {
  let t = String(s ?? '').replace(/\\/g, '\\\\').replace(/([`*_\[\]<>])/g, '\\$1');
  t = t.replace(/^([ \t]*)(#{1,6}[ \t])/gm, '$1\\$2')
    .replace(/^([ \t]*)([-+*][ \t])/gm, '$1\\$2')
    .replace(/^([ \t]*)(>[ \t])/gm, '$1\\$2')
    .replace(/^([ \t]*)(\d+)\.([ \t])/gm, '$1$2\\.$3');
  return t;
}
export function plainMd(s) { return mdText(String(s ?? '').replace(/\s+/g, ' ').trim()); }
function attrs(str) {
  const out = {};
  const re = /([:\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s]+))|([:\w-]+)/g;
  let m;
  while ((m = re.exec(str))) { const k = (m[1] || m[5]).toLowerCase(); out[k] = m[2] ?? m[3] ?? m[4] ?? ''; }
  return out;
}

/** Convert the editor's small HTML subset to Markdown. Unknown tags are dropped. */
export function htmlToMd(html) {
  const src = String(html || '');
  let out = '';
  const stack = [];
  const top = () => stack[stack.length - 1];
  const findList = () => { for (let i = stack.length - 1; i >= 0; i--) if (/^(ul|ol)$/.test(stack[i].name)) return stack[i]; return null; };
  const breakLine = () => { out = out.replace(/[ \t]+$/, ''); if (out && !/\n$/.test(out)) out += '\n'; };
  const block = () => { out = out.replace(/[ \t]+$/, ''); if (out && !/\n\n$/.test(out)) out += '\n\n'; };
  const MARK = { strong: '**', b: '**', em: '*', i: '*', del: '~~', s: '~~', strike: '~~', code: '`' };
  const DROP = { script: 1, style: 1, iframe: 1, object: 1, noscript: 1, svg: 1, video: 1, audio: 1, template: 1 };
  const re = /<!--[\s\S]*?-->|<\/?([a-zA-Z][a-zA-Z0-9-]*)\b([^>]*)>|([^<]+)/g;
  let m;
  let inPre = false, skipTag = '', skipDepth = 0;
  while ((m = re.exec(src))) {
    if (skipTag) {
      if (m[1] && m[1].toLowerCase() === skipTag) {
        if (m[0][1] === '/' && --skipDepth <= 0) { skipTag = ''; skipDepth = 0; }
        else if (m[0][1] !== '/') skipDepth++;
      }
      continue;
    }
    if (m[0].startsWith('<!--')) continue;
    if (m[3] != null) {
      const t = decodeEntities(m[3]);
      if (inPre) out += t.replace(/\r\n?/g, '\n');
      else out += mdText(t.replace(/[\r\n\t]+/g, ' ').replace(/[\u00a0 ]{2,}/g, ' '));
      continue;
    }
    const name = m[1].toLowerCase();
    const closing = /^<\//.test(m[0]);
    const a = attrs(m[2] || '');
    if (DROP[name]) {
      if (!closing) { block(); skipTag = name; skipDepth = 1; }
      continue;
    }
    if (name === 'pre') {
      if (!closing) { block(); out += '```\n'; inPre = true; } else { out = out.replace(/\n+$/, '') + '\n```'; inPre = false; block(); }
      continue;
    }
    if (inPre) continue;
    if (name === 'br') { breakLine(); out += '  \n'; continue; }
    if (name === 'hr') { block(); out += '---'; block(); continue; }
    if (/^h[1-6]$/.test(name)) {
      if (!closing) { block(); out += '#'.repeat(+name[1]) + ' '; stack.push({ name }); }
      else { block(); stack.pop(); }
      continue;
    }
    if (name === 'p' || name === 'div') {
      // the editor wraps each list item's text in <p>: keep it on the item's line (a later paragraph goes on its own indented line)
      const li = top();
      if (!closing && li && li.name === 'li') { if (out.length !== li.at) { breakLine(); out += '  '; } stack.push({ name, inLi: true }); continue; }
      if (closing && li && li.inLi) { out = out.replace(/[ \t]+$/, ''); stack.pop(); continue; }
    }
    if (name === 'p' || name === 'div' || name === 'blockquote') {
      if (!closing) { block(); if (name === 'blockquote') out += '> '; stack.push({ name }); }
      else { block(); stack.pop(); }
      continue;
    }
    if (name === 'ul' || name === 'ol') {
      if (!closing) { block(); stack.push({ name, ordered: name === 'ol', n: 0, check: /check/.test(a.class || '') }); }
      else { block(); stack.pop(); }
      continue;
    }
    if (name === 'li') {
      if (!closing) {
        const p = findList();
        breakLine();
        if (p) out += p.ordered ? (++p.n) + '. ' : (p.check ? (/done/.test(a.class || '') ? '- [x] ' : '- [ ] ') : '- ');
        else out += '- ';
        stack.push({ name: 'li', at: out.length });
      } else { out = out.replace(/[ \t]+$/, ''); stack.pop(); }
      continue;
    }
    if (name === 'a') {
      if (!closing) { stack.push({ name, href: a.href || '', at: out.length }); out += '['; }
      else {
        const link = stack.pop() || {};
        const url = safeUrl(link.href);
        if (url) out += '](' + url + ')';
        else if (Number.isInteger(link.at)) out = out.slice(0, link.at) + out.slice(link.at + 1);
      }
      continue;
    }
    if (MARK[name]) out += MARK[name];
  }
  return out.replace(/\n{3,}/g, '\n\n').replace(/^\n+|\n+$/g, '').trim();
}
const inlineMd = h => htmlToMd(h).replace(/\n+/g, ' ').trim();

function imageUrl(b, origin) {
  if (!b || b.type !== 'image' || b.local) return '';
  if (b.asset) return origin + '/_blob/' + encodeURIComponent(b.asset);
  const src = String(b.src || b.url || '');
  const u = safeUrl(src);
  if (!u) return '';
  if (u.startsWith('data:image/')) return u;
  if (/^https?:\/\//i.test(u)) return u;
  if (u.startsWith('/')) return origin + (u.startsWith('//') ? '/' + u.replace(/^\/+/, '') : u);
  return origin + '/' + u;
}
function imageMd(b, origin) {
  const u = imageUrl(b, origin);
  return u ? '![' + plainMd(b.caption || '') + '](' + u + ')' : '';
}
function eventKey(e) {
  const y = /(-?\d{4})/.exec(String(e.date || ''));
  return y ? Number(y[1]) : Infinity;
}
function bodyMd(blocks, origin) {
  const out = [];
  for (const b of blocks || []) {
    if (!b || typeof b !== 'object') continue;
    if (b.type === 'text') {
      const md = htmlToMd(b.html || '');
      if (md) out.push(md);
    } else if (b.type === 'image') {
      const img = imageMd(b, origin);
      if (img) out.push(img);
    } else if (b.type === 'timeline') {
      const title = b.titleH ? inlineMd(b.titleH) : plainMd(b.title || '');
      out.push('### ' + (title || 'Timeline'));
      const events = [...(b.events || [])].sort((x, y) => eventKey(x) - eventKey(y));
      const lines = events.map(e => {
        const date = plainMd(e.date || '');
        const head = e.titleH ? inlineMd(e.titleH) : plainMd(e.title || '');
        const note = e.noteH ? inlineMd(e.noteH) : plainMd(e.note || '');
        return '- **' + (date || 'Date') + '** — ' + head + (note ? ' — ' + note : '');
      });
      for (const e of events) for (const m of e.images || []) {
        const img = imageMd(m, origin);
        if (img) lines.push('  ' + img);
      }
      if (lines.length) out.push(lines.join('\n'));
    } else if (b.type === 'table') {
      const md = tableMd(b);
      if (md) out.push(md);
    }
  }
  return out.join('\n\n').replace(/\n{3,}/g, '\n\n').trim();
}

/* table blocks: the title in bold, which chart the Scrapbook draws from it, then a GFM table */
const CHART_NAMES = { bar: 'a column chart', hbar: 'a bar chart', line: 'a line chart', area: 'an area chart', pie: 'a pie chart', donut: 'a donut chart', scatter: 'a scatter chart', meter: 'progress bars', cards: 'stat cards' };
const cellMd = s => plainMd(s).replace(/\|/g, '\\|') || ' ';
function tableMd(b) {
  const cols = (b.cols || []).filter(c => c && typeof c === 'object');
  if (!cols.length) return '';
  const rows = (b.rows || []).filter(r => Array.isArray(r) && r.some(c => String(c ?? '').trim()));
  if (!rows.length && !cols.some(c => String(c.name || '').trim())) return '';
  const out = [];
  if (b.title) out.push('**' + plainMd(b.title) + '**');
  if (CHART_NAMES[b.view]) out.push('*Shown as ' + CHART_NAMES[b.view] + ' in the Scrapbook.*');
  const head = cols.map((c, j) => cellMd(c.name || 'Column ' + (j + 1)));
  const lines = ['| ' + head.join(' | ') + ' |', '| ' + head.map(() => '---').join(' | ') + ' |'];
  for (const r of rows) lines.push('| ' + cols.map((c, j) => cellMd(r[j])).join(' | ') + ' |');
  out.push(lines.join('\n'));
  return out.join('\n\n');
}

export function plainText(md) {
  return stripFrontMatter(md)
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/^\s*(?:---|\*\*\*|___)\s*$/gm, ' ')
    .replace(/^\s*[-+*]\s+/gm, '')
    .replace(/[\\`*_~#>|]/g, '')
    .replace(/\s+/g, ' ').trim();
}
export function countWords(md) {
  const t = plainText(md).replace(/[-—–]/g, ' ');
  return t ? t.split(' ').length : 0;
}
function summary(md, n = 200) {
  const t = plainText(md);
  return t.length > n ? t.slice(0, n).replace(/\s+\S*$/, '') + '…' : t;
}

/* ----------------------------------------------------------- md -> html */

export function stripFrontMatter(md) {
  return String(md || '').replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '');
}
function inlineHtml(line) {
  const held = [];
  const hold = html => { held.push(html); return '\u0000' + (held.length - 1) + '\u0000'; };
  let t = String(line || '').replace(/\n/g, ' ');
  t = t.replace(/\\([\\`*_\[\]<>#+\-.!])/g, (m, c) => hold(esc(c)));
  t = t.replace(/`([^`]+)`/g, (m, c) => hold('<code>' + esc(c) + '</code>'));
  t = t.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (m, alt, url) => {
    const u = safeUrl(url);
    return hold(u ? '<img src="' + esc(u) + '" alt="' + esc(alt) + '" loading="lazy" decoding="async">' : esc(alt));
  });
  t = t.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, label, url) => {
    const u = safeUrl(url);
    return hold(u ? '<a href="' + esc(u) + '" rel="noopener">' + esc(label) + '</a>' : esc(label));
  });
  t = t.replace(/\*\*([^*]+)\*\*/g, (m, c) => hold('<strong>' + esc(c) + '</strong>'));
  t = t.replace(/(^|[^*])\*([^*\n]+)\*/g, (m, a, c) => a + hold('<em>' + esc(c) + '</em>'));
  t = t.replace(/~~([^~]+)~~/g, (m, c) => hold('<del>' + esc(c) + '</del>'));
  t = esc(t);
  // A held fragment can itself contain held fragments (e.g. ***bold italic***),
  // so restore repeatedly until no placeholders remain.
  let out = t;
  for (let i = 0; i < 6 && /\u0000\d+\u0000/.test(out); i++) out = out.replace(/\u0000(\d+)\u0000/g, (m, j) => held[+j] || '');
  return out;
}
function inlineLines(s) {
  return String(s).split('\n\n').map(inlineHtml).join('<br>');
}

const TABLE_SEP = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;
function splitRow(line) {
  let t = String(line).trim();
  if (t.startsWith('|')) t = t.slice(1);
  if (t.endsWith('|') && !t.endsWith('\\|')) t = t.slice(0, -1);
  return t.split(/(?<!\\)\|/).map(c => c.trim().replace(/\\\|/g, '|'));
}
function tableHtml(lines) {
  const [head, , ...body] = lines;
  const row = (l, tag) => '<tr>' + splitRow(l).map(c => '<' + tag + '>' + inlineHtml(c) + '</' + tag + '>').join('') + '</tr>';
  return '<div class="tbl"><table><thead>' + row(head, 'th') + '</thead><tbody>' + body.filter(l => !TABLE_SEP.test(l)).map(l => row(l, 'td')).join('') + '</tbody></table></div>';
}

export function mdToHtml(md) {
  const lines = stripFrontMatter(md).replace(/\r\n?/g, '\n').split('\n');
  const out = [], lists = [];
  let para = [], quote = [], fence = [];
  const flushPara = () => { if (para.length) { out.push('<p>' + inlineLines(para.join('\n').replace(/ {2,}\n/g, '\n\n')) + '</p>'); para = []; } };
  const flushQuote = () => { if (quote.length) { out.push('<blockquote><p>' + inlineLines(quote.join(' ')) + '</p></blockquote>'); quote = []; } };
  const closeLists = level => {
    while (lists.length && lists[lists.length - 1].indent >= level) out.push('</' + lists.pop().type + '>');
  };
  let inFence = false, tbl = null;
  for (let ln = 0; ln < lines.length; ln++) {
    const line = lines[ln];
    if (tbl) {
      if (line.includes('|') && line.trim() && !/^\s*```/.test(line)) { tbl.push(line); continue; }
      out.push(tableHtml(tbl)); tbl = null;
    }
    if (!inFence && line.includes('|') && TABLE_SEP.test(lines[ln + 1] || '') && splitRow(line).length === splitRow(lines[ln + 1]).length) {
      flushPara(); flushQuote(); closeLists(-1); tbl = [line]; continue;
    }
    if (/^\s*```/.test(line)) {
      if (!inFence) { flushPara(); flushQuote(); closeLists(-1); inFence = true; fence = []; }
      else { out.push('<pre><code>' + esc(fence.join('\n')) + '</code></pre>'); inFence = false; }
      continue;
    }
    if (inFence) { fence.push(line); continue; }
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    if (h) { flushPara(); flushQuote(); closeLists(-1); out.push('<h' + h[1].length + '>' + inlineHtml(h[2]) + '</h' + h[1].length + '>'); continue; }
    if (/^\s*(?:---|\*\*\*|___)\s*$/.test(line)) { flushPara(); flushQuote(); closeLists(-1); out.push('<hr>'); continue; }
    const li = /^([ \t]*)(?:([-+*])|(\d+)[.)])[ ]+(.*)$/.exec(line);
    if (li) {
      flushPara(); flushQuote();
      const indent = li[1].replace(/\t/g, '  ').length;
      const type = li[3] ? 'ol' : 'ul';
      closeLists(indent + 1); // keep lists open for sibling items; close only deeper ones
      if (lists.length && lists[lists.length - 1].type !== type && lists[lists.length - 1].indent === indent) closeLists(indent);
      if (!lists.length || lists[lists.length - 1].indent < indent) { lists.push({ type, indent }); out.push('<' + type + '>'); }
      let content = li[4], box = '';
      const cb = /^\[([ xX])\][ ]+(.*)$/.exec(content);
      if (cb) { box = '<input type="checkbox" disabled' + (cb[1].toLowerCase() === 'x' ? ' checked' : '') + '> '; content = cb[2]; }
      out.push('<li>' + box + inlineHtml(content) + '</li>');
      continue;
    }
    const q = /^>\s?(.*)$/.exec(line);
    if (q) { flushPara(); closeLists(-1); quote.push(q[1]); continue; }
    if (!line.trim()) { flushPara(); flushQuote(); closeLists(-1); continue; }
    flushQuote(); closeLists(-1);
    para.push(line);
  }
  if (tbl) out.push(tableHtml(tbl));
  flushPara(); flushQuote(); closeLists(-1);
  // The editor often stores one <ul> per bullet; merge adjacent lists.
  return out.join('\n').replace(/<\/ul>\s*<ul>/g, '').replace(/<\/ol>\s*<ol>/g, '')
    .replace(/\n{2,}(<li>)/g, '\n$1');
}

/* ------------------------------------------------------------ documents */

const yaml = s => '"' + String(s ?? '').replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, ' ') + '"';
const dateOf = t => new Date(t || Date.now()).toISOString().slice(0, 10);
const num = n => n.toLocaleString('en-US');

export function pageMarkdown(data, page) {
  const o = data.origin;
  const related = siblingPages(data, page);
  const head = [
    '---', 'title: ' + yaml(page.title), 'section: ' + yaml(page.section || 'Unsorted'),
    'source: ' + pageUrl(o, page.id), 'markdown: ' + pageUrl(o, page.id, '.md'),
    'updated: ' + (page.updated ? dateOf(page.updated) : 'unknown'), 'words: ' + page.words, '---', '',
    '# ' + page.title, '',
    '> Section: [' + (page.section || 'Unsorted') + '](' + (o + '/read') + '#' + slug(page.section) + ') · '
      + num(page.words) + ' words · ' + page.images + ' images · Source: ' + pageUrl(o, page.id), ''
  ];
  if (page.bodyMarkdown) head.push(page.bodyMarkdown, '');
  else head.push('_This page is empty._', '');
  if (related.length) {
    head.push('## In this section', '');
    for (const p of related) head.push('- [' + p.title + '](' + pageUrl(o, p.id, '.md') + ')');
    head.push('');
  }
  head.push('---', '', 'Back to [all notes](' + o + '/read.md) · [Interactive Scrapbook](' + o + '/) · [AI guide](' + o + '/llms.txt)', '');
  return head.join('\n');
}

function shell(title, description, canonical, body, headExtra = '') {
  return '<!DOCTYPE html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n'
    + '<meta name="viewport" content="width=device-width, initial-scale=1">\n'
    + '<title>' + esc(title) + ' — ' + SITE_NAME + '</title>\n'
    + '<meta name="description" content="' + esc(description) + '">\n'
    + '<link rel="canonical" href="' + esc(canonical) + '">\n'
    + '<meta name="robots" content="index, follow, max-snippet:-1, max-image-preview:large">\n'
    + '<link rel="alternate" type="text/plain" title="Markdown guide for AI agents" href="/llms.txt">\n'
    + '<link rel="sitemap" type="application/xml" href="/sitemap.xml">\n'
    + headExtra
    + '<style>'
    + ':root{color-scheme:light dark}*{box-sizing:border-box}html{overflow-x:clip}'
    + 'body{margin:0 auto;padding:32px 20px 80px;max-width:780px;font:17px/1.7 system-ui,-apple-system,Segoe UI,sans-serif;'
    + 'color:#1c1f24;background:#fff}@media(prefers-color-scheme:dark){body{color:#e8e9ec;background:#15171b}}'
    + 'a{color:#c1442f;text-decoration-thickness:1px;text-underline-offset:2px}'
    + 'h1{font:650 2.2em/1.15 Georgia,serif;margin:.2em 0}h2{font:650 1.5em/1.25 Georgia,serif;margin:1.8em 0 .5em}'
    + 'h3{font-size:1.15em;margin:1.5em 0 .4em}h4{font-size:1em}p,li{margin:.55em 0}hr{border:0;border-top:1px solid #ddd;margin:2em 0}'
    + 'blockquote{margin:1em 0;padding:.2em 1em;border-left:3px solid #e2553f;color:#666}'
    + 'code{font-family:ui-monospace,monospace;background:#eee;padding:.1em .3em;border-radius:4px}'
    + 'pre{background:#eee;padding:12px;overflow:auto;border-radius:6px}pre code{background:none}'
    + 'img{max-width:100%;height:auto;display:block;margin:1em 0;border-radius:4px}'
    + 'figure{margin:1.5em 0}figcaption{font-size:14px;color:#777}'
    + 'nav.bc{font-size:14px;color:#777;margin-bottom:1.5em}nav.bc a{color:inherit}'
    + '.meta{font-size:14px;color:#777;margin-top:0}.card{border:1px solid #ddd;border-radius:8px;padding:14px 18px;margin:12px 0}'
    + '.card h2{margin:.1em 0}.card p{margin:.3em 0;font-size:15px;color:#666}'
    + 'footer{margin-top:3em;padding-top:1em;border-top:1px solid #ddd;font-size:14px;color:#777}'
    + 'li input{margin-right:.4em}'
    + '.tbl{overflow-x:auto;margin:1.25em 0;--tw:max(100%,min(1080px,calc(100vw - 40px)));width:var(--tw);margin-left:calc((100% - var(--tw))/2)}table{border-collapse:collapse;font-size:15px;width:100%}'
    + 'th,td{border:1px solid #ddd;padding:8px 12px;text-align:left;vertical-align:top}th{background:#f4f4f2}'
    + '@media(prefers-color-scheme:dark){th,td{border-color:#2b2e35}th{background:#1c1f25}}'
    + '</style>\n</head>\n<body>\n' + body + '\n</body>\n</html>\n';
}

function jsonLd(obj) { return '<script type="application/ld+json">' + JSON.stringify(obj).replace(/</g, '\\u003c') + '</script>\n'; }

export function pageHtml(data, page) {
  const o = data.origin, prev = data.pages[page.index - 1], next = data.pages[page.index + 1];
  const nav = '<nav class="bc"><a href="/">Worldbuilder</a> › <a href="/read">All notes</a> › '
    + (page.section ? esc(page.section) + ' › ' : '') + esc(page.title) + '</nav>';
  const article = '<article><h1>' + esc(page.title) + '</h1>\n'
    + '<p class="meta">' + (page.section ? 'Section: <a href="/read#' + slug(page.section) + '">' + esc(page.section) + '</a> · ' : '')
    + num(page.words) + ' words · ' + page.images + ' images'
    + (page.updated ? ' · updated ' + dateOf(page.updated) : '') + '</p>\n'
    + (page.bodyMarkdown ? mdToHtml(page.bodyMarkdown) : '<p><em>This page is empty.</em></p>')
    + '\n</article>';
  const pager = '<nav class="pager">' + (prev ? '<a href="' + esc(pageUrl(o, prev.id)) + '">← ' + esc(prev.title) + '</a>' : '')
    + (next ? '<a href="' + esc(pageUrl(o, next.id)) + '" style="float:right">' + esc(next.title) + ' →</a>' : '') + '</nav>';
  const foot = '<footer>Read this page as <a href="' + esc(pageUrl(o, page.id, '.md')) + '">Markdown</a> or '
    + '<a href="' + esc(pageUrl(o, page.id, '.json')) + '">JSON</a> · <a href="/read">All notes</a> · '
    + '<a href="/llms-full.txt">Everything in one file</a> · <a href="/">Interactive Scrapbook</a> · '
    + '<a href="/llms.txt">AI guide</a></footer>';
  const ld = jsonLd({
    '@context': 'https://schema.org', '@type': 'Article', headline: page.title,
    description: summary(page.bodyMarkdown), mainEntityOfPage: pageUrl(o, page.id),
    url: pageUrl(o, page.id), dateModified: page.updated ? new Date(page.updated).toISOString() : undefined,
    author: { '@type': 'Organization', name: 'Worldbuilder' },
    isPartOf: { '@type': 'WebSite', name: SITE_NAME, url: o + '/' }
  });
  return shell(page.title, summary(page.bodyMarkdown) || DESC, pageUrl(o, page.id), nav + article + pager + foot, ld
    + '<link rel="alternate" type="text/markdown" href="' + esc(pageUrl(o, page.id, '.md')) + '">\n'
    + '<link rel="alternate" type="application/json" href="' + esc(pageUrl(o, page.id, '.json')) + '">\n');
}

function slug(s) { return String(s || 'section').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'section'; }

function groupSections(data) {
  const groups = [];
  for (const p of data.pages) {
    let g = groups[groups.length - 1];
    if (!g || g.key !== p.group) groups.push(g = { key: p.group, id: p.isSection ? p.id : p.group, title: p.section, pages: [] });
    if (!p.isSection) g.pages.push(p);
  }
  return groups.filter(g => g.pages.length);
}

export function indexMarkdown(data) {
  const o = data.origin, groups = groupSections(data), notes = data.pages.filter(p => !p.isSection);
  const out = ['# ' + SITE_NAME + ' — all notes', '', '> ' + DESC, '>',
    '> ' + notes.length + ' notes in ' + groups.length + ' sections. Every note has a stable ID and a '
      + 'JavaScript-free [HTML](' + o + '/read) and [Markdown](' + o + '/read.md) view.', '',
    '## Read everything', '',
    '- [All notes in one Markdown file](' + o + '/llms-full.txt)',
    '- [This index as JSON](' + o + '/read/index.json)',
    '- [Site guide for AI agents](' + o + '/llms.txt)',
    '- [Interactive Scrapbook](' + o + '/)', '', '## Contents', ''];
  for (const g of groups) {
    out.push('### [' + g.title + '](' + o + '/read#' + slug(g.title) + ') — ' + g.pages.length + ' notes', '');
    for (const p of g.pages) out.push('- [' + p.title + '](' + pageUrl(o, p.id, '.md') + ') — '
      + num(p.words) + ' words' + (p.images ? ', ' + p.images + ' images' : ''));
    out.push('');
  }
  return out.join('\n');
}

export function indexHtml(data) {
  const o = data.origin, groups = groupSections(data), notes = data.pages.filter(p => !p.isSection);
  let body = '<header><h1>' + SITE_NAME + '</h1><p class="meta">' + DESC + '</p>'
    + '<p>' + notes.length + ' notes in ' + groups.length + ' sections. This index is plain HTML — '
    + 'no JavaScript is needed. Prefer Markdown? <a href="/read.md">Read all notes as Markdown</a>, '
    + 'or <a href="/llms-full.txt">download everything in one file</a>.</p></header>\n<main>\n';
  for (const g of groups) {
    body += '<section id="' + slug(g.title) + '"><h2>' + esc(g.title) + '</h2><ul>';
    for (const p of g.pages) body += '<li><a href="' + esc(pageUrl(o, p.id)) + '">' + esc(p.title) + '</a> '
      + '<span class="meta">(' + num(p.words) + ' words' + (p.images ? ', ' + p.images + ' images' : '') + ')</span></li>';
    body += '</ul></section>\n';
  }
  body += '</main><footer><a href="/">Interactive Scrapbook</a> · <a href="/llms.txt">AI guide</a> · '
    + '<a href="/sitemap.xml">Sitemap</a></footer>';
  const ld = jsonLd({
    '@context': 'https://schema.org', '@type': 'ItemList', name: SITE_NAME + ' — all notes',
    numberOfItems: notes.length,
    itemListElement: notes.map((p, i) => ({ '@type': 'ListItem', position: i + 1, name: p.title, url: pageUrl(o, p.id) }))
  });
  return shell('All notes', DESC, o + '/read', body, ld);
}

export function llmsTxt(data) {
  const o = data.origin, groups = groupSections(data), notes = data.pages.filter(p => !p.isSection);
  const out = [
    '# ' + SITE_NAME, '',
    '> ' + DESC, '>',
    '> The interactive site at / is a JavaScript single-page app: the notes live in a shared store and '
      + 'are not present in the initial HTML. Use the routes below — they are server-rendered from that '
      + 'same store, need no JavaScript, and are updated whenever the notes change.', '',
    '## Start here', '',
    '- [All notes, one Markdown file](' + o + '/llms-full.txt) — the complete wiki in a single fetch.',
    '- [All notes, as Markdown](' + o + '/read.md) — table of contents with links.',
    '- [All notes, as HTML](' + o + '/read) — human-readable index.',
    '- [All notes, as JSON](' + o + '/read/index.json) — structured metadata.',
    '- [Interactive Scrapbook](' + o + '/) — the editable app.', '',
    '## How the read routes work', '',
    '- `/read/<id>` — clean, semantic HTML for one note (with JSON-LD and links to the other formats).',
    '- `/read/<id>.md` — the same note as Markdown, with YAML front matter and absolute links.',
    '- `/read/<id>.json` — the same note as structured JSON (title, section, blocks, Markdown, HTML).',
    '- `/read` and `/read.md` — the index; `/read/index.json` — the machine-readable index.',
    '- `/llms-full.txt` — every note in one Markdown document.',
    '- `/sitemap.xml` and `/robots.txt` — discovery files.', '',
    '## Sections', ''
  ];
  for (const g of groups) out.push('- [' + g.title + '](' + o + '/read#' + slug(g.title) + ') — ' + g.pages.length + ' notes');
  out.push('', '## Notes', '');
  for (const p of notes) out.push('- [' + p.title + '](' + pageUrl(o, p.id, '.md') + ') — ' + p.section + ', ' + num(p.words) + ' words');
  out.push('', '## Other parts of the site', '',
    '- [Vennsa map editor](' + o + '/vennsa-map/) — provinces, terrain, rivers, cities and labels.',
    '- [Zaraya map editor](' + o + '/zaraya-map/) — the islands of Zaraya (central Indian Ocean, about 11°S 74.6°E to 3.6°S 82°E, 242,495 km²): terrain, provinces, cities and labels.',
    '- [World map](' + o + '/world-map/) — Vennsa and Zaraya on a globe with flight paths, distances and forces.', '',
    'The maps are visual, interactive tools. Their geographic and military reference data is not part of '
      + 'the text notes above; the source data lives in the `vennsa-map/`, `zaraya-map/` and `world-map/` folders of the repository.', '',
    '## Important', '',
    '- This is a **fictional world**. Statements about Vennsa, Zaraya and the other countries describe the setting, not real-world facts.',
    '- The notes are collaboratively editable and change over time; re-fetch for freshness.',
    '- Image URLs are absolute. Images stored in the shared store are served from `/_blob/<id>`.', '');
  return out.join('\n');
}

export function fullMarkdown(data) {
  const o = data.origin, groups = groupSections(data);
  const out = ['# ' + SITE_NAME + ' — complete notes', '',
    '> Everything below is server-rendered from the shared Scrapbook store. Each note has a stable URL: '
      + '`/read/<id>.md` (Markdown), `/read/<id>` (HTML), `/read/<id>.json` (JSON).', '',
    '> This is a fictional world; statements describe the setting, not real-world facts.', '', '## Contents', ''];
  for (const g of groups) {
    out.push('- [' + g.title + '](#' + slug(g.title) + ') — ' + g.pages.length + ' notes');
    for (const p of g.pages) out.push('  - [' + p.title + '](#' + slug(p.title) + ')');
  }
  out.push('');
  for (const g of groups) {
    out.push('## ' + g.title, '');
    for (const p of g.pages) {
      out.push('### ' + p.title, '');
      out.push('Source: ' + pageUrl(o, p.id, '.md') + (p.updated ? ' · updated ' + dateOf(p.updated) : '')
        + ' · ' + num(p.words) + ' words' + (p.images ? ' · ' + p.images + ' images' : ''), '');
      out.push(p.bodyMarkdown || '_This page is empty._', '');
    }
  }
  out.push('---', '', 'Back to [all notes](' + o + '/read.md) · [AI guide](' + o + '/llms.txt)', '');
  return out.join('\n');
}

export function jsonIndex(data) {
  const o = data.origin;
  return {
    site: SITE_NAME, description: DESC, base: o, generated: new Date().toISOString(),
    endpoints: { all: o + '/read', markdown: o + '/read.md', llms: o + '/llms.txt', full: o + '/llms-full.txt', sitemap: o + '/sitemap.xml' },
    sections: groupSections(data).map(g => ({ id: g.id, title: g.title, count: g.pages.length })),
    pages: data.pages.filter(p => !p.isSection).map(p => ({
      id: p.id, title: p.title, section: p.section, updated: p.updated || null,
      words: p.words, images: p.images, html: pageUrl(o, p.id), markdown: pageUrl(o, p.id, '.md'), json: pageUrl(o, p.id, '.json')
    }))
  };
}
export function jsonPage(data, page) {
  const o = data.origin;
  return {
    id: page.id, title: page.title, section: page.section, updated: page.updated || null,
    words: page.words, images: page.images,
    html: pageUrl(o, page.id), markdown: pageUrl(o, page.id, '.md'), json: pageUrl(o, page.id, '.json'),
    bodyMarkdown: page.bodyMarkdown, bodyHtml: mdToHtml(page.bodyMarkdown), blocks: page.blocks
  };
}

export function sitemapXml(data) {
  const o = data.origin, today = dateOf(Date.now());
  const urls = [
    { loc: o + '/', lastmod: today, priority: '0.8' },
    { loc: o + '/read', lastmod: today, priority: '0.9', md: o + '/read.md' },
    { loc: o + '/llms.txt', lastmod: today, priority: '0.7' },
    { loc: o + '/llms-full.txt', lastmod: today, priority: '0.8' },
    { loc: o + '/vennsa-map/', lastmod: today, priority: '0.6' },
    { loc: o + '/zaraya-map/', lastmod: today, priority: '0.6' },
    { loc: o + '/world-map/', lastmod: today, priority: '0.6' }
  ];
  for (const p of data.pages.filter(p => !p.isSection)) urls.push({
    loc: pageUrl(o, p.id), lastmod: dateOf(p.updated), priority: '0.7',
    md: pageUrl(o, p.id, '.md'), json: pageUrl(o, p.id, '.json')
  });
  const xml = urls.map(u => '  <url>\n    <loc>' + xesc(u.loc) + '</loc>\n    <lastmod>' + u.lastmod + '</lastmod>\n'
    + '    <changefreq>weekly</changefreq>\n    <priority>' + u.priority + '</priority>'
    + (u.md ? '\n    <xhtml:link rel="alternate" type="text/markdown" href="' + xesc(u.md) + '"/>' : '')
    + (u.json ? '\n    <xhtml:link rel="alternate" type="application/json" href="' + xesc(u.json) + '"/>' : '')
    + '\n  </url>').join('\n');
  return '<?xml version="1.0" encoding="UTF-8"?>\n'
    + '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n'
    + xml + '\n</urlset>\n';
}

export function notFoundHtml(origin, what) {
  return shell('Not found', 'The requested note does not exist.', origin + '/read',
    '<h1>Not found</h1><p>There is no note with that ID. <a href="/read">Browse all notes</a> or '
      + '<a href="/llms.txt">read the AI guide</a>.</p>');
}

export const headers = {
  cache: CACHE,
  html: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': CACHE, 'X-Content-Type-Options': 'nosniff' },
  md: { 'Content-Type': 'text/markdown; charset=utf-8', 'Cache-Control': CACHE, 'X-Content-Type-Options': 'nosniff' },
  txt: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': CACHE, 'X-Content-Type-Options': 'nosniff' },
  json: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': CACHE, 'X-Content-Type-Options': 'nosniff' },
  xml: { 'Content-Type': 'application/xml; charset=utf-8', 'Cache-Control': CACHE, 'X-Content-Type-Options': 'nosniff' }
};
