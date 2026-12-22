/* "What's being worked on" plus writing history analytics (growth, pace & streaks,
   weekly output, day/hour rhythm, and most revised pages).
   All word counts use net per-(page, day) changes so temporary pastes/deletes on the same day
   (e.g. +2,170 then -2,170) cancel out to 0 instead of inflating totals or bars.
   Every bar height is strictly proportional to word count (no per-page gap or min-height inflation).
   Data: GET /api/activity -> {seq?, pages: {<page path>: [[t, words, new?], ...]}} (see api/activity.js).
   Usage: Activity.mount(sectionAfter, worlds, fetchPromise), where worlds is Project stats'
   [{id, name, accent, pages: [{id, title, section, a}]}]. Rows with data-go="<book>|<page>" open the page. */
(() => {
const DAY = 86400000;
const RANGES = [14, 30, 90];
const GROW_RANGES = [14, 30, 90, 0]; // 0 = all tracked history
const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MILESTONES = [
  [5000, 'a long magazine article'],
  [20000, 'a short novella'],
  [47000, 'The Great Gatsby'],
  [90000, 'a typical novel'],
  [188000, 'Dune'],
  [455000, 'The Lord of the Rings'],
  [587000, 'War and Peace']
];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = n => Math.round(n).toLocaleString();
const short = n => {
  const a = Math.abs(n);
  const s = a >= 9950 ? Math.round(a / 1000) + 'k' : a >= 1000 ? (Math.round(a / 100) / 10) + 'k' : String(Math.round(a));
  return n < 0 ? '−' + s : s;
};
const midnight = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
const addDays = (t, n) => { const d = new Date(t); d.setDate(d.getDate() + n); return d.getTime(); };   // DST-safe
const mondayOf = t => addDays(midnight(t), -((new Date(t).getDay() + 6) % 7));
const dayName = (t, long) => new Date(t).toLocaleDateString(undefined, long ? { weekday: 'long', day: 'numeric', month: 'long' } : { weekday: 'short', day: 'numeric', month: 'short' });
const shortDate = t => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const hourLabel = h => h === 0 ? '12a' : h < 12 ? h + 'a' : h === 12 ? '12p' : (h - 12) + 'p';
const median = arr => {
  if (!arr.length) return 0;
  const s = arr.slice().sort((a, b) => a - b), m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
const LS = { get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} } };

const STYLE = `
.actsuite{display:block}
.act .acthead,.actgrow .acthead{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-bottom:6px}
.act .acthead .stn,.actgrow .acthead .stn{margin:0;max-width:64ch}
.actr{display:inline-flex;border:1px solid var(--line);border-radius:9px;padding:2px;gap:2px;flex:none}
.actr button{border:0;background:none;border-radius:7px;padding:5px 10px;font-size:13px;font-weight:600;color:var(--mute);cursor:pointer;white-space:nowrap}
.actr button[aria-pressed=true]{background:var(--accsoft);color:var(--acc)}
.actlane{margin-top:14px}
.actlt{display:flex;align-items:center;gap:8px;font-size:13.5px;margin-bottom:6px;min-width:0}
.actlt i{width:10px;height:10px;border-radius:50%;background:var(--w);flex:none}
.actlt b{font:650 17px/1.2 Newsreader,Georgia,serif}
.actlt span{color:var(--mute);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.actwrap{position:relative}
.actg{position:relative;display:flex;align-items:flex-end;gap:var(--cg);height:var(--lh);padding-left:38px;border-bottom:1px solid var(--line);
  background:linear-gradient(to top,transparent 0 calc(var(--room) * .5 - 1px),color-mix(in srgb,var(--line) 55%,transparent) calc(var(--room) * .5 - 1px) calc(var(--room) * .5),transparent calc(var(--room) * .5) calc(var(--room) - 1px),color-mix(in srgb,var(--line) 55%,transparent) calc(var(--room) - 1px) var(--room),transparent var(--room))}
.acttick{position:absolute;left:0;width:32px;text-align:right;font-size:10.5px;line-height:1;color:var(--mute);font-variant-numeric:tabular-nums;pointer-events:none;transform:translateY(50%)}
.actg .none{position:absolute;inset:0 0 0 38px;display:flex;align-items:center;justify-content:center;color:var(--mute);font-size:13px;pointer-events:none}
.actc{flex:1;min-width:0;height:100%;border:0;padding:0;background:none;display:flex;flex-direction:column;justify-content:flex-end;align-items:center;cursor:pointer;border-radius:5px 5px 0 0;position:relative}
.actc:hover{background:color-mix(in srgb,var(--w) 7%,transparent)}
.actc.sel{background:color-mix(in srgb,var(--w) 10%,transparent)}
.actc:focus-visible{outline:2px solid var(--w);outline-offset:1px}
.actn{font-size:10.5px;line-height:1;color:var(--mute);margin-bottom:3px;font-variant-numeric:tabular-nums;white-space:nowrap}
.actc.sel .actn{color:var(--ink);font-weight:600}
.acts{width:100%;max-width:40px;background:var(--w);border-radius:4px 4px 1px 1px;position:relative;flex:none;overflow:hidden}
.acts.clip::after{content:"";position:absolute;left:-3px;right:-3px;top:9px;height:5px;background:var(--bg);transform:skewY(-14deg)}
.actax{display:flex;gap:var(--cg);margin-top:5px;padding-left:38px}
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
/* cumulative growth area chart */
.agchart{display:grid;grid-template-columns:46px minmax(0,1fr);gap:0 8px;margin-top:10px;align-items:stretch}
.agy{position:relative;height:210px;font-size:11px;color:var(--mute);font-variant-numeric:tabular-nums}
.agy span{position:absolute;right:0;transform:translateY(-50%);white-space:nowrap;line-height:1}
.agplot{position:relative;height:210px;border-bottom:1px solid var(--line)}
.agplot svg{width:100%;height:100%;display:block;overflow:visible}
.aggrid{position:absolute;left:0;right:0;border-top:1px dashed color-mix(in srgb,var(--line) 80%,transparent);pointer-events:none}
.agms{position:absolute;left:0;right:0;border-top:1px dotted color-mix(in srgb,var(--acc) 70%,transparent);pointer-events:none}
.agms span{position:absolute;right:4px;bottom:3px;font-size:11px;font-weight:600;color:var(--acc);background:color-mix(in srgb,var(--bg) 85%,transparent);padding:0 4px;border-radius:4px}
.aghits{position:absolute;inset:0;display:flex;align-items:stretch}
.aghits i{flex:1;min-width:0;cursor:crosshair;position:relative}
.aghits i:hover{background:color-mix(in srgb,var(--ink) 5%,transparent)}
.agx{grid-column:2;display:flex;justify-content:space-between;font-size:11.5px;color:var(--mute);margin-top:6px;font-variant-numeric:tabular-nums}
.agkpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,140px),1fr));gap:10px;margin-top:14px}
.agkpi{background:var(--card);border-radius:10px;padding:11px 13px;display:flex;flex-direction:column;gap:2px;min-width:0}
.agkpi b{font:650 21px/1.1 Newsreader,Georgia,serif;color:var(--ink);font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
.agkpi span{font-size:12.5px;color:var(--ink)}
.agkpi small{font-size:11.5px;color:var(--mute)}
/* pace & streaks */
.pkpis{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-top:6px}
@media(max-width:420px){.pkpis{grid-template-columns:minmax(0,1fr)}}
.pacebox{margin-top:12px;border:1px solid var(--line);border-radius:10px;padding:12px 14px;background:color-mix(in srgb,var(--accsoft) 55%,var(--bg));font-size:13.5px;line-height:1.45;color:var(--mute)}
.pacebox b{color:var(--ink)}
/* strictly word-proportional stacked vertical bar charts (weekly, dow, hour) */
.sbars{display:flex;align-items:flex-end;gap:var(--sg,4px);height:var(--sh,150px);border-bottom:1px solid var(--line);padding-top:16px}
.scol{flex:1;min-width:0;height:100%;display:flex;flex-direction:column;justify-content:flex-end;align-items:center}
.sval{font-size:10.5px;line-height:1;color:var(--mute);margin-bottom:3px;font-variant-numeric:tabular-nums;white-space:nowrap}
.sbar{width:100%;max-width:var(--sw,38px);display:flex;flex-direction:column-reverse;border-radius:4px 4px 1px 1px;overflow:hidden;flex:none}
.sbar span{display:block;width:100%;flex-shrink:0}
.saxis{display:flex;gap:var(--sg,4px);margin-top:6px}
.saxis span{flex:1;min-width:0;font-size:11px;color:var(--mute);text-align:center;white-space:nowrap;overflow:visible;display:flex;justify-content:center}
.saxis span.peak{color:var(--ink);font-weight:600}
.actrev .hbr small{color:var(--mute);font-weight:400;margin-left:5px}
.actrev .hbv{min-width:4.4em;white-space:nowrap}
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

/* per scrapbook: day -> page id -> {p, w, net, add, cut, grossAdd, grossCut, rounds, isNew, byHour}
   add = max(0, net) and cut = max(0, -net), so same-day paste+delete cancels out to 0. */
function bucket(W, data) {
  const idx = pageIndex(W);
  const by = new Map(W.map(w => [w.id, new Map()]));
  for (const [path, rounds] of Object.entries((data && data.pages) || {})) {
    const hit = idx.get(path); if (!hit) continue;
    const days = by.get(hit.w.id);
    for (const [t, n, isNew] of rounds) {
      if (!isFinite(t)) continue;
      const k = midnight(t);
      const hr = new Date(t).getHours();
      let d = days.get(k); if (!d) days.set(k, d = new Map());
      let e = d.get(hit.p.id);
      if (!e) d.set(hit.p.id, e = { p: hit.p, w: hit.w, net: 0, add: 0, cut: 0, grossAdd: 0, grossCut: 0, rounds: 0, isNew: false, byHour: new Map() });
      e.net += n;
      if (n > 0) e.grossAdd += n; else if (n < 0) e.grossCut -= n;
      e.byHour.set(hr, (e.byHour.get(hr) || 0) + n);
      e.rounds++; if (isNew) e.isNew = true;
    }
  }
  for (const days of by.values()) {
    for (const pm of days.values()) {
      for (const e of pm.values()) {
        e.add = e.net > 0 ? e.net : 0;
        e.cut = e.net < 0 ? -e.net : 0;
      }
    }
  }
  return by;
}

/* Allocate a page-day's net positive words across the hours with positive net change
   using largest-remainder rounding, so hourly totals equal daily totals to the exact word. */
function allocateHours(e) {
  const target = e.add;
  if (!(target > 0)) return [];
  const pos = [...e.byHour.entries()].filter(([, v]) => v > 0);
  if (!pos.length) return [];
  const posSum = pos.reduce((a, [, v]) => a + v, 0);
  const raw = pos.map(([h, v]) => {
    const exact = v * target / posSum;
    const flo = Math.floor(exact);
    return { h, n: flo, frac: exact - flo };
  });
  let rem = target - raw.reduce((a, x) => a + x.n, 0);
  raw.sort((a, b) => b.frac - a.frac || a.h - b.h);
  for (let i = 0; i < rem; i++) raw[i].n++;
  return raw.filter(x => x.n > 0);
}

/* Pure height helper: strictly proportional to words added, never inflated by page count. */
function barHeight(add, cap, room) {
  if (!(add > 0)) return { hpx: 0, clip: false };
  const clip = add > cap;
  return { hpx: clip ? room : Math.max(2, add / cap * room), clip };
}

/* Compute cumulative word counts per world from the start of startDay (end of startDay - 1)
   through the end of today, anchored to live page totals.
   So endTot - startTot ALWAYS equals the exact net words added in [startDay .. today]. */
function buildSeries(W, by, startDay, today) {
  const days = [];
  for (let d = startDay; d <= today; d = addDays(d, 1)) days.push(d);
  // points[0] = baseline right before startDay; points[i + 1] = end of days[i]
  const points = [addDays(startDay, -1), ...days];
  const perWorld = new Map();
  for (const w of W) {
    const dm = by.get(w.id) || new Map();
    const netByDay = new Map();
    for (const [k, pm] of dm) {
      let net = 0;
      for (const e of pm.values()) net += e.net;
      netByDay.set(k, net);
    }
    const live = w.pages.reduce((a, p) => a + (p.a && p.a.words ? p.a.words.length : 0), 0);
    const arr = new Array(points.length);
    let cur = live;
    arr[points.length - 1] = Math.max(0, cur);
    for (let i = days.length - 1; i >= 0; i--) {
      cur -= (netByDay.get(days[i]) || 0);
      arr[i] = Math.max(0, cur);
    }
    perWorld.set(w.id, arr);
  }
  const totals = points.map((_, i) => W.reduce((a, w) => a + perWorld.get(w.id)[i], 0));
  return { days: points, perWorld, totals };
}

/* Compute writing pace, streaks, weekly output, day-of-week, hour-of-day, and page revision stats
   directly from the page-day-netted `by` map so every chart reconciles to the exact word. */
function summarize(W, by) {
  const today = midnight(Date.now());
  const allDays = new Set();
  const dayAdd = new Map();       // day -> sum of positive page-day nets
  const dayNet = new Map();       // day -> net words across all pages
  const dayWorlds = new Map();    // day -> worldId -> sum of positive page-day nets
  const dow = Array.from({ length: 7 }, () => ({ tot: 0, byW: {} }));
  const hrs = Array.from({ length: 24 }, () => ({ tot: 0, byW: {} }));
  const pageAgg = new Map();      // world|page -> {p, w, net, add, cut, rounds}
  let totalAdd = 0, totalCut = 0, totalNet = 0, totalRounds = 0, minDay = Infinity;

  for (const w of W) {
    const dm = by.get(w.id) || new Map();
    for (const [k, pm] of dm) {
      if (k < minDay) minDay = k;
      allDays.add(k);
      for (const e of pm.values()) {
        const key = w.id + '|' + e.p.id;
        let agg = pageAgg.get(key);
        if (!agg) pageAgg.set(key, agg = { p: e.p, w, net: 0, add: 0, cut: 0, rounds: 0 });
        agg.net += e.net;
        agg.add += e.add;
        agg.cut += e.cut;
        agg.rounds += e.rounds;
        totalRounds += e.rounds;
        totalNet += e.net;
        dayNet.set(k, (dayNet.get(k) || 0) + e.net);
        if (e.add > 0) {
          totalAdd += e.add;
          dayAdd.set(k, (dayAdd.get(k) || 0) + e.add);
          let wm = dayWorlds.get(k); if (!wm) dayWorlds.set(k, wm = {});
          wm[w.id] = (wm[w.id] || 0) + e.add;
          const di = (new Date(k).getDay() + 6) % 7;
          dow[di].tot += e.add; dow[di].byW[w.id] = (dow[di].byW[w.id] || 0) + e.add;
          for (const { h, n } of allocateHours(e)) {
            hrs[h].tot += n; hrs[h].byW[w.id] = (hrs[h].byW[w.id] || 0) + n;
          }
        }
        if (e.cut > 0) totalCut += e.cut;
      }
    }
  }

  // Streaks (consecutive calendar days with any edit)
  const sortedDays = [...allDays].sort((a, b) => a - b);
  let longest = 0, longStart = null, longEnd = null, run = 0, runStart = null, prev = null;
  for (const k of sortedDays) {
    if (prev != null && Math.round((k - prev) / DAY) === 1) run++;
    else { run = 1; runStart = k; }
    if (run > longest) { longest = run; longStart = runStart; longEnd = k; }
    prev = k;
  }
  const hasToday = allDays.has(today);
  const yest = addDays(today, -1);
  let curStreak = 0;
  let cursor = hasToday ? today : allDays.has(yest) ? yest : null;
  while (cursor != null && allDays.has(cursor)) { curStreak++; cursor = addDays(cursor, -1); }

  // Biggest single day (net page-day words added)
  let bigDay = null;
  for (const [k, n] of dayAdd) {
    if (!bigDay || n > bigDay.n) {
      const wm = dayWorlds.get(k) || {};
      const topWid = Object.entries(wm).sort((a, b) => b[1] - a[1])[0]?.[0];
      const topW = W.find(w => w.id === topWid);
      bigDay = { k, n, w: topW };
    }
  }

  // Active day stats (last 30 days, or all tracked days if < 30)
  const trackedDays = isFinite(minDay) ? Math.max(1, Math.round((today - minDay) / DAY) + 1) : 0;
  const winDays = Math.min(30, Math.max(1, trackedDays));
  const winStart = addDays(today, -(winDays - 1));
  const activeWin = sortedDays.filter(k => k >= winStart).length;
  const addWin = [...dayAdd.entries()].filter(([k]) => k >= winStart).reduce((a, [, n]) => a + n, 0);
  const netWin = [...dayNet.entries()].filter(([k]) => k >= winStart).reduce((a, [, n]) => a + n, 0);
  const addArr = [...dayAdd.values()].filter(n => n > 0);
  const avgActive = addArr.length ? totalAdd / addArr.length : 0;
  const medActive = median(addArr);
  const weeklyPace = winDays >= 7 ? netWin / (winDays / 7) : netWin;

  // Weekly output: last 12 weeks (Mon–Sun)
  const curMon = mondayOf(today);
  const weeks = [];
  for (let i = 11; i >= 0; i--) {
    const ws = addDays(curMon, -i * 7);
    const byW = {};
    let tot = 0;
    for (let j = 0; j < 7; j++) {
      const wm = dayWorlds.get(addDays(ws, j));
      if (!wm) continue;
      for (const [wid, n] of Object.entries(wm)) { byW[wid] = (byW[wid] || 0) + n; tot += n; }
    }
    weeks.push({ start: ws, tot, byW });
  }

  const pagesList = [...pageAgg.values()];
  const mostEdited = pagesList.slice().sort((a, b) => b.rounds - a.rounds || b.add - a.add).slice(0, 10);
  const biggestCuts = pagesList.filter(e => e.cut > 0).sort((a, b) => b.cut - a.cut || b.rounds - a.rounds).slice(0, 10);

  return {
    today, minDay: isFinite(minDay) ? minDay : today, trackedDays,
    winDays, activeWin, addWin, netWin, weeklyPace,
    totalAdd, totalCut, totalNet, totalRounds,
    curStreak, hasToday, longest, longStart, longEnd,
    bigDay, avgActive, medActive,
    weeks, dow, hrs, mostEdited, biggestCuts
  };
}

function stackedVert(items, W, { height = 148, barWidth = 38, gap = 4, showValues = false, peakIdx = -1, labelFn, titleFn }) {
  const max = Math.max(1, ...items.map(it => it.tot));
  const room = height - (showValues ? 18 : 4);
  let h = `<div class="sbars" style="--sh:${height}px;--sw:${barWidth}px;--sg:${gap}px">`;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    const hpx = it.tot > 0 ? Math.max(2, it.tot / max * room) : 0;
    const parts = W.map(w => ({ c: w.accent, n: it.byW[w.id] || 0 })).filter(x => x.n > 0);
    h += `<div class="scol" title="${esc(titleFn(it, i))}">${showValues && it.tot > 0 ? `<span class="sval">${short(it.tot)}</span>` : ''}${hpx ? `<div class="sbar" style="height:${hpx.toFixed(1)}px">${parts.map(x => `<span style="flex:${x.n} 0 0;background:${x.c}"></span>`).join('')}</div>` : ''}</div>`;
  }
  h += `</div><div class="saxis" style="--sg:${gap}px">${items.map((it, i) => `<span${i === peakIdx ? ' class="peak"' : ''}>${esc(labelFn(it, i))}</span>`).join('')}</div>`;
  return h;
}

function mount(after, W, dataP) {
  if (!after || !after.parentNode) return;
  injectCss();
  const suite = document.createElement('div');
  suite.className = 'actsuite';
  const el = document.createElement('section');
  el.className = 'stc act';
  el.innerHTML = '<h2>What\'s being worked on</h2><p class="stn">Loading the writing history…</p>';
  suite.appendChild(el);
  const growEl = document.createElement('section'); growEl.className = 'stc actgrow'; growEl.hidden = true;
  const paceEl = document.createElement('section'); paceEl.className = 'stc two actpace'; paceEl.hidden = true;
  const whenEl = document.createElement('section'); whenEl.className = 'stc two actwhen'; whenEl.hidden = true;
  const revEl = document.createElement('section'); revEl.className = 'stc two actrev'; revEl.hidden = true;
  suite.append(growEl, paceEl, whenEl, revEl);
  after.after(suite);

  Promise.resolve(dataP).then(data => {
    if (!suite.isConnected) return;
    if (!data || !data.pages) { el.innerHTML = '<h2>What\'s being worked on</h2><p class="stn">The writing history isn\'t available right now (it needs the shared store). Try again when you\'re online.</p>'; return; }
    const savedGrow = LS.get('sb.growRange');
    const by = bucket(W, data);
    const st = {
      range: RANGES.includes(+LS.get('sb.actRange')) ? +LS.get('sb.actRange') : 14,
      growRange: savedGrow !== null && GROW_RANGES.includes(+savedGrow) ? +savedGrow : 0,
      sel: null,
      by,
      sum: summarize(W, by)
    };
    renderActivity(el, W, st);
    renderGrowth(growEl, W, st);
    renderPace(paceEl, W, st);
    renderWhen(whenEl, W, st);
    renderRevisions(revEl, W, st);
    growEl.hidden = paceEl.hidden = whenEl.hidden = revEl.hidden = false;

    el.addEventListener('click', e => {
      const r = e.target.closest('[data-range]');
      if (r) { st.range = +r.dataset.range; LS.set('sb.actRange', st.range); st.sel = null; renderActivity(el, W, st); return; }
      const c = e.target.closest('[data-day]');
      if (c) { st.sel = +c.dataset.day; renderActivity(el, W, st); const f = el.querySelector(`[data-day="${c.dataset.day}"][data-lane="${CSS.escape(c.dataset.lane)}"]`); if (f) f.focus({ preventScroll: true }); }
    });
    growEl.addEventListener('click', e => {
      const r = e.target.closest('[data-grange]');
      if (r) { st.growRange = +r.dataset.grange; LS.set('sb.growRange', st.growRange); renderGrowth(growEl, W, st); }
    });
  });
}

function renderActivity(el, W, st) {
  const today = midnight(Date.now());
  const days = []; for (let i = st.range - 1; i >= 0; i--) days.push(addDays(today, -i));
  const inRange = new Set(days);
  const lanes = W.map(w => {
    const dm = st.by.get(w.id) || new Map();
    const cols = days.map(k => {
      const pages = [...(dm.get(k) || new Map()).values()];
      return {
        k, pages,
        add: pages.reduce((a, e) => a + e.add, 0),
        cut: pages.reduce((a, e) => a + e.cut, 0),
        net: pages.reduce((a, e) => a + e.net, 0)
      };
    });
    const touched = new Map();
    for (const c of cols) for (const e of c.pages) {
      const t = touched.get(e.p.id) || { p: e.p, w, net: 0, add: 0, cut: 0, rounds: 0, days: 0, isNew: false };
      t.net += e.net; t.add += e.add; t.cut += e.cut; t.rounds += e.rounds; t.days++;
      if (e.isNew) t.isNew = true;
      touched.set(e.p.id, t);
    }
    return { w, cols, add: cols.reduce((a, c) => a + c.add, 0), cut: cols.reduce((a, c) => a + c.cut, 0), net: cols.reduce((a, c) => a + c.net, 0), touched };
  });
  // Shared word-count scale across every lane; clip a lone outlier day (e.g. initial import) so normal days stay readable.
  const tots = lanes.flatMap(l => l.cols.map(c => c.add)).filter(n => n > 0).sort((a, b) => b - a);
  let cap = tots[0] || 1;
  if (tots.length > 2 && tots[0] > tots[1] * 2.5) cap = tots[1] * 1.25;
  else if (tots.length === 2 && tots[0] > tots[1] * 3) cap = tots[1] * 1.4;
  const busiest = days.map(k => ({ k, n: lanes.reduce((a, l) => a + l.cols.find(c => c.k === k).add, 0) })).sort((a, b) => b.n - a.n)[0];
  if (st.sel == null || !inRange.has(st.sel)) {
    const active = days.filter(k => lanes.some(l => l.cols.find(c => c.k === k).pages.length));
    st.sel = active.length ? active[active.length - 1] : today;
  }
  const mobile = matchMedia('(max-width:600px)').matches;
  const LH = mobile ? 96 : 122, CG = st.range > 30 ? 1 : st.range > 14 ? 2 : (mobile ? 3 : 5);
  const showN = st.range <= 14;
  const room = LH - (showN ? 16 : 6);
  const total = lanes.reduce((a, l) => a + l.add, 0);
  const totalCut = lanes.reduce((a, l) => a + l.cut, 0);
  const totalNet = total - totalCut;
  const pagesTouched = lanes.reduce((a, l) => a + l.touched.size, 0);
  const newN = lanes.reduce((a, l) => a + [...l.touched.values()].filter(t => t.isNew).length, 0);
  const clippedAny = tots.length > 0 && tots[0] > cap;

  let h = `<div class="acthead"><div><h2>What's being worked on</h2><p class="stn">Net words added each page-day, by scrapbook (temporary pastes and deletions on the same day cancel out). Every bar's height is scaled directly by word count (shared scale across all scrapbooks${clippedAny ? '; the diagonal mark shows a day above the scale cap' : ''}). ${total ? `In the last ${st.range} days: <b>${fmt(total)} words added</b>${totalCut ? ` (−${fmt(totalCut)} cut, ${totalNet >= 0 ? '+' : '−'}${fmt(Math.abs(totalNet))} net)` : ''} across ${pagesTouched} page${pagesTouched === 1 ? '' : 's'}${newN ? `, ${newN} of them new` : ''}. Busiest day: <b>${esc(dayName(busiest.k))}</b> (${fmt(busiest.n)}).` : totalCut ? `In the last ${st.range} days: <b>−${fmt(totalCut)} words cut</b> across ${pagesTouched} page${pagesTouched === 1 ? '' : 's'}.` : `Nothing was written in the last ${st.range} days.`} Tap a day to see its pages.</p></div>
    <div class="actr" role="group" aria-label="Time range">${RANGES.map(r => `<button data-range="${r}" aria-pressed="${r === st.range}">${r} days</button>`).join('')}</div></div>`;
  h += `<div style="--lh:${LH}px;--room:${room}px;--cg:${CG}px">`;
  for (const l of lanes) {
    const n = l.touched.size, nn = [...l.touched.values()].filter(t => t.isNew).length;
    const lsum = l.add
      ? `+${fmt(l.add)} words${l.cut ? ` (−${fmt(l.cut)})` : ''} · ${n} page${n === 1 ? '' : 's'}${nn ? ` · ${nn} new` : ''}`
      : l.cut ? `−${fmt(l.cut)} words cut · ${n} page${n === 1 ? '' : 's'}`
      : n ? `${n} page${n === 1 ? '' : 's'} edited, 0 net words` : 'nothing written';
    h += `<div class="actlane" style="--w:${l.w.accent}"><div class="actlt"><i></i><b>${esc(l.w.name)}</b><span>${lsum}</span></div><div class="actwrap"><div class="actg">`;
    h += `<span class="acttick" style="bottom:${room}px">${short(cap)}</span><span class="acttick" style="bottom:${(room * 0.5).toFixed(1)}px">${short(cap / 2)}</span>`;
    for (const c of l.cols) {
      const { hpx, clip } = barHeight(c.add, cap, room);
      const pn = c.pages.filter(e => e.add > 0).length;
      const label = `${dayName(c.k)}: ${c.add ? '+' + fmt(c.add) + ' words across ' + pn + ' page' + (pn === 1 ? '' : 's') + (c.cut ? ' (−' + fmt(c.cut) + ' cut)' : '') + ' in ' + l.w.name : c.cut ? '−' + fmt(c.cut) + ' words cut in ' + l.w.name : c.pages.length ? 'edits, 0 net words in ' + l.w.name : 'nothing written'}`;
      h += `<button class="actc${c.k === st.sel ? ' sel' : ''}" data-day="${c.k}" data-lane="${esc(l.w.id)}" aria-label="${esc(label)}" title="${esc(label)}">${showN && c.add ? `<span class="actn">${short(c.add)}</span>` : ''}${hpx ? `<div class="acts${clip ? ' clip' : ''}" style="height:${hpx.toFixed(1)}px"></div>` : ''}</button>`;
    }
    if (!l.add && !n) h += `<span class="none">Nothing written in the last ${st.range} days</span>`;
    h += `</div></div></div>`;
  }
  const step = st.range <= 14 ? (mobile ? 2 : 1) : st.range <= 30 ? 7 : 14;
  h += `<div class="actax">${days.map((k, i) => {
    const back = days.length - 1 - i, d = new Date(k);
    if (back === 0) return `<span class="today">Today</span>`;
    if (back % step || (back < step / 2 && step > 1)) return '<span></span>';
    return `<span>${step >= 7 || d.getDate() === 1 || i === 0 ? shortDate(k) : d.getDate()}</span>`;
  }).join('')}</div></div>`;

  // chosen day, page by page
  const sel = st.sel;
  const groups = lanes.map(l => ({
    l,
    rows: (l.cols.find(c => c.k === sel) || { pages: [] }).pages.slice().sort((a, b) => b.add - a.add || b.cut - a.cut || b.rounds - a.rounds)
  })).filter(g => g.rows.length);
  const dayTotal = groups.reduce((a, g) => a + g.rows.reduce((b, e) => b + e.add, 0), 0);
  const dayCut = groups.reduce((a, g) => a + g.rows.reduce((b, e) => b + e.cut, 0), 0);
  const dayPages = groups.reduce((a, g) => a + g.rows.length, 0);
  const dmax = Math.max(1, ...groups.flatMap(g => g.rows.map(e => e.add)));
  const dayRow = (e, max) => {
    const tip = e.net === 0 && e.grossAdd > 0
      ? `Net 0 words (+${fmt(e.grossAdd)} / −${fmt(e.grossCut)} across ${e.rounds} edits)`
      : (e.p.section ? e.p.section + ' › ' : '') + e.p.title;
    return `<div class="hbr" data-go="${esc(e.w.id + '|' + e.p.id)}" role="button" tabindex="0" style="--w:${e.w.accent}"><span class="hbl" title="${esc(tip)}"><span style="overflow:hidden;text-overflow:ellipsis">${esc(e.p.title)}</span>${e.isNew ? '<span class="actnew">new</span>' : ''}</span><span class="hbt">${e.add ? `<span class="hbf" style="width:${Math.max(1.5, e.add / max * 100)}%;background:${e.w.accent}"></span>` : ''}</span><span class="hbv">${e.add ? '+' + fmt(e.add) : `<span class="acted">${e.cut ? '−' + fmt(e.cut) : 'edited'}</span>`}</span></div>`;
  };
  const topRow = (t, max) => `<div class="hbr" data-go="${esc(t.w.id + '|' + t.p.id)}" role="button" tabindex="0" style="--w:${t.w.accent}"><span class="hbl" title="${esc((t.p.section ? t.p.section + ' › ' : '') + t.p.title)}"><span style="overflow:hidden;text-overflow:ellipsis">${esc(t.p.title)}</span>${t.isNew ? '<span class="actnew">new</span>' : ''}</span><span class="hbt"><span class="hbf" style="width:${Math.max(1.5, t.net / max * 100)}%;background:${t.w.accent}"></span></span><span class="hbv">+${fmt(t.net)}</span></div>`;
  h += `<div class="actd"><div><h3>${esc(dayName(sel, true))}</h3><p class="stn">${groups.length ? `${dayTotal ? `<b>+${fmt(dayTotal)} words</b>${dayCut ? ` (−${fmt(dayCut)} cut)` : ''} in ` : dayCut ? `<b>−${fmt(dayCut)} words cut</b> in ` : ''}${dayPages} page${dayPages === 1 ? '' : 's'}.` : 'Nothing written this day.'}</p>`;
  for (const g of groups) h += `<div class="actw"><i style="background:${g.l.w.accent}"></i>${esc(g.l.w.name)}</div><div class="hb">${g.rows.map(e => dayRow(e, dmax)).join('')}</div>`;
  h += `</div>`;
  // most worked on ranked by net words gained across the selected range
  const top = lanes.flatMap(l => [...l.touched.values()]).filter(t => t.net > 0).sort((a, b) => b.net - a.net).slice(0, 12);
  h += `<div><h3>Most worked on</h3><p class="stn">Net words gained per page in the last ${st.range} days.</p>${top.length ? `<div class="hb">${top.map(t => topRow(t, top[0].net)).join('')}</div>` : '<p class="stn">No net words added in this time.</p>'}</div></div>`;

  el.innerHTML = h;
}

function renderGrowth(el, W, st) {
  const s = st.sum;
  const startDay = st.growRange ? addDays(s.today, -(st.growRange - 1)) : s.minDay;
  const ser = buildSeries(W, st.by, startDay, s.today);
  const n = ser.days.length;
  const spanDays = Math.max(1, n - 1);
  const startTot = ser.totals[0] || 0;
  const endTot = ser.totals[n - 1] || 0;
  const net = endTot - startTot;
  const rawMax = Math.max(1, ...ser.totals);
  const niceMax = rawMax < 1000 ? Math.ceil(rawMax / 200) * 200
    : rawMax < 10000 ? Math.ceil(rawMax / 1000) * 1000
    : rawMax < 100000 ? Math.ceil(rawMax / 10000) * 10000
    : Math.ceil(rawMax / 50000) * 50000;
  const yMax = Math.max(niceMax, endTot);
  const VW = 800, VH = 210;
  const X = i => n > 1 ? (i / (n - 1)) * VW : VW;
  const Y = v => VH - (v / yMax) * VH;

  const base = new Array(n).fill(0);
  const paths = W.map(w => {
    const vals = ser.perWorld.get(w.id);
    const tops = vals.map((v, i) => base[i] + v);
    const topPts = tops.map((v, i) => `${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(' L');
    const botPts = base.slice().reverse().map((v, ri) => `${X(n - 1 - ri).toFixed(1)},${Y(v).toFixed(1)}`).join(' L');
    const d = `M${topPts} L${botPts} Z`;
    for (let i = 0; i < n; i++) base[i] = tops[i];
    return { w, d };
  });

  const ms = MILESTONES.find(([v]) => v > startTot && v <= yMax && v >= yMax * 0.15);
  const spanLabel = st.growRange ? `the last ${st.growRange} days` : `the last ${spanDays} day${spanDays === 1 ? '' : 's'}`;
  const shareNew = endTot > 0 && net > 0 ? Math.round(net / endTot * 100) : 0;
  const rangeBtns = GROW_RANGES.map(r => `<button data-grange="${r}" aria-pressed="${r === st.growRange}">${r ? r + ' days' : 'All'}</button>`).join('');
  const syncGap = Math.abs(endTot - s.totalNet);

  let h = `<div class="acthead"><div><h2>How the project grew</h2><p class="stn">Total word count over time, stacked by scrapbook and anchored to today's live count (<b>${fmt(endTot)} words</b>). ${net > 0 ? `Net growth over ${spanLabel}: <b>+${fmt(net)} words</b>${shareNew ? ` (${shareNew}% of the whole project)` : ''}.` : net < 0 ? `Net change over ${spanLabel}: <b>−${fmt(-net)} words</b>.` : `No net word change over ${spanLabel}.`}${syncGap > 0 ? ` <span class="acted">(${fmt(syncGap)} words differ from synced history — refresh once saved)</span>` : ''}</p></div>
    <div class="actr" role="group" aria-label="Growth range">${rangeBtns}</div></div>`;
  h += `<div class="agchart"><div class="agy"><span style="top:0%">${short(yMax)}</span><span style="top:50%">${short(yMax / 2)}</span><span style="top:100%">0</span></div>
    <div class="agplot">
      <div class="aggrid" style="top:0%"></div><div class="aggrid" style="top:50%"></div>
      ${ms ? `<div class="agms" style="top:${(100 - ms[0] / yMax * 100).toFixed(1)}%"><span>${short(ms[0])} · ${esc(ms[1])}</span></div>` : ''}
      <svg viewBox="0 0 ${VW} ${VH}" preserveAspectRatio="none" role="img" aria-label="Cumulative word count over time">${paths.map(p => `<path d="${p.d}" fill="${p.w.accent}" fill-opacity="0.82"></path>`).join('')}</svg>
      <div class="aghits">${ser.days.map((k, i) => {
        const parts = W.map(w => ({ n: w.name, v: ser.perWorld.get(w.id)[i] })).filter(x => x.v > 0).map(x => `${x.n}: ${fmt(x.v)}`).join(', ');
        const lbl = i === 0 ? `Before ${shortDate(ser.days[1] ?? k)}` : dayName(k);
        return `<i title="${esc(`${lbl}: ${fmt(ser.totals[i])} total words${parts ? ' (' + parts + ')' : ''}`)}"></i>`;
      }).join('')}</div>
    </div>
    <div class="agx"><span>${esc(shortDate(ser.days[1] ?? ser.days[0]))}</span>${n > 3 ? `<span>${esc(shortDate(ser.days[Math.floor((n - 1) / 2)]))}</span>` : ''}<span>Today</span></div></div>`;
  h += `<div class="agkpis">
    <div class="agkpi"><b>${net >= 0 ? '+' : '−'}${fmt(Math.abs(net))}</b><span>net words</span><small>${esc(shortDate(ser.days[1] ?? ser.days[0]))} → today</small></div>
    <div class="agkpi"><b>${fmt(startTot)}</b><span>started at</span><small>before ${esc(shortDate(ser.days[1] ?? ser.days[0]))}</small></div>
    <div class="agkpi"><b>${fmt(endTot)}</b><span>now at</span><small>${Math.round(endTot / 300)} printed pages</small></div>
    <div class="agkpi"><b>${net >= 0 ? '+' : '−'}${fmt(Math.abs(net) / spanDays)}</b><span>avg per day</span><small>across ${spanDays} day${spanDays === 1 ? '' : 's'}</small></div>
  </div>`;
  el.innerHTML = h;
}

function renderPace(el, W, st) {
  const s = st.sum;
  const totalLive = W.reduce((a, w) => a + w.pages.reduce((b, p) => b + (p.a && p.a.words ? p.a.words.length : 0), 0), 0);
  const nextMs = MILESTONES.find(([v]) => v > totalLive) || [Math.ceil((totalLive + 1) / 100000) * 100000, `${Math.ceil((totalLive + 1) / 100000) * 100}k words`];
  let proj = '';
  if (s.weeklyPace > 0) {
    const weeksLeft = (nextMs[0] - totalLive) / s.weeklyPace;
    const eta = new Date(Date.now() + weeksLeft * 7 * DAY);
    const etaStr = weeksLeft < 1 ? 'within a week'
      : weeksLeft < 52 ? eta.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
      : eta.getFullYear();
    proj = `<div class="pacebox">At your recent pace of <b>${fmt(s.weeklyPace)} words/week</b> (last ${s.winDays} day${s.winDays === 1 ? '' : 's'}), you'll pass <b>${esc(nextMs[1])}</b> (${fmt(nextMs[0])} words) around <b>${esc(String(etaStr))}</b>.</div>`;
  }
  const activeWeeks = s.weeks.filter(w => w.tot > 0);
  const peakWeek = s.weeks.reduce((a, w) => w.tot > (a ? a.tot : -1) ? w : a, null);
  const peakIdx = peakWeek && peakWeek.tot > 0 ? s.weeks.indexOf(peakWeek) : -1;
  const avgWk = activeWeeks.length ? activeWeeks.reduce((a, w) => a + w.tot, 0) / activeWeeks.length : 0;

  let h = `<div><h2>Writing pace &amp; streaks</h2><p class="stn">How steadily the project has been moving across the ${s.trackedDays} day${s.trackedDays === 1 ? '' : 's'} of tracked history.</p>
    <div class="pkpis">
      <div class="agkpi"><b>${s.curStreak} day${s.curStreak === 1 ? '' : 's'}</b><span>current streak</span><small>${s.curStreak ? (s.hasToday ? 'wrote today' : 'edit today to keep it') : 'no streak yet'}</small></div>
      <div class="agkpi"><b>${s.longest} day${s.longest === 1 ? '' : 's'}</b><span>longest streak</span><small>${s.longStart != null ? esc(shortDate(s.longStart)) + (s.longEnd !== s.longStart ? ' – ' + esc(shortDate(s.longEnd)) : '') : '—'}</small></div>
      <div class="agkpi"><b>${s.activeWin} of ${s.winDays}</b><span>active days</span><small>${s.winDays < 30 ? 'all tracked days' : 'in the last 30 days'}</small></div>
      <div class="agkpi"><b>${fmt(s.avgActive)}</b><span>words / active day</span><small>median ${fmt(s.medActive)}</small></div>
      <div class="agkpi"><b>${s.bigDay ? fmt(s.bigDay.n) : '0'}</b><span>biggest single day</span><small>${s.bigDay ? esc(shortDate(s.bigDay.k)) + (s.bigDay.w ? ' · ' + esc(s.bigDay.w.name) : '') : '—'}</small></div>
      <div class="agkpi"><b>${fmt(s.totalCut)}</b><span>net words cut</span><small>${fmt(s.totalRounds)} edits · ${s.totalAdd ? Math.round(s.totalCut / s.totalAdd * 100) : 0}% trimmed</small></div>
    </div>${proj}</div>`;
  h += `<div><h2>Weekly output</h2><p class="stn">Net words added each week (Mon–Sun) over the last 12 weeks.${avgWk ? ` Average active week: <b>${fmt(avgWk)} words</b>.${peakWeek && peakWeek.tot ? ` Peak: <b>${fmt(peakWeek.tot)}</b> (week of ${esc(shortDate(peakWeek.start))}).` : ''}` : ''}</p>
    ${stackedVert(s.weeks, W, {
      height: 180, barWidth: 32, gap: 4, showValues: true, peakIdx,
      labelFn: (w, i) => i === s.weeks.length - 1 ? 'Now' : (i % 3 === 0) ? shortDate(w.start) : '',
      titleFn: w => `Week of ${shortDate(w.start)}: ${fmt(w.tot)} words added`
    })}</div>`;
  el.innerHTML = h;
}

function renderWhen(el, W, st) {
  const s = st.sum;
  const total = s.dow.reduce((a, d) => a + d.tot, 0) || 1;
  const bestDow = s.dow.reduce((bi, d, i) => d.tot > s.dow[bi].tot ? i : bi, 0);
  const bestHr = s.hrs.reduce((bi, d, i) => d.tot > s.hrs[bi].tot ? i : bi, 0);
  const blocks = [
    ['Morning (5a–12p)', [5, 6, 7, 8, 9, 10, 11]],
    ['Afternoon (12p–5p)', [12, 13, 14, 15, 16]],
    ['Evening (5p–10p)', [17, 18, 19, 20, 21]],
    ['Night (10p–5a)', [22, 23, 0, 1, 2, 3, 4]]
  ].map(([l, hs]) => ({ l, n: hs.reduce((a, hi) => a + s.hrs[hi].tot, 0) })).sort((a, b) => b.n - a.n);

  let h = `<div><h2>By day of week</h2><p class="stn">Net words added on each day of the week (your local time).${s.dow[bestDow].tot ? ` Most productive: <b>${DOW[bestDow]}</b> (${Math.round(s.dow[bestDow].tot / total * 100)}% of words).` : ''}</p>
    ${stackedVert(s.dow, W, {
      height: 158, barWidth: 42, gap: 6, showValues: true, peakIdx: s.dow[bestDow].tot ? bestDow : -1,
      labelFn: (_, i) => DOW[i],
      titleFn: (d, i) => `${DOW[i]}: ${fmt(d.tot)} words (${Math.round(d.tot / total * 100)}%)`
    })}</div>`;
  h += `<div><h2>By time of day</h2><p class="stn">When net words get written, hour by hour (your local time).${s.hrs[bestHr].tot ? ` Peak hour: <b>${hourLabel(bestHr)}</b> · busiest stretch: <b>${blocks[0].l}</b> (${Math.round(blocks[0].n / total * 100)}%).` : ''}</p>
    ${stackedVert(s.hrs, W, {
      height: 158, barWidth: 16, gap: 2, showValues: false, peakIdx: s.hrs[bestHr].tot ? bestHr : -1,
      labelFn: (_, i) => (i === 0 || i === 6 || i === 12 || i === 18 || i === 23) ? hourLabel(i) : '',
      titleFn: (d, i) => `${hourLabel(i)}–${hourLabel((i + 1) % 24)}: ${fmt(d.tot)} words (${Math.round(d.tot / total * 100)}%)`
    })}</div>`;
  el.innerHTML = h;
}

function renderRevisions(el, W, st) {
  const s = st.sum;
  const maxEd = Math.max(1, ...s.mostEdited.map(e => e.rounds));
  const maxCut = Math.max(1, ...s.biggestCuts.map(e => e.cut));
  const row = (e, val, max, valTxt, tip) => `<div class="hbr" data-go="${esc(e.w.id + '|' + e.p.id)}" role="button" tabindex="0"><span class="hbl" title="${esc(tip)}"><i style="background:${e.w.accent}"></i><span style="overflow:hidden;text-overflow:ellipsis">${esc(e.p.title)}</span></span><span class="hbt"><span class="hbf" style="width:${Math.max(1.5, val / max * 100)}%;background:${e.w.accent}"></span></span><span class="hbv">${valTxt}</span></div>`;

  let h = `<div><h2>Most revised pages</h2><p class="stn">Pages touched across the most editing rounds (10+ min sessions).</p>
    ${s.mostEdited.length ? `<div class="hb">${s.mostEdited.map(e => row(e, e.rounds, maxEd, `${e.rounds} edit${e.rounds === 1 ? '' : 's'}`, `${e.p.title}: ${e.rounds} edits (${e.net >= 0 ? '+' : '−'}${fmt(Math.abs(e.net))} net words)`)).join('')}</div>` : '<p class="stn">No revision history yet.</p>'}</div>`;
  h += `<div><h2>Biggest rewrites</h2><p class="stn">Pages with the most net words cut across editing days (same-day undo excluded).</p>
    ${s.biggestCuts.length ? `<div class="hb">${s.biggestCuts.map(e => row(e, e.cut, maxCut, `−${fmt(e.cut)}`, `${e.p.title}: −${fmt(e.cut)} net words cut across ${e.rounds} edits`)).join('')}</div>` : '<p class="stn">No net cuts recorded yet — only additions so far.</p>'}</div>`;
  el.innerHTML = h;
}

window.Activity = { mount, bucket, allocateHours, barHeight, buildSeries, summarize };
})();
