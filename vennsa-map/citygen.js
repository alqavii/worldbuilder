/* City generator. One continuous layout for the whole city, in the order a real one is fixed:
   water → highways and rail → main roads → big sites → neighbourhoods → collectors → streets → blocks → parks.
   Every street follows the same orientation field, so streets run on through district borders; districts are
   only names and land use laid over the network, never a line that streets are cut at. The result is a planar
   graph (plan.js), so a street either meets another street or isn't there. */
(function (global) {
  'use strict';
  const P = global.VMPlan;
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
  const lerp = (a, b, t) => a + (b - a) * t;
  const sstep = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const wrapA = a => Math.atan2(Math.sin(a), Math.cos(a));

  function rngOf(a) {
    let t = a >>> 0;
    return () => { t += 0x6D2B79F5; let r = Math.imul(t ^ (t >>> 15), 1 | t); r ^= r + Math.imul(r ^ (r >>> 7), 61 | r); return ((r ^ (r >>> 14)) >>> 0) / 4294967296; };
  }
  /* smooth noise in -1..1 */
  const noise = (x, y, s = 0) => P.vn(x + (s % 977) * 1.37 + 300, y - (s % 953) * 0.91 + 700) * 2 - 1;

  const SIZES = { hamlet: 0.85, town: 1.6, small: 2.8, city: 4.6, metro: 7.2, megacity: 10.5 };
  /* how each style lays its streets: rot = wander of the grid (core, edge), radial = pull toward rings and
     spokes, plats = areas laid out at their own angle, s = street spacing (cells), asp = block length : width,
     jog = spacing irregularity, tee = how often a street stops at a crossing instead of carrying on */
  const STYLES = {
    grid:       { rot: [0.03, 0.22], radial: 0,    plats: 3, s: 0.122, asp: 2.1, jog: 0.06, tee: 0.02, art: 1.0,  water: 1.0 },
    european:   { rot: [0.34, 0.42], radial: 1.1,  plats: 2, s: 0.118, asp: 1.5, jog: 0.30, tee: 0.12, art: 0.86, water: 1.2 },
    organic:    { rot: [0.46, 0.62], radial: 0.35, plats: 2, s: 0.130, asp: 1.6, jog: 0.32, tee: 0.14, art: 0.95, water: 1.5 },
    coastal:    { rot: [0.12, 0.34], radial: 0.15, plats: 3, s: 0.124, asp: 1.8, jog: 0.16, tee: 0.06, art: 0.95, water: 1.8 },
    asian:      { rot: [0.14, 0.30], radial: 0.35, plats: 4, s: 0.104, asp: 1.7, jog: 0.24, tee: 0.10, art: 0.84, water: 1.1 },
    radial:     { rot: [0.03, 0.18], radial: 1.9,  plats: 1, s: 0.126, asp: 1.8, jog: 0.06, tee: 0.03, art: 0.95, water: 0.9 },
    industrial: { rot: [0.08, 0.28], radial: 0.1,  plats: 4, s: 0.128, asp: 2.0, jog: 0.12, tee: 0.05, art: 1.0,  water: 1.3 }
  };
  const ZONE_S = { cbd: 0.98, financial: 0.98, highrise: 1.1, historic: 0.86, asian: 0.9, midrise: 1, commercial: 1.15, civic: 1.35, residential: 1.08, transit: 1.1, industrial: 2.1, port: 2.1 };

  const NAMES = ['Adams', 'Alder', 'Ash', 'Bayard', 'Beacon', 'Birch', 'Bishop', 'Brook', 'Canal', 'Carver', 'Cedar', 'Chapel', 'Charter', 'Chestnut', 'Church', 'Clark', 'Clay', 'Clinton', 'Colony', 'Commerce', 'Congress', 'Cooper', 'Court', 'Crescent', 'Cypress', 'Dalton', 'Delancey', 'Dock', 'Dover', 'Duke', 'Elm', 'Exchange', 'Fairfax', 'Farmer', 'Fern', 'Forge', 'Foundry', 'Franklin', 'Front', 'Garden', 'Garnet', 'Grand', 'Granite', 'Grove', 'Hancock', 'Harbor', 'Harrison', 'Hawthorn', 'High', 'Hill', 'Holly', 'Hudson', 'Iron', 'Jackson', 'Jasper', 'Juniper', 'King', 'Lafayette', 'Lake', 'Laurel', 'Liberty', 'Lincoln', 'Linden', 'Locust', 'Lowell', 'Madison', 'Magnolia', 'Maple', 'Mariner', 'Market', 'Mason', 'Mercer', 'Mill', 'Monroe', 'Mulberry', 'Myrtle', 'North', 'Oak', 'Olive', 'Orchard', 'Palmer', 'Park', 'Pearl', 'Pine', 'Poplar', 'Prince', 'Prospect', 'Quarry', 'Queen', 'Reservoir', 'River', 'Rose', 'Rowan', 'Sage', 'Salem', 'School', 'Smith', 'South', 'Spring', 'Spruce', 'State', 'Station', 'Stone', 'Summit', 'Sumner', 'Sycamore', 'Temple', 'Thames', 'Tower', 'Tremont', 'Union', 'Valley', 'Vernon', 'Victoria', 'Vine', 'Walnut', 'Warren', 'Water', 'Wharf', 'Willow', 'Winter', 'Wood', 'York'];
  const SUFFIX = { arterial: ['Ave', 'Blvd', 'Ave', 'Rd', 'Pkwy'], collector: ['Ave', 'St', 'Rd', 'Way', 'Dr'], local: ['St', 'St', 'Ln', 'St', 'Pl', 'Way', 'Ct', 'Ter'] };
  const HOODS = ['Cedar Heights', 'Oakwood', 'Bayview', 'Meadowbrook', 'Riverside', 'Highland Park', 'Elmwood', 'Sunnyside', 'Fairview', 'Willowdale', 'Ashgrove', 'Northfield', 'Kingsbridge', 'Stonegate', 'Maple Glen', 'Eastlake', 'Harrow Hill', 'Linden Park', 'Brookhaven', 'Glenmoor', 'Rosedale', 'Pinecrest', 'Ravenswood', 'Clearwater', 'Westmoor', 'Parkview', 'Greenfield', 'Silverton', 'Birchmont', 'Lakemont', 'Hillcrest', 'Thornbury'];
  const MIDS = ['Midtown', 'Westbrook', 'Eastgate', 'Northside', 'Southbank', 'Lakeside', 'Union Square', 'Garment Row', 'Chapel Hill', 'Mercer Park', 'Foundry Yards', 'Kings Cross'];

  /* exact Euclidean distance to the nearest set cell (Felzenszwalb), in grid steps */
  function edt(mask, nx, ny) {
    const INF = 1e12, d = new Float64Array(nx * ny), m = Math.max(nx, ny), f = new Float64Array(m), v = new Int32Array(m), z = new Float64Array(m + 1);
    for (let i = 0; i < d.length; i++) d[i] = mask[i] ? 0 : INF;
    const pass = (n, off, st) => {
      let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF;
      for (let q = 0; q < n; q++) f[q] = d[off + q * st];
      for (let q = 1; q < n; q++) {
        let s; do { const p = v[k]; s = ((f[q] + q * q) - (f[p] + p * p)) / (2 * q - 2 * p); } while (s <= z[k] && --k >= 0);
        k++; v[k] = q; z[k] = s; z[k + 1] = INF;
      }
      k = 0; for (let q = 0; q < n; q++) { while (z[k + 1] < q) k++; const p = v[k]; d[off + q * st] = (q - p) * (q - p) + f[p]; }
    };
    for (let x = 0; x < nx; x++) pass(ny, x, nx);
    for (let y = 0; y < ny; y++) pass(nx, y * nx, 1);
    const o = new Float32Array(nx * ny); for (let i = 0; i < o.length; i++) o[i] = Math.sqrt(Math.min(d[i], 1e8)); return o;
  }
  function blur(a, nx, ny, r, passes = 2) {
    const t = new Float32Array(a.length), w = 1 / (2 * r + 1);
    for (let p = 0; p < passes; p++) {
      for (let y = 0; y < ny; y++) { const o = y * nx; let s = 0; for (let k = -r; k <= r; k++) s += a[o + clamp(k, 0, nx - 1)]; for (let x = 0; x < nx; x++) { t[o + x] = s * w; s += a[o + Math.min(nx - 1, x + r + 1)] - a[o + Math.max(0, x - r)]; } }
      for (let x = 0; x < nx; x++) { let s = 0; for (let k = -r; k <= r; k++) s += t[clamp(k, 0, ny - 1) * nx + x]; for (let y = 0; y < ny; y++) { a[y * nx + x] = s * w; s += t[Math.min(ny - 1, y + r + 1) * nx + x] - t[Math.max(0, y - r) * nx + x]; } }
    }
    return a;
  }
  const chaikin = (pts, n) => {
    for (let p = 0; p < n && pts.length > 2; p++) {
      const q = [pts[0]];
      for (let i = 0; i < pts.length - 1; i++) { const a = pts[i], b = pts[i + 1]; if (i) q.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25]); if (i < pts.length - 2) q.push([a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]); }
      q.push(pts[pts.length - 1]); pts = q;
    }
    return pts;
  };
  const lineLen = pts => { let l = 0; for (let i = 1; i < pts.length; i++) l += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); return l; };
  const resample = (pts, step) => {
    const out = [pts[0]];
    for (let i = 1; i < pts.length; i++) { const a = pts[i - 1], b = pts[i], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step)); for (let k = 1; k <= n; k++) out.push([a[0] + (b[0] - a[0]) * k / n, a[1] + (b[1] - a[1]) * k / n]); }
    return out;
  };

  function generate(opts, lib) {
    const T0 = Date.now(), timing = {}, mark = k => { timing[k] = Date.now() - T0; };
    const preset = lib.CITY_PRESETS[opts.preset] || lib.CITY_PRESETS.us_metro;
    const {
      cx, cy, cityId = null, style = preset.style || 'grid', size = 'city', detail = 'full', seed = 101, paintTerrain = true,
      includePort = opts.includePiers !== false, includeStation = true, includeMetro = size === 'city' || size === 'metro' || size === 'megacity', includeAirport = false,
      irregularity = preset.irregularity ?? 0.55, imperfection = preset.imperfection ?? 0.5, density = preset.density ?? 0.72, sprawl = preset.sprawl ?? 0.55,
      greenery = preset.greenery ?? 0.38, historic = preset.historic ?? 0.25, industrial = preset.industrial ?? 0.4, sizeScale = preset.sizeScale ?? 1,
      windDeg = 270, land, sdfBil, elevL, EW, EH, W, H, rivers = [], coastRough = 0, existingRoads = [], cityName = 'City', otherCities = []
    } = opts;
    const F = opts.features || {}, A = opts.anchors || {}, ST = STYLES[style] || STYLES.grid;
    const rng = rngOf(seed * 7919 + Math.round(cx * 31 + cy * 17)), rr = (a, b) => a + (b - a) * rng(), pick = a => a[Math.floor(rng() * a.length) % a.length];
    const radius = (SIZES[size] || 4.6) * sizeScale, big = size === 'city' || size === 'metro' || size === 'megacity', huge = size === 'metro' || size === 'megacity';
    const parks = [], infra = [], extra = [], districts = []; let rid = 1;
    const r3 = v => Math.round(v * 1000) / 1000, uid = t => `${t}_${seed}_${rid++}`;

    /* ================= 1. footprint ================= */
    const NF = 72, nbrs = [];
    for (const O of otherCities || []) {
      if (!O || !isFinite(O.x) || !isFinite(O.y) || (O.id != null && O.id === cityId)) continue;
      const d = Math.hypot(O.x - cx, O.y - cy); if (d < 0.5 || d > radius * 6 + 60) continue;
      const oR = Math.max(0.8, O.radius || (O.kind === 'capital' ? 4 : O.kind === 'city' ? 2.5 : 1.4));
      nbrs.push({ x: O.x, y: O.y, d, oR, reach: Math.max(oR, O.fringe ? lib.cityReach(O) / lib.FRINGE_OUT : oR) });
    }
    nbrs.sort((a, b) => a.d - b.d);
    const course = [];
    for (const rv of rivers || []) {
      if (!rv || rv.kind !== 'river' || !rv.pts || rv.pts.length < 2) continue;
      const c = rv.course && rv.course.length > 1 ? rv.course : rv.pts.map(p => [p[0], p[1], (rv.width || 0.9) * 0.5]);
      if (c.some(p => Math.hypot(p[0] - cx, p[1] - cy) < radius * 2.6 + 2)) course.push(c);
    }
    let riverAng = null, riverD = 1e9;
    for (const c of course) for (let i = 1; i < c.length; i++) { const d = Math.hypot(c[i][0] - cx, c[i][1] - cy); if (d < riverD) { riverD = d; const a = c[Math.max(0, i - 12)], b = c[Math.min(c.length - 1, i + 12)]; riverAng = Math.atan2(b[1] - a[1], b[0] - a[0]); } }
    if (riverD > radius * 0.8) riverAng = null;
    const hE = harmonics(rng, irregularity), axis = riverAng ?? rng() * TAU, stretch = riverAng != null ? rr(1.12, 1.35) : rr(1, 1.1 + irregularity * 0.4);
    function harmonics(r, irr) { const h = []; for (const [k, a] of [[2, 0.11], [3, 0.1], [4, 0.06], [5, 0.05], [7, 0.03]]) h.push([k, a * (0.4 + irr) * (0.6 + r() * 0.8), r() * TAU]); return h; }
    const fpR = [];
    for (let k = 0; k < NF; k++) {
      const th = k / NF * TAU, ca = Math.cos(th - axis), sa = Math.sin(th - axis);
      let r = 1 / Math.hypot(ca / stretch, sa * Math.sqrt(stretch)) * (0.74 + sprawl * 0.22);
      let h = 1; for (const [n, a, ph] of hE) h += a * Math.sin(n * th + ph);
      r = radius * r * h;
      /* open country is left between neighbouring towns: each keeps to its share of the gap */
      for (const n of nbrs) { const al = ((n.x - cx) * Math.cos(th) + (n.y - cy) * Math.sin(th)) / n.d; if (al > 0.05) r = Math.min(r, Math.max(0.6, Math.max(0.4, n.d - n.reach * 0.35 - 1.2) * radius / (radius + n.oR) / Math.max(al, 0.35) / 1.3)); }
      fpR.push(r);
    }
    const landV = (x, y) => x < 1 || y < 1 || x > W - 1 || y > H - 1 ? -1 : (sdfBil ? sdfBil(x, y) : (land[Math.floor(y) * W + Math.floor(x)] ? 1 : -1)) + (coastRough ? P.coastNoise(x, y) * coastRough : 0);
    /* the port's site is fixed by the coast, and the built-up area reaches out to it */
    let port = null;
    if (includePort && sdfBil && size !== 'hamlet') {
      const tier = big ? 'port_major' : size === 'small' ? 'ferry_term' : 'marina', pa = A.port;
      const p = lib.generatePort({ cx: pa ? pa.x : cx, cy: pa ? pa.y : cy, radius, cityId, cityName, tier, sdfBil: landV, seed, maxDist: pa ? 1.2 : Math.max(...fpR) * 1.25, noSpur: true });
      if (p.infra.length && p.reserve && p.landPt) {
        port = p; const pa2 = Math.atan2(p.py - cy, p.px - cx), pd = Math.hypot(p.px - cx, p.py - cy) + 0.3;
        for (let k = 0; k < NF; k++) { const d = Math.abs(wrapA(k / NF * TAU - pa2)); if (d < 0.75) fpR[k] = Math.max(fpR[k], pd * 1.12 * (1 - 0.5 * (d / 0.75) ** 2)); }
      }
    }
    const fringe = { x: r3(cx), y: r3(cy), r: fpR.map(r3), s: (seed * 7919 + Math.round(cx * 131 + cy * 71)) >>> 0 };
    const fpAt = th => lib.fringeRadiusAt(fringe, th), eAt = (x, y) => Math.hypot(x - cx, y - cy) / Math.max(0.05, fpAt(Math.atan2(y - cy, x - cx)));
    let fpMax = 0; for (const r of fpR) fpMax = Math.max(fpMax, r);

    /* ================= 2. water, as it is drawn ================= */
    const EXT = Math.max(2.2, fpMax * 1.95), X0 = cx - EXT, Y0 = cy - EXT, NG = Math.min(640, Math.ceil(EXT * 2 / 0.05)), GS = EXT * 2 / NG;
    const seaM = new Uint8Array(NG * NG), rivM = new Uint8Array(NG * NG), nz = coastRough * 0.5 + 0.01;
    for (let j = 0; j < NG; j++) for (let i = 0; i < NG; i++) {
      const x = X0 + (i + 0.5) * GS, y = Y0 + (j + 0.5) * GS, s = sdfBil ? sdfBil(x, y) : landV(x, y);
      if (x < 1 || y < 1 || x > W - 1 || y > H - 1 || (s > nz ? false : s < -nz ? true : landV(x, y) < 0)) seaM[j * NG + i] = 1;
    }
    for (const c of course) for (let k = 1; k < c.length; k++) {
      const [ax, ay, ah] = c[k - 1], [bx, by, bh] = c[k], hw = Math.max(ah, bh) + 0.01;
      const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - hw - X0) / GS)), i1 = Math.min(NG - 1, Math.ceil((Math.max(ax, bx) + hw - X0) / GS)), j0 = Math.max(0, Math.floor((Math.min(ay, by) - hw - Y0) / GS)), j1 = Math.min(NG - 1, Math.ceil((Math.max(ay, by) + hw - Y0) / GS));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (P.segDist2(X0 + (i + 0.5) * GS, Y0 + (j + 0.5) * GS, ax, ay, bx, by) < hw * hw) rivM[j * NG + i] = 1;
    }
    const wet = new Uint8Array(NG * NG); for (let i = 0; i < wet.length; i++) wet[i] = seaM[i] | rivM[i];
    const wd = edt(wet, NG, NG); for (let i = 0; i < wd.length; i++) wd[i] = Math.max(0, wd[i] - 0.5) * GS;
    const bil = (a, x, y) => {
      const fx = clamp((x - X0) / GS - 0.5, 0, NG - 1.001), fy = clamp((y - Y0) / GS - 0.5, 0, NG - 1.001), i = fx | 0, j = fy | 0, u = fx - i, v = fy - j, o = j * NG + i;
      return (a[o] * (1 - u) + a[o + 1] * u) * (1 - v) + (a[o + NG] * (1 - u) + a[o + NG + 1] * u) * v;
    };
    const cellOf = (x, y) => { const i = Math.floor((x - X0) / GS), j = Math.floor((y - Y0) / GS); return i < 0 || j < 0 || i >= NG || j >= NG ? -1 : j * NG + i; };
    const waterD = (x, y) => bil(wd, x, y), isWet = (x, y) => { const c = cellOf(x, y); return c < 0 || !!wet[c]; };
    /* signed and smoothed: positive on land. Its level lines are the shore without its small coves */
    const wIn = course.length || seaM.includes(1) ? edt(wet.map(v => 1 - v), NG, NG) : null;
    const wdS = blur(Float32Array.from(wd, (v, i) => v > 0 || !wIn ? Math.min(v, 3) : -Math.min(3, wIn[i] * GS)), NG, NG, Math.max(1, Math.round(0.17 / GS)), 3);
    /* pieces of dry land, so islands too small to build on are left alone */
    const comp = new Int32Array(NG * NG).fill(-1), compN = []; {
      const st = new Int32Array(NG * NG);
      for (let s = 0; s < comp.length; s++) if (comp[s] < 0 && !wet[s]) {
        const id = compN.length; let n = 0, top = 0; st[top++] = s; comp[s] = id;
        const go = q => { if (!wet[q] && comp[q] < 0) { comp[q] = id; st[top++] = q; } };
        while (top) { const c = st[--top], x = c % NG; n++; if (x > 0) go(c - 1); if (x < NG - 1) go(c + 1); if (c >= NG) go(c - NG); if (c < NG * (NG - 1)) go(c + NG); }
        compN.push(n * GS * GS);
      }
    }
    const landOk = (x, y) => { const c = cellOf(x, y); return c >= 0 && !wet[c] && compN[comp[c]] > 1.2; };
    mark('water');

    /* ================= 3. orientation field and intensity ================= */
    const elevAt = (x, y) => elevL ? elevL[clamp(Math.floor(y * 0.5), 0, EH - 1) * EW + clamp(Math.floor(x * 0.5), 0, EW - 1)] : 128;
    const slope = (x, y) => { const gx = elevAt(x + 2.5, y) - elevAt(x - 2.5, y), gy = elevAt(x, y + 2.5) - elevAt(x, y - 2.5); return [gx, gy]; };
    let ang0;
    { /* the first streets were laid out square to the water, if there was any */
      const gx = bil(wdS, cx + 0.8, cy) - bil(wdS, cx - 0.8, cy), gy = bil(wdS, cx, cy + 0.8) - bil(wdS, cx, cy - 0.8);
      ang0 = riverAng != null ? riverAng : Math.hypot(gx, gy) > 0.25 && bil(wdS, cx, cy) < 2 ? Math.atan2(gy, gx) : rr(-0.5, 0.5) * (style === 'grid' && size !== 'city' ? 0.5 : 1);
    }
    const nP = big ? ST.plats + (huge ? 2 : 0) : size === 'small' ? 1 : 0, plats = [];
    for (let i = 0; i < nP; i++) {
      const th = ang0 + (i + rr(-0.3, 0.3)) / nP * TAU, d = radius * rr(0.42, 0.85), da = rr(0.18, 0.62) * (rng() < 0.5 ? -1 : 1) * (0.55 + imperfection * 0.6);
      plats.push({ x: cx + Math.cos(th) * d, y: cy + Math.sin(th) * d, r: radius * rr(0.24, 0.4), a: ang0 + da, w: rr(1.6, 2.6) });
    }
    const FS = 0.2, FN = Math.ceil(EXT * 2 / FS) + 2, fc = new Float32Array(FN * FN), fs = new Float32Array(FN * FN);
    const lamW = 0.55 + 0.3 * ST.water;
    for (let j = 0; j < FN; j++) for (let i = 0; i < FN; i++) {
      const x = X0 + i * FS, y = Y0 + j * FS, dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy), e = d / Math.max(0.05, fpAt(Math.atan2(dy, dx)));
      const far = sstep(0.35, 1.0, e), amp = lerp(ST.rot[0], ST.rot[1], far) * (0.5 + irregularity);
      const a0 = ang0 + amp * (noise(x / 3.1, y / 3.1, seed) + 0.45 * noise(x / 1.35, y / 1.35, seed + 5));
      let c = Math.cos(4 * a0), s = Math.sin(4 * a0);
      const add = (a, w) => { c += w * Math.cos(4 * a); s += w * Math.sin(4 * a); };
      for (const p of plats) { const q = Math.hypot(x - p.x, y - p.y) / p.r; if (q < 1.9) add(p.a, p.w * Math.exp(-q * q * q * q)); }
      if (ST.radial) add(Math.atan2(dy, dx), ST.radial * 1.3 * sstep(0.0, 0.25, d / radius * 3) * Math.exp(-((d / (radius * 0.62)) ** 2)));
      const wdq = bil(wdS, x, y);
      if (wdq < lamW * 2.4) {
        const h = 0.3, gx = bil(wdS, x + h, y) - bil(wdS, x - h, y), gy = bil(wdS, x, y + h) - bil(wdS, x, y - h), m = Math.hypot(gx, gy) / (2 * h);
        if (m > 0.05) add(Math.atan2(gy, gx), 2.6 * ST.water * Math.min(1, m * 1.3) * Math.exp(-((wdq / lamW) ** 2)));
      }
      if (elevL) { const [gx, gy] = slope(x, y), m = Math.hypot(gx, gy); if (m > 7) add(Math.atan2(gy, gx), Math.min(1.6, (m - 7) * 0.09)); }
      fc[j * FN + i] = c; fs[j * FN + i] = s;
    }
    /* street direction at a point: the arm of the local cross nearest the given heading */
    let DX = 1, DY = 0;
    const dirAt = (x, y, hx, hy) => {
      const fx = clamp((x - X0) / FS, 0, FN - 1.001), fy = clamp((y - Y0) / FS, 0, FN - 1.001), i = fx | 0, j = fy | 0, u = fx - i, v = fy - j, o = j * FN + i;
      const c = (fc[o] * (1 - u) + fc[o + 1] * u) * (1 - v) + (fc[o + FN] * (1 - u) + fc[o + FN + 1] * u) * v, s = (fs[o] * (1 - u) + fs[o + 1] * u) * (1 - v) + (fs[o + FN] * (1 - u) + fs[o + FN + 1] * u) * v;
      const a = Math.atan2(s, c) / 4, ca = Math.cos(a), sa = Math.sin(a), p = ca * hx + sa * hy, q = -sa * hx + ca * hy;
      if (Math.abs(p) >= Math.abs(q)) { DX = p < 0 ? -ca : ca; DY = p < 0 ? -sa : sa; } else { DX = q < 0 ? sa : -sa; DY = q < 0 ? -ca : ca; }
    };
    const angAt = (x, y, near = ang0) => { dirAt(x, y, Math.cos(near), Math.sin(near)); return Math.atan2(DY, DX); };

    /* centres of activity: the core, then the lesser ones */
    const subs = [], subInfo = [];
    const nSub = F.cores ? F.cores - 1 : size === 'small' ? 0 : size === 'city' ? 2 : huge ? (size === 'megacity' ? 5 : 4) : 0;
    const subNames = F.coreNames ? F.coreNames.slice(1) : ['Midtown Plaza', 'Westgate Center', 'Northpoint', 'Bayfront Hub', 'Union Junction', 'Gateway'];
    if (F.splitCore && riverAng != null) {
      for (const s of [1, -1]) { let q = null; for (let d = 0.2; d < 3; d += 0.1) { const x = cx - Math.sin(riverAng) * s * d, y = cy + Math.cos(riverAng) * s * d; if (landOk(x, y) && waterD(x, y) > 0.35) { q = [x, y]; if (d > 0.5) break; } } if (q) subInfo.push({ x: q[0], y: q[1], k: s > 0 ? 0.95 : 0.8, name: s > 0 ? null : (F.eastCoreName || 'East Bank'), zone: 'cbd', split: true }); }
    }
    for (let i = 0; i < nSub; i++) for (let t = 0; t < 14; t++) {
      const th = ang0 + (i + rr(-0.28, 0.28) + 0.35) / nSub * TAU, d = fpAt(th) * (F.cores ? rr(0.46, 0.72) : rr(0.38, 0.72)), x = cx + Math.cos(th) * d, y = cy + Math.sin(th) * d;
      if (!landOk(x, y) || waterD(x, y) < 0.3 || subInfo.some(q => Math.hypot(q.x - x, q.y - y) < radius * 0.28)) continue;
      subInfo.push({ x, y, k: F.cores ? rr(0.62, 0.85) : rr(0.34, 0.6), name: subNames[i % subNames.length], zone: i % 3 === 1 && !F.cores ? 'highrise' : 'commercial' }); break;
    }
    for (const q of subInfo) subs.push([r3(q.x), r3(q.y), +q.k.toFixed(2)]);
    const inten = P.intensity({ x: cx, y: cy, radius, fringe, subCenters: subs, density, seed }, eAt);
    mark('field');

    /* ================= 4. big fixed things: port, kept landmarks ================= */
    const boxes = [];
    const inBox = (r, x, y, pad = 0) => { const dx = x - r.cx, dy = y - r.cy; return Math.abs(dx * r.ux + dy * r.uy) <= r.hl + pad && Math.abs(-dx * r.uy + dy * r.ux) <= r.hw + pad; };
    const boxHit = (x, y, pad = 0) => { for (const r of boxes) if (inBox(r, x, y, pad)) return r; return null; };
    const ringOf = (b, pad = 0) => [[-1, -1], [1, -1], [1, 1], [-1, 1], [-1, -1]].map(([a, c]) => [b.cx + b.ux * (b.hl + pad) * a - b.uy * (b.hw + pad) * c, b.cy + b.uy * (b.hl + pad) * a + b.ux * (b.hw + pad) * c]);
    let grp = 0;
    const tagGroup = (res, tag, rot) => { const g = `${cityId || 'c'}:${tag}:${grp++}`; for (const q of res.parks || []) q.group = g; for (const q of res.infra || []) { q.group = g; q.ang = +(rot || 0).toFixed(4); } for (const q of res.roads || []) if (q.kind) q.group = g; };
    if (port) { const p = port; boxes.push(Object.assign(p.reserve, { ring: 'collector', tag: 'port' })); parks.push(...p.parks); infra.push(...p.infra); for (const r of p.roads) if (r.kind === 'rail') extra.push(r); tagGroup({ parks: p.parks, infra: p.infra, roads: p.roads }, 'port', 0); }
    const boxOf = (res, ox, oy, rot, pad) => {
      const ux = Math.cos(rot), uy = Math.sin(rot); let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9;
      const acc = p => { const dx = p[0] - ox, dy = p[1] - oy, a = dx * ux + dy * uy, b = -dx * uy + dy * ux; a0 = Math.min(a0, a); a1 = Math.max(a1, a); b0 = Math.min(b0, b); b1 = Math.max(b1, b); };
      for (const q of res.parks || []) for (const p of q.pts) acc(p); for (const q of res.roads || []) for (const p of q.pts) acc(p);
      const am = (a0 + a1) / 2, bm = (b0 + b1) / 2; return { cx: ox + ux * am - uy * bm, cy: oy + uy * am + ux * bm, ux, uy, hl: (a1 - a0) / 2 + pad, hw: (b1 - b0) / 2 + pad };
    };
    const commit = (res, box, tag, rot, ring) => { boxes.push(Object.assign(box, { ring, tag })); tagGroup(res, tag, rot); parks.push(...(res.parks || [])); infra.push(...(res.infra || [])); for (const r of res.roads || []) if (r.kind === 'rail' || r.kind === 'metro') extra.push(r); return { res, box }; };
    /* what each kind of site is made of; the street round it is the network's own, so the kit's ring road is left out */
    const KITS = {
      ind: (x, y, a) => { const k = lib.generateIndustrialPark({ cx: x, cy: y, cityId, cityName, angle: a, seed }); return { parks: k.parks, infra: k.infra }; },
      stadium: (x, y, a) => { const k = lib.generateStadium({ cx: x, cy: y, cityId, cityName, angle: a, seed }); return { parks: k.parks, infra: k.infra }; },
      mall: (x, y, a, n) => { const k = lib.generateMall({ cx: x, cy: y, cityId, cityName, angle: a, seed: seed + n * 17 }); if (n) { const side = Math.abs(x - cx) > Math.abs(y - cy) ? (x > cx ? 'East' : 'West') : (y > cy ? 'South' : 'North'); for (const o of [...k.parks, ...k.infra]) if (o.name) o.name = o.name.replace(/Mall\b/, `${side} Mall`); } return { parks: k.parks, infra: k.infra }; },
      station: (x, y, a) => { const k = lib.generateTrainStation({ cx: x, cy: y, cityId, cityName, tier: size === 'town' || size === 'small' ? 'local' : 'main', angle: a, seed }); return k; }
    };
    const siteBox = (tag, res, x, y, a) => tag === 'station' ? boxOf({ parks: res.parks }, x, y, a, 0.02) : boxOf(res, x, y, a, 0.02);

    let station = null;
    if (includeStation && size !== 'hamlet') {
      let best = null; const toward = nbrs.length ? Math.atan2(nbrs[0].y - cy, nbrs[0].x - cx) : ang0;
      if (A.station) best = { x: A.station.x, y: A.station.y, a: A.station.ang ?? ang0 };
      else {
        const target = F.stationEdge ? 0.78 : F.stationCoast ? 0.32 : size === 'town' ? 0.35 : 0.2;
        for (let t = 0; t < 260; t++) {
          const th = rng() * TAU, x = cx + Math.cos(th) * fpAt(th) * rr(0.05, 0.95), y = cy + Math.sin(th) * fpAt(th) * rr(0.05, 0.95), e = eAt(x, y);
          if (!landOk(x, y) || waterD(x, y) < 0.16) continue;
          const a = angAt(x, y, toward), ux = Math.cos(a), uy = Math.sin(a), L = size === 'town' || size === 'small' ? 0.5 : 0.72; let ok = true;
          for (let q = -1; ok && q <= 1; q += 0.25) for (const w of [-0.14, 0.14]) if (isWet(x + ux * L * q - uy * w, y + uy * L * q + ux * w) || boxHit(x + ux * L * q, y + uy * L * q, 0.1)) { ok = false; break; }
          if (!ok) continue;
          const sc = Math.abs(e - target) * 3 + (F.stationCoast ? waterD(x, y) * 1.2 : 0) + Math.abs(Math.sin(a - toward)) * 0.3 + rng() * 0.15;
          if (!best || sc < best.sc) best = { x, y, a, sc };
        }
      }
      if (best) { const res = KITS.station(best.x, best.y, best.a); station = commit(res, siteBox('station', res, best.x, best.y, best.a), 'station', best.a, 'collector'); station.x = best.x; station.y = best.y; }
    }
    const placeAnch = (tag, a, n = 0) => { const rot = a.ang ?? angAt(a.x, a.y), res = KITS[tag](a.x, a.y, rot, n); return commit(res, siteBox(tag, res, a.x, a.y, rot), tag, rot, 'collector'); };
    if (A.ind_park) placeAnch('ind', A.ind_park);
    if (A.stadium) placeAnch('stadium', A.stadium);
    (A.mall || []).forEach((m, i) => placeAnch('mall', m, i));

    /* ================= 5. routes: highways, rail (cheapest path over a coarse cost grid) ================= */
    const RS = Math.max(0.14, EXT * 2 / 190), RN = Math.ceil(EXT * 2 / RS), base = new Float32Array(RN * RN);
    for (let j = 0; j < RN; j++) for (let i = 0; i < RN; i++) {
      const x = X0 + (i + 0.5) * RS, y = Y0 + (j + 0.5) * RS, w = waterD(x, y); let c = 1;
      const q = cellOf(x, y); if (q >= 0 && wet[q]) c = seaM[q] ? 16 : 9; else if (w < 0.3) c += (0.3 - w) * 6;
      const [gx, gy] = slope(x, y); c += Math.min(4, Math.hypot(gx, gy) * 0.05);
      if (boxHit(x, y, 0.12)) c += 14;
      base[j * RN + i] = c;
    }
    const DIRS = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1], [2, 1], [1, 2], [-1, 2], [-2, 1], [-2, -1], [-1, -2], [1, -2], [2, -1]].map(([a, b]) => [a, b, Math.hypot(a, b)]);
    const route = (from, goal, extraCost, maxCost = 1e9) => {
      const ij = p => clamp(Math.floor((p[1] - Y0) / RS), 0, RN - 1) * RN + clamp(Math.floor((p[0] - X0) / RS), 0, RN - 1), s = ij(from), multi = typeof goal === 'function', g = multi ? -1 : ij(goal), gx = g % RN, gy = (g / RN) | 0;
      const D = new Float32Array(RN * RN).fill(1e9), par = new Int32Array(RN * RN).fill(-1), done = new Uint8Array(RN * RN), hp = [], hi = [];
      const push = (f, i) => { let k = hp.length; hp.push(f); hi.push(i); while (k) { const p = (k - 1) >> 1; if (hp[p] <= f) break; hp[k] = hp[p]; hi[k] = hi[p]; k = p; } hp[k] = f; hi[k] = i; };
      const pop = () => { const r = hi[0], f = hp.pop(), i = hi.pop(), n = hp.length; if (n) { let k = 0; for (;;) { let c = 2 * k + 1; if (c >= n) break; if (c + 1 < n && hp[c + 1] < hp[c]) c++; if (hp[c] >= f) break; hp[k] = hp[c]; hi[k] = hi[c]; k = c; } hp[k] = f; hi[k] = i; } return r; };
      const cost = i => base[i] + (extraCost ? extraCost(X0 + (i % RN + 0.5) * RS, Y0 + (((i / RN) | 0) + 0.5) * RS, i) : 0);
      D[s] = 0; push(0, s); let end = -1;
      while (hp.length) {
        const c = pop(); if (done[c]) continue; done[c] = 1; const x = c % RN, y = (c / RN) | 0;
        if (multi ? goal(X0 + (x + 0.5) * RS, Y0 + (y + 0.5) * RS, c) : c === g) { end = c; break; }
        if (D[c] > maxCost) break;
        for (const [dx, dy, l] of DIRS) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= RN || Y >= RN) continue; const n = Y * RN + X; if (done[n]) continue; const nd = D[c] + l * Math.max(0.15, (cost(n) + cost(c)) * 0.5); if (nd < D[n]) { D[n] = nd; par[n] = c; push(nd + (multi ? 0 : Math.hypot(X - gx, Y - gy) * 0.5), n); } }
      }
      if (end < 0) return null;
      const out = []; for (let c = end; c >= 0; c = par[c]) out.push([X0 + (c % RN + 0.5) * RS, Y0 + (((c / RN) | 0) + 0.5) * RS]);
      out.reverse(); out[0] = [from[0], from[1]]; if (!multi) out[out.length - 1] = [goal[0], goal[1]];
      return out;
    };
    const smoothRoute = (pts, eps = 0.28) => P.simplify(chaikin(P.simplify(pts, eps), 4), 0.004);
    /* the wet stretches of a line: [i0, i1, length] on a resampled copy */
    const wetRuns = pts => { const q = resample(pts, 0.05), out = []; for (let i = 0; i < q.length;) { if (!isWet(q[i][0], q[i][1])) { i++; continue; } let j = i, sea = 0; while (j < q.length && isWet(q[j][0], q[j][1])) { const c = cellOf(q[j][0], q[j][1]); if (c < 0 || seaM[c]) sea++; j++; } out.push({ i, j, len: (j - i) * 0.05, sea: sea * 0.05, open: i === 0 || j === q.length }); i = j; } return { q, runs: out }; };
    /* cut a line where it would run along the water or out to sea; short crossings stay, as bridges */
    const dryParts = (pts, maxSpan, maxSea) => {
      const { q, runs } = wetRuns(pts), out = []; let s = 0;
      for (const r of runs) if (r.open || r.len > maxSpan || r.sea > maxSea) { if (r.i - s > 2) out.push(q.slice(s, r.i)); s = r.j; }
      if (q.length - s > 2) out.push(q.slice(s)); return out.map(c => P.simplify(c, 0.003));
    };
    const maxRiver = course.length ? Math.min(3.4, Math.max(...course.map(c => Math.max(...c.filter(p => eAt(p[0], p[1]) < 1.6).map(p => p[2]), 0.1))) * 2.9 + 0.5) : 0.6;

    const lines = [];            /* everything that goes into the street graph: { pts, kind, name, shield, approach } */
    const addLine = L => { lines.push(L); return L; };
    const spurs = [];            /* directions in which the country beyond is dry land */
    for (let k = 0; k < 48; k++) {
      const th = k / 48 * TAU, R = fpAt(th) * 1.7; let dry = 0, last = null;
      for (let q = 0.3; q <= 1; q += 0.1) if (landOk(cx + Math.cos(th) * R * q, cy + Math.sin(th) * R * q)) { dry++; last = q; }
      if (dry >= 6 && last > 0.95) spurs.push({ th, x: cx + Math.cos(th) * R, y: cy + Math.sin(th) * R });
    }
    const outward = []; /* where long-distance roads come in: toward neighbouring towns first, then spread out */
    const wantDirs = size === 'hamlet' ? 2 : size === 'town' ? 3 : size === 'small' ? 4 : huge ? 6 : 5;
    const ext = (existingRoads || []).filter(r => r && r.cityId !== cityId && r.pts && r.pts.length > 1).map(r => ({ ...r })), auto = r => String(r.id || '').startsWith('net_'); /* only highways made by the generator are ever altered; hand-drawn roads stay as drawn */
    const extIn = [], trims = [];
    /* a highway laid to the town's marker before there were any streets now ends at the edge of town, where the streets take over */
    ext.forEach((r, n) => {
      if (r.kind !== 'highway' || !auto(r)) return; let pts = r.pts, cut = false;
      for (let side = 0; side < 2; side++) {
        if (eAt(pts[0][0], pts[0][1]) < 1.05) { let i = 1; while (i < pts.length && eAt(pts[i][0], pts[i][1]) < 1.12) i++; if (i < pts.length) { const a = pts[i - 1], b = pts[i]; let lo = 0, hi = 1; for (let k = 0; k < 20; k++) { const m = (lo + hi) / 2; if (eAt(a[0] + (b[0] - a[0]) * m, a[1] + (b[1] - a[1]) * m) < 1.12) lo = m; else hi = m; } const p = [+(a[0] + (b[0] - a[0]) * hi).toFixed(4), +(a[1] + (b[1] - a[1]) * hi).toFixed(4)]; if (landOk(p[0], p[1])) { pts = [p, ...pts.slice(i)]; cut = true; } } }
        pts = pts.slice().reverse();
      }
      if (cut && pts.length > 1) ext[n] = { ...r, pts, cut: true };
    });
    for (const r of ext) if (r.kind === 'highway' || r.kind === 'arterial') for (const p of [r.pts[0], r.pts[r.pts.length - 1]]) { const e = eAt(p[0], p[1]); if (e < 1.85 && e > 0.25 && landOk(p[0], p[1])) extIn.push({ th: Math.atan2(p[1] - cy, p[0] - cx), x: p[0], y: p[1], kind: r.kind, ext: true, r }); }
    for (const q of extIn) if (!outward.some(o => Math.hypot(o.x - q.x, o.y - q.y) < 0.02)) outward.push(q);
    const tryDir = (th, tol) => { let b = null; for (const s of spurs) { const d = Math.abs(wrapA(s.th - th)); if (d < tol && (!b || d < b.d) && !outward.some(o => Math.abs(wrapA(o.th - s.th)) < 0.5)) b = { d, s }; } if (b) outward.push(b.s); };
    for (const n of nbrs.slice(0, 5)) if (outward.length < wantDirs) tryDir(Math.atan2(n.y - cy, n.x - cx), 0.5);
    for (let t = 0; t < 40 && outward.length < wantDirs && spurs.length; t++) {
      let b = null; for (const s of spurs) { let m = 9; for (const o of outward) m = Math.min(m, Math.abs(wrapA(o.th - s.th))); m += rng() * 0.2; if (!b || m > b.m) b = { m, s }; }
      if (!b || b.m < 0.55) break; outward.push(b.s);
    }

    const hwNo = 10 + (seed % 80), hwyCells = new Uint8Array(RN * RN);
    const markCells = (arr, pts, v = 1) => { for (const [x, y] of resample(pts, RS * 0.5)) { const i = Math.floor((x - X0) / RS), j = Math.floor((y - Y0) / RS); if (i >= 0 && j >= 0 && i < RN && j < RN) arr[j * RN + i] = v; } };
    const addHwy = (pts, name, shield, o = {}) => { for (const c of dryParts(pts, maxRiver, huge ? 1.6 : 0.8)) if (lineLen(c) > 0.8) { addLine({ pts: c, kind: 'highway', name, shield, approach: !o.closed }); markCells(hwyCells, c); } };
    if (F.freewayGrid) {
      const fsp = F.freewayGrid, R = fpMax * 1.3;
      for (let f = 0; f < 2; f++) for (let i = -8; i <= 8; i++) {
        const off = (i + 0.5) * fsp + rr(-0.1, 0.1) * fsp; if (Math.abs(off) > R * 0.86) continue;
        const a = ang0 + f * Math.PI / 2, ux = Math.cos(a), uy = Math.sin(a), ph = rng() * TAU, pts = [];
        /* most stop where the city does; a few run on across the country */
        const m0 = rng() < 0.3 ? 1.5 : rr(0.92, 1.12), m1 = rng() < 0.3 ? 1.5 : rr(0.92, 1.12);
        for (let t = -R * 1.2; t <= R * 1.2; t += 0.3) { const b = off + Math.sin(t / fsp * 0.55 + ph) * fsp * 0.11, x = cx + ux * t - uy * b, y = cy + uy * t + ux * b; if (eAt(x, y) < (t < 0 ? m0 : m1) && Math.abs(x - cx) < EXT && Math.abs(y - cy) < EXT) pts.push([x, y]); }
        if (pts.length > 6) addHwy(pts, `${F.freewayPrefix || cityName} ${f ? 'Crosstown' : 'Freeway'} ${i + 9}`, `${F.freewayShield || 'M'}-${f * 10 + i + 9}`);
      }
    } else if (size !== 'hamlet' && size !== 'town') {
      /* through routes pair up the ways in and skirt the core on alternate sides, joining each other where they can */
      const list = outward.slice().sort((a, b) => a.th - b.th), nH = size === 'small' ? 1 : size === 'city' ? 2 : 3, used = new Set();
      for (let h = 0; h < nH && list.length > 1; h++) {
        let b = null; for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) { const d = Math.abs(wrapA(list[i].th - list[j].th)) - (used.has(i) ? 1.4 : 0) - (used.has(j) ? 1.4 : 0) + rng() * 0.3; if (!b || d > b.d) b = { d, i, j }; }
        if (!b || (used.has(b.i) && used.has(b.j))) break; used.add(b.i); used.add(b.j);
        const p = list[b.i], q = list[b.j], keep = 0.12 * radius + 0.35, side = h % 2 ? -1 : 1, ax = q.x - p.x, ay = q.y - p.y, al = Math.hypot(ax, ay) || 1;
        const cost = (x, y, i) => (hwyCells[i] ? -0.55 : 0) + 7 * Math.exp(-(((x - cx) ** 2 + (y - cy) ** 2) / (keep * keep))) + (((x - cx) * -ay + (y - cy) * ax) / al * side < 0 ? 0.25 : 0);
        const r = route([p.x, p.y], [q.x, q.y], cost); if (!r) continue;
        addHwy(smoothRoute(r, 0.3), `${cityName} ${h ? (h === 1 ? 'Expressway' : 'Crosstown') : 'Freeway'}`, `V-${hwNo + h * 7}`);
      }
      if (big) { /* beltway: a wide smooth ring, open where the sea is */
        let rs = fpR.map((r, k) => { const th = k / NF * TAU; let m = r * (huge ? 0.72 : 0.78); while (m > radius * 0.2 && (isWet(cx + Math.cos(th) * m, cy + Math.sin(th) * m) && seaM[Math.max(0, cellOf(cx + Math.cos(th) * m, cy + Math.sin(th) * m))] || waterD(cx + Math.cos(th) * m, cy + Math.sin(th) * m) < 0.35 && !isWet(cx + Math.cos(th) * m, cy + Math.sin(th) * m) && seaNear(cx + Math.cos(th) * m, cy + Math.sin(th) * m))) m -= 0.05; return m; });
        for (let p = 0; p < 5; p++) rs = rs.map((r, k) => (rs[(k + NF - 1) % NF] + r * 2 + rs[(k + 1) % NF] + rs[(k + 2) % NF] + rs[(k + NF - 2) % NF]) / 6);
        const ring = [], runs = [ring]; for (let k = 0; k <= NF; k++) { const th = k / NF * TAU, r = rs[k % NF]; if (r < radius * 0.42) { if (runs[runs.length - 1].length) runs.push([]); continue; } runs[runs.length - 1].push([cx + Math.cos(th) * r, cy + Math.sin(th) * r]); }
        for (const r of runs) if (r.length > 8) addHwy(P.simplify(chaikin(r, 2), 0.004), `${cityName} Beltway`, `V-${hwNo + 90}`, { closed: true });
      }
    }
    function seaNear(x, y) { for (let k = 0; k < 8; k++) { const c = cellOf(x + Math.cos(k * TAU / 8) * 0.4, y + Math.sin(k * TAU / 8) * 0.4); if (c >= 0 && seaM[c]) return true; } return false; }

    const railCells = new Uint8Array(RN * RN), railLines = [];
    const addRail = (pts, name) => { for (const c of dryParts(pts, maxRiver, 0.5).slice(0, 1)) if (lineLen(c) > 0.25) { railLines.push(c); markCells(railCells, c); extra.push({ id: uid('gen_rl'), cityId, kind: 'rail', name, pts: c.map(p => [r3(p[0]), r3(p[1])]) }); } };
    if (station && station.res.throats) {
      const [t0, t1] = station.res.throats, [ux, uy] = station.res.dir, extRail = ext.filter(r => r.kind === 'rail' || r.kind === 'hsr');
      markCells(railCells, [t0, t1]); railLines.push([t0, t1]);
      const railCost = (x, y, i) => (railCells[i] ? -0.7 : 0) + (hwyCells[i] ? 0.5 : 0) + 1.2 * Math.exp(-(((x - cx) ** 2 + (y - cy) ** 2) / (radius * radius * 0.03)));
      /* trains leave in line with the platforms and swing gently on to their course */
      const leave = (t, s, to, name) => { const a = [t[0] + ux * s * 0.35, t[1] + uy * s * 0.35], r = route(a, to, railCost); if (r) addRail(smoothRoute([t].concat(r), 0.32), name); };
      const ends = [];
      for (const r of extRail) for (const p of [r.pts[0], r.pts[r.pts.length - 1]]) if (eAt(p[0], p[1]) < 1.9 && landOk(p[0], p[1])) ends.push(p);
      for (const [t, s, nm] of [[t0, -1, 'West'], [t1, 1, 'East']]) {
        const th = Math.atan2(uy * s, ux * s); let to = null, bd = 1.2;
        for (const p of ends) { const d = Math.abs(wrapA(Math.atan2(p[1] - t[1], p[0] - t[0]) - th)); if (d < bd) { bd = d; to = p; } }
        if (!to) { let b = null; for (const q of spurs) { const d = Math.abs(wrapA(q.th - th)); if (d < 1.9 && (!b || d < b.d)) b = { d, q }; } if (b) to = [b.q.x, b.q.y]; }
        if (to) leave(t, s, to, `${cityName} ${nm} Main Line`);
      }
      if (port && port.railPt) { const d0 = Math.hypot(t0[0] - port.railPt[0], t0[1] - port.railPt[1]), d1 = Math.hypot(t1[0] - port.railPt[0], t1[1] - port.railPt[1]); leave(d0 < d1 ? t0 : t1, d0 < d1 ? -1 : 1, port.railPt, `${cityName} Port Rail Spur`); }
      for (let k = 0; k < (F.commuterRail || 0); k++) {
        let b = null; const th = ang0 + (k + 0.3) / F.commuterRail * TAU; for (const q of spurs) { const d = Math.abs(wrapA(q.th - th)); if (!b || d < b.d) b = { d, q }; }
        if (!b || b.d > 0.7) continue; const s = Math.cos(b.q.th) * ux + Math.sin(b.q.th) * uy > 0 ? 1 : -1, f = 0.62;
        leave(s > 0 ? t1 : t0, s, [cx + (b.q.x - cx) * f, cy + (b.q.y - cy) * f], `${F.commuterName || cityName + ' Commuter'} Line ${k + 1}`);
      }
    }
    mark('routes');

    /* ================= 6. waterfront: a road along the shore and both river banks ================= */
    const wfOff = big ? 0.1 : 0.085, wfLines = [];
    {
      const lev = wfOff + 0.03, seg = new Map(), key = (i, j, h) => (j * NG + i) * 2 + h, link = (a, b, pa, pb) => { for (const [k, o, p] of [[a, b, pa], [b, a, pb]]) { let e = seg.get(k); if (!e) seg.set(k, e = { p, n: [] }); e.n.push(o); } };
      for (let j = 1; j < NG - 2; j++) for (let i = 1; i < NG - 2; i++) {
        const o = j * NG + i, a = wdS[o] - lev, b = wdS[o + 1] - lev, c = wdS[o + NG + 1] - lev, d = wdS[o + NG] - lev, m = (a > 0) | (b > 0) << 1 | (c > 0) << 2 | (d > 0) << 3; if (!m || m === 15) continue;
        const X = X0 + (i + 0.5) * GS, Y = Y0 + (j + 0.5) * GS, E = [];
        if ((a > 0) !== (b > 0)) E.push([key(i, j, 0), [X + GS * a / (a - b), Y]]); if ((b > 0) !== (c > 0)) E.push([key(i + 1, j, 1), [X + GS, Y + GS * b / (b - c)]]);
        if ((d > 0) !== (c > 0)) E.push([key(i, j + 1, 0), [X + GS * d / (d - c), Y + GS]]); if ((a > 0) !== (d > 0)) E.push([key(i, j, 1), [X, Y + GS * a / (a - d)]]);
        for (let q = 0; q + 1 < E.length; q += 2) link(E[q][0], E[q + 1][0], E[q][1], E[q + 1][1]);
      }
      const seen = new Set(), walk = s => { const out = []; let k = s, prev = -1; while (k != null && !seen.has(k)) { seen.add(k); const e = seg.get(k); out.push(e.p); const n = e.n.find(q => q !== prev && !seen.has(q)); prev = k; k = n; } if (out.length > 3 && seg.get(s).n.length > 1 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) < GS * 3) out.push(out[0]); return out; };
      const chains = []; for (const [k, e] of seg) if (e.n.length === 1 && !seen.has(k)) chains.push(walk(k)); for (const k of seg.keys()) if (!seen.has(k)) chains.push(walk(k));
      const lim = q => lerp(0.86, 1.1, 0.5 + 0.5 * noise(q[0] / 2, q[1] / 2, seed + 9));
      for (const c of chains) {
        if (lineLen(c) < 1.2) continue;
        let run = []; const flush = () => { if (run.length > 5 && lineLen(run) > 0.8) wfLines.push(P.simplify(chaikin(P.simplify(run, 0.02), 2), 0.004)); run = []; };
        /* a cove deeper than the smoothing: step back from the water rather than break the road */
        for (const p of c) { for (let t = 0; t < 8 && waterD(p[0], p[1]) < 0.06; t++) { const h = 0.15, gx = bil(wdS, p[0] + h, p[1]) - bil(wdS, p[0] - h, p[1]), gy = bil(wdS, p[0], p[1] + h) - bil(wdS, p[0], p[1] - h), m = Math.hypot(gx, gy) || 1; p[0] += gx / m * 0.025; p[1] += gy / m * 0.025; } if (landOk(p[0], p[1]) && eAt(p[0], p[1]) < lim(p) && !boxHit(p[0], p[1], 0.0)) run.push(p); else { if (run.length && boxHit(p[0], p[1], 0.0)) run.push(p); flush(); if (boxHit(p[0], p[1], 0.0)) run.push(p); } } flush();
      }
      wfLines.sort((a, b) => lineLen(b) - lineLen(a));
      const nm = F.oceanRoad || (F.boardwalk ? 'Ocean Avenue' : 'Waterfront Dr');
      for (const c of wfLines) { const m = c[c.length >> 1], q = cellOf(m[0], m[1]); let riv = false; if (q >= 0) for (let k = 0; k < 16 && !riv; k++) { const z = cellOf(m[0] + Math.cos(k) * 0.3, m[1] + Math.sin(k) * 0.3); if (z >= 0 && rivM[z]) riv = true; } addLine({ pts: c, kind: 'collector', name: riv ? 'River Dr' : nm, wf: true, river: riv }); }
    }
    if (port) parks.push({ id: uid('gen_qy'), cityId, kind: 'plaza', name: port.infra[0].name || 'Quayside', block: 'quay', pts: ringOf(port.reserve).slice(0, 4).map(p => [r3(p[0]), r3(p[1])]) });
    if (port && port.blvd) addLine({ pts: port.blvd, kind: 'collector', name: `${cityName} Harbour Blvd` });
    for (const b of boxes) for (const c of dryParts(ringOf(b), 0.05, 0.02)) addLine({ pts: c, kind: b.ring || 'collector', name: pickName('collector'), noAlign: true });
    function pickName(kind) { const s = SUFFIX[kind] || SUFFIX.local; return `${NAMES[Math.floor(rng() * NAMES.length)]} ${s[Math.floor(rng() * s.length)]}`; }
    mark('waterfront');

    /* ================= 7. streets traced through the field ================= */
    const HC = 0.2, HN = Math.ceil(EXT * 2 / HC) + 1, head = new Int32Array(HN * HN).fill(-1); let cap = 65536, np = 0, qx = new Float64Array(cap), qy = new Float64Array(cap), qh = new Float32Array(cap), qg = new Float32Array(cap), ql = new Int32Array(cap), qi = new Int32Array(cap), qn = new Int32Array(cap);
    const grow = () => { cap *= 2; const c = (a, T) => { const b = new T(cap); b.set(a); return b; }; qx = c(qx, Float64Array); qy = c(qy, Float64Array); qh = c(qh, Float32Array); qg = c(qg, Float32Array); ql = c(ql, Int32Array); qi = c(qi, Int32Array); qn = c(qn, Int32Array); };
    const putPt = (x, y, hx, hy, l, i) => { const a = Math.floor((x - X0) / HC), b = Math.floor((y - Y0) / HC); if (a < 0 || b < 0 || a >= HN || b >= HN) return; if (np === cap) grow(); qx[np] = x; qy[np] = y; qh[np] = hx; qg[np] = hy; ql[np] = l; qi[np] = i; const c = b * HN + a; qn[np] = head[c]; head[c] = np++; };
    /* distance to the nearest street running the same way (within 45°), or r */
    let soft = null; /* lines a main road may run closer to than its usual spacing (waterfront road, highways): id â†’ factor */
    const parallel = (x, y, hx, hy, r, self = -1, idx = 0, skip = 0, any = false) => {
      let b = r * r; const a0 = Math.max(0, Math.floor((x - r - X0) / HC)), a1 = Math.min(HN - 1, Math.floor((x + r - X0) / HC)), b0 = Math.max(0, Math.floor((y - r - Y0) / HC)), b1 = Math.min(HN - 1, Math.floor((y + r - Y0) / HC));
      for (let j = b0; j <= b1; j++) for (let i = a0; i <= a1; i++) for (let q = head[j * HN + i]; q >= 0; q = qn[q]) {
        const l = ql[q]; if (l < 0 || (l === self && Math.abs(qi[q] - idx) < skip)) continue;
        let d = (qx[q] - x) ** 2 + (qy[q] - y) ** 2; if (soft && soft.has(l)) d *= soft.get(l); if (d < b && (any || Math.abs(qh[q] * hx + qg[q] * hy) > 0.72)) b = d;
      }
      return Math.sqrt(b);
    };
    const hashLine = (pts, id) => { const q = resample(pts, 0.045); for (let i = 0; i < q.length; i++) { const a = q[Math.max(0, i - 1)], b = q[Math.min(q.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; putPt(q[i][0], q[i][1], (b[0] - a[0]) / l, (b[1] - a[1]) / l, id, i); } };
    let lineId = 0; for (const L of lines) { L.id = lineId++; hashLine(L.pts, L.id); }
    const bridges = [];
    const STEP = 0.05;
    /* can a road cross the water from here? returns the far bank */
    const cross = (x, y, hx, hy, o) => {
      let tx = 0, ty = 0; { const h = 0.12, gx = bil(wdS, x + h, y) - bil(wdS, x - h, y), gy = bil(wdS, x, y + h) - bil(wdS, x, y - h), m = Math.hypot(gx, gy); if (m > 1e-4) { tx = -gx / m; ty = -gy / m; } else { tx = hx; ty = hy; } }
      if (tx * hx + ty * hy < 0.66) return null;
      let dx = hx * 0.4 + tx * 0.6, dy = hy * 0.4 + ty * 0.6; const l = Math.hypot(dx, dy); dx /= l; dy /= l;
      for (const b of bridges) if (Math.hypot(b[0] - x, b[1] - y) < o.sp) return null;
      let was = false, sea = 0;
      for (let d = 0.04; d < maxRiver + 0.4; d += 0.04) {
        const X = x + dx * d, Y = y + dy * d, c = cellOf(X, Y); if (c < 0) return null;
        if (wet[c]) { was = true; if (seaM[c]) sea += 0.04; if (sea > (huge ? 0.9 : 0.6)) return null; }
        else if (was && wd[c] > 0.045) { if (!landOk(X, Y) || boxHit(X, Y, 0.03)) return null; bridges.push([x + dx * d / 2, y + dy * d / 2]); return [X, Y, dx, dy]; }
      }
      return null;
    };
    const cut = { mask: null }; /* where this stage's streets may run (cell → 1), and lines they end at */
    let barrier = null;
    const hitBarrier = (x0, y0, x1, y1) => {
      if (!barrier) return null; const G = barrier.G, S = barrier.S; let bt = 2;
      const a0 = G.cx(Math.min(x0, x1)), a1 = G.cx(Math.max(x0, x1)), b0 = G.cy(Math.min(y0, y1)), b1 = G.cy(Math.max(y0, y1)), dx = x1 - x0, dy = y1 - y0;
      for (let j = b0; j <= b1; j++) for (let i = a0; i <= a1; i++) for (let q = G.head[j * G.nx + i]; q >= 0; q = G.next[q]) {
        const o = G.item[q] * 4, ex = S[o + 2] - S[o], ey = S[o + 3] - S[o + 1], den = dx * ey - dy * ex; if (Math.abs(den) < 1e-12) continue;
        const t = ((S[o] - x0) * ey - (S[o + 1] - y0) * ex) / den, u = ((S[o] - x0) * dy - (S[o + 1] - y0) * dx) / den; if (t > 0.02 && t <= 1 && u >= 0 && u <= 1 && t < bt) bt = t;
      }
      return bt <= 1 ? [x0 + dx * bt, y0 + dy * bt] : null;
    };
    const march = (x, y, hx, hy, o, id, sgn, out) => {
      let i = 0; const max = o.maxSteps || 900;
      for (; i < max; i++) {
        dirAt(x, y, hx, hy); let dx = DX, dy = DY; dirAt(x + dx * STEP * 0.5, y + dy * STEP * 0.5, dx, dy); dx = DX; dy = DY;
        if (dx * hx + dy * hy < 0.8) return 'turn';
        const nx = x + dx * STEP, ny = y + dy * STEP, h = hitBarrier(x, y, nx, ny);
        if (h) { out.push(h); return 'hit'; }
        const c = cellOf(nx, ny); if (c < 0) return 'edge';
        if (o.mask && !o.mask[c]) return 'mask';
        if (o.maxE && eAt(nx, ny) > o.maxE) return 'edge';
        if (wd[c] < 0.05) {
          const b = o.bridge && cross(x, y, dx, dy, o.bridge); if (!b) return 'water';
          out.push([b[0], b[1]]); out.br = (out.br || []); out.br.push(out.length - 1); x = b[0]; y = b[1]; hx = b[2]; hy = b[3]; putPt(x, y, hx, hy, id, sgn * (i + 1)); continue;
        }
        const s = o.sep(nx, ny, dx, dy) * o.stop; if (parallel(nx, ny, dx, dy, s, id, sgn * (i + 1), s * 2.2 / STEP + 3) < s) return 'close';
        if (o.tee && i > 3 && rng() < o.tee * STEP) return 'tee';
        x = nx; y = ny; hx = dx; hy = dy; out.push([x, y]); putPt(x, y, hx, hy, id, sgn * (i + 1));
      }
      return 'long';
    };
    const trace = (x, y, hx, hy, o, L) => {
      dirAt(x, y, hx, hy); const dx = DX, dy = DY, id = lineId++, p0 = np, fw = [], bk = [];
      putPt(x, y, dx, dy, id, 0);
      const e1 = march(x, y, dx, dy, o, id, 1, fw), e0 = march(x, y, -dx, -dy, o, id, -1, bk);
      const pts = bk.slice().reverse(); pts.push([x, y]); for (const p of fw) pts.push(p);
      if (lineLen(pts) < o.minLen) { for (let q = p0; q < np; q++) if (ql[q] === id) ql[q] = -1; return null; }
      /* the pieces over water, so they can be drawn and named as bridges */
      const br = []; for (const k of fw.br || []) br.push(bk.length + 1 + k); for (const k of bk.br || []) br.push(bk.length - k);
      return addLine(Object.assign({ pts, id, br, e0, e1 }, L));
    };
    /* fill the gaps between streets that run the same way with evenly spaced ones */
    const fill = (from, o, make) => {
      const queue = from.slice(); let made = 0;
      for (let qi2 = 0; qi2 < queue.length && made < 9000; qi2++) {
        const L = queue[qi2]; if (L.noAlign) continue; const q = resample(L.pts, o.every || 0.3);
        for (let i = 0; i < q.length; i++) {
          const a = q[Math.max(0, i - 1)], b = q[Math.min(q.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 1e-6) continue;
          const hx = (b[0] - a[0]) / l, hy = (b[1] - a[1]) / l; dirAt(q[i][0], q[i][1], hx, hy); if (DX * hx + DY * hy < 0.94) continue;
          for (const s of [1, -1]) {
            const ux = -hy * s, uy = hx * s, d0 = o.sep(q[i][0] + ux * 0.06, q[i][1] + uy * 0.06, hx, hy), gm = d0 * (o.reach || 3.6); let g = -1, open = 0;
            for (let t = d0 * 0.45; t < gm; t += 0.05) {
              const x = q[i][0] + ux * t, y = q[i][1] + uy * t, c = cellOf(x, y); if (c < 0 || (o.mask && !o.mask[c]) || wet[c]) { open = t; break; }
              if (parallel(x, y, hx, hy, 0.04) < 0.039) { g = t; break; }
            }
            let n, st; if (g > 0) { n = Math.round(g / d0); st = g / n; } else { const m = open || gm; st = d0; n = Math.max(1, Math.floor(m / d0 + 0.35)); if (open && n > 1) { n = Math.round(m / d0); st = m / n; } }
            for (let k = 1; k < n; k++) {
              const x = q[i][0] + ux * st * k, y = q[i][1] + uy * st * k, c = cellOf(x, y);
              if (c < 0 || wd[c] < 0.06 || (o.mask && !o.mask[c]) || (o.maxE && eAt(x, y) > o.maxE) || !landOk(x, y)) continue;
              if (parallel(x, y, hx, hy, st * 0.72) < st * 0.7) continue;
              const N = trace(x, y, hx, hy, o, make(x, y)); if (N) { queue.push(N); made++; }
            }
          }
        }
      }
      return made;
    };

    /* main roads */
    const boxMask = new Uint8Array(NG * NG); const refreshBoxMask = () => { for (let i = 0; i < boxMask.length; i++) { boxMask[i] = 1; } for (const b of boxes) { const R = Math.hypot(b.hl, b.hw) + GS; for (let j = Math.max(0, Math.floor((b.cy - R - Y0) / GS)); j <= Math.min(NG - 1, Math.ceil((b.cy + R - Y0) / GS)); j++) for (let i = Math.max(0, Math.floor((b.cx - R - X0) / GS)); i <= Math.min(NG - 1, Math.ceil((b.cx + R - X0) / GS)); i++) if (inBox(b, X0 + (i + 0.5) * GS, Y0 + (j + 0.5) * GS, -0.005)) boxMask[j * NG + i] = 0; } };
    refreshBoxMask();
    const setBarrier = segs => { const n = segs.length / 4, G = P.makeGrid(X0, Y0, X0 + EXT * 2, Y0 + EXT * 2, 0.2); for (let i = 0; i < n; i++) G.addSeg(segs[i * 4], segs[i * 4 + 1], segs[i * 4 + 2], segs[i * 4 + 3], i, 0.002); barrier = { G, S: segs }; };
    const segsOf = list => { const s = []; for (const pts of list) for (let i = 1; i < pts.length; i++) s.push(pts[i - 1][0], pts[i - 1][1], pts[i][0], pts[i][1]); return s; };
    setBarrier(segsOf(boxes.map(b => ringOf(b))));
    const artK = ST.art * (size === 'hamlet' || size === 'town' ? 1.05 : size === 'small' ? 0.95 : 1.05) * (F.bridgeSpacing ? 0.9 : 1), jog = (x, y, a, f = 2.2) => 1 + a * noise(x * f, y * f, seed + 41);
    const sepA = (x, y) => artK * lerp(1.32, 0.88, Math.min(1, inten(x, y) * 1.6)) * jog(x, y, 0.12 + ST.jog * 0.5, 0.7);
    const brSp = F.bridgeSpacing ? F.bridgeSpacing * 0.9 : big ? 0.95 : 1.4;
    const outE = 1.12 + 0.1 * sprawl;
    const optA = { sep: sepA, stop: 0.55, minLen: Math.min(1.3, radius * 0.5), mask: boxMask, bridge: { sp: brSp }, reach: 2.6, every: 0.45, get maxE() { return this._e; }, _e: 1.8 };
    const mkA = () => { optA._e = rng() < 0.16 ? 1.75 : outE * rr(0.94, 1.12); return { kind: 'arterial', name: pickName('arterial'), approach: optA._e > 1.6 }; };
    let sx0 = cx, sy0 = cy; for (let d = 0; d < radius * 0.6 && (!landOk(sx0, sy0) || waterD(sx0, sy0) < 0.34 || boxHit(sx0, sy0, 0.05)); d += 0.05) for (let k = 0; k < 12; k++) { const x = cx + Math.cos(k * TAU / 12) * d, y = cy + Math.sin(k * TAU / 12) * d; if (landOk(x, y) && waterD(x, y) >= 0.34 && !boxHit(x, y, 0.05)) { sx0 = x; sy0 = y; break; } }
    soft = new Map(lines.filter(L => L.wf || L.noAlign || L.kind === 'collector').map(L => [L.id, 14])); for (const L of lines) if (L.kind === 'highway') soft.set(L.id, 5);
    const mains = []; { const a = angAt(sx0, sy0);
      const m1 = trace(sx0, sy0, Math.cos(a), Math.sin(a), optA, { kind: 'arterial', name: F.mainStreet || (style === 'european' ? 'High Street' : 'Main Street'), approach: true }); if (m1) mains.push(m1);
      const m2 = size === 'hamlet' && rng() < 0.4 ? null : trace(sx0, sy0, -Math.sin(a), Math.cos(a), optA, { kind: 'arterial', name: style === 'european' ? 'Cathedral Ave' : 'Central Ave', approach: true }); if (m2) mains.push(m2); }
    if (size === 'hamlet') { /* a village: a few lanes off the main street */
      const optV = { sep: (x, y) => 0.3 * jog(x, y, 0.3, 1.9), stop: 0.55, minLen: 0.3, mask: boxMask, reach: 3.4, every: 0.14, maxE: 1.05 }; fill(mains, optV, () => ({ kind: 'local', name: pickName('local') })); }
    else { fill(mains, optA, mkA); fill(lines.filter(L => L.kind === 'arterial'), optA, mkA); }
    /* the ways in: each long-distance road reaches the first main road it meets */
    const artCells = new Uint8Array(RN * RN); for (const L of lines) if (L.kind === 'arterial' || L.kind === 'highway') markCells(artCells, L.pts);
    const onMain = (x, y, bd) => { let p = null; for (const L of lines) if (L.kind === 'arterial' || L.kind === 'highway') for (let i = 1; i < L.pts.length; i++) { const a = L.pts[i - 1], b = L.pts[i], d = Math.sqrt(P.segDist2(x, y, a[0], a[1], b[0], b[1])); if (d < bd) { bd = d; const dx = b[0] - a[0], dy = b[1] - a[1], t = clamp(((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1), 0, 1); p = [a[0] + dx * t, a[1] + dy * t]; } } return p && { p, d: bd }; };
    for (const o of outward) {
      if (o.ext) { /* a highway from elsewhere always gets its last stretch, however short */
        const m = onMain(o.x, o.y, 0.7); if (m && m.d < 0.004) continue;
        if (m && !wetRuns([[o.x, o.y], m.p]).runs.length) { const L = addLine({ pts: [[o.x, o.y], m.p], kind: o.kind, name: `${cityName} Connector`, approach: true, id: lineId++ }); hashLine(L.pts, L.id); markCells(artCells, L.pts); continue; }
      } else if (artCells[clamp(Math.floor((o.y - Y0) / RS), 0, RN - 1) * RN + clamp(Math.floor((o.x - X0) / RS), 0, RN - 1)]) continue;
      const r = route([o.x, o.y], (x, y, c) => artCells[c] && eAt(x, y) < 1.15, null); if (!r || r.length < 2) continue;
      const e = onMain(r[r.length - 1][0], r[r.length - 1][1], 0.5); if (e) r[r.length - 1] = e.p;
      const c = dryParts(smoothRoute(r, 0.2), maxRiver, 0.6).pop(); if (!c || lineLen(c) < 0.3) continue;
      const L = addLine({ pts: c, kind: o.kind === 'highway' ? 'highway' : 'arterial', name: o.ext ? `${cityName} Connector` : pickName('arterial'), approach: true, id: lineId++ }); hashLine(L.pts, L.id); markCells(artCells, c);
    }
    soft = null;
    mark('arterials');

    /* ================= 8. superblocks, sites, neighbourhoods ================= */
    const planarOf = () => { const g = P.planarize(lines, { snap: 0.006, endSnap: 0.03 }); for (const E of g.edges) if (lines[E.line].approach) E.keep = true; keepTips(g); g.prune(); return g; };
    /* only the outer tips of long-distance roads may end in open country, and those that carry on a highway from elsewhere */
    function keepTips(g) { for (let n = 0; n < g.nx.length; n++) { const l = g.live(n); if (l.length === 1) { const E = g.edges[l[0]], x = g.nx[n], y = g.ny[n]; if (E.keep && eAt(x, y) < 1.25 && !extIn.some(o => Math.abs(o.x - x) < 0.06 && Math.abs(o.y - y) < 0.06)) E.keep = false; } } }
    let g1 = planarOf(), faces1 = g1.faces().filter(f => f.area > 0.02);
    /* a face's label raster lets every later step ask "which superblock is this?" in one lookup */
    const rasterFaces = (faces, out, val) => {
      for (const f of faces) {
        let y0 = 1e9, y1 = -1e9; for (const p of f.pts) { if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
        const v = val(f); for (let j = Math.max(0, Math.floor((y0 - Y0) / GS)); j <= Math.min(NG - 1, Math.floor((y1 - Y0) / GS)); j++) {
          const y = Y0 + (j + 0.5) * GS, xs = []; for (let i = 0, k = f.pts.length - 1; i < f.pts.length; k = i++) { const a = f.pts[k], b = f.pts[i]; if ((a[1] > y) !== (b[1] > y)) xs.push(a[0] + (y - a[1]) / (b[1] - a[1]) * (b[0] - a[0])); }
          xs.sort((a, b) => a - b); for (let q = 0; q + 1 < xs.length; q += 2) for (let i = Math.max(0, Math.ceil((xs[q] - X0) / GS - 0.5)); i <= Math.min(NG - 1, Math.floor((xs[q + 1] - X0) / GS - 0.5)); i++) out[j * NG + i] = v;
        }
      }
    };
    const inner = f => { /* a point well inside a face */ const c = P.centroid(f.pts); if (P.pointInPoly(c[0], c[1], f.pts)) return c; const b = P.orientedBox(f.pts); for (let r = 0; r < 60; r++) { const u = rr(-1, 1) * b.hl, v = rr(-1, 1) * b.hw, x = b.cx + b.ux * u - b.uy * v, y = b.cy + b.uy * u + b.ux * v; if (P.pointInPoly(x, y, f.pts)) return [x, y]; } return f.pts[0]; };
    const prep = faces => faces.forEach((f, i) => { f.i = i; f.c = inner(f); f.e = eAt(f.c[0], f.c[1]); f.I = inten(f.c[0], f.c[1]); f.wd = waterD(f.c[0], f.c[1]); let w = 0, n = 0; const b = P.orientedBox(f.pts); f.box = b; for (let a = -0.8; a <= 0.81; a += 0.4) for (let q = -0.8; q <= 0.81; q += 0.4) { const x = b.cx + b.ux * b.hl * a - b.uy * b.hw * q, y = b.cy + b.uy * b.hl * a + b.ux * b.hw * q; if (P.pointInPoly(x, y, f.pts)) { n++; if (isWet(x, y)) w++; } } f.wet = n ? w / n : 0; const bh = boxHit(f.c[0], f.c[1], -0.01); f.site = !!bh && f.area < bh.hl * bh.hw * 8; f.holds = boxes.some(b => P.pointInPoly(b.cx, b.cy, f.pts)); });
    prep(faces1);

    /* clear sites for the big buildings, inside one superblock and square to its streets */
    const sup = new Int32Array(NG * NG).fill(-1); rasterFaces(faces1, sup, f => f.i);
    const findSite = (hl, hw, score, margin = 0.11) => {
      let best = null;
      for (let t = 0; t < 420; t++) {
        const f = faces1[Math.floor(rng() * faces1.length)]; if (!f || f.wet > 0.3 || f.area < hl * hw * 5) continue; const b = f.box;
        const x = b.cx + b.ux * rr(-0.8, 0.8) * b.hl - b.uy * rr(-0.8, 0.8) * b.hw, y = b.cy + b.uy * rr(-0.8, 0.8) * b.hl + b.ux * rr(-0.8, 0.8) * b.hw; const c0 = cellOf(x, y); if (c0 < 0 || sup[c0] !== f.i) continue;
        const sc = score(x, y, f) + rng() * 0.25; if (best && sc >= best.sc) continue;
        const a = angAt(x, y) + (rng() < 0.5 ? Math.PI / 2 : 0), ux = Math.cos(a), uy = Math.sin(a); let ok = true;
        for (let p = -1; ok && p <= 1.001; p += 0.2) for (let q = -1; q <= 1.001; q += 0.5) { const X = x + ux * (hl + margin) * p - uy * (hw + margin) * q, Y = y + uy * (hl + margin) * p + ux * (hw + margin) * q, c = cellOf(X, Y); if (c < 0 || sup[c] !== f.i || wd[c] < 0.12 || boxHit(X, Y, 0.06)) { ok = false; break; } }
        if (ok && railLines.length) { for (const R of railLines) for (let i = 1; ok && i < R.length; i++) if (P.segDist2(x, y, R[i - 1][0], R[i - 1][1], R[i][0], R[i][1]) < (Math.hypot(hl, hw) + 0.05) ** 2) ok = false; }
        if (ok) best = { x, y, a, sc };
      }
      return best;
    };
    const site = (tag, hl, hw, score, n = 0) => { const s = findSite(hl, hw, score); if (!s) return; const res = KITS[tag](s.x, s.y, s.a, n), b = siteBox(tag, res, s.x, s.y, s.a); commit(res, b, tag, s.a, 'collector'); const L = addLine({ pts: ringOf(b), kind: 'collector', name: `${tag === 'stadium' ? 'Stadium' : tag === 'mall' ? 'Galleria' : 'Freight'} ${tag === 'ind' ? 'Pkwy' : 'Way'}`, noAlign: true, id: lineId++ }); hashLine(L.pts, L.id); };
    if (big && !A.stadium) site('stadium', 0.28, 0.22, (x, y, f) => Math.abs(f.e - 0.4) * 2);
    if (size !== 'hamlet' && size !== 'town') for (let m = (A.mall || []).length; m < (huge ? 2 : 1); m++) site('mall', 0.3, 0.22, (x, y, f) => Math.abs(f.e - 0.55 - m * 0.2) * 2, m);
    if (industrial > 0.25 && size !== 'hamlet' && size !== 'town' && !A.ind_park) site('ind', 0.32, 0.22, (x, y, f) => Math.abs(f.e - 0.72) * 1.4 + (port ? Math.hypot(x - port.landPt[0], y - port.landPt[1]) / radius : 0));
    refreshBoxMask();

    /* neighbourhoods grow outward from their centres over whole superblocks, so their edges are main roads */
    const adj = faces1.map(() => new Map()), edgeFace = new Map(); faces1.forEach(f => { for (const h of f.he) edgeFace.set(h, f.i); });
    faces1.forEach(f => { for (const h of f.he) { const o = edgeFace.get(h ^ 1); if (o == null || o === f.i) continue; const E = g1.edges[h >> 1]; adj[f.i].set(o, (adj[f.i].get(o) || 0) + E.len * (E.kind === 'highway' ? 0.35 : 1)); } });
    const urban = f => f.wet < 0.55 && f.e < 1.32 && compArea(f.c) > 1.2; function compArea(p) { const c = cellOf(p[0], p[1]); return c < 0 || wet[c] ? 0 : compN[comp[c]]; }
    const faceAt = (x, y) => { const c = cellOf(x, y); if (c >= 0 && sup[c] >= 0 && urban(faces1[sup[c]])) return sup[c]; let b = -1, bd = 1e9; for (const f of faces1) if (urban(f)) { const d = Math.hypot(f.c[0] - x, f.c[1] - y); if (d < bd) { bd = d; b = f.i; } } return bd < 2.5 ? b : -1; };
    const seeds = [], own = new Int32Array(faces1.length).fill(-1);
    const seedZ = (x, y, zone, name, cap, w = 1) => { const f = faceAt(x, y); if (f < 0 || seeds.some(s => s.f === f)) return null; const s = { f, x, y, zone, name, cap, w, i: seeds.length }; seeds.push(s); return s; };
    const coreZone = !F.noFinancial && (huge || density > 0.78) ? 'financial' : 'cbd', U = Math.max(0.7, radius * 0.16);
    const splitA = subInfo.find(q => q.split && !q.name), core0 = splitA || { x: sx0, y: sy0 };
    seedZ(core0.x, core0.y, size === 'hamlet' || size === 'town' ? 'commercial' : coreZone, F.cbdName || (big ? `${cityName} Downtown` : `${cityName} Center`), U * (huge ? 1.15 : 1.3), 1.7);
    if (port) seedZ(port.landPt[0], port.landPt[1], 'port', port.infra[0].kind === 'port_major' ? 'Harbourside Docks' : 'Waterfront', big ? 1.3 + radius * 0.1 : 0.7);
    if (station) seedZ(station.x, station.y, 'transit', F.stationQuarter || 'Station Quarter', U * 0.8);
    for (const q of subInfo) if (q.name) seedZ(q.x, q.y, q.zone, q.name, U * (q.split ? 1.2 : 0.85));
    if (historic > 0.15 && size !== 'hamlet') { const a = ang0 + rr(0.6, 2.2); for (const d of [0.24, 0.3, 0.18]) if (seedZ(sx0 + Math.cos(a) * radius * d, sy0 + Math.sin(a) * radius * d, 'historic', 'Old Quarter', U * (0.8 + historic))) break; }
    if (big) { const a = ang0 - rr(1.2, 2.4); seedZ(cx + Math.cos(a) * radius * 0.38, cy + Math.sin(a) * radius * 0.38, 'civic', 'University & Civic', U * 0.75); }
    { /* industry sits by the port and along the railway, toward the edge */
      const nI = industrial > 0.12 && size !== 'hamlet' ? 1 + (industrial > 0.45 && big ? 1 : 0) + (industrial > 0.65 && huge ? 1 : 0) : 0, nm = ['Railside Industrial', 'Eastport Logistics', 'Foundry District'], cand = [];
      for (const f of faces1) if (urban(f) && f.e > 0.42 && f.e < 1.1) { let d = 3; for (const R of railLines) for (let i = 1; i < R.length; i += 2) d = Math.min(d, Math.hypot(R[i][0] - f.c[0], R[i][1] - f.c[1])); if (port) d = Math.min(d, Math.hypot(port.landPt[0] - f.c[0], port.landPt[1] - f.c[1]) * 0.6); cand.push([d + Math.abs(f.e - 0.78) * 1.5 + rng() * 0.3, f]); }
      cand.sort((a, b) => a[0] - b[0]); let k = 0; for (const [, f] of cand) { if (k >= nI) break; if (seeds.some(s => Math.hypot(s.x - f.c[0], s.y - f.c[1]) < radius * 0.35 + 0.4)) continue; if (seedZ(f.c[0], f.c[1], 'industrial', nm[k], U * (0.8 + industrial))) k++; }
    }
    const grow1 = list => {
      const D = new Float64Array(faces1.length).fill(1e9), hp = []; for (let i = 0; i < own.length; i++) if (own[i] >= 0) D[i] = -1;
      for (const s of list) { D[s.f] = 0; own[s.f] = s.i; hp.push([0, s.f, s.i]); }
      while (hp.length) { let b = 0; for (let i = 1; i < hp.length; i++) if (hp[i][0] < hp[b][0]) b = i; const [d, f, si] = hp[b]; hp[b] = hp[hp.length - 1]; hp.pop(); if (d > D[f] || own[f] !== si) continue; const s = seeds[si];
        for (const [o, sh] of adj[f]) { const q = faces1[o]; if (!urban(q)) continue; const nd = d + Math.hypot(q.c[0] - faces1[f].c[0], q.c[1] - faces1[f].c[1]) * (sh < 0.25 ? 2 : 1) / s.w; if (Math.hypot(q.c[0] - s.x, q.c[1] - s.y) > s.cap || nd >= D[o]) continue; D[o] = nd; own[o] = si; hp.push([nd, o, si]); } }
    };
    grow1(seeds.slice());
    { const gap = Math.max(1.25, Math.min(3.1, radius * 0.34)), hoods = HOODS.slice(), mids = MIDS.slice(), take = a => a.length ? a.splice(Math.floor(rng() * a.length), 1)[0] : `${pick(NAMES)} ${pick(['Hill', 'Park', 'Heights', 'Village', 'Green', 'Row'])}`;
      const order = faces1.filter(f => own[f.i] < 0 && urban(f)).sort((a, b) => a.e - b.e), fresh = [];
      for (const f of order) { if (own[f.i] >= 0 || fresh.some(s => Math.hypot(s.x - f.c[0], s.y - f.c[1]) < gap)) continue; const mid = f.I > 0.36; const s = seedZ(f.c[0], f.c[1], mid ? (style === 'asian' ? 'asian' : 'midrise') : 'residential', take(mid ? mids : hoods), 99, rr(0.85, 1.2)); if (s) { fresh.push(s); } }
      for (const s of fresh) own[s.f] = -1; grow1(fresh); }
    const zoneOf = f => own[f.i] >= 0 ? seeds[own[f.i]].zone : null;
    mark('districts');

    /* side roads along highways and railways inside the city: streets end on them instead of at a blank verge */
    const sideRoads = (pts, off, kind, name) => {
      const q = resample(pts, 0.12), self = pts; for (const s of [1, -1]) { let run = []; const flush = () => { if (run.length > 3 && lineLen(run) > 0.5) { const L = addLine({ pts: P.simplify(run, 0.003), kind, name: name || pickName(kind), side: true, id: lineId++ }); hashLine(L.pts, L.id); } run = []; };
        for (let i = 0; i < q.length; i++) { const a = q[Math.max(0, i - 1)], b = q[Math.min(q.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, x = q[i][0] - (b[1] - a[1]) / l * off * s, y = q[i][1] + (b[0] - a[0]) / l * off * s, X = q[i][0] - (b[1] - a[1]) / l * 0.3 * s, Y = q[i][1] + (b[0] - a[0]) / l * 0.3 * s, c = cellOf(X, Y);
          let ok = c >= 0 && sup[c] >= 0 && urban(faces1[sup[c]]) && own[sup[c]] >= 0 && waterD(x, y) > 0.05 && !boxHit(x, y, 0.02);
          if (ok) for (const R of heavy) { if (R === self) continue; for (let k = 1; k < R.length; k++) if (P.segDist2(x, y, R[k - 1][0], R[k - 1][1], R[k][0], R[k][1]) < off * off * 0.7) { ok = false; break; } if (!ok) break; }
          if (ok) run.push([x, y]); else flush(); } flush(); }
    };
    const heavy = lines.filter(L => L.kind === 'highway').map(L => L.pts).concat(railLines);
    if (size !== 'hamlet') for (const p of heavy) sideRoads(p, railLines.includes(p) ? 0.05 : 0.058, 'local', railLines.includes(p) ? 'Railroad Ave' : '');

    /* ================= 9. collectors ================= */
    const spS = new Float32Array(NG * NG).fill(1.08); { const byF = faces1.map(f => ZONE_S[zoneOf(f)] || 1.08); for (let i = 0; i < sup.length; i++) if (sup[i] >= 0) spS[i] = byF[sup[i]]; blur(spS, NG, NG, Math.max(1, Math.round(0.18 / GS)), 2); }
    const zoneScale = (x, y) => { const c = cellOf(x, y); return c < 0 ? 1 : spS[c]; };
    const cMask = new Uint8Array(NG * NG); for (let i = 0; i < cMask.length; i++) cMask[i] = sup[i] >= 0 && urban(faces1[sup[i]]) ? boxMask[i] : 0;
    const wfSegs = segsOf(wfLines).concat(segsOf(boxes.map(b => ringOf(b))), segsOf(lines.filter(L => L.side).map(L => L.pts)));
    const railSeg = segsOf(railLines), hwSeg = segsOf(lines.filter(L => L.kind === 'highway').map(L => L.pts));
    const corridor = (mask, segs, w) => { for (let q = 0; q < segs.length; q += 4) { const [a, b, c, d] = [segs[q], segs[q + 1], segs[q + 2], segs[q + 3]]; for (let j = Math.max(0, Math.floor((Math.min(b, d) - w - Y0) / GS)); j <= Math.min(NG - 1, Math.floor((Math.max(b, d) + w - Y0) / GS)); j++) for (let i = Math.max(0, Math.floor((Math.min(a, c) - w - X0) / GS)); i <= Math.min(NG - 1, Math.floor((Math.max(a, c) + w - X0) / GS)); i++) if (P.segDist2(X0 + (i + 0.5) * GS, Y0 + (j + 0.5) * GS, a, b, c, d) < w * w) mask[j * NG + i] = 0; } };
    if (size !== 'hamlet' && size !== 'town') {
      /* only streets that meet the outer edge of the built-up area stop there */
      const rim = []; faces1.forEach(f => { if (!urban(f)) return; for (const h of f.he) { const o = edgeFace.get(h ^ 1); if (o != null && urban(faces1[o])) continue; const Q = g1.edges[h >> 1].pts; for (let i = 2; i < Q.length; i += 2) rim.push(Q[i - 2], Q[i - 1], Q[i], Q[i + 1]); } });
      setBarrier(wfSegs.concat(rim)); const m2 = cMask.slice(); corridor(m2, hwSeg, 0.03);
      const sepC = (x, y) => 0.47 * lerp(1.12, 0.94, inten(x, y)) * Math.max(1, zoneScale(x, y) * 0.8) * jog(x, y, 0.08 + ST.jog * 0.35, 1.1);
      const optC = { sep: sepC, stop: 0.56, minLen: 0.45, mask: m2, reach: 3.2, every: 0.3, tee: ST.tee * 0.6, bridge: F.bridgeSpacing ? { sp: brSp } : null };
      const mkC = () => ({ kind: 'collector', name: pickName('collector') });
      fill(lines.filter(L => L.kind === 'arterial' || L.wf), optC, mkC);
    }
    mark('collectors');

    /* ================= 10. which blocks are built up, big parks ================= */
    const g2 = planarOf(), faces2 = g2.faces().filter(f => f.area > 0.004); prep(faces2);
    const fr2 = new Float32Array(faces2.length); let nPark = 0;
    faces2.forEach(f => {
      const c = cellOf(f.c[0], f.c[1]), s = c >= 0 ? sup[c] : -1; f.sup = s; f.own = s >= 0 ? own[s] : -1; f.zone = f.own >= 0 ? seeds[f.own].zone : null;
      const n = 0.5 + 0.5 * (0.7 * noise(f.c[0] / 1.7, f.c[1] / 1.7, seed + 77) + 0.3 * noise(f.c[0] * 1.9, f.c[1] * 1.9, seed + 78)); fr2[f.i] = n;
      f.dev = f.own >= 0 && f.wet < 0.4 && !f.site && f.area < 3 && 1 - sstep(0.78, 1.28, f.e) > n * 0.92 + 0.02;
    });
    /* a built-up block with no built-up neighbour is a scrap: leave it out; a hole in the city is filled in */
    const adj2 = faces2.map(() => []), ef2 = new Map(); faces2.forEach(f => { for (const h of f.he) ef2.set(h, f.i); }); faces2.forEach(f => { for (const h of f.he) { const o = ef2.get(h ^ 1); if (o != null && o !== f.i) adj2[f.i].push(o); } });
    for (let p = 0; p < 2; p++) for (const f of faces2) { let y = 0, n = 0; for (const o of adj2[f.i]) { n++; if (faces2[o].dev || faces2[o].site) y++; } if (f.dev && !y) f.dev = false; else if (!f.dev && f.own >= 0 && !f.site && f.wet < 0.4 && f.e < 1.15 && n > 2 && y / n > 0.7) f.dev = true; }
    const greens = [], holdsSite = f => !!boxHit(f.c[0], f.c[1], 0.02) || f.pts.some(p => boxHit(p[0], p[1], 0.04)); /* no park round a station or a stadium */
    const bigPark = (type, name, area, score, merge = 1) => {
      let b = null; for (const f of faces2) { if (!f.dev || f.park || f.site || f.holds || f.wet > 0.1 || f.box.hw < 0.12 || holdsSite(f)) continue; const sc = score(f) + Math.abs(Math.log(f.area / area)) * 0.5 + rng() * 0.12; if (f.zone === 'industrial' || f.zone === 'port') continue; if (greens.some(q => Math.hypot(q.c[0] - f.c[0], q.c[1] - f.c[1]) < radius * 0.16 + 0.3)) continue; if (!b || sc < b.sc) b = { sc, f }; }
      if (!b) return; const G = { type, name, faces: [b.f.i], c: b.f.c, area: b.f.area }; b.f.park = G; nPark++;
      /* a large park takes in the next block too, and the street between them goes */
      for (let m = 0; m < merge && G.area < area * 0.75; m++) { let nb = null; for (const fi of G.faces) for (const h of faces2[fi].he) { const E = g2.edges[h >> 1], o = ef2.get(h ^ 1); if (E.kind !== 'collector' || o == null) continue; const q = faces2[o]; if (q.park || !q.dev || q.holds || q.wet > 0.1 || holdsSite(q)) continue; if (!nb || E.len > nb.l) nb = { l: E.len, q }; } if (!nb) break; nb.q.park = G; G.faces.push(nb.q.i); G.area += nb.q.area; }
      greens.push(G);
    };
    if (size !== 'hamlet') {
      const S = Math.min(1.3, radius * 0.11 * (0.7 + greenery));
      bigPark('park', `${cityName} Central Park`, S * S * 0.8, f => Math.abs(f.e - 0.3) * 4 + (f.zone === 'financial' || f.zone === 'cbd' ? 0.5 : 0), big ? 2 : 0);
      if (big || greenery > 0.45) bigPark('botanical', `${cityName} Botanical Gardens`, 0.18, f => Math.abs(f.e - 0.42) * 2, 0);
      if (big) bigPark('sports', `${cityName} Athletic Fields`, 0.2, f => Math.abs(f.e - 0.62) * 2, 0);
      if (greenery > 0.28) bigPark('woodland', `${cityName} Forest Preserve`, big ? 0.7 : 0.3, f => Math.abs(f.e - 0.88) * 2, 2);
      const more = Math.round(greenery * (huge ? 9 : big ? 5 : 2)); for (let i = 0; i < more; i++) bigPark(i % 3 === 2 ? 'woodland' : 'park', `${pick(NAMES)} ${pick(['Park', 'Common', 'Gardens', 'Green'])}`, rr(0.12, 0.35), f => Math.abs(f.e - rr(0.3, 0.95)) * 1.2, 1);
    }

    /* ================= 11. local streets ================= */
    const labels = new Int32Array(NG * NG).fill(-1); rasterFaces(faces2, labels, f => f.dev && !f.park ? f.i : -2);
    if (detail !== 'major') {
      const lm = new Uint8Array(NG * NG); for (let i = 0; i < lm.length; i++) lm[i] = labels[i] >= 0 ? boxMask[i] : 0;
      corridor(lm, hwSeg, 0.05); corridor(lm, railSeg, 0.04);
      const rim = []; faces2.forEach(f => { if (!f.dev || f.park) return; for (const h of f.he) { const o = ef2.get(h ^ 1), E = g2.edges[h >> 1]; if (E.kind === 'highway' || (o != null && faces2[o].dev && !faces2[o].park)) continue; const Q = E.pts; for (let i = 2; i < Q.length; i += 2) rim.push(Q[i - 2], Q[i - 1], Q[i], Q[i + 1]); } });
      setBarrier(wfSegs.concat(rim));
      const axA = [Math.cos(ang0), Math.sin(ang0)], alley = F.alleys ? 0.9 : 1;
      const sepL = (x, y, hx, hy) => {
        const I = inten(x, y), z = zoneScale(x, y), s = ST.s * lerp(1.2, 0.95, Math.min(1, I * 1.5)) * z * (I > 0.6 ? alley : 1) * jog(x, y, ST.jog * (0.6 + imperfection), 2.6);
        const u = clamp(noise(x / 3.3, y / 3.3, seed + 60) * 4, -1, 1), along = Math.abs(hx * axA[0] + hy * axA[1]) > 0.707 ? u : -u, asp = lerp(ST.asp, 1.35, sstep(1.4, 2, z));
        return s * Math.pow(asp, (1 - along) / 2);
      };
      const optL = { sep: sepL, stop: 0.56, minLen: 0.13, mask: lm, reach: 3.4, every: 0.22, tee: ST.tee };
      fill(lines.filter(L => L.kind !== 'highway'), optL, () => ({ kind: 'local', name: pickName('local') }));
    }
    mark('locals');

    /* ================= 12. one clean graph ================= */
    /* bridges become roads of their own, so they can carry a name */
    { let n = 0; for (const L of lines.slice()) if (L.br && L.br.length) { const br = L.br.slice().sort((a, b) => b - a); for (const k of br) { if (k < 1 || k >= L.pts.length) continue; const a = L.pts[k - 1], b = L.pts[k]; n++; lines.push({ pts: [a, b], kind: L.kind, name: `${cityName} ${F.bridgeWord || 'Bridge'} ${n}`, bridge: true, id: lineId++ }); const tail = Object.assign({}, L, { pts: L.pts.slice(k), br: null }); L.pts = L.pts.slice(0, k); if (tail.pts.length > 1) lines.push(tail); } } }
    for (let i = lines.length - 1; i >= 0; i--) if (lines[i].pts.length < 2) lines.splice(i, 1);
    const g = P.planarize(lines, { snap: 0.007, endSnap: 0.03 });
    for (const E of g.edges) if (lines[E.line].approach) E.keep = true;
    /* streets inside parks go */
    const pm = new Uint8Array(NG * NG); if (greens.length) { const lab = new Int32Array(NG * NG).fill(-1); rasterFaces(faces2.filter(f => f.park), lab, f => greens.indexOf(f.park)); for (const E of g.edges) if (E.kind === 'local' || E.kind === 'collector') { const Q = E.pts, k = Q.length > 4 ? (Q.length >> 2) * 2 : 0, x = k ? Q[k] : (Q[0] + Q[Q.length - 2]) / 2, y = k ? Q[k + 1] : (Q[1] + Q[Q.length - 1]) / 2, nx = -(Q[Q.length - 1] - Q[1]), ny = Q[Q.length - 2] - Q[0], l = Math.hypot(nx, ny) || 1, a = cellOf(x + nx / l * 0.07, y + ny / l * 0.07), b = cellOf(x - nx / l * 0.07, y - ny / l * 0.07); if (a >= 0 && b >= 0 && lab[a] >= 0 && lab[a] === lab[b]) E.dead = true; } void pm; }
    keepTips(g); g.prune(); g.collapse(0.03); g.prune();
    /* scraps not joined to the main network */
    const dropIslands = () => { const c = new Int32Array(g.nx.length).fill(-1), len = []; for (let s = 0; s < c.length; s++) { if (c[s] >= 0 || !g.deg(s)) continue; const id = len.length; let L = 0; const st = [s]; c[s] = id; while (st.length) { const n = st.pop(); for (const e of g.live(n)) { const E = g.edges[e], o = E.a === n ? E.b : E.a; L += E.len / 2; if (c[o] < 0) { c[o] = id; st.push(o); } } } len.push(L); } let b = 0; len.forEach((l, i) => { if (l > len[b]) b = i; }); for (const E of g.edges) if (!E.dead && c[E.a] !== b) E.dead = true; };
    dropIslands();
    /* slivers: a block too thin or small to hold a building loses its least important street */
    for (let pass = 0; pass < 3; pass++) {
      const F3 = g.faces(), ef = new Map(); F3.forEach((f, i) => { if (f.area > 0) for (const h of f.he) ef.set(h, i); }); let n = 0;
      const touched = new Set();
      F3.forEach((f, i) => {
        if (f.area <= 0 || f.he.length < 2 || touched.has(i)) return; const thick = 2 * f.area / f.per; if (f.area > 0.0062 && thick > 0.026) return;
        let b = -1, bs = -1; for (const h of f.he) { const E = g.edges[h >> 1], o = ef.get(h ^ 1); if (E.dead || E.keep || E.kind === 'highway' || lines[E.line].bridge || o == null || o === i || touched.has(o)) continue; const s = E.len * (E.kind === 'local' ? 3 : E.kind === 'collector' ? 1 : 0.2); if (s > bs) { bs = s; b = h; } }
        if (b >= 0) { g.kill(b >> 1); touched.add(i); touched.add(ef.get(b ^ 1)); n++; }
      });
      g.prune(); if (!n) break;
    }
    /* main roads that only cross open country are thinned out, so the city doesn't sit in an empty grid */
    { const F3 = g.faces(), dv = new Map(); F3.forEach(f => { if (f.area <= 0) return; const c = inner(f), q = cellOf(c[0], c[1]), l = q >= 0 ? labels[q] : -1; f.dev = l >= 0 || (l === -2 && faceLabelPark(c)) || !!boxHit(c[0], c[1], -0.01); for (const h of f.he) dv.set(h, f.dev); });
      /* the edge of town is ragged: single blocks along it are still fields, and those behind them now and then too */
      if (size !== 'hamlet') { const live = F3.filter(f => f.area > 0 && f.dev); live.forEach(f => { f.c = inner(f); });
        for (const p of [0.5, 0.42, 0.3, 0.2]) { const drop = []; for (const f of live) { if (!f.dev || f.area > 0.2 || eAt(f.c[0], f.c[1]) < 0.5 || boxHit(f.c[0], f.c[1], 0.03) || faceLabelPark(f.c)) continue; const open = f.he.filter(h => { const E = g.edges[h >> 1], L = lines[E.line]; return !dv.get(h ^ 1) && !E.keep && !L.wf && !L.bridge && (E.kind === 'local' || E.kind === 'collector'); }); if (!open.length) continue;
            const n = 0.5 + 0.5 * noise(f.c[0] * 1.55, f.c[1] * 1.55, seed + 91), r = P.h21(Math.round(f.c[0] * 50) + seed % 977, Math.round(f.c[1] * 50)); if (n * 0.6 + r * 0.4 < p) drop.push(f); }
          for (const f of drop) { f.dev = false; for (const h of f.he) dv.set(h, false); } for (const f of drop) for (const h of f.he) if (!dv.get(h ^ 1)) { const E = g.edges[h >> 1], L = lines[E.line]; if (!E.keep && !L.wf && !L.bridge && (E.kind === 'local' || E.kind === 'collector')) E.dead = true; } } }
      g.edges.forEach((E, i) => { if (E.dead || E.keep || E.kind === 'highway' || lines[E.line].bridge) return; if (!dv.get(i * 2) && !dv.get(i * 2 + 1)) { const L = lines[E.line], h = P.h21(L.id | 0, seed & 65535); const m = (E.pts[0] + E.pts[E.pts.length - 2]) / 2, k = (E.pts[1] + E.pts[E.pts.length - 1]) / 2; if (L.wf ? eAt(m, k) > 0.9 : h > 0.22) E.dead = true; } }); }
    function faceLabelPark(c) { for (const G of greens) for (const i of G.faces) if (P.pointInPoly(c[0], c[1], faces2[i].pts)) return true; return false; }
    keepTips(g); g.prune(); dropIslands(); g.collapse(0.026); g.prune();
    mark('graph');

    /* ================= 13. blocks: parks and squares ================= */
    const F4 = g.faces().filter(f => f.area > 0.002); F4.forEach((f, i) => { f.i = i; f.c = inner(f); });
    const ring3 = pts => P.simplify(pts.concat([pts[0]]), 0.004).slice(0, -1).map(p => [r3(p[0]), r3(p[1])]);
    const PK = { park: 'park', woodland: 'woodland', botanical: 'botanical', sports: 'park', square: 'plaza' };
    const emitPark = (f, type, name) => { const pts = ring3(f.pts); if (pts.length < 3) return; parks.push({ id: uid('gen_pk'), cityId, kind: PK[type] || 'park', name, block: type, pts }); f.used = true; };
    for (const G of greens) for (const f of F4) if (!f.used && G.faces.some(i => P.pointInPoly(f.c[0], f.c[1], faces2[i].pts)) && f.area > G.area * 0.12) emitPark(f, G.type, G.name);
    { /* small parks and squares: every neighbourhood has one within a short walk */
      const small = [], want = size === 'hamlet' ? 1 : Math.round((0.35 + greenery) * radius * radius * 0.42) + 2, sp = lerp(1.15, 0.7, greenery);
      const cand = F4.filter(f => !f.used && f.area > 0.012 && f.area < 0.09 && 2 * f.area / f.per > 0.036).map(f => { const q = cellOf(f.c[0], f.c[1]), l = q >= 0 ? labels[q] : -1; return { f, l, s: rng() }; }).filter(q => q.l >= 0 && !boxHit(q.f.c[0], q.f.c[1], 0));
      cand.sort((a, b) => a.s - b.s);
      for (const { f, l } of cand) { if (small.length >= want) break; const z = faces2[l].zone; if (z === 'industrial' || z === 'port') continue; if (small.some(q => Math.hypot(q[0] - f.c[0], q[1] - f.c[1]) < sp) || greens.some(q => Math.hypot(q.c[0] - f.c[0], q.c[1] - f.c[1]) < 0.5)) continue; small.push(f.c); const sq = inten(f.c[0], f.c[1]) > 0.5; emitPark(f, sq ? 'square' : rng() < 0.16 ? 'sports' : 'park', `${pick(NAMES)} ${sq ? pick(['Square', 'Plaza', 'Place']) : pick(['Park', 'Green', 'Playground', 'Gardens'])}`); }
    }
    if (F.rotunda) { let b = null; for (const f of F4) { if (f.used || f.area < 0.012 || f.area > 0.08) continue; const d = Math.hypot(f.c[0] - sx0, f.c[1] - sy0); if (!b || d < b.d) b = { d, f }; } if (b) { emitPark(b.f, 'square', F.rotundaName || `${cityName} Rotunda`); const R = Math.min(0.07, Math.sqrt(b.f.area) * 0.3), pts = []; for (let k = 0; k < 24; k++) pts.push([r3(b.f.c[0] + Math.cos(k / 24 * TAU) * R), r3(b.f.c[1] + Math.sin(k / 24 * TAU) * R)]); parks.push({ id: uid('gen_ro'), cityId, kind: 'civic_hall', name: F.rotundaName || 'Rotunda', color: [0.82, 0.79, 0.72], pts }); } }
    /* the strip between the waterfront road and the water: promenade or park (the shader trims it at the real shore) */
    { const strip = (pts, off) => { const o = []; for (let i = 0; i < pts.length; i++) { const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; o.push([pts[i][0] - (b[1] - a[1]) / l * off, pts[i][1] + (b[0] - a[0]) / l * off]); } return o; };
      for (const L of g.toLines(0.004)) { const S = lines[L.line]; if (!S || !S.wf || lineLen(L.pts) < 0.5) continue; const q = P.simplify(L.pts, 0.012), m = q[q.length >> 1], n = strip(q, 0.06)[q.length >> 1], s = waterD(n[0], n[1]) < waterD(m[0], m[1]) ? 1 : -1, w = wfOff + 0.075;
        /* it narrows to nothing where the road leaves the water */
        const cum = [0]; for (let i = 1; i < q.length; i++) cum.push(cum[i - 1] + Math.hypot(q[i][0] - q[i - 1][0], q[i][1] - q[i - 1][1])); const tot = cum[cum.length - 1], full = strip(q, w * s), far = full.map((p, i) => { const t = Math.sqrt(clamp(Math.min(cum[i], tot - cum[i]) / 0.3, 0, 1)) || 0.02; return [q[i][0] + (p[0] - q[i][0]) * t, q[i][1] + (p[1] - q[i][1]) * t]; });
        for (let i = 0; i < q.length - 1;) { let j = i, l = 0; while (j < q.length - 1 && l < 1.6) { l += Math.hypot(q[j + 1][0] - q[j][0], q[j + 1][1] - q[j][1]); j++; } const c = q.slice(i, j + 1), mid = c[c.length >> 1], hot = inten(mid[0], mid[1]) > 0.42 || F.boardwalk; parks.push({ id: uid('gen_wf'), cityId, kind: hot ? 'plaza' : 'park', name: hot ? (F.boardwalkName || 'Promenade') : 'Shore Park', block: 'shore', pts: c.concat(far.slice(i, j + 1).reverse()).map(p => [r3(p[0]), r3(p[1])]) }); i = j; } } }

    /* ================= 14. districts: outlines along the streets ================= */
    { const half = new Map(); faces1.forEach(f => { const o = own[f.i]; if (o < 0) return; let any = false; for (const q of faces2) if (q.sup === f.i && (q.dev || q.park || q.site)) { any = true; break; } if (!any) return; f.live = true; });
      faces1.forEach(f => { if (!f.live) return; const o = own[f.i]; for (const h of f.he) { const t = edgeFace.get(h ^ 1); if (t != null && faces1[t].live && own[t] === o) continue; const E = g1.edges[h >> 1], a = h & 1 ? E.b : E.a; if (!half.has(o)) half.set(o, new Map()); const m = half.get(o); if (!m.has(a)) m.set(a, []); m.get(a).push(h); } });
      for (const [o, m] of half) { let best = null; for (;;) { let s = null; for (const [, v] of m) if (v.length) { s = v; break; } if (!s) break; const pts = []; let h = s.pop(), guard = 0; while (h != null && guard++ < 5000) { const E = g1.edges[h >> 1], Q = E.pts; if (h & 1) for (let i = Q.length - 2; i >= 2; i -= 2) pts.push([Q[i], Q[i + 1]]); else for (let i = 0; i < Q.length - 2; i += 2) pts.push([Q[i], Q[i + 1]]); const e = h & 1 ? E.a : E.b, v = m.get(e); h = v && v.length ? v.pop() : null; } const a = pts.length > 2 ? Math.abs(P.polyArea(pts)) : 0; if (!best || a > best.a) best = { a, pts }; }
        if (!best || best.a < 0.05) continue; const s = seeds[o]; districts.push({ id: `dist_${seed}_${cityId || 'c'}_${o}`, cityId, name: s.name, zone: s.zone, style: s.zone, ang: +angAt(s.x, s.y).toFixed(3), pts: P.simplify(best.pts.concat([best.pts[0]]), 0.012).slice(0, -1).map(p => [r3(p[0]), r3(p[1])]) }); } }
    mark('blocks');

    /* ================= 15. transit along the main roads ================= */
    const TR = F.transit || (includeMetro && radius >= 4 ? { kind: 'subway', lines: size === 'megacity' ? 4 : huge ? 3 : 2 } : null);
    if (TR && TR.lines > 0) {
      const name = TR.name || `${cityName} Metro`, reach = TR.reach ?? 0.8, spacing = TR.stopEvery ?? 1.2, N = g.nx.length, usedE = new Set(), stops = [];
      const nodeNear = (x, y) => { let b = -1, bd = 1e9; for (let n = 0; n < N; n++) { const d = Math.hypot(g.nx[n] - x, g.ny[n] - y); if (d < bd && g.live(n).some(e => g.edges[e].kind === 'arterial')) { bd = d; b = n; } } return b; };
      const walk = (a, b) => { const D = new Float64Array(N).fill(1e9), from = new Int32Array(N).fill(-1), hp = [[0, a]]; D[a] = 0; const up = v => { let i = hp.push(v) - 1; while (i) { const p = (i - 1) >> 1; if (hp[p][0] <= hp[i][0]) break; [hp[p], hp[i]] = [hp[i], hp[p]]; i = p; } }, dn = () => { const r = hp[0], l = hp.pop(); if (hp.length) { hp[0] = l; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= hp.length) break; if (c + 1 < hp.length && hp[c + 1][0] < hp[c][0]) c++; if (hp[c][0] >= hp[i][0]) break; [hp[c], hp[i]] = [hp[i], hp[c]]; i = c; } } return r; };
        while (hp.length) { const [d, n] = dn(); if (d > D[n]) continue; if (n === b) break; for (const e of g.live(n)) { const E = g.edges[e]; if (E.kind === 'highway') continue; const o = E.a === n ? E.b : E.a, nd = d + E.len * (E.kind === 'arterial' ? 1 : E.kind === 'collector' ? 2.4 : 5) * (usedE.has(e) ? 1.7 : 1) + 0.02; if (nd < D[o]) { D[o] = nd; from[o] = e; up([nd, o]); } } }
        if (D[b] > 1e8) return null; const es = []; for (let n = b; n !== a;) { const e = from[n]; es.push([e, n]); const E = g.edges[e]; n = E.a === n ? E.b : E.a; } es.reverse(); const pts = [[g.nx[a], g.ny[a]]]; for (const [e, n] of es) { usedE.add(e); const E = g.edges[e], Q = E.pts; if (E.b === n) for (let i = 2; i < Q.length; i += 2) pts.push([Q[i], Q[i + 1]]); else for (let i = Q.length - 4; i >= 0; i -= 2) pts.push([Q[i], Q[i + 1]]); } return pts; };
      /* a stop is called after the street that crosses the line there */
      const used = new Set(), stopName = (x, y, along) => {
        let n = -1, bd = 0.0036; for (let i = 0; i < N; i++) { const d = (g.nx[i] - x) ** 2 + (g.ny[i] - y) ** 2; if (d < bd) { bd = d; n = i; } } if (n < 0) return `${pick(NAMES)} Square`;
        const opts = g.live(n).map(e => g.edges[e]).filter(E => E.kind !== 'highway' && lines[E.line].name).map(E => { const Q = E.pts, l = Math.hypot(Q[Q.length - 2] - Q[0], Q[Q.length - 1] - Q[1]) || 1; return { s: lines[E.line].name, c: Math.abs((Q[Q.length - 2] - Q[0]) / l * along[0] + (Q[Q.length - 1] - Q[1]) / l * along[1]) }; }).sort((a, b) => a.c - b.c);
        const o = opts.find(q => !used.has(q.s)), s = o ? o.s : `${pick(NAMES)} ${pick(['Square', 'Cross', 'Junction', 'Gate'])}`; used.add(s); return s;
      };
      const put = (pts, nm) => { if (!pts || lineLen(pts) < 0.6) return; extra.push({ id: uid('gen_m'), cityId, kind: 'metro', name: nm, sub: TR.kind === 'subway' ? 1 : 0, pts: P.simplify(pts, 0.004).map(p => [r3(p[0]), r3(p[1])]) }); let acc = spacing * 0.4; for (let i = 1; i < pts.length; i++) { const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); acc += l; if (acc < spacing || isWet(pts[i][0], pts[i][1]) || stops.some(q => Math.hypot(q[0] - pts[i][0], q[1] - pts[i][1]) < spacing * 0.6)) continue; acc = 0; stops.push(pts[i]); infra.push({ id: uid('inf_m'), cityId, kind: 'station_local', name: stopName(pts[i][0], pts[i][1], [(pts[i][0] - pts[i - 1][0]) / (l || 1), (pts[i][1] - pts[i - 1][1]) / (l || 1)]), line: nm, x: r3(pts[i][0]), y: r3(pts[i][1]) }); } };
      const c = nodeNear(sx0, sy0), nL = TR.loop ? TR.lines - 1 : TR.lines;
      if (TR.loop) { const ps = []; for (let k = 0; k < 6; k++) { const th = ang0 + k / 6 * TAU, r = fpAt(th) * 0.42; ps.push(nodeNear(cx + Math.cos(th) * r, cy + Math.sin(th) * r)); } let pts = []; for (let k = 0; k < 6; k++) if (ps[k] >= 0 && ps[(k + 1) % 6] >= 0 && ps[k] !== ps[(k + 1) % 6]) { const w = walk(ps[k], ps[(k + 1) % 6]); if (w) pts = pts.concat(pts.length ? w.slice(1) : w); } put(pts, `${name} Loop`); }
      for (let k = 0; k < nL && c >= 0; k++) { const th = (riverAng != null ? riverAng + Math.PI / 2 : ang0) + (k + rr(-0.15, 0.15)) / nL * Math.PI, ends = [0, 1].map(s => { const t = th + s * Math.PI; for (let q = reach; q > 0.2; q -= 0.08) { const x = cx + Math.cos(t) * fpAt(t) * q, y = cy + Math.sin(t) * fpAt(t) * q; if (landOk(x, y)) return nodeNear(x, y); } return -1; }), mid = k === 0 ? c : nodeNear(sx0 + rr(-0.12, 0.12) * radius, sy0 + rr(-0.12, 0.12) * radius); if (ends[0] < 0 || ends[1] < 0 || ends[0] === ends[1]) continue; const a = ends[0] !== mid ? walk(ends[0], mid) : [], b = ends[1] !== mid ? walk(mid, ends[1]) : []; if (a && b) put(a.concat(a.length ? b.slice(1) : b), `${name} Line ${k + 1}`); }
    }

    /* ================= 16. airport, river landings ================= */
    if (includeAirport) {
      const ap = lib.generateAirport({ cx, cy, radius, cityId, cityName, tier: big ? 'intl' : 'reg', windDeg, land, sdfBil, elevL, EW, EH, W, H, seed, findSite: true, connect: false, avoid: (x, y) => eAt(x, y) < 1.35 });
      if (ap.parks.length) {
        parks.push(...ap.parks); extra.push(...ap.roads); districts.push(...ap.districts); infra.push(...ap.infra);
        const polys = ap.districts.map(d => d.pts).filter(q => q && q.length > 2), on = (x, y) => polys.some(q => P.pointInPoly(x, y, q)); for (const E of g.edges) if (!E.dead && (on(g.nx[E.a], g.ny[E.a]) || on(g.nx[E.b], g.ny[E.b]))) E.dead = true; g.prune();
        let b = null; for (let n = 0; n < g.nx.length; n++) { const d = Math.hypot(g.nx[n] - ap.entrance[0], g.ny[n] - ap.entrance[1]); if ((!b || d < b.d) && g.live(n).some(e => g.edges[e].kind !== 'local')) b = { d, n }; }
        if (b) { const q = [g.nx[b.n], g.ny[b.n]], inR = Math.abs(ap.entrance[0] - cx) < EXT - 0.3 && Math.abs(ap.entrance[1] - cy) < EXT - 0.3, r = inR ? route(ap.entrance, q, (x, y) => on(x, y) ? 30 : 0) : [ap.entrance, q]; if (r) extra.push({ id: uid('gen_ap'), cityId, kind: 'arterial', name: `${cityName} Airport Pkwy`, pts: smoothRoute(r, 0.2).map(p => [r3(p[0]), r3(p[1])]) }); }
      }
    }
    if (course.length && size !== 'hamlet') {
      const c = course.reduce((a, b) => b.filter(p => eAt(p[0], p[1]) < 0.9).length > a.filter(p => eAt(p[0], p[1]) < 0.9).length ? b : a), q = c.map((p, i) => i).filter(i => eAt(c[i][0], c[i][1]) < 0.85 && i > 1 && i < c.length - 2), nS = q.length > 10 ? F.ferryStops || (big ? 3 : 1) : 0;
      const rect = (x, y, ux, uy, hl, hw) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => [r3(x + ux * hl * a - uy * hw * b), r3(y + uy * hl * a + ux * hw * b)]);
      for (let k = 0; k < nS; k++) { const i = q[Math.floor((k + 0.5) / nS * q.length)], p = c[i], a = c[i - 2], b = c[i + 2], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, ux = (b[0] - a[0]) / l, uy = (b[1] - a[1]) / l, s = k % 2 ? 1 : -1, h = p[2]; if (h < 0.05 || bridges.some(z => Math.hypot(z[0] - p[0], z[1] - p[1]) < 0.15)) continue;
        /* a gangway out from the bank, the landing stage at its end, and a boat alongside */
        const out = d => [p[0] - uy * s * (h - d), p[1] + ux * s * (h - d)], [x, y] = out(0.05), g0 = out(0.005), bt = out(0.07), nm = `${F.ferryName || cityName + ' River Ferry'} Landing`;
        parks.push({ id: uid('rv_gw'), cityId, kind: 'pier', name: nm, pts: rect(g0[0], g0[1], -uy, ux, 0.045, 0.004) }, { id: uid('rv_fs'), cityId, kind: 'pier', name: nm, pts: rect(x, y, ux, uy, 0.036, 0.0085) }, { id: uid('rv_bt'), cityId, kind: 'ship_ferry', name: 'River Ferry', pts: rect(bt[0], bt[1], ux, uy, 0.026, 0.0075) }); infra.push({ id: uid('inf_fs'), cityId, kind: F.ferryStops ? 'ferry_term' : 'marina', name: F.ferryStops ? `${F.ferryName || 'River Ferry'} ${k + 1}` : `${cityName} River Landing`, x: r3(x), y: r3(y) }); }
    }

    /* ================= 17. result ================= */
    const roads = [];
    for (const L of g.toLines(0.0022)) {
      const S = lines[L.line], pts = L.pts.map(p => [r3(p[0]), r3(p[1])]).filter((p, i, a) => !i || p[0] !== a[i - 1][0] || p[1] !== a[i - 1][1]); if (pts.length < 2) continue;
      const o = { id: uid('gen_r'), cityId, kind: L.kind, name: S.name || '', pts }; if (S.shield) o.shield = S.shield; if (S.bridge) o.bridge = 1; roads.push(o);
    }
    if (F.stationName) { const s = infra.find(f => f.kind === 'station_main') || infra.find(f => f.kind === 'station_local' && /Central|Metro/.test(f.name || '')); if (s) s.name = F.stationName; }
    if (F.mallName) { const s = infra.find(f => f.kind === 'mall'); if (s) s.name = F.mallName; }
    if (F.portName) { const s = infra.find(f => f.kind === 'port_major' || f.kind === 'ferry_term' || f.kind === 'marina'); if (s) s.name = F.portName; }
    const footprintPts = fpR.map((r, k) => [r3(cx + Math.cos(k / NF * TAU) * r), r3(cy + Math.sin(k / NF * TAU) * r)]);
    mark('total');
    /* whatever the clean-up above did, every highway from elsewhere ends on one of the city's main roads */
    for (const o of extIn) if (auto(o.r)) {
      let b = null, bd = 1.6; for (const pass of [['highway', 'arterial'], ['collector', 'local']]) { if (b) break; for (const R of roads) if (pass.includes(R.kind)) for (let i = 1; i < R.pts.length; i++) { const a = R.pts[i - 1], c = R.pts[i], d = Math.sqrt(P.segDist2(o.x, o.y, a[0], a[1], c[0], c[1])); if (d < bd) { const dx = c[0] - a[0], dy = c[1] - a[1], t = clamp(((o.x - a[0]) * dx + (o.y - a[1]) * dy) / (dx * dx + dy * dy || 1), 0, 1), p = [r3(a[0] + dx * t), r3(a[1] + dy * t)]; if (d < 0.05 || !wetRuns([[o.x, o.y], p]).runs.length) { bd = d; b = p; } } } }
      if (b && bd > 0.002) { const Q = o.r.pts.slice(), head = Q[0][0] === o.x && Q[0][1] === o.y; if (bd < 0.05) Q[head ? 0 : Q.length - 1] = b; else if (head) Q.unshift(b); else Q.push(b); o.r.pts = Q; o.r.cut = true; }
    }
    for (const r of ext) if (r.cut) trims.push({ id: r.id, pts: r.pts });
    return { trims, roads: roads.concat(extra), parks, districts, infra, radius, footprintPts, subCenters: subs, urbanStyleId: { european: 2, asian: 3, coastal: 4, industrial: 5 }[style] || 1, paintTerrain, fringe, timing, stats: { faces: F4.length, bridges: bridges.length } };
  }

  global.VMCity = { generate, SIZES };
})(typeof window !== 'undefined' ? window : globalThis);
