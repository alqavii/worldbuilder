/* Road & Street network authoring, GPU mesh building, procedural building footprints (with strict collision
   & district style overrides), river-aware 5-style city generators, coastal harbor piers, airports, and A* highways. */
(function (global) {
  'use strict';

  const ROAD_CLASSES = {
    highway:   { label: 'Highway / Motorway',   width: 0.048, minPx: 2.4, classId: 0, z: 4, shieldPrefix: 'V-' },
    arterial:  { label: 'Primary / Arterial',   width: 0.032, minPx: 1.5, classId: 1, z: 3, shieldPrefix: 'R-' },
    collector: { label: 'Secondary / District', width: 0.021, minPx: 0.9, classId: 2, z: 2 },
    local:     { label: 'Local Street',         width: 0.013, minPx: 0.55, classId: 3, z: 1 },
    rail:      { label: 'Rail / Transit',       width: 0.018, minPx: 1.2, classId: 4, z: 2.5 }
  };

  function mulberry32(a) {
    let t = a >>> 0;
    return function () {
      t += 0x6D2B79F5;
      let r = Math.imul(t ^ (t >>> 15), 1 | t);
      r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
      return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hash2(x, y) {
    let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263);
    h = (h ^ (h >>> 13)) * 1274126177;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  function pointInPoly(x, y, pts) {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi) inside = !inside;
    }
    return inside;
  }

  function segDistSq(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    if (l2 < 1e-10) return (px - ax) ** 2 + (py - ay) ** 2;
    let t = ((px - ax) * dx + (py - ay) * dy) / l2;
    if (t < 0) t = 0; else if (t > 1) t = 1;
    return (px - (ax + t * dx)) ** 2 + (py - (ay + t * dy)) ** 2;
  }

  function snapToRoads(x, y, roads, snapDist) {
    let bestD = snapDist, bx = x, by = y, snapped = false;
    for (let ri = 0; ri < roads.length; ri++) {
      const pts = roads[ri].pts;
      if (!pts || pts.length < 2) continue;
      for (let i = 0; i < pts.length; i++) {
        const d = Math.hypot(pts[i][0] - x, pts[i][1] - y);
        if (d < bestD * 0.85) { bestD = d; bx = pts[i][0]; by = pts[i][1]; snapped = true; }
      }
      for (let i = 1; i < pts.length; i++) {
        const ax = pts[i - 1][0], ay = pts[i - 1][1], cx = pts[i][0], cy = pts[i][1];
        const dx = cx - ax, dy = cy - ay, l2 = dx * dx + dy * dy;
        if (l2 < 1e-8) continue;
        let t = ((x - ax) * dx + (y - ay) * dy) / l2;
        if (t < 0) t = 0; else if (t > 1) t = 1;
        const px = ax + t * dx, py = ay + t * dy;
        const d = Math.hypot(px - x, py - y);
        if (d < bestD) { bestD = d; bx = px; by = py; snapped = true; }
      }
    }
    return { x: +bx.toFixed(3), y: +by.toFixed(3), snapped };
  }

  function splitPolylineAt(pts, idx) {
    if (!pts || idx <= 0 || idx >= pts.length - 1) return null;
    return [pts.slice(0, idx + 1), pts.slice(idx)];
  }

  function buildRoadMesh(roads, land, rivers, W, H) {
    if (!roads || !roads.length) return new Float32Array(0);
    const rBoxes = [];
    if (rivers && rivers.length) {
      for (const rv of rivers) {
        if (rv.kind !== 'river' || !rv.pts || rv.pts.length < 2) continue;
        let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
        for (const p of rv.pts) {
          if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0];
          if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1];
        }
        const pad = (rv.width || 1) + 0.5;
        rBoxes.push({ x0: x0 - pad, y0: y0 - pad, x1: x1 + pad, y1: y1 + pad, pts: rv.pts, r2: ((rv.width || 0.9) * 0.65 + 0.08) ** 2 });
      }
    }
    const isBridge = (mx, my) => {
      const ix = Math.floor(mx), iy = Math.floor(my);
      if (ix >= 0 && iy >= 0 && ix < W && iy < H && !land[iy * W + ix]) return true;
      for (let i = 0; i < rBoxes.length; i++) {
        const rb = rBoxes[i];
        if (mx < rb.x0 || mx > rb.x1 || my < rb.y0 || my > rb.y1) continue;
        const pts = rb.pts;
        for (let j = 1; j < pts.length; j++) {
          if (segDistSq(mx, my, pts[j - 1][0], pts[j - 1][1], pts[j][0], pts[j][1]) < rb.r2) return true;
        }
      }
      return false;
    };

    const sorted = roads.slice().sort((a, b) => {
      const za = (ROAD_CLASSES[a.kind] || ROAD_CLASSES.local).z;
      const zb = (ROAD_CLASSES[b.kind] || ROAD_CLASSES.local).z;
      return za - zb;
    });

    const out = [];
    const pushV = (cx, cy, nx, ny, side, along, hw, minPx, metaZ) => {
      out.push(cx, cy, nx, ny, side, along, hw, minPx, metaZ);
    };

    for (const R of sorted) {
      const pts = R.pts;
      if (!pts || pts.length < 2) continue;
      const rc = ROAD_CLASSES[R.kind] || ROAD_CLASSES.local;
      const hw = (R.width ? R.width * 0.5 : rc.width * 0.5);
      const minPx = rc.minPx;
      const cls = rc.classId;
      let along = 0;

      for (let i = 1; i < pts.length; i++) {
        const ax = pts[i - 1][0], ay = pts[i - 1][1];
        const bx = pts[i][0], by = pts[i][1];
        const dx = bx - ax, dy = by - ay;
        const len = Math.hypot(dx, dy);
        if (len < 1e-5) continue;
        const nx = -dy / len, ny = dx / len;
        const br = isBridge((ax + bx) * 0.5, (ay + by) * 0.5) ? 8 : 0;
        const mz = cls + br;
        const a0 = along, a1 = along + len;
        along = a1;

        pushV(ax, ay, nx, ny, -1, a0, hw, minPx, mz);
        pushV(ax, ay, nx, ny,  1, a0, hw, minPx, mz);
        pushV(bx, by, nx, ny,  1, a1, hw, minPx, mz);

        pushV(ax, ay, nx, ny, -1, a0, hw, minPx, mz);
        pushV(bx, by, nx, ny,  1, a1, hw, minPx, mz);
        pushV(bx, by, nx, ny, -1, a1, hw, minPx, mz);

        if (i < pts.length - 1) {
          const cx = pts[i + 1][0], cy = pts[i + 1][1];
          const dx2 = cx - bx, dy2 = cy - by, l2 = Math.hypot(dx2, dy2);
          if (l2 > 1e-5) {
            const nx2 = -dy2 / l2, ny2 = dx2 / l2;
            const cross = dx * dy2 - dy * dx2;
            const sgn = cross >= 0 ? -1 : 1;
            pushV(bx, by, 0, 0, 0, a1, hw, minPx, mz);
            pushV(bx, by, nx, ny, sgn, a1, hw, minPx, mz);
            pushV(bx, by, nx2, ny2, sgn, a1, hw, minPx, mz);
          }
        }
      }
    }
    return new Float32Array(out);
  }

  function deriveBuildingsAndParks(roads, parks, cities, districts, land, W, H) {
    const parkOut = [];
    const polyBoxes = [];
    if (parks && parks.length) {
      for (const P of parks) {
        const pts = P.pts;
        if (!pts || pts.length < 3) continue;
        let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
        for (const p of pts) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
        polyBoxes.push({ x0, y0, x1, y1, pts });
        const kind = P.kind === 'pier' ? 3 : P.kind === 'runway' ? 4 : 0;
        const ax = pts[0][0], ay = pts[0][1];
        for (let i = 1; i < pts.length - 1; i++) {
          parkOut.push(
            ax, ay, 0.25, 0.42, 0.22, 0.94, kind,
            pts[i][0], pts[i][1], 0.25, 0.42, 0.22, 0.94, kind,
            pts[i + 1][0], pts[i + 1][1], 0.25, 0.42, 0.22, 0.94, kind
          );
        }
      }
    }

    const distBoxes = [];
    if (districts && districts.length) {
      for (const D of districts) {
        if (!D.pts || D.pts.length < 3) continue;
        let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
        for (const p of D.pts) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
        distBoxes.push({ x0, y0, x1, y1, pts: D.pts, style: D.style || 'grid' });
      }
    }

    const bldOut = [];
    if (roads && roads.length) {
      /* Coarse spatial hash of road segments for fast intersection/collision avoidance */
      const segHash = new Map();
      const allSegs = [];
      for (const R of roads) {
        if (!R.pts || R.pts.length < 2) continue;
        const rc = ROAD_CLASSES[R.kind] || ROAD_CLASSES.local;
        const rhw = (R.width ? R.width * 0.5 : rc.width * 0.5);
        for (let i = 1; i < R.pts.length; i++) {
          const ax = R.pts[i - 1][0], ay = R.pts[i - 1][1], bx = R.pts[i][0], by = R.pts[i][1];
          const si = allSegs.length;
          allSegs.push([ax, ay, bx, by, rhw]);
          const gx0 = Math.floor(Math.min(ax, bx) * 2), gx1 = Math.floor(Math.max(ax, bx) * 2);
          const gy0 = Math.floor(Math.min(ay, by) * 2), gy1 = Math.floor(Math.max(ay, by) * 2);
          for (let gy = gy0; gy <= gy1; gy++) for (let gx = gx0; gx <= gx1; gx++) {
            const k = (gx + 1000) * 4096 + (gy + 1000);
            let arr = segHash.get(k);
            if (!arr) { arr = []; segHash.set(k, arr); }
            arr.push(si);
          }
        }
      }

      const clearOfRoadsAndPolys = (cx, cy, rad) => {
        for (let i = 0; i < polyBoxes.length; i++) {
          const pb = polyBoxes[i];
          if (cx >= pb.x0 - rad && cx <= pb.x1 + rad && cy >= pb.y0 - rad && cy <= pb.y1 + rad) {
            if (pointInPoly(cx, cy, pb.pts)) return false;
          }
        }
        const gx = Math.floor(cx * 2), gy = Math.floor(cy * 2);
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const arr = segHash.get((gx + dx + 1000) * 4096 + (gy + dy + 1000));
          if (!arr) continue;
          for (let k = 0; k < arr.length; k++) {
            const s = allSegs[arr[k]];
            const minD = s[4] + rad;
            if (segDistSq(cx, cy, s[0], s[1], s[2], s[3]) < minD * minD) return false;
          }
        }
        return true;
      };

      const occ = new Set();
      const cellKey = (x, y) => `${Math.floor(x * 16)},${Math.floor(y * 16)}`;
      const nearestCity = (x, y) => {
        let best = null, bd = 1e9;
        for (let i = 0; i < cities.length; i++) {
          const c = cities[i], d = Math.hypot(c.x - x, c.y - y);
          if (d < bd) { bd = d; best = c; }
        }
        return { city: best, dist: bd };
      };
      const styleAt = (x, y, fallback) => {
        for (let i = distBoxes.length - 1; i >= 0; i--) {
          const db = distBoxes[i];
          if (x >= db.x0 && x <= db.x1 && y >= db.y0 && y <= db.y1 && pointInPoly(x, y, db.pts)) return db.style;
        }
        return fallback;
      };

      const pushQuad = (cx, cy, ux, uy, vx, vy, hw, hh, r, g, b, a, kind) => {
        const x0 = cx - ux * hw - vx * hh, y0 = cy - uy * hw - vy * hh;
        const x1 = cx + ux * hw - vx * hh, y1 = cy + uy * hw - vy * hh;
        const x2 = cx + ux * hw + vx * hh, y2 = cy + uy * hw + vy * hh;
        const x3 = cx - ux * hw + vx * hh, y3 = cy - uy * hw + vy * hh;
        bldOut.push(
          x0, y0, r, g, b, a, kind, x1, y1, r, g, b, a, kind, x2, y2, r, g, b, a, kind,
          x0, y0, r, g, b, a, kind, x2, y2, r, g, b, a, kind, x3, y3, r, g, b, a, kind
        );
      };

      const MAX_BLD = 16000;
      let count = 0;
      for (let ri = 0; ri < roads.length && count < MAX_BLD; ri++) {
        const R = roads[ri];
        if (R.kind !== 'local' && R.kind !== 'collector' && R.kind !== 'arterial') continue;
        const rc = ROAD_CLASSES[R.kind];
        const rhw = (R.width ? R.width * 0.5 : rc.width * 0.5);
        const pts = R.pts;
        for (let i = 1; i < pts.length && count < MAX_BLD; i++) {
          const ax = pts[i - 1][0], ay = pts[i - 1][1], bx = pts[i][0], by = pts[i][1];
          const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy);
          if (len < 0.04) continue;
          const ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
          const step = R.kind === 'local' ? 0.042 : 0.054;
          const nSteps = Math.floor(len / step);
          for (let s = 0; s < nSteps && count < MAX_BLD; s++) {
            const t = (s + 0.5) / nSteps, px = ax + dx * t, py = ay + dy * t;
            const { city, dist } = nearestCity(px, py);
            const cRad = city && city.radius ? city.radius : 12;
            const coreF = Math.max(0, 1 - dist / (cRad * 0.85));
            const style = styleAt(px, py, city ? (city.style || 'grid') : 'grid');

            for (let side = -1; side <= 1; side += 2) {
              const h1 = hash2(Math.round((px + side * 0.1) * 500), Math.round((py + side * 0.1) * 500));
              if (style !== 'european' && h1 < (R.kind === 'arterial' ? 0.32 : 0.16)) continue;
              if (style === 'european' && h1 < 0.08) continue;

              const isInd = style === 'industrial';
              const bw = isInd ? 0.022 + h1 * 0.018 : (0.010 + h1 * 0.012) * (1 + coreF * 0.55);
              const bh = isInd ? 0.016 + h1 * 0.012 : (0.011 + hash2(Math.round(px * 700), Math.round(py * 700)) * 0.011) * (1 + coreF * 0.65);
              const off = rhw + bh + 0.007;
              const cx = px + nx * side * off, cy = py + ny * side * off;
              const ix = Math.floor(cx), iy = Math.floor(cy);
              if (ix < 0 || iy < 0 || ix >= W || iy >= H || !land[iy * W + ix]) continue;
              const ck = cellKey(cx, cy);
              if (occ.has(ck) || !clearOfRoadsAndPolys(cx, cy, Math.min(bw, bh) * 0.85)) continue;
              occ.add(ck);

              let r = 0.62, g = 0.59, b = 0.55;
              if (style === 'european' || style === 'coastal') {
                const rr = hash2(ix * 31 + s, iy * 17 + ri);
                if (rr < 0.68) { r = 0.67; g = 0.36; b = 0.27; }
                else { r = 0.48; g = 0.49; b = 0.52; }
              } else if (style === 'asian') {
                r = 0.66 - coreF * 0.15; g = 0.68 - coreF * 0.14; b = 0.71 - coreF * 0.12;
              } else if (isInd) {
                const rr = hash2(ix * 19 + s, iy * 23 + ri);
                r = 0.64 + rr * 0.16; g = 0.65 + rr * 0.16; b = 0.67 + rr * 0.15;
              } else {
                const rr = hash2(ix * 13 + s, iy * 29 + ri);
                r = 0.45 + rr * 0.28; g = 0.43 + rr * 0.26; b = 0.40 + rr * 0.24;
              }
              const shOff = 0.005 + coreF * 0.012;
              pushQuad(cx + shOff, cy + shOff, ux, uy, nx, ny, bw, bh, 0, 0, 0, 1, 1);
              pushQuad(cx, cy, ux, uy, nx, ny, bw, bh, r, g, b, 0.96, 2);
              count++;
            }
          }
        }
      }
    }

    return { parkData: new Float32Array(parkOut), bldData: new Float32Array(bldOut) };
  }

  function buildRoadLabels(roads) {
    const out = [];
    for (const R of roads) {
      if (!R.pts || R.pts.length < 2) continue;
      let len = 0; const cum = [0];
      for (let i = 1; i < R.pts.length; i++) { len += Math.hypot(R.pts[i][0] - R.pts[i - 1][0], R.pts[i][1] - R.pts[i - 1][1]); cum.push(len); }
      if (len < 0.15) continue;
      const mid = len * 0.5; let idx = 1;
      while (idx < cum.length - 1 && cum[idx] < mid) idx++;
      const a = R.pts[idx - 1], b = R.pts[idx], segL = (cum[idx] - cum[idx - 1]) || 1, t = (mid - cum[idx - 1]) / segL;
      const x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t;
      let angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
      if (angle > Math.PI / 2) angle -= Math.PI;
      if (angle < -Math.PI / 2) angle += Math.PI;
      out.push({ id: R.id, kind: R.kind, name: R.name || '', shield: R.shield || '', x, y, angle, len });
    }
    return out;
  }

  const STREET_NAMES_A = ['Market', 'Grand', 'Harbor', 'Central', 'Park', 'Oak', 'Cedar', 'Maple', 'Victoria', 'King', 'Union', 'Bay', 'Hill', 'River', 'Prospect', 'Summit', 'Station', 'Commerce', 'Liberty', 'Beacon', 'North', 'South', 'East', 'West'];
  const STREET_NAMES_B = ['St', 'Ave', 'Blvd', 'Rd', 'Way', 'Pkwy', 'Ln'];
  const EU_NAMES = ['Ringstrasse', 'Via Roma', 'Rue de la Paix', 'Königsallee', 'Corso Vittorio', 'Plaza Mayor', 'Boulevard Saint-Michel', 'Avenida Central', 'Old Town Ln', 'Cathedral Sq', 'Canal St', 'Castle Way'];

  function generateAirport(opts) {
    const { cx, cy, radius = 8, cityId = null, cityName = 'City', land, sdfBil, elevL, EW, EH, W, H, seed = 101 } = opts;
    const rng = mulberry32(seed + Math.round(cx * 13 + cy * 7));
    const isLand = (x, y) => x >= 2 && y >= 2 && x < W - 2 && y < H - 2 && (sdfBil ? sdfBil(x, y) > 0.6 : !!land[Math.floor(y) * W + Math.floor(x)]);
    let ax = cx, ay = cy;
    if (opts.findSite) {
      let bestScore = -1e9;
      for (let a = 0; a < 16; a++) {
        const th = (a / 16) * Math.PI * 2;
        const tx = cx + Math.cos(th) * (radius * 0.95), ty = cy + Math.sin(th) * (radius * 0.95);
        if (!isLand(tx, ty)) continue;
        const ex = Math.max(0, Math.min(EW - 1, Math.floor(tx * 0.5))), ey = Math.max(0, Math.min(EH - 1, Math.floor(ty * 0.5)));
        const el = elevL ? Math.abs(elevL[ey * EW + ex] - 128) : 0;
        const sc = 10 - el * 0.25 + rng() * 2;
        if (sc > bestScore) { bestScore = sc; ax = tx; ay = ty; }
      }
    }
    const ang = rng() * Math.PI;
    const ux = Math.cos(ang), uy = Math.sin(ang), nx = -uy, ny = ux;
    const rwL = 1.65, rwW = 0.08;
    const mkRect = (ox, oy, hl, hw, name) => ({
      id: `ap_pk_${seed}_${Math.round(ax * 10)}_${Math.round(oy * 100)}`,
      cityId, kind: 'runway', name,
      pts: [
        [+(ox - ux * hl - nx * hw).toFixed(2), +(oy - uy * hl - ny * hw).toFixed(2)],
        [+(ox + ux * hl - nx * hw).toFixed(2), +(oy + uy * hl - ny * hw).toFixed(2)],
        [+(ox + ux * hl + nx * hw).toFixed(2), +(oy + uy * hl + ny * hw).toFixed(2)],
        [+(ox - ux * hl + nx * hw).toFixed(2), +(oy - uy * hl + ny * hw).toFixed(2)]
      ]
    });
    const parks = [mkRect(ax, ay, rwL, rwW, `${cityName} Airport Runway`), mkRect(ax + nx * 0.32, ay + ny * 0.32, 0.5, 0.14, `${cityName} Terminal`)];
    const roads = opts.findSite ? [{
      id: `ap_rd_${seed}_${Math.round(ax * 10)}`,
      cityId, kind: 'arterial', name: 'Airport Expressway',
      pts: [[+cx.toFixed(2), +cy.toFixed(2)], [+ax.toFixed(2), +ay.toFixed(2)]]
    }] : [];
    return { parks, roads, ax, ay };
  }

  function generateCity(opts) {
    const {
      cx, cy, cityId = null, style = 'grid', size = 'city', detail = 'full',
      seed = 101, paintTerrain = true, includePiers = true, includeAirport = false,
      land, sdfBil, elevL, EW, EH, W, H, rivers = [], cityName = 'City'
    } = opts;
    const rng = mulberry32(seed + Math.round(cx * 31 + cy * 17));
    const sizeMap = { town: 3.5, small: 6.5, city: 10.5, metro: 16.5 };
    const radius = sizeMap[size] || 10.5;
    const isLand = (x, y) => x >= 1 && y >= 1 && x < W - 1 && y < H - 1 && (sdfBil ? sdfBil(x, y) > 0.35 : !!land[Math.floor(y) * W + Math.floor(x)]);
    const elevAt = (x, y) => elevL ? elevL[Math.max(0, Math.min(EH - 1, Math.floor(y * 0.5))) * EW + Math.max(0, Math.min(EW - 1, Math.floor(x * 0.5)))] : 128;
    const slopeOk = (x, y) => {
      if (!elevL) return true;
      const e0 = elevAt(x, y);
      return Math.abs(elevAt(x + 2, y) - e0) < 22 && Math.abs(elevAt(x, y + 2) - e0) < 22;
    };

    /* River collision helper for river-aware city streets */
    const nearRivers = [];
    for (const rv of rivers || []) {
      if (rv.kind !== 'river' || !rv.pts || rv.pts.length < 2) continue;
      if (rv.pts.some(p => Math.hypot(p[0] - cx, p[1] - cy) < radius * 1.4)) {
        nearRivers.push({ pts: rv.pts, r2: ((rv.width || 0.9) * 0.72 + 0.14) ** 2, width: rv.width || 0.9 });
      }
    }
    const hitsRiver = (x, y) => {
      for (let i = 0; i < nearRivers.length; i++) {
        const pts = nearRivers[i].pts, r2 = nearRivers[i].r2;
        for (let j = 1; j < pts.length; j++) if (segDistSq(x, y, pts[j - 1][0], pts[j - 1][1], pts[j][0], pts[j][1]) < r2) return true;
      }
      return false;
    };

    const roads = [], parks = [];
    let rid = 1;
    const mkName = (kind, i) => {
      if (kind === 'highway') return `${cityName} Beltway`;
      if (style === 'european') return EU_NAMES[i % EU_NAMES.length];
      return `${STREET_NAMES_A[Math.floor(rng() * STREET_NAMES_A.length)]} ${STREET_NAMES_B[Math.floor(rng() * STREET_NAMES_B.length)]}`;
    };

    const clipAndAdd = (pts, kind, name, shield = '') => {
      let cur = [];
      const allowRiver = (kind === 'highway' || kind === 'arterial');
      for (let i = 0; i < pts.length; i++) {
        const [x, y] = pts[i];
        const ok = isLand(x, y) && (allowRiver || (!hitsRiver(x, y) && slopeOk(x, y)));
        if (ok) cur.push([+x.toFixed(2), +y.toFixed(2)]);
        else {
          if (cur.length >= 2) roads.push({ id: `gen_r_${seed}_${rid++}`, cityId, kind, name: name || mkName(kind, rid), shield, pts: cur });
          cur = [];
        }
      }
      if (cur.length >= 2) roads.push({ id: `gen_r_${seed}_${rid++}`, cityId, kind, name: name || mkName(kind, rid), shield, pts: cur });
    };

    const traceStep = (x0, y0, x1, y1, steps, kind, name, jitter = 0) => {
      const pts = [];
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        let x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t;
        if (jitter > 0 && i > 0 && i < steps) { x += (rng() - 0.5) * jitter; y += (rng() - 0.5) * jitter; }
        pts.push([x, y]);
      }
      clipAndAdd(pts, kind, name);
    };

    const ang0 = (rng() - 0.5) * 0.6;
    const cosA = Math.cos(ang0), sinA = Math.sin(ang0);
    const rot = (dx, dy) => [cx + dx * cosA - dy * sinA, cy + dx * sinA + dy * cosA];

    if (style === 'grid' || style === 'asian') {
      const sp = style === 'asian' ? 0.55 : 0.36, half = radius * 0.85, majorEvery = style === 'asian' ? 3 : 4, nLines = Math.floor(half / sp);
      for (let i = -nLines; i <= nLines; i++) {
        const isArt = (Math.abs(i) % majorEvery === 0);
        if (detail === 'major' && !isArt) continue;
        const off = i * sp, len = half * (0.7 + 0.3 * Math.cos((i / (nLines + 1)) * 1.3));
        const [x0, y0] = rot(-len, off), [x1, y1] = rot(len, off);
        traceStep(x0, y0, x1, y1, Math.max(4, Math.ceil(len * 2)), isArt ? 'arterial' : 'local');
        const [vx0, vy0] = rot(off, -len), [vx1, vy1] = rot(off, len);
        traceStep(vx0, vy0, vx1, vy1, Math.max(4, Math.ceil(len * 2)), isArt ? 'arterial' : 'local');
      }
      const ringR = radius * 0.72, ringPts = [];
      for (let a = 0; a <= 36; a++) { const th = (a / 36) * Math.PI * 2; ringPts.push(rot(Math.cos(th) * ringR, Math.sin(th) * ringR * 0.85)); }
      clipAndAdd(ringPts, 'highway', `${cityName} Ring`, `V-${Math.floor(rng() * 90 + 10)}`);
      const pk = [rot(-sp * 1.5, -sp * 1.5), rot(sp * 1.5, -sp * 1.5), rot(sp * 1.5, sp * 1.5), rot(-sp * 1.5, sp * 1.5)];
      if (pk.every(([x, y]) => isLand(x, y))) parks.push({ id: `gen_pk_${seed}_${rid++}`, cityId, kind: 'park', name: `${cityName} Central Park`, pts: pk });
    } else if (style === 'european') {
      const rings = detail === 'major' ? [0.28, 0.55, 0.85] : [0.20, 0.38, 0.58, 0.78, 0.95];
      /* Central Roundabout */
      const rbPts = []; for (let k = 0; k <= 16; k++) { const th = (k / 16) * Math.PI * 2; rbPts.push([cx + Math.cos(th) * 0.34, cy + Math.sin(th) * 0.34]); }
      clipAndAdd(rbPts, 'arterial', `${cityName} Plaza`);
      for (let ri = 0; ri < rings.length; ri++) {
        const rr = radius * rings[ri], nSeg = Math.max(18, Math.round(rr * 8)), pts = [];
        for (let k = 0; k <= nSeg; k++) {
          const th = (k / nSeg) * Math.PI * 2, wob = 1 + 0.14 * Math.sin(th * 3 + ri * 1.7 + seed) + 0.08 * Math.cos(th * 5 - ri);
          pts.push([cx + Math.cos(th) * rr * wob, cy + Math.sin(th) * rr * wob]);
        }
        clipAndAdd(pts, ri === 1 ? 'arterial' : ri === rings.length - 1 ? 'highway' : 'collector');
      }
      for (let s = 0; s < 9; s++) {
        const th = (s / 9) * Math.PI * 2 + (rng() - 0.5) * 0.25, rMax = radius * (0.85 + rng() * 0.2), pts = [];
        for (let k = 0; k <= 12; k++) { const r = (k / 12) * rMax, bend = Math.sin(k * 0.6 + s) * 0.12; pts.push([cx + Math.cos(th + bend * 0.08) * r, cy + Math.sin(th + bend * 0.08) * r]); }
        clipAndAdd(pts, s % 2 === 0 ? 'arterial' : 'collector');
      }
      if (detail === 'full') {
        const nLocal = Math.round(radius * 5);
        for (let l = 0; l < nLocal; l++) {
          const th = rng() * Math.PI * 2, r0 = radius * (0.12 + rng() * 0.65), len = 0.4 + rng() * 0.8, dir = th + (rng() > 0.5 ? Math.PI / 2 : 0) + (rng() - 0.5) * 0.5;
          const x0 = cx + Math.cos(th) * r0, y0 = cy + Math.sin(th) * r0;
          traceStep(x0, y0, x0 + Math.cos(dir) * len, y0 + Math.sin(dir) * len, 4, 'local', null, 0.05);
        }
      }
      const pk = []; for (let a = 0; a < 8; a++) { const th = (a / 8) * Math.PI * 2; pk.push([cx + Math.cos(th) * 0.26, cy + Math.sin(th) * 0.26]); }
      if (pk.every(([x, y]) => isLand(x, y))) parks.push({ id: `gen_pk_${seed}_${rid++}`, cityId, kind: 'park', name: `${cityName} Old Square`, pts: pk });
    } else if (style === 'radial') {
      const rbPts = []; for (let k = 0; k <= 16; k++) { const th = (k / 16) * Math.PI * 2; rbPts.push([cx + Math.cos(th) * 0.36, cy + Math.sin(th) * 0.36]); }
      clipAndAdd(rbPts, 'arterial', `${cityName} Star Plaza`);
      for (let i = 0; i < 8; i++) { const th = (i / 8) * Math.PI * 2 + ang0; traceStep(cx, cy, cx + Math.cos(th) * radius, cy + Math.sin(th) * radius, 10, 'arterial'); }
      for (const frac of [0.35, 0.70]) {
        const rr = radius * frac, pts = []; for (let k = 0; k <= 32; k++) { const th = (k / 32) * Math.PI * 2; pts.push([cx + Math.cos(th) * rr, cy + Math.sin(th) * rr]); }
        clipAndAdd(pts, frac > 0.5 ? 'highway' : 'arterial');
      }
      if (detail === 'full') {
        const sp = 0.38, half = radius * 0.72, nL = Math.floor(half / sp);
        for (let i = -nL; i <= nL; i++) {
          if (i % 3 === 0) continue;
          const off = i * sp, len = Math.sqrt(Math.max(0, half * half - off * off)); if (len < 0.5) continue;
          const [x0, y0] = rot(-len, off), [x1, y1] = rot(len, off); traceStep(x0, y0, x1, y1, 6, 'local');
          const [vx0, vy0] = rot(off, -len), [vx1, vy1] = rot(off, len); traceStep(vx0, vy0, vx1, vy1, 6, 'local');
        }
      }
    } else {
      const nWalks = detail === 'major' ? 14 : 36;
      for (let w = 0; w < nWalks; w++) {
        const th = (w / nWalks) * Math.PI * 2 + (rng() - 0.5) * 0.2;
        let x = cx + Math.cos(th) * (w < 8 ? 0.2 : radius * (0.2 + rng() * 0.45)), y = cy + Math.sin(th) * (w < 8 ? 0.2 : radius * (0.2 + rng() * 0.45)), dir = th;
        const pts = [[x, y]], steps = w < 6 ? 22 : 12;
        for (let s = 0; s < steps; s++) {
          if (elevL) {
            const gx = elevAt(x + 2, y) - elevAt(x - 2, y), gy = elevAt(x, y + 2) - elevAt(x, y - 2);
            if (Math.hypot(gx, gy) > 4) dir = dir * 0.7 + Math.atan2(gx, -gy) * 0.3;
          }
          dir += (rng() - 0.5) * 0.22; x += Math.cos(dir) * 0.38; y += Math.sin(dir) * 0.38;
          if (Math.hypot(x - cx, y - cy) > radius * 1.05) break;
          pts.push([x, y]);
        }
        clipAndAdd(pts, w < 6 ? 'arterial' : w < 14 ? 'collector' : 'local');
      }
    }

    /* Waterfront embankment / quay roads along nearby rivers */
    for (const rv of nearRivers) {
      const off = rv.width * 0.7 + 0.28;
      for (const side of [-1, 1]) {
        const qPts = [];
        for (let i = 0; i < rv.pts.length; i++) {
          const p = rv.pts[i], a = rv.pts[Math.max(0, i - 1)], b = rv.pts[Math.min(rv.pts.length - 1, i + 1)];
          const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
          const qx = p[0] + (-dy / l) * off * side, qy = p[1] + (dx / l) * off * side;
          if (Math.hypot(qx - cx, qy - cy) < radius * 1.05 && isLand(qx, qy)) qPts.push([+qx.toFixed(2), +qy.toFixed(2)]);
        }
        if (qPts.length >= 2) roads.push({ id: `gen_r_${seed}_${rid++}`, cityId, kind: 'collector', name: `${cityName} River Quay`, pts: qPts });
      }
    }

    /* Coastal Harbor Piers */
    if (includePiers && sdfBil && sdfBil(cx, cy) < radius + 3.5) {
      let bestCoast = null, bd = 1e9;
      for (let a = 0; a < 24; a++) {
        const th = (a / 24) * Math.PI * 2;
        for (let d = 0.5; d < radius + 5; d += 0.6) {
          const tx = cx + Math.cos(th) * d, ty = cy + Math.sin(th) * d;
          if (sdfBil(tx, ty) <= 0.05) { if (d < bd) { bd = d; bestCoast = { x: tx, y: ty, th }; } break; }
        }
      }
      if (bestCoast) {
        const ux = Math.cos(bestCoast.th), uy = Math.sin(bestCoast.th), nx = -uy, ny = ux;
        for (let p = -2; p <= 2; p++) {
          const px = bestCoast.x + nx * p * 0.35, py = bestCoast.y + ny * p * 0.35, len = 0.55 + (p === 0 ? 0.25 : 0), hw = 0.06;
          parks.push({
            id: `gen_pr_${seed}_${rid++}`, cityId, kind: 'pier', name: `${cityName} Harbor Pier`,
            pts: [
              [+(px - nx * hw).toFixed(2), +(py - ny * hw).toFixed(2)],
              [+(px + ux * len - nx * hw).toFixed(2), +(py + uy * len - ny * hw).toFixed(2)],
              [+(px + ux * len + nx * hw).toFixed(2), +(py + uy * len + ny * hw).toFixed(2)],
              [+(px + nx * hw).toFixed(2), +(py + ny * hw).toFixed(2)]
            ]
          });
        }
        const q0 = [bestCoast.x - nx * 1.1 - ux * 0.25, bestCoast.y - ny * 1.1 - uy * 0.25];
        const q1 = [bestCoast.x + nx * 1.1 - ux * 0.25, bestCoast.y + ny * 1.1 - uy * 0.25];
        clipAndAdd([q0, q1], 'arterial', `${cityName} Harbor Blvd`);
      }
    }

    if (includeAirport) {
      const ap = generateAirport({ cx, cy, radius, cityId, cityName, land, sdfBil, elevL, EW, EH, W, H, seed, findSite: true });
      parks.push(...ap.parks); roads.push(...ap.roads);
    }

    const urbanStyleId = style === 'european' ? 2 : style === 'asian' ? 3 : style === 'coastal' ? 4 : style === 'industrial' ? 5 : 1;
    return { roads, parks, radius, urbanStyleId, paintTerrain };
  }

  function generateIntercityNetwork(opts) {
    const { cities, mode = 'highway', land, elevL, EW, EH, W, H, HX, HY, seed = 42 } = opts;
    if (!cities || cities.length < 2) return [];
    const inH = (x, y) => x < HX && y >= HY;
    const groups = [cities.filter(c => !inH(c.x, c.y)), cities.filter(c => inH(c.x, c.y))];
    const CW = Math.ceil(W / 4), CH = Math.ceil(H / 4);
    const costAt = (gx, gy) => {
      const x = Math.min(W - 1, gx * 4 + 2), y = Math.min(H - 1, gy * 4 + 2);
      if (!land[y * W + x]) return 45;
      if (!elevL) return 1;
      const ex = Math.min(EW - 1, gx * 2), ey = Math.min(EH - 1, gy * 2), e = elevL[ey * EW + ex];
      const ex1 = Math.min(EW - 1, ex + 1), ey1 = Math.min(EH - 1, ey + 1);
      return 1 + (Math.abs(elevL[ey * EW + ex1] - e) + Math.abs(elevL[ey1 * EW + ex] - e)) * 0.45 + Math.max(0, e - 140) * 0.08;
    };
    const routeAStar = (a, b) => {
      const sx = Math.max(0, Math.min(CW - 1, Math.floor(a.x / 4))), sy = Math.max(0, Math.min(CH - 1, Math.floor(a.y / 4)));
      const tx = Math.max(0, Math.min(CW - 1, Math.floor(b.x / 4))), ty = Math.max(0, Math.min(CH - 1, Math.floor(b.y / 4)));
      const start = sy * CW + sx, goal = ty * CW + tx;
      const gScore = new Float32Array(CW * CH).fill(1e9), parent = new Int32Array(CW * CH).fill(-1), closed = new Uint8Array(CW * CH);
      gScore[start] = 0;
      const heap = [[Math.hypot(tx - sx, ty - sy), start]];
      const push = (f, idx) => { heap.push([f, idx]); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; const t = heap[p]; heap[p] = heap[i]; heap[i] = t; i = p; } };
      const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; while (true) { let l = i * 2 + 1, r = l + 1, m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; const t = heap[i]; heap[i] = heap[m]; heap[m] = t; i = m; } } return top[1]; };
      const dirs = [[-1,0,1],[1,0,1],[0,-1,1],[0,1,1],[-1,-1,1.414],[1,-1,1.414],[-1,1,1.414],[1,1,1.414]];
      let iter = 0;
      while (heap.length && iter++ < 40000) {
        const cur = pop(); if (cur === goal) break; if (closed[cur]) continue; closed[cur] = 1;
        const cx = cur % CW, cy = (cur / CW) | 0;
        for (const [dx, dy, d] of dirs) {
          const nx = cx + dx, ny = cy + dy; if (nx < 0 || ny < 0 || nx >= CW || ny >= CH) continue;
          const ni = ny * CW + nx; if (closed[ni]) continue;
          const ng = gScore[cur] + d * costAt(nx, ny);
          if (ng < gScore[ni]) { gScore[ni] = ng; parent[ni] = cur; push(ng + Math.hypot(tx - nx, ty - ny), ni); }
        }
      }
      if (parent[goal] < 0 && start !== goal) return [[a.x, a.y], [b.x, b.y]];
      const path = []; let cur = goal;
      while (cur >= 0) { path.push([(cur % CW) * 4 + 2, ((cur / CW) | 0) * 4 + 2]); if (cur === start) break; cur = parent[cur]; }
      path.reverse(); path[0] = [a.x, a.y]; path[path.length - 1] = [b.x, b.y];
      let sm = path;
      for (let p = 0; p < 2 && sm.length > 2; p++) {
        const q = [sm[0]];
        for (let i = 0; i < sm.length - 1; i++) { q.push([0.75 * sm[i][0] + 0.25 * sm[i + 1][0], 0.75 * sm[i][1] + 0.25 * sm[i + 1][1]]); q.push([0.25 * sm[i][0] + 0.75 * sm[i + 1][0], 0.25 * sm[i][1] + 0.75 * sm[i + 1][1]]); }
        q.push(sm[sm.length - 1]); sm = q;
      }
      return sm.map(([x, y]) => [+x.toFixed(2), +y.toFixed(2)]);
    };

    const out = []; let num = 1;
    for (const grp of groups) {
      if (grp.length < 2) continue;
      const n = grp.length, inMst = new Uint8Array(n); inMst[0] = 1; const edges = [];
      for (let step = 1; step < n; step++) {
        let ba = -1, bb = -1, bd = 1e9;
        for (let i = 0; i < n; i++) if (inMst[i]) for (let j = 0; j < n; j++) if (!inMst[j]) { const d = Math.hypot(grp[i].x - grp[j].x, grp[i].y - grp[j].y); if (d < bd) { bd = d; ba = i; bb = j; } }
        if (ba >= 0) { inMst[bb] = 1; edges.push([ba, bb]); }
      }
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
        if (edges.some(([a, b]) => (a === i && b === j) || (a === j && b === i))) continue;
        if (Math.hypot(grp[i].x - grp[j].x, grp[i].y - grp[j].y) < 160) edges.push([i, j]);
      }
      for (const [ia, ib] of edges) {
        const pts = routeAStar(grp[ia], grp[ib]);
        if (mode === 'highway' || mode === 'both') out.push({ id: `net_h_${seed}_${num}`, kind: 'highway', name: `${grp[ia].name}–${grp[ib].name} Hwy`, shield: `V-${num}`, pts });
        if (mode === 'rail' || mode === 'both') out.push({ id: `net_r_${seed}_${num}`, kind: 'rail', name: `${grp[ia].name}–${grp[ib].name} Rail`, shield: '', pts });
        num++;
      }
    }
    return out;
  }

  global.VMStreets = {
    ROAD_CLASSES,
    snapToRoads,
    splitPolylineAt,
    buildRoadMesh,
    deriveBuildingsAndParks,
    buildRoadLabels,
    generateAirport,
    generateCity,
    generateIntercityNetwork
  };
})(window);
