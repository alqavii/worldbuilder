/* "What's being worked on": words added each day, one lane per scrapbook (country).
   Each day's bar is split into one block per page, with a small gap between blocks, so a tall
   bar made of one block is one page getting a lot of work and a bar of many thin blocks is a
   spread of small edits. Every block in a lane has the scrapbook's colour.
   Data: GET /api/activity -> {pages: {<page path>: [[t, words, new?], ...]}} (see api/activity.js).
   Usage: Activity.mount(sectionAfter, worlds, fetchPromise), where worlds is Project stats'
   [{id, name, accent, pages: [{id, title, section}]}]. Rows with data-go="<book>|<page>" open the page. */
(() => {
const DAY = 86400000;
const RANGES = [14, 30, 90];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = n => Math.round(n).toLocaleString();
const short = n => n >= 9950 ? Math.round(n / 1000) + 'k' : n >= 1000 ? (Math.round(n / 100) / 10) + 'k' : String(Math.round(n));
const midnight = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const addDays = (t, n) => { const d = new Date(t); d.setDate(d.getDate() + n); return d.getTime(); };   // DST-safe
const dayName = (t, long) => new Date(t).toLocaleDateString(undefined, long ? { weekday: 'long', day: 'numeric', month: 'long' } : { weekday: 'short', day: 'numeric', month: 'short' });
const LS = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} } };

const STYLE = `
.act .acthead{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:6px}
.act .acthead .stn{margin:0;max-width:62ch}
.actr{display:inline-flex;border:1px solid var(--line);border-radius:9px;padding:2px;gap:2px;flex:none}
.actr button{border:0;background:none;border-radius:7px;padding:5px 10px;font-size:13px;font-weight:600;color:var(--mute);cursor:pointer}
.actr button[aria-pressed=true]{background:var(--accsoft);color:var(--acc)}
.actlane{margin-top:14px}
.actlt{display:flex;align-items:center;gap:8px;font-size:13.5px;margin-bottom:6px;min-width:0}
.actlt i{width:10px;height:10px;border-radius:50%;background:var(--w);flex:none}
.actlt b{font:650 17px/1.2 Newsreader,Georgia,serif}
.actlt span{color:var(--mute);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.actg{position:relative;display:flex;align-items:flex-end;gap:var(--cg);height:var(--lh);border-bottom:1px solid var(--line);
  background:repeating-linear-gradient(to top,transparent 0 calc(var(--lh)/2 - 1px),color-mix(in srgb,var(--line) 55%,transparent) calc(var(--lh)/2 - 1px) calc(var(--lh)/2))}
.actg .none{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:var(--mute);font-size:13px;pointer-events:none}
.actc{flex:1;min-width:0;height:100%;border:0;padding:0;background:none;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;cursor:pointer;border-radius:5px 5px 0 0;position:relative}
.actc:hover{background:color-mix(in srgb,var(--w) 7%,transparent)}
.actc.sel{background:color-mix(in srgb,var(--w) 9%,transparent)}
.actc:focus-visible{outline:2px solid var(--w);outline-offset:1px}
.actn{font-size:11px;line-height:1;color:var(--mute);margin-bottom:3px;font-variant-numeric:tabular-nums;white-space:nowrap}
.actc.sel .actn{color:var(--ink);font-weight:600}
.acts{width:100%;max-width:40px;display:flex;flex-direction:column-reverse;gap:2px;position:relative}
.acts span{display:block;min-height:2px;background:var(--w);border-radius:2px}
.acts span:last-child{border-radius:4px 4px 2px 2px}
.acts.clip::after{content:"";position:absolute;left:-3px;right:-3px;top:9px;height:5px;background:var(--bg);transform:skewY(-14deg)}
.actax{display:flex;gap:var(--cg);margin-top:5px}
.actax span{flex:1;min-width:0;font-size:11.5px;color:var(--mute);text-align:center;white-space:nowrap;display:flex;justify-content:center;overflow:visible}
.actax span.today{color:var(--ink);font-weight:600}
.actd{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:28px;margin-top:22px;padding-top:18px;border-top:1px solid var(--line)}
@media(max-width:860px){.actd{grid-template-columns:minmax(0,1fr)}}
.actd h3{font:650 19px/1.2 Newsreader,Georgia,serif;margin:0 0 4px}
.actd .stn{margin-bottom:10px}
.actw{display:flex;align-items:center;gap:7px;font-size:12.5px;font-weight:600;color:var(--mute);text-transform:uppercase;letter-spacing:.04em;margin:14px 0 7px}
.actw:first-of-type{margin-top:4px}
.actw i{width:8px;height:8px;border-radius:50%}
.actd .hbr small{color:var(--mute);font-weight:400;margin-left:6px}
.actd .hbl{gap:0}
.actnew{display:inline-block;font-size:10.5px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;border-radius:5px;padding:1px 5px;margin-left:7px;background:color-mix(in srgb,var(--w) 16%,transparent);color:var(--w);flex:none}
.acted{color:var(--mute);font-size:12.5px}
`;
function injectCss() {
  if (document.getElementById('act-css')) return;
  const s = document.createElement('style'); s.id = 'act-css'; s.textContent = STYLE; document.head.appendChild(s);
}

/* page path -> {w, p} for every page that is in a scrapbook's page list */
function pageIndex(W) {
  const m = new Map();
  for (const w of W) for (const p of w.pages) m.set((w.id === 'main' ? 'pages/' : 'books/' + w.id + '/pages/') + p.id, { w, p });
  return m;
}

/* per scrapbook: day -> page id -> {add, cut, rounds, isNew} */
function bucket(W, data) {
  const idx = pageIndex(W);
  const by = new Map(W.map(w => [w.id, new Map()]));
  for (const [path, rounds] of Object.entries((data && data.pages) || {})) {
    const hit = idx.get(path); if (!hit) continue;
    const days = by.get(hit.w.id);
    for (const [t, n, isNew] of rounds) {
      if (!isFinite(t)) continue;
      const k = midnight(t);
      let d = days.get(k); if (!d) days.set(k, d = new Map());
      let e = d.get(hit.p.id); if (!e) d.set(hit.p.id, e = { p: hit.p, w: hit.w, add: 0, cut: 0, rounds: 0, isNew: false });
      if (n > 0) e.add += n; else e.cut -= n;
      e.rounds++; if (isNew) e.isNew = true;
    }
  }
  return by;
}

function mount(after, W, dataP) {
  if (!after || !after.parentNode) return;
  injectCss();
  const el = document.createElement('section');
  el.className = 'stc act';
  el.innerHTML = '<h2>What\'s being worked on</h2><p class="stn">Loading the writing history…</p>';
  after.after(el);
  Promise.resolve(dataP).then(data => {
    if (!el.isConnected) return;
    if (!data || !data.pages) { el.innerHTML = '<h2>What\'s being worked on</h2><p class="stn">The writing history isn\'t available right now (it needs the shared store). Try again when you\'re online.</p>'; return; }
    const st = { range: RANGES.includes(+LS.get('sb.actRange')) ? +LS.get('sb.actRange') : 14, sel: null, by: bucket(W, data) };
    render(el, W, st);
    el.addEventListener('click', e => {
      const r = e.target.closest('[data-range]');
      if (r) { st.range = +r.dataset.range; LS.set('sb.actRange', st.range); st.sel = null; render(el, W, st); return; }
      const c = e.target.closest('[data-day]');
      if (c) { st.sel = +c.dataset.day; render(el, W, st); const f = el.querySelector(`[data-day="${c.dataset.day}"][data-lane="${CSS.escape(c.dataset.lane)}"]`); if (f) f.focus({ preventScroll: true }); }
    });
  });
}

function render(el, W, st) {
  const today = midnight(Date.now());
  const days = []; for (let i = st.range - 1; i >= 0; i--) days.push(addDays(today, -i));
  const inRange = new Set(days);
  // totals per lane and day
  const lanes = W.map(w => {
    const dm = st.by.get(w.id) || new Map();
    const cols = days.map(k => {
      const pages = [...(dm.get(k) || new Map()).values()];
      return { k, pages, add: pages.reduce((a, e) => a + e.add, 0) };
    });
    const touched = new Map();
    for (const c of cols) for (const e of c.pages) { const t = touched.get(e.p.id) || { p: e.p, w, add: 0, days: 0, isNew: false }; t.add += e.add; t.days++; if (e.isNew) t.isNew = true; touched.set(e.p.id, t); }
    return { w, cols, add: cols.reduce((a, c) => a + c.add, 0), touched };
  });
  // one scale for every lane, so the scrapbooks can be compared; a lone giant day (an import) is cut off
  const tots = lanes.flatMap(l => l.cols.map(c => c.add)).filter(n => n > 0).sort((a, b) => b - a);
  let cap = tots[0] || 1;
  if (tots.length > 1 && tots[0] > tots[1] * 3) cap = tots[1] * 1.4;
  const busiest = days.map(k => ({ k, n: lanes.reduce((a, l) => a + l.cols.find(c => c.k === k).add, 0) })).sort((a, b) => b.n - a.n)[0];
  if (st.sel == null || !inRange.has(st.sel)) {
    const active = days.filter(k => lanes.some(l => l.cols.find(c => c.k === k).pages.length));
    st.sel = active.length ? active[active.length - 1] : today;
  }
  const mobile = matchMedia('(max-width:600px)').matches;
  const LH = mobile ? 92 : 118, CG = st.range > 30 ? 1 : st.range > 14 ? 2 : (mobile ? 3 : 5);
  const total = lanes.reduce((a, l) => a + l.add, 0);
  const pagesTouched = lanes.reduce((a, l) => a + l.touched.size, 0);
  const newN = lanes.reduce((a, l) => a + [...l.touched.values()].filter(t => t.isNew).length, 0);
  const showN = st.range <= 14;

  let h = `<div class="acthead"><div><h2>What's being worked on</h2><p class="stn">Words added each day, by scrapbook. Each block in a bar is one page, with a gap between pages; taller means more words. ${total ? `In the last ${st.range} days: <b>${fmt(total)} words</b> across ${pagesTouched} page${pagesTouched === 1 ? '' : 's'}${newN ? `, ${newN} of them new` : ''}. Busiest day: <b>${esc(dayName(busiest.k))}</b> (${fmt(busiest.n)}).` : `Nothing was written in the last ${st.range} days.`} Tap a day to see its pages.</p></div>
    <div class="actr" role="group" aria-label="Time range">${RANGES.map(r => `<button data-range="${r}" aria-pressed="${r === st.range}">${r} days</button>`).join('')}</div></div>`;
  h += `<div style="--lh:${LH}px;--cg:${CG}px">`;
  for (const l of lanes) {
    const n = l.touched.size, nn = [...l.touched.values()].filter(t => t.isNew).length;
    h += `<div class="actlane" style="--w:${l.w.accent}"><div class="actlt"><i></i><b>${esc(l.w.name)}</b><span>${l.add ? `+${fmt(l.add)} words · ${n} page${n === 1 ? '' : 's'}${nn ? ` · ${nn} new` : ''}` : n ? `${n} page${n === 1 ? '' : 's'} edited, no words added` : 'nothing written'}</span></div><div class="actg">`;
    for (const c of l.cols) {
      const segs = c.pages.filter(e => e.add > 0).sort((a, b) => b.add - a.add);
      const clip = c.add > cap;
      const room = LH - (showN ? 16 : 4), gaps = 2 * Math.max(0, segs.length - 1);
      const hpx = segs.length ? (clip ? room : Math.max(2 * segs.length, c.add / cap * room)) + gaps : 0;
      const label = `${dayName(c.k)}: ${c.add ? '+' + fmt(c.add) + ' words in ' + l.w.name : c.pages.length ? 'edits, no words added' : 'nothing written'}`;
      h += `<button class="actc${c.k === st.sel ? ' sel' : ''}" data-day="${c.k}" data-lane="${esc(l.w.id)}" aria-label="${esc(label)}" title="${esc(label)}">${showN && c.add ? `<span class="actn">${short(c.add)}</span>` : ''}${segs.length ? `<div class="acts${clip ? ' clip' : ''}" style="height:${hpx.toFixed(1)}px">${segs.map(e => `<span style="flex:${e.add} 1 0" title="${esc(e.p.title)}: +${fmt(e.add)} words${e.isNew ? ' (new page)' : ''}${e.cut ? `, ${fmt(e.cut)} cut` : ''} · ${esc(dayName(c.k))}"></span>`).join('')}</div>` : ''}</button>`;
    }
    if (!l.add && !n) h += `<span class="none">Nothing written in the last ${st.range} days</span>`;
    h += `</div></div>`;
  }
  // day axis
  const step = st.range <= 14 ? (mobile ? 2 : 1) : st.range <= 30 ? 7 : 14;
  h += `<div class="actax">${days.map((k, i) => {
    const back = days.length - 1 - i, d = new Date(k);
    if (back === 0) return `<span class="today">Today</span>`;
    if (back % step || (back < step / 2 && step > 1)) return '<span></span>';
    return `<span>${step >= 7 || d.getDate() === 1 || i === 0 ? d.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }) : d.getDate()}</span>`;
  }).join('')}</div></div>`;

  // the chosen day, page by page
  const sel = st.sel;
  const groups = lanes.map(l => ({ l, rows: (l.cols.find(c => c.k === sel) || { pages: [] }).pages.slice().sort((a, b) => b.add - a.add || b.rounds - a.rounds) })).filter(g => g.rows.length);
  const dayTotal = groups.reduce((a, g) => a + g.rows.reduce((b, e) => b + e.add, 0), 0);
  const dmax = Math.max(1, ...groups.flatMap(g => g.rows.map(e => e.add)));
  const row = (e, max, extra = '') => `<div class="hbr" data-go="${esc(e.w.id + '|' + e.p.id)}" role="button" tabindex="0" style="--w:${e.w.accent}"><span class="hbl" title="${esc((e.p.section ? e.p.section + ' › ' : '') + e.p.title)}"><span style="overflow:hidden;text-overflow:ellipsis">${esc(e.p.title)}</span>${e.isNew ? '<span class="actnew">new</span>' : ''}</span><span class="hbt">${e.add ? `<span class="hbf" style="width:${Math.max(1.5, e.add / max * 100)}%;background:${e.w.accent}"></span>` : ''}</span><span class="hbv">${e.add ? '+' + fmt(e.add) : `<span class="acted">${e.cut ? '−' + fmt(e.cut) : 'edited'}</span>`}${extra}</span></div>`;
  h += `<div class="actd"><div><h3>${esc(dayName(sel, true))}</h3><p class="stn">${groups.length ? `${dayTotal ? `<b>+${fmt(dayTotal)} words</b> in ` : ''}${groups.reduce((a, g) => a + g.rows.length, 0)} page${groups.reduce((a, g) => a + g.rows.length, 0) === 1 ? '' : 's'}.` : 'Nothing written this day.'}</p>`;
  for (const g of groups) h += `<div class="actw"><i style="background:${g.l.w.accent}"></i>${esc(g.l.w.name)}</div><div class="hb">${g.rows.map(e => row(e, dmax)).join('')}</div>`;
  h += `</div>`;
  // the range's most worked-on pages
  const top = lanes.flatMap(l => [...l.touched.values()]).filter(t => t.add > 0).sort((a, b) => b.add - a.add).slice(0, 12);
  h += `<div><h3>Most worked on</h3><p class="stn">The pages that gained the most words in the last ${st.range} days.</p>${top.length ? `<div class="hb">${top.map(t => row(t, top[0].add)).join('')}</div>` : '<p class="stn">No words added in this time.</p>'}</div></div>`;

  el.innerHTML = h;
}

window.Activity = { mount, bucket };
})();
