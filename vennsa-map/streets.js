/* Road, Rail & Transit network authoring, GPU mesh building (9-float UV-mapped polygons),
   procedural building footprints (strict collision & 10 district zone styles),
   irregular multi-district city generator with 8 presets & 8 sliders,
   dedicated Airport, Train Station/Railyard, Port/Marina/Ferry/Naval, and Dam generators,
   and A* Intercity Highway / Rail / HSR / Over-water Ferry network routing. */
(function (global) {
  'use strict';

  const ROAD_CLASSES = {
    highway:   { label: 'Highway / Motorway',   width: 0.028, minPx: 2.2, classId: 0, z: 5,   shieldPrefix: 'V-' },
    arterial:  { label: 'Primary / Arterial',   width: 0.019, minPx: 1.3, classId: 1, z: 4,   shieldPrefix: 'R-' },
    collector: { label: 'Secondary / District', width: 0.013, minPx: 0.85, classId: 2, z: 2 },
    local:     { label: 'Local Street',         width: 0.0085, minPx: 0.5, classId: 3, z: 1 },
    rail:      { label: 'Mainline Railway',     width: 0.012, minPx: 1.5, classId: 4, z: 4.5 },
    hsr:       { label: 'High-Speed Rail',      width: 0.015, minPx: 1.9, classId: 5, z: 5.2, shieldPrefix: 'HSR-' },
    metro:     { label: 'Urban Metro / LRT',    width: 0.011, minPx: 1.2, classId: 6, z: 4.8 },
    ferry:     { label: 'Ferry / Sea Lane',     width: 0.014, minPx: 1.3, classId: 7, z: 0.5, waterOnly: true },
    canal:     { label: 'Canal / Waterway',     width: 0.032, minPx: 1.4, classId: 8, z: 0.8 }
  };

  const DISTRICT_ZONES = {
    cbd:         { zoneId: 6, label: 'Downtown / CBD',         density: 0.96 },
    historic:    { zoneId: 2, label: 'Historic / Old Town',    density: 0.82 },
    midrise:     { zoneId: 1, label: 'Midtown / Mixed Urban',  density: 0.72 },
    asian:       { zoneId: 3, label: 'High-Density Transit',   density: 0.88 },
    residential: { zoneId: 7, label: 'Residential / Suburbs',  density: 0.36 },
    industrial:  { zoneId: 5, label: 'Industrial / Logistics', density: 0.65 },
    port:        { zoneId: 4, label: 'Port / Waterfront',      density: 0.70 },
    civic:       { zoneId: 8, label: 'Civic / Campus',         density: 0.48 },
    transit:     { zoneId: 5, label: 'Transit / Rail Quarter', density: 0.72 },
    airport:     { zoneId: 9, label: 'Airport Complex',        density: 0.25 }
  };

  const CITY_PRESETS = {
    us_metro:        { label: 'American Metropolis (NYC / Chicago)',       style: 'grid',       irregularity: 0.48, imperfection: 0.52, density: 0.78, sprawl: 0.68, greenery: 0.35, historic: 0.20, industrial: 0.40, sizeScale: 1.05 },
    us_sunbelt:      { label: 'Sunbelt Sprawl (LA / Houston)',             style: 'grid',       irregularity: 0.62, imperfection: 0.42, density: 0.44, sprawl: 0.92, greenery: 0.32, historic: 0.08, industrial: 0.42, sizeScale: 1.15 },
    euro_historic:   { label: 'European Historic (Paris / Prague)',        style: 'european',   irregularity: 0.68, imperfection: 0.72, density: 0.76, sprawl: 0.35, greenery: 0.45, historic: 0.85, industrial: 0.25, sizeScale: 0.95 },
    east_asian:      { label: 'East Asian Transit Metro (Tokyo / Seoul)',  style: 'asian',      irregularity: 0.58, imperfection: 0.46, density: 0.92, sprawl: 0.55, greenery: 0.28, historic: 0.18, industrial: 0.38, sizeScale: 1.10 },
    port_maritime:   { label: 'Maritime Port City (Rotterdam / Seattle)',  style: 'coastal',    irregularity: 0.72, imperfection: 0.58, density: 0.66, sprawl: 0.50, greenery: 0.35, historic: 0.35, industrial: 0.68, sizeScale: 1.00 },
    planned_capital: { label: 'Planned Capital (DC / Canberra)',           style: 'radial',     irregularity: 0.38, imperfection: 0.28, density: 0.60, sprawl: 0.48, greenery: 0.72, historic: 0.30, industrial: 0.15, sizeScale: 1.00 },
    nordic_coastal:  { label: 'Nordic Waterfront (Stockholm / Oslo)',      style: 'organic',    irregularity: 0.78, imperfection: 0.66, density: 0.54, sprawl: 0.42, greenery: 0.75, historic: 0.45, industrial: 0.22, sizeScale: 0.90 },
    industrial_rail: { label: 'Industrial Rail Hub (Pittsburgh / Osaka)',  style: 'industrial', irregularity: 0.64, imperfection: 0.60, density: 0.64, sprawl: 0.48, greenery: 0.22, historic: 0.25, industrial: 0.88, sizeScale: 1.00 }
  };

  const INFRA_TYPES = {
    airport_intl:  { label: 'International Airport',   cat: 'air',     icon: 'plane',  minK: 0.4 },
    airport_reg:   { label: 'Regional Airfield',       cat: 'air',     icon: 'plane',  minK: 2.2 },
    airbase:       { label: 'Military Airbase',        cat: 'air',     icon: 'jet',    minK: 0.6 },
    station_main:  { label: 'Central Train Station',   cat: 'rail',    icon: 'train',  minK: 1.2 },
    station_local: { label: 'Metro / Commuter Stop',   cat: 'rail',    icon: 'metro',  minK: 6.5 },
    railyard:      { label: 'Freight Railyard',        cat: 'rail',    icon: 'yard',   minK: 3.5 },
    port_major:    { label: 'Deepwater Container Port',cat: 'sea',     icon: 'anchor', minK: 0.8 },
    marina:        { label: 'Yacht Marina',            cat: 'sea',     icon: 'sail',   minK: 4.5 },
    ferry_term:    { label: 'Ferry Terminal',          cat: 'sea',     icon: 'ferry',  minK: 2.0 },
    dam:           { label: 'Hydroelectric Dam',       cat: 'water',   icon: 'dam',    minK: 2.2 },
    naval_base:    { label: 'Naval Base / Shipyard',   cat: 'sea',     icon: 'naval',  minK: 0.8 },
    lighthouse:    { label: 'Coastal Lighthouse',      cat: 'sea',     icon: 'light',  minK: 4.0 }
  };

  const POLY_KIND_MAP = {
    park: 0, pier: 3, runway: 4, taxiway: 5, terminal: 6,
    breakwater: 7, container: 8, marina: 9, dam: 10, plaza: 11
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
    return { x: +bx.toFixed(4), y: +by.toFixed(4), snapped };
  }

  function splitPolylineAt(pts, idx) {
    if (!pts || idx <= 0 || idx >= pts.length - 1) return null;
    return [pts.slice(0, idx + 1), pts.slice(idx)];
  }

  function buildRoadMesh(roads, land, rivers, W, H, opts = {}) {
    if (!roads || !roads.length) return new Float32Array(0);
    const showRoads = opts.showRoads !== false;
    const showRail = opts.showRail !== false;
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

    const isRailKind = k => k === 'rail' || k === 'hsr' || k === 'metro';
    const filtered = roads.filter(R => (isRailKind(R.kind) ? showRail : showRoads));
    const sorted = filtered.slice().sort((a, b) => {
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
        const br = (R.kind === 'ferry' || isBridge((ax + bx) * 0.5, (ay + by) * 0.5)) ? 16 : 0;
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
        const kind = POLY_KIND_MAP[P.kind] ?? 0;
        const col = P.color || (P.kind === 'terminal' ? [0.68, 0.71, 0.75] : [0.25, 0.42, 0.22]);
        const r = col[0], g = col[1], b = col[2], a = 0.96;
        if (pts.length === 4) {
          const uvs = [[0, 0], [1, 0], [1, 1], [0, 1]];
          parkOut.push(
            pts[0][0], pts[0][1], r, g, b, a, kind, uvs[0][0], uvs[0][1],
            pts[1][0], pts[1][1], r, g, b, a, kind, uvs[1][0], uvs[1][1],
            pts[2][0], pts[2][1], r, g, b, a, kind, uvs[2][0], uvs[2][1],
            pts[0][0], pts[0][1], r, g, b, a, kind, uvs[0][0], uvs[0][1],
            pts[2][0], pts[2][1], r, g, b, a, kind, uvs[2][0], uvs[2][1],
            pts[3][0], pts[3][1], r, g, b, a, kind, uvs[3][0], uvs[3][1]
          );
        } else {
          const ax = pts[0][0], ay = pts[0][1];
          const dw = (x1 - x0) || 1, dh = (y1 - y0) || 1;
          const uvOf = p => [(p[0] - x0) / dw, (p[1] - y0) / dh];
          const uv0 = uvOf(pts[0]);
          for (let i = 1; i < pts.length - 1; i++) {
            const uv1 = uvOf(pts[i]), uv2 = uvOf(pts[i + 1]);
            parkOut.push(
              ax, ay, r, g, b, a, kind, uv0[0], uv0[1],
              pts[i][0], pts[i][1], r, g, b, a, kind, uv1[0], uv1[1],
              pts[i + 1][0], pts[i + 1][1], r, g, b, a, kind, uv2[0], uv2[1]
            );
          }
        }
      }
    }

    const distBoxes = [];
    if (districts && districts.length) {
      for (const D of districts) {
        if (!D.pts || D.pts.length < 3) continue;
        let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
        for (const p of D.pts) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
        distBoxes.push({ x0, y0, x1, y1, pts: D.pts, zone: D.zone || D.style || 'midrise' });
      }
    }

    const bldOut = [];
    if (roads && roads.length) {
      const segHash = new Map();
      const allSegs = [];
      for (const R of roads) {
        if (!R.pts || R.pts.length < 2 || R.kind === 'ferry') continue;
        const rc = ROAD_CLASSES[R.kind] || ROAD_CLASSES.local;
        const rhw = (R.width ? R.width * 0.5 : rc.width * 0.5);
        for (let i = 1; i < R.pts.length; i++) {
          const ax = R.pts[i - 1][0], ay = R.pts[i - 1][1], bx = R.pts[i][0], by = R.pts[i][1];
          const si = allSegs.length;
          allSegs.push([ax, ay, bx, by, rhw]);
          const gx0 = Math.floor(Math.min(ax, bx) * 4), gx1 = Math.floor(Math.max(ax, bx) * 4);
          const gy0 = Math.floor(Math.min(ay, by) * 4), gy1 = Math.floor(Math.max(ay, by) * 4);
          for (let gy = gy0; gy <= gy1; gy++) for (let gx = gx0; gx <= gx1; gx++) {
            const k = (gx + 2000) * 8192 + (gy + 2000);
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
        const gx = Math.floor(cx * 4), gy = Math.floor(cy * 4);
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const arr = segHash.get((gx + dx + 2000) * 8192 + (gy + dy + 2000));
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
      const cellKey = (x, y) => `${Math.floor(x * 28)},${Math.floor(y * 28)}`;
      const nearestCity = (x, y) => {
        let best = null, bd = 1e9;
        for (let i = 0; i < cities.length; i++) {
          const c = cities[i], d = Math.hypot(c.x - x, c.y - y);
          if (d < bd) { bd = d; best = c; }
        }
        return { city: best, dist: bd };
      };
      const zoneAt = (x, y, fallback) => {
        for (let i = distBoxes.length - 1; i >= 0; i--) {
          const db = distBoxes[i];
          if (x >= db.x0 && x <= db.x1 && y >= db.y0 && y <= db.y1 && pointInPoly(x, y, db.pts)) return db.zone;
        }
        return fallback;
      };

      const pushQuad = (cx, cy, ux, uy, vx, vy, hw, hh, r, g, b, a, kind) => {
        const x0 = cx - ux * hw - vx * hh, y0 = cy - uy * hw - vy * hh;
        const x1 = cx + ux * hw - vx * hh, y1 = cy + uy * hw - vy * hh;
        const x2 = cx + ux * hw + vx * hh, y2 = cy + uy * hw + vy * hh;
        const x3 = cx - ux * hw + vx * hh, y3 = cy - uy * hw + vy * hh;
        bldOut.push(
          x0, y0, r, g, b, a, kind, 0, 0,
          x1, y1, r, g, b, a, kind, 1, 0,
          x2, y2, r, g, b, a, kind, 1, 1,
          x0, y0, r, g, b, a, kind, 0, 0,
          x2, y2, r, g, b, a, kind, 1, 1,
          x3, y3, r, g, b, a, kind, 0, 1
        );
      };

      const MAX_BLD = 42000;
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
          if (len < 0.025) continue;
          const ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
          const step = R.kind === 'local' ? 0.026 : 0.036;
          const nSteps = Math.floor(len / step);
          for (let s = 0; s < nSteps && count < MAX_BLD; s++) {
            const t = (s + 0.5) / nSteps, px = ax + dx * t, py = ay + dy * t;
            const { city, dist } = nearestCity(px, py);
            const cRad = city && city.radius ? city.radius : 6;
            const coreF = Math.max(0, 1 - dist / (cRad * 0.85));
            const zone = zoneAt(px, py, city ? (city.style || 'midrise') : 'midrise');
            if (zone === 'airport') continue;

            for (let side = -1; side <= 1; side += 2) {
              const h1 = hash2(Math.round((px + side * 0.08) * 900), Math.round((py + side * 0.08) * 900));
              if (zone !== 'historic' && zone !== 'european' && zone !== 'cbd' && h1 < (R.kind === 'arterial' ? 0.28 : 0.14)) continue;
              if ((zone === 'historic' || zone === 'european' || zone === 'cbd') && h1 < 0.06) continue;

              const isInd = zone === 'industrial' || zone === 'transit' || zone === 'port';
              const isCBD = zone === 'cbd';
              const bw = isInd ? 0.016 + h1 * 0.014 : isCBD ? 0.010 + h1 * 0.011 : (0.0055 + h1 * 0.0065) * (1 + coreF * 0.45);
              const bh = isInd ? 0.012 + h1 * 0.010 : isCBD ? 0.010 + h1 * 0.011 : (0.0060 + hash2(Math.round(px * 1100), Math.round(py * 1100)) * 0.0065) * (1 + coreF * 0.50);
              const off = rhw + bh + 0.0045;
              const cx = px + nx * side * off, cy = py + ny * side * off;
              const ix = Math.floor(cx), iy = Math.floor(cy);
              if (ix < 0 || iy < 0 || ix >= W || iy >= H || !land[iy * W + ix]) continue;
              const ck = cellKey(cx, cy);
              if (occ.has(ck) || !clearOfRoadsAndPolys(cx, cy, Math.min(bw, bh) * 0.85)) continue;
              occ.add(ck);

              let r = 0.60, g = 0.58, b = 0.54;
              if (zone === 'historic' || zone === 'european' || zone === 'coastal') {
                const rr = hash2(ix * 31 + s, iy * 17 + ri);
                if (rr < 0.68) { r = 0.67; g = 0.36; b = 0.27; }
                else { r = 0.46; g = 0.48; b = 0.51; }
              } else if (zone === 'asian') {
                r = 0.66 - coreF * 0.14; g = 0.68 - coreF * 0.13; b = 0.71 - coreF * 0.11;
              } else if (isInd) {
                const rr = hash2(ix * 19 + s, iy * 23 + ri);
                r = 0.66 + rr * 0.14; g = 0.67 + rr * 0.14; b = 0.68 + rr * 0.14;
              } else if (isCBD) {
                const rr = hash2(ix * 29 + s, iy * 37 + ri);
                r = 0.30 + rr * 0.28; g = 0.32 + rr * 0.28; b = 0.36 + rr * 0.28;
              } else {
                const rr = hash2(ix * 13 + s, iy * 29 + ri);
                r = 0.45 + rr * 0.26; g = 0.43 + rr * 0.24; b = 0.40 + rr * 0.22;
              }
              const shOff = isCBD ? (0.006 + h1 * 0.012) : (0.003 + coreF * 0.006);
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
      if (len < 0.10) continue;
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
  const EU_NAMES = ['Ringstrasse', 'Via Roma', 'Rue de la Paix', 'Konigsallee', 'Corso Vittorio', 'Plaza Mayor', 'Boulevard Saint-Michel', 'Avenida Central', 'Old Town Ln', 'Cathedral Sq', 'Canal St', 'Castle Way'];

  const mkRectPts = (ox, oy, ux, uy, nx, ny, hl, hw) => [
    [+(ox - ux * hl - nx * hw).toFixed(4), +(oy - uy * hl - ny * hw).toFixed(4)],
    [+(ox + ux * hl - nx * hw).toFixed(4), +(oy + uy * hl - ny * hw).toFixed(4)],
    [+(ox + ux * hl + nx * hw).toFixed(4), +(oy + uy * hl + ny * hw).toFixed(4)],
    [+(ox - ux * hl + nx * hw).toFixed(4), +(oy - uy * hl + ny * hw).toFixed(4)]
  ];

  function generateAirport(opts) {
    const {
      cx, cy, radius = 4.6, cityId = null, cityName = 'Vennsa',
      tier = 'intl', angle = null, windDeg = 270, connectTo = null,
      land, sdfBil, elevL, EW, EH, W, H, seed = 101, findSite = false
    } = opts;
    const rng = mulberry32(seed + Math.round(cx * 13 + cy * 7));
    const isLand = (x, y) => x >= 2 && y >= 2 && x < W - 2 && y < H - 2 && (sdfBil ? sdfBil(x, y) > 0.55 : !!land[Math.floor(y) * W + Math.floor(x)]);
    const elevAt = (x, y) => elevL ? elevL[Math.max(0, Math.min(EH - 1, Math.floor(y * 0.5))) * EW + Math.max(0, Math.min(EW - 1, Math.floor(x * 0.5)))] : 128;

    const rwL = tier === 'intl' ? 1.45 : tier === 'airbase' ? 1.25 : 0.82;
    const rwW = tier === 'reg' ? 0.024 : 0.032;
    const baseAng = angle != null ? angle : ((windDeg * Math.PI) / 180 + (rng() - 0.5) * 0.35);

    const footprintOk = (tx, ty, a) => {
      const ux = Math.cos(a), uy = Math.sin(a), nx = -uy, ny = ux;
      for (const s of [-1, -0.5, 0, 0.5, 1]) {
        for (const o of [-0.25, 0, 0.35]) {
          if (!isLand(tx + ux * rwL * s + nx * o, ty + uy * rwL * s + ny * o)) return false;
        }
      }
      return true;
    };

    let ax = cx, ay = cy, bestAng = baseAng;
    if (findSite) {
      let bestScore = -1e9;
      for (let dMult of [1.35, 1.75, 2.2]) {
        for (let a = 0; a < 16; a++) {
          const th = (a / 16) * Math.PI * 2;
          const tx = cx + Math.cos(th) * (radius * dMult), ty = cy + Math.sin(th) * (radius * dMult);
          if (!footprintOk(tx, ty, baseAng)) continue;
          const e0 = elevAt(tx, ty);
          const eDiff = Math.abs(elevAt(tx + Math.cos(baseAng) * 2, ty + Math.sin(baseAng) * 2) - e0) + Math.abs(e0 - 128) * 0.3;
          const sc = 20 - eDiff + rng() * 2;
          if (sc > bestScore) { bestScore = sc; ax = tx; ay = ty; }
        }
      }
    }

    const ux = Math.cos(bestAng), uy = Math.sin(bestAng), nx = -uy, ny = ux;
    const parks = [], roads = [], districts = [], infra = [];
    const uid = `${seed}_${Math.round(ax * 100)}_${Math.round(ay * 100)}`;

    /* Airfield turf district so shader paints clean mowed grass */
    districts.push({
      id: `ap_dist_${uid}`, cityId, name: `${cityName} Airfield`, zone: 'airport', style: 'airport',
      pts: mkRectPts(ax + nx * 0.14, ay + ny * 0.14, ux, uy, nx, ny, rwL + 0.35, tier === 'intl' ? 0.58 : 0.36)
    });

    /* Main runway + parallel taxiway */
    parks.push({ id: `ap_rw1_${uid}`, cityId, kind: 'runway', name: `${cityName} Runway 1`, pts: mkRectPts(ax, ay, ux, uy, nx, ny, rwL, rwW) });
    parks.push({ id: `ap_tx1_${uid}`, cityId, kind: 'taxiway', name: 'Parallel Taxiway', pts: mkRectPts(ax + nx * 0.11, ay + ny * 0.11, ux, uy, nx, ny, rwL * 0.92, 0.015) });

    if (tier === 'intl') {
      /* Second parallel runway + cross-taxiways */
      parks.push({ id: `ap_rw2_${uid}`, cityId, kind: 'runway', name: `${cityName} Runway 2`, pts: mkRectPts(ax + nx * 0.42, ay + ny * 0.42, ux, uy, nx, ny, rwL * 0.85, rwW) });
      for (const s of [-0.7, 0, 0.7]) {
        parks.push({ id: `ap_cx_${uid}_${s}`, cityId, kind: 'taxiway', name: 'Taxiway Link', pts: mkRectPts(ax + ux * rwL * s + nx * 0.21, ay + uy * rwL * s + ny * 0.21, nx, ny, -ux, -uy, 0.21, 0.014) });
      }
    }

    /* Terminal apron & multi-wing concourse */
    const apOff = tier === 'intl' ? 0.24 : 0.19;
    parks.push({ id: `ap_apr_${uid}`, cityId, kind: 'taxiway', name: 'Terminal Apron', pts: mkRectPts(ax + nx * apOff, ay + ny * apOff, ux, uy, nx, ny, 0.38, 0.095) });
    parks.push({ id: `ap_term_${uid}`, cityId, kind: 'terminal', name: `${cityName} Terminal`, color: [0.76, 0.78, 0.82], pts: mkRectPts(ax + nx * (apOff + 0.09), ay + ny * (apOff + 0.09), ux, uy, nx, ny, 0.26, 0.042) });

    const cleanCode = String(cityName || 'VNS').replace(/[^A-Za-z]/g, '').toUpperCase();
    const code = (cleanCode.slice(0, 3) || 'VNS').padEnd(3, 'X');
    const apKind = tier === 'intl' ? 'airport_intl' : tier === 'airbase' ? 'airbase' : 'airport_reg';
    const label = tier === 'airbase' ? `${cityName} Air Base` : `${cityName} ${tier === 'intl' ? 'Intl' : 'Regional'} (${code})`;
    infra.push({ id: `inf_ap_${uid}`, cityId, kind: apKind, name: label, code, x: +ax.toFixed(3), y: +ay.toFixed(3) });

    if (connectTo || findSite) {
      const tx = connectTo ? connectTo[0] : cx, ty = connectTo ? connectTo[1] : cy;
      const entX = ax + nx * (apOff + 0.15), entY = ay + ny * (apOff + 0.15);
      roads.push({ id: `ap_rd_${uid}`, cityId, kind: 'arterial', name: `${cityName} Airport Pkwy`, pts: [[+tx.toFixed(4), +ty.toFixed(4)], [+entX.toFixed(4), +entY.toFixed(4)]] });
      if (tier === 'intl') {
        roads.push({ id: `ap_rl_${uid}`, cityId, kind: 'metro', name: `${cityName} Airport Express`, pts: [[+tx.toFixed(4), +ty.toFixed(4)], [+entX.toFixed(4), +entY.toFixed(4)]] });
      }
    }

    return { parks, roads, districts, infra, ax, ay };
  }

  function generateTrainStation(opts) {
    const {
      cx, cy, cityId = null, cityName = 'Vennsa', tier = 'main',
      angle = 0, seed = 101
    } = opts;
    const ux = Math.cos(angle), uy = Math.sin(angle), nx = -uy, ny = ux;
    const uid = `${seed}_${Math.round(cx * 100)}_${Math.round(cy * 100)}`;
    const parks = [], roads = [], infra = [];

    const nTracks = tier === 'railyard' ? 8 : tier === 'main' ? 6 : 3;
    const trLen = tier === 'railyard' ? 0.65 : tier === 'main' ? 0.42 : 0.24;
    const trSp = 0.016;
    for (let t = 0; t < nTracks; t++) {
      const off = (t - (nTracks - 1) * 0.5) * trSp;
      const p0 = [+(cx - ux * trLen + nx * off).toFixed(4), +(cy - uy * trLen + ny * off).toFixed(4)];
      const p1 = [+(cx + ux * trLen + nx * off).toFixed(4), +(cy + uy * trLen + ny * off).toFixed(4)];
      const throat0 = [+(cx - ux * (trLen + 0.22)).toFixed(4), +(cy - uy * (trLen + 0.22)).toFixed(4)];
      const throat1 = [+(cx + ux * (trLen + 0.22)).toFixed(4), +(cy + uy * (trLen + 0.22)).toFixed(4)];
      roads.push({ id: `st_tr_${uid}_${t}`, cityId, kind: 'rail', name: `${cityName} Station Track`, pts: [throat0, p0, p1, throat1] });
    }

    if (tier === 'railyard') {
      parks.push({ id: `ry_ap_${uid}`, cityId, kind: 'taxiway', name: `${cityName} Intermodal Yard`, pts: mkRectPts(cx, cy, ux, uy, nx, ny, trLen * 0.9, nTracks * trSp * 0.65) });
      parks.push({ id: `ry_ct_${uid}`, cityId, kind: 'container', name: 'Freight Containers', pts: mkRectPts(cx + nx * 0.11, cy + ny * 0.11, ux, uy, nx, ny, trLen * 0.55, 0.045) });
      parks.push({ id: `ry_sh_${uid}`, cityId, kind: 'terminal', name: 'Freight Depot', color: [0.64, 0.65, 0.67], pts: mkRectPts(cx - nx * 0.11, cy - ny * 0.11, ux, uy, nx, ny, 0.22, 0.032) });
      infra.push({ id: `inf_ry_${uid}`, cityId, kind: 'railyard', name: `${cityName} Freight Yard`, x: +cx.toFixed(3), y: +cy.toFixed(3) });
    } else {
      const shL = tier === 'main' ? 0.20 : 0.11;
      const shW = nTracks * trSp * 0.6 + 0.014;
      parks.push({ id: `st_pl_${uid}`, cityId, kind: 'plaza', name: `${cityName} Station Plaza`, pts: mkRectPts(cx - nx * (shW + 0.04), cy - ny * (shW + 0.04), ux, uy, nx, ny, shL * 1.1, 0.04) });
      parks.push({ id: `st_sh_${uid}`, cityId, kind: 'terminal', name: `${cityName} Train Shed`, color: [0.70, 0.74, 0.78], pts: mkRectPts(cx, cy, ux, uy, nx, ny, shL, shW) });
      const kind = tier === 'main' ? 'station_main' : 'station_local';
      infra.push({ id: `inf_st_${uid}`, cityId, kind, name: tier === 'main' ? `${cityName} Central Station` : `${cityName} Metro`, x: +cx.toFixed(3), y: +cy.toFixed(3) });
    }

    return { parks, roads, infra, sx: cx, sy: cy };
  }

  function generatePort(opts) {
    const {
      cx, cy, radius = 4.6, cityId = null, cityName = 'Vennsa',
      tier = 'port_major', angle = null, land, sdfBil, seed = 101
    } = opts;
    let bx = cx, by = cy, ux = 1, uy = 0;

    if (sdfBil) {
      let bestCoast = null, bd = 1e9;
      for (let a = 0; a < 24; a++) {
        const th = (a / 24) * Math.PI * 2;
        for (let d = 0.2; d < radius + 8; d += 0.35) {
          const tx = cx + Math.cos(th) * d, ty = cy + Math.sin(th) * d;
          if (sdfBil(tx, ty) <= 0.05) { if (d < bd) { bd = d; bestCoast = { x: tx, y: ty, th }; } break; }
        }
      }
      if (!bestCoast) return { parks: [], roads: [], infra: [] };
      bx = bestCoast.x; by = bestCoast.y;
      /* Outward sea normal from SDF gradient */
      const gx = sdfBil(bx + 0.4, by) - sdfBil(bx - 0.4, by);
      const gy = sdfBil(bx, by + 0.4) - sdfBil(bx, by - 0.4);
      const gl = Math.hypot(gx, gy);
      if (gl > 1e-4) { ux = -gx / gl; uy = -gy / gl; }
      else { ux = Math.cos(bestCoast.th); uy = Math.sin(bestCoast.th); }
    } else if (angle != null) {
      ux = Math.cos(angle); uy = Math.sin(angle);
    }

    const nx = -uy, ny = ux;
    const uid = `${seed}_${Math.round(bx * 100)}_${Math.round(by * 100)}`;
    const parks = [], roads = [], infra = [];

    if (tier === 'port_major' || tier === 'naval_base') {
      const nPiers = tier === 'naval_base' ? 4 : 5;
      const qLen = 0.72;
      /* Reclaimed quay apron */
      parks.push({ id: `pt_qy_${uid}`, cityId, kind: 'pier', name: `${cityName} Quay`, pts: mkRectPts(bx - ux * 0.05, by - uy * 0.05, nx, ny, -ux, -uy, qLen, 0.08) });
      /* Breakwaters framing harbor */
      for (const side of [-1, 1]) {
        const bwX = bx + nx * side * (qLen + 0.08) + ux * 0.34;
        const bwY = by + ny * side * (qLen + 0.08) + uy * 0.34;
        const ang2 = Math.atan2(uy, ux) - side * 0.32;
        const bux = Math.cos(ang2), buy = Math.sin(ang2), bnx = -buy, bny = bux;
        parks.push({ id: `pt_bw_${uid}_${side}`, cityId, kind: 'breakwater', name: 'Harbor Breakwater', pts: mkRectPts(bwX, bwY, bux, buy, bnx, bny, 0.38, 0.025) });
      }
      /* Deepwater finger piers */
      for (let p = 0; p < nPiers; p++) {
        const off = (p - (nPiers - 1) * 0.5) * 0.24;
        const pLen = 0.24 + (p % 2 === 0 ? 0.08 : 0);
        parks.push({ id: `pt_pr_${uid}_${p}`, cityId, kind: 'pier', name: `${cityName} Pier ${p + 1}`, pts: mkRectPts(bx + ux * pLen + nx * off, by + uy * pLen + ny * off, ux, uy, nx, ny, pLen, 0.036) });
      }
      if (tier === 'port_major') {
        parks.push({ id: `pt_ct1_${uid}`, cityId, kind: 'container', name: 'Container Terminal A', pts: mkRectPts(bx - ux * 0.20 + nx * 0.28, by - uy * 0.20 + ny * 0.28, nx, ny, -ux, -uy, 0.24, 0.075) });
        parks.push({ id: `pt_ct2_${uid}`, cityId, kind: 'container', name: 'Container Terminal B', pts: mkRectPts(bx - ux * 0.20 - nx * 0.28, by - uy * 0.20 - ny * 0.28, nx, ny, -ux, -uy, 0.24, 0.075) });
      } else {
        parks.push({ id: `pt_hp_${uid}`, cityId, kind: 'taxiway', name: 'Naval Helipad', pts: mkRectPts(bx - ux * 0.22, by - uy * 0.22, nx, ny, -ux, -uy, 0.14, 0.06) });
      }
      const q0 = [+(bx - nx * qLen - ux * 0.12).toFixed(4), +(by - ny * qLen - uy * 0.12).toFixed(4)];
      const q1 = [+(bx + nx * qLen - ux * 0.12).toFixed(4), +(by + ny * qLen - uy * 0.12).toFixed(4)];
      roads.push({ id: `pt_rd_${uid}`, cityId, kind: 'arterial', name: `${cityName} Harbor Blvd`, pts: [q0, q1] });
      roads.push({ id: `pt_rl_${uid}`, cityId, kind: 'rail', name: `${cityName} Port Rail Spur`, pts: [[+cx.toFixed(4), +cy.toFixed(4)], [+(bx - ux * 0.16).toFixed(4), +(by - uy * 0.16).toFixed(4)]] });
      infra.push({
        id: `inf_pt_${uid}`, cityId, kind: tier,
        name: tier === 'naval_base' ? `${cityName} Naval Base` : `${cityName} Port`,
        x: +(bx + ux * 0.15).toFixed(3), y: +(by + uy * 0.15).toFixed(3)
      });
    } else if (tier === 'marina') {
      parks.push({ id: `mr_pl_${uid}`, cityId, kind: 'plaza', name: `${cityName} Waterfront`, pts: mkRectPts(bx - ux * 0.04, by - uy * 0.04, nx, ny, -ux, -uy, 0.34, 0.04) });
      parks.push({ id: `mr_bw_${uid}`, cityId, kind: 'breakwater', name: 'Marina Mole', pts: mkRectPts(bx + ux * 0.28, by + uy * 0.28, nx, ny, -ux, -uy, 0.38, 0.018) });
      for (let p = -2; p <= 2; p++) {
        parks.push({ id: `mr_p_${uid}_${p}`, cityId, kind: 'marina', name: 'Marina Slips', pts: mkRectPts(bx + ux * 0.12 + nx * p * 0.11, by + uy * 0.12 + ny * p * 0.11, ux, uy, nx, ny, 0.12, 0.026) });
      }
      infra.push({ id: `inf_mr_${uid}`, cityId, kind: 'marina', name: `${cityName} Marina`, x: +(bx + ux * 0.10).toFixed(3), y: +(by + uy * 0.10).toFixed(3) });
    } else if (tier === 'ferry_term') {
      parks.push({ id: `ft_pr_${uid}`, cityId, kind: 'pier', name: `${cityName} Ferry Slip`, pts: mkRectPts(bx + ux * 0.14, by + uy * 0.14, ux, uy, nx, ny, 0.16, 0.042) });
      parks.push({ id: `ft_tm_${uid}`, cityId, kind: 'terminal', name: `${cityName} Ferry Terminal`, color: [0.74, 0.78, 0.80], pts: mkRectPts(bx - ux * 0.05, by - uy * 0.05, nx, ny, -ux, -uy, 0.10, 0.032) });
      roads.push({ id: `ft_rd_${uid}`, cityId, kind: 'collector', name: 'Ferry Terminal Rd', pts: [[+cx.toFixed(4), +cy.toFixed(4)], [+(bx - ux * 0.06).toFixed(4), +(by - uy * 0.06).toFixed(4)]] });
      infra.push({ id: `inf_ft_${uid}`, cityId, kind: 'ferry_term', name: `${cityName} Ferry Terminal`, x: +(bx + ux * 0.05).toFixed(3), y: +(by + uy * 0.05).toFixed(3) });
    }

    return { parks, roads, infra, px: bx, py: by };
  }

  function generateDam(opts) {
    const { cx, cy, angle = 0, rivers = [], seed = 101 } = opts;
    let dx = Math.cos(angle), dy = Math.sin(angle), bx = cx, by = cy, bestD = 3.5;
    for (const rv of rivers) {
      if (rv.kind !== 'river' || !rv.pts) continue;
      for (let i = 1; i < rv.pts.length; i++) {
        const ax = rv.pts[i - 1][0], ay = rv.pts[i - 1][1], ex = rv.pts[i][0], ey = rv.pts[i][1];
        const d = Math.hypot((ax + ex) * 0.5 - cx, (ay + ey) * 0.5 - cy);
        if (d < bestD) {
          bestD = d; bx = (ax + ex) * 0.5; by = (ay + ey) * 0.5;
          const l = Math.hypot(ex - ax, ey - ay) || 1;
          dx = (ex - ax) / l; dy = (ey - ay) / l;
        }
      }
    }
    const nx = -dy, ny = dx;
    const uid = `${seed}_${Math.round(bx * 100)}_${Math.round(by * 100)}`;
    const parks = [
      { id: `dm_w_${uid}`, kind: 'dam', name: 'Hydroelectric Dam', pts: mkRectPts(bx, by, nx, ny, -dx, -dy, 0.42, 0.035) },
      { id: `dm_p_${uid}`, kind: 'terminal', name: 'Powerhouse', color: [0.68, 0.70, 0.72], pts: mkRectPts(bx + nx * 0.25 + dx * 0.06, by + ny * 0.25 + dy * 0.06, nx, ny, -dx, -dy, 0.08, 0.03) }
    ];
    const infra = [{ id: `inf_dm_${uid}`, kind: 'dam', name: 'Hydro Dam', x: +bx.toFixed(3), y: +by.toFixed(3) }];
    return { parks, roads: [], infra };
  }

  function generateLighthouse(opts) {
    const { cx, cy, sdfBil, seed = 101 } = opts;
    let lx = cx, ly = cy;
    if (sdfBil) {
      let bd = 1e9;
      for (let a = 0; a < 16; a++) {
        const th = (a / 16) * Math.PI * 2;
        for (let d = 0.1; d < 4; d += 0.25) {
          const tx = cx + Math.cos(th) * d, ty = cy + Math.sin(th) * d;
          if (sdfBil(tx, ty) <= 0.25) { if (d < bd) { bd = d; lx = tx; ly = ty; } break; }
        }
      }
    }
    const uid = `${seed}_${Math.round(lx * 100)}_${Math.round(ly * 100)}`;
    const parks = [{ id: `lh_b_${uid}`, kind: 'plaza', name: 'Lighthouse Point', pts: mkRectPts(lx, ly, 1, 0, 0, 1, 0.05, 0.05) }];
    const infra = [{ id: `inf_lh_${uid}`, kind: 'lighthouse', name: 'Lighthouse', x: +lx.toFixed(3), y: +ly.toFixed(3) }];
    return { parks, roads: [], infra };
  }

  function clipPolyBox(poly, x0, y0, x1, y1) {
    const clipEdge = (pts, inside, intersect) => {
      if (!pts.length) return [];
      const out = [];
      let prev = pts[pts.length - 1], prevIn = inside(prev);
      for (const cur of pts) {
        const curIn = inside(cur);
        if (curIn) {
          if (!prevIn) out.push(intersect(prev, cur));
          out.push(cur);
        } else if (prevIn) {
          out.push(intersect(prev, cur));
        }
        prev = cur; prevIn = curIn;
      }
      return out;
    };
    let p = poly;
    p = clipEdge(p, q => q[0] >= x0, (a, b) => [x0, a[1] + (b[1] - a[1]) * (x0 - a[0]) / ((b[0] - a[0]) || 1e-9)]);
    p = clipEdge(p, q => q[0] <= x1, (a, b) => [x1, a[1] + (b[1] - a[1]) * (x1 - a[0]) / ((b[0] - a[0]) || 1e-9)]);
    p = clipEdge(p, q => q[1] >= y0, (a, b) => [a[0] + (b[0] - a[0]) * (y0 - a[1]) / ((b[1] - a[1]) || 1e-9), y0]);
    p = clipEdge(p, q => q[1] <= y1, (a, b) => [a[0] + (b[0] - a[0]) * (y1 - a[1]) / ((b[1] - a[1]) || 1e-9), y1]);
    return p;
  }

  function clipHalfPlane(poly, ax, ay, bx, by) {
    /* Keep points on side closer to A than B: dot(p - mid, b - a) <= 0 */
    const mx = (ax + bx) * 0.5, my = (ay + by) * 0.5;
    const dx = bx - ax, dy = by - ay;
    const inside = p => (p[0] - mx) * dx + (p[1] - my) * dy <= 0;
    const intersect = (p, q) => {
      const dp = (p[0] - mx) * dx + (p[1] - my) * dy;
      const dq = (q[0] - mx) * dx + (q[1] - my) * dy;
      const t = dp / ((dp - dq) || 1e-9);
      return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
    };
    const out = [];
    if (!poly.length) return out;
    let prev = poly[poly.length - 1], prevIn = inside(prev);
    for (const cur of poly) {
      const curIn = inside(cur);
      if (curIn) {
        if (!prevIn) out.push(intersect(prev, cur));
        out.push(cur);
      } else if (prevIn) out.push(intersect(prev, cur));
      prev = cur; prevIn = curIn;
    }
    return out;
  }

  function generateCity(opts) {
    const preset = CITY_PRESETS[opts.preset] || CITY_PRESETS.us_metro;
    const {
      cx, cy, cityId = null,
      style = preset.style || 'grid',
      size = 'city',
      detail = 'full',
      seed = 101,
      paintTerrain = true,
      includePiers = true,
      includePort = opts.includePiers !== false,
      includeStation = true,
      includeMetro = size === 'city' || size === 'metro' || size === 'megacity',
      includeAirport = false,
      irregularity = preset.irregularity ?? 0.55,
      imperfection = preset.imperfection ?? 0.50,
      density = preset.density ?? 0.72,
      sprawl = preset.sprawl ?? 0.55,
      greenery = preset.greenery ?? 0.38,
      historic = preset.historic ?? 0.25,
      industrial = preset.industrial ?? 0.40,
      sizeScale = preset.sizeScale ?? 1.0,
      windDeg = 270,
      land, sdfBil, elevL, EW, EH, W, H, rivers = [], cityName = 'City'
    } = opts;

    const rng = mulberry32(seed + Math.round(cx * 31 + cy * 17));
    const sizeMap = { hamlet: 0.85, town: 1.6, small: 2.8, city: 4.6, metro: 7.2, megacity: 10.5 };
    const radius = (sizeMap[size] || 4.6) * sizeScale;

    const isLand = (x, y) => x >= 1 && y >= 1 && x < W - 1 && y < H - 1 && (sdfBil ? sdfBil(x, y) > 0.30 : !!land[Math.floor(y) * W + Math.floor(x)]);
    const elevAt = (x, y) => elevL ? elevL[Math.max(0, Math.min(EH - 1, Math.floor(y * 0.5))) * EW + Math.max(0, Math.min(EW - 1, Math.floor(x * 0.5)))] : 128;
    const slopeOk = (x, y) => {
      if (!elevL) return true;
      const e0 = elevAt(x, y);
      return Math.abs(elevAt(x + 2, y) - e0) < 20 && Math.abs(elevAt(x, y + 2) - e0) < 20;
    };

    const nearRivers = [];
    for (const rv of rivers || []) {
      if (rv.kind !== 'river' || !rv.pts || rv.pts.length < 2) continue;
      if (rv.pts.some(p => Math.hypot(p[0] - cx, p[1] - cy) < radius * 1.6)) {
        nearRivers.push({ pts: rv.pts, r2: ((rv.width || 0.9) * 0.72 + 0.10) ** 2, width: rv.width || 0.9 });
      }
    }
    const hitsRiver = (x, y) => {
      for (let i = 0; i < nearRivers.length; i++) {
        const pts = nearRivers[i].pts, r2 = nearRivers[i].r2;
        for (let j = 1; j < pts.length; j++) if (segDistSq(x, y, pts[j - 1][0], pts[j - 1][1], pts[j][0], pts[j][1]) < r2) return true;
      }
      return false;
    };

    /* Organic lobate footprint */
    const nArms = 3 + Math.floor(rng() * 3);
    const armAngles = [];
    for (let i = 0; i < nArms; i++) armAngles.push((i / nArms) * Math.PI * 2 + (rng() - 0.5) * 0.7);
    const armPh1 = rng() * 6.28, armPh2 = rng() * 6.28;
    const greenWedge = rng() * Math.PI * 2;
    const footprintRadius = th => {
      let arm = 0;
      for (const aa of armAngles) {
        const d = Math.abs(Math.atan2(Math.sin(th - aa), Math.cos(th - aa)));
        arm = Math.max(arm, Math.exp(-d * d * 2.4));
      }
      const harm = Math.sin(th * 2 + armPh1) * 0.22 + Math.cos(th * 3 + armPh2) * 0.16;
      const wedge = greenery > 0.45 ? Math.exp(-Math.pow(Math.atan2(Math.sin(th - greenWedge), Math.cos(th - greenWedge)), 2) * 6.0) * (greenery - 0.35) * 0.55 : 0;
      const base = 0.72 + sprawl * 0.22;
      return radius * Math.max(0.38, base + irregularity * (arm * 0.55 + harm) - wedge);
    };
    const inFootprint = (x, y) => {
      const dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy);
      if (d > radius * 1.45) return false;
      const th = Math.atan2(dy, dx);
      const n = (Math.sin(x * 1.7 + y * 1.3 + seed) * 0.08 + Math.cos(x * 0.8 - y * 1.9) * 0.06) * irregularity * radius;
      return d <= footprintRadius(th) + n;
    };

    const footprintPts = [];
    for (let k = 0; k < 40; k++) {
      const th = (k / 40) * Math.PI * 2;
      const r = footprintRadius(th);
      let fx = cx + Math.cos(th) * r, fy = cy + Math.sin(th) * r;
      if (!isLand(fx, fy)) {
        for (let f = 0.9; f >= 0.15; f -= 0.12) {
          const tx = cx + Math.cos(th) * r * f, ty = cy + Math.sin(th) * r * f;
          if (isLand(tx, ty)) { fx = tx; fy = ty; break; }
        }
      }
      footprintPts.push([+fx.toFixed(4), +fy.toFixed(4)]);
    }

    const roads = [], parks = [], districts = [], infra = [];
    let rid = 1;

    /* Partition city into Voronoi-clipped named districts */
    const seeds = [];
    const ang0 = (rng() - 0.5) * (0.25 + imperfection * 0.65);
    const addSeed = (sx, sy, zone, name, rotAng) => {
      if (isLand(sx, sy)) seeds.push({ x: sx, y: sy, zone, name, ang: rotAng });
    };
    addSeed(cx, cy, 'cbd', `${cityName} Downtown`, ang0);
    if (historic > 0.15) {
      const ha = ang0 + (rng() - 0.5) * 1.4;
      addSeed(cx + Math.cos(ha) * radius * 0.28, cy + Math.sin(ha) * radius * 0.28, 'historic', 'Old Quarter', ha);
    }
    if (includeStation) {
      const sa = ang0 + Math.PI * 0.55;
      addSeed(cx + Math.cos(sa) * radius * 0.34, cy + Math.sin(sa) * radius * 0.34, 'transit', 'Station Quarter', ang0);
    }
    if (size === 'city' || size === 'metro' || size === 'megacity') {
      const ca = ang0 - Math.PI * 0.65;
      addSeed(cx + Math.cos(ca) * radius * 0.38, cy + Math.sin(ca) * radius * 0.38, 'civic', 'University & Civic', ang0 + 0.18);
    }
    if (industrial > 0.1) {
      const ia = ang0 + Math.PI * 0.85;
      addSeed(cx + Math.cos(ia) * radius * 0.64, cy + Math.sin(ia) * radius * 0.64, 'industrial', 'Railside Industrial', ang0);
    }
    const midNames = ['Midtown', 'Westbrook', 'Eastgate', 'Northside'];
    const nMid = size === 'hamlet' || size === 'town' ? 1 : size === 'small' ? 2 : 3;
    for (let i = 0; i < nMid; i++) {
      const ma = ang0 + (i / nMid) * Math.PI * 2 + 0.4;
      const dAng = style === 'grid' && rng() > imperfection ? ang0 : ang0 + (rng() - 0.5) * imperfection * 0.9;
      addSeed(cx + Math.cos(ma) * radius * 0.48, cy + Math.sin(ma) * radius * 0.48, style === 'asian' ? 'asian' : 'midrise', midNames[i % midNames.length], dAng);
    }
    const resNames = ['Cedar Heights', 'Oakwood', 'Bayview', 'Meadowbrook', 'Riverside', 'Highland Park'];
    const nRes = size === 'hamlet' ? 0 : size === 'town' ? 2 : size === 'small' ? 3 : 5;
    for (let i = 0; i < nRes; i++) {
      const ra = armAngles[i % armAngles.length] + (rng() - 0.5) * 0.35;
      const rDist = radius * (0.68 + sprawl * 0.18);
      addSeed(cx + Math.cos(ra) * rDist, cy + Math.sin(ra) * rDist, 'residential', resNames[i % resNames.length], ang0 + (rng() - 0.5) * 1.2);
    }

    const bbox = [cx - radius * 1.45, cy - radius * 1.45, cx + radius * 1.45, cy + radius * 1.45];
    for (let i = 0; i < seeds.length; i++) {
      let poly = footprintPts.slice();
      for (let j = 0; j < seeds.length; j++) {
        if (i === j) continue;
        poly = clipHalfPlane(poly, seeds[i].x, seeds[i].y, seeds[j].x, seeds[j].y);
        if (poly.length < 3) break;
      }
      poly = clipPolyBox(poly, bbox[0], bbox[1], bbox[2], bbox[3]);
      if (poly.length >= 3) {
        districts.push({
          id: `dist_${seed}_${cityId || 'c'}_${i}`,
          cityId, name: seeds[i].name, zone: seeds[i].zone, style: seeds[i].zone,
          ang: seeds[i].ang,
          pts: poly.map(([x, y]) => [+x.toFixed(4), +y.toFixed(4)])
        });
      }
    }

    const mkName = (kind, i) => {
      if (kind === 'highway') return `${cityName} Beltway`;
      if (style === 'european') return EU_NAMES[i % EU_NAMES.length];
      return `${STREET_NAMES_A[Math.floor(rng() * STREET_NAMES_A.length)]} ${STREET_NAMES_B[Math.floor(rng() * STREET_NAMES_B.length)]}`;
    };

    const clipAndAdd = (pts, kind, name, shield = '', clipPoly = null) => {
      let cur = [];
      const allowRiver = (kind === 'highway' || kind === 'arterial' || kind === 'rail' || kind === 'metro');
      for (let i = 0; i < pts.length; i++) {
        const [x, y] = pts[i];
        const ok = isLand(x, y)
          && (!clipPoly || pointInPoly(x, y, clipPoly))
          && (allowRiver || (inFootprint(x, y) && !hitsRiver(x, y) && slopeOk(x, y)));
        if (ok) cur.push([+x.toFixed(4), +y.toFixed(4)]);
        else {
          if (cur.length >= 2) roads.push({ id: `gen_r_${seed}_${rid++}`, cityId, kind, name: name || mkName(kind, rid), shield, pts: cur });
          cur = [];
        }
      }
      if (cur.length >= 2) roads.push({ id: `gen_r_${seed}_${rid++}`, cityId, kind, name: name || mkName(kind, rid), shield, pts: cur });
    };

    const traceStep = (x0, y0, x1, y1, steps, kind, name, jitter = 0, clipPoly = null) => {
      const pts = [];
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        let x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t;
        if (jitter > 0 && i > 0 && i < steps) { x += (rng() - 0.5) * jitter; y += (rng() - 0.5) * jitter; }
        pts.push([x, y]);
      }
      clipAndAdd(pts, kind, name, '', clipPoly);
    };

    /* Generate district-aware street grids with imperfections */
    for (const D of districts) {
      const dPts = D.pts;
      let dx0 = 1e9, dy0 = 1e9, dx1 = -1e9, dy1 = -1e9, dcx = 0, dcy = 0;
      for (const p of dPts) {
        if (p[0] < dx0) dx0 = p[0]; if (p[0] > dx1) dx1 = p[0];
        if (p[1] < dy0) dy0 = p[1]; if (p[1] > dy1) dy1 = p[1];
        dcx += p[0]; dcy += p[1];
      }
      dcx /= dPts.length; dcy /= dPts.length;
      const dRad = Math.max(Math.hypot(dx1 - dx0, dy1 - dy0) * 0.55, 0.5);
      const ca = Math.cos(D.ang || 0), sa = Math.sin(D.ang || 0);
      const drot = (lx, ly) => [dcx + lx * ca - ly * sa, dcy + lx * sa + ly * ca];

      if (D.zone === 'historic') {
        /* Medieval organic / radial lanes */
        const nL = detail === 'major' ? 4 : Math.max(6, Math.round(dRad * 6));
        for (let l = 0; l < nL; l++) {
          const th = (l / nL) * Math.PI * 2 + (rng() - 0.5) * 0.4;
          const r0 = dRad * rng() * 0.35, len = dRad * (0.45 + rng() * 0.45);
          traceStep(dcx + Math.cos(th) * r0, dcy + Math.sin(th) * r0, dcx + Math.cos(th) * (r0 + len), dcy + Math.sin(th) * (r0 + len), 6, l % 3 === 0 ? 'arterial' : 'local', null, 0.035, dPts);
        }
        const rb = [];
        for (let k = 0; k <= 12; k++) { const th = (k / 12) * Math.PI * 2; rb.push([dcx + Math.cos(th) * 0.16, dcy + Math.sin(th) * 0.16]); }
        clipAndAdd(rb, 'collector', `${D.name} Sq`, '', dPts);
      } else if (D.zone === 'residential') {
        /* Curvilinear collector loops + tilted subdivision cul-de-sacs */
        const loopPts = [];
        const lr = dRad * 0.48;
        for (let k = 0; k <= 14; k++) {
          const th = (k / 14) * Math.PI * 2;
          const wob = 1 + 0.18 * Math.sin(th * 2 + seed + dcx);
          loopPts.push([dcx + Math.cos(th) * lr * wob, dcy + Math.sin(th) * lr * wob]);
        }
        clipAndAdd(loopPts, 'collector', `${D.name} Loop`, '', dPts);
        if (detail === 'full') {
          const sp = 0.24, nL = Math.max(2, Math.floor(dRad / sp));
          for (let i = -nL; i <= nL; i++) {
            const off = i * sp;
            const [x0, y0] = drot(-dRad, off), [x1, y1] = drot(dRad, off);
            traceStep(x0, y0, x1, y1, 8, 'local', null, 0.02 * imperfection, dPts);
            if (i % 2 === 0) {
              const [vx0, vy0] = drot(off, -dRad), [vx1, vy1] = drot(off, dRad);
              traceStep(vx0, vy0, vx1, vy1, 8, 'local', null, 0.015 * imperfection, dPts);
            }
          }
        }
      } else {
        /* CBD, Midrise, Asian, Industrial, Civic, Transit: crisp rotated block grid */
        const sp = D.zone === 'cbd' ? 0.16 : D.zone === 'industrial' ? 0.28 : D.zone === 'asian' ? 0.22 : 0.20;
        const majorEvery = D.zone === 'cbd' ? 3 : 4;
        const nL = Math.max(2, Math.floor(dRad / sp));
        for (let i = -nL; i <= nL; i++) {
          const isArt = Math.abs(i) % majorEvery === 0;
          if (detail === 'major' && !isArt) continue;
          const off = i * sp;
          const [x0, y0] = drot(-dRad, off), [x1, y1] = drot(dRad, off);
          traceStep(x0, y0, x1, y1, 8, isArt ? 'arterial' : 'local', null, 0, dPts);
          const [vx0, vy0] = drot(off, -dRad), [vx1, vy1] = drot(off, dRad);
          traceStep(vx0, vy0, vx1, vy1, 8, isArt ? 'arterial' : 'local', null, 0, dPts);
        }
      }
    }

    /* Historic diagonal avenue(s) cutting across American Grid / Radial */
    if ((style === 'grid' || style === 'radial') && imperfection > 0.25) {
      const nDiag = style === 'radial' ? 4 : (imperfection > 0.6 ? 2 : 1);
      for (let d = 0; d < nDiag; d++) {
        const dAng = ang0 + (d + 0.5) * (Math.PI / nDiag) + 0.35;
        traceStep(cx - Math.cos(dAng) * radius * 0.9, cy - Math.sin(dAng) * radius * 0.9, cx + Math.cos(dAng) * radius * 0.9, cy + Math.sin(dAng) * radius * 0.9, 12, 'arterial', `${cityName} Broadway`);
      }
    }

    /* Irregular organic ring boulevard / beltway following the city outline */
    if (radius > 1.8) {
      const ringPts = footprintPts.map(([x, y]) => [cx + (x - cx) * 0.78, cy + (y - cy) * 0.78]);
      ringPts.push(ringPts[0]);
      clipAndAdd(ringPts, size === 'metro' || size === 'megacity' ? 'highway' : 'arterial', `${cityName} Beltway`, `V-${Math.floor(rng() * 90 + 10)}`);
    }

    /* Central Park (irregular polygon) */
    const pkAng = ang0 + 0.2;
    const pCa = Math.cos(pkAng), pSa = Math.sin(pkAng);
    const pkHalf = Math.min(0.45, radius * 0.08 * (0.6 + greenery));
    const pk = [
      [+(cx + (-pkHalf * pCa - pkHalf * 0.7 * pSa)).toFixed(4), +(cy + (-pkHalf * pSa + pkHalf * 0.7 * pCa)).toFixed(4)],
      [+(cx + ( pkHalf * pCa - pkHalf * 0.7 * pSa)).toFixed(4), +(cy + ( pkHalf * pSa + pkHalf * 0.7 * pCa)).toFixed(4)],
      [+(cx + ( pkHalf * pCa + pkHalf * 0.7 * pSa)).toFixed(4), +(cy + ( pkHalf * pSa - pkHalf * 0.7 * pCa)).toFixed(4)],
      [+(cx + (-pkHalf * pCa + pkHalf * 0.7 * pSa)).toFixed(4), +(cy + (-pkHalf * pSa - pkHalf * 0.7 * pCa)).toFixed(4)]
    ];
    if (pk.every(([x, y]) => isLand(x, y))) {
      parks.push({ id: `gen_pk_${seed}_${rid++}`, cityId, kind: 'park', name: `${cityName} Central Park`, pts: pk });
    }

    /* Riverfront embankments */
    for (const rv of nearRivers) {
      const off = rv.width * 0.65 + 0.18;
      for (const side of [-1, 1]) {
        const qPts = [];
        for (let i = 0; i < rv.pts.length; i++) {
          const p = rv.pts[i], a = rv.pts[Math.max(0, i - 1)], b = rv.pts[Math.min(rv.pts.length - 1, i + 1)];
          const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
          const qx = p[0] + (-dy / l) * off * side, qy = p[1] + (dx / l) * off * side;
          if (Math.hypot(qx - cx, qy - cy) < radius * 1.1 && isLand(qx, qy)) qPts.push([+qx.toFixed(4), +qy.toFixed(4)]);
        }
        if (qPts.length >= 2) roads.push({ id: `gen_r_${seed}_${rid++}`, cityId, kind: 'collector', name: `${cityName} River Quay`, pts: qPts });
      }
    }

    /* Train Station + Urban Metro */
    if (includeStation && size !== 'hamlet') {
      const stSeed = seeds.find(s => s.zone === 'transit') || { x: cx + radius * 0.25, y: cy + radius * 0.18 };
      const st = generateTrainStation({ cx: stSeed.x, cy: stSeed.y, cityId, cityName, tier: (size === 'town' ? 'local' : 'main'), angle: ang0, seed });
      parks.push(...st.parks); roads.push(...st.roads); infra.push(...st.infra);
    }
    if (includeMetro && radius >= 4.0) {
      const mLines = size === 'megacity' ? 3 : 2;
      for (let ml = 0; ml < mLines; ml++) {
        const ma = ang0 + (ml / mLines) * Math.PI;
        const mPts = [];
        for (let s = -4; s <= 4; s++) {
          const t = s / 4;
          const mx = cx + Math.cos(ma) * radius * 0.72 * t + Math.sin(s) * 0.08;
          const my = cy + Math.sin(ma) * radius * 0.72 * t - Math.sin(s) * 0.08;
          if (isLand(mx, my)) mPts.push([+mx.toFixed(4), +my.toFixed(4)]);
          if (s === -2 || s === 2) {
            infra.push({ id: `inf_m_${seed}_${rid++}`, cityId, kind: 'station_local', name: `${cityName} Metro`, x: +mx.toFixed(3), y: +my.toFixed(3) });
          }
        }
        if (mPts.length >= 2) roads.push({ id: `gen_m_${seed}_${rid++}`, cityId, kind: 'metro', name: `${cityName} Line ${ml + 1}`, pts: mPts });
      }
    }

    /* Coastal Port / Marina */
    if (includePort && sdfBil && sdfBil(cx, cy) < radius + 3.5) {
      const pTier = (size === 'city' || size === 'metro' || size === 'megacity') ? 'port_major' : 'marina';
      const pt = generatePort({ cx, cy, radius, cityId, cityName, tier: pTier, land, sdfBil, seed });
      parks.push(...pt.parks); roads.push(...pt.roads); infra.push(...pt.infra);
    }

    /* Airport */
    if (includeAirport) {
      const apTier = (size === 'metro' || size === 'megacity' || size === 'city') ? 'intl' : 'reg';
      const ap = generateAirport({ cx, cy, radius, cityId, cityName, tier: apTier, windDeg, connectTo: [cx, cy], land, sdfBil, elevL, EW, EH, W, H, seed, findSite: true });
      parks.push(...ap.parks); roads.push(...ap.roads); districts.push(...ap.districts); infra.push(...ap.infra);
    }

    const urbanStyleId = style === 'european' ? 2 : style === 'asian' ? 3 : style === 'coastal' ? 4 : style === 'industrial' ? 5 : 1;
    return { roads, parks, districts, infra, radius, footprintPts, urbanStyleId, paintTerrain };
  }

  function generateIntercityNetwork(opts) {
    const { cities, infra = [], mode = 'highway', land, elevL, EW, EH, W, H, HX, HY, seed = 42 } = opts;
    if (!cities || cities.length < 2) return [];
    const inH = (x, y) => x < HX && y >= HY;
    const CW = Math.ceil(W / 4), CH = Math.ceil(H / 4);

    const isFerry = mode === 'ferry';
    const isHsr = mode === 'hsr';
    const isRail = mode === 'rail' || isHsr;

    const costAt = (gx, gy) => {
      const x = Math.min(W - 1, gx * 4 + 2), y = Math.min(H - 1, gy * 4 + 2);
      const isL = !!land[y * W + x];
      if (isFerry) return isL ? 90 : 1;
      if (!isL) return isHsr ? 18 : 45;
      if (!elevL) return 1;
      const ex = Math.min(EW - 1, gx * 2), ey = Math.min(EH - 1, gy * 2), e = elevL[ey * EW + ex];
      const ex1 = Math.min(EW - 1, ex + 1), ey1 = Math.min(EH - 1, ey + 1);
      const sl = Math.abs(elevL[ey * EW + ex1] - e) + Math.abs(elevL[ey1 * EW + ex] - e);
      return 1 + sl * (isRail ? 0.85 : 0.45) + Math.max(0, e - 140) * (isRail ? 0.14 : 0.08);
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
      while (heap.length && iter++ < 48000) {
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
      return sm.map(([x, y]) => [+x.toFixed(4), +y.toFixed(4)]);
    };

    const stationFor = c => {
      const st = infra.find(f => f.cityId === c.id && (f.kind === 'station_main' || f.kind === 'station_local'));
      return st ? { x: st.x, y: st.y, name: c.name } : c;
    };
    const portFor = c => {
      const pt = infra.find(f => f.cityId === c.id && (f.kind === 'port_major' || f.kind === 'ferry_term' || f.kind === 'marina'));
      return pt ? { x: pt.x, y: pt.y, name: c.name } : c;
    };

    const out = []; let num = 1;
    if (isFerry) {
      const ports = cities.filter(c => c.kind === 'port' || infra.some(f => f.cityId === c.id && (f.kind === 'port_major' || f.kind === 'ferry_term')));
      const list = ports.length >= 2 ? ports : cities;
      const n = list.length;
      if (n < 2) return [];
      const inMst = new Uint8Array(n); inMst[0] = 1; const edges = [];
      for (let step = 1; step < n; step++) {
        let ba = -1, bb = -1, bd = 1e9;
        for (let i = 0; i < n; i++) if (inMst[i]) for (let j = 0; j < n; j++) if (!inMst[j]) { const d = Math.hypot(list[i].x - list[j].x, list[i].y - list[j].y); if (d < bd) { bd = d; ba = i; bb = j; } }
        if (ba >= 0) { inMst[bb] = 1; edges.push([ba, bb]); }
      }
      for (const [ia, ib] of edges) {
        const pts = routeAStar(portFor(list[ia]), portFor(list[ib]));
        out.push({ id: `net_f_${seed}_${num}`, kind: 'ferry', name: `${list[ia].name}–${list[ib].name} Ferry`, shield: '', pts });
        num++;
      }
      return out;
    }

    const baseCities = isHsr ? cities.filter(c => c.kind === 'capital' || c.kind === 'city' || c.kind === 'port') : cities;
    const useCities = baseCities.length >= 2 ? baseCities : cities;
    const groups = [useCities.filter(c => !inH(c.x, c.y)), useCities.filter(c => inH(c.x, c.y))];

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
        const aNode = isRail ? stationFor(grp[ia]) : grp[ia];
        const bNode = isRail ? stationFor(grp[ib]) : grp[ib];
        const pts = routeAStar(aNode, bNode);
        if (mode === 'highway' || mode === 'both') out.push({ id: `net_h_${seed}_${num}`, kind: 'highway', name: `${grp[ia].name}–${grp[ib].name} Hwy`, shield: `V-${num}`, pts });
        if (mode === 'rail' || mode === 'both') out.push({ id: `net_r_${seed}_${num}`, kind: 'rail', name: `${grp[ia].name}–${grp[ib].name} Rail`, shield: '', pts });
        if (mode === 'hsr') out.push({ id: `net_hsr_${seed}_${num}`, kind: 'hsr', name: `${grp[ia].name}–${grp[ib].name} HSR`, shield: `HSR-${num}`, pts });
        num++;
      }
    }
    return out;
  }

  global.VMStreets = {
    ROAD_CLASSES,
    DISTRICT_ZONES,
    CITY_PRESETS,
    INFRA_TYPES,
    snapToRoads,
    splitPolylineAt,
    buildRoadMesh,
    deriveBuildingsAndParks,
    buildRoadLabels,
    generateAirport,
    generateTrainStation,
    generatePort,
    generateDam,
    generateLighthouse,
    generateCity,
    generateIntercityNetwork
  };
})(window);
