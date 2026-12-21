/* City fabric: everything you see between the lines. Works from whatever roads the map has (generated or drawn by
   hand): finds the blocks between them, decides what each block is for, and gives out triangles for the ground and
   roads straight away and buildings and trees tile by tile, only for the parts that are looked at close up.
   Nothing here is saved with the map; it is rebuilt from the roads, parks and districts, one city at a time. */
(function (global) {
  'use strict';
  const P = global.VMPlan;

  /* what a piece of ground is (the ground shader's materials; keep in step with FS_GROUND in shaders.js) */
  const USE = { asphalt: 0, house: 1, row: 2, mid: 3, tower: 4, slab: 5, comm: 6, ind: 7, campus: 8, site: 9, verge: 10, park: 11, woodland: 12, botanical: 13, sports: 14, square: 15, shore: 16, path: 17, pond: 18, walk: 19, meadow: 20 };
  /* building shapes (FS_SOLID) */
  const T = { flat: 0, gable: 1, hip: 2, shed: 3, glass: 4, masonry: 5, deck: 6, retail: 7, tank: 8, church: 9, greenhouse: 10, civic: 11,
    drive: 20, pitch: 21, lot: 22, court: 23, pool: 24, yard: 25 };
  const CLS = { local: 0, collector: 1, arterial: 2, highway: 3, ramp: 4, rail: 5, hsr: 6, metro: 7, canal: 8, ferry: 9 };
  const HALF = { local: 0.00425, collector: 0.0065, arterial: 0.0095, highway: 0.014 };
  const STREET = { local: 1, collector: 1, arterial: 1, highway: 1 };
  const FLOOR = 0.0046; /* one storey, in map cells */
  const TILE = 2;
  /* hand-placed and landmark buildings drawn as solid blocks: [shape, storeys] */
  const SOLID = {
    house: [T.hip, 2], townhouse: [T.gable, 3], courtyard: [T.flat, 5], building: [T.masonry, 6], skyscraper: [T.glass, 38], modern_office: [T.glass, 12], hotel: [T.masonry, 18],
    mall: [T.retail, 3], supermarket: [T.retail, 2], civic_hall: [T.civic, 4], hospital: [T.masonry, 7], school: [T.flat, 3], church: [T.church, 4], fire_police: [T.flat, 2],
    warehouse: [T.shed, 3], factory: [T.shed, 4], power_plant: [T.shed, 6], silo: [T.tank, 5], parking_garage: [T.deck, 5], greenhouse: [T.greenhouse, 2], terminal: [T.retail, 4], hangar: [T.shed, 5]
  };
  /* park and paving polygons that are plain ground */
  const GROUND = { park: USE.park, woodland: USE.woodland, botanical: USE.botanical, sports_field: USE.sports, plaza: USE.square, park_path: USE.path, park_pond: USE.pond };

  const lerp = (a, b, t) => a + (b - a) * t, clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const sstep = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  function rngOf(a) { let t = a >>> 0; return () => { t += 0x6D2B79F5; let r = Math.imul(t ^ (t >>> 15), 1 | t); r ^= r + Math.imul(r ^ (r >>> 7), 61 | r); return ((r ^ (r >>> 14)) >>> 0) / 4294967296; }; }

  /* growable float buffer */
  class Buf {
    constructor(n = 4096) { this.a = new Float32Array(n); this.n = 0; }
    room(k) { if (this.n + k > this.a.length) { const b = new Float32Array(Math.max(this.a.length * 2, this.n + k)); b.set(this.a.subarray(0, this.n)); this.a = b; } }
    done() { return this.a.slice(0, this.n); }
  }

  /* ground vertices: x, y as floats, then eight bytes: layer, use, intensity, seed, direction (half turn = 256), 0, 0, 0 */
  const GSTRIDE = 16;
  class GroundBuf {
    constructor(n = 8192) { this.size(n); this.n = 0; }
    size(n) { const b = new ArrayBuffer(n * GSTRIDE); if (this.f) new Uint8Array(b).set(this.u); this.f = new Float32Array(b); this.u = new Uint8Array(b); this.cap = n; }
    room(k) { if (this.n + k > this.cap) this.size(Math.max(this.cap * 2, this.n + k)); }
    look(d, use, I, seed, ang) { this.l = [d, use, Math.round(clamp(I, 0, 1) * 255), Math.floor(seed * 255.99), Math.floor((((ang / Math.PI) % 1) + 1) % 1 * 256) & 255]; }
    v(x, y) { const i = this.n++, f = i * 4, u = i * 16 + 8, l = this.l; this.f[f] = x; this.f[f + 1] = y; this.u[u] = l[0]; this.u[u + 1] = l[1]; this.u[u + 2] = l[2]; this.u[u + 3] = l[3]; this.u[u + 4] = l[4]; }
    done() { return this.u.slice(0, this.n * GSTRIDE); }
  }

  /* ---------- polygons ---------- */
  /* outline of a face with the half width of the street along each side; streets that end inside the block are left out */
  function ringOf(g, f, extra) {
    const st = [];
    const push = (x, y, w, k) => {
      const n = st.length;
      if (n && Math.abs(st[n - 1][0] - x) < 1e-6 && Math.abs(st[n - 1][1] - y) < 1e-6) { st[n - 1][2] = w; st[n - 1][3] = k; return; }
      if (n > 1 && Math.abs(st[n - 2][0] - x) < 1e-6 && Math.abs(st[n - 2][1] - y) < 1e-6) { st.pop(); st[st.length - 1][2] = w; st[st.length - 1][3] = k; return; }
      st.push([x, y, w, k]);
    };
    for (const h of f.he) {
      const E = g.edges[h >> 1], Q = E.pts, w = extra(E), k = CLS[E.kind] || 0;
      if (h & 1) for (let i = Q.length - 2; i >= 2; i -= 2) push(Q[i], Q[i + 1], w, k); else for (let i = 0; i < Q.length - 2; i += 2) push(Q[i], Q[i + 1], w, k);
    }
    for (let guard = 0; guard < 60 && st.length > 3; guard++) { /* the same clean-up across the seam */
      const n = st.length, a = st[n - 1], b = st[0], c = st[1], z = st[n - 2];
      if (Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6) st.pop();
      else if (Math.abs(a[0] - c[0]) < 1e-6 && Math.abs(a[1] - c[1]) < 1e-6) st.shift();
      else if (Math.abs(z[0] - b[0]) < 1e-6 && Math.abs(z[1] - b[1]) < 1e-6) { st.pop(); st.pop(); } else break;
    }
    /* drop points on a straight run of the same street */
    const nearly = (p, q) => Math.abs(p[0] - q[0]) < 8e-4 && Math.abs(p[1] - q[1]) < 8e-4;
    for (let i = st.length - 1; i > 0 && st.length > 3; i--) if (nearly(st[i], st[i - 1])) st.splice(i - 1, 1);
    if (st.length > 3 && nearly(st[0], st[st.length - 1])) st.pop();
    const out = [], n = st.length;
    for (let i = 0; i < n; i++) { const a = out.length ? out[out.length - 1] : st[(i + n - 1) % n], p = st[i], b = st[(i + 1) % n]; if (a[2] === p[2] && P.segDist2(p[0], p[1], a[0], a[1], b[0], b[1]) < 3.6e-7) continue; out.push(p); }
    return out;
  }
  /* move every side in by its own distance; sides that vanish are dropped. null when nothing is left */
  function inset(R, dist) {
    let E = [];
    for (let i = 0; i < R.length; i++) { const p = R[i], q = R[(i + 1) % R.length], dx = q[0] - p[0], dy = q[1] - p[1], l = Math.hypot(dx, dy); if (l < 1e-6) continue; const ux = dx / l, uy = dy / l, d = dist(p, i); E.push({ x: p[0] - uy * d, y: p[1] + ux * d, ux, uy, l, w: p[2], k: p[3], d }); }
    for (let guard = 0; guard < 80; guard++) {
      const n = E.length; if (n < 3) return null; const V = [];
      for (let i = 0; i < n; i++) {
        const a = E[(i + n - 1) % n], b = E[i], c = a.ux * b.uy - a.uy * b.ux;
        if (Math.abs(c) < 0.02) { if (a.ux * b.ux + a.uy * b.uy < 0) { V.push(null); continue; } const ex = a.x + a.ux * a.l, ey = a.y + a.uy * a.l; V.push([(ex + b.x) / 2, (ey + b.y) / 2]); continue; }
        const t = ((b.x - a.x) * b.uy - (b.y - a.y) * b.ux) / c; V.push([a.x + a.ux * t, a.y + a.uy * t]);
      }
      let wi = -1, wv = 1e-5;
      for (let i = 0; i < n; i++) { const p = V[i], q = V[(i + 1) % n], v = p && q ? (q[0] - p[0]) * E[i].ux + (q[1] - p[1]) * E[i].uy : -1; if (v < wv) { wv = v; wi = i; } }
      if (wi < 0) { const O = V.map((v, i) => [v[0], v[1], E[i].w, E[i].k]); return P.polyArea(O) > 1e-6 && simple(O) ? O : null; }
      E.splice(wi, 1);
    }
    return null;
  }
  function simple(O) {
    const n = O.length; if (n < 5) return true;
    for (let i = 0; i < n; i++) { const a = O[i], b = O[(i + 1) % n];
      for (let j = i + 2; j < n; j++) { if (i === 0 && j === n - 1) continue; const c = O[j], d = O[(j + 1) % n], rx = b[0] - a[0], ry = b[1] - a[1], sx = d[0] - c[0], sy = d[1] - c[1], den = rx * sy - ry * sx; if (Math.abs(den) < 1e-14) continue; const t = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / den, u = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / den; if (t > 0 && t < 1 && u > 0 && u < 1) return false; } }
    return true;
  }
  /* kerb corners */
  function rounded(O, r, seg = 2) {
    const out = [], n = O.length;
    for (let i = 0; i < n; i++) {
      const a = O[(i + n - 1) % n], p = O[i], b = O[(i + 1) % n]; let ax = a[0] - p[0], ay = a[1] - p[1], bx = b[0] - p[0], by = b[1] - p[1]; const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
      ax /= la; ay /= la; bx /= lb; by /= lb; const c = ax * bx + ay * by;
      if (c < -0.86 || la < 1e-5 || lb < 1e-5) { out.push(p); continue; }
      const t = Math.min(r * Math.sqrt((1 + c) / Math.max(0.02, 1 - c)), la * 0.42, lb * 0.42), A = [p[0] + ax * t, p[1] + ay * t], B = [p[0] + bx * t, p[1] + by * t];
      out.push(A); for (let k = 1; k < seg; k++) { const s = k / seg, u = (1 - s) * (1 - s), v = 2 * s * (1 - s), w = s * s; out.push([A[0] * u + p[0] * v + B[0] * w, A[1] * u + p[1] * v + B[1] * w]); } out.push(B);
    }
    return out;
  }
  /* split a block along its length, then across, until each piece is at most `deep` from side to side; a lane is left between */
  const DEPTH = { [USE.house]: 0.108, [USE.row]: 0.108, [USE.mid]: 0.118, [USE.tower]: 0.16 }, LANE = 0.0035;
  function cutBy(O, nx, ny, d) { const o = []; for (let i = 0, n = O.length; i < n; i++) { const a = O[i], b = O[(i + 1) % n], s = a[0] * nx + a[1] * ny - d, t = b[0] * nx + b[1] * ny - d; if (s >= 0) o.push(a); if ((s >= 0) !== (t >= 0)) { const k = s / (s - t); o.push([a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]); } } return o; }
  function carve(O, deep, seed) {
    const out = [], go = (Q, lv) => {
      const b = Q.length > 2 && P.orientedBox(Q); if (!b) return; const w = b.hw * 2, l = b.hl * 2; let nx, ny, half;
      if (lv < 8 && w > deep * 1.45) { nx = -b.uy; ny = b.ux; half = w; } else if (lv < 8 && l > deep * 6) { nx = b.ux; ny = b.uy; half = l; } else { if (Math.abs(P.polyArea(Q)) > 0.0009 && b.hw > 0.012) out.push(Q); return; }
      /* cut at a whole number of depths from one side, not always in the middle */
      const n = Math.max(2, Math.round(half / (half === w ? deep : deep * 4))), k = n < 3 ? 0.5 : Math.round(n * (0.35 + 0.3 * ((seed * 977 + lv * 0.37) % 1))) / n, d = b.cx * nx + b.cy * ny + half * (clamp(k, 1 / n, 1 - 1 / n) - 0.5);
      go(cutBy(Q, nx, ny, d + LANE), lv + 1); go(cutBy(Q, -nx, -ny, -d + LANE), lv + 1);
    };
    go(O, 0); return out.length ? out : [O];
  }
  const convex = O => { for (let i = 0, n = O.length; i < n; i++) { const a = O[i], b = O[(i + 1) % n], c = O[(i + 2) % n]; if ((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) < -1e-9) return false; } return true; };

  /* ---------- roads: one strip of triangles per line ----------
     vertex: x, y, normal x, normal y (length = mitre), side −1..1, distance along, half width, class */
  const RV = 8;
  function strip(B, pts, hw, cls, caps = 3, u0 = 0) {
    const n = pts.length; if (n < 2) return;
    const N = new Array(n); let pd = null;
    for (let i = 0; i < n; i++) {
      let ax, ay, bx, by; if (i) { ax = pts[i][0] - pts[i - 1][0]; ay = pts[i][1] - pts[i - 1][1]; } if (i < n - 1) { bx = pts[i + 1][0] - pts[i][0]; by = pts[i + 1][1] - pts[i][1]; }
      if (!i) { ax = bx; ay = by; } if (i === n - 1) { bx = ax; by = ay; } const la = Math.hypot(ax, ay) || 1, lb = Math.hypot(bx, by) || 1; ax /= la; ay /= la; bx /= lb; by /= lb;
      let mx = -(ay + by), my = ax + bx; const m = Math.hypot(mx, my); if (m < 0.3) { mx = -ay; my = ax; } else { mx /= m; my /= m; const c = Math.max(0.5, mx * -ay + my * ax); mx /= c; my /= c; } N[i] = [mx, my, ax, ay, bx, by];
    }
    B.room((n - 1) * 6 * RV + (caps ? caps * 2 * 3 * RV : 0)); const a = B.a; let o = B.n, u = u0;
    const v = (x, y, nx, ny, s, uu) => { a[o] = x; a[o + 1] = y; a[o + 2] = nx; a[o + 3] = ny; a[o + 4] = s; a[o + 5] = uu; a[o + 6] = hw; a[o + 7] = cls; o += RV; };
    for (let i = 1; i < n; i++) {
      const p = pts[i - 1], q = pts[i], A = N[i - 1], C = N[i], u1 = u + Math.hypot(q[0] - p[0], q[1] - p[1]);
      v(p[0], p[1], A[0], A[1], 1, u); v(p[0], p[1], -A[0], -A[1], -1, u); v(q[0], q[1], C[0], C[1], 1, u1); v(q[0], q[1], C[0], C[1], 1, u1); v(p[0], p[1], -A[0], -A[1], -1, u); v(q[0], q[1], -C[0], -C[1], -1, u1); u = u1;
    }
    if (caps) for (const [p, dx, dy, uu] of [[pts[0], -N[0][4], -N[0][5], u0], [pts[n - 1], N[n - 1][2], N[n - 1][3], u]]) for (let k = 0; k < caps; k++) { const t0 = -Math.PI / 2 + Math.PI * k / caps, t1 = -Math.PI / 2 + Math.PI * (k + 1) / caps, c0 = Math.cos(t0), s0 = Math.sin(t0), c1 = Math.cos(t1), s1 = Math.sin(t1); v(p[0], p[1], 0, 0, 0, uu); v(p[0], p[1], dx * c0 - dy * s0, dy * c0 + dx * s0, s0, uu); v(p[0], p[1], dx * c1 - dy * s1, dy * c1 + dx * s1, s1, uu); }
    B.n = o; void pd;
  }

  /* ================================================================================================ */
  function create(env) {
    /* env: { landV(x, y) (> 0 on land), rivers() → [{ course: [[x, y, half width], …] }], triangulate, cityReach, fringeE, validFringe } */
    const groups = new Map(); let rivGrid = null, rivSig = '';

    function rivers() {
      const L = env.rivers(), sig = L.map(r => r.id + ':' + r.course.length + ':' + (r.course[r.course.length >> 1] || []).join()).join('|'); if (sig === rivSig && rivGrid) return rivGrid; rivSig = sig;
      const S = []; let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9, mw = 0.05;
      for (const r of L) for (let i = 1; i < r.course.length; i++) { const a = r.course[i - 1], b = r.course[i]; S.push(a[0], a[1], b[0], b[1], Math.max(a[2], b[2])); mw = Math.max(mw, a[2], b[2]); for (const p of [a, b]) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); } }
      if (!S.length) return rivGrid = { hit: () => false };
      const G = P.makeGrid(x0 - mw, y0 - mw, x1 + mw, y1 + mw, 0.5); for (let i = 0; i < S.length; i += 5) G.addSeg(S[i], S[i + 1], S[i + 2], S[i + 3], i, S[i + 4]);
      return rivGrid = { hit(x, y, pad = 0) { if (x < x0 - mw || y < y0 - mw || x > x1 + mw || y > y1 + mw) return false; for (let q = G.head[G.cy(y) * G.nx + G.cx(x)]; q >= 0; q = G.next[q]) { const i = G.item[q], w = S[i + 4] + pad; if (P.segDist2(x, y, S[i], S[i + 1], S[i + 2], S[i + 3]) < w * w) return true; } return false; } };
    }
    const wet = (x, y, pad = 0) => env.landV(x, y) < pad || rivers().hit(x, y, pad);

    const bbox = pts => { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const p of pts) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; } return [x0, y0, x1, y1]; };
    const meet = (a, b, m = 0) => a[0] <= b[2] + m && a[2] >= b[0] - m && a[1] <= b[3] + m && a[3] >= b[1] - m;
    const hashPts = (h, pts) => { for (const p of pts) { h = Math.imul(h ^ ((p[0] * 4096) | 0), 16777619); h = Math.imul(h ^ ((p[1] * 4096) | 0), 16777619); } return h; };
    const hashStr = (h, s) => { s = String(s || ''); for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h; };

    /* Work out which cities changed and rebuild only those. Returns the ids rebuilt; `left` on it is how many still wait
       when there is a time limit (ms). Cities nearest `focus` go first. */
    function update(S, limit = 0, focus = null) {
      const byCity = new Map(), loose = { id: '', roads: [], parks: [], dist: [], city: null }; byCity.set('', loose);
      const cities = new Map(); for (const c of S.cities || []) cities.set(c.id, c);
      const of = id => { if (!id || !cities.has(id)) return loose; let g = byCity.get(id); if (!g) byCity.set(id, g = { id, roads: [], parks: [], dist: [], city: cities.get(id) }); return g; };
      for (const r of S.roads || []) if (r && r.pts && r.pts.length > 1) of(r.cityId).roads.push(r);
      for (const p of S.parks || []) if (p && p.pts && p.pts.length > 2) of(p.cityId).parks.push(p);
      for (const d of S.districts || []) if (d && d.pts && d.pts.length > 2) of(d.cityId).dist.push(d);
      const looseBox = loose.roads.map(r => bbox(r.pts)), parkBox = loose.parks.map(p => bbox(p.pts)), changed = [], todo = [], t0 = performance.now();
      const near = env.rivers().map(r => ({ b: bbox(r.course), h: hashPts(7, [0, .25, .5, .75, 1].map(f => r.course[Math.round(f * (r.course.length - 1))])) ^ Math.round(r.course[r.course.length >> 1][2] * 4096) }));
      for (const [id, g] of byCity) {
        let b = [1e9, 1e9, -1e9, -1e9]; for (const r of g.roads) { const q = bbox(r.pts); b = [Math.min(b[0], q[0]), Math.min(b[1], q[1]), Math.max(b[2], q[2]), Math.max(b[3], q[3])]; }
        g.box = b; g.ctx = id ? loose.roads.filter((r, i) => meet(looseBox[i], b)) : []; g.ctxParks = id ? loose.parks.filter((p, i) => meet(parkBox[i], b)) : [];
        let h = 2166136261; for (const r of near) if (meet(r.b, b, 1)) h = Math.imul(h ^ r.h, 16777619); // only rivers that come near this city
        /* the coast matters only where this city's streets are: a few hundred points of them stand for it */
        const st = Math.max(1, Math.ceil(g.roads.length / 300)); for (let i = 0; i < g.roads.length; i += st) { const p = g.roads[i].pts, q = p[p.length >> 1]; h = Math.imul(h ^ Math.round(clamp(env.landV(q[0], q[1]), -1, 1) * 50), 16777619); }
        for (const r of g.roads) h = hashPts(hashStr(h, r.kind + (r.width || '') + (r.sub ? 's' : '')), r.pts); for (const r of g.ctx) h = hashPts(hashStr(h, r.kind), r.pts);
        for (const p of g.parks) h = hashPts(hashStr(h, p.kind + (p.color ? p.color.join() : '')), p.pts); for (const p of g.ctxParks) h = hashPts(hashStr(h, p.kind), p.pts);
        for (const d of g.dist) h = hashPts(hashStr(h, d.zone || d.style), d.pts);
        if (g.city) { const c = g.city; h = hashStr(h, [c.x, c.y, c.radius, c.bakedBuildings ? 'b' + c.bakedR : 0, JSON.stringify(c.subCenters || 0), c.fringe ? c.fringe.s + ':' + c.fringe.r[0] + ':' + c.fringe.r[30] : 0, c.cfg ? c.cfg.density + ':' + c.cfg.cityStyle + ':' + c.cfg.greenery : 0].join()); }
        const old = groups.get(id); if (old && old.sig === h) continue;
        g.h = h; todo.push(g);
      }
      if (focus) { const far = g => { const b = g.box; return b[0] > b[2] ? 1e9 : Math.hypot(Math.max(b[0] - focus[0], 0, focus[0] - b[2]), Math.max(b[1] - focus[1], 0, focus[1] - b[3])); }; todo.sort((a, b) => far(a) - far(b)); }
      for (const g of todo) { if (limit && changed.length && performance.now() - t0 > limit) break; const N = build(g); N.sig = g.h; groups.set(g.id, N); changed.push(g.id); }
      changed.left = todo.length - changed.length;
      for (const id of [...groups.keys()]) if (!byCity.has(id)) { groups.delete(id); changed.push(id); }
      return changed;
    }

    function build(src) {
      const c = src.city, G = { id: src.id, city: c, ground: null, roads: null, marks: null, decks: null, solids: null, flats: null, ranges: null, tiles: new Map(), blocks: [], rib: [], box: src.box, stats: {} };
      const cfg = (c && c.cfg) || {}, style = cfg.cityStyle || (c && c.style) || 'grid', green = cfg.greenery ?? 0.38;
      const hasF = c && env.validFringe(c.fringe), eAt = c ? (hasF ? (x, y) => env.fringeE(c.fringe, x, y) : (x, y) => Math.hypot(x - c.x, y - c.y) / Math.max(0.5, c.radius || 1.5)) : () => 1.2;
      const inten = c ? P.intensity({ radius: c.radius || 1.5, subCenters: c.subCenters, density: cfg.density ?? 0.65, seed: cfg.citySeed }, eAt) : () => 0.1;
      G.inten = inten; G.eAt = eAt; G.style = style; G.green = green;

      /* ---- streets → graph → blocks ---- */
      const lines = []; for (const r of src.roads) if (STREET[r.kind]) lines.push({ pts: r.pts, kind: r.kind, own: true, r }); for (const r of src.ctx) if (STREET[r.kind]) lines.push({ pts: r.pts, kind: r.kind, own: false, r });
      const g = P.planarize(lines, { snap: 0.005, endSnap: 0.012 }), hwOf = E => { const r = lines[E.line].r; return r.width ? r.width / 2 : HALF[E.kind] || HALF.local; };
      const rail = []; for (const r of src.roads.concat(src.ctx)) if (r.kind === 'rail' || r.kind === 'hsr' || (r.kind === 'metro' && !r.sub && src.id)) for (let i = 1; i < r.pts.length; i++) rail.push([r.pts[i - 1][0], r.pts[i - 1][1], r.pts[i][0], r.pts[i][1], r.kind === 'metro' ? 0.004 : 0.016]);
      const b = src.box, ok = b[0] < b[2] && b[1] < b[3];
      const railG = ok && rail.length ? P.makeGrid(b[0] - 1, b[1] - 1, b[2] + 1, b[3] + 1, 0.3) : null; if (railG) rail.forEach((s, i) => railG.addSeg(s[0], s[1], s[2], s[3], i, 0.06));
      G.nearRail = (x, y, r) => { if (!railG) return false; for (let q = railG.head[railG.cy(y) * railG.nx + railG.cx(x)]; q >= 0; q = railG.next[q]) { const s = rail[railG.item[q]], w = r + s[4]; if (P.segDist2(x, y, s[0], s[1], s[2], s[3]) < w * w) return true; } return false; };
      /* landmark and park polygons that buildings keep off */
      const polys = src.parks.concat(src.ctxParks), own = [], over = [], soft = [];
      for (const p of polys) { const q = { p, b: bbox(p.pts), area: Math.abs(P.polyArea(p.pts)) }; if (p.block) { if (p.block !== 'shore' && p.block !== 'quay') soft.push(q); } else over.push(q); void own; }
      const overG = ok && over.length ? P.makeGrid(b[0] - 1, b[1] - 1, b[2] + 1, b[3] + 1, 0.4) : null; if (overG) over.forEach((q, i) => { if (!meet(q.b, b, 1)) return; for (let y = overG.cy(q.b[1] - 0.05); y <= overG.cy(q.b[3] + 0.05); y++) for (let x = overG.cx(q.b[0] - 0.05); x <= overG.cx(q.b[2] + 0.05); x++) overG.addPoint(overG.x0 + (x + 0.5) * overG.c, overG.y0 + (y + 0.5) * overG.c, i); });
      /* parks, squares and promenades, for keeping stray houses off them */
      const softAll = polys.filter(p => p.block).map(p => ({ p, b: bbox(p.pts) })); G.inPark = (x, y) => { for (const o of softAll) if (x >= o.b[0] && x <= o.b[2] && y >= o.b[1] && y <= o.b[3] && P.pointInPoly(x, y, o.p.pts)) return true; return false; };
      G.covered = (x, y) => { if (!overG) return false; for (let q = overG.head[overG.cy(y) * overG.nx + overG.cx(x)]; q >= 0; q = overG.next[q]) { const o = over[overG.item[q]]; if (x >= o.b[0] && x <= o.b[2] && y >= o.b[1] && y <= o.b[3] && P.pointInPoly(x, y, o.p.pts)) return true; } return false; };

      const dist = src.dist.map(d => ({ z: d.zone || d.style || 'midrise', b: bbox(d.pts), pts: d.pts })), zoneAt = (x, y) => { for (const d of dist) if (x >= d.b[0] && x <= d.b[2] && y >= d.b[1] && y <= d.b[3] && P.pointInPoly(x, y, d.pts)) return d.z; return null; };

      const GB = new GroundBuf(1 << 15);
      const tri = (O, use, I, seed, ang, d) => {
        const n = O.length; let idx = null, pts = O; if (!convex(O)) { const t = env.triangulate(O); pts = t.pts; idx = t.tris; }
        const m = idx ? idx.length : (n - 2) * 3; GB.room(m); GB.look(d, use, I, seed, ang);
        for (let k = 0; k < m; k++) { const p = pts[idx ? idx[k] : k % 3 === 0 ? 0 : ((k / 3) | 0) + (k % 3)]; GB.v(p[0], p[1]); }
      };
      const tileOf = (x, y) => { const k = Math.floor(x / TILE) * 4096 + Math.floor(y / TILE); let t = G.tiles.get(k); if (!t) G.tiles.set(k, t = { k, box: [1e9, 1e9, -1e9, -1e9], blocks: [], rib: [], b: null }); return t; };
      const grow = (t, O) => { for (const p of O) { t.box[0] = Math.min(t.box[0], p[0]); t.box[1] = Math.min(t.box[1], p[1]); t.box[2] = Math.max(t.box[2], p[0]); t.box[3] = Math.max(t.box[3], p[1]); } };

      const faces = g.edges.length ? g.faces() : [], openSide = new Uint8Array(g.edges.length * 2).fill(1); const usedPark = new Set();
      for (const f of faces) {
        if (f.area <= 1e-5) continue;
        let mine = false; for (const h of f.he) if (lines[g.edges[h >> 1].line].own) { mine = true; break; } if (!mine) continue;
        const R = ringOf(g, f, hwOf); if (R.length < 3) continue; const area = P.polyArea(R); if (area < 2e-4) continue;
        const ctr = P.centroid(R), box = P.orientedBox(R); if (!box) continue; let cx = ctr[0], cy = ctr[1]; if (!P.pointInPoly(cx, cy, R)) { cx = box.cx; cy = box.cy; }
        const seed = P.h21(Math.round(cx * 64), Math.round(cy * 64)), I = inten(cx, cy), ang = Math.atan2(box.uy, box.ux), thick = 2 * area / f.per;
        /* a park drawn on this block */
        let park = null; for (const q of soft) if (cx >= q.b[0] && cx <= q.b[2] && cy >= q.b[1] && cy <= q.b[3] && P.pointInPoly(cx, cy, q.p.pts) || q.area > area * 0.5 && q.area < area * 1.3 && P.pointInPoly((q.b[0] + q.b[2]) / 2, (q.b[1] + q.b[3]) / 2, R)) { park = q; break; }
        /* land use: the district a little way off in a random direction, so uses mingle along the borders */
        const j1 = P.h21(Math.round(cx * 64) + 7, Math.round(cy * 64)) * 6.283, jr = 0.3 * P.h21(Math.round(cx * 64), Math.round(cy * 64) + 7), zone = zoneAt(cx + Math.cos(j1) * jr, cy + Math.sin(j1) * jr) || zoneAt(cx, cy), e = eAt(cx, cy);
        const indz = zone === 'industrial' || zone === 'port' || zone === 'civic' || zone === 'transit';
        if (!park && e > 0.95 && area > (indz ? 0.42 : 0.13)) { let cov = 0; for (const q of over) if (P.pointInPoly((q.b[0] + q.b[2]) / 2, (q.b[1] + q.b[3]) / 2, R)) cov += (q.b[2] - q.b[0]) * (q.b[3] - q.b[1]); if (cov < area * 0.22) continue; }
        if (!park && !zone && (!c || e > 1.5) && area > 0.08) continue;
        if (wet(cx, cy) && wet(box.cx + box.ux * box.hl * 0.5, box.cy + box.uy * box.hl * 0.5)) continue;
        let use;
        if (park) { use = { park: USE.park, woodland: USE.woodland, botanical: USE.botanical, sports: USE.sports, square: USE.square }[park.p.block] ?? USE.park; usedPark.add(park.p); }
        else {
          let site = 0, rl = 0; for (let a = -0.6; a <= 0.61; a += 0.4) for (let q = -0.6; q <= 0.61; q += 0.4) { const x = box.cx + box.ux * box.hl * a - box.uy * box.hw * q, y = box.cy + box.uy * box.hl * a + box.ux * box.hw * q; if (G.covered(x, y)) site++; if (rail.length && G.nearRail(x, y, 0.012)) rl++; }
          if (site >= 4) use = USE.site; else if (thick < 0.05 && rl) use = USE.verge; else if (area < 0.0018 || thick < 0.017 || (thick < 0.055 && R.some(p => p[3] === CLS.highway) && area < 0.1 && box.hw < 0.045)) use = USE.verge;
          else use = pickUse(zone, I, area, box, R, mingle(cx, cy, seed), style, e);
        }
        const curb = inset(R, p => p[2] + (p[3] === CLS.highway ? 0.012 : 0)); if (!curb) { tri(R, use === USE.verge ? USE.verge : USE.asphalt, I, seed, ang, 0); continue; }
        for (const h of f.he) openSide[h] = 0;
        const dense = use === USE.tower || use === USE.mid || use === USE.square, lot = inset(R, p => p[2] + (p[3] === CLS.highway ? 0.012 : 0) + (use === USE.verge ? 0.002 : dense ? 0.0052 : 0.0042));
        tri(R, USE.asphalt, I, seed, ang, 0);
        const round = rounded(curb, use === USE.ind ? 0.012 : 0.0065, area < 0.004 ? 1 : 2); tri(round, use === USE.verge ? USE.verge : USE.walk, I, seed, ang, 0);
        if (!lot) continue;
        /* a block too deep for buildings to fill is cut up by back lanes, so nothing in the city has an empty middle */
        const deep = park ? 0 : DEPTH[use], lots = deep ? carve(lot, deep, seed) : [lot]; if (lots.length > 1) tri(lot, USE.asphalt, I, seed, ang, 1);
        lots.forEach((Q, k) => {
          if (use !== USE.verge) tri(Q, use, I, seed, ang, 1);
          const one = lots.length < 2, c = one ? ctr : P.centroid(Q), B = { Q, cx: one ? cx : c[0], cy: one ? cy : c[1], use, I, seed: one ? seed : (seed + k * 0.137) % 1, ang, area: one ? area : P.polyArea(Q), box: P.orientedBox(Q), zone, name: park && park.p.name }; if (!B.box) return; G.blocks.push(B); const t = tileOf(B.cx, B.cy); t.blocks.push(B); grow(t, curb);
          if (park) parkDetail(B, GB, G);
        });
      }
      /* parks whose block no longer exists, shore strips, and plain ground polygons drawn by hand */
      const landmarks = [], solids = new Buf(256);
      for (const p of src.parks) {
        if (p.block && usedPark.has(p)) continue;
        const u = p.block === 'quay' ? USE.site : p.block === 'shore' ? (p.kind === 'plaza' ? USE.square : USE.shore) : p.block ? ({ woodland: USE.woodland, botanical: USE.botanical, sports: USE.sports, square: USE.square }[p.block] ?? USE.park) : GROUND[p.kind];
        const s = SOLID[p.kind];
        if (u != null) { const O = P.polyArea(p.pts) < 0 ? p.pts.slice().reverse() : p.pts, bx = P.orientedBox(O); if (!bx) continue; const I = c ? inten(bx.cx, bx.cy) : 0.2, sd = P.h21(Math.round(bx.cx * 64), Math.round(bx.cy * 64)), an = Math.atan2(bx.uy, bx.ux); tri(O, u, I, sd, an, p.block === 'shore' ? 2 : 1);
          if (u === USE.park || u === USE.woodland || u === USE.botanical || u === USE.shore) { const B = { Q: O, cx: bx.cx, cy: bx.cy, use: u, I, seed: sd, ang: an, area: Math.abs(P.polyArea(O)), box: bx, only: true, shore: p.block === 'shore' }; const t = tileOf(bx.cx, bx.cy); t.blocks.push(B); grow(t, O); } continue; }
        if (s) { const bx = P.orientedBox(p.pts); if (!bx || bx.hw < 1e-4) continue; const round = p.pts.length > 6; solids.room(8); const h = p.h || s[1] * FLOOR * lerp(0.85, 1.2, P.h21(Math.round(bx.cx * 512), Math.round(bx.cy * 512))); solids.a.set([bx.cx, bx.cy, bx.ux * bx.hl, bx.uy * bx.hl, bx.hw, h, round ? T.tank : s[0], P.h21(Math.round(bx.cx * 700), Math.round(bx.cy * 700))], solids.n); solids.n += 8; continue; }
        landmarks.push(p);
      }
      G.landmarks = landmarks; G.solids = solids.done(); G.ground = GB.done();

      /* houses strung along roads that run out into open country */
      if (c && !(c.bakedBuildings && c.bakedR == null)) g.edges.forEach((E, i) => { if (E.dead || E.kind === 'highway' || !lines[E.line].own || E.len < 0.05) return; for (const s of [0, 1]) if (openSide[i * 2 + s]) { const m = E.pts.length > 4 ? (E.pts.length >> 2) * 2 : 0, e = eAt(E.pts[m], E.pts[m + 1]); if (e > 1.75 || e < 0.8) continue; const t = tileOf(E.pts[m], E.pts[m + 1]); t.rib.push([E, s, e, hwOf(E)]); for (let q = 0; q < E.pts.length; q += 2) grow(t, [[E.pts[q], E.pts[q + 1]]]); } });

      /* ---- road surfaces, by class so that bigger roads always lie over smaller ones, whichever city they belong to ---- */
      const RB = new Buf(1 << 16), DB = new Buf(4096), ranges = [], order = ['canal', 'local', 'collector', 'arterial', 'ramp', 'highway', 'metro', 'rail', 'hsr', 'ferry'], by = new Map(order.map(k => [k, []]));
      for (const r of src.roads) { const l = by.get(r.kind); if (l) l.push(r); else by.get('local').push(r); }
      /* slip roads where a main road crosses a highway */
      if (src.id || src.roads.length < 4000) { const seen = new Set(); for (let n = 0; n < g.nx.length; n++) { const l = g.live(n); if (l.length < 4) continue; const hw = l.filter(e => g.edges[e].kind === 'highway' && lines[g.edges[e].line].own), ar = l.filter(e => g.edges[e].kind === 'arterial'); if (hw.length !== 2 || ar.length !== 2) continue; const key = Math.round(g.nx[n] * 4) + ':' + Math.round(g.ny[n] * 4); if (seen.has(key)) continue; seen.add(key);
        for (const h of hw) { const at = d => pointOn(g.edges[h], n, d), p0 = at(0.055), p1 = at(0.12), p2 = at(0.21), p3 = at(0.25); if (!p3) continue; for (const s of [-1, 1]) by.get('ramp').push({ pts: [off(p0, s * 0.05), off(p1, s * 0.041), off(p2, s * 0.018), off(p3, s * 0.0135)], sm: 1 }); } } }
      for (const k of order) {
        const from = RB.n / RV; const cls = CLS[k] ?? 0;
        for (const r of by.get(k)) { const hw = r.width ? r.width / 2 : k === 'ramp' ? 0.0045 : k === 'rail' ? 0.0042 : k === 'hsr' ? 0.0055 : k === 'metro' ? 0.0034 : k === 'ferry' ? 0.006 : k === 'canal' ? 0.016 : HALF[k] || HALF.local; const pts = r.sm ? spline(r.pts) : r.pts; strip(RB, pts, hw, cls + (r.sub ? 16 : 0), k === 'rail' || k === 'hsr' ? 0 : 3);
          if (k !== 'ferry' && k !== 'canal' && k !== 'ramp' && !r.sub) deck(DB, pts, hw, cls); }
        ranges.push([from, RB.n / RV - from]);
      }
      G.roads = RB.done(); G.ranges = ranges; G.order = order; G.decks = DB.done();
      /* the highway is carried over the roads it crosses */
      /* ---- lane markings, junction to junction, stopping short of each crossing ---- */
      const MB = new Buf(1 << 15), trim = new Float32Array(g.nx.length); for (let n = 0; n < trim.length; n++) { const l = g.live(n); if (l.length < 3) continue; for (const e of l) trim[n] = Math.max(trim[n], hwOf(g.edges[e])); }
      for (const E of g.edges) { if (E.dead || !lines[E.line].own) continue; const rk = CLS[E.kind], hi = rk === CLS.highway, a = hi ? 0 : trim[E.a] ? trim[E.a] + 0.006 : 0, z = hi ? 0 : trim[E.b] ? trim[E.b] + 0.006 : 0; if (E.len < a + z + 0.012) continue; const p = cutLine(E.pts, a, E.len - z); if (p.length > 1) strip(MB, p, hwOf(E), rk + (trim[E.a] && !hi ? 32 : 0) + (trim[E.b] && !hi ? 64 : 0), 0, 0); }
      G.marks = MB.done(); G.stats = { blocks: G.blocks.length, edges: g.edges.length, tiles: G.tiles.size };
      return G;
    }

    /* pieces of road over water: a slightly wider deck under the road */
    function deck(B, pts, hw, cls) {
      let run = null; const flush = () => { if (run && run.length > 1) strip(B, run, hw + 0.0035, 48 + cls, 0); run = null; };
      for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(l / 0.05)); if (l < 0.01 && !run) continue; if (!run && n > 400 && !env.nearWater(a, b)) continue;
        for (let k = 0; k < n; k++) { const t0 = k / n, t1 = (k + 1) / n, x0 = a[0] + (b[0] - a[0]) * t0, y0 = a[1] + (b[1] - a[1]) * t0, x1 = a[0] + (b[0] - a[0]) * t1, y1 = a[1] + (b[1] - a[1]) * t1; if (wet((x0 + x1) / 2, (y0 + y1) / 2, 0.004)) { if (!run) run = [[x0, y0]]; run.push([x1, y1]); } else flush(); } }
      flush();
    }
    const pointOn = (E, n, d) => { const Q = E.pts, fwd = E.a === n, L = Q.length; let acc = 0; for (let i = fwd ? 0 : L - 2; fwd ? i + 3 < L : i - 2 >= 0; i += fwd ? 2 : -2) { const j = i + (fwd ? 2 : -2), dx = Q[j] - Q[i], dy = Q[j + 1] - Q[i + 1], l = Math.hypot(dx, dy); if (acc + l >= d) { const t = (d - acc) / (l || 1); return [Q[i] + dx * t, Q[i + 1] + dy * t, dx / l, dy / l]; } acc += l; } return null; };
    const off = (p, s) => p ? [p[0] - p[3] * s, p[1] + p[2] * s] : [0, 0];
    const spline = p => { const o = []; for (let i = 0; i < p.length - 1; i++) { const a = p[Math.max(0, i - 1)], b = p[i], c = p[i + 1], d = p[Math.min(p.length - 1, i + 2)]; for (let k = 0; k < 4; k++) { const t = k / 4, t2 = t * t, t3 = t2 * t; o.push([0, 1].map(q => 0.5 * (2 * b[q] + (c[q] - a[q]) * t + (2 * a[q] - 5 * b[q] + 4 * c[q] - d[q]) * t2 + (3 * b[q] - a[q] - 3 * c[q] + d[q]) * t3))); } } o.push(p[p.length - 1]); return o; };
    function cutLine(Q, a, b) { const o = []; let s = 0; for (let i = 2; i < Q.length; i += 2) { const x0 = Q[i - 2], y0 = Q[i - 1], dx = Q[i] - x0, dy = Q[i + 1] - y0, l = Math.hypot(dx, dy); if (l > 0) { if (s + l > a && s < b) { const t0 = Math.max(0, (a - s) / l), t1 = Math.min(1, (b - s) / l); if (!o.length) o.push([x0 + dx * t0, y0 + dy * t0]); o.push([x0 + dx * t1, y0 + dy * t1]); } s += l; } } return o; }

    /* ---------- land use ----------
       0..1, evenly spread, that drifts slowly from block to block: neighbours tend to be alike, and one kind of block
       gives way to the next over several streets instead of changing at every corner */
    const mingle = (x, y, seed) => { const n = P.vn(x * 1.35 + 31.7, y * 1.35 + 12.9) * 0.72 + P.vn(x * 3.1 + 5.1, y * 3.1 + 77.3) * 0.28; return clamp(sstep(0.2, 0.8, n) * 0.86 + ((seed * 7919) % 1) * 0.14, 0, 0.9999); };
    function pickUse(zone, I, area, box, R, r, style, e) {
      const main = R.some(p => p[3] === CLS.arterial), th = box.hw, U = USE;
      switch (zone) {
        case 'port': return r < 0.88 ? U.ind : U.comm;
        case 'industrial': return r < 0.84 ? U.ind : r < 0.94 ? U.comm : U.row;
        case 'financial': return I > 0.42 || r < 0.6 ? U.tower : U.mid;
        case 'cbd': return I > 0.55 && r < 0.85 ? U.tower : r < 0.12 ? U.tower : U.mid;
        case 'highrise': return r < 0.4 ? U.tower : r < 0.78 ? U.slab : U.mid;
        case 'commercial': return I > 0.5 && r < 0.55 ? U.tower : main && r < 0.62 && th > 0.05 ? U.comm : r < 0.8 ? U.mid : U.row;
        case 'historic': return r < 0.12 ? U.mid : U.row;
        case 'asian': return I > 0.45 && r < 0.18 ? U.tower : r < 0.7 ? U.mid : U.row;
        case 'civic': return r < 0.5 && th > 0.05 ? U.campus : r < 0.8 ? U.mid : U.row;
        case 'transit': return r < 0.14 && th > 0.05 ? U.comm : r < 0.3 && I > 0.4 ? U.tower : U.mid;
        case 'midrise': return I > 0.5 && r < 0.12 ? U.tower : I > 0.4 ? (r < 0.72 ? U.mid : U.row) : r < 0.3 ? U.mid : r < 0.42 && th > 0.055 ? U.slab : main && r > 0.86 && th > 0.05 ? U.comm : U.row;
      }
      /* residential, and streets drawn without a district */
      const t = style === 'european' || style === 'asian' ? 0.2 : 0.27; if (area > 0.02 && r > 0.975) return U.campus; if (main && r < 0.2 && th > 0.05) return U.comm;
      return I > t + 0.12 ? (r < 0.75 ? U.row : U.mid) : I > t ? (r < 0.5 ? U.row : U.house) : I > 0.1 && th > 0.06 && r > 0.94 ? U.slab : U.house;
    }

    /* paths, ponds and pitches of a park, as ground on top of the lawn */
    function parkDetail(B, GB, G) {
      const rnd = rngOf(B.seed * 4e9), Q = B.Q, th = B.box.hw; let was = -1; const V = (x, y, u) => { if (u !== was) GB.look(1, was = u, B.I, B.seed, B.ang); GB.room(1); GB.v(x, y); };
      const fan = (pts, cx, cy, u) => { for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; V(cx, cy, u); V(a[0], a[1], u); V(b[0], b[1], u); } };
      const way = (pts, w) => { for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, nx = -(b[1] - a[1]) / l * w, ny = (b[0] - a[0]) / l * w; V(a[0] + nx, a[1] + ny, USE.path); V(a[0] - nx, a[1] - ny, USE.path); V(b[0] + nx, b[1] + ny, USE.path); V(b[0] + nx, b[1] + ny, USE.path); V(a[0] - nx, a[1] - ny, USE.path); V(b[0] - nx, b[1] - ny, USE.path); } };
      const w = B.area > 0.1 ? 0.0036 : 0.0024, c = [B.cx + (rnd() - 0.5) * th * 0.5, B.cy + (rnd() - 0.5) * th * 0.5]; if (!P.pointInPoly(c[0], c[1], Q)) { c[0] = B.cx; c[1] = B.cy; }
      B.avoid = [];
      if (B.use === USE.square) { const r = th * 0.32; const ring = []; for (let k = 0; k < 20; k++) ring.push([c[0] + Math.cos(k / 20 * 6.2832) * r, c[1] + Math.sin(k / 20 * 6.2832) * r]); fan(ring, c[0], c[1], USE.park); fan(ring.map(p => [c[0] + (p[0] - c[0]) * 0.42, c[1] + (p[1] - c[1]) * 0.42]), c[0], c[1], USE.pond); B.avoid.push([c[0], c[1], r * 0.45]); return; }
      if (B.use === USE.sports) return;
      /* a loop inside the edge, and paths in from the corners that bend on their way to the middle */
      const lp = inset(Q, () => Math.min(0.03, th * 0.3)); if (lp && B.area > 0.012) { const s = rounded(lp, th * 0.35); s.push(s[0]); way(s, w); }
      const cs = []; for (let i = 0, n = Q.length; i < n; i++) { const a = Q[(i + n - 1) % n], p = Q[i], b = Q[(i + 1) % n], x = (p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0]), l = Math.hypot(p[0] - a[0], p[1] - a[1]) * Math.hypot(b[0] - p[0], b[1] - p[1]); if (x / (l || 1) > 0.5 && !cs.some(q => Math.hypot(q[0] - p[0], q[1] - p[1]) < th * 0.5)) cs.push(p); }
      for (const p of cs.slice(0, 6)) { const s = (rnd() - 0.5) * 0.5, mx = (p[0] + c[0]) / 2 - (c[1] - p[1]) * s, my = (p[1] + c[1]) / 2 + (c[0] - p[0]) * s, q = []; for (let k = 0; k <= 10; k++) { const t = k / 10, a = (1 - t) * (1 - t), b = 2 * t * (1 - t), d = t * t; q.push([p[0] * a + mx * b + c[0] * d, p[1] * a + my * b + c[1] * d]); } way(q, w); }
      if (B.area > 0.05) { for (let t = 0; t < 12; t++) { const u = (rnd() - 0.5) * 1.1, v = (rnd() - 0.5) * 1.1, x = B.box.cx + B.box.ux * B.box.hl * u - B.box.uy * B.box.hw * v, y = B.box.cy + B.box.uy * B.box.hl * u + B.box.ux * B.box.hw * v, r = Math.min(0.16, th * (0.26 + rnd() * 0.16)); let ok = P.pointInPoly(x, y, Q); for (const p of Q) if (Math.hypot(p[0] - x, p[1] - y) < r * 1.35) ok = false; for (let i = 0; ok && i < Q.length; i++) { const a = Q[i], b = Q[(i + 1) % Q.length]; if (P.segDist2(x, y, a[0], a[1], b[0], b[1]) < (r * 1.3) ** 2) ok = false; } if (!ok) continue;
        const pts = [], h1 = rnd() * 6, h2 = rnd() * 6, a = rnd() * 3; for (let k = 0; k < 28; k++) { const th2 = k / 28 * 6.2832, q = r * (1 + 0.18 * Math.sin(2 * th2 + h1) + 0.1 * Math.sin(3 * th2 + h2)), ex = Math.cos(th2) * q * 1.15, ey = Math.sin(th2) * q * 0.72; pts.push([x + ex * Math.cos(a) - ey * Math.sin(a), y + ex * Math.sin(a) + ey * Math.cos(a)]); } fan(pts.map(p => [x + (p[0] - x) * 1.1, y + (p[1] - y) * 1.1]), x, y, USE.meadow); fan(pts, x, y, USE.pond); B.avoid.push([x, y, r * 1.2]); break; } }
      void G;
    }

    /* ---------- buildings and trees of one tile ---------- */
    function fillTile(G, t) {
      const B = new Buf(4096), F = new Buf(1024), Tr = new Buf(4096), scrap = new Buf(64);
      for (const b of t.blocks) if (b.only) treesIn(b, Tr, [], G); else buildBlock(b, G, isBaked(G, b) ? scrap : B, F, Tr);
      for (const r of t.rib) ribbon(r, G, B, Tr);
      t.b = { build: B.done(), flat: F.done(), trees: Tr.done() }; return t.b;
    }

    /* buildings "unlocked" for editing are saved with the map as shapes of their own, so these blocks must not draw theirs too */
    const isBaked = (G, b) => { const c = G.city; return !!(c && c.bakedBuildings) && (c.bakedR == null || Math.hypot(b.box.cx - c.x, b.box.cy - c.y) <= c.bakedR); };

    function buildBlock(b, G, OB, OF, OT) {
      const Q = b.Q, rnd = rngOf(Math.floor(b.seed * 4294967295)), box = b.box, I = b.I, U = USE, placed = [], euro = G.style === 'european' || G.style === 'organic';
      const flat = (x, y, ux, uy, hl, hw, type) => { OF.room(8); OF.a.set([x, y, ux * hl, uy * hl, hw, 0, type, rnd()], OF.n); OF.n += 8; };
      if (b.use === U.sports) { pitches(b, flat, rnd); treesIn(b, OT, [], G); return; }
      if (b.use >= U.park && b.use !== U.walk) { treesIn(b, OT, [], G); return; }
      if (b.use === U.verge) { treesIn(b, OT, [], G); return; } if (b.use === U.site) return;
      const inside = (x, y) => P.pointInPoly(x, y, Q);
      const put = (x, y, ux, uy, hl, hw, h, type, o = {}) => {
        if (hl < 0.002 || hw < 0.002) return false; const k = o.tight ? 0.97 : 1;
        for (const [a, c] of [[-k, -k], [k, -k], [k, k], [-k, k]]) if (!inside(x + ux * hl * a - uy * hw * c, y + uy * hl * a + ux * hw * c)) return false;
        const r = Math.hypot(hl, hw), pad = o.pad ?? 0.0012; if (G.nearRail(x, y, r) || G.covered(x, y) || (r > 0.03 && (G.covered(x + ux * hl, y + uy * hl) || G.covered(x - ux * hl, y - uy * hl)))) return false;
        for (const q of placed) { const d = Math.hypot(q[0] - x, q[1] - y); if (d > r + q[6]) continue; if (overlap(x, y, ux, uy, hl + pad, hw + pad, q)) return false; }
        placed.push([x, y, ux, uy, hl, hw, r]); OB.room(8); OB.a.set([x, y, ux * hl, uy * hl, hw, h, type, o.seed ?? rnd()], OB.n); OB.n += 8; return true;
      };
      /* a storey stacked on a building already placed */
      const stack = (x, y, ux, uy, hl, hw, h, type, seed) => { OB.room(8); OB.a.set([x, y, ux * hl, uy * hl, hw, h, type, seed ?? rnd()], OB.n); OB.n += 8; };
      const sides = sidesOf(Q);
      /* walk the street front, lot by lot */
      const front = (w0, end, fn, min = 0.6) => { for (const s of sides) { const L = s.len - end * 2; if (L < w0 * min) continue; const n = Math.max(1, Math.round(L / w0)), w = L / n; for (let i = 0; i < n; i++) { const A = s.at(end + i * w), C = s.at(end + (i + 1) * w), dx = C[0] - A[0], dy = C[1] - A[1], l = Math.hypot(dx, dy); if (l < w * 0.5) continue; const ux = dx / l, uy = dy / l; fn((A[0] + C[0]) / 2, (A[1] + C[1]) / 2, ux, uy, -uy, ux, w, i, n, s); } } };
      const th = box.hw * 2, H = f => f * FLOOR;

      if (b.use === U.house) {
        const w0 = lerp(0.031, 0.0205, sstep(0.05, 0.3, I)) * (0.92 + 0.2 * rnd()), sb = lerp(0.0115, 0.006, sstep(0.05, 0.3, I)), look = rnd();
        front(w0, 0.004, (x, y, ux, uy, nx, ny, w) => {
          if (rnd() < 0.035) return; const hl = Math.min(w * 0.4, 0.0078 + rnd() * 0.0034), hw = 0.0058 + rnd() * 0.0022, d = sb + hw + rnd() * 0.0015, j = (rnd() - 0.5) * (w - hl * 2) * 0.5, px = x + ux * j + nx * d, py = y + uy * j + ny * d, ty = rnd() < 0.55 ? T.gable : T.hip, sd = (look * 0.35 + rnd() * 0.65);
          if (!put(px, py, ux, uy, hl, hw, H(1.4 + rnd() * 0.9), ty, { seed: sd })) return;
          const s = rnd() < 0.5 ? 1 : -1; if (rnd() < 0.42) stack(px + ux * s * hl * 0.45 + nx * (hw + 0.0018), py + uy * s * hl * 0.45 + ny * (hw + 0.0018), nx, ny, 0.0036, hl * 0.42, H(1.2), T.gable, sd);
          const dl = (d - hw * 0.2) / 2; if (rnd() < 0.8) flat(px + ux * -s * (hl + 0.0024) - nx * (d - dl), py + uy * -s * (hl + 0.0024) - ny * (d - dl), nx, ny, dl, 0.0018, T.drive);
          if (rnd() < 0.09 * (1.4 - I * 3)) flat(px + nx * (hw + 0.011) + ux * s * 0.003, py + ny * (hw + 0.011) + uy * s * 0.003, ux, uy, 0.0044, 0.0024, T.pool);
          else if (rnd() < 0.2) put(px + nx * (hw + 0.013) + ux * s * 0.006, py + ny * (hw + 0.013) + uy * s * 0.006, ux, uy, 0.0026, 0.0022, H(0.8), T.gable, { seed: sd });
        });
      } else if (b.use === U.row) {
        const dep = Math.min(0.0092, th * 0.19) * (0.9 + 0.25 * rnd()), sb = euro ? 0.0008 : 0.0022 + rnd() * 0.002, u = 0.0125 + rnd() * 0.005, fl = lerp(2.2, 5, sstep(0.15, 0.55, I)), ridge = rnd() < (euro ? 0.8 : 0.45);
        front(u, 0.001, (x, y, ux, uy, nx, ny, w) => { if (rnd() < 0.045) return; const hw = dep * (0.88 + rnd() * 0.24), d = sb + hw; put(x + nx * d, y + ny * d, ux, uy, w * 0.495, hw, H(fl * (0.82 + rnd() * 0.4)), ridge ? T.gable : T.flat, { tight: 1, pad: -0.0006 }); });
        /* sheds and workshops in the yard */
        if (th > 0.075) for (let k = 0; k < 7; k++) { const a = (rnd() - 0.5) * 1.5, q = (rnd() - 0.5) * 0.7; put(box.cx + box.ux * box.hl * a - box.uy * box.hw * q, box.cy + box.uy * box.hl * a + box.ux * box.hw * q, box.ux, box.uy, 0.005 + rnd() * 0.006, 0.004 + rnd() * 0.003, H(1.2), T.flat, { pad: 0.003 }); }
      } else if (b.use === U.mid) {
        const dep = Math.min(0.0165, th * 0.24), fl = lerp(3.5, 13, sstep(0.18, 0.8, I)) * (0.85 + rnd() * 0.3), u = lerp(0.03, 0.044, rnd());
        front(u, 0.0008, (x, y, ux, uy, nx, ny, w) => { if (rnd() < 0.05) return; const hw = dep * (0.8 + rnd() * 0.35), hl = w * 0.49, k = fl * (0.55 + rnd() * 0.75), ty = rnd() < 0.06 + 0.2 * I ? T.glass : rnd() < 0.6 ? T.masonry : T.flat, sd = rnd(); if (put(x + nx * (hw + 0.0008), y + ny * (hw + 0.0008), ux, uy, hl, hw, H(k), ty, { tight: 1, pad: -0.0004, seed: sd }) && k > 7 && rnd() < 0.4) stack(x + nx * (hw + 0.0008), y + ny * (hw + 0.0008), ux, uy, hl * 0.6, hw * 0.62, H(k + 2 + rnd() * 3), ty, sd); });
        if (th > 0.085) for (let k = 0; k < 6; k++) { const a = (rnd() - 0.5) * 1.5, q = (rnd() - 0.5) * 0.6; put(box.cx + box.ux * box.hl * a - box.uy * box.hw * q, box.cy + box.uy * box.hl * a + box.ux * box.hw * q, box.ux, box.uy, 0.012 + rnd() * 0.01, 0.007 + rnd() * 0.005, H(1 + rnd() * 3), T.flat, { pad: 0.003 }); }
      } else if (b.use === U.tower) {
        const dep = Math.min(0.026, th * 0.245), peak = 6 + 74 * Math.pow(I, 2.3), u = lerp(0.046, 0.066, rnd());
        front(u, 0.001, (x, y, ux, uy, nx, ny, w) => {
          if (rnd() < 0.05) return; const hw = dep * (0.86 + rnd() * 0.2), hl = w * 0.485, pod = 2.5 + rnd() * 4, sd = rnd(), ty = rnd() < 0.5 ? T.glass : T.masonry, px = x + nx * (hw + 0.001), py = y + ny * (hw + 0.001);
          if (!put(px, py, ux, uy, hl, hw, H(pod), rnd() < 0.5 ? T.flat : ty, { tight: 1, pad: -0.0004, seed: sd })) return; const r = rnd(); if (r < 0.2) return;
          const f = Math.max(pod + 2, peak * (0.28 + 0.9 * rnd() * rnd() + (r > 0.93 ? 0.35 : 0))), s = Math.min(1, 0.028 / hl), a = hl * s * (0.62 + rnd() * 0.24), c = hw * (0.62 + rnd() * 0.24), sh = (rnd() - 0.5) * (hl - a) * 1.4, tx = px + ux * sh, ty2 = py + uy * sh; stack(tx, ty2, ux, uy, a, c, H(f), ty, sd);
          if (f > 24 && rnd() < 0.6) stack(tx, ty2, ux, uy, a * 0.68, c * 0.68, H(f * (1.12 + rnd() * 0.16)), ty, sd);
        });
        if (th > 0.12) for (let k = 0; k < 4; k++) { const a = (rnd() - 0.5) * 1.4, q = (rnd() - 0.5) * 0.4; put(box.cx + box.ux * box.hl * a - box.uy * box.hw * q, box.cy + box.uy * box.hl * a + box.ux * box.hw * q, box.ux, box.uy, 0.02, 0.014, H(peak * (0.2 + rnd() * 0.4)), T.masonry, { pad: 0.006 }); }
      } else if (b.use === U.slab) {
        const f = lerp(5, 26, sstep(0.1, 0.8, I)) * (0.8 + rnd() * 0.4), len = 0.02 + rnd() * 0.014, wd = 0.0068, gap = 0.03 + rnd() * 0.012, turn = rnd() < 0.5, ux = turn ? -box.uy : box.ux, uy = turn ? box.ux : box.uy, A = turn ? box.hw : box.hl, C = turn ? box.hl : box.hw;
        for (let v = -C + 0.018; v < C; v += gap) for (let u = -A + len + 0.007; u < A - len; u += len * 2 + 0.014) if (rnd() > 0.1) put(box.cx + ux * u - uy * v, box.cy + uy * u + ux * v, ux, uy, len, wd, H(f * (0.85 + rnd() * 0.3)), rnd() < 0.3 ? T.glass : T.masonry, { pad: 0.004 });
      } else if (b.use === U.comm) {
        const s = sides.slice().sort((p, q) => q.len - p.len)[0]; if (s) { const big = Math.min(s.len * 0.42, 0.075), dp = Math.min(0.03, th * 0.24), A = s.at(s.len * 0.5 - 0.01), C = s.at(s.len * 0.5 + 0.01), l = Math.hypot(C[0] - A[0], C[1] - A[1]) || 1, ux = (C[0] - A[0]) / l, uy = (C[1] - A[1]) / l, nx = -uy, ny = ux, back = th - dp - 0.006; for (const k of [1, 0.75, 0.5]) if (put((A[0] + C[0]) / 2 + nx * back, (A[1] + C[1]) / 2 + ny * back, ux, uy, big * k, dp, H(2 + rnd()), T.retail)) break; }
        front(0.05, 0.008, (x, y, ux, uy, nx, ny) => { if (rnd() < 0.55) put(x + nx * 0.012, y + ny * 0.012, ux, uy, 0.009 + rnd() * 0.008, 0.007 + rnd() * 0.004, H(1.3 + rnd()), rnd() < 0.6 ? T.retail : T.flat, { pad: 0.004 }); });
        /* the rest is parking */
        const nx = -box.uy, ny = box.ux; for (let v = -box.hw + 0.016; v < box.hw - 0.01; v += 0.0225) for (let u = -box.hl + 0.03; u < box.hl - 0.02; u += 0.05) { const x = box.cx + box.ux * u + nx * v, y = box.cy + box.uy * u + ny * v; if (!inside(x + box.ux * 0.022 + nx * 0.008, y + box.uy * 0.022 + ny * 0.008) || !inside(x - box.ux * 0.022 - nx * 0.008, y - box.uy * 0.022 - ny * 0.008) || !inside(x + box.ux * 0.022 - nx * 0.008, y + box.uy * 0.022 - ny * 0.008) || !inside(x - box.ux * 0.022 + nx * 0.008, y - box.uy * 0.022 + ny * 0.008) || placed.some(q => overlap(x, y, box.ux, box.uy, 0.023, 0.009, q)) || G.covered(x, y)) continue; flat(x, y, box.ux, box.uy, 0.0215, 0.0078, T.lot); }
      } else if (b.use === U.ind) {
        const cl = 0.05 + rnd() * 0.035, cw = 0.026 + rnd() * 0.016, gu = 0.014, gv = 0.018;
        for (let v = -box.hw + cw + 0.008; v < box.hw - cw * 0.5; v += cw * 2 + gv) for (let u = -box.hl + cl + 0.008; u < box.hl - cl * 0.4; u += cl * 2 + gu) { const r = rnd(); if (r < 0.14) { for (let k = 0; k < 6; k++) { const a = u - cl * 0.6 + (k % 3) * 0.02, q = v - 0.01 + ((k / 3) | 0) * 0.02; put(box.cx + box.ux * a - box.uy * q, box.cy + box.uy * a + box.ux * q, box.ux, box.uy, 0.0078, 0.0078, H(3), T.tank, { pad: 0.002 }); } continue; } if (r < 0.22) continue; for (const k of [1, 0.7, 0.45]) if (put(box.cx + box.ux * u - box.uy * v, box.cy + box.uy * u + box.ux * v, box.ux, box.uy, cl * k * (0.85 + rnd() * 0.15), cw * (0.8 + rnd() * 0.2) * Math.sqrt(k), H(2.2 + rnd() * 1.6), T.shed, { pad: 0.004 })) break; }
        front(0.045, 0.01, (x, y, ux, uy, nx, ny) => { if (rnd() < 0.4) put(x + nx * 0.013, y + ny * 0.013, ux, uy, 0.012 + rnd() * 0.006, 0.008, H(1.8 + rnd()), T.flat, { pad: 0.004 }); });
      } else if (b.use === U.campus) {
        const n = 4 + Math.floor(b.area * 90); for (let k = 0; k < n * 4 && placed.length < n; k++) { const a = (rnd() - 0.5) * 1.7, q = (rnd() - 0.5) * 1.6, t2 = rnd() < 0.5, ux = t2 ? -box.uy : box.ux, uy = t2 ? box.ux : box.uy; if (put(box.cx + box.ux * box.hl * a - box.uy * box.hw * q, box.cy + box.uy * box.hl * a + box.ux * box.hw * q, ux, uy, 0.016 + rnd() * 0.017, 0.0072 + rnd() * 0.004, H(2.5 + rnd() * 3), rnd() < 0.5 ? T.civic : T.masonry, { pad: 0.007 }) && rnd() < 0.3) { const z = placed[placed.length - 1]; put(z[0] + ux * z[4] * 0.6 - uy * (z[5] + 0.012), z[1] + uy * z[4] * 0.6 + ux * (z[5] + 0.012), -uy, ux, 0.011, 0.0068, H(3), T.civic, { pad: -0.002 }); } }
        if (b.area > 0.03 && rnd() < 0.6) pitches(b, (x, y, ux, uy, hl, hw, t) => { if (!placed.some(q => overlap(x, y, ux, uy, hl + 0.004, hw + 0.004, q))) flat(x, y, ux, uy, hl, hw, t); }, rnd, 1);
      }
      treesIn(b, OT, placed, G);
    }
    /* separating-axis test between two oriented boxes */
    function overlap(x, y, ux, uy, hl, hw, q) {
      const dx = q[0] - x, dy = q[1] - y, c = Math.abs(ux * q[2] + uy * q[3]), s = Math.abs(ux * q[3] - uy * q[2]);
      return Math.abs(dx * ux + dy * uy) < hl + q[4] * c + q[5] * s && Math.abs(-dx * uy + dy * ux) < hw + q[4] * s + q[5] * c && Math.abs(dx * q[2] + dy * q[3]) < q[4] + hl * c + hw * s && Math.abs(-dx * q[3] + dy * q[2]) < q[5] + hl * s + hw * c;
    }
    /* street fronts: runs of the outline that bend gently count as one */
    function sidesOf(Q) {
      const n = Q.length, turn = i => { const a = Q[(i + n - 1) % n], p = Q[i], b = Q[(i + 1) % n], ax = p[0] - a[0], ay = p[1] - a[1], bx = b[0] - p[0], by = b[1] - p[1]; return Math.abs(Math.atan2(ax * by - ay * bx, ax * bx + ay * by)); };
      const cs = []; for (let i = 0; i < n; i++) if (turn(i) > 0.42) cs.push(i); if (cs.length < 2) { cs.length = 0; for (let i = 0; i < n; i++) cs.push(i); }
      const out = []; for (let k = 0; k < cs.length; k++) { const pts = []; for (let i = cs[k]; ; i = (i + 1) % n) { pts.push(Q[i]); if (i === cs[(k + 1) % cs.length] && pts.length > 1) break; if (pts.length > n) break; } const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])); const len = cum[cum.length - 1];
        out.push({ len, at(s) { let i = 1; while (i < cum.length - 1 && cum[i] < s) i++; const t = (s - cum[i - 1]) / ((cum[i] - cum[i - 1]) || 1); return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t]; } }); }
      return out.sort((a, b) => b.len - a.len);
    }
    function pitches(b, flat, rnd, max = 12) {
      const q = b.box, hl = Math.min(0.07, q.hl * 0.8), hw = hl * 0.62; let n = 0; const s = hw > q.hw * 0.86 ? q.hw * 0.86 / hw : 1, L = hl * s, Wd = hw * s;
      for (let v = -q.hw + Wd + 0.006; v <= q.hw - Wd && n < max; v += Wd * 2 + 0.01) for (let u = -q.hl + L + 0.006; u <= q.hl - L && n < max; u += L * 2 + 0.012) { const x = q.cx + q.ux * u - q.uy * v, y = q.cy + q.uy * u + q.ux * v; let ok = true; for (const [a, c] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) if (!P.pointInPoly(x + q.ux * L * a - q.uy * Wd * c, y + q.uy * L * a + q.ux * Wd * c, b.Q)) ok = false; if (!ok) continue; flat(x, y, q.ux, q.uy, L, Wd, rnd() < 0.75 ? T.pitch : T.court); n++; }
    }
    function treesIn(b, OT, placed, G) {
      const U = USE, u = b.use, rnd = rngOf(Math.floor(b.seed * 1e9) + 5), Q = b.Q, box = b.box, add = (x, y, r) => { OT.room(4); OT.a.set([x, y, r, rnd()], OT.n); OT.n += 4; };
      const dens = u === U.woodland ? 0.9 : u === U.park || u === U.botanical ? 0.2 : u === U.shore ? 0.1 : u === U.verge ? 0.12 : u === U.sports ? 0.03 : u === U.square ? 0.05 : u === U.house ? 0.3 : u === U.campus ? 0.16 : u === U.slab ? 0.16 : u === U.row ? 0.15 : 0, sp = u === U.house ? 0.0115 : 0.0125;
      if (dens > 0) for (let v = -box.hw + sp / 2; v < box.hw; v += sp) for (let w = -box.hl + sp / 2; w < box.hl; w += sp) {
        let x = box.cx + box.ux * w - box.uy * v, y = box.cy + box.uy * w + box.ux * v; let d = dens; if (u === U.park || u === U.botanical || u === U.shore) d *= 0.25 + 2.6 * sstep(0.42, 0.68, P.vn(x * 13 + 90, y * 13 + 40)); if (rnd() > d * (0.7 + G.green)) continue;
        x += (rnd() - 0.5) * sp * 0.9; y += (rnd() - 0.5) * sp * 0.9; const r = 0.0028 + rnd() * (u === U.house ? 0.0024 : 0.0032); if (!P.pointInPoly(x, y, Q) || (b.avoid && b.avoid.some(q => Math.hypot(q[0] - x, q[1] - y) < q[2]))) continue;
        let ok = !(G.covered(x, y) && !b.only) && !G.nearRail(x, y, 0); for (const q of placed) { if (!ok) break; const dx = x - q[0], dy = y - q[1]; if (Math.abs(dx * q[2] + dy * q[3]) < q[4] + r * 0.4 && Math.abs(-dx * q[3] + dy * q[2]) < q[5] + r * 0.4) ok = false; } if (ok) { if (b.shore && wet(x, y, 0.02)) continue; add(x, y, r); }
      }
      /* street trees along the kerb */
      const st = u === U.ind || u === U.verge || u === U.site || b.only ? 0 : u === U.square || u >= U.park ? 0.9 : 0.24 + G.green * 0.8; if (st > 0) for (const s of sidesOf(Q)) { const n = Math.floor(s.len / 0.0135); for (let i = 1; i < n; i++) { if (rnd() > st) continue; const p = s.at(s.len * i / n), q = s.at(Math.min(s.len, s.len * i / n + 0.002)), l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1, o = u >= U.park ? 0.004 : -0.0014; add(p[0] - (q[1] - p[1]) / l * o, p[1] + (q[0] - p[0]) / l * o, 0.0021 + rnd() * 0.0015); } }
    }
    function ribbon([E, side, e, hw], G, OB, OT) {
      const rnd = rngOf(Math.floor(P.h21(Math.round(E.pts[0] * 97), Math.round(E.pts[1] * 97) + side) * 4e9)), pr = (1 - sstep(0.75, 1.75, e)) * 0.62, Q = E.pts; let acc = 0.02 + rnd() * 0.03;
      for (let i = 2; i < Q.length; i += 2) { const dx = Q[i] - Q[i - 2], dy = Q[i + 1] - Q[i - 1], l = Math.hypot(dx, dy); if (l < 1e-6) continue; const ux = dx / l, uy = dy / l, s = side ? 1 : -1, nx = -uy * -s, ny = ux * -s;
        while (acc < l) { const x0 = Q[i - 2] + ux * acc, y0 = Q[i - 1] + uy * acc; acc += 0.028 + rnd() * 0.03; if (rnd() > pr || acc > l + 0.01) continue; const d = hw + 0.016 + rnd() * 0.012, x = x0 + nx * d, y = y0 + ny * d; if (wet(x, y, 0.03) || G.covered(x, y) || G.inPark(x, y) || G.nearRail(x, y, 0.012)) continue;
          OB.room(8); OB.a.set([x, y, ux * (0.007 + rnd() * 0.004), uy * (0.007 + rnd() * 0.004), 0.005 + rnd() * 0.0024, FLOOR * (1.4 + rnd()), rnd() < 0.5 ? T.gable : T.hip, rnd()], OB.n); OB.n += 8; for (let k = 0; k < 3; k++) if (rnd() < 0.6) { OT.room(4); OT.a.set([x + nx * (0.01 + rnd() * 0.012) + ux * (rnd() - 0.5) * 0.04, y + ny * (0.01 + rnd() * 0.012) + uy * (rnd() - 0.5) * 0.04, 0.003 + rnd() * 0.003, rnd()], OT.n); OT.n += 4; } }
        acc -= l; }
    }

    /* buildings of one city as ordinary editable shapes ("Convert buildings"), biggest first up to a limit */
    function bake(cityId, max = 3500) {
      const G = groups.get(cityId); if (!G || !G.city) return { list: [], radius: 0, whole: true }; const all = [], kinds = { [T.flat]: 'building', [T.gable]: 'townhouse', [T.hip]: 'house', [T.shed]: 'warehouse', [T.glass]: 'modern_office', [T.masonry]: 'building', [T.deck]: 'parking_garage', [T.retail]: 'supermarket', [T.tank]: 'silo', [T.church]: 'church', [T.greenhouse]: 'greenhouse', [T.civic]: 'civic_hall' };
      /* whole blocks, from the centre outwards, as many as the limit allows; the blocks beyond keep drawing their own */
      const c = G.city, bs = [], F = new Buf(64), Tr = new Buf(64); for (const t of G.tiles.values()) for (const b of t.blocks) if (!b.only) bs.push([Math.hypot(b.box.cx - c.x, b.box.cy - c.y), b]); bs.sort((p, q) => p[0] - q[0]);
      let radius = 0, whole = true; for (const [d, b] of bs) { const O = new Buf(512); buildBlock(b, G, O, F, Tr); F.n = Tr.n = 0; if (all.length + O.n / 8 > max) { whole = false; break; } const a = O.a; for (let i = 0; i < O.n; i += 8) { const hl = Math.hypot(a[i + 2], a[i + 3]); all.push([a[i], a[i + 1], a[i + 2] / hl, a[i + 3] / hl, hl, a[i + 4], a[i + 5], a[i + 6]]); } radius = d; }
      const r4 = v => Math.round(v * 1e4) / 1e4;
      return { radius: whole ? 9999 : radius, whole, list: all.map(([x, y, ux, uy, hl, hw, h, ty], i) => ({ id: `cb_${cityId}_${i + 1}`, cityId, kind: ty === T.glass && h > FLOOR * 20 ? 'skyscraper' : ty === T.gable && hl < 0.012 && hw > hl * 0.5 ? 'house' : kinds[ty] || 'building', name: 'Building', h: r4(h), pts: [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, c]) => [r4(x + ux * hl * a - uy * hw * c), r4(y + uy * hl * a + ux * hw * c)]) })) };
    }

    return { update, groups, fillTile, bake, wet, reset() { groups.clear(); rivGrid = null; rivSig = ''; }, USE, T, CLS, FLOOR };
  }

  global.VMFabric = { create, USE, T, CLS, FLOOR, RV, GSTRIDE, TILE, SOLID, GROUND, inset, strip };
})(typeof window !== 'undefined' ? window : globalThis);
