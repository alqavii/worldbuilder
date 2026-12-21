/* Terrain: landscapes made the way real ones are. Broad, smooth uplift raises the ranges, running water carves them into
   branching valleys, and soil creep rounds the crests; then wind and rain shadow, temperature, snow, terrain types that
   follow from them, rivers along the valleys, and places a town would grow. All grids are half resolution unless noted. */
(function (global) {
  'use strict';

  const BASE_PRESETS = {
    pacific_volcanic: { label: 'Pacific Volcanic Arc (Japan / NZ)', topo: 'volcanic_arc', mScale: 1.25, jag: 1.15, wind: 285, rain: 1.2, shadow: 1.1, baseTemp: 11, latGrad: 14, snowSeason: 0.35, minFlow: 170, meander: 0.35, cityStyle: 'asian' },
    alpine_med:       { label: 'Alpine & Mediterranean', topo: 'alpine', mScale: 1.35, jag: 1.25, wind: 245, rain: 0.85, shadow: 1.35, baseTemp: 13, latGrad: 12, snowSeason: 0.30, minFlow: 190, meander: 0.4, cityStyle: 'european' },
    nordic_fjord:     { label: 'Subarctic Fjords & Taiga (Norway / Alaska)', topo: 'alpine', mScale: 1.3, jag: 1.2, wind: 275, rain: 1.15, shadow: 1.1, baseTemp: 1, latGrad: 13, snowSeason: 0.72, minFlow: 165, meander: 0.3, cityStyle: 'coastal' },
    hokkaido_winter:  { label: 'Snowy Volcanic Arc (Hokkaido / Kamchatka)', topo: 'volcanic_arc', mScale: 1.3, jag: 1.15, wind: 300, rain: 1.25, shadow: 1.2, baseTemp: 4, latGrad: 15, snowSeason: 0.65, minFlow: 170, meander: 0.35, cityStyle: 'asian' },
    lush_tropical:    { label: 'Lush Pacific Tropical', topo: 'shield', mScale: 1.1, jag: 0.95, wind: 110, rain: 1.55, shadow: 0.95, baseTemp: 24, latGrad: 6, snowSeason: 0.0, minFlow: 140, meander: 0.45, cityStyle: 'organic' },
    arid_mesa:        { label: 'Arid Canyons & Mesas', topo: 'canyon', mScale: 1.15, jag: 0.85, wind: 260, rain: 0.45, shadow: 1.45, baseTemp: 20, latGrad: 10, snowSeason: 0.05, minFlow: 260, meander: 0.5, cityStyle: 'grid' },
    equatorial_isles: { label: 'Equatorial Monsoon Isles (Indian Ocean)', topo: 'highlands', mScale: 0.5, jag: 1.0, wind: 225, rain: 2.0, shadow: 0.55, baseTemp: 26, latGrad: 3, snowSeason: 0.0, minFlow: 150, meander: 0.45, cityStyle: 'coastal' },
    /* built for Vennsa's real positions. scope: the landmass the preset is for (the editor selects it) */
    vennsa_main:      { label: 'Vennsa Mainland: Subtropical Central Pacific (33°N)', topo: 'highlands', mScale: 0.75, jag: 0.8, wind: 20, wind2: 250, wind2Share: 0.45, rain: 1.3, shadow: 0.5, recycle: 0.5, baseTemp: 19.5, latGrad: 5, snowSeason: 0.08, minFlow: 160, meander: 0.5, cityStyle: 'grid', scope: 'main' },
    harper_island:    { label: 'Harper Island: Tropical West Pacific (23.5°N)', topo: 'shield', mScale: 0.9, jag: 0.9, wind: 160, wind2: 250, wind2Share: 0.5, rain: 1.3, shadow: 0.6, recycle: 0.35, baseTemp: 25.5, latGrad: 0.5, snowSeason: 0.0, minFlow: 110, meander: 0.3, cityStyle: 'coastal', scope: 'harper' },
    temperate_high:   { label: 'Temperate Rolling Highlands', topo: 'highlands', mScale: 0.85, jag: 0.8, wind: 265, rain: 1.15, shadow: 0.8, baseTemp: 9, latGrad: 12, snowSeason: 0.35, minFlow: 150, meander: 0.45, cityStyle: 'european' }
  };

  const clamp = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t, sstep = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const byte = v => v < 0 ? 0 : v > 255 ? 255 : Math.round(v);

  function hash2(x, y, seed) {
    let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return (h ^ (h >>> 16)) >>> 0;
  }
  /* gradient noise, about −1..1: smooth, and without the square lumps that plain value noise leaves */
  const GX = new Float32Array(256), GY = new Float32Array(256); for (let i = 0; i < 256; i++) { GX[i] = Math.cos(i / 128 * Math.PI) * 1.5; GY[i] = Math.sin(i / 128 * Math.PI) * 1.5; }
  function gnoise(x, y, seed) {
    const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    const a = hash2(ix, iy, seed) & 255, b = hash2(ix + 1, iy, seed) & 255, c = hash2(ix, iy + 1, seed) & 255, d = hash2(ix + 1, iy + 1, seed) & 255;
    const p = GX[a] * fx + GY[a] * fy, q = GX[b] * (fx - 1) + GY[b] * fy, r = GX[c] * fx + GY[c] * (fy - 1), s = GX[d] * (fx - 1) + GY[d] * (fy - 1);
    return p + (q - p) * u + (r - p) * v + (p - q - r + s) * u * v;
  }
  /* several sizes of it added up, about 0..1 */
  function fbm(x, y, seed, oct = 4) {
    let sum = 0, amp = 1, norm = 0, f = 1;
    for (let i = 0; i < oct; i++) { sum += amp * gnoise(x * f + i * 5.3, y * f - i * 3.7, seed + i * 31); norm += amp; amp *= 0.5; f *= 2.03; }
    return clamp(0.5 + sum / norm * 0.75, 0, 1);
  }
  /* rounded crests, 0..1, for ridges drawn by hand */
  function ridges(x, y, seed, oct = 3) {
    let sum = 0, amp = 1, norm = 0, f = 1;
    for (let i = 0; i < oct; i++) { const n = gnoise(x * f, y * f, seed + i * 47); sum += amp * (1 - Math.min(1, Math.sqrt(n * n * 3.2 + 0.03))); norm += amp; amp *= 0.45; f *= 2.07; }
    return sum / norm;
  }

  /* average over a square of side 2r + 1, three times (close to a smooth bell), counting only cells where `on` is set,
     so the sea doesn't leak into the coast. The cost doesn't depend on r. */
  function smoothOn(a, on, w, h, r, passes = 3) {
    if (r < 1) return a; const n = w * h, v = new Float32Array(n), c = new Float32Array(n), S = new Float64Array(Math.max(w, h) + 1), C = new Float64Array(Math.max(w, h) + 1);
    for (let p = 0; p < passes; p++) {
      for (let y = 0; y < h; y++) { const o = y * w; for (let x = 0; x < w; x++) { const k = on[o + x] ? 1 : 0; S[x + 1] = S[x] + (k ? a[o + x] : 0); C[x + 1] = C[x] + k; } for (let x = 0; x < w; x++) { const x0 = Math.max(0, x - r), x1 = Math.min(w, x + r + 1); v[o + x] = S[x1] - S[x0]; c[o + x] = C[x1] - C[x0]; } }
      for (let x = 0; x < w; x++) { for (let y = 0; y < h; y++) { S[y + 1] = S[y] + v[y * w + x]; C[y + 1] = C[y] + c[y * w + x]; } for (let y = 0; y < h; y++) { const i = y * w + x; if (!on[i]) continue; const y0 = Math.max(0, y - r), y1 = Math.min(h, y + r + 1), k = C[y1] - C[y0]; if (k > 0) a[i] = (S[y1] - S[y0]) / k; } }
    }
    return a;
  }

  /* ---------- water and land ---------- */
  /* Raise every hollow just enough that all land drains to the sea (or off the map). Cells are taken lowest first. */
  function fillPits(h, land, w, hh, eps = 1e-5) {
    const n = w * hh, seen = new Uint8Array(n), hv = new Float64Array(n + 1), hi = new Int32Array(n + 1); let m = 0;
    const push = (v, i) => { let k = m++; while (k) { const p = (k - 1) >> 1; if (hv[p] <= v) break; hv[k] = hv[p]; hi[k] = hi[p]; k = p; } hv[k] = v; hi[k] = i; };
    for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (land[i] && x && y && x < w - 1 && y < hh - 1) continue; seen[i] = 1; if (!land[i]) { if ((x && land[i - 1]) || (x < w - 1 && land[i + 1]) || (y && land[i - w]) || (y < hh - 1 && land[i + w]) || (x && y && land[i - w - 1]) || (x < w - 1 && y && land[i - w + 1]) || (x && y < hh - 1 && land[i + w - 1]) || (x < w - 1 && y < hh - 1 && land[i + w + 1])) push(-1, i); } else push(h[i], i); }
    while (m) {
      const i = hi[0]; if (--m) { const v = hv[m], q = hi[m]; let k = 0; for (;;) { let c = 2 * k + 1; if (c >= m) break; if (c + 1 < m && hv[c + 1] < hv[c]) c++; if (hv[c] >= v) break; hv[k] = hv[c]; hi[k] = hi[c]; k = c; } hv[k] = v; hi[k] = q; }
      const x = i % w, y = (i / w) | 0, base = land[i] ? h[i] : 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= w || Y >= hh) continue; const j = Y * w + X; if (seen[j]) continue; seen[j] = 1; const lo = base + eps * (dx && dy ? 1.414 : 1); if (h[j] < lo) h[j] = lo; push(h[j], j); }
    }
    return h;
  }
  /* which neighbour each cell drains to (−1: the sea), and an order in which every cell comes after the one it drains to */
  function drainage(h, land, w, hh, jitter) {
    const n = w * hh, to = new Int32Array(n).fill(-1), cnt = new Int32Array(n + 1), order = new Int32Array(n), D = [-1, 1, -w, w, -w - 1, -w + 1, w - 1, w + 1], L = [1, 1, 1, 1, 0.7071, 0.7071, 0.7071, 0.7071]; let q = 0;
    for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) {
      const i = y * w + x; if (!land[i]) continue; if (!x || !y || x === w - 1 || y === hh - 1) { order[q++] = i; continue; }
      let b = -1, bs = 0; const r = jitter ? jitter[i] : 0; for (let k = 0; k < 8; k++) { const j = i + D[k], s = (h[i] - (land[j] ? h[j] : 0)) * L[k] * (jitter ? 0.8 + 0.4 * ((r * (k + 1) * 7.31) % 1) : 1); if (s > bs) { bs = s; b = j; } }
      if (b < 0 || !land[b]) { order[q++] = i; to[i] = b < 0 ? -1 : -2 - b; } else { to[i] = b; cnt[b]++; }
    }
    const at = new Int32Array(n + 1); for (let i = 0; i < n; i++) at[i + 1] = at[i] + cnt[i]; const don = new Int32Array(at[n]), put = at.slice(0, n); for (let i = 0; i < n; i++) if (to[i] >= 0) don[put[to[i]]++] = i;
    for (let k = 0; k < q; k++) { const i = order[k]; for (let j = at[i]; j < at[i + 1]; j++) order[q++] = don[j]; }
    return { to, order, n: q, at, don };
  }
  /* Uplift raises the land, running water wears it down (faster where more water passes and where it is steeper), and soil
     creep rounds the crests. Solved from the coast upwards, so big time steps stay stable and each step costs O(cells). */
  function evolve(h, up, land, w, hh, o) {
    const n = w * hh, A = new Float32Array(n), F = new Float32Array(n), j = new Float32Array(n), M = o.m ?? 0.45; for (let i = 0; i < n; i++) j[i] = (hash2(i, 7, 91) & 65535) / 65536;
    for (let s = 0; s < o.steps; s++) {
      if (s % (o.fill || 8) === 0) fillPits(h, land, w, hh); const D = drainage(h, land, w, hh, j), { to, order } = D;
      A.fill(o.dx * o.dx); for (let k = D.n - 1; k >= 0; k--) { const i = order[k]; if (to[i] >= 0) A[to[i]] += A[i]; }
      for (let k = 0; k < D.n; k++) { const i = order[k], t = to[i]; if (t === -1) { h[i] += (up ? up[i] : 0) * o.dt; continue; } const f = o.dt * Math.pow(A[i], M) / o.dx * (o.soft ? o.soft[i] : 1), b = t >= 0 ? h[t] : 0; h[i] = (h[i] + (up ? up[i] : 0) * o.dt + f * b) / (1 + f); }
      const c = o.creep; if (c > 0) { for (let y = 1; y < hh - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; if (land[i]) F[i] = h[i] + c * ((h[i - 1] + h[i + 1] + h[i - w] + h[i + w]) * 0.2 + (h[i - w - 1] + h[i - w + 1] + h[i + w - 1] + h[i + w + 1]) * 0.05 - h[i]); } for (let i = 0; i < n; i++) if (land[i] && F[i]) h[i] = F[i]; }
    }
    return h;
  }

  function generateRelief(elevL, landHalf, sdfHalf, EW, EH, opts = {}) {
    const seed = (opts.seed | 0) || 101, topo = opts.topo || 'volcanic_arc', mScale = opts.mountainScale ?? 1, jag = clamp(opts.jaggedness ?? 1, 0.4, 2), scope = opts.scopeHalf || null, N = EW * EH;
    const on = new Uint8Array(N); let area = 0, cx = 0, cy = 0; for (let i = 0; i < N; i++) if (landHalf[i] && (!scope || scope[i])) { on[i] = 1; area++; cx += i % EW; cy += (i / EW) | 0; }
    for (let i = 0; i < N; i++) if (!landHalf[i]) elevL[i] = 128; if (!area) return elevL; cx /= area; cy /= area;
    /* the way the land runs, and its size: everything below is laid out along it, so an island of any shape gets a sensible spine */
    let xx = 0, xy = 0, yy = 0; for (let i = 0; i < N; i++) if (on[i]) { const dx = i % EW - cx, dy = ((i / EW) | 0) - cy; xx += dx * dx; xy += dx * dy; yy += dy * dy; }
    const ax = 0.5 * Math.atan2(2 * xy, xx - yy) + (hash2(3, 5, seed) / 4294967296 - 0.5) * 0.5, ux = Math.cos(ax), uy = Math.sin(ax), size = Math.sqrt(area / Math.PI), len = 2 * Math.sqrt(Math.max(xx, yy) / area), k = clamp(size / 210, 0.12, 1.2) / jag;
    const wob = t => (gnoise(t / (130 * k), 3.1, seed + 3) * 46 + gnoise(t / (52 * k), 9.4, seed + 4) * 13) * k;
    const cones = []; if (topo === 'volcanic_arc') for (let t = -len * 1.15, q = 0; t < len * 1.15; q++) { const a = hash2(q, 1, seed) / 4294967296, b = hash2(q, 2, seed) / 4294967296, c = hash2(q, 3, seed) / 4294967296, d = wob(t) + (a - 0.5) * 34 * k; cones.push([cx + ux * t - uy * d, cy + uy * t + ux * d, (11 + 10 * b) * Math.max(0.5, k), 0.55 + 0.6 * c]); t += (44 + 46 * a) * k; }
    /* where the ground is being pushed up, 0..1; low plains get a little too, or they would be dead flat */
    const upAt = (x, y, s) => {
      const X = x + gnoise(x / (95 * k), y / (95 * k), seed + 11) * 30 * k, Y = y + gnoise(x / (95 * k) + 7.3, y / (95 * k) - 4.1, seed + 12) * 30 * k, belt = (L, w, q) => { const n = gnoise(X / (L * k) + q, Y / (L * k) - q, seed + 20 + q); return Math.exp(-(n * n) / (w * w)); }, patch = (L, q) => gnoise(X / (L * k) - q, Y / (L * k) + q, seed + 40 + q);
      let u;
      if (topo === 'alpine') u = 0.055 + 0.95 * belt(165, 0.3, 1) * sstep(-0.55, 0.5, patch(105, 2)) + 0.3 * belt(80, 0.22, 3) * sstep(-0.2, 0.6, patch(120, 4));
      else if (topo === 'volcanic_arc') { const dx = X - cx, dy = Y - cy, t = dx * ux + dy * uy, d = -dx * uy + dy * ux - wob(t), w = 40 * k; u = 0.06 + 0.42 * Math.exp(-(d * d) / (2 * w * w)) * sstep(-0.7, 0.35, patch(70, 5)) + 0.16 * sstep(0.05, 0.7, patch(110, 6)); for (const [a, b, r, p] of cones) { const q = (x - a) ** 2 + (y - b) ** 2; if (q < r * r * 9) u += p * Math.exp(-q / (r * r)); } }
      else if (topo === 'shield') { const d = Math.hypot(X - cx, Y - cy) / Math.max(10, size * 1.02), dome = Math.max(0, 1 - d); u = 0.07 + 0.95 * Math.pow(dome, 1.5) + 0.18 * sstep(0, 0.7, patch(75, 7)) * (1 - dome); }
      else if (topo === 'canyon') u = 0.16 + 0.55 * sstep(-0.12, 0.2, patch(95, 8)) + 0.3 * sstep(0.1, 0.35, patch(60, 9));
      else u = 0.1 + 0.42 * sstep(-0.15, 0.65, patch(115, 10)) + 0.55 * belt(175, 0.2, 11) * sstep(-0.35, 0.5, patch(90, 12));
      return u * (0.3 + 0.7 * sstep(0, 18 * Math.max(0.4, k), s));
    };
    const hard = (x, y) => 0.6 + 0.9 * fbm(x / (34 * k), y / (34 * k), seed + 60, 3) + (topo === 'canyon' ? 0.5 : 0);
    /* coarse to fine: most of the work on a quarter-size grid, then a few steps at each finer size for the smaller valleys */
    let H = null, pw = 0, ph = 0, pd = 0;
    for (const [d, steps, dt, creep] of [[4, 46, 0.42, 0.05], [2, 16, 0.16, 0.1], [1, 7, 0.09, 0.2]]) {
      const w = Math.ceil(EW / d), hh = Math.ceil(EH / d), n = w * hh, land = new Uint8Array(n), up = new Float32Array(n), soft = new Float32Array(n), h = new Float32Array(n);
      for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) {
        const i = y * w + x, fx = Math.min(EW - 1, x * d + (d >> 1)), fy = Math.min(EH - 1, y * d + (d >> 1)), f = fy * EW + fx; if (!on[f]) continue; land[i] = 1; up[i] = upAt(fx, fy, sdfHalf[f]); soft[i] = hard(fx, fy);
        if (!H) h[i] = 0.02 * (hash2(x, y, seed + 70) / 4294967296) + 0.002 * sdfHalf[f];
        else { /* bent a little on the way up, which hides the eight directions water could take on the coarser grid */
          const bx = clamp((fx + gnoise(fx / 9, fy / 9, seed + 80) * pd * 0.9 - (pd >> 1)) / pd, 0, pw - 1.001), by = clamp((fy + gnoise(fx / 9 + 4.4, fy / 9, seed + 81) * pd * 0.9 - (pd >> 1)) / pd, 0, ph - 1.001), ix = bx | 0, iy = by | 0, u = bx - ix, v = by - iy, q = iy * pw + ix;
          h[i] = (H[q] * (1 - u) + H[q + 1] * u) * (1 - v) + (H[q + pw] * (1 - u) + H[q + pw + 1] * u) * v; }
      }
      H = evolve(h, up, land, w, hh, { steps, dt, creep, dx: d, soft }); pw = w; ph = hh; pd = d;
    }
    smoothOn(H, on, EW, EH, 1, 1);
    /* mesas: flat steps with short steep edges */
    const all = []; for (let i = 0; i < N; i += 3) if (on[i]) all.push(H[i]); all.sort((a, b) => a - b); const top = all[Math.floor(all.length * 0.99)] || 1;
    if (topo === 'canyon') { for (let i = 0; i < N; i++) if (on[i]) { const t = H[i] / top * 4.2, f = Math.floor(t); H[i] = top * (f + 0.3 * (t - f) + 0.7 * sstep(0.12, 0.5, t - f)) / 4.2; } smoothOn(H, on, EW, EH, 1, 1); }
    if (topo === 'shield' && size > 20) { let bi = -1; for (let i = 0; i < N; i++) if (on[i] && (bi < 0 || H[i] > H[bi])) bi = i; const r = clamp(size * 0.07, 3, 11), bx = bi % EW, by = (bi / EW) | 0, rim = H[bi]; for (let y = Math.max(0, Math.floor(by - r * 2)); y < Math.min(EH, by + r * 2); y++) for (let x = Math.max(0, Math.floor(bx - r * 2)); x < Math.min(EW, bx + r * 2); x++) { const i = y * EW + x, q = Math.hypot(x - bx, y - by) / r; if (on[i]) H[i] = lerp(rim * 0.74, H[i], sstep(0.45, 1.1, q)); } }
    const peak = Math.min(0.95, ({ alpine: 0.62, volcanic_arc: 0.5, shield: 0.6, canyon: 0.5, highlands: 0.46 }[topo] || 0.46) * mScale), bow = topo === 'canyon' ? 1 : 1.12;
    for (let i = 0; i < N; i++) if (on[i]) { const t = Math.max(0, H[i] / top); elevL[i] = byte(128 + 127 * Math.min(1, peak * (t < 1 ? Math.pow(t, bow) : 1 + (t - 1) * 0.8))); }
    return elevL;
  }

  /* more wear on whatever relief is there (hand-sculpted too): valleys deepen and join up, crests soften, summits keep their height */
  function erodeElevation(elevL, landHalf, EW, EH, opts = {}) {
    const N = EW * EH, scope = opts.scopeHalf || null, on = new Uint8Array(N), h = new Float32Array(N), low = new Float32Array(N), v0 = [], v1 = [];
    for (let i = 0; i < N; i++) if (landHalf[i] && (!scope || scope[i])) { on[i] = 1; const e = (elevL[i] - 128) / 127; h[i] = Math.max(0, e); low[i] = Math.min(0, e); if (i % 3 === 0) v0.push(h[i]); }
    if (!v0.length) return elevL; evolve(h, null, on, EW, EH, { steps: 5, dt: 0.02, creep: 0.22, dx: 1 });
    for (let i = 0; i < N; i += 3) if (on[i]) v1.push(h[i]); const p99 = a => { a.sort((x, y) => x - y); return a[Math.floor(a.length * 0.99)] || 0; }, k = clamp(p99(v0) / Math.max(1e-4, p99(v1)), 1, 1.5);
    for (let i = 0; i < N; i++) if (on[i]) elevL[i] = byte(128 + 127 * (low[i] < 0 ? low[i] : h[i] * k)); else if (!landHalf[i]) elevL[i] = 128;
    return elevL;
  }

  /* slopes too steep to stand slide until they lie at a stable angle */
  function thermalErosion(elevL, landHalf, EW, EH, opts = {}) {
    const its = opts.iterations || 14, talus = opts.talus ?? 7, rate = opts.rate ?? 0.22, scope = opts.scopeHalf || null, N = EW * EH, h = Float32Array.from(elevL), d = new Float32Array(N), D = [1, EW, EW + 1, EW - 1], T = [talus, talus, talus * 1.414, talus * 1.414], on = new Uint8Array(N);
    for (let i = 0; i < N; i++) on[i] = landHalf[i] && (!scope || scope[i]) ? 1 : 0;
    for (let it = 0; it < its; it++) {
      d.fill(0); let moved = 0;
      for (let y = 1; y < EH - 1; y++) for (let x = 1; x < EW - 1; x++) { const i = y * EW + x; if (!on[i]) continue; for (let k = 0; k < 4; k++) { const j = i + D[k]; if (!on[j]) continue; const s = h[i] - h[j], o = Math.abs(s) - T[k]; if (o > 0) { const m = o * rate * (s > 0 ? 0.5 : -0.5); d[i] -= m; d[j] += m; moved++; } } }
      if (!moved) break; for (let i = 0; i < N; i++) h[i] += d[i];
    }
    for (let i = 0; i < N; i++) if (on[i]) elevL[i] = byte(h[i]); else if (!landHalf[i]) elevL[i] = 128;
    return elevL;
  }

  function sculptRidgeLine(elevL, landHalf, EW, EH, pts, opts = {}) {
    if (!pts || pts.length < 2) return elevL;
    const radius = (opts.radius ?? 16) * 0.5;
    const height = opts.height ?? 78;
    const jag = opts.jaggedness ?? 1.0;
    const seed = (opts.seed | 0) || 101;
    const hp = pts.map(([x, y]) => [x * 0.5, y * 0.5]);
    let x0 = EW, y0 = EH, x1 = 0, y1 = 0;
    for (const [x, y] of hp) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    x0 = Math.max(0, Math.floor(x0 - radius)); y0 = Math.max(0, Math.floor(y0 - radius));
    x1 = Math.min(EW - 1, Math.ceil(x1 + radius)); y1 = Math.min(EH - 1, Math.ceil(y1 + radius));
    const r2 = radius * radius;

    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = y * EW + x; if (!landHalf[i]) continue;
        let d2Min = r2 + 1;
        for (let k = 1; k < hp.length; k++) {
          const ax = hp[k - 1][0], ay = hp[k - 1][1], dx = hp[k][0] - ax, dy = hp[k][1] - ay, l2 = dx * dx + dy * dy || 1;
          let t = ((x - ax) * dx + (y - ay) * dy) / l2;
          if (t < 0) t = 0; else if (t > 1) t = 1;
          const d2 = (x - (ax + t * dx)) ** 2 + (y - (ay + t * dy)) ** 2;
          if (d2 < d2Min) d2Min = d2;
        }
        if (d2Min >= r2) continue;
        const f = Math.pow(1 - Math.sqrt(d2Min) / radius, 1.5);
        const rdg = 0.6 + 0.6 * ridges(x * 0.045 * jag, y * 0.045 * jag, seed + 17, 3);
        const v = Math.round(elevL[i] + height * f * rdg);
        elevL[i] = v < 0 ? 0 : v > 255 ? 255 : v;
      }
    }
    return elevL;
  }

  /* mountains given as soft cones [x, y, spread, strength] in full-resolution cells (Zaraya's traced ranges): their summed
     footprint is raised with ridged noise, so each cone gets spurs and gullies rather than a smooth dome */
  function sculptPeaks(elevL, landHalf, EW, EH, peaks, opts = {}) {
    if (!peaks || !peaks.length) return elevL;
    const height = opts.height ?? 92, jag = opts.jaggedness ?? 1.0, seed = (opts.seed | 0) || 101, scopeHalf = opts.scopeHalf || null;
    const field = new Float32Array(EW * EH), foot = new Float32Array(EW * EH);
    for (const [px, py, ps, pa] of peaks) {
      const cx = px * 0.5, cy = py * 0.5, sg = Math.max(1.6, ps * 0.62), r = Math.ceil(sg * 3.2), inv = 1 / (2 * sg * sg);
      const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(EW - 1, Math.ceil(cx + r));
      const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(EH - 1, Math.ceil(cy + r));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) field[y * EW + x] += pa * Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) * inv);
    }
    /* summits close together share a broad body of high ground, so they read as one range and not as a row of balls */
    foot.set(field); smoothOn(foot, landHalf, EW, EH, 7, 3);
    for (let y = 0; y < EH; y++) for (let x = 0; x < EW; x++) {
      const i = y * EW + x; if (foot[i] < 0.004 || !landHalf[i] || (scopeHalf && !scopeHalf[i])) continue;
      /* read the peaks through a bent grid: spurs and saddles instead of circles */
      const wx = x + 5.5 * gnoise(x / 15, y / 15, seed + 43) + 2.2 * gnoise(x / 6, y / 6, seed + 44), wy = y + 5.5 * gnoise(x / 15, y / 15, seed + 45) + 2.2 * gnoise(x / 6, y / 6, seed + 46);
      const gx = clamp(wx, 0, EW - 1.001), gy = clamp(wy, 0, EH - 1.001), ix = gx | 0, iy = gy | 0, fx = gx - ix, fy = gy - iy, k = iy * EW + ix;
      const m = (field[k] * (1 - fx) + field[k + 1] * fx) * (1 - fy) + (field[k + EW] * (1 - fx) + field[k + EW + 1] * fx) * fy;
      const top = 1 - Math.exp(-1.15 * m), hills = 1 - Math.exp(-2.6 * foot[i]), rdg = ridges(x * 0.05 * jag + 3.7, y * 0.05 * jag - 1.3, seed + 41, 3);
      elevL[i] = clamp(Math.round(elevL[i] + height * (top * (0.42 + 0.45 * rdg) + hills * (0.3 + 0.35 * rdg))), 0, 255);
    }
    return elevL;
  }

  function sculptValleyLine(elevL, landHalf, EW, EH, pts, opts = {}) {
    if (!pts || pts.length < 2) return elevL;
    const radius = (opts.radius ?? 14) * 0.5;
    const depth = opts.depth ?? 62;
    const hp = pts.map(([x, y]) => [x * 0.5, y * 0.5]);
    let x0 = EW, y0 = EH, x1 = 0, y1 = 0;
    for (const [x, y] of hp) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
    x0 = Math.max(0, Math.floor(x0 - radius)); y0 = Math.max(0, Math.floor(y0 - radius));
    x1 = Math.min(EW - 1, Math.ceil(x1 + radius)); y1 = Math.min(EH - 1, Math.ceil(y1 + radius));
    const r2 = radius * radius;

    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = y * EW + x; if (!landHalf[i]) continue;
        let d2Min = r2 + 1;
        for (let k = 1; k < hp.length; k++) {
          const ax = hp[k - 1][0], ay = hp[k - 1][1], dx = hp[k][0] - ax, dy = hp[k][1] - ay, l2 = dx * dx + dy * dy || 1;
          let t = ((x - ax) * dx + (y - ay) * dy) / l2;
          if (t < 0) t = 0; else if (t > 1) t = 1;
          const d2 = (x - (ax + t * dx)) ** 2 + (y - (ay + t * dy)) ** 2;
          if (d2 < d2Min) d2Min = d2;
        }
        if (d2Min >= r2) continue;
        const dNorm = Math.sqrt(d2Min) / radius;
        const f = opts.flatBottom ? (1 - Math.min(1, Math.max(0, (dNorm - 0.25) / 0.75))) : Math.pow(1 - dNorm, 1.4);
        const v = Math.round(elevL[i] - depth * f);
        elevL[i] = v < 0 ? 0 : v > 255 ? 255 : v;
      }
    }
    return elevL;
  }

  function simulateClimate(elevL, moistL, landHalf, EW, EH, opts = {}) {
    const raininess = opts.raininess ?? 1.0, shadow = opts.rainShadow ?? 1.0, scope = opts.scopeHalf || null, N = EW * EH, rain = new Float32Array(N), hum = new Float32Array(N);
    /* moisture recycling: share of rain that forests and soil give back to the air (high in humid climates),
       so a large wet island's interior isn't parched just because it is far from the windward coast */
    const recycle = clamp(0.3 + 0.6 * (opts.recycle ?? 0), 0, 0.9), on = new Uint8Array(N), el = new Float32Array(N), local = new Float32Array(N), seed = (opts.seed | 0) || 101; let any = 0;
    for (let i = 0; i < N; i++) if (landHalf[i]) { el[i] = Math.max(0, (elevL[i] - 128) / 127); const x = i % EW, y = (i / EW) | 0; local[i] = 1 + 0.6 * gnoise(x / 85, y / 85, seed + 151) + 0.3 * gnoise(x / 26, y / 26, seed + 152); if (!scope || scope[i]) { on[i] = 1; any++; } } if (!any) return moistL;
    smoothOn(el, landHalf, EW, EH, 2, 2); /* air rides over the range as a whole, not over every gully */
    /* one wet season's rain, with moist air moving toward angDeg. Air is passed on from the two cells upwind, mixed in
       proportion to the wind, so it spreads a little sideways and leaves no streaks */
    const season = (angDeg, weight) => {
      const a = angDeg * Math.PI / 180, wx = Math.cos(a), wy = Math.sin(a), sx = wx >= 0 ? 1 : -1, sy = wy >= 0 ? 1 : -1, sum = Math.abs(wx) + Math.abs(wy), px = Math.abs(wx) / sum, step = 1 / sum;
      hum.fill(0.85); for (let q = 0; q < EH; q++) { const y = sy > 0 ? q : EH - 1 - q; for (let r = 0; r < EW; r++) {
        const x = sx > 0 ? r : EW - 1 - r, i = y * EW + x, ux = x - sx, uy = y - sy, a1 = ux >= 0 && ux < EW ? i - sx : i, b1 = uy >= 0 && uy < EH ? i - sy * EW : i, air = (a1 === i ? 0.85 : hum[a1]) * px + (b1 === i ? 0.85 : hum[b1]) * (1 - px);
        if (!landHalf[i]) { hum[i] = Math.min(1, air + 0.14 * step); continue; }
        const up = el[a1] * px + el[b1] * (1 - px), oro = Math.max(0, el[i] - up) / step * 3.5 + el[i] * 0.55, fall = Math.min(0.6, (0.016 * Math.max(0.2, local[i]) + 0.1 * oro) * raininess) * air;
        rain[i] += fall * weight; hum[i] = Math.max(0.05, air - fall * step * Math.max(0.02, 0.28 + 0.55 * shadow - recycle * (1 - Math.min(1, oro)))); } }
    };
    /* a second wet season (monsoon-like reversal) with its own wind, sharing the year's rain */
    if (opts.wind2Deg != null) { const w2 = clamp(opts.wind2Share ?? 0.5, 0, 1); season(opts.windAngleDeg ?? 270, 1 - w2); season(opts.wind2Deg, w2); } else season(opts.windAngleDeg ?? 270, 1);
    smoothOn(rain, landHalf, EW, EH, 4, 2);
    /* where the wind runs along a coast the wet belt would end in a ruler-straight edge: let it wander */
    { const r0 = rain.slice(); for (let y = 0; y < EH; y++) for (let x = 0; x < EW; x++) { const i = y * EW + x; if (!on[i]) continue; const X = Math.round(x + gnoise(x / 34, y / 34, seed + 153) * 17 + gnoise(x / 13, y / 13, seed + 155) * 5), Y = Math.round(y + gnoise(x / 34 + 5.1, y / 34, seed + 154) * 17), j = Y * EW + X; if (X >= 0 && Y >= 0 && X < EW && Y < EH && landHalf[j]) rain[i] = r0[j]; } smoothOn(rain, landHalf, EW, EH, 2, 1); }
    /* wetness is measured against the land being generated (its middle and its spread), so one landmass's build isn't skewed
       by the other, and every climate gets its own mix of wet and dry country around its general level */
    let sum = 0, sq = 0; for (let i = 0; i < N; i++) if (landHalf[i]) { rain[i] = Math.log(rain[i] + 1e-4); if (on[i]) { sum += rain[i]; sq += rain[i] * rain[i]; } }
    const mean = sum / any, sd = Math.max(0.08, Math.sqrt(Math.max(0, sq / any - mean * mean))), base = 0.09 + (raininess - 1) * (raininess < 1 ? 0.72 : 0.55), span = Math.min(0.31, 0.2 + sd * 0.25);
    for (let i = 0; i < N; i++) if (!landHalf[i]) moistL[i] = 128; else if (on[i]) moistL[i] = byte(128 + clamp(base + span * clamp((rain[i] - mean) / sd, -2.4, 2.4), -1, 1) * 122);
    return moistL;
  }

  const tempByteToC = b => -25 + (b / 255) * 65, tempCToByte = c => byte(((c + 25) / 65) * 255);

  function simulateTemperature(elevL, tempL, landHalf, sdfHalf, EW, EH, opts = {}) {
    const baseTemp = opts.baseTemp ?? 11, latGrad = opts.latGrad ?? 14, lapse = opts.lapseRate ?? 20, seed = (opts.seed | 0) || 101, scope = opts.scopeHalf || null, region = opts.regionHalf || null;
    for (let y = 0; y < EH; y++) {
      const lat = ((y / Math.max(1, EH - 1)) - 0.5) * (global.VMGen.hemisphere || 1), sea = baseTemp + lat * latGrad * 0.7;
      for (let x = 0; x < EW; x++) {
        const i = y * EW + x; if (!landHalf[i]) { if (!region || region[i]) tempL[i] = tempCToByte(sea); continue; } if (scope && !scope[i]) continue;
        const c = 0.22 * Math.exp(-sdfHalf[i] / 14), t = baseTemp + lat * latGrad - Math.max(0, (elevL[i] - 128) / 127) * lapse + gnoise(x / 70, y / 70, seed + 211) * 1.2; tempL[i] = tempCToByte(t * (1 - c) + sea * c);
      }
    }
    return tempL;
  }

  function simulateSnowfall(elevL, moistL, tempL, snowL, landHalf, EW, EH, opts = {}) {
    const ss = opts.snowSeason ?? 0.35, scope = opts.scopeHalf || null, N = EW * EH, a = new Float32Array(N), freeze = -1.5 + ss * 7.5;
    for (let i = 0; i < N; i++) if (landHalf[i]) { const t = tempByteToC(tempL[i]), mo = (moistL[i] - 128) / 127, el = Math.max(0, (elevL[i] - 128) / 127); a[i] = ss <= 0.01 ? clamp((-4 - t) / 10, 0, 1) : Math.min(1, clamp((freeze - t) / 9, 0, 1) * clamp(0.72 + mo * 0.55, 0.18, 1.25) * (0.45 + 0.85 * ss) + Math.max(0, el - 0.72) * 1.4); }
    smoothOn(a, landHalf, EW, EH, 1, 2);
    for (let i = 0; i < N; i++) if (!landHalf[i]) snowL[i] = 0; else if (!scope || scope[i]) snowL[i] = byte(clamp(a[i], 0, 1) * 255);
    return snowL;
  }

  /* Paint each cell with the terrain its climate calls for. Heights, wetness and warmth are smoothed first, the result is
     tidied by majority vote, and scraps are taken over by what surrounds them, so types come in broad, natural areas. */
  function autoPaintBiomes(terr, blendL, elevL, moistL, varL, land, sdfArr, terrains, W, H, EW, EH, opts = {}) {
    const keepTown = opts.preserveUrban !== false, scope = opts.scopeFull || null, tempL = opts.tempL || null, seed = (opts.seed | 0) || 101, N = W * H, EN = EW * EH;
    const by = {}; for (const t of terrains) if (!by[t.tex]) by[t.tex] = t.id; const pick = (...ks) => { for (const k of ks) if (by[k]) return by[k]; return terrains[0] ? terrains[0].id : 1; };
    const T = { sand: pick('sand', 'dunes', 'grass'), dunes: pick('dunes', 'sand', 'scrub'), snow: pick('snow', 'alpine', 'mountain'), alpine: pick('alpine', 'mountain', 'snow'), mtn: pick('mountain', 'alpine', 'hills'), canyon: pick('canyon', 'plateau', 'scrub', 'mountain'), plateau: pick('plateau', 'scrub', 'hills'), hills: pick('hills', 'grass'), wet: pick('wetland', 'grass'), trop: pick('tropical', 'forest', 'grass'), forest: pick('forest', 'grass'), wood: pick('woodland', 'forest', 'grass'), taiga: pick('taiga', 'forest', 'grass'), tundra: pick('tundra', 'alpine', 'scrub', 'grass'), snowplain: pick('snowplain', 'snow', 'tundra'), ice: pick('ice', 'snow', 'water'), grass: pick('grass', 'valley'), valley: pick('valley', 'grass'), farm: pick('farm', 'grass'), scrub: pick('scrub', 'sand', 'grass') };
    const kept = new Set(), idWater = by.water || 0; for (const t of terrains) if (t.tex === 'downtown' || t.tex === 'urban' || t.tex === 'suburbs' || t.tex === 'water') kept.add(t.id);

    const lh = new Uint8Array(EN), el = new Float32Array(EN), mo = new Float32Array(EN), tc = new Float32Array(EN), wide = new Float32Array(EN), sl = new Float32Array(EN);
    for (let y = 0; y < EH; y++) for (let x = 0; x < EW; x++) { const i = y * EW + x; lh[i] = land[Math.min(H - 1, y * 2) * W + Math.min(W - 1, x * 2)]; el[i] = wide[i] = (elevL[i] - 128) / 127; mo[i] = (moistL[i] - 128) / 127; tc[i] = tempL ? tempByteToC(tempL[i]) : 12 + (y / Math.max(1, EH - 1) - 0.5) * 10 - Math.max(0, el[i]) * 18; }
    smoothOn(el, lh, EW, EH, 1, 3); smoothOn(wide, lh, EW, EH, 9, 2); smoothOn(mo, lh, EW, EH, 2, 2); smoothOn(tc, lh, EW, EH, 1, 3);
    for (let y = 1; y < EH - 1; y++) for (let x = 1; x < EW - 1; x++) { const i = y * EW + x; if (lh[i] && lh[i - 1] && lh[i + 1] && lh[i - EW] && lh[i + EW]) sl[i] = Math.hypot(el[i + 1] - el[i - 1], el[i + EW] - el[i - EW]) * 2.65; } smoothOn(sl, lh, EW, EH, 2, 2);

    const mine = i => land[i] && !(scope && !scope[i]) && !(keepTown && kept.has(terr[i]));
    const own = new Uint8Array(N), out = new Uint8Array(N);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x; if (!mine(i)) continue; own[i] = 1;
      const n = gnoise(x / 58, y / 58, seed + 99) * 0.42 + gnoise(x / 24, y / 24, seed + 98) * 0.34 + gnoise(x / 10, y / 10, seed + 97) * 0.12, n2 = gnoise(x / 40 + 9.1, y / 40, seed + 96) + 0.5 * gnoise(x / 17, y / 17 + 5.7, seed + 95), sd = sdfArr[i];
      /* the half-size layers at this spot, from the four cells around it that are land */
      const u = clamp(x * 0.5 - 0.25, 0, EW - 1.001), v = clamp(y * 0.5 - 0.25, 0, EH - 1.001), a = (v | 0) * EW + (u | 0), fx = u - (u | 0), fy = v - (v | 0); let wa = lh[a] * (1 - fx) * (1 - fy), wb = lh[a + 1] * fx * (1 - fy), wc = lh[a + EW] * (1 - fx) * fy, wd = lh[a + EW + 1] * fx * fy; const ws = wa + wb + wc + wd;
      if (ws > 0) { wa /= ws; wb /= ws; wc /= ws; wd /= ws; } else wa = 1; const b = a + 1, c = a + EW, d = c + 1;
      const E = el[a] * wa + el[b] * wb + el[c] * wc + el[d] * wd, m = mo[a] * wa + mo[b] * wb + mo[c] * wc + mo[d] * wd + n * 0.3, t = tc[a] * wa + tc[b] * wb + tc[c] * wc + tc[d] * wd + n * 1.6, s = sl[a] * wa + sl[b] * wb + sl[c] * wc + sl[d] * wd, rel = E - (wide[a] * wa + wide[b] * wb + wide[c] * wc + wide[d] * wd);
      if (!(x & 1) && !(y & 1)) varL[Math.min(EH - 1, y >> 1) * EW + Math.min(EW - 1, x >> 1)] = byte(128 + n * 150);
      let k;
      if (sd < 1.7 + n * 1.5 && E < 0.1 && s < 0.3) k = t < -2 ? (m > 0.1 ? 'ice' : 'snowplain') : m < -0.35 ? 'dunes' : 'sand';
      else if (t < -8 || E > 0.74) k = m > 0.3 && s < 0.12 ? 'ice' : 'snow';
      else if (E > 0.47 + n * 0.05) k = t < 0 ? 'snow' : 'alpine';
      else if (E > 0.29 + n * 0.05 || s > 0.42) k = t > 10 && m > 0.2 && E < 0.42 ? (t > 18.5 ? 'trop' : 'forest') : t < -3 ? 'alpine' : m < -0.32 ? 'canyon' : 'mtn'; /* warm, wet slopes below the treeline are forested, not bare rock */
      else if (rel < -0.045 && s < 0.16 && t > 4 && m > -0.3 && m < 0.34 && !(t > 18.5 && m > 0.24)) k = 'valley'; /* broad valley floors */
      else if (E > 0.135 + n * 0.04) k = t < -3 ? 'tundra' : t > 10 && m > 0.16 ? (t > 18.5 ? 'trop' : m > 0.34 ? 'forest' : 'wood') : t < 5 && m > -0.1 ? 'taiga' : m < -0.3 && s < 0.14 ? 'plateau' : 'hills';
      else if (t < -2) k = E < 0.03 && m > 0.4 ? 'ice' : m > 0.05 ? 'snowplain' : 'tundra';
      else if (t < 5.5) k = m > 0.5 && E < 0.035 && n > 0.08 ? 'wet' : m > -0.08 ? 'taiga' : 'tundra';
      else { const warm = t > 18.5; k = m > 0.44 && E < 0.035 && s < 0.08 && n > 0.1 ? 'wet' : m > 0.24 ? (warm && n2 > -0.45 ? 'trop' : 'forest') : m > 0.06 ? (n2 > 0.55 && s < 0.14 ? 'farm' : 'wood') : m > -0.27 ? (n2 > 0.1 && s < 0.14 ? 'farm' : 'grass') : m > -0.48 ? (n2 < -0.35 ? 'grass' : 'scrub') : 'dunes'; }
      out[i] = T[k];
    }
    /* majority of the 5 × 5 cells around, twice */
    const cnt = new Uint8Array(256);
    for (let p = 0; p < 2; p++) { const src = out.slice(); for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) { const i = y * W + x, c = src[i]; if (!c) continue; if (src[i - 2] === c && src[i + 2] === c && src[i - 2 * W] === c && src[i + 2 * W] === c && src[i - W - 1] === c && src[i + W + 1] === c) continue; let b = c, bn = 0; for (let v = -2; v <= 2; v++) for (let u = -2; u <= 2; u++) { const q = src[i + v * W + u]; if (q && ++cnt[q] > bn) { bn = cnt[q]; b = q; } } for (let v = -2; v <= 2; v++) for (let u = -2; u <= 2; u++) cnt[src[i + v * W + u]] = 0; if (bn > cnt[c]) out[i] = b; } }
    /* scraps smaller than 60 cells (30 km²) join their biggest neighbour; beaches are meant to be thin */
    const lab = new Uint8Array(N), stack = []; for (let s0 = 0; s0 < N; s0++) { const c = out[s0]; if (!c || lab[s0] || c === T.sand) continue; const cells = [s0], near = new Map(); lab[s0] = 1; stack.push(s0); while (stack.length) { const i = stack.pop(); for (const j of [i - 1, i + 1, i - W, i + W]) { if (j < 0 || j >= N) continue; if (out[j] === c) { if (!lab[j]) { lab[j] = 1; stack.push(j); if (cells.length < 61) cells.push(j); } } else if (out[j]) near.set(out[j], (near.get(out[j]) || 0) + 1); } } if (cells.length < 60 && near.size) { let b = 0, bn = 0; for (const [t, q] of near) if (q > bn && t !== T.sand) { bn = q; b = t; } if (b) for (const i of cells) out[i] = b; } }
    for (let i = 0; i < N; i++) if (own[i] && out[i]) terr[i] = out[i];

    /* soft borders: a band around every change of type */
    const on = new Uint8Array(N), b = new Float32Array(N); for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) { const i = y * W + x; if (!land[i]) continue; on[i] = 1; const t = terr[i]; if (own[i] && ((land[i - 1] && terr[i - 1] !== t) || (land[i + 1] && terr[i + 1] !== t) || (land[i - W] && terr[i - W] !== t) || (land[i + W] && terr[i + W] !== t))) b[i] = 255; }
    smoothOn(b, on, W, H, 3, 3); for (let i = 0; i < N; i++) if (own[i]) blendL[i] = byte(Math.min(terr[i] === idWater ? 40 : 255, b[i] * 1.6));
  }

  /* Follow the water: hollows are filled so everything drains, flow is added up, and the biggest streams are traced from
     their mouths up to their springs, then their larger side streams the same way, down to minFlow. */
  function generateRivers(elevL, land, sdfArr, W, H, EW, EH, opts = {}) {
    const seed = (opts.seed | 0) || 101, minFlow = opts.minFlow ?? 180, meander = opts.meander ?? 0.35, wide = opts.widthScale ?? 1, scope = opts.scopeHalf || null, N = EW * EH, lh = new Uint8Array(N), h = new Float32Array(N), jit = new Float32Array(N);
    for (let y = 0; y < EH; y++) for (let x = 0; x < EW; x++) { const i = y * EW + x, m = (y * 2) * W + x * 2; lh[i] = land[m] ? 1 : 0; if (lh[i]) h[i] = Math.max(0, (elevL[i] - 128) / 127) + 0.012 * fbm(x / 16, y / 16, seed + 303, 3) + Math.min(60, sdfArr[m]) * 0.0004 + 0.05 * Math.min(1, sdfArr[m] / 9); jit[i] = (hash2(i, 13, seed) & 65535) / 65536; }
    /* towns already built stand a little higher here, so new rivers find their way round them */
    for (const a of opts.avoid || []) { const X = a.x / 2, Y = a.y / 2, R = a.r / 2 * 1.5 + 2; for (let y = Math.max(0, Math.floor(Y - R)); y <= Math.min(EH - 1, Y + R); y++) for (let x = Math.max(0, Math.floor(X - R)); x <= Math.min(EW - 1, X + R); x++) { const d = Math.hypot(x - X, y - Y) / R; if (d < 1) h[y * EW + x] += 0.35 * (1 - d * d); } }
    smoothOn(h, lh, EW, EH, 1, 1); fillPits(h, lh, EW, EH, 1e-5); const D = drainage(h, lh, EW, EH, jit), { to, order, at, don } = D, acc = new Float32Array(N).fill(1); for (let k = D.n - 1; k >= 0; k--) if (to[order[k]] >= 0) acc[to[order[k]]] += acc[order[k]];
    /* candidates: river mouths first; a side stream joins the list when the river it flows into has been traced */
    const queue = []; for (let k = 0; k < D.n; k++) { const i = order[k]; if (to[i] < -1 && acc[i] >= minFlow && (!scope || scope[i])) queue.push(i); }
    const NAMES = ['Fosse', 'Aurelia', 'Valen', 'Serene', 'Kestrel', 'Verdant', 'Silver', 'Cinder', 'Oakhaven', 'Solstice', 'Tamar', 'Vesper', 'Linden', 'Maris', 'Corrin', 'Halden', 'Isen', 'Marlow', 'Orrin', 'Rowan', 'Selwyn', 'Teme', 'Wren', 'Yarrow', 'Ash', 'Brennan', 'Caldew', 'Dove'], placed = new Map(), rivers = [];
    while (queue.length && rivers.length < 28) {
      let q = 0; for (let k = 1; k < queue.length; k++) if (acc[queue[k]] > acc[queue[q]]) q = k; const mouth = queue.splice(q, 1)[0], path = [mouth]; let i = mouth;
      for (;;) { let b = -1; for (let k = at[i]; k < at[i + 1]; k++) if (b < 0 || acc[don[k]] > acc[b]) b = don[k]; if (b < 0 || acc[b] < minFlow * 0.4) break; path.push(b); i = b; }
      if (path.length < 14) continue; const inPath = new Set(path); for (const c of path) for (let k = at[c]; k < at[c + 1]; k++) if (!inPath.has(don[k]) && acc[don[k]] >= minFlow * 1.5) queue.push(don[k]);
      /* cell centres, smoothed along the way, with loops where the ground is flat */
      path.reverse(); const n = path.length, X = path.map(c => (c % EW) * 2 + 1), Y = path.map(c => ((c / EW) | 0) * 2 + 1), px = [], py = []; for (let k = 0; k < n; k++) { let sx = 0, sy = 0, w = 0; const r = Math.min(4, k, n - 1 - k); for (let j = -r; j <= r; j++) { const g = Math.exp(-j * j / 6); sx += X[k + j] * g; sy += Y[k + j] * g; w += g; } px.push(sx / w); py.push(sy / w); }
      const id = rivers.length + 1, width = +clamp(Math.sqrt(acc[mouth]) * 0.026 * wide, 0.4, 3.2).toFixed(2), pts = []; for (let k = 0; k < n; k++) {
        const a = Math.max(0, k - 2), b = Math.min(n - 1, k + 2), tx = px[b] - px[a], ty = py[b] - py[a], l = Math.hypot(tx, ty) || 1, fall = Math.abs(h[path[a]] - h[path[b]]) / l, ease = Math.min(1, k / 5, (n - 1 - k) / 5), m = meander * 5.2 * ease * (1 - sstep(0.004, 0.02, fall)) * (gnoise(k / 4.6, id * 7.7, seed + 5) + 0.45 * gnoise(k / 2.1, id * 3.1, seed + 6));
        const x = px[k] - ty / l * m, y = py[k] + tx / l * m; pts.push([+x.toFixed(1), +y.toFixed(1)]); if (!placed.has(path[k])) placed.set(path[k], pts[k]); }
      const last = path[n - 1], next = to[last]; if (next >= 0) { const j = placed.get(next); if (j) pts.push(j.slice()); } else {
        /* run on out to open water, turning away from the shore, so the mouth never comes back to land */
        const at2 = (x, y) => sdfArr[clamp(Math.floor(y), 0, H - 1) * W + clamp(Math.floor(x), 0, W - 1)], a = pts[n - 4] || pts[0], b = pts[n - 1], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, goal = -2.5 - 2 * width; let [x, y] = b, dx = (b[0] - a[0]) / l, dy = (b[1] - a[1]) / l, low = Infinity, stuck = 0;
        for (let k = 0; k < 24; k++) {
          const gx = at2(x - 1.5, y) - at2(x + 1.5, y), gy = at2(x, y - 1.5) - at2(x, y + 1.5), g = Math.hypot(gx, gy) || 1; dx = dx * 0.6 + gx / g * 0.4; dy = dy * 0.6 + gy / g * 0.4; const q = Math.hypot(dx, dy) || 1; x += dx / q; y += dy / q;
          const s = at2(x, y); if (s < low - 0.05) { low = s; stuck = 0; } else if (++stuck > 2) break; if (k % 2) pts.push([+x.toFixed(1), +y.toFixed(1)]); if (s < goal) break; }
      }
      const slim = pts.filter((p, k) => k % 2 === 0 || k > pts.length - 3); rivers.push({ id: `gen_rv_${seed}_${id}`, kind: 'river', name: `${NAMES[(id - 1) % NAMES.length]} River`, width, dir: 1, pts: slim });
    }
    return rivers;
  }

  function traceRiverFrom(sx, sy, elevL, land, sdfArr, existingRivers, W, H, EW, EH) {
    let x = sx, y = sy; const pts = [[+x.toFixed(1), +y.toFixed(1)]];
    const elevAt = (px, py) => elevL[Math.max(0, Math.min(EH - 1, Math.floor(py * 0.5))) * EW + Math.max(0, Math.min(EW - 1, Math.floor(px * 0.5)))];
    const sdfAt = (px, py) => sdfArr[Math.max(0, Math.min(H - 1, Math.floor(py))) * W + Math.max(0, Math.min(W - 1, Math.floor(px)))];
    let vx = 0, vy = 0;
    for (let step = 0; step < 500; step++) {
      const e0 = elevAt(x, y);
      let gx = elevAt(x + 2, y) - elevAt(x - 2, y), gy = elevAt(x, y + 2) - elevAt(x, y - 2);
      if (Math.hypot(gx, gy) < 1) { gx = -(sdfAt(x + 3, y) - sdfAt(x - 3, y)); gy = -(sdfAt(x, y + 3) - sdfAt(x, y - 3)); }
      const gl = Math.hypot(gx, gy) || 1;
      vx = vx * 0.55 - (gx / gl) * 0.45; vy = vy * 0.55 - (gy / gl) * 0.45;
      const vl = Math.hypot(vx, vy) || 1;
      x += (vx / vl) * 1.8; y += (vy / vl) * 1.8;
      if (x < 0 || y < 0 || x >= W || y >= H) break;
      pts.push([+x.toFixed(1), +y.toFixed(1)]);
      if (!land[Math.floor(y) * W + Math.floor(x)]) { pts.push([+(x + (vx / vl) * 2).toFixed(1), +(y + (vy / vl) * 2).toFixed(1)]); break; }
      let joined = false;
      for (const rv of existingRivers) {
        if (rv.kind !== 'river' || !rv.pts) continue;
        for (const rp of rv.pts) if (Math.hypot(rp[0] - x, rp[1] - y) < 2.2) { pts.push([rp[0], rp[1]]); joined = true; break; }
        if (joined) break;
      }
      if (joined || (step > 8 && e0 < 20 && Math.hypot(gx, gy) < 0.1)) break;
    }
    return pts;
  }

  function suggestCities(elevL, moistL, land, sdfArr, rivers, existingCities, W, H, EW, EH, opts = {}) {
    const count = opts.count || 6;
    const defaultStyle = opts.defaultStyle || 'grid';
    const cands = [];
    for (let y = 16; y < H - 16; y += 12) for (let x = 16; x < W - 16; x += 12) {
      const i = y * W + x; if (!land[i]) continue;
      const s = sdfArr[i], ei = Math.min(EH - 1, y >> 1) * EW + Math.min(EW - 1, x >> 1), el = (elevL[ei] - 128) / 127;
      if (el > 0.26) continue;
      let score = 0, kind = 'town';
      if (s > 1.2 && s < 5.0) { score += 2.2; kind = 'port'; } else if (s >= 5.0) score += 1.5;
      for (const rv of rivers) { if (rv.kind !== 'river' || !rv.pts) continue; for (const rp of rv.pts) if (Math.hypot(rp[0] - x, rp[1] - y) < 9) { score += 2.4; if (kind === 'town') kind = 'city'; break; } }
      const mo = (moistL[ei] - 128) / 127;
      score += Math.max(0, 0.5 - Math.abs(mo - 0.15)) * 2;
      if (score > 2.2) cands.push({ x, y, score, kind });
    }
    cands.sort((a, b) => b.score - a.score);
    const NAMES = [
      'Aurelia','Port Valen','Cedarhaven','Miramar','Silverton','Oakhurst','Westport','Bayside','Highland','Kestrel',
      'Fairmont','New Providence','Santa Clara','Monterey','Yorktown','Port Veridia','Solstice','Tamarind','Vesper','Linden',
      'Maris','Halcyon','Cinderford','Ashvale','Brightwater','Corinth','Duskwood','Eldoria','Fernvale','Greystone',
      'Harborview','Ironwood','Juniper','Kingsley','Lakeview','Meadowbrook','Northgate','Oakridge'
    ];
    const used = new Set(existingCities.map(c => String(c.name || '').toLowerCase()));
    const avail = NAMES.filter(n => !used.has(n.toLowerCase()));
    const out = [];
    for (const c of cands) {
      if (out.length >= count) break;
      /* towns keep their distance by rank (central-place spacing): two big cities sit further apart than two
         market towns, and nothing is placed inside another settlement's built-up reach */
      const reachOf = o => (o.kind === 'capital' ? 58 : o.kind === 'city' ? 48 : o.kind === 'port' ? 40 : 32) + Math.max(0, (o.radius || 0) * 1.9 - 6);
      const tooClose = existingCities.concat(out).some(ec => Math.hypot(ec.x - c.x, ec.y - c.y) < reachOf(ec) + reachOf(c));
      if (tooClose) continue;
      const nm = avail.length ? avail.shift() : `Settlement ${existingCities.length + out.length + 1}`;
      used.add(nm.toLowerCase());
      out.push({ name: nm, kind: c.kind, x: c.x, y: c.y, style: c.kind === 'port' ? 'coastal' : defaultStyle, auto: true, notes: 'Suggested settlement' });
    }
    return out;
  }

  global.VMGen = {
    BASE_PRESETS,
    generateRelief,
    erodeElevation,
    thermalErosion,
    sculptRidgeLine,
    sculptValleyLine,
    sculptPeaks,
    simulateClimate,
    simulateTemperature,
    simulateSnowfall,
    tempByteToC,
    tempCToByte,
    autoPaintBiomes,
    generateRivers,
    traceRiverFrom,
    suggestCities
  };
})(window);
