/* Planar street graph: turns any set of road lines into junctions, edges and the closed blocks between them.
   Used twice, so what is generated and what is drawn can never disagree: by citygen.js to build and clean a
   street network, and by fabric.js to work out blocks, junctions and lots from whatever roads the map has
   (generated or drawn by hand). */
(function (global) {
  'use strict';

  const RANK = { local: 0, collector: 1, arterial: 2, highway: 3 };

  /* uniform grid of integer items as linked lists in typed arrays (no per-cell arrays, no string keys) */
  function makeGrid(x0, y0, x1, y1, cell, maxCells = 400000) {
    const w = Math.max(1e-6, x1 - x0), h = Math.max(1e-6, y1 - y0);
    const c = Math.max(cell, Math.sqrt(w * h / maxCells));
    const nx = Math.max(1, Math.ceil(w / c) + 1), ny = Math.max(1, Math.ceil(h / c) + 1);
    const head = new Int32Array(nx * ny).fill(-1);
    let next = new Int32Array(1024), item = new Int32Array(1024), n = 0;
    const cx = x => { const v = Math.floor((x - x0) / c); return v < 0 ? 0 : v >= nx ? nx - 1 : v; };
    const cy = y => { const v = Math.floor((y - y0) / c); return v < 0 ? 0 : v >= ny ? ny - 1 : v; };
    const put = (ci, v) => {
      if (n === item.length) { const a = new Int32Array(n * 2), b = new Int32Array(n * 2); a.set(next); b.set(item); next = a; item = b; }
      item[n] = v; next[n] = head[ci]; head[ci] = n++;
    };
    const G = {
      c, nx, ny, x0, y0, head, cx, cy,
      get next() { return next; }, get item() { return item; },
      addPoint(x, y, v) { put(cy(y) * nx + cx(x), v); },
      /* every cell a segment passes through (widened by pad) */
      walk(ax, ay, bx, by, pad, fn) {
        if (ax > bx) { let t = ax; ax = bx; bx = t; t = ay; ay = by; by = t; }
        const g0 = cx(ax - pad), g1 = cx(bx + pad), dx = bx - ax, m = dx > 1e-12 ? (by - ay) / dx : 0;
        for (let gx = g0; gx <= g1; gx++) {
          let ya, yb;
          if (dx <= 1e-12) { ya = Math.min(ay, by); yb = Math.max(ay, by); }
          else {
            const xl = Math.max(ax, x0 + gx * c - pad), xr = Math.min(bx, x0 + (gx + 1) * c + pad);
            const p = ay + (Math.min(bx, Math.max(ax, xl)) - ax) * m, q = ay + (Math.min(bx, Math.max(ax, xr)) - ax) * m;
            ya = Math.min(p, q); yb = Math.max(p, q);
          }
          const h0 = cy(ya - pad), h1 = cy(yb + pad);
          for (let gy = h0; gy <= h1; gy++) fn(gy * nx + gx, gx, gy);
        }
      },
      addSeg(ax, ay, bx, by, v, pad = 0) { G.walk(ax, ay, bx, by, pad, ci => put(ci, v)); }
    };
    return G;
  }

  function segDist2(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    let t = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
    t = t < 0 ? 0 : t > 1 ? 1 : t;
    const ex = px - ax - t * dx, ey = py - ay - t * dy;
    return ex * ex + ey * ey;
  }

  /* Ramer–Douglas–Peucker on [[x, y], ...] */
  function simplify(pts, eps) {
    const n = pts.length;
    if (n < 3) return pts.slice();
    const keep = new Uint8Array(n); keep[0] = keep[n - 1] = 1;
    const st = [0, n - 1], e2 = eps * eps;
    while (st.length) {
      const j = st.pop(), i = st.pop(); let md = e2, mi = -1;
      const ax = pts[i][0], ay = pts[i][1], bx = pts[j][0], by = pts[j][1];
      for (let k = i + 1; k < j; k++) { const d = segDist2(pts[k][0], pts[k][1], ax, ay, bx, by); if (d > md) { md = d; mi = k; } }
      if (mi >= 0) { keep[mi] = 1; st.push(i, mi, mi, j); }
    }
    const out = []; for (let k = 0; k < n; k++) if (keep[k]) out.push(pts[k]);
    return out;
  }

  /* lines: [{ pts, kind, ... }]. Finds every crossing and touching end and returns the planar graph.
     An end that stops within endSnap of another street is joined to it. */
  function planarize(lines, o = {}) {
    const SN = o.snap ?? 0.005, ES = o.endSnap ?? 0.012;
    let n = 0, x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const L of lines) { n += L.pts.length - 1; for (const p of L.pts) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; } }
    const g = new Graph(lines);
    if (n <= 0) return g;
    const ax = new Float64Array(n), ay = new Float64Array(n), bx = new Float64Array(n), by = new Float64Array(n), li = new Int32Array(n), first = new Int32Array(lines.length + 1);
    n = 0;
    lines.forEach((L, i) => { first[i] = n; const P = L.pts; for (let k = 1; k < P.length; k++) { ax[n] = P[k - 1][0]; ay[n] = P[k - 1][1]; bx[n] = P[k][0]; by[n] = P[k][1]; li[n++] = i; } });
    first[lines.length] = n;
    const G = makeGrid(x0 - 0.1, y0 - 0.1, x1 + 0.1, y1 + 0.1, o.cell ?? 0.16);
    for (let i = 0; i < n; i++) G.addSeg(ax[i], ay[i], bx[i], by[i], i, 0.004);

    /* 1. ends that nearly touch another street are moved onto it */
    const near = (x, y, self, selfSeg) => {
      let bd = ES * ES, bi = -1;
      const g0 = G.cx(x - ES), g1 = G.cx(x + ES), h0 = G.cy(y - ES), h1 = G.cy(y + ES);
      for (let gy = h0; gy <= h1; gy++) for (let gx = g0; gx <= g1; gx++) for (let q = G.head[gy * G.nx + gx]; q >= 0; q = G.next[q]) {
        const s = G.item[q]; if (li[s] === self && Math.abs(s - selfSeg) < 4) continue;
        const d = segDist2(x, y, ax[s], ay[s], bx[s], by[s]); if (d < bd) { bd = d; bi = s; }
      }
      return bi;
    };
    const proj = (s, x, y) => { const dx = bx[s] - ax[s], dy = by[s] - ay[s], l2 = dx * dx + dy * dy || 1; let t = ((x - ax[s]) * dx + (y - ay[s]) * dy) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t; return [ax[s] + dx * t, ay[s] + dy * t, t]; };
    const spS = [], spT = [], spX = [], spY = [];
    const split = (s, t, x, y) => { spS.push(s); spT.push(t); spX.push(x); spY.push(y); };
    for (let i = 0; i < lines.length; i++) {
      const a = first[i], b = first[i + 1] - 1; if (b < a) continue;
      if (lines[i].noSnap) continue;
      let s = near(ax[a], ay[a], i, a); if (s >= 0) { const p = proj(s, ax[a], ay[a]); ax[a] = p[0]; ay[a] = p[1]; split(s, p[2], p[0], p[1]); }
      s = near(bx[b], by[b], i, b); if (s >= 0) { const p = proj(s, bx[b], by[b]); bx[b] = p[0]; by[b] = p[1]; split(s, p[2], p[0], p[1]); }
    }
    /* 2. crossings: each pair is reported once, by the grid cell the crossing point falls in */
    for (let ci = 0; ci < G.head.length; ci++) for (let q = G.head[ci]; q >= 0; q = G.next[q]) {
      const i = G.item[q];
      for (let r = G.next[q]; r >= 0; r = G.next[r]) {
        const j = G.item[r];
        if (li[i] === li[j] && Math.abs(i - j) < 2) continue;
        const dx = bx[i] - ax[i], dy = by[i] - ay[i], ex = bx[j] - ax[j], ey = by[j] - ay[j], den = dx * ey - dy * ex;
        if (Math.abs(den) < 1e-12) continue;
        const fx = ax[j] - ax[i], fy = ay[j] - ay[i], t = (fx * ey - fy * ex) / den, u = (fx * dy - fy * dx) / den;
        if (t < -1e-6 || t > 1 + 1e-6 || u < -1e-6 || u > 1 + 1e-6) continue;
        const x = ax[i] + dx * t, y = ay[i] + dy * t;
        if (G.cy(y) * G.nx + G.cx(x) !== ci) continue;
        split(i, t, x, y); split(j, u, x, y);
      }
    }
    /* 3. splits in order along each line, then the pieces between them become edges */
    const m = spS.length, ord = new Int32Array(m); for (let i = 0; i < m; i++) ord[i] = i;
    ord.sort((a, b) => spS[a] - spS[b] || spT[a] - spT[b]);
    const nodeGrid = new Map(), NC = SN * 2;
    const nodeAt = (x, y) => {
      const gx = Math.floor(x / NC), gy = Math.floor(y / NC); let bi = -1, bd = SN * SN;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const a = nodeGrid.get((gx + i) * 4194304 + gy + j); if (!a) continue;
        for (const q of a) { const d = (g.nx[q] - x) ** 2 + (g.ny[q] - y) ** 2; if (d < bd) { bd = d; bi = q; } }
      }
      if (bi >= 0) return bi;
      const id = g.addNode(x, y), key = gx * 4194304 + gy, a = nodeGrid.get(key); if (a) a.push(id); else nodeGrid.set(key, [id]);
      return id;
    };
    let q = 0;
    for (let i = 0; i < lines.length; i++) {
      const a = first[i], b = first[i + 1]; if (b <= a) continue;
      const kind = lines[i].kind || 'local';
      let cur = nodeAt(ax[a], ay[a]), pts = [g.nx[cur], g.ny[cur]], len = 0;
      const close = (x, y, nd) => {
        const L = len + Math.hypot(x - pts[pts.length - 2], y - pts[pts.length - 1]);
        if (nd !== cur || L > 0.03) { pts.push(g.nx[nd], g.ny[nd]); g.addEdge(cur, nd, pts, kind, i); }
        cur = nd; pts = [g.nx[nd], g.ny[nd]]; len = 0;
      };
      for (let s = a; s < b; s++) {
        while (q < m && spS[ord[q]] < s) q++;
        for (; q < m && spS[ord[q]] === s; q++) { const k = ord[q], nd = nodeAt(spX[k], spY[k]); if (nd !== cur) close(spX[k], spY[k], nd); }
        if (s < b - 1) { len += Math.hypot(bx[s] - pts[pts.length - 2], by[s] - pts[pts.length - 1]); pts.push(bx[s], by[s]); }
      }
      const e = nodeAt(bx[b - 1], by[b - 1]); if (e !== cur || len > 0.03) close(bx[b - 1], by[b - 1], e);
    }
    return g;
  }

  class Graph {
    constructor(lines) { this.lines = lines || []; this.nx = []; this.ny = []; this.inc = []; this.edges = []; }
    addNode(x, y) { this.nx.push(x); this.ny.push(y); this.inc.push([]); return this.nx.length - 1; }
    addEdge(a, b, pts, kind, line) {
      let len = 0; for (let i = 2; i < pts.length; i += 2) len += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]);
      if (len < 1e-5) return -1;
      /* the same two junctions joined twice by (nearly) the same line: keep the bigger road */
      for (const f of this.inc[a]) {
        const E = this.edges[f]; if (E.dead || !((E.a === a && E.b === b) || (E.a === b && E.b === a)) || a === b) continue;
        if (Math.abs(E.len - len) < 0.02 + 0.06 * len) {
          const mx = pts.length > 4 ? pts[(pts.length >> 2) * 2] : (pts[0] + pts[pts.length - 2]) / 2, my = pts.length > 4 ? pts[(pts.length >> 2) * 2 + 1] : (pts[1] + pts[pts.length - 1]) / 2;
          let d = 1e9; for (let i = 2; i < E.pts.length; i += 2) d = Math.min(d, segDist2(mx, my, E.pts[i - 2], E.pts[i - 1], E.pts[i], E.pts[i + 1]));
          if (d < 0.0006) { if (RANK[kind] > RANK[E.kind]) { E.kind = kind; E.line = line; } return f; }
        }
      }
      const id = this.edges.length;
      this.edges.push({ a, b, pts, kind, line, len, dead: false, keep: false });
      this.inc[a].push(id); this.inc[b].push(id);
      return id;
    }
    deg(n) { let d = 0; for (const e of this.inc[n]) if (!this.edges[e].dead) d++; return d; }
    live(n) { return this.inc[n].filter(e => !this.edges[e].dead); }
    kill(e) { this.edges[e].dead = true; }
    /* heading of edge e leaving node n, measured a little way along so a tiny kink at the junction doesn't mislead */
    dirFrom(e, n) {
      const E = this.edges[e], P = E.pts, fwd = E.a === n && !(E.b === n && this._rev), L = P.length;
      const x = fwd ? P[0] : P[L - 2], y = fwd ? P[1] : P[L - 1];
      let i = fwd ? 2 : L - 4; const st = fwd ? 2 : -2;
      while (i + st >= 0 && i + st < L && Math.hypot(P[i] - x, P[i + 1] - y) < 0.012) i += st;
      return Math.atan2(P[i + 1] - y, P[i] - x);
    }
    /* streets that lead nowhere are cut back to their last junction */
    prune(maxLen = 1e9) {
      let n = 0; const st = [];
      for (let i = 0; i < this.nx.length; i++) if (this.deg(i) === 1) st.push(i);
      while (st.length) {
        const i = st.pop(), l = this.live(i); if (l.length !== 1) continue;
        const E = this.edges[l[0]]; if (E.keep || E.len > maxLen) continue;
        E.dead = true; n++;
        const o = E.a === i ? E.b : E.a; if (this.deg(o) === 1) st.push(o);
      }
      return n;
    }
    /* junctions closer together than a street is wide become one junction */
    collapse(minLen) {
      let n = 0;
      const rank = i => { let r = 0; for (const e of this.live(i)) r = Math.max(r, RANK[this.edges[e].kind] * 10 + 1); return r + this.deg(i); };
      const list = []; this.edges.forEach((E, i) => { if (!E.dead && E.a !== E.b && E.len < minLen) list.push(i); });
      list.sort((p, q) => this.edges[p].len - this.edges[q].len);
      for (const id of list) {
        const E = this.edges[id]; if (E.dead || E.a === E.b) continue;
        let a = E.a, b = E.b; if (this.deg(a) < 2 || this.deg(b) < 2) continue;
        if (rank(b) > rank(a)) { const t = a; a = b; b = t; }
        E.dead = true; n++;
        for (const f of this.live(b)) {
          const F = this.edges[f], P = F.pts;
          if (F.a === b) { F.a = a; P[0] = this.nx[a]; P[1] = this.ny[a]; }
          if (F.b === b) { F.b = a; P[P.length - 2] = this.nx[a]; P[P.length - 1] = this.ny[a]; }
          if (F.a === F.b && F.len < 0.12) { F.dead = true; continue; }
          this.inc[a].push(f);
          let L = 0; for (let i = 2; i < P.length; i += 2) L += Math.hypot(P[i] - P[i - 2], P[i + 1] - P[i - 1]); F.len = L;
        }
        this.inc[b].length = 0;
      }
      if (n) this.dedupe();
      return n;
    }
    dedupe() {
      for (let i = 0; i < this.nx.length; i++) {
        const l = this.live(i);
        for (let p = 0; p < l.length; p++) for (let q = p + 1; q < l.length; q++) {
          const A = this.edges[l[p]], B = this.edges[l[q]];
          if (A.dead || B.dead || A === B) continue;
          const o1 = A.a === i ? A.b : A.a, o2 = B.a === i ? B.b : B.a;
          if (o1 === o2 && Math.abs(A.len - B.len) < 0.03 + 0.08 * A.len && A.len < 0.6) {
            const m = A.pts.length > 4 ? (A.pts.length >> 2) * 2 : 0, mx = m ? A.pts[m] : (A.pts[0] + A.pts[A.pts.length - 2]) / 2, my = m ? A.pts[m + 1] : (A.pts[1] + A.pts[A.pts.length - 1]) / 2;
            let d = 1e9; for (let k = 2; k < B.pts.length; k += 2) d = Math.min(d, segDist2(mx, my, B.pts[k - 2], B.pts[k - 1], B.pts[k], B.pts[k + 1]));
            if (d < 0.0009) (RANK[A.kind] < RANK[B.kind] ? A : B).dead = true;
          }
        }
      }
    }
    /* closed blocks. Each face: { he: [edge*2 + dir], area, per, pts (closed ring without repeat) } */
    faces() {
      const E = this.edges, N = this.nx.length, m = E.length;
      const next = new Int32Array(m * 2).fill(-1);
      for (let n = 0; n < N; n++) {
        const out = [];
        for (const e of new Set(this.inc[n])) {
          if (E[e].dead) continue;
          if (E[e].a === n) out.push([this.ang(e, 0), e * 2]);
          if (E[e].b === n) out.push([this.ang(e, 1), e * 2 + 1]);
        }
        if (!out.length) continue;
        out.sort((p, q) => p[0] - q[0]);
        /* arriving along the twin of out[k], leave by the next one round (clockwise in map space) */
        for (let k = 0; k < out.length; k++) next[out[k][1] ^ 1] = out[(k + out.length - 1) % out.length][1];
      }
      const seen = new Uint8Array(m * 2), faces = [];
      for (let h = 0; h < m * 2; h++) {
        if (seen[h] || E[h >> 1].dead || next[h] < 0) continue;
        const he = []; let c = h, guard = 0;
        while (!seen[c] && guard++ < 200000) { seen[c] = 1; he.push(c); c = next[c]; if (c < 0) break; }
        const pts = []; let area = 0, per = 0;
        for (const q of he) {
          const P = E[q >> 1].pts; per += E[q >> 1].len;
          if (q & 1) for (let i = P.length - 2; i >= 2; i -= 2) pts.push([P[i], P[i + 1]]); else for (let i = 0; i < P.length - 2; i += 2) pts.push([P[i], P[i + 1]]);
        }
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) area += pts[j][0] * pts[i][1] - pts[i][0] * pts[j][1];
        faces.push({ he, area: area / 2, per, pts });
      }
      return faces;
    }
    ang(e, dir) {
      const P = this.edges[e].pts, L = P.length, x = dir ? P[L - 2] : P[0], y = dir ? P[L - 1] : P[1];
      let i = dir ? L - 4 : 2; const st = dir ? -2 : 2;
      while (i + st >= 0 && i + st < L && Math.hypot(P[i] - x, P[i + 1] - y) < 1e-4) i += st;
      return Math.atan2(P[i + 1] - y, P[i] - x);
    }
    /* streets back as polylines: pieces of the same source line that still follow on from each other are joined */
    toLines(eps = 0.0018) {
      const E = this.edges, used = new Uint8Array(E.length), out = [];
      const step = (n, e) => { for (const f of this.inc[n]) if (f !== e && !E[f].dead && !used[f] && E[f].line === E[e].line && E[f].kind === E[e].kind) return f; return -1; };
      const count = (n, e) => { let c = 0; for (const f of new Set(this.inc[n])) if (!E[f].dead && E[f].line === E[e].line && E[f].kind === E[e].kind) c++; return c; };
      const run = (e0, n0) => {
        const pts = []; let e = e0, n = n0;
        while (e >= 0) {
          used[e] = 1; const P = E[e].pts, fwd = E[e].a === n;
          if (fwd) for (let i = pts.length ? 2 : 0; i < P.length; i += 2) pts.push([P[i], P[i + 1]]);
          else for (let i = P.length - (pts.length ? 4 : 2); i >= 0; i -= 2) pts.push([P[i], P[i + 1]]);
          n = fwd ? E[e].b : E[e].a; if (count(n, e) !== 2) break;
          e = step(n, e);
        }
        out.push({ line: E[e0].line, kind: E[e0].kind, pts: simplify(pts, eps) });
      };
      for (let e = 0; e < E.length; e++) if (!E[e].dead && !used[e]) { if (count(E[e].a, e) !== 2) run(e, E[e].a); else if (count(E[e].b, e) !== 2) run(e, E[e].b); }
      for (let e = 0; e < E.length; e++) if (!E[e].dead && !used[e]) run(e, E[e].a);
      return out;
    }
  }

  function pointInPoly(x, y, P) {
    let c = false;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > y) !== (P[j][1] > y) && x < (P[j][0] - P[i][0]) * (y - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) c = !c;
    return c;
  }
  const polyArea = P => { let a = 0; for (let i = 0, j = P.length - 1; i < P.length; j = i++) a += P[j][0] * P[i][1] - P[i][0] * P[j][1]; return a / 2; };
  const centroid = P => {
    let a = 0, x = 0, y = 0; const ox = P[0][0], oy = P[0][1];
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const u = P[j][0] - ox, v = P[j][1] - oy, s = P[i][0] - ox, t = P[i][1] - oy, c = u * t - s * v; a += c; x += (u + s) * c; y += (v + t) * c; }
    return Math.abs(a) < 1e-12 ? [ox, oy] : [ox + x / (3 * a), oy + y / (3 * a)];
  };
  /* smallest-area rectangle around a polygon, tried along its own edges: { cx, cy, ux, uy, hl, hw } with hl >= hw */
  function orientedBox(P) {
    let best = null;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
      let ux = P[i][0] - P[j][0], uy = P[i][1] - P[j][1]; const l = Math.hypot(ux, uy); if (l < 1e-6) continue; ux /= l; uy /= l;
      let a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9;
      for (const p of P) { const a = p[0] * ux + p[1] * uy, b = -p[0] * uy + p[1] * ux; if (a < a0) a0 = a; if (a > a1) a1 = a; if (b < b0) b0 = b; if (b > b1) b1 = b; }
      const ar = (a1 - a0) * (b1 - b0);
      if (!best || ar < best.ar) { const am = (a0 + a1) / 2, bm = (b0 + b1) / 2; best = { ar, cx: am * ux - bm * uy, cy: am * uy + bm * ux, ux, uy, hl: (a1 - a0) / 2, hw: (b1 - b0) / 2 }; }
    }
    if (best && best.hw > best.hl) { const t = best.hl; best.hl = best.hw; best.hw = t; const u = best.ux; best.ux = -best.uy; best.uy = u; }
    return best;
  }

  /* ---------- the coastline exactly as the terrain shader draws it (landS in shaders.js) ---------- */
  const HA = 1597334673, HB = 3812015801 | 0;
  function h21(x, y) { let n = Math.imul(Math.imul(x, HA) ^ Math.imul(y, HB), HA) >>> 0; n = (n ^ (n >>> 16)) >>> 0; return n * 2.3283064e-10; }
  function vn(x, y) {
    const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
    const a = h21(ix, iy), b = h21(ix + 1, iy), c = h21(ix, iy + 1), d = h21(ix + 1, iy + 1);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }
  function coastNoise(x, y, oct = 5) {
    let a = 0.5, s = 0, t = 0, f = 1; x *= 1.4; y *= 1.4;
    for (let i = 0; i < 8; i++) { s += a * (i < oct ? vn(x * f + i * 17.31, y * f - i * 9.17) : 0.5); t += a; a *= 0.5; f *= 2.03; }
    return s / t - 0.5;
  }

  /* how built-up a city is at a point, 0..1: falls away from the centre, with lesser peaks at its other centres.
     The generator spaces streets by it and the buildings take their height from it, so the two always agree. */
  function intensity(c, eAt) {
    const k = 3.1 - 1.3 * (c.density ?? 0.7), R = c.radius || 5, sub = (c.subCenters || []).map(s => [s[0], s[1], s[2] ?? 0.5]), rs = Math.max(0.35, R * 0.1), sd = (c.seed || 1) % 971;
    return (x, y) => {
      const e = eAt(x, y); let v = Math.exp(-k * Math.pow(e, 0.92)) * (1 - 0.5 * Math.max(0, Math.min(1, (e - 0.9) / 0.6)));
      for (const s of sub) { const d2 = ((x - s[0]) ** 2 + (y - s[1]) ** 2) / (rs * rs); if (d2 < 9) v += s[2] * (1 - v) * Math.exp(-d2 * 0.9); }
      v += (vn(x * 1.3 + sd, y * 1.3 - sd + 500) - 0.5) * 0.16 * Math.min(1, v * 3);
      return v < 0 ? 0 : v > 1 ? 1 : v;
    };
  }

  global.VMPlan = { RANK, intensity, Graph, makeGrid, planarize, simplify, segDist2, pointInPoly, polyArea, centroid, orientedBox, coastNoise, vn, h21 };
})(typeof window !== 'undefined' ? window : globalThis);
