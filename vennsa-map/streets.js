/* Road, Rail & Transit network authoring, planar connected road graph (4-way & T-junctions + BFS pruning),
   GPU mesh building (9-float UV-mapped polygons), 14 architectural building archetypes,
   organic dispersed multi-district city generator with 8 presets & 8 sliders,
   dedicated Airport, Train Station/Railyard, Port/Marina/Ferry/Naval, Mall, Stadium, Industrial Park & Dam generators,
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
    cbd:         { zoneId: 6,  label: 'Downtown / CBD',             density: 0.96 },
    historic:    { zoneId: 2,  label: 'Historic / Old Town',        density: 0.82 },
    midrise:     { zoneId: 1,  label: 'Midtown / Mixed Urban',      density: 0.72 },
    commercial:  { zoneId: 10, label: 'Commercial / Retail & Malls',density: 0.78 },
    asian:       { zoneId: 3,  label: 'High-Density Transit',       density: 0.88 },
    residential: { zoneId: 7,  label: 'Residential / Suburbs',      density: 0.36 },
    industrial:  { zoneId: 5,  label: 'Industrial / Logistics',     density: 0.65 },
    port:        { zoneId: 4,  label: 'Port / Waterfront',          density: 0.70 },
    civic:       { zoneId: 8,  label: 'Civic / Campus',             density: 0.48 },
    transit:     { zoneId: 5,  label: 'Transit / Rail Quarter',     density: 0.72 },
    airport:     { zoneId: 9,  label: 'Airport Complex',            density: 0.25 }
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
    airport_intl:  { label: 'International Airport',      cat: 'air',   icon: 'plane',   minK: 0.4 },
    airport_reg:   { label: 'Regional Airfield',          cat: 'air',   icon: 'plane',   minK: 2.2 },
    airbase:       { label: 'Military Airbase',           cat: 'air',   icon: 'jet',     minK: 0.6 },
    station_main:  { label: 'Central Train Station',      cat: 'rail',  icon: 'train',   minK: 1.2 },
    station_local: { label: 'Metro / Commuter Stop',      cat: 'rail',  icon: 'metro',   minK: 6.5 },
    railyard:      { label: 'Freight Railyard',           cat: 'rail',  icon: 'yard',    minK: 3.5 },
    port_major:    { label: 'Deepwater Container Port',   cat: 'sea',   icon: 'anchor',  minK: 0.8 },
    marina:        { label: 'Yacht Marina',               cat: 'sea',   icon: 'sail',    minK: 4.5 },
    ferry_term:    { label: 'Ferry Terminal',             cat: 'sea',   icon: 'ferry',   minK: 2.0 },
    dam:           { label: 'Hydroelectric Dam',          cat: 'water', icon: 'dam',     minK: 2.2 },
    naval_base:    { label: 'Naval Base / Shipyard',      cat: 'sea',   icon: 'naval',   minK: 0.8 },
    lighthouse:    { label: 'Coastal Lighthouse',         cat: 'sea',   icon: 'light',   minK: 4.0 },
    mall:          { label: 'Shopping Mall Complex',      cat: 'civic', icon: 'mall',    minK: 4.5 },
    stadium:       { label: 'Sports Stadium / Arena',     cat: 'civic', icon: 'stadium', minK: 2.8 },
    ind_park:      { label: 'Logistics / Warehouse Park', cat: 'ind',   icon: 'factory', minK: 4.0 }
  };

  const POLY_KIND_MAP = {
    park: 0, pier: 3, runway: 4, taxiway: 5, terminal: 6,
    breakwater: 7, container: 8, marina: 9, dam: 10, plaza: 11,
    house: 12, skyscraper: 13, warehouse: 14, mall: 15, parking: 16, stadium: 17, silo: 18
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

  /* ---------- 14-Archetype Procedural Building & Landmark Footprint Engine ---------- */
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
        const col = P.color || (P.kind === 'terminal' ? [0.68, 0.71, 0.75] : P.kind === 'mall' ? [0.74, 0.73, 0.71] : P.kind === 'warehouse' ? [0.72, 0.73, 0.75] : P.kind === 'silo' ? [0.82, 0.83, 0.84] : [0.25, 0.42, 0.22]);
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
      const railSegs = [];
      for (const R of roads) {
        if (!R.pts || R.pts.length < 2 || R.kind === 'ferry') continue;
        const rc = ROAD_CLASSES[R.kind] || ROAD_CLASSES.local;
        const rhw = (R.width ? R.width * 0.5 : rc.width * 0.5);
        const isRail = R.kind === 'rail' || R.kind === 'hsr';
        for (let i = 1; i < R.pts.length; i++) {
          const ax = R.pts[i - 1][0], ay = R.pts[i - 1][1], bx = R.pts[i][0], by = R.pts[i][1];
          const si = allSegs.length;
          allSegs.push([ax, ay, bx, by, rhw]);
          if (isRail) railSegs.push([ax, ay, bx, by]);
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
      const markOcc = (cx, cy, r) => {
        const x0 = Math.floor((cx - r) * 55), x1 = Math.floor((cx + r) * 55);
        const y0 = Math.floor((cy - r) * 55), y1 = Math.floor((cy + r) * 55);
        for (let gy = y0; gy <= y1; gy++) for (let gx = x0; gx <= x1; gx++) occ.add(gx * 131072 + gy);
      };
      const isOcc = (cx, cy, r) => {
        const x0 = Math.floor((cx - r) * 55), x1 = Math.floor((cx + r) * 55);
        const y0 = Math.floor((cy - r) * 55), y1 = Math.floor((cy + r) * 55);
        for (let gy = y0; gy <= y1; gy++) for (let gx = x0; gx <= x1; gx++) {
          if (occ.has(gx * 131072 + gy)) return true;
        }
        return false;
      };

      const nearestCity = (x, y) => {
        let best = null, bd = 1e9;
        for (let i = 0; i < cities.length; i++) {
          const c = cities[i], d = Math.hypot(c.x - x, c.y - y);
          if (d < bd) { bd = d; best = c; }
        }
        return { city: best, dist: bd };
      };
      const nearRailCheck = (x, y) => {
        for (let i = 0; i < railSegs.length; i++) {
          const s = railSegs[i];
          if (segDistSq(x, y, s[0], s[1], s[2], s[3]) < 0.09) return true;
        }
        return false;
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

      const pushBoxWithShadow = (cx, cy, ux, uy, nx, ny, hw, hh, shOff, r, g, b, kind) => {
        if (shOff > 0) pushQuad(cx + shOff, cy + shOff, ux, uy, nx, ny, hw, hh, 0, 0, 0, 1, 1);
        pushQuad(cx, cy, ux, uy, nx, ny, hw, hh, r, g, b, 0.96, kind);
      };

      const MAX_BLD = 60000;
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
          if (len < 0.020) continue;
          const ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
          const step = R.kind === 'local' ? 0.022 : 0.030;
          const nSteps = Math.max(1, Math.floor(len / step));
          for (let s = 0; s < nSteps && count < MAX_BLD; s++) {
            const t = (s + 0.5) / nSteps, px = ax + dx * t, py = ay + dy * t;
            const { city, dist } = nearestCity(px, py);
            const cRad = city && city.radius ? city.radius : 4.6;
            const dCore = dist / Math.max(1, cRad);
            let subPeak = 0;
            if (city && city.subCenters) {
              for (let sc = 0; sc < city.subCenters.length; sc++) {
                const sub = city.subCenters[sc];
                const ds = Math.hypot(px - sub[0], py - sub[1]) / Math.max(0.8, cRad * 0.42);
                subPeak = Math.max(subPeak, 0.80 * Math.exp(-ds * ds * 3.8));
              }
            }
            const urbanPeak = Math.max(Math.exp(-dCore * dCore * 5.2), subPeak);
            const zone = zoneAt(px, py, city ? (city.style || 'midrise') : 'midrise');
            if (zone === 'airport') continue;
            const frontArt = (R.kind === 'arterial' || R.kind === 'collector');
            const nearRail = nearRailCheck(px, py);

            for (let side = -1; side <= 1; side += 2) {
              const h1 = hash2(Math.round((px + side * 0.08) * 900), Math.round((py + side * 0.08) * 900));
              const h2 = hash2(Math.round((px - side * 0.11) * 1300), Math.round((py + side * 0.09) * 1300));
              const h3 = hash2(Math.round(px * 1700 + side * 19), Math.round(py * 1700 + s * 7));

              if (zone === 'residential' && h1 < (frontArt ? 0.25 : 0.14)) continue;
              if (zone !== 'residential' && h1 < 0.06) continue;

              /* Determine architectural archetype organically */
              const isInd = zone === 'industrial' || zone === 'transit' || zone === 'port' || (nearRail && h2 < 0.45 && zone !== 'cbd');
              const isComm = zone === 'commercial' || (frontArt && zone !== 'historic' && h2 > 0.56);
              const isCBD = (zone === 'cbd' || urbanPeak > 0.58) && !isInd;
              const isHis = zone === 'historic';
              const isAsian = zone === 'asian';
              const isCivic = zone === 'civic';

              const chk = (cx, cy, rad) => {
                const ix = Math.floor(cx), iy = Math.floor(cy);
                if (ix < 0 || iy < 0 || ix >= W || iy >= H || !land[iy * W + ix]) return false;
                return !isOcc(cx, cy, rad) && clearOfRoadsAndPolys(cx, cy, rad);
              };

              if (isCBD && h2 > 0.22) {
                /* 1. Skyscraper (Podium + Shaft + Crown) */
                const pw = 0.011 + h1 * 0.010, ph = 0.010 + h3 * 0.009;
                const off = rhw + ph + 0.004;
                const cx = px + nx * side * off, cy = py + ny * side * off;
                if (!chk(cx, cy, Math.min(pw, ph) * 0.85)) continue;
                markOcc(cx, cy, Math.max(pw, ph) * 0.72);
                const rr = 0.28 + h3 * 0.24;
                pushBoxWithShadow(cx, cy, ux, uy, nx, ny, pw, ph, 0.007, rr * 0.9, rr * 0.92, rr * 0.96, 2);
                pushBoxWithShadow(cx, cy, ux, uy, nx, ny, pw * 0.72, ph * 0.72, 0.014, rr, rr + 0.02, rr + 0.06, 13);
                if (h1 > 0.55) pushBoxWithShadow(cx, cy, ux, uy, nx, ny, pw * 0.44, ph * 0.44, 0.020, rr + 0.06, rr + 0.08, rr + 0.12, 13);
                count += 3;
              } else if (isInd) {
                /* 2. Industrial Warehouse or Storage Silo Cluster */
                const wh = 0.012 + h1 * 0.012, ww = 0.018 + h3 * 0.018;
                const off = rhw + wh + 0.005;
                const cx = px + nx * side * off, cy = py + ny * side * off;
                if (!chk(cx, cy, Math.min(ww, wh) * 0.85)) continue;
                markOcc(cx, cy, Math.max(ww, wh) * 0.72);
                if (h2 > 0.78) {
                  for (let sk = -1; sk <= 1; sk += 2) {
                    pushBoxWithShadow(cx + ux * sk * 0.008, cy + uy * sk * 0.008, ux, uy, nx, ny, 0.006, 0.006, 0.004, 0.80, 0.81, 0.82, 18);
                  }
                  count += 2;
                } else {
                  const g = 0.66 + h3 * 0.16;
                  pushBoxWithShadow(cx, cy, ux, uy, nx, ny, ww, wh, 0.005, g, g + 0.01, g + 0.02, 14);
                  count++;
                }
              } else if (isComm && h3 > 0.42) {
                /* 3. Commercial Strip Retail / Big-Box behind Surface Parking */
                const rw = 0.014 + h1 * 0.012, rh = 0.008 + h2 * 0.005;
                const parkOff = rhw + 0.006 + 0.003;
                const bldOff = rhw + 0.012 + rh + 0.004;
                const pcx = px + nx * side * parkOff, pcy = py + ny * side * parkOff;
                const cx = px + nx * side * bldOff, cy = py + ny * side * bldOff;
                if (!chk(cx, cy, Math.min(rw, rh) * 0.8)) continue;
                markOcc(cx, cy, Math.max(rw, rh) * 0.68);
                pushQuad(pcx, pcy, ux, uy, nx, ny, rw * 0.95, 0.0055, 0.26, 0.27, 0.29, 0.94, 16);
                pushBoxWithShadow(cx, cy, ux, uy, nx, ny, rw, rh, 0.004, 0.72 + h1 * 0.1, 0.71 + h1 * 0.1, 0.69 + h1 * 0.1, 15);
                count += 2;
              } else if ((isHis || zone === 'midrise' || isAsian || (zone === 'residential' && urbanPeak > 0.25 && h2 > 0.62)) && h2 > 0.30) {
                /* 4. Courtyard / L-Shape / U-Shape Apartment Block or Slab */
                const bw = 0.009 + h1 * 0.008, bh = 0.008 + h3 * 0.007;
                const off = rhw + bh + 0.004;
                const cx = px + nx * side * off, cy = py + ny * side * off;
                if (!chk(cx, cy, Math.min(bw, bh) * 0.85)) continue;
                markOcc(cx, cy, Math.max(bw, bh) * 0.72);
                const rCol = isHis ? [0.67, 0.36, 0.27] : isAsian ? [0.64, 0.67, 0.70] : [0.54 + h3 * 0.16, 0.51 + h3 * 0.14, 0.47 + h3 * 0.12];
                if (h1 > 0.45 && bw > 0.011) {
                  /* U-shaped or L-shaped courtyard apartment */
                  const wing = bh * 0.36;
                  pushBoxWithShadow(cx - nx * side * (bh - wing), cy - ny * side * (bh - wing), ux, uy, nx, ny, bw, wing, 0.005, rCol[0], rCol[1], rCol[2], 2);
                  pushBoxWithShadow(cx - ux * (bw - wing), cy - uy * (bw - wing), ux, uy, nx, ny, wing, bh, 0.005, rCol[0], rCol[1], rCol[2], 2);
                  if (h3 > 0.45) pushBoxWithShadow(cx + ux * (bw - wing), cy + uy * (bw - wing), ux, uy, nx, ny, wing, bh, 0.005, rCol[0], rCol[1], rCol[2], 2);
                  count += 3;
                } else {
                  pushBoxWithShadow(cx, cy, ux, uy, nx, ny, bw, bh, 0.005 + urbanPeak * 0.006, rCol[0], rCol[1], rCol[2], isAsian && h3 > 0.5 ? 13 : 2);
                  count++;
                }
              } else if (isCivic) {
                /* 5. Civic / Campus Hall */
                const bw = 0.013 + h1 * 0.008, bh = 0.008 + h2 * 0.005;
                const off = rhw + bh + 0.006;
                const cx = px + nx * side * off, cy = py + ny * side * off;
                if (!chk(cx, cy, Math.min(bw, bh) * 0.85)) continue;
                markOcc(cx, cy, Math.max(bw, bh) * 0.72);
                pushBoxWithShadow(cx, cy, ux, uy, nx, ny, bw, bh, 0.006, 0.73, 0.70, 0.65, 6);
                count++;
              } else if (zone === 'residential' && urbanPeak > 0.16 && h3 < 0.38) {
                /* 6. Rowhouses / Townhouses (3 attached units) */
                const uw = 0.0038, uh = 0.0055;
                const off = rhw + uh + 0.0035;
                const cx = px + nx * side * off, cy = py + ny * side * off;
                if (!chk(cx, cy, uw * 1.6)) continue;
                markOcc(cx, cy, uw * 2.2);
                for (let u = -1; u <= 1; u++) {
                  const tx = cx + ux * u * (uw * 2.05), ty = cy + uy * u * (uw * 2.05);
                  const sh = 0.44 + ((h1 + u * 0.17 + 1) % 1) * 0.20;
                  pushBoxWithShadow(tx, ty, ux, uy, nx, ny, uw, uh, 0.0025, sh + 0.06, sh, sh - 0.05, 12);
                }
                count += 3;
              } else {
                /* 7. Small Detached Pitched-Roof Single-Family House */
                const hw = 0.0040 + h1 * 0.0020, hh = 0.0046 + h3 * 0.0022;
                const off = rhw + hh + 0.004 + h2 * 0.0025;
                const cx = px + nx * side * off, cy = py + ny * side * off;
                if (!chk(cx, cy, Math.min(hw, hh) * 0.85)) continue;
                markOcc(cx, cy, Math.max(hw, hh) * 0.9);
                const rTone = h2 < 0.25 ? [0.55, 0.37, 0.30] : h2 < 0.50 ? [0.38, 0.39, 0.41] : h2 < 0.75 ? [0.58, 0.52, 0.44] : [0.46, 0.41, 0.36];
                pushBoxWithShadow(cx, cy, ux, uy, nx, ny, hw, hh, 0.0024, rTone[0], rTone[1], rTone[2], 12);
                if (h3 > 0.72) {
                  /* Small attached L-wing garage */
                  pushBoxWithShadow(cx + ux * hw * 0.75 - nx * side * hh * 0.45, cy + uy * hw * 0.75 - ny * side * hh * 0.45, ux, uy, nx, ny, hw * 0.45, hh * 0.45, 0.0018, rTone[0] * 0.92, rTone[1] * 0.92, rTone[2] * 0.92, 12);
                }
                count++;
              }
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

    districts.push({
      id: `ap_dist_${uid}`, cityId, name: `${cityName} Airfield`, zone: 'airport', style: 'airport',
      pts: mkRectPts(ax + nx * 0.14, ay + ny * 0.14, ux, uy, nx, ny, rwL + 0.35, tier === 'intl' ? 0.58 : 0.36)
    });

    parks.push({ id: `ap_rw1_${uid}`, cityId, kind: 'runway', name: `${cityName} Runway 1`, pts: mkRectPts(ax, ay, ux, uy, nx, ny, rwL, rwW) });
    parks.push({ id: `ap_tx1_${uid}`, cityId, kind: 'taxiway', name: 'Parallel Taxiway', pts: mkRectPts(ax + nx * 0.11, ay + ny * 0.11, ux, uy, nx, ny, rwL * 0.92, 0.015) });

    if (tier === 'intl') {
      parks.push({ id: `ap_rw2_${uid}`, cityId, kind: 'runway', name: `${cityName} Runway 2`, pts: mkRectPts(ax + nx * 0.42, ay + ny * 0.42, ux, uy, nx, ny, rwL * 0.85, rwW) });
      for (const s of [-0.7, 0, 0.7]) {
        parks.push({ id: `ap_cx_${uid}_${s}`, cityId, kind: 'taxiway', name: 'Taxiway Link', pts: mkRectPts(ax + ux * rwL * s + nx * 0.21, ay + uy * rwL * s + ny * 0.21, nx, ny, -ux, -uy, 0.21, 0.014) });
      }
    }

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
      tier = 'port_major', angle = null, sdfBil, seed = 101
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
      parks.push({ id: `pt_qy_${uid}`, cityId, kind: 'pier', name: `${cityName} Quay`, pts: mkRectPts(bx - ux * 0.05, by - uy * 0.05, nx, ny, -ux, -uy, qLen, 0.08) });
      for (const side of [-1, 1]) {
        const bwX = bx + nx * side * (qLen + 0.08) + ux * 0.34;
        const bwY = by + ny * side * (qLen + 0.08) + uy * 0.34;
        const ang2 = Math.atan2(uy, ux) - side * 0.32;
        const bux = Math.cos(ang2), buy = Math.sin(ang2), bnx = -buy, bny = bux;
        parks.push({ id: `pt_bw_${uid}_${side}`, cityId, kind: 'breakwater', name: 'Harbor Breakwater', pts: mkRectPts(bwX, bwY, bux, buy, bnx, bny, 0.38, 0.025) });
      }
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

  function generateMall(opts) {
    const { cx, cy, cityId = null, cityName = 'Vennsa', angle = 0, seed = 101 } = opts;
    const ux = Math.cos(angle), uy = Math.sin(angle), nx = -uy, ny = ux;
    const uid = `${seed}_${Math.round(cx * 100)}_${Math.round(cy * 100)}`;
    const parks = [
      { id: `ml_pk_${uid}`, cityId, kind: 'parking', name: 'Mall Parking', pts: mkRectPts(cx, cy, ux, uy, nx, ny, 0.28, 0.20) },
      { id: `ml_b1_${uid}`, cityId, kind: 'mall', name: `${cityName} Galleria`, color: [0.76, 0.75, 0.72], pts: mkRectPts(cx, cy, ux, uy, nx, ny, 0.17, 0.055) },
      { id: `ml_b2_${uid}`, cityId, kind: 'mall', name: 'Anchor Wing', color: [0.72, 0.72, 0.70], pts: mkRectPts(cx + ux * 0.11, cy + uy * 0.11, nx, ny, -ux, -uy, 0.11, 0.045) }
    ];
    const rPts = mkRectPts(cx, cy, ux, uy, nx, ny, 0.30, 0.22);
    rPts.push(rPts[0]);
    const roads = [{ id: `ml_rd_${uid}`, cityId, kind: 'collector', name: `${cityName} Mall Ring`, pts: rPts }];
    const infra = [{ id: `inf_ml_${uid}`, cityId, kind: 'mall', name: `${cityName} Mall`, x: +cx.toFixed(3), y: +cy.toFixed(3) }];
    return { parks, roads, infra };
  }

  function generateStadium(opts) {
    const { cx, cy, cityId = null, cityName = 'Vennsa', angle = 0, seed = 101 } = opts;
    const ux = Math.cos(angle), uy = Math.sin(angle), nx = -uy, ny = ux;
    const uid = `${seed}_${Math.round(cx * 100)}_${Math.round(cy * 100)}`;
    const parks = [
      { id: `sd_pk_${uid}`, cityId, kind: 'parking', name: 'Stadium Parking', pts: mkRectPts(cx, cy, ux, uy, nx, ny, 0.26, 0.20) },
      { id: `sd_pl_${uid}`, cityId, kind: 'plaza', name: 'Stadium Plaza', pts: mkRectPts(cx, cy, ux, uy, nx, ny, 0.16, 0.13) },
      { id: `sd_bw_${uid}`, cityId, kind: 'stadium', name: `${cityName} Stadium`, pts: mkRectPts(cx, cy, ux, uy, nx, ny, 0.13, 0.10) }
    ];
    const rPts = mkRectPts(cx, cy, ux, uy, nx, ny, 0.28, 0.22);
    rPts.push(rPts[0]);
    const roads = [{ id: `sd_rd_${uid}`, cityId, kind: 'collector', name: `${cityName} Stadium Way`, pts: rPts }];
    const infra = [{ id: `inf_sd_${uid}`, cityId, kind: 'stadium', name: `${cityName} Stadium`, x: +cx.toFixed(3), y: +cy.toFixed(3) }];
    return { parks, roads, infra };
  }

  function generateIndustrialPark(opts) {
    const { cx, cy, cityId = null, cityName = 'Vennsa', angle = 0, seed = 101 } = opts;
    const ux = Math.cos(angle), uy = Math.sin(angle), nx = -uy, ny = ux;
    const uid = `${seed}_${Math.round(cx * 100)}_${Math.round(cy * 100)}`;
    const parks = [
      { id: `ip_ap_${uid}`, cityId, kind: 'taxiway', name: 'Logistics Apron', pts: mkRectPts(cx, cy, ux, uy, nx, ny, 0.30, 0.20) },
      { id: `ip_w1_${uid}`, cityId, kind: 'warehouse', name: 'Distribution Hub A', color: [0.74, 0.75, 0.76], pts: mkRectPts(cx - nx * 0.08, cy - ny * 0.08, ux, uy, nx, ny, 0.18, 0.055) },
      { id: `ip_w2_${uid}`, cityId, kind: 'warehouse', name: 'Distribution Hub B', color: [0.70, 0.72, 0.74], pts: mkRectPts(cx + nx * 0.08 - ux * 0.06, cy + ny * 0.08 - uy * 0.06, ux, uy, nx, ny, 0.14, 0.05) }
    ];
    for (let s = 0; s < 4; s++) {
      const sx = cx + ux * 0.17 + nx * ((s - 1.5) * 0.045);
      const sy = cy + uy * 0.17 + ny * ((s - 1.5) * 0.045);
      parks.push({ id: `ip_s_${uid}_${s}`, cityId, kind: 'silo', name: 'Storage Tank', color: [0.83, 0.84, 0.85], pts: mkRectPts(sx, sy, ux, uy, nx, ny, 0.018, 0.018) });
    }
    const roads = [{ id: `ip_rd_${uid}`, cityId, kind: 'collector', name: `${cityName} Freight Pkwy`, pts: [[+(cx - ux * 0.30).toFixed(4), +(cy - uy * 0.30).toFixed(4)], [+(cx + ux * 0.30).toFixed(4), +(cy + uy * 0.30).toFixed(4)]] }];
    const infra = [{ id: `inf_ip_${uid}`, cityId, kind: 'ind_park', name: `${cityName} Logistics Park`, x: +cx.toFixed(3), y: +cy.toFixed(3) }];
    return { parks, roads, infra };
  }

  /* ---------- Connected Planar Street Graph Builder ---------- */
  function createRoadGraph(opts = {}) {
    const CELL = 0.25;
    const nodes = [];
    const edges = [];
    const segHash = new Map();
    const nodeHash = new Map();
    const nKey = (x, y) => `${Math.floor(x / CELL)},${Math.floor(y / CELL)}`;

    const addNode = (x, y) => {
      const idx = nodes.length;
      nodes.push({ x, y, edges: [] });
      const k = nKey(x, y);
      let arr = nodeHash.get(k);
      if (!arr) { arr = []; nodeHash.set(k, arr); }
      arr.push(idx);
      return idx;
    };

    const hashEdge = ei => {
      const E = edges[ei], a = nodes[E.a], b = nodes[E.b];
      const gx0 = Math.floor(Math.min(a.x, b.x) / CELL), gx1 = Math.floor(Math.max(a.x, b.x) / CELL);
      const gy0 = Math.floor(Math.min(a.y, b.y) / CELL), gy1 = Math.floor(Math.max(a.y, b.y) / CELL);
      for (let gy = gy0; gy <= gy1; gy++) for (let gx = gx0; gx <= gx1; gx++) {
        const k = `${gx},${gy}`;
        let arr = segHash.get(k);
        if (!arr) { arr = []; segHash.set(k, arr); }
        arr.push(ei);
      }
    };

    const insertRawEdge = (a, b, kind, name, shield) => {
      if (a === b) return -1;
      for (const ei of nodes[a].edges) {
        const E = edges[ei];
        if (!E.dead && ((E.a === a && E.b === b) || (E.a === b && E.b === a))) {
          const za = (ROAD_CLASSES[E.kind] || ROAD_CLASSES.local).z;
          const zb = (ROAD_CLASSES[kind] || ROAD_CLASSES.local).z;
          if (zb > za) { E.kind = kind; E.name = name || E.name; E.shield = shield || E.shield; }
          return ei;
        }
      }
      const ei = edges.length;
      edges.push({ a, b, kind, name, shield: shield || '', dead: false });
      nodes[a].edges.push(ei);
      nodes[b].edges.push(ei);
      hashEdge(ei);
      return ei;
    };

    const splitEdgeAt = (ei, ni) => {
      const E = edges[ei];
      if (E.dead || E.a === ni || E.b === ni) return;
      E.dead = true;
      insertRawEdge(E.a, ni, E.kind, E.name, E.shield);
      insertRawEdge(ni, E.b, E.kind, E.name, E.shield);
    };

    const nearbyEdges = (x0, y0, x1, y1, pad = 0.08) => {
      const gx0 = Math.floor((Math.min(x0, x1) - pad) / CELL), gx1 = Math.floor((Math.max(x0, x1) + pad) / CELL);
      const gy0 = Math.floor((Math.min(y0, y1) - pad) / CELL), gy1 = Math.floor((Math.max(y0, y1) + pad) / CELL);
      const seen = new Set(), out = [];
      for (let gy = gy0; gy <= gy1; gy++) for (let gx = gx0; gx <= gx1; gx++) {
        const arr = segHash.get(`${gx},${gy}`);
        if (!arr) continue;
        for (const ei of arr) {
          if (seen.has(ei) || edges[ei].dead) continue;
          seen.add(ei); out.push(ei);
        }
      }
      return out;
    };

    const findOrAddNode = (x, y, snapR = 0.032) => {
      const gx = Math.floor(x / CELL), gy = Math.floor(y / CELL);
      let bestN = -1, bestD = snapR;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const arr = nodeHash.get(`${gx + dx},${gy + dy}`);
        if (!arr) continue;
        for (const ni of arr) {
          const d = Math.hypot(nodes[ni].x - x, nodes[ni].y - y);
          if (d < bestD) { bestD = d; bestN = ni; }
        }
      }
      if (bestN >= 0) return { ni: bestN, snapped: true };

      const nearE = nearbyEdges(x, y, x, y, snapR);
      let bestE = -1, bestT = 0, bestED = snapR * 0.85;
      for (const ei of nearE) {
        const E = edges[ei], A = nodes[E.a], B = nodes[E.b];
        const dx = B.x - A.x, dy = B.y - A.y, l2 = dx * dx + dy * dy;
        if (l2 < 1e-8) continue;
        const t = (x - A.x) * dx / l2 + (y - A.y) * dy / l2;
        if (t <= 0.04 || t >= 0.96) continue;
        const px = A.x + t * dx, py = A.y + t * dy;
        const d = Math.hypot(px - x, py - y);
        if (d < bestED) { bestED = d; bestE = ei; bestT = t; }
      }
      if (bestE >= 0) {
        const E = edges[bestE], A = nodes[E.a], B = nodes[E.b];
        const ni = addNode(A.x + (B.x - A.x) * bestT, A.y + (B.y - A.y) * bestT);
        splitEdgeAt(bestE, ni);
        return { ni, snapped: true };
      }
      return { ni: addNode(x, y), snapped: false };
    };

    const addSegment = (x0, y0, x1, y1, kind, name, shield, segOpts = {}) => {
      if (Math.hypot(x1 - x0, y1 - y0) < 0.012) return null;
      const stopAtFirstHit = !!segOpts.stopAtFirstHit;
      const cand = nearbyEdges(x0, y0, x1, y1, 0.04);
      const dx = x1 - x0, dy = y1 - y0;
      const hits = [];
      for (const ei of cand) {
        const E = edges[ei], A = nodes[E.a], B = nodes[E.b];
        const sx = B.x - A.x, sy = B.y - A.y;
        const den = dx * sy - dy * sx;
        if (Math.abs(den) < 1e-8) continue;
        const t = ((A.x - x0) * sy - (A.y - y0) * sx) / den;
        const u = ((A.x - x0) * dy - (A.y - y0) * dx) / den;
        if (t > 0.03 && t < 0.97 && u >= -0.02 && u <= 1.02) {
          hits.push({ t, u, ei, x: x0 + t * dx, y: y0 + t * dy });
        }
      }
      hits.sort((a, b) => a.t - b.t);

      const n0 = findOrAddNode(x0, y0, 0.030).ni;
      if (stopAtFirstHit && hits.length) {
        const h = hits[0];
        const hn = findOrAddNode(h.x, h.y, 0.025).ni;
        if (!edges[h.ei].dead) splitEdgeAt(h.ei, hn);
        insertRawEdge(n0, hn, kind, name, shield);
        return hn;
      }

      let prev = n0;
      for (const h of hits) {
        const hn = findOrAddNode(h.x, h.y, 0.024).ni;
        if (!edges[h.ei].dead) splitEdgeAt(h.ei, hn);
        if (hn !== prev) { insertRawEdge(prev, hn, kind, name, shield); prev = hn; }
      }
      const n1 = findOrAddNode(x1, y1, 0.030).ni;
      if (n1 !== prev) insertRawEdge(prev, n1, kind, name, shield);
      return n1;
    };

    const addPolyline = (pts, kind, name, shield, segOpts = {}) => {
      if (!pts || pts.length < 2) return;
      for (let i = 1; i < pts.length; i++) {
        addSegment(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1], kind, name, shield, segOpts);
      }
    };

    const pruneDisconnected = (rootIndices) => {
      const vis = new Uint8Array(nodes.length);
      const q = [];
      for (const r of rootIndices) {
        if (r >= 0 && r < nodes.length && !vis[r]) { vis[r] = 1; q.push(r); }
      }
      for (let head = 0; head < q.length; head++) {
        const u = q[head];
        for (const ei of nodes[u].edges) {
          const E = edges[ei]; if (E.dead) continue;
          const v = E.a === u ? E.b : E.a;
          if (!vis[v]) { vis[v] = 1; q.push(v); }
        }
      }
      for (const E of edges) {
        if (!E.dead && (!vis[E.a] || !vis[E.b])) E.dead = true;
      }
    };

    const toRoads = (seed, cityId) => {
      const used = new Uint8Array(edges.length);
      const deg = new Int32Array(nodes.length);
      for (let i = 0; i < edges.length; i++) {
        if (edges[i].dead) continue;
        deg[edges[i].a]++; deg[edges[i].b]++;
      }
      const out = [];
      let rid = 1;
      const pushChain = (startEi) => {
        const E0 = edges[startEi];
        used[startEi] = 1;
        const pts = [[+nodes[E0.a].x.toFixed(4), +nodes[E0.a].y.toFixed(4)], [+nodes[E0.b].x.toFixed(4), +nodes[E0.b].y.toFixed(4)]];
        let cur = E0.b;
        while (deg[cur] === 2) {
          let nextEi = -1;
          for (const ei of nodes[cur].edges) {
            if (!edges[ei].dead && !used[ei] && edges[ei].kind === E0.kind) { nextEi = ei; break; }
          }
          if (nextEi < 0) break;
          used[nextEi] = 1;
          const NE = edges[nextEi];
          cur = NE.a === cur ? NE.b : NE.a;
          pts.push([+nodes[cur].x.toFixed(4), +nodes[cur].y.toFixed(4)]);
        }
        out.push({ id: `gen_r_${seed}_${rid++}`, cityId, kind: E0.kind, name: E0.name, shield: E0.shield, pts });
      };
      for (let i = 0; i < edges.length; i++) {
        if (edges[i].dead || used[i]) continue;
        if (deg[edges[i].a] !== 2) pushChain(i);
      }
      for (let i = 0; i < edges.length; i++) {
        if (!edges[i].dead && !used[i]) pushChain(i);
      }
      return out;
    };

    return { nodes, edges, findOrAddNode, addSegment, addPolyline, pruneDisconnected, toRoads };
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
    for (let k = 0; k < 44; k++) {
      const th = (k / 44) * Math.PI * 2;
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

    const extraRoads = [], parks = [], districts = [], infra = [];
    let rid = 1;

    /* ---------- Dispersed Multi-Instance Organic Zones & Sub-Centers ---------- */
    const seeds = [];
    const subCenters = [];
    const ang0 = (rng() - 0.5) * (0.25 + imperfection * 0.65);
    const addSeed = (sx, sy, zone, name, rotAng, weight = 1.0) => {
      if (isLand(sx, sy)) seeds.push({ x: sx, y: sy, zone, name, ang: rotAng, weight });
    };

    addSeed(cx, cy, 'cbd', `${cityName} Downtown`, ang0, 0.85);
    if (historic > 0.15) {
      const ha = ang0 + (rng() - 0.5) * 1.5;
      addSeed(cx + Math.cos(ha) * radius * 0.26, cy + Math.sin(ha) * radius * 0.26, 'historic', 'Old Quarter', ha, 0.9);
    }
    if (includeStation) {
      const sa = ang0 + Math.PI * 0.55;
      addSeed(cx + Math.cos(sa) * radius * 0.34, cy + Math.sin(sa) * radius * 0.34, 'transit', 'Station Quarter', ang0, 0.85);
    }

    /* Secondary business / commercial sub-centers along radial arms */
    const nSub = (size === 'small') ? 1 : (size === 'city') ? 2 : (size === 'metro' || size === 'megacity') ? 3 : 0;
    const subNames = ['Midtown Plaza', 'Westgate Center', 'Northpoint', 'Bayfront Hub'];
    for (let i = 0; i < nSub; i++) {
      const sa = armAngles[i % armAngles.length] + (rng() - 0.5) * 0.25;
      const sr = radius * (0.44 + rng() * 0.18);
      const sx = cx + Math.cos(sa) * sr, sy = cy + Math.sin(sa) * sr;
      if (isLand(sx, sy)) {
        subCenters.push([+sx.toFixed(3), +sy.toFixed(3)]);
        addSeed(sx, sy, 'commercial', subNames[i % subNames.length], ang0 + (rng() - 0.5) * 0.5, 0.92);
      }
    }

    if (size === 'city' || size === 'metro' || size === 'megacity') {
      const ca = ang0 - Math.PI * 0.68;
      addSeed(cx + Math.cos(ca) * radius * 0.38, cy + Math.sin(ca) * radius * 0.38, 'civic', 'University & Civic', ang0 + 0.18, 0.9);
    }

    /* Multiple dispersed Industrial pockets along outskirts/rivers/rail */
    const nInd = industrial > 0.1 ? (industrial > 0.55 && radius > 3.5 ? 2 : 1) : 0;
    const indNames = ['Railside Industrial', 'Eastport Logistics'];
    for (let i = 0; i < nInd; i++) {
      const ia = ang0 + Math.PI * (0.85 + i * 0.65);
      addSeed(cx + Math.cos(ia) * radius * 0.68, cy + Math.sin(ia) * radius * 0.68, 'industrial', indNames[i % indNames.length], ang0 + i * 0.25, 0.95);
    }

    /* Multiple dispersed Midrise / Asian / Commercial neighborhoods */
    const midNames = ['Midtown', 'Westbrook', 'Eastgate', 'Northside', 'Southbank'];
    const nMid = size === 'hamlet' || size === 'town' ? 1 : size === 'small' ? 2 : size === 'city' ? 4 : 5;
    for (let i = 0; i < nMid; i++) {
      const ma = ang0 + (i / nMid) * Math.PI * 2 + 0.35 + (rng() - 0.5) * 0.3;
      const dAng = style === 'grid' && rng() > imperfection ? ang0 : ang0 + (rng() - 0.5) * imperfection * 0.95;
      const z = (i % 3 === 1 && style !== 'asian') ? 'commercial' : (style === 'asian' ? 'asian' : 'midrise');
      addSeed(cx + Math.cos(ma) * radius * (0.38 + rng() * 0.18), cy + Math.sin(ma) * radius * (0.38 + rng() * 0.18), z, midNames[i % midNames.length], dAng, 1.0);
    }

    /* Multiple dispersed Residential suburbs in outer lobes */
    const resNames = ['Cedar Heights', 'Oakwood', 'Bayview', 'Meadowbrook', 'Riverside', 'Highland Park', 'Elmwood', 'Sunnyside'];
    const nRes = size === 'hamlet' ? 0 : size === 'town' ? 2 : size === 'small' ? 3 : size === 'city' ? 6 : 8;
    for (let i = 0; i < nRes; i++) {
      const ra = (i / nRes) * Math.PI * 2 + (rng() - 0.5) * 0.4;
      const rDist = radius * (0.64 + sprawl * 0.20 + (rng() - 0.5) * 0.1);
      addSeed(cx + Math.cos(ra) * rDist, cy + Math.sin(ra) * rDist, 'residential', resNames[i % resNames.length], ang0 + (rng() - 0.5) * 1.25, 1.05);
    }

    /* Organic perturbed-distance polygon extraction (non-square, non-straight boundaries!) */
    const nGrid = 44;
    const gx0 = cx - radius * 1.45, gy0 = cy - radius * 1.45, gStep = (radius * 2.9) / nGrid;
    const ownerGrid = new Int16Array(nGrid * nGrid).fill(-1);
    const orgDist = (x, y, s) => {
      const n = (Math.sin(x * 1.9 + s.x) * 0.5 + Math.cos(y * 1.7 - s.y) * 0.5) * (0.16 + irregularity * 0.18) * radius;
      return (Math.hypot(x - s.x, y - s.y) + n) / (s.weight || 1.0);
    };
    for (let gy = 0; gy < nGrid; gy++) for (let gx = 0; gx < nGrid; gx++) {
      const x = gx0 + (gx + 0.5) * gStep, y = gy0 + (gy + 0.5) * gStep;
      if (!inFootprint(x, y) || !isLand(x, y)) continue;
      let bi = -1, bd = 1e9;
      for (let s = 0; s < seeds.length; s++) {
        const d = orgDist(x, y, seeds[s]);
        if (d < bd) { bd = d; bi = s; }
      }
      ownerGrid[gy * nGrid + gx] = bi;
    }

    for (let s = 0; s < seeds.length; s++) {
      const pts = [];
      let sx = 0, sy = 0, scnt = 0;
      for (let gy = 0; gy < nGrid; gy++) for (let gx = 0; gx < nGrid; gx++) {
        if (ownerGrid[gy * nGrid + gx] === s) { sx += gx0 + (gx + 0.5) * gStep; sy += gy0 + (gy + 0.5) * gStep; scnt++; }
      }
      if (scnt < 2) continue;
      const ocx = sx / scnt, ocy = sy / scnt;
      const nRays = 24;
      for (let k = 0; k < nRays; k++) {
        const th = (k / nRays) * Math.PI * 2;
        const ux = Math.cos(th), uy = Math.sin(th);
        let bestR = gStep * 0.6;
        for (let r = gStep * 0.5; r <= radius * 1.5; r += gStep * 0.45) {
          const px = ocx + ux * r, py = ocy + uy * r;
          const gx = Math.floor((px - gx0) / gStep), gy = Math.floor((py - gy0) / gStep);
          if (gx < 0 || gy < 0 || gx >= nGrid || gy >= nGrid || ownerGrid[gy * nGrid + gx] !== s) break;
          bestR = r;
        }
        pts.push([+(ocx + ux * bestR).toFixed(4), +(ocy + uy * bestR).toFixed(4)]);
      }
      if (pts.length >= 3) {
        districts.push({
          id: `dist_${seed}_${cityId || 'c'}_${s}`,
          cityId, name: seeds[s].name, zone: seeds[s].zone, style: seeds[s].zone,
          ang: seeds[s].ang,
          pts
        });
      }
    }

    /* ---------- Build Connected Street Network on Planar Graph ---------- */
    const graph = createRoadGraph();
    const mkName = (kind, i) => {
      if (kind === 'highway') return `${cityName} Beltway`;
      if (style === 'european') return EU_NAMES[i % EU_NAMES.length];
      return `${STREET_NAMES_A[Math.floor(rng() * STREET_NAMES_A.length)]} ${STREET_NAMES_B[Math.floor(rng() * STREET_NAMES_B.length)]}`;
    };

    const traceRoad = (pts, kind, name, shield = '', segOpts = {}) => {
      let cur = [];
      const allowRiver = (kind === 'highway' || kind === 'arterial' || kind === 'rail' || kind === 'metro');
      for (let i = 0; i < pts.length; i++) {
        const [x, y] = pts[i];
        const ok = isLand(x, y) && (allowRiver || (inFootprint(x, y) && !hitsRiver(x, y) && slopeOk(x, y)));
        if (ok) cur.push([x, y]);
        else {
          if (cur.length >= 2) graph.addPolyline(cur, kind, name || mkName(kind, rid++), shield, segOpts);
          cur = [];
        }
      }
      if (cur.length >= 2) graph.addPolyline(cur, kind, name || mkName(kind, rid++), shield, segOpts);
    };

    const rootNode = graph.findOrAddNode(cx, cy, 0.03).ni;
    const rootNodes = [rootNode];

    /* Step A: Connected Backbone (Radials through SubCenters + Concentric Organic Rings + Waterfront Quays) */
    const nRad = size === 'hamlet' ? 4 : size === 'town' ? 5 : 7;
    const radAngles = [];
    for (let i = 0; i < nRad; i++) radAngles.push(ang0 + (i / nRad) * Math.PI * 2 + (rng() - 0.5) * 0.22);
    for (const sc of subCenters) radAngles.push(Math.atan2(sc[1] - cy, sc[0] - cx));

    for (let rIdx = 0; rIdx < radAngles.length; rIdx++) {
      const th = radAngles[rIdx];
      const maxR = footprintRadius(th) * 0.98;
      const pts = [[cx, cy]];
      const steps = 10;
      for (let s = 1; s <= steps; s++) {
        const f = s / steps;
        const curve = Math.sin(f * Math.PI + rIdx) * 0.08 * irregularity;
        pts.push([cx + Math.cos(th + curve) * maxR * f, cy + Math.sin(th + curve) * maxR * f]);
      }
      traceRoad(pts, 'arterial', mkName('arterial', rIdx));
    }

    /* Concentric organic ring roads */
    const ringFracs = size === 'hamlet' ? [] : size === 'town' ? [0.55] : size === 'small' ? [0.38, 0.78] : [0.30, 0.58, 0.84];
    for (let rf = 0; rf < ringFracs.length; rf++) {
      const frac = ringFracs[rf];
      const isBeltway = (rf === ringFracs.length - 1 && (size === 'city' || size === 'metro' || size === 'megacity'));
      const rPts = footprintPts.map(([x, y]) => [cx + (x - cx) * frac, cy + (y - cy) * frac]);
      rPts.push(rPts[0]);
      traceRoad(rPts, isBeltway ? 'highway' : 'arterial', isBeltway ? `${cityName} Beltway` : `${cityName} Ring Rd`, isBeltway ? `V-${Math.floor(rng() * 90 + 10)}` : '');
    }

    /* Riverfront embankment quays connected to nearest arterial */
    for (const rv of nearRivers) {
      const off = rv.width * 0.65 + 0.16;
      for (const side of [-1, 1]) {
        const qPts = [];
        for (let i = 0; i < rv.pts.length; i++) {
          const p = rv.pts[i], a = rv.pts[Math.max(0, i - 1)], b = rv.pts[Math.min(rv.pts.length - 1, i + 1)];
          const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
          const qx = p[0] + (-dy / l) * off * side, qy = p[1] + (dx / l) * off * side;
          if (Math.hypot(qx - cx, qy - cy) < radius * 1.1 && isLand(qx, qy)) qPts.push([qx, qy]);
        }
        if (qPts.length >= 2) {
          traceRoad(qPts, 'collector', `${cityName} River Quay`);
          rootNodes.push(graph.findOrAddNode(qPts[0][0], qPts[0][1], 0.05).ni);
        }
      }
    }

    /* Step B: Connected District Neighborhood Grids (snapping cleanly into bounding arterials/rings!) */
    for (const D of districts) {
      const dPts = D.pts;
      let dx0 = 1e9, dy0 = 1e9, dx1 = -1e9, dy1 = -1e9, dcx = 0, dcy = 0;
      for (const p of dPts) {
        if (p[0] < dx0) dx0 = p[0]; if (p[0] > dx1) dx1 = p[0];
        if (p[1] < dy0) dy0 = p[1]; if (p[1] > dy1) dy1 = p[1];
        dcx += p[0]; dcy += p[1];
      }
      dcx /= dPts.length; dcy /= dPts.length;
      const dRad = Math.max(Math.hypot(dx1 - dx0, dy1 - dy0) * 0.58, 0.55);
      const ca = Math.cos(D.ang || 0), sa = Math.sin(D.ang || 0);
      const drot = (lx, ly) => [dcx + lx * ca - ly * sa, dcy + lx * sa + ly * ca];

      if (D.zone === 'historic') {
        const rb = [];
        for (let k = 0; k <= 12; k++) { const th = (k / 12) * Math.PI * 2; rb.push([dcx + Math.cos(th) * 0.16, dcy + Math.sin(th) * 0.16]); }
        traceRoad(rb, 'collector', `${D.name} Sq`);
        const nL = detail === 'major' ? 4 : Math.max(6, Math.round(dRad * 6));
        for (let l = 0; l < nL; l++) {
          const th = (l / nL) * Math.PI * 2 + (rng() - 0.5) * 0.35;
          const x0 = dcx + Math.cos(th) * 0.16, y0 = dcy + Math.sin(th) * 0.16;
          const x1 = dcx + Math.cos(th) * (dRad * 1.1), y1 = dcy + Math.sin(th) * (dRad * 1.1);
          traceRoad([[x0, y0], [x1, y1]], l % 2 === 0 ? 'collector' : 'local', null, '', { stopAtFirstHit: true });
        }
      } else if (D.zone === 'residential') {
        const lr = dRad * 0.46;
        const loopPts = [];
        for (let k = 0; k <= 14; k++) {
          const th = (k / 14) * Math.PI * 2;
          const wob = 1 + 0.15 * Math.sin(th * 2 + seed + dcx);
          loopPts.push([dcx + Math.cos(th) * lr * wob, dcy + Math.sin(th) * lr * wob]);
        }
        traceRoad(loopPts, 'collector', `${D.name} Loop`);
        /* Connector spoke from loop center to nearest arterial */
        traceRoad([[dcx, dcy], [cx, cy]], 'collector', `${D.name} Ave`, '', { stopAtFirstHit: true });
        if (detail === 'full') {
          const sp = 0.22, nL = Math.max(2, Math.floor(dRad / sp));
          for (let i = -nL; i <= nL; i++) {
            const off = i * sp;
            const [x0, y0] = drot(-dRad * 1.1, off), [x1, y1] = drot(dRad * 1.1, off);
            traceRoad([[x0, y0], [x1, y1]], 'local', null);
            if (i % 2 === 0) {
              const [vx0, vy0] = drot(off, -dRad * 1.1), [vx1, vy1] = drot(off, dRad * 1.1);
              traceRoad([[vx0, vy0], [vx1, vy1]], 'local', null, '', { stopAtFirstHit: i % 4 !== 0 });
            }
          }
        }
      } else {
        const sp = D.zone === 'cbd' ? 0.15 : D.zone === 'industrial' ? 0.28 : D.zone === 'commercial' ? 0.22 : D.zone === 'asian' ? 0.20 : 0.19;
        const majorEvery = D.zone === 'cbd' ? 3 : 4;
        const nL = Math.max(2, Math.floor(dRad / sp));
        for (let i = -nL; i <= nL; i++) {
          const isArt = Math.abs(i) % majorEvery === 0;
          if (detail === 'major' && !isArt) continue;
          const off = i * sp;
          const [x0, y0] = drot(-dRad * 1.1, off), [x1, y1] = drot(dRad * 1.1, off);
          traceRoad([[x0, y0], [x1, y1]], isArt ? 'collector' : 'local', null);
          const [vx0, vy0] = drot(off, -dRad * 1.1), [vx1, vy1] = drot(off, dRad * 1.1);
          traceRoad([[vx0, vy0], [vx1, vy1]], isArt ? 'collector' : 'local', null);
        }
      }
    }

    /* Step C: BFS Connectivity Guarantee — prune any isolated floating stubs */
    graph.pruneDisconnected(rootNodes);
    const roads = graph.toRoads(seed, cityId);

    /* ---------- Dispersed Parks & Greenbelts ---------- */
    const nParks = size === 'hamlet' ? 1 : Math.max(2, Math.round(2 + greenery * 4));
    for (let p = 0; p < nParks; p++) {
      const pa = ang0 + (p / nParks) * Math.PI * 2 + 0.25;
      const pr = p === 0 ? 0.08 : radius * (0.32 + rng() * 0.42);
      const pcx = cx + Math.cos(pa) * pr, pcy = cy + Math.sin(pa) * pr;
      const pkHalf = p === 0 ? Math.min(0.42, radius * 0.075 * (0.6 + greenery)) : Math.min(0.24, radius * 0.045 * (0.5 + greenery));
      const pk = mkRectPts(pcx, pcy, Math.cos(pa), Math.sin(pa), -Math.sin(pa), Math.cos(pa), pkHalf, pkHalf * 0.7);
      if (pk.every(([x, y]) => isLand(x, y))) {
        parks.push({ id: `gen_pk_${seed}_${rid++}`, cityId, kind: 'park', name: p === 0 ? `${cityName} Central Park` : `${cityName} Park ${p}`, pts: pk });
      }
    }

    /* ---------- Landmarks: Malls, Stadium, Industrial Parks, Station, Metro, Port, Airport ---------- */
    if (size !== 'hamlet' && size !== 'town') {
      const nMalls = (size === 'metro' || size === 'megacity') ? 2 : 1;
      for (let m = 0; m < nMalls; m++) {
        const ma = ang0 + 0.9 + m * Math.PI;
        const mx = cx + Math.cos(ma) * radius * 0.62, my = cy + Math.sin(ma) * radius * 0.62;
        if (isLand(mx, my)) {
          const ml = generateMall({ cx: mx, cy: my, cityId, cityName, angle: ma, seed: seed + m * 17 });
          parks.push(...ml.parks); extraRoads.push(...ml.roads); infra.push(...ml.infra);
        }
      }
    }
    if (size === 'city' || size === 'metro' || size === 'megacity') {
      const sa = ang0 - 1.1;
      const sx = cx + Math.cos(sa) * radius * 0.48, sy = cy + Math.sin(sa) * radius * 0.48;
      if (isLand(sx, sy)) {
        const sd = generateStadium({ cx: sx, cy: sy, cityId, cityName, angle: sa, seed });
        parks.push(...sd.parks); extraRoads.push(...sd.roads); infra.push(...sd.infra);
      }
    }
    if (industrial > 0.25 && size !== 'hamlet') {
      const indSeed = seeds.find(s => s.zone === 'industrial');
      if (indSeed) {
        const ip = generateIndustrialPark({ cx: indSeed.x, cy: indSeed.y, cityId, cityName, angle: ang0, seed });
        parks.push(...ip.parks); extraRoads.push(...ip.roads); infra.push(...ip.infra);
      }
    }

    if (includeStation && size !== 'hamlet') {
      const stSeed = seeds.find(s => s.zone === 'transit') || { x: cx + radius * 0.25, y: cy + radius * 0.18 };
      const st = generateTrainStation({ cx: stSeed.x, cy: stSeed.y, cityId, cityName, tier: (size === 'town' ? 'local' : 'main'), angle: ang0, seed });
      parks.push(...st.parks); extraRoads.push(...st.roads); infra.push(...st.infra);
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
        if (mPts.length >= 2) extraRoads.push({ id: `gen_m_${seed}_${rid++}`, cityId, kind: 'metro', name: `${cityName} Line ${ml + 1}`, pts: mPts });
      }
    }
    if (includePort && sdfBil && sdfBil(cx, cy) < radius + 3.5) {
      const pTier = (size === 'city' || size === 'metro' || size === 'megacity') ? 'port_major' : 'marina';
      const pt = generatePort({ cx, cy, radius, cityId, cityName, tier: pTier, land, sdfBil, seed });
      parks.push(...pt.parks); extraRoads.push(...pt.roads); infra.push(...pt.infra);
    }
    if (includeAirport) {
      const apTier = (size === 'metro' || size === 'megacity' || size === 'city') ? 'intl' : 'reg';
      const ap = generateAirport({ cx, cy, radius, cityId, cityName, tier: apTier, windDeg, connectTo: [cx, cy], land, sdfBil, elevL, EW, EH, W, H, seed, findSite: true });
      parks.push(...ap.parks); extraRoads.push(...ap.roads); districts.push(...ap.districts); infra.push(...ap.infra);
    }

    const urbanStyleId = style === 'european' ? 2 : style === 'asian' ? 3 : style === 'coastal' ? 4 : style === 'industrial' ? 5 : 1;
    return { roads: roads.concat(extraRoads), parks, districts, infra, radius, footprintPts, subCenters, urbanStyleId, paintTerrain };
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
    generateMall,
    generateStadium,
    generateIndustrialPark,
    generateCity,
    generateIntercityNetwork
  };
})(window);
