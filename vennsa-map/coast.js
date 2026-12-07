/* Vectorised island coastline extraction, Chaikin smoothing, 2x vector-refined SDF,
   2D canvas vector rendering, and SVG / GeoJSON export for the map editor (Vennsa, Zaraya). */
(function (global) {
  'use strict';

  function chamferSdf(land, W, H) {
    const N = W * H;
    const cham = (inside) => {
      const d = new Float32Array(N);
      for (let i = 0; i < N; i++) d[i] = (land[i] === inside) ? 1e6 : 0;
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const i = y * W + x;
          let v = d[i];
          if (!v) continue;
          if (x) v = Math.min(v, d[i - 1] + 1);
          if (y) {
            v = Math.min(v, d[i - W] + 1);
            if (x) v = Math.min(v, d[i - W - 1] + 1.41421356);
            if (x < W - 1) v = Math.min(v, d[i - W + 1] + 1.41421356);
          }
          d[i] = v;
        }
      }
      for (let y = H - 1; y >= 0; y--) {
        for (let x = W - 1; x >= 0; x--) {
          const i = y * W + x;
          let v = d[i];
          if (!v) continue;
          if (x < W - 1) v = Math.min(v, d[i + 1] + 1);
          if (y < H - 1) {
            v = Math.min(v, d[i + W] + 1);
            if (x < W - 1) v = Math.min(v, d[i + W + 1] + 1.41421356);
            if (x) v = Math.min(v, d[i + W - 1] + 1.41421356);
          }
          d[i] = v;
        }
      }
      return d;
    };
    const din = cham(1), dout = cham(0), out = new Float32Array(N);
    for (let i = 0; i < N; i++) out[i] = land[i] ? din[i] - 0.5 : -(dout[i] - 0.5);
    return out;
  }

  function rdpOpen(pts, eps) {
    if (pts.length < 3) return pts;
    let dMax = 0, idx = 0;
    const ax = pts[0][0], ay = pts[0][1];
    const bx = pts[pts.length - 1][0], by = pts[pts.length - 1][1];
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy) || 1;
    for (let i = 1; i < pts.length - 1; i++) {
      const d = Math.abs(dy * pts[i][0] - dx * pts[i][1] + bx * ay - by * ax) / len;
      if (d > dMax) { dMax = d; idx = i; }
    }
    if (dMax > eps) {
      const l = rdpOpen(pts.slice(0, idx + 1), eps);
      const r = rdpOpen(pts.slice(idx), eps);
      return l.slice(0, -1).concat(r);
    }
    return [pts[0], pts[pts.length - 1]];
  }

  function simplifyClosed(pts, eps) {
    if (pts.length < 6) return pts;
    let i0 = 0, i1 = 0, maxD = -1;
    const p0 = pts[0];
    for (let i = 1; i < pts.length; i++) {
      const d = (pts[i][0] - p0[0]) ** 2 + (pts[i][1] - p0[1]) ** 2;
      if (d > maxD) { maxD = d; i1 = i; }
    }
    if (i1 === 0) return pts;
    const a = rdpOpen(pts.slice(i0, i1 + 1), eps);
    const b = rdpOpen(pts.slice(i1).concat([pts[0]]), eps);
    return a.slice(0, -1).concat(b.slice(0, -1));
  }

  function chaikinClosed(pts, passes) {
    let cur = pts;
    for (let p = 0; p < passes; p++) {
      const n = cur.length;
      if (n < 3) break;
      const next = new Array(n * 2);
      for (let i = 0; i < n; i++) {
        const a = cur[i], b = cur[(i + 1) % n];
        next[i * 2] = [0.75 * a[0] + 0.25 * b[0], 0.75 * a[1] + 0.25 * b[1]];
        next[i * 2 + 1] = [0.25 * a[0] + 0.75 * b[0], 0.25 * a[1] + 0.75 * b[1]];
      }
      cur = next;
    }
    return cur;
  }

  function extractRings(land, W, H, HX, HY) {
    const at = (x, y) => (x >= 0 && y >= 0 && x < W && y < H) ? land[y * W + x] : 0;
    const key = (x, y) => ((Math.round(x * 2) + 4) << 16) | (Math.round(y * 2) + 4);
    const outEdges = new Map();
    const addEdge = (ax, ay, bx, by) => {
      const k = key(ax, ay);
      let arr = outEdges.get(k);
      if (!arr) { arr = []; outEdges.set(k, arr); }
      arr.push({ ax, ay, bx, by, used: false });
    };

    for (let y = -1; y < H; y++) {
      for (let x = -1; x < W; x++) {
        const tl = at(x, y), tr = at(x + 1, y), br = at(x + 1, y + 1), bl = at(x, y + 1);
        const mask = (tl ? 1 : 0) | (tr ? 2 : 0) | (br ? 4 : 0) | (bl ? 8 : 0);
        if (mask === 0 || mask === 15) continue;
        const Tx = x + 0.5, Ty = y;
        const Rx = x + 1,   Ry = y + 0.5;
        const Bx = x + 0.5, By = y + 1;
        const Lx = x,       Ly = y + 0.5;
        switch (mask) {
          case 1:  addEdge(Tx, Ty, Lx, Ly); break;
          case 2:  addEdge(Rx, Ry, Tx, Ty); break;
          case 3:  addEdge(Rx, Ry, Lx, Ly); break;
          case 4:  addEdge(Bx, By, Rx, Ry); break;
          case 5:  addEdge(Tx, Ty, Lx, Ly); addEdge(Bx, By, Rx, Ry); break;
          case 6:  addEdge(Bx, By, Tx, Ty); break;
          case 7:  addEdge(Bx, By, Lx, Ly); break;
          case 8:  addEdge(Lx, Ly, Bx, By); break;
          case 9:  addEdge(Tx, Ty, Bx, By); break;
          case 10: addEdge(Rx, Ry, Tx, Ty); addEdge(Lx, Ly, Bx, By); break;
          case 11: addEdge(Rx, Ry, Bx, By); break;
          case 12: addEdge(Lx, Ly, Rx, Ry); break;
          case 13: addEdge(Tx, Ty, Rx, Ry); break;
          case 14: addEdge(Lx, Ly, Tx, Ty); break;
        }
      }
    }

    const rings = [];
    for (const arr of outEdges.values()) {
      for (const start of arr) {
        if (start.used) continue;
        const raw = [];
        let cur = start;
        let guard = 0;
        while (cur && !cur.used && guard++ < 200000) {
          cur.used = true;
          raw.push([cur.ax, cur.ay]);
          const nextArr = outEdges.get(key(cur.bx, cur.by));
          cur = nextArr ? nextArr.find(e => !e.used) : null;
        }
        if (raw.length < 3) continue;
        let pts = simplifyClosed(raw, 0.45);
        pts = chaikinClosed(pts, 2);
        let area2 = 0, x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
        for (let i = 0; i < pts.length; i++) {
          const p = pts[i], q = pts[(i + 1) % pts.length];
          area2 += p[0] * q[1] - q[0] * p[1];
          if (p[0] < x0) x0 = p[0];
          if (p[0] > x1) x1 = p[0];
          if (p[1] < y0) y0 = p[1];
          if (p[1] > y1) y1 = p[1];
        }
        const isHarper = x1 <= HX + 1 && y0 >= HY - 1;
        rings.push({ pts, isHarper, isHole: area2 < 0, bbox: [x0, y0, x1, y1] });
      }
    }
    return rings;
  }

  function buildVectorSdf2x(rings, coarseSdf, W, H) {
    const W2 = W * 2, H2 = H * 2;
    const sdf2x = new Float32Array(W2 * H2);
    const BS = 8, GW = Math.ceil(W / BS), GH = Math.ceil(H / BS);
    const grid = Array.from({ length: GW * GH }, () => []);
    const yBuckets = Array.from({ length: H + 2 }, () => []);
    const segs = [];

    for (const r of rings) {
      const pts = r.pts, n = pts.length;
      for (let i = 0; i < n; i++) {
        const a = pts[i], b = pts[(i + 1) % n];
        const ax = a[0], ay = a[1], bx = b[0], by = b[1];
        const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
        if (len2 < 1e-10) continue;
        const si = segs.length;
        segs.push(ax, ay, bx, by, dx, dy, len2);
        const gx0 = Math.max(0, Math.floor(Math.min(ax, bx) / BS));
        const gx1 = Math.min(GW - 1, Math.floor(Math.max(ax, bx) / BS));
        const gy0 = Math.max(0, Math.floor(Math.min(ay, by) / BS));
        const gy1 = Math.min(GH - 1, Math.floor(Math.max(ay, by) / BS));
        for (let gy = gy0; gy <= gy1; gy++) {
          for (let gx = gx0; gx <= gx1; gx++) grid[gy * GW + gx].push(si);
        }
        const yMin = Math.max(0, Math.floor(Math.min(ay, by)));
        const yMax = Math.min(H, Math.floor(Math.max(ay, by)));
        for (let yb = yMin; yb <= yMax; yb++) yBuckets[yb].push(si);
      }
    }

    const coarseBil = (x, y) => {
      const cx = Math.max(0, Math.min(W - 1.001, x - 0.5));
      const cy = Math.max(0, Math.min(H - 1.001, y - 0.5));
      const ix = cx | 0, iy = cy | 0, fx = cx - ix, fy = cy - iy, i = iy * W + ix;
      const a = coarseSdf[i] + (coarseSdf[i + 1] - coarseSdf[i]) * fx;
      const b = coarseSdf[i + W] + (coarseSdf[i + W + 1] - coarseSdf[i + W]) * fx;
      return a + (b - a) * fy;
    };

    const stamp = new Int32Array(segs.length / 7 + 1);
    let sid = 0;

    for (let uy = 0; uy < H2; uy++) {
      const my = (uy + 0.5) * 0.5;
      const yb = yBuckets[Math.max(0, Math.min(H, Math.floor(my)))];
      const gyc = Math.min(GH - 1, Math.floor(my / BS));
      const gy0 = Math.max(0, gyc - 1), gy1 = Math.min(GH - 1, gyc + 1);
      for (let ux = 0; ux < W2; ux++) {
        const mx = (ux + 0.5) * 0.5;
        const c = coarseBil(mx, my);
        if (Math.abs(c) > 5.5) {
          sdf2x[uy * W2 + ux] = c;
          continue;
        }
        sid++;
        let d2Min = 1e9;
        const gxc = Math.min(GW - 1, Math.floor(mx / BS));
        const gx0 = Math.max(0, gxc - 1), gx1 = Math.min(GW - 1, gxc + 1);
        for (let gy = gy0; gy <= gy1; gy++) {
          for (let gx = gx0; gx <= gx1; gx++) {
            const cell = grid[gy * GW + gx];
            for (let k = 0; k < cell.length; k++) {
              const si = cell[k], sIdx = (si / 7) | 0;
              if (stamp[sIdx] === sid) continue;
              stamp[sIdx] = sid;
              const ax = segs[si], ay = segs[si + 1], dx = segs[si + 4], dy = segs[si + 5], len2 = segs[si + 6];
              let t = ((mx - ax) * dx + (my - ay) * dy) / len2;
              if (t < 0) t = 0; else if (t > 1) t = 1;
              const ex = mx - (ax + t * dx), ey = my - (ay + t * dy);
              const d2 = ex * ex + ey * ey;
              if (d2 < d2Min) d2Min = d2;
            }
          }
        }
        if (d2Min > 1e8) {
          sdf2x[uy * W2 + ux] = c;
          continue;
        }
        let inside = false;
        for (let k = 0; k < yb.length; k++) {
          const si = yb[k];
          const ax = segs[si], ay = segs[si + 1], bx = segs[si + 2], by = segs[si + 3];
          if ((ay > my) !== (by > my)) {
            const ix = ax + (my - ay) * (bx - ax) / (by - ay);
            if (mx < ix) inside = !inside;
          }
        }
        const d = Math.sqrt(d2Min);
        sdf2x[uy * W2 + ux] = inside ? d : -d;
      }
    }
    return sdf2x;
  }

  function convexHull(pts) {
    if (pts.length < 3) return pts.slice();
    const P = pts.slice().sort((p, q) => p[0] - q[0] || p[1] - q[1]);
    const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], up = [];
    for (const p of P) {
      while (lo.length > 1 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop();
      lo.push(p);
    }
    for (let i = P.length - 1; i >= 0; i--) {
      const p = P[i];
      while (up.length > 1 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop();
      up.push(p);
    }
    lo.pop(); up.pop();
    return lo.concat(up);
  }

  function buildCoast(land, W, H, HX, HY) {
    const coarseSdf = chamferSdf(land, W, H);
    const rings = extractRings(land, W, H, HX, HY);
    const sdf2x = buildVectorSdf2x(rings, coarseSdf, W, H);
    let hullCache = null;

    function hulls() {
      if (hullCache) return hullCache;
      const mainPts = [], harPts = [];
      for (const r of rings) {
        if (r.isHole) continue;
        const dst = r.isHarper ? harPts : mainPts;
        for (let i = 0; i < r.pts.length; i += 2) dst.push(r.pts[i]);
      }
      hullCache = { main: convexHull(mainPts), harper: convexHull(harPts) };
      return hullCache;
    }

    /* every coastline ring, flattened to [x0,y0,x1,y1,…] in cells (h: Harper Island, hole: a lake), for the world map */
    let outlineCache = null;
    function outlines() {
      if (outlineCache) return outlineCache;
      return outlineCache = rings.filter(r => r.pts.length >= 3).map(r => ({ h: r.isHarper, hole: r.isHole, p: r.pts.flatMap(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100]) }));
    }

    function drawCoast(ctx, t, opts = {}) {
      const lw = opts.lineWidth || Math.max(0.8, Math.min(2.4, 0.9 * Math.sqrt(t.k)));
      ctx.save();
      ctx.beginPath();
      for (const r of rings) {
        const pts = r.pts;
        if (pts.length < 3) continue;
        ctx.moveTo(t.x + pts[0][0] * t.k, t.y + pts[0][1] * t.k);
        for (let i = 1; i < pts.length; i++) {
          ctx.lineTo(t.x + pts[i][0] * t.k, t.y + pts[i][1] * t.k);
        }
        ctx.closePath();
      }
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.lineWidth = lw;
      ctx.strokeStyle = opts.color || '#6d8d9e';
      ctx.stroke();
      ctx.restore();
    }

    function toSVG(w, h) {
      const d = rings.map(r => {
        if (r.pts.length < 3) return '';
        return 'M' + r.pts.map(p => p[0].toFixed(2) + ',' + p[1].toFixed(2)).join('L') + 'Z';
      }).filter(Boolean).join(' ');
      return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">\n  <path d="${d}" fill="#f2efe9" stroke="#5c7c8d" stroke-width="0.9" fill-rule="evenodd"/>\n</svg>\n`;
    }

    function toGeoJSON(cellToGeo, names = {}) {
      const mainOuters = [], mainHoles = [], harOuters = [], harHoles = [];
      for (const r of rings) {
        const coords = r.pts.map(([x, y]) => {
          const [lon, lat] = cellToGeo(x, y);
          return [+lon.toFixed(6), +lat.toFixed(6)];
        });
        coords.push(coords[0]);
        if (r.isHarper) (r.isHole ? harHoles : harOuters).push(coords);
        else (r.isHole ? mainHoles : mainOuters).push(coords);
      }
      const features = [];
      if (mainOuters.length) {
        features.push({
          type: 'Feature',
          properties: { name: names.main || 'Vennsa Mainland' },
          geometry: { type: 'MultiPolygon', coordinates: mainOuters.map((o, i) => i === 0 ? [o, ...mainHoles] : [o]) }
        });
      }
      if (harOuters.length) {
        features.push({
          type: 'Feature',
          properties: { name: names.harper || 'Harper Island' },
          geometry: { type: 'MultiPolygon', coordinates: harOuters.map((o, i) => i === 0 ? [o, ...harHoles] : [o]) }
        });
      }
      return JSON.stringify({ type: 'FeatureCollection', features }, null, 2);
    }

    /* where the cells sit on the globe, fitted to the notes: km per cell from each landmass's coastline area, and the
       reference cell chosen so the area-weighted mean latitude and longitude of the land is its noted centre point.
       Same mapping as the shaders' cellToGeo (equal-area: one cell is km × km wherever it is). */
    function geoRef(notes) {
      const KMDEG = 111.19508, out = { cal: 1 };
      const simp = (F, x0, y0, x1, y1) => (y1 - y0) * (F(x0, y0) + 4 * F((x0 + x1) / 2, (y0 + y1) / 2) + F(x1, y1)) / 6;
      for (const r of ['main', 'harper']) {
        const rs = rings.filter(R => !!R.isHarper === (r === 'harper') && R.pts.length >= 3), N = notes[r];
        if (!rs.length || !N) continue;
        /* ∫∫ f dA as ∮ F dy around every ring (Green's theorem): land counts up and lakes down, whichever way a ring runs */
        const integ = F => { let tot = 0; for (const R of rs) { const c = R.pts; let a = 0, s = 0; for (let i = 0; i < c.length; i++) { const [x0, y0] = c[i], [x1, y1] = c[(i + 1) % c.length]; a += (x0 + x1) / 2 * (y1 - y0); s += simp(F, x0, y0, x1, y1); } tot += (R.isHole ? -1 : 1) * Math.sign(a) * s; } return tot; };
        const A = integ(x => x), cy = integ((x, y) => x * y) / A, km = Math.sqrt(N.km2 / A);
        const w = y => 1 / Math.cos((N.lat + (cy - y) * km / KMDEG) * Math.PI / 180);
        out[r] = { lat: N.lat, lon: N.lon, cy, km, cx: integ((x, y) => x * x / 2 * w(y)) / integ((x, y) => x * w(y)) };
      }
      return out;
    }

    return { rings, sdf2x, coarseSdf, W, H, W2: W * 2, H2: H * 2, hulls, outlines, geoRef, drawCoast, toSVG, toGeoJSON };
  }

  global.VMCoast = { buildCoast, chamferSdf };
})(window);
