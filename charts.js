/* Scrapbook tables and charts.
   A table block is { type: 'table', title, cols: [{ id, name }], rows: [[cell, ...]], view, opt }.
   This file reads its cells as numbers and draws the chosen view (SVG for charts, HTML for cards
   and progress bars). It holds no app state, so the editor, the version-history preview and
   anything else can call it. Colours, marks and hover follow the site's chart rules: a fixed
   eight-colour order (validated for colour blindness), thin marks with 4px rounded ends, hairline
   grids, one tooltip listing every series, and a legend whenever there are two or more series. */
(() => {
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ic = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
/* [id, label, icon, what it's for] */
const VIEWS = [
  ['table', 'Table', ic('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9.5h18M3 15h18M9.5 4v16"/>'), 'Rows and columns'],
  ['bar', 'Columns', ic('<path d="M5 20V11M10 20V5M15 20v-6M20 20V8M3 20h18"/>'), 'Compare amounts'],
  ['hbar', 'Bars', ic('<path d="M4 5h9M4 10h15M4 15h6M4 20h12M4 3v18"/>'), 'Compare amounts with long names'],
  ['line', 'Line', ic('<path d="M3 17l5-6 4 3 4-7 5 4"/><path d="M3 21h18"/>'), 'Change over time'],
  ['area', 'Area', ic('<path d="M3 18l5-6 4 3 4-7 5 4v9H3z"/>'), 'Totals over time'],
  ['pie', 'Pie', ic('<path d="M12 3v9h9"/><circle cx="12" cy="12" r="9"/>'), 'Parts of a whole'],
  ['donut', 'Donut', ic('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4"/><path d="M12 3v5"/>'), 'Parts of a whole, with the total'],
  ['scatter', 'Scatter', ic('<circle cx="7" cy="15" r="1.6"/><circle cx="11" cy="9" r="1.6"/><circle cx="16" cy="13" r="1.6"/><circle cx="18" cy="6" r="1.6"/><path d="M3 3v18h18"/>'), 'Two numbers against each other'],
  ['meter', 'Progress', ic('<rect x="3" y="5" width="18" height="4" rx="2"/><rect x="3" y="15" width="18" height="4" rx="2"/><path d="M5 7h9M5 17h5"/>'), 'How far along each row is'],
  ['cards', 'Cards', ic('<rect x="3" y="4" width="8" height="7" rx="1.5"/><rect x="13" y="4" width="8" height="7" rx="1.5"/><rect x="3" y="13" width="8" height="7" rx="1.5"/><rect x="13" y="13" width="8" height="7" rx="1.5"/>'), 'Headline numbers']
];
const VIEW_IDS = VIEWS.map(v => v[0]);
const STACKABLE = { bar: 1, hbar: 1, area: 1 };
const viewName = v => (VIEWS.find(x => x[0] === v) || VIEWS[0])[1];

/* ---------- reading numbers out of cells ----------
   Accepts 1200, 1,200,000, 1 200, -5, (5), 3.5bn, 12K, 1.2 million, $40, €3.2M, 45%, 242,495 km², ~300.
   Returns { n, pre, unit } or null. Lowercase "m" is a unit (metres), "M" is million. */
const MULT = { k: 1e3, K: 1e3, thousand: 1e3, M: 1e6, mn: 1e6, mln: 1e6, million: 1e6, B: 1e9, bn: 1e9, bln: 1e9, billion: 1e9, T: 1e12, tn: 1e12, trillion: 1e12 };
const PRE_OK = /^(?:(?:~|≈|<|>|≤|≥|c\.|ca\.)\s*)?(?:[A-Za-z]{0,3}[$€£¥₩₹₽¤฿₫₱₺₴₦]|[$€£¥₩₹₽¤฿₫₱₺₴₦])?$/;
function parseNum(raw) {
  let s = String(raw ?? '').replace(/[   ]/g, ' ').trim();
  if (!s || s.length > 48) return null;
  s = s.replace(/[−‒-―]/g, '-');
  let neg = false;
  const par = /^\((.*)\)$/.exec(s); if (par) { neg = true; s = par[1].trim(); }
  const m = /^(.*?)([-+]?)\s*(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d{1,3}(?: \d{3})+(?:\.\d+)?|\d+(?:\.\d+)?|\.\d+)(.*)$/.exec(s);
  if (!m) return null;
  let [, pre, sign, num, rest] = m;
  pre = pre.trim();
  if (!sign && /^[-+]/.test(pre)) { sign = pre[0]; pre = pre.slice(1).trim(); }
  if (!PRE_OK.test(pre)) return null;
  rest = rest.trim();
  if (/\d/.test(rest) || /^(st|nd|rd|th)\b/i.test(rest) || rest.length > 16) return null;
  let n = parseFloat(num.replace(/[, ]/g, ''));
  const mu = /^(thousand|million|billion|trillion|mln|bln|mn|bn|tn|k|K|M|B|T)(?![A-Za-z])\.?/.exec(rest);
  if (mu) { n *= MULT[mu[1]]; rest = rest.slice(mu[0].length).trim(); }
  if (neg) n = -n; if (sign === '-') n = -n;
  return isFinite(n) ? { n, pre, unit: rest } : null;
}
const numOf = c => { const p = parseNum(c); return p ? p.n : null; };

function colInfo(rows, j) {
  let filled = 0, ok = 0; const pres = {}, units = {};
  for (const r of rows) {
    const c = String(r[j] ?? '').trim(); if (!c) continue; filled++;
    const p = parseNum(c); if (!p) continue; ok++;
    pres[p.pre] = (pres[p.pre] || 0) + 1; units[p.unit] = (units[p.unit] || 0) + 1;
  }
  const top = o => { const e = Object.entries(o).sort((a, b) => b[1] - a[1])[0]; return e && e[1] * 2 >= ok ? e[0] : ''; };
  return { numeric: ok > 0 && ok >= Math.ceil(filled * 0.8), pre: top(pres), unit: top(units), filled };
}

/* the numbers to draw: labels from one column, one series per number column that is switched on.
   A series keeps its colour by its place among the number columns, so hiding one never repaints the rest. */
function model(b) {
  const cols = b.cols || [];
  const all = (b.rows || []).map((r, i) => ({ r, i }));
  const rows = all.filter(x => x.r.some(c => String(c ?? '').trim()));
  const R = rows.map(x => x.r);
  const info = cols.map((c, j) => colInfo(R, j));
  const opt = b.opt || {};
  let xi = cols.findIndex(c => c.id === opt.x); if (xi < 0) xi = 0;
  const numeric = info.map((x, j) => x.numeric && j !== xi ? j : -1).filter(j => j >= 0);
  const off = new Set(opt.off || []);
  const series = numeric.filter(j => !off.has(cols[j].id)).slice(0, 8).map(j => ({
    j, id: cols[j].id, name: String(cols[j].name || '').trim() || 'Column ' + (j + 1), slot: numeric.indexOf(j) % 8 + 1,
    vals: R.map(r => numOf(r[j])), raw: R.map(r => String(r[j] ?? '').trim()), info: info[j]
  }));
  const labels = R.map((r, i) => String(r[xi] ?? '').trim() || 'Row ' + (rows[i].i + 1));
  return { cols, rows: R, rowIdx: rows.map(x => x.i), labels, series, xi, info, numeric, xName: String((cols[xi] || {}).name || '').trim(), hidden: numeric.length - numeric.filter(j => !off.has(cols[j].id)).length, extra: Math.max(0, numeric.filter(j => !off.has(cols[j].id)).length - 8) };
}

/* ---------- number formatting ---------- */
function trimNum(v, d) { return (+v.toFixed(d)).toLocaleString('en-US', { maximumFractionDigits: d }); }
function compact(v) {
  const a = Math.abs(v);
  const d = x => x < 10 ? 2 : 1;
  if (a >= 1e12) return trimNum(v / 1e12, d(a / 1e12)) + 'T';
  if (a >= 1e9) return trimNum(v / 1e9, d(a / 1e9)) + 'B';
  if (a >= 1e6) return trimNum(v / 1e6, d(a / 1e6)) + 'M';
  if (a >= 1e4) return trimNum(v / 1e3, 1) + 'K';
  return trimNum(v, a < 10 ? 2 : a < 100 ? 1 : 0);
}
const withUnit = (s, info) => {
  if (!info) return s;
  const neg = s.startsWith('-'); if (neg) s = s.slice(1);
  const u = info.unit ? (/^[%‰°]/.test(info.unit) ? info.unit : ' ' + info.unit) : '';
  return (neg ? '−' : '') + (info.pre || '') + s + u;
};
const fmtVal = (v, info) => v == null ? '–' : withUnit(compact(v), info);
/* one style per axis: in full below 10,000, compact (10K, 2.5M) once the axis reaches it; units only when short */
function axisFmt(ticks, info) {
  const big = ticks.some(t => Math.abs(t) >= 1e4);
  const step = ticks.length > 1 ? Math.abs(ticks[1] - ticks[0]) : 1;
  const d = step >= 1 ? 0 : Math.min(4, Math.ceil(-Math.log10(step)));
  const short = info && (info.unit || '').length <= 2 ? info : info ? { pre: info.pre, unit: '' } : null;
  return v => withUnit(big ? compact(v) : trimNum(v, d), short);
}
function niceTicks(lo, hi, n = 5) {
  if (!isFinite(lo) || !isFinite(hi)) { lo = 0; hi = 1; }
  if (lo === hi) { if (lo === 0) hi = 1; else if (lo > 0) lo = 0; else hi = 0; }
  const raw = (hi - lo) / n, p = 10 ** Math.floor(Math.log10(raw)), f = raw / p;
  const st = (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
  const a = Math.floor(lo / st + 1e-9) * st, z = Math.ceil(hi / st - 1e-9) * st, t = [];
  for (let v = a; v <= z + st / 2; v += st) t.push(+v.toPrecision(12));
  return { lo: a, hi: z, t };
}
const tw = (s, px = 12) => String(s).length * px * 0.56;        // rough text width without measuring
const fit = (s, px) => { s = String(s); const n = Math.max(1, Math.floor(px / 6.6)); return s.length > n ? s.slice(0, Math.max(1, n - 1)) + '…' : s; };
const C = k => `var(--s${k})`;

/* ---------- marks ---------- */
function vbar(x, base, end, w, r = 4) {           // vertical bar, rounded at the data end, square at the baseline
  const h = Math.abs(end - base); if (h < 0.5) return '';
  r = Math.min(r, h, w / 2); const s = end < base ? 1 : -1;
  return `M${x},${base}V${end + s * r}Q${x},${end} ${x + r},${end}H${x + w - r}Q${x + w},${end} ${x + w},${end + s * r}V${base}Z`;
}
function hbar(y, base, end, h, r = 4) {
  const w = Math.abs(end - base); if (w < 0.5) return '';
  r = Math.min(r, w, h / 2); const s = end > base ? 1 : -1;
  return `M${base},${y}H${end - s * r}Q${end},${y} ${end},${y + r}V${y + h - r}Q${end},${y + h} ${end - s * r},${y + h}H${base}Z`;
}
const rectPath = (x, y, w, h) => w > 0.3 && h > 0.3 ? `M${x},${y}h${w}v${h}h${-w}Z` : '';

function empty(msg) { return `<div class="dce">${esc(msg)}</div>`; }
function legend(m, kind) {
  if (m.series.length < 2) return '';
  return `<div class="dlg">${m.series.map(s => `<span>${kind === 'line' ? `<i class="ln" style="background:${C(s.slot)}"></i>` : `<i style="background:${C(s.slot)}"></i>`}${esc(s.name)}</span>`).join('')}</div>`;
}
function note(m) {
  const bits = [];
  if (m.extra) bits.push(`Showing the first 8 number columns`);
  const units = new Set(m.series.map(s => (s.info.pre || '') + '|' + (s.info.unit || '')));
  if (units.size > 1) bits.push('These columns have different units on one scale: for a fair comparison, chart them one at a time (⚙ settings)');
  return bits.length ? `<div class="dnote">${esc(bits.join(' · '))}</div>` : '';
}

/* ---------- column, line and area charts (one vertical axis) ---------- */
function xyChart(m, view, W, stacked) {
  const n = m.labels.length, S = m.series;
  if (!S.length) return empty('Add a column of numbers to draw this chart.');
  if (!S.some(s => s.vals.some(v => v != null))) return empty('Type some numbers into the table to draw this chart.');
  const stack = stacked && S.length > 1;
  let lo = 0, hi = 0;
  if (stack) for (let i = 0; i < n; i++) { let p = 0, q = 0; for (const s of S) { const v = s.vals[i] || 0; if (v >= 0) p += v; else q += v; } hi = Math.max(hi, p); lo = Math.min(lo, q); }
  else { const vs = S.flatMap(s => s.vals).filter(v => v != null); lo = Math.min(...vs); hi = Math.max(...vs); if (view !== 'line' || lo > 0 && lo < hi * 0.4 || hi < 0) { lo = Math.min(0, lo); hi = Math.max(0, hi); } }
  const T = niceTicks(lo, hi, W < 420 ? 4 : 5), info = S.length === 1 || S.every(s => s.info.unit === S[0].info.unit && s.info.pre === S[0].info.pre) ? S[0].info : null;
  const af = axisFmt(T.t, info);
  const H = Math.round(Math.max(220, Math.min(340, W * 0.52)));
  const endLbl = view === 'line' && S.length === 1 && n > 1;
  const ml = Math.max(...T.t.map(t => tw(af(t)))) + 12, mr = endLbl ? 12 + Math.min(80, tw(fmtVal(S[0].vals[n - 1], S[0].info))) : 14, mt = 16, mb = 30;
  const pw = Math.max(40, W - ml - mr), ph = H - mt - mb;
  const y = v => mt + ph - (v - T.lo) / (T.hi - T.lo) * ph;
  const band = pw / Math.max(1, n);
  const cx = i => view === 'bar' ? ml + band * (i + 0.5) : ml + (n === 1 ? pw / 2 : pw * i / (n - 1));
  let g = '';
  for (const t of T.t) g += `<line x1="${ml}" x2="${ml + pw}" y1="${y(t)}" y2="${y(t)}" class="${t === 0 ? 'ax' : 'gr'}"/><text x="${ml - 8}" y="${y(t) + 4}" text-anchor="end" class="tk">${esc(af(t))}</text>`;
  if (T.lo > 0 || T.hi < 0) g += `<line x1="${ml}" x2="${ml + pw}" y1="${mt + ph}" y2="${mt + ph}" class="ax"/>`;
  // x labels: as many as fit, evenly spaced
  const avg = Math.max(...m.labels.map(l => Math.min(tw(l), 110))) + 10;
  const every = Math.max(1, Math.ceil(n * avg / pw));
  for (let i = 0; i < n; i += every) {
    const room = (view === 'bar' ? band : pw / Math.max(1, n - 1)) * every;
    const anchor = view !== 'bar' && n > 1 ? (i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle') : 'middle';
    g += `<text x="${cx(i)}" y="${H - 9}" text-anchor="${anchor}" class="tk">${esc(fit(m.labels[i], Math.max(28, room - 6)))}</text>`;
  }
  let marks = '', labels = '';
  const base = y(Math.max(T.lo, Math.min(T.hi, 0)));
  if (view === 'bar') {
    const k = stack ? 1 : S.length, gap = 2;
    const bw = Math.max(2, Math.min(24, (band * 0.72 - gap * (k - 1)) / k)), gw = bw * k + gap * (k - 1);
    for (let i = 0; i < n; i++) {
      const x0 = cx(i) - gw / 2;
      if (stack) {
        let p = 0, q = 0; const segs = S.map(s => ({ s, v: s.vals[i] || 0 })).filter(z => z.v);
        const lastP = segs.filter(z => z.v > 0).pop(), lastN = segs.filter(z => z.v < 0).pop();
        for (const z of segs) {
          const a = z.v > 0 ? p : q, b2 = a + z.v; if (z.v > 0) p = b2; else q = b2;
          const ya = y(a), yb = y(b2), last = z === lastP || z === lastN;
          const d = last ? vbar(x0, ya, yb, bw) : z.v > 0 ? rectPath(x0, yb + gap, bw, ya - yb - gap) : rectPath(x0, ya, bw, yb - ya - gap);
          marks += `<path d="${d}" fill="${C(z.s.slot)}" data-i="${i}"/>`;
        }
      } else S.forEach((s, k2) => { const v = s.vals[i]; if (v == null) return; marks += `<path d="${vbar(x0 + k2 * (bw + gap), base, y(v), bw)}" fill="${C(s.slot)}" data-i="${i}"/>`; });
      if (S.length === 1 && n <= 16 && S[0].vals[i] != null && band > 26) { const v = S[0].vals[i]; labels += `<text x="${cx(i)}" y="${v >= 0 ? y(v) - 6 : y(v) + 14}" text-anchor="middle" class="vl">${esc(fmtVal(v, S[0].info))}</text>`; }
    }
  } else {
    const cum = new Array(n).fill(0);
    const layers = S.map(s => {
      const top = s.vals.map((v, i) => v == null ? null : stack ? cum[i] + v : v);
      const bot = s.vals.map((v, i) => stack ? cum[i] : Math.max(T.lo, Math.min(T.hi, 0)));
      if (stack) s.vals.forEach((v, i) => { if (v != null) cum[i] += v; });
      return { s, top, bot };
    });
    const runs = arr => { const out = []; let curr = []; arr.forEach((v, i) => { if (v == null) { if (curr.length) out.push(curr); curr = []; } else curr.push(i); }); if (curr.length) out.push(curr); return out; };
    const order = stack ? layers.slice().reverse() : layers;
    if (view === 'area') for (const L of order) for (const r of runs(L.top)) {
      const up = r.map(i => `${cx(i)},${y(L.top[i])}`), dn = r.slice().reverse().map(i => `${cx(i)},${y(L.bot[i])}`);
      marks += `<path d="M${up.join('L')}L${dn.join('L')}Z" fill="${C(L.s.slot)}" opacity="${stack ? 0.22 : 0.1}"/>`;
    }
    for (const L of layers) for (const r of runs(L.top)) {
      if (r.length > 1) marks += `<path d="M${r.map(i => `${cx(i)},${y(L.top[i])}`).join('L')}" fill="none" stroke="${C(L.s.slot)}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`;
    }
    const dots = n <= 40;
    for (const L of layers) L.top.forEach((v, i) => { if (v == null) return; const lone = (L.top[i - 1] == null) && (L.top[i + 1] == null); if (dots || lone || (endLbl && i === n - 1)) marks += `<circle cx="${cx(i)}" cy="${y(v)}" r="4" fill="${C(L.s.slot)}" class="dot" data-i="${i}"/>`; });
    if (endLbl && S[0].vals[n - 1] != null) labels += `<text x="${cx(n - 1) + 9}" y="${y(layers[0].top[n - 1]) + 4}" class="vl">${esc(fmtVal(S[0].vals[n - 1], S[0].info))}</text>`;
  }
  // hover: one hit band per category, as tall as the plot
  let hits = view === 'bar' ? '' : `<line class="xh" x1="0" x2="0" y1="${mt}" y2="${mt + ph}"/>`;
  for (let i = 0; i < n; i++) {
    const w = view === 'bar' ? band : n === 1 ? pw : pw / (n - 1), x = view === 'bar' ? ml + band * i : cx(i) - w / 2;
    hits += `<rect class="hit" x="${Math.max(ml - 6, x)}" y="${mt}" width="${Math.max(1, Math.min(w, ml + pw + 6 - Math.max(ml - 6, x)))}" height="${ph}" data-k="${i}" data-cx="${cx(i)}"/>`;
  }
  const label = `${viewName(view)} chart of ${S.map(s => s.name).join(', ')} by ${m.xName || 'row'}`;
  return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(label)}">${g}${marks}${labels}${hits}</svg>${legend(m, view === 'bar' ? 'rect' : view)}${note(m)}`;
}

/* ---------- horizontal bars ---------- */
function barsChart(m, W, stacked) {
  const n = m.labels.length, S = m.series;
  if (!S.length) return empty('Add a column of numbers to draw this chart.');
  if (!S.some(s => s.vals.some(v => v != null))) return empty('Type some numbers into the table to draw this chart.');
  const stack = stacked && S.length > 1, k = stack ? 1 : S.length, gap = 2;
  const bh = k === 1 ? 18 : Math.max(8, Math.min(14, 40 / k)), rowH = bh * k + gap * (k - 1) + 12;
  let lo = 0, hi = 0;
  for (let i = 0; i < n; i++) { if (stack) { let p = 0, q = 0; for (const s of S) { const v = s.vals[i] || 0; if (v >= 0) p += v; else q += v; } hi = Math.max(hi, p); lo = Math.min(lo, q); } else for (const s of S) { const v = s.vals[i]; if (v != null) { hi = Math.max(hi, v); lo = Math.min(lo, v); } } }
  const T = niceTicks(lo, hi, W < 420 ? 3 : 5), info = S[0].info, af = axisFmt(T.t, S.length === 1 ? info : null);
  const lw = Math.min(W * 0.36, Math.max(...m.labels.map(l => tw(l, 13))) + 12);
  const valLbl = S.length === 1;
  const mr = valLbl ? Math.min(90, Math.max(...S[0].vals.map(v => tw(fmtVal(v, info))))) + 12 : 14;
  const ml = lw, mt = 6, mb = 26, pw = Math.max(40, W - ml - mr), H = mt + n * rowH + mb;
  const x = v => ml + (v - T.lo) / (T.hi - T.lo) * pw, base = x(Math.max(T.lo, Math.min(T.hi, 0)));
  let g = '', marks = '', hits = '';
  for (const t of T.t) g += `<line y1="${mt}" y2="${mt + n * rowH}" x1="${x(t)}" x2="${x(t)}" class="${t === 0 ? 'ax' : 'gr'}"/><text y="${H - 8}" x="${x(t)}" text-anchor="middle" class="tk">${esc(af(t))}</text>`;
  for (let i = 0; i < n; i++) {
    const y0 = mt + i * rowH + 6;
    g += `<text x="${lw - 10}" y="${y0 + (rowH - 12) / 2 + 4}" text-anchor="end" class="tk lb">${esc(fit(m.labels[i], lw - 14))}</text>`;
    if (stack) {
      let p = 0, q = 0; const segs = S.map(s => ({ s, v: s.vals[i] || 0 })).filter(z => z.v);
      const lastP = segs.filter(z => z.v > 0).pop(), lastN = segs.filter(z => z.v < 0).pop();
      for (const z of segs) {
        const a = z.v > 0 ? p : q, b2 = a + z.v; if (z.v > 0) p = b2; else q = b2;
        const xa = x(a), xb = x(b2), last = z === lastP || z === lastN;
        const d = last ? hbar(y0, xa, xb, bh) : z.v > 0 ? rectPath(xa, y0, xb - xa - gap, bh) : rectPath(xb + gap, y0, xa - xb - gap, bh);
        marks += `<path d="${d}" fill="${C(z.s.slot)}" data-i="${i}"/>`;
      }
    } else S.forEach((s, k2) => { const v = s.vals[i]; if (v == null) return; marks += `<path d="${hbar(y0 + k2 * (bh + gap), base, x(v), bh)}" fill="${C(s.slot)}" data-i="${i}"/>`; });
    if (valLbl && S[0].vals[i] != null) { const v = S[0].vals[i]; marks += `<text x="${v >= 0 ? x(v) + 6 : x(v) - 6}" y="${y0 + bh / 2 + 4}" text-anchor="${v >= 0 ? 'start' : 'end'}" class="vl">${esc(fmtVal(v, info))}</text>`; }
    hits += `<rect class="hit" x="0" y="${mt + i * rowH}" width="${W}" height="${rowH}" data-k="${i}"/>`;
  }
  return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(`Bar chart of ${S.map(s => s.name).join(', ')} by ${m.xName || 'row'}`)}">${g}${marks}${hits}</svg>${legend(m, 'rect')}${note(m)}`;
}

/* ---------- pie and donut: one number column, rows are the slices ---------- */
function slices(m) {
  const s = m.series[0]; if (!s) return null;
  let parts = m.labels.map((l, i) => ({ l, v: s.vals[i], raw: s.raw[i], i })).filter(p => p.v != null && p.v > 0);
  parts.forEach((p, k) => { p.slot = k % 8 + 1; });
  if (parts.length > 8) {
    const keep = new Set(parts.slice().sort((a, b) => b.v - a.v).slice(0, 7).map(p => p.i));
    const rest = parts.filter(p => !keep.has(p.i));
    parts = parts.filter(p => keep.has(p.i)); parts.forEach((p, k) => { p.slot = k + 1; });
    parts.push({ l: `Other (${rest.length})`, v: rest.reduce((a, p) => a + p.v, 0), raw: '', i: -1, slot: 0, other: rest.map(p => p.l) });
  }
  const tot = parts.reduce((a, p) => a + p.v, 0);
  return { s, parts, tot, skipped: m.labels.length - parts.reduce((a, p) => a + (p.other ? p.other.length : 1), 0) };
}
const DARK_INK = { 4: 1 };   // yellow takes near-black labels; every other slot takes white
function pieChart(m, W, donut) {
  const P = slices(m);
  if (!P) return empty('Add a column of numbers to draw this chart.');
  if (!P.parts.length) return empty('Type some positive numbers into the table to draw this chart.');
  const narrow = W < 500, D = Math.round(Math.min(narrow ? W * 0.72 : W * 0.42, 260)), R = D / 2, r0 = donut ? R * 0.58 : 0, c = R + 2;
  let a0 = -Math.PI / 2, paths = '';
  const pt = (rad, a) => [c + rad * Math.cos(a), c + rad * Math.sin(a)];
  P.parts.forEach((p, k) => {
    const frac = p.v / P.tot, a1 = a0 + frac * Math.PI * 2, large = a1 - a0 > Math.PI ? 1 : 0, fill = p.slot ? C(p.slot) : 'var(--sother)';
    let d;
    if (frac >= 0.9999) d = donut ? `M${c - R},${c}a${R},${R} 0 1,0 ${2 * R},0a${R},${R} 0 1,0 ${-2 * R},0M${c - r0},${c}a${r0},${r0} 0 1,1 ${2 * r0},0a${r0},${r0} 0 1,1 ${-2 * r0},0` : `M${c - R},${c}a${R},${R} 0 1,0 ${2 * R},0a${R},${R} 0 1,0 ${-2 * R},0`;
    else {
      const [x0, y0] = pt(R, a0), [x1, y1] = pt(R, a1);
      if (donut) { const [x2, y2] = pt(r0, a1), [x3, y3] = pt(r0, a0); d = `M${x0},${y0}A${R},${R} 0 ${large} 1 ${x1},${y1}L${x2},${y2}A${r0},${r0} 0 ${large} 0 ${x3},${y3}Z`; }
      else d = `M${c},${c}L${x0},${y0}A${R},${R} 0 ${large} 1 ${x1},${y1}Z`;
    }
    paths += `<path d="${d}" fill="${fill}" fill-rule="evenodd" class="sl" data-i="${k}" data-k="${k}"/>`;
    // the share inside the slice, only where it fits
    const mid = (a0 + a1) / 2, lr = donut ? (R + r0) / 2 : R * 0.64, [lx, ly] = pt(lr, mid), pctTxt = Math.round(frac * 100) + '%';
    const room = (a1 - a0) * lr, thick = donut ? R - r0 : R;
    if (room > tw(pctTxt, 12) + 10 && thick > 26) paths += `<text x="${lx}" y="${ly + 4}" text-anchor="middle" class="pin${DARK_INK[p.slot] ? ' dk' : ''}">${pctTxt}</text>`;
    a0 = a1;
  });
  const info = P.s.info;
  const centre = donut ? `<text x="${c}" y="${c + 2}" text-anchor="middle" class="ctr">${esc(fmtVal(P.tot, info))}</text><text x="${c}" y="${c + 20}" text-anchor="middle" class="ctr2">${esc(fit(P.s.name, r0 * 1.6))}</text>` : '';
  const svg = `<svg viewBox="0 0 ${D + 4} ${D + 4}" width="${D + 4}" height="${D + 4}" role="img" aria-label="${esc(`${donut ? 'Donut' : 'Pie'} chart of ${P.s.name} by ${m.xName || 'row'}`)}">${paths}${centre}</svg>`;
  const lg = `<div class="plg">${P.parts.map((p, k) => `<div data-k="${k}" class="plr"><i style="background:${p.slot ? C(p.slot) : 'var(--sother)'}"></i><span class="pn">${esc(p.l)}</span><b>${esc(p.raw || fmtVal(p.v, info))}</b><small>${(p.v / P.tot * 100).toFixed(p.v / P.tot < 0.1 ? 1 : 0)}%</small></div>`).join('')}</div>`;
  const skip = P.skipped > 0 ? `<div class="dnote">${P.skipped} row${P.skipped === 1 ? '' : 's'} left out (empty, zero or negative)</div>` : '';
  const many = m.series.length > 1 ? `<div class="dnote">Showing ${esc(P.s.name)}. A ${donut ? 'donut' : 'pie'} draws one number column: choose which by switching the others off in ⚙ settings.</div>` : '';
  return `<div class="pie${narrow ? ' nar' : ''}">${svg}${lg}</div>${skip}${many}`;
}

/* ---------- scatter: the first two number columns against each other ---------- */
function scatterChart(m, W) {
  const [sx, sy] = m.series;
  if (!sx || !sy) return empty('A scatter chart needs two columns of numbers: one across, one up.');
  const pts = m.labels.map((l, i) => ({ l, x: sx.vals[i], y: sy.vals[i], i })).filter(p => p.x != null && p.y != null);
  if (!pts.length) return empty('Type numbers into both columns to draw this chart.');
  const X = niceTicks(Math.min(...pts.map(p => p.x)), Math.max(...pts.map(p => p.x)), W < 420 ? 4 : 6), Y = niceTicks(Math.min(...pts.map(p => p.y)), Math.max(...pts.map(p => p.y)), 5);
  const fx = axisFmt(X.t, sx.info), fy = axisFmt(Y.t, sy.info);
  const H = Math.round(Math.max(240, Math.min(360, W * 0.56)));
  const ml = Math.max(...Y.t.map(t => tw(fy(t)))) + 12, mr = 16, mt = 22, mb = 42, pw = W - ml - mr, ph = H - mt - mb;
  const x = v => ml + (v - X.lo) / (X.hi - X.lo) * pw, y = v => mt + ph - (v - Y.lo) / (Y.hi - Y.lo) * ph;
  let g = '';
  for (const t of Y.t) g += `<line x1="${ml}" x2="${ml + pw}" y1="${y(t)}" y2="${y(t)}" class="${t === Y.lo ? 'ax' : 'gr'}"/><text x="${ml - 8}" y="${y(t) + 4}" text-anchor="end" class="tk">${esc(fy(t))}</text>`;
  for (const t of X.t) g += `<line y1="${mt}" y2="${mt + ph}" x1="${x(t)}" x2="${x(t)}" class="${t === X.lo ? 'ax' : 'gr'}"/><text y="${mt + ph + 17}" x="${x(t)}" text-anchor="middle" class="tk">${esc(fx(t))}</text>`;
  g += `<text x="${ml + pw}" y="${H - 6}" text-anchor="end" class="at">${esc(sx.name)} →</text><text x="${ml - 8}" y="${12}" class="at">↑ ${esc(sy.name)}</text>`;
  const dots = pts.map(p => `<circle cx="${x(p.x)}" cy="${y(p.y)}" r="5" fill="${C(1)}" class="dot" data-i="${p.i}"/>`).join('');
  const hits = pts.map(p => `<circle cx="${x(p.x)}" cy="${y(p.y)}" r="12" class="hit" data-k="${p.i}"/>`).join('');
  return `<svg viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(`Scatter chart of ${sy.name} against ${sx.name}`)}">${g}${dots}${hits}</svg>${m.series.length > 2 ? `<div class="dnote">Uses the first two number columns: ${esc(sx.name)} across, ${esc(sy.name)} up.</div>` : ''}`;
}

/* ---------- progress: each row's first number against the second (its target), or against 100% ---------- */
function meterChart(m) {
  const [sv, st] = m.series;
  if (!sv) return empty('Add a column of numbers to show progress.');
  const vals = sv.vals.filter(v => v != null); if (!vals.length) return empty('Type some numbers into the table to show progress.');
  const pctMode = !st && (sv.info.unit === '%' || Math.max(...vals) <= 100);
  const maxAll = Math.max(...vals);
  return `<div class="mtr">${m.labels.map((l, i) => {
    const v = sv.vals[i]; if (v == null) return '';
    const tgt = st ? st.vals[i] : pctMode ? 100 : maxAll;
    const f = tgt ? Math.max(0, Math.min(1, v / tgt)) : 0;
    const fig = st ? `${esc(sv.raw[i])} <small>of ${esc(st.raw[i] || '–')}</small>` : pctMode ? esc(sv.info.unit === '%' ? sv.raw[i] : trimNum(v, 1) + '%') : esc(sv.raw[i]);
    return `<div class="mr"><span class="mn">${esc(l)}</span><span class="mt" role="meter" aria-label="${esc(l)}" aria-valuemin="0" aria-valuemax="${tgt || 0}" aria-valuenow="${v}"><span style="width:${(f * 100).toFixed(2)}%"></span></span><span class="mv">${fig}${st && tgt ? ` <small>· ${Math.round(v / tgt * 100)}%</small>` : ''}</span></div>`;
  }).join('')}</div>`;
}

/* ---------- cards: a stat tile per row ---------- */
function cardsChart(m) {
  const [s0, ...more] = m.series;
  if (!s0) return empty('Add a column of numbers to show cards.');
  return `<div class="dcards">${m.labels.map((l, i) => s0.raw[i] || more.some(s => s.raw[i]) ? `<div class="dcard"><span>${esc(l)}</span><b>${esc(s0.raw[i] || '–')}</b>${more.map(s => s.raw[i] ? `<small>${esc(s.name)}: ${esc(s.raw[i])}</small>` : '').join('')}</div>` : '').join('')}</div>`;
}

function render(b, W) {
  const view = VIEW_IDS.includes(b.view) ? b.view : 'table';
  if (view === 'table') return '';
  const m = model(b), opt = b.opt || {};
  W = Math.max(260, Math.round(W || 640));
  if (!m.rows.length) return empty('Type into the table below to draw this chart.');
  if (view === 'bar' || view === 'line' || view === 'area') return xyChart(m, view, W, !!opt.stack);
  if (view === 'hbar') return barsChart(m, W, !!opt.stack);
  if (view === 'pie' || view === 'donut') return pieChart(m, W, view === 'donut');
  if (view === 'scatter') return scatterChart(m, W);
  if (view === 'meter') return meterChart(m);
  if (view === 'cards') return cardsChart(m);
  return '';
}

/* what the tooltip says for mark k: the value leads, the name follows */
function tip(b, k) {
  const m = model(b), view = b.view;
  if (view === 'pie' || view === 'donut') {
    const P = slices(m); const p = P && P.parts[k]; if (!p) return null;
    const rows = [{ v: p.raw || fmtVal(p.v, P.s.info), n: P.s.name, slot: p.slot, sq: 1 }, { v: (p.v / P.tot * 100).toFixed(1) + '%', n: 'of the total' }];
    if (p.other) rows.push({ v: '', n: p.other.slice(0, 6).join(', ') + (p.other.length > 6 ? '…' : '') });
    return { t: p.l, rows };
  }
  if (k < 0 || k >= m.labels.length) return null;
  if (view === 'scatter') { const [sx, sy] = m.series; if (!sx || !sy) return null; return { t: m.labels[k], rows: [{ v: sx.raw[k], n: sx.name }, { v: sy.raw[k], n: sy.name }] }; }
  const rows = m.series.map(s => ({ v: s.raw[k] || '–', n: s.name, slot: s.slot, sq: view !== 'line' }));
  if ((b.opt || {}).stack && m.series.length > 1 && STACKABLE[view]) rows.push({ v: fmtVal(m.series.reduce((a, s) => a + (s.vals[k] || 0), 0), m.series[0].info), n: 'Total' });
  return { t: m.labels[k], rows };
}

/* ---------- hover: one tooltip for every chart under root ---------- */
function attachTips(root, getBlock) {
  let el = null, curSvg = null;
  const hide = () => { if (el) el.hidden = true; if (curSvg) { curSvg.classList.remove('hl'); for (const x of curSvg.querySelectorAll('.on')) x.classList.remove('on'); const xh = curSvg.querySelector('.xh'); if (xh) xh.style.display = ''; } curSvg = null; };
  const show = (e, hit) => {
    const blk = hit.closest('[data-id]'); const b = blk && getBlock(blk.dataset.id); if (!b) return hide();
    const k = +hit.dataset.k, t = tip(b, k); if (!t) return hide();
    if (!el) { el = document.createElement('div'); el.className = 'dtip'; el.setAttribute('role', 'tooltip'); document.body.appendChild(el); }
    el.replaceChildren();
    const h = document.createElement('div'); h.className = 'tt'; h.textContent = t.t; el.appendChild(h);
    for (const r of t.rows) {
      const row = document.createElement('div'); row.className = 'tr';
      if (r.slot != null) { const i = document.createElement('i'); i.className = r.sq ? 'sq' : 'ln'; i.style.background = r.slot ? C(r.slot) : 'var(--sother)'; row.appendChild(i); }
      if (r.v) { const v = document.createElement('b'); v.textContent = r.v; row.appendChild(v); }
      const n = document.createElement('span'); n.textContent = r.n; row.appendChild(n);
      el.appendChild(row);
    }
    el.hidden = false;
    const svg = hit.closest('svg') || hit.closest('.pie');
    if (curSvg && curSvg !== svg) hide();
    curSvg = svg; el.hidden = false;
    if (svg) {
      svg.classList.add('hl'); for (const x of svg.querySelectorAll('.on')) x.classList.remove('on');
      const chart = hit.closest('.dtc'); if (chart) for (const x of chart.querySelectorAll(`[data-i="${k}"]`)) x.classList.add('on');
      const xh = svg.querySelector && svg.querySelector('.xh'); if (xh && hit.dataset.cx) { xh.setAttribute('x1', hit.dataset.cx); xh.setAttribute('x2', hit.dataset.cx); xh.style.display = 'inline'; }
    }
    const pad = 14, w = el.offsetWidth, hh = el.offsetHeight;
    let x = e.clientX + pad, y = e.clientY + pad;
    if (x + w > innerWidth - 6) x = e.clientX - w - pad; if (y + hh > innerHeight - 6) y = e.clientY - hh - pad;
    el.style.left = Math.max(6, x) + 'px'; el.style.top = Math.max(6, y) + 'px';
  };
  root.addEventListener('pointermove', e => { const hit = e.target.closest && e.target.closest('.dtc [data-k]'); if (hit) show(e, hit); else if (curSvg || (el && !el.hidden)) hide(); });
  root.addEventListener('pointerleave', hide);
  addEventListener('scroll', hide, true);
  root.addEventListener('pointerdown', e => { const hit = e.target.closest && e.target.closest('.dtc [data-k]'); if (hit && e.pointerType !== 'mouse') show(e, hit); });
}

/* ---------- getting tables in and out ---------- */
function parseDelimited(text, delim) {
  text = String(text || '').replace(/\r\n?/g, '\n').replace(/\n+$/, '');
  if (!delim) { const first = text.split('\n').slice(0, 5).join('\n'); delim = first.includes('\t') ? '\t' : (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ','; }
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; continue; }
    if (ch === '"' && cell === '') q = true;
    else if (ch === delim) { row.push(cell); cell = ''; }
    else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  row.push(cell); rows.push(row);
  return rows.map(r => r.map(c => c.trim()));
}
/* looks like cells copied from a spreadsheet: tabs, at least two rows, the same number of columns */
function looksLikeGrid(text) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n');
  if (lines.length < 2 || !lines.every(l => l.includes('\t'))) return false;
  const n = lines[0].split('\t').length; return n >= 2 && lines.every(l => l.split('\t').length === n);
}
function tablesFromHtml(html) {
  const t = document.createElement('template'); t.innerHTML = String(html || '');
  const out = [];
  for (const tb of t.content.querySelectorAll('table')) {
    if (tb.parentElement && tb.parentElement.closest('table')) continue;
    const grid = [];
    [...tb.rows].forEach((tr, ri) => {
      grid[ri] = grid[ri] || []; let ci = 0;
      for (const td of tr.cells) {
        while (grid[ri][ci] != null) ci++;
        const txt = (td.innerText || td.textContent || '').replace(/\s+/g, ' ').trim();
        const cs = Math.min(20, +td.colSpan || 1), rs = Math.min(50, +td.rowSpan || 1);
        for (let a = 0; a < rs; a++) for (let b2 = 0; b2 < cs; b2++) { grid[ri + a] = grid[ri + a] || []; grid[ri + a][ci + b2] = a === 0 && b2 === 0 ? txt : ''; }
        ci += cs;
      }
    });
    const w = Math.max(0, ...grid.map(r => r.length));
    const rows = grid.map(r => Array.from({ length: w }, (_, j) => r[j] ?? '')).filter(r => r.some(Boolean));
    if (rows.length && w) out.push(rows);
  }
  return out;
}
const csvCell = c => /[",\n;]/.test(c) ? '"' + String(c).replace(/"/g, '""') + '"' : String(c);
function toCSV(b) { return [(b.cols || []).map(c => c.name || ''), ...(b.rows || [])].map(r => r.map(c => csvCell(c ?? '')).join(',')).join('\r\n') + '\r\n'; }

window.SBCharts = { VIEWS, VIEW_IDS, STACKABLE, viewName, parseNum, numOf, colInfo, model, render, tip, attachTips, parseDelimited, looksLikeGrid, tablesFromHtml, toCSV, fmtVal, compact };
})();
