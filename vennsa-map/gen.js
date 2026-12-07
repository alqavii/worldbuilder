/* Mapgen4-inspired procedural topology presets, hydraulic & thermal erosion, ridge/valley line sculptors,
   directional wind & rain-shadow climate, scoped biome auto-painter, priority-flood hydrology rivers,
   and settlement suggester. */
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

  function hash2(x, y, seed) {
    let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 1442695041);
    h = (h ^ (h >>> 13)) * 1274126177;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  function vnoise(x, y, seed) {
    const ix = Math.floor(x), iy = Math.floor(y);
    const fx = x - ix, fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
    const a = hash2(ix, iy, seed), b = hash2(ix + 1, iy, seed);
    const c = hash2(ix, iy + 1, seed), d = hash2(ix + 1, iy + 1, seed);
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  }

  function fbm(x, y, seed, oct = 5) {
    let sum = 0, amp = 0.5, norm = 0, f = 1;
    for (let i = 0; i < oct; i++) {
      sum += amp * vnoise(x * f, y * f, seed + i * 31);
      norm += amp; amp *= 0.5; f *= 2.03;
    }
    return sum / norm;
  }

  function ridgeFbm(x, y, seed, oct = 5) {
    let sum = 0, amp = 0.5, norm = 0, f = 1, w = 1;
    for (let i = 0; i < oct; i++) {
      let n = 1 - Math.abs(2 * vnoise(x * f, y * f, seed + i * 47) - 1);
      n = n * n * w;
      w = Math.min(1, Math.max(0, n * 1.8));
      sum += amp * n; norm += amp; amp *= 0.5; f *= 2.07;
    }
    return sum / norm;
  }

  function blurHalf(a, EW, EH, passes = 1) {
    const b = new Float32Array(EW * EH);
    for (let p = 0; p < passes; p++) {
      for (let y = 0; y < EH; y++) {
        const o = y * EW;
        for (let x = 0; x < EW; x++) {
          const l = x > 0 ? a[o + x - 1] : a[o + x];
          const r = x < EW - 1 ? a[o + x + 1] : a[o + x];
          b[o + x] = (l + a[o + x] * 2 + r) * 0.25;
        }
      }
      for (let x = 0; x < EW; x++) {
        for (let y = 0; y < EH; y++) {
          const u = y > 0 ? b[(y - 1) * EW + x] : b[y * EW + x];
          const d = y < EH - 1 ? b[(y + 1) * EW + x] : b[y * EW + x];
          a[y * EW + x] = (u + b[y * EW + x] * 2 + d) * 0.25;
        }
      }
    }
  }

  function generateRelief(elevL, landHalf, sdfHalf, EW, EH, opts = {}) {
    const seed = (opts.seed | 0) || 101;
    const topo = opts.topo || 'volcanic_arc';
    const mScale = opts.mountainScale ?? 1.0;
    const jag = opts.jaggedness ?? 1.0;
    const valleyDepth = opts.valleyDepth ?? 0.35;
    const scopeHalf = opts.scopeHalf || null;

    /* Find inland centroid for shield / spine placement */
    let cx = EW * 0.58, cy = EH * 0.48, domeR = 145;
    if (topo === 'shield') {
      /* centre on the land being generated (only the scoped landmass, if there is a scope), deep inland */
      const inScope = i => landHalf[i] && (!scopeHalf || scopeHalf[i]);
      let deep = 0, area = 0;
      for (let i = 0; i < EW * EH; i++) if (inScope(i)) { area++; if (sdfHalf[i] > deep) deep = sdfHalf[i]; }
      const thr = Math.min(18, deep * .5);
      let sx = 0, sy = 0, cnt = 0;
      for (let y = 0; y < EH; y++) for (let x = 0; x < EW; x++) { const i = y * EW + x; if (inScope(i) && sdfHalf[i] >= thr) { sx += x; sy += y; cnt++; } }
      if (cnt > 3) { cx = sx / cnt; cy = sy / cnt; }
      if (scopeHalf) domeR = Math.max(12, Math.min(145, Math.sqrt(area / Math.PI) * 1.05));
    }

    for (let y = 0; y < EH; y++) {
      for (let x = 0; x < EW; x++) {
        const i = y * EW + x;
        if (!landHalf[i]) { elevL[i] = 128; continue; }
        if (scopeHalf && !scopeHalf[i]) continue;
        const s = sdfHalf[i];
        const coastFade = Math.min(1, Math.max(0, s / 20));
        const wx = fbm(x * 0.012, y * 0.012, seed + 11, 3) * 28;
        const wy = fbm(x * 0.012 + 7.3, y * 0.012 - 4.1, seed + 29, 3) * 28;
        const px = (x + wx) * 0.011 * jag;
        const py = (y + wy) * 0.011 * jag;
        const base = fbm(x * 0.008, y * 0.008, seed + 5, 4);
        const rdg = ridgeFbm(px, py, seed + 71, 5);

        let h = 0;
        if (topo === 'volcanic_arc') {
          const spineX = EW * 0.54 + Math.sin(y * 0.014 + seed * 0.1) * 48 + (fbm(x * 0.006, y * 0.006, seed + 3, 2) - 0.5) * 40;
          const spineW = Math.exp(-((x - spineX) ** 2) / (2 * 65 * 65));
          const cone = Math.max(0, 1 - Math.hypot(x - spineX, y - EH * 0.42) / 55);
          h = ((rdg * 0.65 + base * 0.25) * (0.45 + 0.85 * spineW) + cone * cone * 0.45 - valleyDepth * 0.8) * mScale;
        } else if (topo === 'alpine') {
          const rdg2 = ridgeFbm(px * 1.35 + 4.1, py * 1.35 - 2.3, seed + 113, 5);
          h = ((Math.max(rdg, rdg2 * 0.9) * 0.82 + base * 0.18) * 1.55 - valleyDepth) * mScale;
        } else if (topo === 'shield') {
          const dist = Math.hypot(x - cx, y - cy);
          const dome = Math.max(0, 1 - dist / domeR), cr = domeR * .11;
          const caldera = dist < cr ? (cr - dist) / cr * 0.35 : 0;
          h = (dome * dome * 1.15 - caldera + rdg * 0.35 + base * 0.2 - valleyDepth * 0.5) * mScale;
        } else if (topo === 'canyon') {
          const raw = base * 0.65 + rdg * 0.35;
          const step = Math.floor(raw * 4.5) / 4.5 + (raw * 4.5 % 1) * 0.22;
          const cut = Math.abs(fbm(x * 0.016, y * 0.016, seed + 199, 3) - 0.5) * 2;
          const canyon = cut < 0.14 ? (0.14 - cut) / 0.14 * 0.55 : 0;
          h = (step * 1.35 - canyon - valleyDepth * 0.6) * mScale;
        } else {
          /* highlands */
          h = ((base * 0.62 + rdg * 0.38) * 1.15 - valleyDepth * 0.85) * mScale;
        }

        h *= (0.22 + 0.78 * coastFade);
        const v = Math.round(128 + h * 92);
        elevL[i] = v < 0 ? 0 : v > 255 ? 255 : v;
      }
    }
    return elevL;
  }

  function erodeElevation(elevL, landHalf, EW, EH, opts = {}) {
    const seed = (opts.seed | 0) || 101;
    const droplets = opts.droplets || 24000;
    const scopeHalf = opts.scopeHalf || null;
    const N = EW * EH;
    const h = new Float32Array(N);
    for (let i = 0; i < N; i++) h[i] = (elevL[i] - 128) / 127;

    const inertia = 0.28, minSlope = 0.01, capacity = 2.2, erodeSpeed = 0.16, depositSpeed = 0.18, evaporate = 0.03;
    const landIdx = [];
    for (let i = 0; i < N; i++) if (landHalf[i] && (!scopeHalf || scopeHalf[i])) landIdx.push(i);
    if (!landIdx.length) return elevL;

    let rngState = (seed * 1664525 + 1013904223) >>> 0;
    const rnd = () => {
      rngState = (Math.imul(rngState, 1664525) + 1013904223) >>> 0;
      return rngState / 4294967296;
    };

    const sampleGrad = (px, py) => {
      const ix = Math.floor(px), iy = Math.floor(py);
      if (ix < 0 || iy < 0 || ix >= EW - 1 || iy >= EH - 1) return [0, 0, 0];
      const fx = px - ix, fy = py - iy, i = iy * EW + ix;
      const h00 = h[i], h10 = h[i + 1], h01 = h[i + EW], h11 = h[i + EW + 1];
      const gx = (h10 - h00) * (1 - fy) + (h11 - h01) * fy;
      const gy = (h01 - h00) * (1 - fx) + (h11 - h10) * fx;
      const val = h00 * (1 - fx) * (1 - fy) + h10 * fx * (1 - fy) + h01 * (1 - fx) * fy + h11 * fx * fy;
      return [gx, gy, val];
    };

    const brushOff = [0, -1, 1, -EW, EW, -EW - 1, -EW + 1, EW - 1, EW + 1];
    const brushW = [0.36, 0.11, 0.11, 0.11, 0.11, 0.05, 0.05, 0.05, 0.05];
    const applyKernel = (idx, amt) => {
      for (let k = 0; k < 9; k++) {
        const j = idx + brushOff[k];
        if (j >= 0 && j < N && landHalf[j]) h[j] += amt * brushW[k];
      }
    };

    for (let d = 0; d < droplets; d++) {
      const start = landIdx[Math.floor(rnd() * landIdx.length)];
      let px = (start % EW) + rnd(), py = ((start / EW) | 0) + rnd();
      let dx = 0, dy = 0, speed = 1, water = 1, sed = 0;

      for (let step = 0; step < 36; step++) {
        const ix = Math.floor(px), iy = Math.floor(py);
        if (ix < 1 || iy < 1 || ix >= EW - 2 || iy >= EH - 2) break;
        const idx = iy * EW + ix;
        if (!landHalf[idx] || (scopeHalf && !scopeHalf[idx])) break;
        const [gx, gy, hOld] = sampleGrad(px, py);
        dx = dx * inertia - gx * (1 - inertia) + (rnd() - 0.5) * 0.08;
        dy = dy * inertia - gy * (1 - inertia) + (rnd() - 0.5) * 0.08;
        const len = Math.hypot(dx, dy);
        if (len < 1e-5) break;
        dx /= len; dy /= len;
        const nx = px + dx, ny = py + dy;
        const [, , hNew] = sampleGrad(nx, ny);
        const dh = hNew - hOld;
        const cap = Math.max(-dh, minSlope) * speed * water * capacity;

        if (sed > cap || dh > 0) {
          const amt = dh > 0 ? Math.min(dh, sed) : (sed - cap) * depositSpeed;
          sed -= amt; applyKernel(idx, amt);
        } else {
          const amt = Math.min((cap - sed) * erodeSpeed, -dh);
          sed += amt; applyKernel(idx, -amt);
        }
        px = nx; py = ny;
        speed = Math.sqrt(Math.max(0.05, speed * speed + Math.max(0, -dh) * 4));
        water *= (1 - evaporate);
      }
    }

    blurHalf(h, EW, EH, 2);
    for (let i = 0; i < N; i++) {
      if (!landHalf[i]) { elevL[i] = 128; continue; }
      if (scopeHalf && !scopeHalf[i]) continue;
      const v = Math.round(128 + h[i] * 127);
      elevL[i] = v < 0 ? 0 : v > 255 ? 255 : v;
    }
    return elevL;
  }

  function thermalErosion(elevL, landHalf, EW, EH, opts = {}) {
    const iterations = opts.iterations || 12;
    const talus = opts.talus ?? 3.5;
    const rate = opts.rate ?? 0.35;
    const scopeHalf = opts.scopeHalf || null;
    const N = EW * EH;
    const h = new Float32Array(N);
    for (let i = 0; i < N; i++) h[i] = elevL[i];
    const delta = new Float32Array(N);
    const nbs = [-1, 1, -EW, EW];

    for (let it = 0; it < iterations; it++) {
      delta.fill(0);
      for (let y = 1; y < EH - 1; y++) {
        for (let x = 1; x < EW - 1; x++) {
          const i = y * EW + x;
          if (!landHalf[i] || (scopeHalf && !scopeHalf[i])) continue;
          const hi = h[i];
          let maxD = 0, sumD = 0;
          for (let k = 0; k < 4; k++) {
            const ni = i + nbs[k];
            const d = hi - h[ni];
            if (d > talus) { if (d > maxD) maxD = d; sumD += d - talus; }
          }
          if (sumD > 0) {
            const move = (maxD - talus) * rate;
            for (let k = 0; k < 4; k++) {
              const ni = i + nbs[k];
              const d = hi - h[ni];
              if (d > talus) {
                const amt = move * ((d - talus) / sumD);
                delta[i] -= amt;
                if (landHalf[ni]) delta[ni] += amt;
              }
            }
          }
        }
      }
      for (let i = 0; i < N; i++) h[i] += delta[i];
    }
    for (let i = 0; i < N; i++) {
      if (!landHalf[i]) { elevL[i] = 128; continue; }
      if (scopeHalf && !scopeHalf[i]) continue;
      const v = Math.round(h[i]);
      elevL[i] = v < 0 ? 0 : v > 255 ? 255 : v;
    }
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
        const rdg = 0.55 + 0.65 * ridgeFbm(x * 0.04 * jag, y * 0.04 * jag, seed + 17, 4);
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
    const height = opts.height ?? 108, jag = opts.jaggedness ?? 1.0, seed = (opts.seed | 0) || 101, scopeHalf = opts.scopeHalf || null;
    const field = new Float32Array(EW * EH);
    for (const [px, py, ps, pa] of peaks) {
      const cx = px * 0.5, cy = py * 0.5, sg = Math.max(0.8, ps * 0.5), r = Math.ceil(sg * 3.2), inv = 1 / (2 * sg * sg);
      const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(EW - 1, Math.ceil(cx + r));
      const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(EH - 1, Math.ceil(cy + r));
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) field[y * EW + x] += pa * Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) * inv);
    }
    for (let y = 0; y < EH; y++) for (let x = 0; x < EW; x++) {
      const i = y * EW + x, m = field[i];
      if (m < 0.01 || !landHalf[i] || (scopeHalf && !scopeHalf[i])) continue;
      const f = Math.min(1.35, m);
      const rdg = ridgeFbm(x * 0.05 * jag + 3.7, y * 0.05 * jag - 1.3, seed + 41, 5);
      const v = Math.round(elevL[i] + height * (Math.pow(f, 0.95) * (0.45 + 0.7 * rdg) + 0.14 * f));
      elevL[i] = v < 0 ? 0 : v > 255 ? 255 : v;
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
    const raininess = opts.raininess ?? 1.0;
    const shadow = opts.rainShadow ?? 1.0;
    const scopeHalf = opts.scopeHalf || null;
    /* moisture recycling: share of rain that forests and soil give back to the air (high in humid climates),
       so a large wet island's interior isn't parched just because it is far from the windward coast */
    const recycle = Math.max(0, Math.min(0.9, opts.recycle ?? 0));
    const N = EW * EH;
    const rain = new Float32Array(N);

    /* one wet season's rain, with moist air coming from windAngle (degrees, direction the wind blows toward) */
    const season = (angDeg, weight) => {
      const ang = (angDeg * Math.PI) / 180, wx = Math.cos(ang), wy = Math.sin(ang);
      const order = new Int32Array(N);
      for (let i = 0; i < N; i++) order[i] = i;
      order.sort((a, b) => ((a % EW) * wx + ((a / EW) | 0) * wy) - ((b % EW) * wx + ((b / EW) | 0) * wy));
      const hum = new Float32Array(N).fill(0.85);
      for (let k = 0; k < N; k++) {
        const i = order[k];
        const x = i % EW, y = (i / EW) | 0;
        const ux = Math.max(0, Math.min(EW - 1, Math.round(x - wx)));
        const uy = Math.max(0, Math.min(EH - 1, Math.round(y - wy)));
        const ui = uy * EW + ux;
        const hAir = hum[ui];
        if (!landHalf[i]) { hum[i] = Math.min(1.0, hAir + 0.14); rain[i] += 0.5 * weight; continue; }
        const e = Math.max(0, (elevL[i] - 128) / 127);
        const eUp = Math.max(0, (elevL[ui] - 128) / 127);
        const oro = Math.max(0, e - eUp) * 3.5 + e * 0.55;
        const precip = hAir * (0.045 + 0.12 * oro) * raininess;
        rain[i] += precip * weight;
        hum[i] = Math.max(0.05, hAir - precip * Math.max(0.02, 0.28 + 0.55 * shadow - recycle * (1 - Math.min(1, oro))));
      }
    };
    /* a second wet season (monsoon-like reversal) with its own wind, sharing the year's rain */
    if (opts.wind2Deg != null) {
      const w2 = Math.max(0, Math.min(1, opts.wind2Share ?? 0.5));
      season(opts.windAngleDeg ?? 270, 1 - w2);
      season(opts.wind2Deg, w2);
    } else season(opts.windAngleDeg ?? 270, 1);

    /* open sea gets the land's average before blurring, so a coastline isn't soaked just by sitting next to the sea
       (which used to leave a small island's interior looking dry next to its own coast) */
    { let sl = 0, cl = 0; for (let i = 0; i < N; i++) if (landHalf[i] && (!scopeHalf || scopeHalf[i])) { sl += rain[i]; cl++; }
      const seaR = cl ? sl / cl : 0.05; for (let i = 0; i < N; i++) if (!landHalf[i]) rain[i] = seaR; }
    blurHalf(rain, EW, EH, 2);
    let sumR = 0, cntR = 0;
    /* wetness is relative to the land being generated, so one landmass's build isn't skewed by the other */
    for (let i = 0; i < N; i++) if (landHalf[i] && (!scopeHalf || scopeHalf[i])) { sumR += rain[i]; cntR++; }
    const meanR = Math.max(0.01, sumR / Math.max(1, cntR));
    for (let i = 0; i < N; i++) {
      if (!landHalf[i]) { moistL[i] = 128; continue; }
      if (scopeHalf && !scopeHalf[i]) continue;
      const m = ((rain[i] / meanR) - 0.78) * 0.95 + (raininess - 1.0) * 0.45;
      const v = Math.round(128 + Math.max(-1, Math.min(1, m)) * 118);
      moistL[i] = v < 0 ? 0 : v > 255 ? 255 : v;
    }
    return moistL;
  }

  function tempByteToC(b) {
    return -25 + (b / 255) * 65;
  }

  function tempCToByte(c) {
    const v = Math.round(((c + 25) / 65) * 255);
    return v < 0 ? 0 : v > 255 ? 255 : v;
  }

  function simulateTemperature(elevL, tempL, landHalf, sdfHalf, EW, EH, opts = {}) {
    const baseTemp = opts.baseTemp ?? 11;
    const latGrad = opts.latGrad ?? 14;
    const lapseRate = opts.lapseRate ?? 20;
    const seed = (opts.seed | 0) || 101;
    const scopeHalf = opts.scopeHalf || null, regionHalf = opts.regionHalf || null;

    for (let y = 0; y < EH; y++) {
      const latNorm = ((y / Math.max(1, EH - 1)) - 0.5) * (global.VMGen.hemisphere || 1);
      for (let x = 0; x < EW; x++) {
        const i = y * EW + x;
        if (!landHalf[i]) {
          if (regionHalf && !regionHalf[i]) continue;
          tempL[i] = tempCToByte(baseTemp + latNorm * latGrad * 0.7);
          continue;
        }
        if (scopeHalf && !scopeHalf[i]) continue;
        const el = Math.max(0, (elevL[i] - 128) / 127);
        const coastMod = Math.exp(-sdfHalf[i] / 14);
        const micro = (fbm(x * 0.015, y * 0.015, seed + 211, 3) - 0.5) * 3.0;
        let tC = baseTemp + latNorm * latGrad - el * lapseRate + micro;
        const seaT = baseTemp + latNorm * latGrad * 0.7;
        tC = tC * (1 - 0.22 * coastMod) + seaT * (0.22 * coastMod);
        tempL[i] = tempCToByte(tC);
      }
    }
    return tempL;
  }

  function simulateSnowfall(elevL, moistL, tempL, snowL, landHalf, EW, EH, opts = {}) {
    const snowSeason = opts.snowSeason ?? 0.35;
    const seed = (opts.seed | 0) || 101;
    const scopeHalf = opts.scopeHalf || null;
    const N = EW * EH;
    const rawBuf = new Float32Array(N);
    const freezeThresh = -1.5 + snowSeason * 7.5;

    for (let y = 0; y < EH; y++) {
      for (let x = 0; x < EW; x++) {
        const i = y * EW + x;
        if (!landHalf[i]) { rawBuf[i] = 0; continue; }
        const tC = tempByteToC(tempL[i]);
        const mo = (moistL[i] - 128) / 127;
        const el = Math.max(0, (elevL[i] - 128) / 127);
        const mFactor = Math.max(0.18, Math.min(1.25, 0.72 + mo * 0.55));
        const coldness = Math.max(0, Math.min(1, (freezeThresh - tC) / 9.0));
        const drift = 0.85 + 0.3 * fbm(x * 0.025, y * 0.025, seed + 409, 3);
        const rawSnow = snowSeason <= 0.01
          ? (tC < -4 ? Math.min(1, (-4 - tC) / 10) : 0)
          : Math.min(1, coldness * mFactor * (0.45 + 0.85 * snowSeason) * drift + (el > 0.72 ? (el - 0.72) * 1.4 : 0));
        rawBuf[i] = rawSnow;
      }
    }
    blurHalf(rawBuf, EW, EH, 1);
    for (let i = 0; i < N; i++) {
      if (!landHalf[i]) { snowL[i] = 0; continue; }
      if (scopeHalf && !scopeHalf[i]) continue;
      const v = Math.round(Math.max(0, Math.min(1, rawBuf[i])) * 255);
      snowL[i] = v;
    }
    return snowL;
  }

  function autoPaintBiomes(terr, blendL, elevL, moistL, varL, land, sdfArr, terrains, W, H, EW, EH, opts = {}) {
    const preserveUrban = opts.preserveUrban !== false;
    const scopeFull = opts.scopeFull || null;
    const tempL = opts.tempL || null;
    const seed = (opts.seed | 0) || 101;
    const byTex = {};
    for (const t of terrains) if (!byTex[t.tex]) byTex[t.tex] = t.id;
    const pick = (...keys) => {
      for (const k of keys) if (byTex[k]) return byTex[k];
      return terrains[0] ? terrains[0].id : 1;
    };

    const idSand = pick('sand', 'dunes', 'grass');
    const idDunes = pick('dunes', 'sand', 'scrub');
    const idSnow = pick('snow', 'alpine', 'mountain');
    const idAlpine = pick('alpine', 'mountain', 'snow');
    const idMtn = pick('mountain', 'alpine', 'hills');
    const idCanyon = pick('canyon', 'plateau', 'scrub', 'mountain');
    const idPlateau = pick('plateau', 'scrub', 'hills');
    const idHills = pick('hills', 'grass');
    const idWet = pick('wetland', 'grass');
    const idTrop = pick('tropical', 'forest', 'grass');
    const idForest = pick('forest', 'grass');
    const idWoodland = pick('woodland', 'forest', 'grass');
    const idTaiga = pick('taiga', 'forest', 'grass');
    const idTundra = pick('tundra', 'alpine', 'scrub', 'grass');
    const idSnowPlain = pick('snowplain', 'snow', 'tundra');
    const idIce = pick('ice', 'snow', 'water');
    const idGrass = pick('grass', 'valley');
    const idValley = pick('valley', 'grass');
    const idFarm = pick('farm', 'grass');
    const idScrub = pick('scrub', 'sand', 'grass');

    const urbanIds = new Set();
    for (const t of terrains) if (t.tex === 'downtown' || t.tex === 'urban' || t.tex === 'suburbs' || t.tex === 'water') urbanIds.add(t.id);

    const N = W * H;
    for (let y = 0; y < H; y++) {
      const ey = Math.min(EH - 1, y >> 1);
      for (let x = 0; x < W; x++) {
        const i = y * W + x;
        if (!land[i]) continue;
        if (scopeFull && !scopeFull[i]) continue;
        if (preserveUrban && urbanIds.has(terr[i])) continue;

        const ex = Math.min(EW - 1, x >> 1), ei = ey * EW + ex;
        const el = (elevL[ei] - 128) / 127, mo = (moistL[ei] - 128) / 127;
        const tC = tempL ? tempByteToC(tempL[ei]) : (12 + ((ey / Math.max(1, EH - 1)) - 0.5) * 10 - Math.max(0, el) * 18);
        const ex1 = Math.min(EW - 1, ex + 1), ey1 = Math.min(EH - 1, ey + 1);
        const sl = Math.hypot(elevL[ey * EW + ex1] - elevL[ei], elevL[ey1 * EW + ex] - elevL[ei]) / 24;
        const s = sdfArr[i], n = fbm(x * 0.025, y * 0.025, seed + 99, 3) - 0.5;
        const vr = Math.round(128 + n * 160);
        varL[ei] = vr < 0 ? 0 : vr > 255 ? 255 : vr;

        let tid = idGrass;
        if (s < 2.2 && el < 0.12 && sl < 0.45) {
          tid = tC < -2 ? (mo > 0.1 ? idIce : idSnowPlain) : (mo < -0.35 ? idDunes : idSand);
        } else if (tC < -8 + n * 2.5 || el > 0.74 + n * 0.08) {
          tid = mo > 0.25 && sl < 0.28 ? idIce : idSnow;
        } else if (el > 0.50 + n * 0.08) {
          tid = tC < 0 ? idSnow : idAlpine;
        } else if (el > 0.30 + n * 0.07 || sl > 0.65) {
          /* warm, wet slopes below the treeline are forested (Taiwan, Hawaii, Kyushu), not bare rock */
          if (tC > 10 && mo > 0.3 && sl < 0.65) tid = tC > 18.5 ? idTrop : idForest;
          else tid = tC < -3 ? idAlpine : (mo < -0.32 ? idCanyon : idMtn);
        } else if (el > 0.14 + n * 0.05) {
          if (tC < -3) tid = idTundra;
          else if (tC > 10 && mo > 0.18) tid = tC > 18.5 ? idTrop : (n > 0.08 ? idWoodland : idForest);
          else if (tC < 5 && mo > -0.1) tid = idTaiga;
          else tid = mo < -0.30 && sl < 0.25 ? idPlateau : idHills;
        } else if (tC < -2 + n * 2) {
          if (el < -0.02 && mo > 0.35) tid = idIce;
          else tid = mo > 0.05 ? idSnowPlain : idTundra;
        } else if (tC < 5.5 + n * 2) {
          if (mo > 0.42 && el < 0.04) tid = idWet;
          else tid = mo > -0.08 ? idTaiga : idTundra;
        } else if (tC < 14 + n * 2) {
          if (mo > 0.45 && el < 0.04 && sl < 0.2) tid = idWet;
          else if (mo > 0.22) tid = idForest;
          else if (mo > -0.02) tid = n > 0.05 ? idWoodland : idGrass;
          else if (mo > -0.24) tid = el < -0.05 ? idValley : (n > 0.12 ? idFarm : idGrass);
          else if (mo > -0.46) tid = idScrub;
          else tid = idDunes;
        } else {
          if (mo > 0.45 && el < 0.04 && sl < 0.2) tid = idWet;
          else if (mo > 0.25) tid = tC > 18.5 ? idTrop : idForest;
          else if (mo > 0.02) tid = n > 0.1 ? idWoodland : idGrass;
          else if (mo > -0.20) tid = el < -0.05 ? idValley : (n > 0.15 ? idFarm : idGrass);
          else if (mo > -0.40) tid = idScrub;
          else tid = idDunes;
        }
        terr[i] = tid;
      }
    }

    const idWater = byTex['water'] || 0;
    const rawB = new Float32Array(N);
    for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
      const i = y * W + x; if (!land[i] || (scopeFull && !scopeFull[i])) continue;
      const t = terr[i];
      if (urbanIds.has(t)) continue;
      if (terr[i - 1] !== t || terr[i + 1] !== t || terr[i - W] !== t || terr[i + W] !== t) rawB[i] = 255;
    }
    const tmpB = new Float32Array(N);
    for (let pass = 0; pass < 5; pass++) {
      for (let y = 2; y < H - 2; y++) {
        const o = y * W;
        for (let x = 2; x < W - 2; x++) tmpB[o + x] = (rawB[o + x - 2] + rawB[o + x - 1] + rawB[o + x] + rawB[o + x + 1] + rawB[o + x + 2]) * 0.2;
      }
      for (let y = 2; y < H - 2; y++) {
        const o = y * W;
        for (let x = 2; x < W - 2; x++) rawB[o + x] = (tmpB[o + x - 2 * W] + tmpB[o + x - W] + tmpB[o + x] + tmpB[o + x + W] + tmpB[o + x + 2 * W]) * 0.2;
      }
    }
    for (let i = 0; i < N; i++) {
      if (!land[i] || (scopeFull && !scopeFull[i])) continue;
      if (terr[i] === idWater) { blendL[i] = Math.min(40, Math.round(rawB[i] * 0.2)); continue; }
      blendL[i] = Math.min(255, Math.round(rawB[i] * 1.45));
    }
  }

  function generateRivers(elevL, land, sdfArr, W, H, EW, EH, opts = {}) {
    const seed = (opts.seed | 0) || 101;
    const minFlow = opts.minFlow ?? 180;
    const meander = opts.meander ?? 0.35;
    const widthScale = opts.widthScale ?? 1.0;
    const scopeHalf = opts.scopeHalf || null;
    const EN = EW * EH;

    const filled = new Float32Array(EN), vis = new Uint8Array(EN), heap = [];
    const push = (val, idx) => { heap.push([val, idx]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; const t = heap[p]; heap[p] = heap[i]; heap[i] = t; i = p; } };
    const pop = () => {
      const top = heap[0], last = heap.pop();
      if (heap.length) {
        heap[0] = last; let i = 0;
        while (true) { let l = i * 2 + 1, r = l + 1, m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; const t = heap[i]; heap[i] = heap[m]; heap[m] = t; i = m; }
      }
      return top;
    };

    for (let y = 0; y < EH; y++) for (let x = 0; x < EW; x++) {
      const ei = y * EW + x, mi = (y * 2) * W + (x * 2), isLand = !!land[mi];
      const base = ((elevL[ei] - 128) / 127) + (fbm(x * 0.04, y * 0.04, seed + 303, 3) - 0.5) * 0.08 + sdfArr[mi] * 0.002;
      filled[ei] = isLand ? base : -10;
      if (!isLand || x === 0 || y === 0 || x === EW - 1 || y === EH - 1) { vis[ei] = 1; push(filled[ei], ei); }
    }

    const dirs = [[-1,0],[1,0],[0,-1],[0,1],[-1,-1],[1,-1],[-1,1],[1,1]];
    while (heap.length) {
      const [e, idx] = pop(), x = idx % EW, y = (idx / EW) | 0;
      for (const [dx, dy] of dirs) {
        const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= EW || ny >= EH) continue;
        const ni = ny * EW + nx; if (vis[ni]) continue; vis[ni] = 1;
        if (filled[ni] <= e) filled[ni] = e + 1e-4;
        push(filled[ni], ni);
      }
    }

    const down = new Int32Array(EN).fill(-1), indeg = new Int32Array(EN), acc = new Float32Array(EN).fill(1);
    for (let y = 1; y < EH - 1; y++) for (let x = 1; x < EW - 1; x++) {
      const i = y * EW + x; if (!land[(y * 2) * W + (x * 2)]) continue;
      let best = -1, bestDrop = 0;
      for (const [dx, dy] of dirs) { const ni = (y + dy) * EW + (x + dx), d = (filled[i] - filled[ni]) / Math.hypot(dx, dy); if (d > bestDrop) { bestDrop = d; best = ni; } }
      if (best >= 0) { down[i] = best; indeg[best]++; }
    }

    const q = []; for (let i = 0; i < EN; i++) if (indeg[i] === 0 && down[i] >= 0) q.push(i);
    for (let head = 0; head < q.length; head++) { const u = q[head], v = down[u]; if (v >= 0) { acc[v] += acc[u]; if (--indeg[v] === 0) q.push(v); } }

    const heads = [];
    for (let i = 0; i < EN; i++) if (acc[i] >= minFlow && down[i] >= 0 && land[((i / EW) | 0) * 2 * W + (i % EW) * 2] && (!scopeHalf || scopeHalf[i])) heads.push(i);
    heads.sort((a, b) => acc[b] - acc[a]);

    const taken = new Uint8Array(EN), rivers = [];
    let rid = 1;
    const NAMES = ['Fosse', 'Aurelia', 'Valen', 'Serene', 'Kestrel', 'Verdant', 'Silver', 'Cinder', 'Oakhaven', 'Solstice', 'Tamar', 'Vesper', 'Linden', 'Maris'];

    for (const start of heads) {
      if (taken[start]) continue;
      let cur = start; const chain = []; let guard = 0;
      while (cur >= 0 && guard++ < 2000) {
        chain.push(cur); if (taken[cur]) break; taken[cur] = 1;
        const nx = down[cur]; if (nx < 0) break;
        const mx = (nx % EW) * 2, my = ((nx / EW) | 0) * 2;
        if (!land[my * W + mx]) { chain.push(nx); break; }
        cur = nx;
      }
      if (chain.length < 6) continue;
      const maxAcc = acc[chain[chain.length - 1]], pts = [];
      for (let k = 0; k < chain.length; k++) {
        const idx = chain[k]; let x = (idx % EW) * 2 + 1, y = ((idx / EW) | 0) * 2 + 1;
        if (meander > 0 && k > 0 && k < chain.length - 1) {
          const p0 = chain[k - 1], p1 = chain[k + 1], tx = (p1 % EW) - (p0 % EW), ty = ((p1 / EW) | 0) - ((p0 / EW) | 0), tl = Math.hypot(tx, ty) || 1;
          const m = Math.sin(k * 0.7 + rid * 2.1) * meander * 1.4;
          x += (-ty / tl) * m; y += (tx / tl) * m;
        }
        pts.push([+x.toFixed(1), +y.toFixed(1)]);
      }
      const last = pts[pts.length - 1], prev = pts[pts.length - 2], dx = last[0] - prev[0], dy = last[1] - prev[1], l = Math.hypot(dx, dy) || 1;
      pts.push([+(last[0] + (dx / l) * 2.5).toFixed(1), +(last[1] + (dy / l) * 2.5).toFixed(1)]);
      const width = Math.max(0.4, Math.min(3.5, Math.sqrt(maxAcc) * 0.032 * widthScale));
      rivers.push({ id: `gen_rv_${seed}_${rid}`, kind: 'river', name: `${NAMES[(rid - 1) % NAMES.length]} River`, width: +width.toFixed(2), pts });
      rid++; if (rivers.length >= 28) break;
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
