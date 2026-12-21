/* Draws rivers and everything man-made on top of the terrain. fabric.js supplies the geometry, one group per city;
   this file keeps it on the graphics card, picks what the current view needs and draws it in order.
   All of it goes into one multisampled transparent layer that is then laid over the terrain picture, so edges are
   smooth and every road, block and building is drawn once per picture. */
(function (global) {
  'use strict';

  /* fixed attribute slots, so one vertex layout works with any program */
  const SLOTS = { aP: 0, aN: 1, aA: 2, aB: 3, aI: 0, aJ: 1, aPos: 0, aCol: 1, aKind: 2, aUV: 3, aHw: 4, aK: 5 };
  const PROGS = ['ground', 'road', 'flat', 'solid', 'tree', 'poly'];
  const sstep = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  const TILE_CAP = 260; /* tiles of buildings kept on the card */
  const BANK = 0.3; /* map cells: how far drawings can stick out past the box of their group */

  function create(gl, fabric, env) {
    /* env: { S(), streets, noise: texture, sdf: texture, W, H, cell uniforms via common(u, view) } */
    const P = {}; let groups = new Map(), layer = null, copy = null, clock = 0, tileN = 0;
    const F = fabric, V = global.VMFabric, RV = V.RV;

    function link(name, prog) {
      const u = {}, n = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS); for (let i = 0; i < n; i++) { const k = gl.getActiveUniform(prog, i).name.replace(/\[0\]$/, ''); u[k] = gl.getUniformLocation(prog, k); }
      if (name === 'copy') copy = { p: prog, u }; else P[name] = { p: prog, u };
    }
    const ready = () => !!copy && PROGS.every(n => P[n]);

    /* ---------- buffers ---------- */
    function mesh(data, layout, stride, inst) {
      const vao = gl.createVertexArray(), buf = gl.createBuffer(); gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      for (const [slot, size, off, int] of layout) { gl.enableVertexAttribArray(slot); if (int) gl.vertexAttribIPointer(slot, size, gl.UNSIGNED_BYTE, stride, off); else gl.vertexAttribPointer(slot, size, gl.FLOAT, false, stride, off); if (inst) gl.vertexAttribDivisor(slot, 1); }
      gl.bindVertexArray(null); return { vao, buf, n: data.byteLength / stride, bytes: data.byteLength };
    }
    const drop = m => { if (m) { gl.deleteVertexArray(m.vao); gl.deleteBuffer(m.buf); } };
    const L_GROUND = [[0, 2, 0], [2, 4, 8, 1], [3, 4, 12, 1]], L_ROAD = [[0, 2, 0], [1, 2, 8], [2, 4, 16]], L_BOX = [[0, 4, 0], [1, 4, 16]], L_TREE = [[0, 4, 0]], L_POLY = [[0, 2, 0], [1, 4, 8], [2, 1, 24], [3, 2, 28]];

    /* landmark polygons (runways, ships, cranes…): x, y, colour (4), kind, u, v */
    function polyMesh(list) {
      const M = env.streets, out = [];
      for (const Q of list) {
        const pts = Q.pts; let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const p of pts) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; }
        const kind = M.POLY_KIND_MAP[Q.kind] ?? 2, c = Q.color || M.KIND_COLORS[Q.kind] || M.KIND_COLORS.building, j = (M.hash2(Math.round((x0 + x1) * 197), Math.round((y0 + y1) * 233)) - 0.5) * 0.03, su = Q.uvScale ? Q.uvScale[0] : Q.kind === 'container' ? 8 : 1, sv = Q.uvScale ? Q.uvScale[1] : Q.kind === 'container' ? 12 : 1;
        const put = (p, u, v) => out.push(p[0], p[1], c[0] + j, c[1] + j, c[2] + j, 1, kind, u, v);
        if (pts.length === 4) { const uv = [[0, 0], [su, 0], [su, sv], [0, sv]]; for (const i of [0, 1, 2, 0, 2, 3]) put(pts[i], uv[i][0], uv[i][1]); }
        else { const t = M.triangulate(pts), dw = (x1 - x0) || 1, dh = (y1 - y0) || 1; for (const i of t.tris) { const p = t.pts[i]; put(p, (p[0] - x0) / dw * su, (p[1] - y0) / dh * sv); } }
      }
      return new Float32Array(out);
    }
    function dropTile(t) { for (const k of ['build', 'flat', 'trees']) drop(t[k]); tileN--; }
    function dropGroup(g) { for (const k of ['ground', 'roads', 'marks', 'decks', 'solids', 'poly']) drop(g[k]); for (const t of g.tiles.values()) dropTile(t); }
    function upload(ids) {
      for (const id of ids) {
        const old = groups.get(id); if (old) { dropGroup(old); groups.delete(id); } const G = F.groups.get(id); if (!G) continue;
        const g = { id, src: G, box: G.box.slice(), ranges: G.ranges, order: G.order, tiles: new Map() }; const M = (d, l, s, i) => d && d.length ? mesh(d, l, s, i) : null;
        g.ground = M(G.ground, L_GROUND, V.GSTRIDE); g.roads = M(G.roads, L_ROAD, RV * 4); g.marks = M(G.marks, L_ROAD, RV * 4); g.decks = M(G.decks, L_ROAD, RV * 4); g.solids = M(G.solids, L_BOX, 32, 1); g.poly = G.landmarks.length ? M(polyMesh(G.landmarks), L_POLY, 36) : null;
        for (const q of [...G.landmarks, ...G.solidPolys || []]) for (const p of q.pts) { g.box[0] = Math.min(g.box[0], p[0]); g.box[1] = Math.min(g.box[1], p[1]); g.box[2] = Math.max(g.box[2], p[0]); g.box[3] = Math.max(g.box[3], p[1]); }
        for (const t of G.tiles.values()) { g.box[0] = Math.min(g.box[0], t.box[0]); g.box[1] = Math.min(g.box[1], t.box[1]); g.box[2] = Math.max(g.box[2], t.box[2]); g.box[3] = Math.max(g.box[3], t.box[3]); }
        G.ground = G.roads = G.marks = G.decks = null; /* on the card now; no need to keep a second copy */
        groups.set(id, g);
      }
    }
    const reset = () => { groups = new Map(); layer = null; copy = null; tileN = 0; for (const k in P) delete P[k]; };

    /* ---------- the layer ---------- */
    function trim() { if (!layer) return; for (const r of [layer.rc, layer.rd]) gl.deleteRenderbuffer(r); gl.deleteTexture(layer.tex); gl.deleteFramebuffer(layer.ms); gl.deleteFramebuffer(layer.fb); layer = null; }
    function target(w, h) {
      if (layer && layer.w >= w && layer.h >= h) return layer;
      if (layer) { w = Math.max(w, layer.w); h = Math.max(h, layer.h); trim(); }
      const max = gl.getParameter(gl.MAX_SAMPLES), n = Math.min(max, w * h > 6.5e6 ? 2 : 4), rb = f => { const r = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, r); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, f, w, h); return r; };
      const L = { w, h, n, rc: rb(gl.RGBA8), rd: rb(gl.DEPTH24_STENCIL8), ms: gl.createFramebuffer(), fb: gl.createFramebuffer(), tex: gl.createTexture() };
      gl.bindFramebuffer(gl.FRAMEBUFFER, L.ms); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, L.rc); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_STENCIL_ATTACHMENT, gl.RENDERBUFFER, L.rd);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, L.tex); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
      gl.bindFramebuffer(gl.FRAMEBUFFER, L.fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, L.tex, 0);
      return layer = L;
    }

    /* ---------- drawing ----------
       v: { w, h: picture size in pixels; x, y, rw, rh: the part to draw (GL pixels); fb; ox, oy, k, sc: view; mode; rough; geo;
            show: { roads, rail, buildings, rivers }; river(part): draws the rivers; budget: ms for new building tiles (0 = all now) }
       Returns the map boxes of building tiles still waiting to be made. */
    function draw(v) {
      const pending = []; if (!copy || v.rw < 1 || v.rh < 1) return pending;
      const pc = v.geo ? v.geo.pc : 1 / (v.k * v.sc), sat = v.mode === 0 || v.mode === 2, map = v.mode === 1, city = PROGS.every(n => P[n]) && (v.show.roads || v.show.rail);
      /* the part of the map in view */
      let box = null; if (!v.geo) box = [v.ox + v.x * pc, v.oy + (v.h - v.y - v.rh) * pc, v.ox + (v.x + v.rw) * pc, v.oy + (v.h - v.y) * pc];
      const sees = (b, m) => !box || b[0] - m <= box[2] && b[2] + m >= box[0] && b[1] - m <= box[3] && b[3] + m >= box[1];
      const gs = []; if (city) for (const g of groups.values()) if (sees(g.box, BANK)) gs.push(g);
      const rivers = v.show.rivers; if (!gs.length && !rivers) return pending;

      const L = target(v.rw, v.rh); gl.bindFramebuffer(gl.FRAMEBUFFER, L.ms); gl.viewport(-v.x, -v.y, v.w, v.h); gl.enable(gl.SCISSOR_TEST); gl.scissor(0, 0, v.rw, v.rh);
      gl.clearColor(0, 0, 0, 0); gl.clearDepth(1); gl.clearStencil(0); gl.depthMask(true); gl.stencilMask(255); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.disable(gl.DEPTH_TEST); gl.disable(gl.STENCIL_TEST);
      const seen = new Set(), use = n => { const q = P[n]; gl.useProgram(q.p); if (!seen.has(n)) { seen.add(n); env.common(q.u, v); if (q.u.uN) { gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, env.noise()); gl.uniform1i(q.u.uN, 1); } gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, env.sdf()); if (q.u.uSdf) gl.uniform1i(q.u.uSdf, 0); gl.uniform1f(q.u.uViewMode, v.mode); if (q.u.uCoastRough) gl.uniform1f(q.u.uCoastRough, v.rough); } return q.u; };
      const roads = (part, kinds) => { const u = use('road'); gl.uniform1f(u.uPart, part); gl.uniform2f(u.uShift, 0, 0); for (const k of kinds) { const i = V.CLS[k], rail = k === 'rail' || k === 'hsr' || k === 'metro'; if (rail ? !v.show.rail : !v.show.roads) continue; for (const g of gs) { const j = g.order.indexOf(k), r = j >= 0 && g.ranges[j]; if (!r || !r[1] || !g.roads) continue; gl.bindVertexArray(g.roads.vao); gl.drawArrays(gl.TRIANGLES, r[0], r[1]); } void i; } };

      /* what fades in on the way down: buildings, then driveways and pitches, then trees (lpc: cells per real screen pixel,
         so the quick low-resolution preview shows the same things as the finished picture) */
      const lpc = v.lpc, fB = v.show.buildings && v.show.roads && v.mode < 2.5 && !v.geo ? 1 - sstep(0.0095, 0.0148, lpc) : 0, fT = sat && fB > 0 ? 1 - sstep(0.0046, 0.0078, lpc) : 0, fF = fB > 0 ? 1 - sstep(0.0055, 0.0095, lpc) : 0;
      const block = v.show.roads;
      if (city && sat && block && pc < 0.012) roads(0, ['local', 'collector', 'arterial']);
      if (rivers) { v.river(0); }
      /* each layer of ground replaces the one under it, so a see-through lawn shows the land and not the pavement below */
      if (city && block) { const u = use('ground'); gl.disable(gl.BLEND); gl.uniform1f(u.uFade, v.show.buildings ? fB : 1); for (const g of gs) if (g.ground) { gl.bindVertexArray(g.ground.vao); gl.drawArrays(gl.TRIANGLES, 0, g.ground.n); } gl.enable(gl.BLEND); }
      if (rivers) { v.river(1); }
      if (city) {
        use('poly'); for (const g of gs) if (g.poly) { gl.bindVertexArray(g.poly.vao); gl.drawArrays(gl.TRIANGLES, 0, g.poly.n); }
        if (pc < 0.03) { const u = use('road'); gl.uniform1f(u.uPart, 3); for (const sh of sat ? [1, 0] : [0]) { gl.uniform2f(u.uShift, sh * 0.0062, sh * 0.005); gl.uniform1f(u.uCoastRough, sh ? -9 : v.rough); for (const g of gs) if (g.decks) { gl.bindVertexArray(g.decks.vao); gl.drawArrays(gl.TRIANGLES, 0, g.decks.n); } } gl.uniform1f(u.uCoastRough, v.rough); }
        if (sat) roads(2, ['canal', 'local', 'collector', 'arterial', 'ramp', 'highway', 'metro', 'rail', 'hsr', 'ferry']);
        else for (const tier of [['canal'], ['local', 'collector'], ['arterial'], ['ramp', 'highway'], ['rail'], ['hsr', 'metro'], ['ferry']]) { if (tier[0] !== 'canal' && tier[0] !== 'ferry') roads(1, tier); roads(2, tier); }
        if (sat && block && pc < 0.0045) { const u = use('road'); gl.uniform1f(u.uPart, 4); gl.uniform2f(u.uShift, 0, 0); for (const g of gs) if (g.marks) { gl.bindVertexArray(g.marks.vao); gl.drawArrays(gl.TRIANGLES, 0, g.marks.n); } }

        if (fB > 0) {
          /* buildings, details and trees, tile by tile */
          const tiles = [], t0 = performance.now(); clock++;
          for (const g of gs) for (const s of g.src.tiles.values()) if (sees(s.box, 0.35)) { let t = g.tiles.get(s.k); if (!t) { if (v.budget && performance.now() - t0 > v.budget) { pending.push(s.box); continue; } const b = F.fillTile(g.src, s); s.b = null; t = { build: b.build.length ? mesh(b.build, L_BOX, 32, 1) : null, flat: b.flat.length ? mesh(b.flat, L_BOX, 32, 1) : null, trees: b.trees.length ? mesh(b.trees, L_TREE, 16, 1) : null, used: 0 }; g.tiles.set(s.k, t); tileN++; } t.used = clock; tiles.push(t); }
          const inst = (key, n) => { for (const t of tiles) if (t[key]) { gl.bindVertexArray(t[key].vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, n, t[key].n); } }, boxes = n => { inst('build', n); for (const g of gs) if (g.solids) { gl.bindVertexArray(g.solids.vao); gl.drawArraysInstanced(gl.TRIANGLES, 0, n, g.solids.n); } };
          if (fF > 0) { const u = use('flat'); gl.uniform1f(u.uFade, fF); inst('flat', 6); }
          if (sat) {
            gl.enable(gl.STENCIL_TEST); gl.stencilFunc(gl.EQUAL, 0, 255); gl.stencilOp(gl.KEEP, gl.KEEP, gl.INCR);
            let u = use('solid'); gl.uniform1f(u.uShadow, 1); gl.uniform1f(u.uFade, fB); boxes(18);
            if (fT > 0) { u = use('tree'); gl.uniform1f(u.uShadow, 1); gl.uniform1f(u.uFade, fT); inst('trees', 6); }
            gl.disable(gl.STENCIL_TEST);
          }
          gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
          let u = use('solid'); gl.uniform1f(u.uShadow, 0); gl.uniform1f(u.uFade, fB); boxes(sat && pc < 0.0085 ? 18 : 6);
          if (fT > 0) { u = use('tree'); gl.depthMask(false); gl.uniform1f(u.uShadow, 0); gl.uniform1f(u.uFade, fT); inst('trees', 6); gl.depthMask(true); }
          gl.disable(gl.DEPTH_TEST);
          if (tileN > TILE_CAP) { const all = []; for (const g of groups.values()) for (const [k, t] of g.tiles) if (t.used < clock) all.push([t.used, g, k, t]); all.sort((a, b) => a[0] - b[0]); for (const [, g, k, t] of all) { if (tileN <= TILE_CAP * 0.8) break; dropTile(t); g.tiles.delete(k); } }
        }
      }
      gl.bindVertexArray(null);
      /* smooth the edges, then lay it over the terrain */
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, L.ms); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, L.fb); gl.blitFramebuffer(0, 0, v.rw, v.rh, 0, 0, v.rw, v.rh, gl.COLOR_BUFFER_BIT, gl.NEAREST); gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_STENCIL_ATTACHMENT]);
      /* the terrain left its hill shade in the picture's alpha: taking the city times that puts it in the same light */
      if (!v.geo) gl.blendFuncSeparate(gl.DST_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, v.fb); gl.viewport(0, 0, v.w, v.h); gl.scissor(v.x, v.y, v.rw, v.rh); gl.useProgram(copy.p); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, L.tex); gl.uniform1i(copy.u.uTex, 0); gl.uniform2i(copy.u.uOff, v.x, v.y); gl.bindVertexArray(env.empty()); gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.disable(gl.SCISSOR_TEST); gl.disable(gl.BLEND);
      return pending;
    }
    const memory = () => { let b = 0; for (const g of groups.values()) { for (const k of ['ground', 'roads', 'marks', 'decks', 'solids', 'poly']) if (g[k]) b += g[k].bytes; for (const t of g.tiles.values()) for (const k of ['build', 'flat', 'trees']) if (t[k]) b += t[k].bytes; } return { bytes: b, tiles: tileN, layer: layer && [layer.w, layer.h, layer.n] }; };
    return { link, ready, upload, draw, reset, trim, groups: () => groups, memory };
  }

  const FS_COPY = `#version 300 es
precision highp float;precision highp int;uniform sampler2D uTex;uniform ivec2 uOff;out vec4 o;void main(){o=texelFetch(uTex,ivec2(gl_FragCoord.xy)-uOff,0);}`;
  global.VMCityGL = { create, SLOTS, PROGS, FS_COPY };
})(window);
