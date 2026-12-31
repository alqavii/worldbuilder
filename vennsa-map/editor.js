/* Map editor engine (Vennsa, Zaraya; the page's VM_BOOT says which map) — full topology editing, Mapgen4 presets & sculptors, river-aware cities,
   node editing, synchronous Undo/Redo, and WebGL2 multi-layer renderer */
(function () {
  'use strict';

  const { land, W, H, N, HX, HY, KM2M, KM2H, KMM, KMH, TOTAL, MC, HC, inH } = window.VM_BOOT;
  /* which map this page edits: its name, where it is stored, and optional extras (fixed geography, traced mountains, no inset) */
  const BOOT = window.VM_BOOT, MAPID = BOOT.id || 'vennsa', NAME = BOOT.name || 'Vennsa', DOC = 'maps/' + MAPID, HAS_INSET = HX > 0, PEAKS = BOOT.peaks || null;
  if (BOOT.south && window.VMGen) VMGen.hemisphere = -1; // southern hemisphere: colder towards the bottom of the map
  const CANON_LAND = land.slice();
  let coastEdited = false;

  const TERR0 = [
    [1,'Grassland','#4b5e35','grass'],[2,'Farmland','#4e583a','farm'],[3,'Forest','#283a24','forest'],
    [4,'Tropical forest','#16200f','tropical'],[5,'Wetland / marsh','#565c45','wetland'],[6,'Beach / dunes','#bcab88','sand'],
    [7,'Rolling hills','#3a4a2a','hills'],[8,'Mountains','#7f765f','mountain'],[9,'Volcanic rock','#3c2f28','volcanic'],
    [10,'Scrub / dry land','#645c40','scrub'],[11,'City (mixed)','#777262','urban'],[12,'Reclaimed flats','#968e78','reclaimed'],
    [13,'Lake / inland water','#101821','water'],[14,'High mountains / snow','#6e6a62','alpine'],[15,'Plateau / mesa','#93765a','plateau'],
    [16,'Canyon / badlands','#a2826a','canyon'],[17,'Valley / lowland','#3f5530','valley'],[18,'Volcano','#3a3330','volcano'],
    [19,'Sand dunes','#c4a578','dunes'],[20,'Glacier / snowfield','#e6eaee','snow'],[21,'Downtown / city core','#706e68','downtown'],
    [22,'Suburbs / outer city','#61634f','suburbs'],[23,'Boreal forest / taiga','#243832','taiga'],
    [24,'Tundra / permafrost','#686e58','tundra'],[25,'Snowy plains','#dbe5ec','snowplain'],
    [26,'Ice sheet / frozen lake','#b6d8e8','ice'],[27,'Temperate woodland','#3a4f2d','woodland']
  ];
  const STARTER_IDS = new Set(TERR0.map(r => r[0]));
  const mkStarterTerrain = ([id, name, color, tex]) => ({
    id, name, color, color2: DEFAULT_C2[tex] || color, variance: 0.45, tex, locked: true
  });
  const DEFAULT_C2 = {
    grass:'#6a783e', farm:'#6a6d42', forest:'#1d2d18', tropical:'#0f1a0a', wetland:'#3f4b3c',
    sand:'#d4c29a', hills:'#546238', mountain:'#5f5848', volcanic:'#2a211d', scrub:'#867752',
    urban:'#666258', reclaimed:'#847e6a', water:'#152430', alpine:'#8c8880', plateau:'#b08a66',
    canyon:'#ba8c6c', valley:'#4e6936', volcano:'#4d3e38', dunes:'#d8b888', snow:'#cfd8e0',
    downtown:'#5d5b56', suburbs:'#525a3c', taiga:'#192a26', tundra:'#837356', snowplain:'#bccad6',
    ice:'#8cb9d0', woodland:'#585c2e', generic:'#8a8474'
  };
  const OLDC = {1:'#cfd98f',2:'#ead27f',3:'#6aa063',4:'#3f8a5a',5:'#9cc8b0',6:'#f5e6b8',7:'#cdb586',8:'#a8988a',9:'#7d6b66',10:'#dcc39a',11:'#bdb5ad',12:'#e9d6ac',13:'#8ec8e8'};
  const SURF_OPTS = [['grass','Grass'],['farm','Farmland fields'],['forest','Forest canopy'],['tropical','Rainforest canopy'],['taiga','Boreal taiga (conifer)'],['woodland','Temperate woodland'],['tundra','Tundra / permafrost'],['snowplain','Snowy plains'],['ice','Ice sheet / frozen lake'],['wetland','Marsh'],['sand','Sand'],['hills','Rolling hills'],['mountain','Mountains'],['alpine','High mountains with snow'],['plateau','Plateau / mesa'],['canyon','Canyons / badlands'],['valley','Valley floor'],['volcano','Volcano cone'],['dunes','Sand dunes'],['volcanic','Lava rock'],['scrub','Scrub'],['downtown','Downtown / city core'],['suburbs','Suburbs / outer city'],['urban','City (mixed density)'],['reclaimed','Reclaimed fill'],['water','Water'],['snow','Snow / ice'],['generic','Plain texture']];
  const PAL = ['#e07a5f','#3d8eb9','#81b29a','#f2b84b','#9c6ade','#d1495b','#5fa8a0','#e98a3b','#6c8ebf','#b5c95b','#c97c9c','#4f9d69','#8d6e63','#7f7fd5','#c9a227','#56a3d9'];
  const QUICK = BOOT.quick || [['Fairmont','city','Southern Vennsa, far inland'],['New Providence','city','Northeast, along the Fosse River'],['Santa Clara','city','Southwest, near the coast'],['Monterey','city','Southeast, inland'],['Yorktown','city','Southern tip, on the Pacific'],['Port Veridia','port','Harper Island, the only large city there'],['Joint Point Command','base','Harper Island, next to Port Veridia']];
  const CK = {capital:['Capital',6,15,700],city:['City',4.5,13,600],town:['Town',3,11.5,500],port:['Port',4.5,13,600],base:['Military base',5,12,600],landmark:['Landmark',4.5,12,500]};
  const CITY_STYLES = [['grid','American Grid'],['european','European Historic'],['radial','Star-Radial (Haussmann)'],['organic','Terrain-Organic'],['asian','East Asian Superblock'],['coastal','Coastal / Port'],['industrial','Industrial / Logistics']];
  const TOPO_STYLES = [['volcanic_arc','Volcanic Arc'],['alpine','Alpine Folded Ridges'],['shield','Shield Massif'],['canyon','Canyons & Mesas'],['highlands','Rolling Highlands']];
  const LK = {river:['River',.9]};
  const LS = {region:'Region',water:'Water',feature:'Feature'};
  const defaultEnv = () => ({wind:270,rain:1.0,shadow:1.0,baseTemp:11,latGrad:14,snowSeason:0.35,sunAz:315,sunAlt:50,relief:1.0,softness:1.25,coastRough:0.28,contours:false,worldScale:1.0, ...(BOOT.env || {})});

  const blank = () => ({
    v:1, tv:5, title:BOOT.title || 'Republic of Vennsa', provinces:[],
    terrains: TERR0.map(mkStarterTerrain),
    lines:[], roads:[], parks:[], districts:[], infra:[],
    cities:BOOT.cities0 ? JSON.parse(JSON.stringify(BOOT.cities0)) : [{id:'c1',name:'Kalon City',kind:'capital',x:827,y:257,style:'grid',notes:''}],
    labels:[], env:defaultEnv(), seq:2, updated:0
  });
  let S = blank();
  const EW = W >> 1, EH = H >> 1, EN = EW * EH;
  const prov = new Uint8Array(N), terr = new Uint8Array(N), blendL = new Uint8Array(N);
  const elevL = new Uint8Array(EN).fill(128), moistL = new Uint8Array(EN).fill(128), varL = new Uint8Array(EN).fill(128);
  const tempL = new Uint8Array(EN).fill(145), snowL = new Uint8Array(EN).fill(0);
  const landHalf = new Uint8Array(EN), sdfHalf = new Float32Array(EN);

  const V = {mode:'sat',terrain:true,roads:true,rail:true,buildings:true,infra:true,districtLabels:true,coastStroke:true,overlay:0,provFill:false,borders:true,provLabels:true,lines:true,cities:true,labels:true,alpha:.45};
  let tab='prov', layer='prov', tool='brush', brush=16, protect=false;
  let brushEdge='organic', brushAuto=true, lastBrushPt=null; // organic soft edge & zoom-adaptive sizing
  let shapeMode='poly', shapeSoft=true, shapePts=null, shapeDrag=null; // Smart Shape Pen: click corners, freehand, box, oval
  let stampId='japanese_alps', stampRadius=54, stampAngle=0, stampStr=76, stampMode='raise', stampPaintBiome=true;
  let fillElevMin=800, fillElevMax=3200;
  let polyTrace='poly'; // poly | free for parks/districts
  let mode3d=false, scope3d='view', drag3d=null;
  let activeProv=0, activeTerr=1, gradTerr2=3, gradMode='linear', gradTarget='biome', gradBand=45, gradE0=128, gradE1=230, scatterDens=0.65;
  let lineKind='river', riverMode='draw', roadKind='arterial', roadMode='poly', roadSnap=true;
  let polyMode='park', distStyle='midrise', infraType='airport_intl', infraRot='auto';
  let parkMode='stamp', parkPreset='city_park', parkStyle='park', parkSize='medium', parkRot='auto';
  let bldMode='stamp', bldType='house', bldSize='medium', bldRot='auto';
  let coastMode='add';
  let cityKind='city', cityMode='place', cityStyle='grid', citySize='city', labelStyle='region';
  let pending=null, sel=null, selVi=-1, openProv=0;
  let sculptMode='raise', sculptStr=18, liveClimate=false, climateMode='wetter', climateStr=18, autoOverlay=true;
  let genOpts = {
    preset:BOOT.preset || 'pacific_volcanic', scope:'whole', usePeaks:true, topo:'volcanic_arc', seed:101, mScale:1.15, jag:1.05,
    minFlow:180, meander:0.35, wScale:1.0, preserveUrban:true,
    cityTarget:'c1', useNotes:true, keepAnchors:true, profileFor:'', cityPreset:'us_metro', cityStyle:'grid', citySize:'city', cityDetail:'full',
    citySeed:101, autoCitySeed:true,
    paintCityTerr:false, includePiers:true, includeStation:true, includeMetro:true, includeAirport:false,
    irregularity:0.48, imperfection:0.52, density:0.78, sprawl:0.68, greenery:0.35, historic:0.20, industrial:0.40, sizeScale:1.05
  };

  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const fmt = n => Math.round(n).toLocaleString();
  const rgb = h => [1,3,5].map(k => parseInt((h || '#888888').slice(k, k + 2), 16));
  function colors() { palDirty = true; ask(); }
  function migrate(list, tv, terrArr) {
    const starterById = new Map(TERR0.map(r => [r[0], r]));
    const custom = [];
    const remap = new Map();
    const usedIds = new Set(STARTER_IDS);
    for (const o of (list || [])) {
      if (!o) continue;
      const st = starterById.get(o.id);
      if (st) {
        /* If tv < 5, reset starter terrains for all clients; if a custom terrain took a starter id, move it to >= 28 */
        if ((tv || 0) < 5 && o.tex && o.tex !== st[3] && o.name !== st[1]) {
          custom.push({ ...o });
        }
        continue;
      }
      if (!o.tex) o.tex = 'generic';
      if (!o.color2) o.color2 = DEFAULT_C2[o.tex] || o.color;
      if (o.variance == null) o.variance = 0.45;
      usedIds.add(o.id);
      custom.push(o);
    }
    for (const c of custom) {
      if (STARTER_IDS.has(c.id)) {
        let nid = 28;
        while (usedIds.has(nid) && nid < 256) nid++;
        if (nid < 256) {
          remap.set(c.id, nid);
          c.id = nid;
          usedIds.add(nid);
        }
      }
    }
    if (remap.size && terrArr) {
      for (let i = 0; i < terrArr.length; i++) {
        const nv = remap.get(terrArr[i]);
        if (nv !== undefined) terrArr[i] = nv;
      }
    }
    return TERR0.map(mkStarterTerrain).concat(custom);
  }
  const P = id => S.provinces.find(p => p.id === id), T = id => S.terrains.find(t => t.id === id);
  const arr = () => layer === 'terr' ? terr : prov;
  const LAYERS = {terr, prov, blend:blendL, elev:elevL, moist:moistL, var:varL, temp:tempL, snow:snowL, land};
  let blendMode = 'soften', blendStr = 200;
  const activeVal = () => layer === 'terr' ? activeTerr : activeProv;
  const actName = () => { const o = layer === 'terr' ? T(activeTerr) : P(activeProv); return o ? o : null; };

  /* ---------- GPU renderer + vector coastline ---------- */
  const KINDS = ['blank','grass','farm','forest','tropical','wetland','sand','hills','mountain','volcanic','scrub','urban','reclaimed','water','generic','snow','alpine','plateau','canyon','valley','volcano','dunes','downtown','suburbs','taiga','tundra','snowplain','ice','woodland'];
  const KIND = {}; KINDS.forEach((n,i) => KIND[n] = i);
  /* what each kind of terrain is made of (0..1). look: trees, farmland, bare rock, wet ground, ice, water, sand, painted town, lava;
     relief: mountains, hills, base height, dunes. The shader blends these numbers across borders, so any two kinds meet naturally */
  const MATS = {
    grass:[[.05],[0,.12]], farm:[[.03,1],[0,.06]], forest:[[.94],[0,.3]], tropical:[[1],[0,.36]], wetland:[[.16,0,0,1],[0,0,-.03]], sand:[[0,0,0,0,0,0,.5],[0,.04,0,.25]],
    hills:[[.22,0,.1],[.04,1,.05]], mountain:[[.26,0,.9],[.75,.35,.12]], volcanic:[[.02,0,.45,0,0,0,0,0,1],[.05,.35]], scrub:[[.17,0,.12],[0,.22]], urban:[[0,0,0,0,0,0,0,.62],[0,.02]], reclaimed:[[0,0,0,0,0,0,.2],[0,0]],
    water:[[0,0,0,0,0,1],[0,0,-.06]], generic:[[.05],[0,.12]], snow:[[0,0,.35,0,.6],[.3,.25,.18]], alpine:[[.06,0,1],[1,.3,.32]], plateau:[[.05,0,.35],[0,.14,.45]], canyon:[[.04,0,.7],[.5,.1,-.22]],
    valley:[[.22,.22],[0,.1,-.12]], volcano:[[.12,0,.6,0,0,0,0,0,.35],[0,.1]], dunes:[[0,0,0,0,0,0,1],[0,0,0,1]], downtown:[[0,0,0,0,0,0,0,1],[0,.02]], suburbs:[[.1,0,0,0,0,0,0,.36],[0,.04]],
    taiga:[[.9],[0,.28,.02]], tundra:[[0,0,.28,.16],[.04,.18,.04]], snowplain:[[0,0,0,0,.45],[0,.1,.02]], ice:[[0,0,0,0,1],[.06,.08,.04]], woodland:[[.72],[0,.24]]
  };
  /* the same kinds in the map view: flat pale tints */
  const MAP_TINT = {grass:[.90,.93,.85],farm:[.94,.93,.84],forest:[.80,.89,.74],tropical:[.73,.86,.66],wetland:[.82,.89,.86],sand:[.97,.92,.77],valley:[.93,.93,.82],hills:[.87,.90,.80],mountain:[.86,.85,.82],snow:[.95,.97,.99],alpine:[.90,.91,.93],dunes:[.96,.90,.74],water:[.67,.83,.91],urban:[.90,.885,.86],downtown:[.88,.865,.84],suburbs:[.915,.905,.88],volcanic:[.82,.79,.76],canyon:[.86,.80,.73],scrub:[.92,.88,.79],plateau:[.92,.87,.77],taiga:[.73,.84,.76],tundra:[.86,.87,.80],snowplain:[.93,.96,.99],ice:[.81,.91,.96],woodland:[.83,.89,.76]};

  /* Real-world SRTM DEM relief weights & daylight exposure calibration per terrain kind (row 7 of tPal) */
  const DEM_W = {blank:.14,grass:.18,farm:.12,forest:.36,tropical:.28,wetland:.08,sand:.38,hills:.66,mountain:.92,volcanic:.66,scrub:.44,urban:.10,reclaimed:.06,water:.04,generic:.24,snow:.56,alpine:.98,plateau:.80,canyon:.96,valley:.16,volcano:.96,dunes:.74,downtown:.10,suburbs:.10,taiga:.32,tundra:.48,snowplain:.28,ice:.32,woodland:.36};
  const EXP_B = {blank:.66,grass:.68,farm:.76,forest:.88,tropical:.88,wetland:.58,sand:.38,hills:.76,mountain:.78,volcanic:.56,scrub:.58,urban:.50,reclaimed:.34,water:.55,generic:.46,snow:.40,alpine:.44,plateau:.42,canyon:.54,valley:.66,volcano:.64,dunes:.52,downtown:.50,suburbs:.50,taiga:.88,tundra:.68,snowplain:.38,ice:.38,woodland:.82};

  const SH = VMShaders.build(HX, HY);
  const glc = $('#gl'), gl = glc.getContext('webgl2', {antialias:false, alpha:false, powerPreference:'high-performance'});
  let PT = null, PM = null, PR = null, PC = null, U = {}, UM = {}, UR = {}, UC = {}, tTerr, tProv, tSdf, tMat, tVol, tTown, townRect = null, tNoise, tPal, tBlend, tEnv, tEnv2, matFB, rbuf, vao, vaoRiver, glErr = '';
  let geoTex = null, mesh3d = null;
  let cityDirty = true, cityLast = 0, cityCost = 0, cityT = 0, cityWait = false, envDirty = true, volDirty = true, matRect = null, roadLabelsCache = null;

  let coast = VMCoast.buildCoast(land, W, H, HX, HY);
  let sdfArr = coast.coarseSdf;
  const dil = new Int32Array(N).fill(-1);
  function updateMaskDerived() {
    sdfArr = coast.coarseSdf;
    dil.fill(-1);
    /* grow land 5 px into the sea (nearest land pixel); only coastal pixels can spread, so start from those (same result, far less work) */
    for (let i = 0; i < N; i++) if (land[i]) dil[i] = i;
    let q = new Int32Array(N), nq = new Int32Array(N), qn = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x; if (!land[i]) continue;
      if ((x > 0 && !land[i - 1]) || (x < W - 1 && !land[i + 1]) || (y > 0 && !land[i - W]) || (y < H - 1 && !land[i + W]) ||
          (x > 0 && y > 0 && !land[i - W - 1]) || (x < W - 1 && y > 0 && !land[i - W + 1]) || (x > 0 && y < H - 1 && !land[i + W - 1]) || (x < W - 1 && y < H - 1 && !land[i + W + 1]) ||
          x === 0 || y === 0 || x === W - 1 || y === H - 1) q[qn++] = i;
    }
    for (let step = 0; step < 5 && qn; step++) {
      let nn = 0;
      for (let k = 0; k < qn; k++) {
        const i = q[k], x = i % W, y = (i / W) | 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
          const j = yy * W + xx;
          if (dil[j] < 0) { dil[j] = dil[i]; nq[nn++] = j; }
        }
      }
      const t = q; q = nq; nq = t; qn = nn;
    }
    for (let y = 0; y < EH; y++) for (let x = 0; x < EW; x++) {
      const mi = (y * 2) * W + (x * 2);
      landHalf[y * EW + x] = land[mi];
      sdfHalf[y * EW + x] = sdfArr[mi] * 0.5;
    }
  }
  updateMaskDerived();

  function rebuildCoast() {
    coast = VMCoast.buildCoast(land, W, H, HX, HY);
    updateMaskDerived();
    if (PT && tSdf) {
      gl.bindTexture(gl.TEXTURE_2D, tSdf);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, coast.W2, coast.H2, gl.RED, gl.FLOAT, coast.sdf2x);
    }
    relAll(); cityDirty = true;
    raster(); stats(); postState();
  }

  function chamferIn(m) {
    const d = new Float32Array(N); for (let i = 0; i < N; i++) d[i] = m[i] ? 1e6 : 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x; let v = d[i]; if (!v) continue;
      if (x) v = Math.min(v, d[i - 1] + 1);
      if (y) { v = Math.min(v, d[i - W] + 1); if (x) v = Math.min(v, d[i - W - 1] + 1.414); if (x < W - 1) v = Math.min(v, d[i - W + 1] + 1.414); }
      d[i] = v;
    }
    for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) {
      const i = y * W + x; let v = d[i]; if (!v) continue;
      if (x < W - 1) v = Math.min(v, d[i + 1] + 1);
      if (y < H - 1) { v = Math.min(v, d[i + W] + 1); if (x < W - 1) v = Math.min(v, d[i + W + 1] + 1.414); if (x) v = Math.min(v, d[i + W - 1] + 1.414); }
      d[i] = v;
    }
    return d;
  }
  /* the renderer's own coastline (vector SDF at 2x): generators use it so ports, quays and city edges sit on the coast you see */
  function sdfFine(x, y) {
    const W2 = coast.W2, H2 = coast.H2, A = coast.sdf2x;
    x = Math.max(0, Math.min(W2 - 1.001, x * 2 - .5)); y = Math.max(0, Math.min(H2 - 1.001, y * 2 - .5));
    const ix = x | 0, iy = y | 0, fx = x - ix, fy = y - iy, i = iy * W2 + ix;
    const a = A[i] + (A[i + 1] - A[i]) * fx, b = A[i + W2] + (A[i + W2 + 1] - A[i + W2]) * fx;
    return a + (b - a) * fy;
  }
  function sdfBil(x, y) {
    x = Math.max(0, Math.min(W - 1.001, x - .5)); y = Math.max(0, Math.min(H - 1.001, y - .5));
    const ix = x | 0, iy = y | 0, fx = x - ix, fy = y - iy, i = iy * W + ix;
    const a = sdfArr[i] + (sdfArr[i + 1] - sdfArr[i]) * fx, b = sdfArr[i + W] + (sdfArr[i + W + 1] - sdfArr[i + W]) * fx;
    return a + (b - a) * fy;
  }
  function mkTex(fmt, f2, type, w, h, filter, data) {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, fmt, w, h, 0, f2, type, data);
    return t;
  }
  /* The browser builds shaders in the background where it can (KHR_parallel_shader_compile): the terrain is shown as soon
     as its own two small programs are ready, and rivers, roads and buildings join in as theirs finish. */
  let glPending = false, glLost = false, glGen = 0;
  function startProg(vs, fs) {
    const mk = (t, src) => { const sh = gl.createShader(t); gl.shaderSource(sh, src); gl.compileShader(sh); return sh; };
    const p = gl.createProgram(), a = mk(gl.VERTEX_SHADER, vs), b = mk(gl.FRAGMENT_SHADER, fs);
    gl.attachShader(p, a); gl.attachShader(p, b); for (const n in VMCityGL.SLOTS) gl.bindAttribLocation(p, VMCityGL.SLOTS[n], n); gl.linkProgram(p); return {p, a, b};
  }
  function endProg(o) {
    if (!gl.getProgramParameter(o.p, gl.LINK_STATUS)) {
      const log = gl.getShaderInfoLog(o.a) || gl.getShaderInfoLog(o.b) || gl.getProgramInfoLog(o.p);
      throw new Error(log || (gl.isContextLost() ? 'The graphics driver stopped responding while preparing the map.' : 'shader build failed'));
    }
    return o.p;
  }
  const uniformsOf = p => { const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); for (let i = 0; i < n; i++) { const k = gl.getActiveUniform(p, i).name; u[k] = gl.getUniformLocation(p, k); } return u; };

  /* blocks, lots and buildings between the roads (fabric.js), and the code that draws them (citygl.js) */
  const landV = (x, y) => { const s = sdfFine(x, y), r = (S.env && S.env.coastRough) || 0, a = Math.abs(s); return a > .5 * r + .4 ? s : s + VMPlan.coastNoise(x, y) * r; };
  const riverCourses = () => S.lines.filter(L => L.kind === 'river' && L.pts && L.pts.length > 1).map(L => { const b = riverGeom(L).base; return {id:L.id, course:b.course || (b.course = b.p.map((p, i) => [p[0], p[1], b.hw[i]]))}; });
  const fabric = VMFabric.create({landV, rivers:riverCourses, triangulate:VMStreets.triangulate, cityReach:VMStreets.cityReach, fringeE:VMStreets.fringeE, validFringe:VMStreets.validFringe, nearWater:() => true});
  const cityGL = gl && VMCityGL.create(gl, fabric, {streets:VMStreets, noise:() => tNoise, sdf:() => tSdf, empty:() => vao, common:(u, v) => viewUni(u, v)});

  /* Create every GPU object and start building the shaders. Runs at start-up and again whenever the browser
     hands back a lost context (driver reset / GPU process restart); glReady then re-uploads all map data. */
  function initGL() {
    const gen = ++glGen, t0 = performance.now();
    PT = PM = PR = PC = null; U = {}; UM = {}; UR = {}; UC = {}; glErr = ''; cityGL.reset();
    try {
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      const pext = gl.getExtension('KHR_parallel_shader_compile');
      const jobs = {terrain:[SH.VS_FULL, SH.FS_TERRAIN], material:[SH.VS_FULL, SH.FS_MATERIAL], copy:[SH.VS_FULL, VMCityGL.FS_COPY], river:[SH.VS_RIVER, SH.FS_RIVER], ground:[SH.VS_GROUND, SH.FS_GROUND], road:[SH.VS_ROAD, SH.FS_ROAD], solid:[SH.VS_SOLID, SH.FS_SOLID], flat:[SH.VS_FLAT, SH.FS_FLAT], tree:[SH.VS_TREE, SH.FS_TREE], poly:[SH.VS_POLY, SH.FS_POLY]};
      const wait = new Map(); for (const n in jobs) wait.set(n, startProg(...jobs[n])); const got = {};
      glPending = true;
      const poll = () => {
        if (gen !== glGen || gl.isContextLost()) return; // superseded, or lost: the restore handler starts over
        try {
          let fresh = false;
          for (const [n, j] of wait) {
            if (pext && !gl.getProgramParameter(j.p, pext.COMPLETION_STATUS_KHR)) continue;
            const p = got[n] = endProg(j); wait.delete(n); fresh = true;
            if (n === 'river') { PR = p; UR = uniformsOf(p); } else if (n === 'material') { PM = p; UM = uniformsOf(p); } else if (n === 'copy') { cityGL.link('copy', p); PC = p; UC = uniformsOf(p); } else if (n !== 'terrain') cityGL.link(n, p);
          }
          if (!PT && got.terrain && PM && PC) {
            PT = got.terrain; U = uniformsOf(PT); gl.useProgram(PT); TERR_TEX.forEach((n, i) => gl.uniform1i(U[n], i)); glPending = false;
            console.info(`map terrain ready in ${Math.round(performance.now() - t0)} ms`); glReady();
          } else if (fresh && PT) ask();
          if (wait.size) setTimeout(poll, 40); else console.info(`map renderer ready in ${Math.round(performance.now() - t0)} ms`);
        } catch (e) { glPending = false; PT = null; glErr = String(e && e.message || e); console.error(glErr); askO(); postState(); }
      };
      setTimeout(poll, 0); // after start-up, so the rest of the editor is ready either way
      tTerr = mkTex(gl.R8UI, gl.RED_INTEGER, gl.UNSIGNED_BYTE, W, H, gl.NEAREST, new Uint8Array(N));
      tProv = mkTex(gl.R8UI, gl.RED_INTEGER, gl.UNSIGNED_BYTE, W, H, gl.NEAREST, new Uint8Array(N));
      tSdf = mkTex(gl.R16F, gl.RED, gl.FLOAT, coast.W2, coast.H2, gl.LINEAR, coast.sdf2x);
      tPal = mkTex(gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, 256, 8, gl.NEAREST, null);
      tBlend = mkTex(gl.R8, gl.RED, gl.UNSIGNED_BYTE, W, H, gl.LINEAR, new Uint8Array(N));
      tEnv = mkTex(gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, EW, EH, gl.LINEAR, null); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      tEnv2 = mkTex(gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, EW, EH, gl.LINEAR, null);
      tVol = mkTex(gl.RG8, gl.RG, gl.UNSIGNED_BYTE, 1, 1, gl.LINEAR, new Uint8Array(2)); volOn = false;
      tTown = mkTex(gl.R8, gl.RED, gl.UNSIGNED_BYTE, W, H, gl.LINEAR, new Uint8Array(N)); townRect = null;
      const nz = VMShaders.makeNoise(); tNoise = mkTex(gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, nz.size, nz.size, gl.LINEAR, nz.data);
      gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
      tMat = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D_ARRAY, tMat); gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 8, gl.RGBA8, W, H, 6);
      gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      matFB = gl.createFramebuffer(); vao = gl.createVertexArray(); vaoRiver = gl.createVertexArray(); rbuf = gl.createBuffer();
      if (window.VMGeoTex) {
        if (!geoTex) geoTex = VMGeoTex.create(gl, { onUpdate: tier => { ask(); if (mode3d) refresh3D(); if (!RENDER && (tier === 'macro' || tier === 'meso' || tier === 'stamps' || tier === 'live-swap')) { if (tab === 'terr') panel(); if (tool === 'stamp') opts(); } if (RENDER && tier === 'macro') postState(); } });
        else geoTex.reset(gl);
        geoTex.loadAll(gl);
      }
      if (window.VMMesh3D) {
        if (!mesh3d) mesh3d = VMMesh3D.create(gl);
        else mesh3d.reset(gl);
      }
    } catch (e) { glPending = false; glErr = String(e && e.message || e); }
  }
  if (gl) {
    setTimeout(initGL, 0); // once the rest of this file has run
    glPending = true;
    glc.addEventListener('webglcontextlost', e => {
      e.preventDefault(); // ask the browser to give the context back, instead of leaving the map dead until a reload
      console.warn('map renderer: graphics context lost; waiting for the browser to restore it');
      glLost = true; glPending = false; PT = null; glGen++; askO(); postState();
    });
    glc.addEventListener('webglcontextrestored', () => {
      glLost = false; fbA = fbB = fbL = null; cacheOk = false; rivMesh = {pc:-1, gs:[], runs:[]}; // all of these belonged to the old context
      initGL(); askO(); postState();
    });
  } else glErr = 'WebGL2 is not available';
  const TERR_TEX = ['uSdf','uProv','uPal','uBlend','uEnv','uEnv2','uVol','uN','uMat','uTown','uTerr','uGeoMacro','uGeoMeso','uGeoMicro','uGeoDem']; // texture units 0-14 of the terrain program
  /* once the terrain shader exists, upload everything that changed meanwhile and draw */
  function glReady() {
    gl.bindTexture(gl.TEXTURE_2D, tSdf); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, coast.W2, coast.H2, gl.RED, gl.FLOAT, coast.sdf2x);
    raster(); envDirty = true; relAll(); markRoads(); fabric.reset(); askO(); postState();
  }

  let dirty = null, palDirty = true, envRect = null;
  function raster(x0 = 0, y0 = 0, x1 = W - 1, y1 = H - 1) {
    x0 = Math.max(0, (x0 | 0) - 6); y0 = Math.max(0, (y0 | 0) - 6); x1 = Math.min(W - 1, (x1 | 0) + 6); y1 = Math.min(H - 1, (y1 | 0) + 6);
    const full = x0 === 0 && y0 === 0 && x1 === W - 1 && y1 === H - 1;
    if (full) palDirty = true;
    dirty = dirty ? {x0:Math.min(dirty.x0,x0),y0:Math.min(dirty.y0,y0),x1:Math.max(dirty.x1,x1),y1:Math.max(dirty.y1,y1)} : {x0,y0,x1,y1};
    if (full) ask(); else askRect(x0, y0, x1, y1);
  }
  /* a brush/climate edit of the half-resolution layers: upload and redraw just that patch */
  function envMark(ex0, ey0, ex1, ey1) {
    ex0 = Math.max(0, Math.floor(ex0) - 1); ey0 = Math.max(0, Math.floor(ey0) - 1); ex1 = Math.min(EW - 1, Math.ceil(ex1) + 1); ey1 = Math.min(EH - 1, Math.ceil(ey1) + 1);
    if (ex0 > ex1 || ey0 > ey1) return;
    envRect = envRect ? {x0:Math.min(envRect.x0,ex0),y0:Math.min(envRect.y0,ey0),x1:Math.max(envRect.x1,ex1),y1:Math.max(envRect.y1,ey1)} : {x0:ex0,y0:ey0,x1:ex1,y1:ey1};
    askRect(ex0 * 2, ey0 * 2, ex1 * 2 + 1, ey1 * 2 + 1);
  }
  function markRoads() { cityDirty = true; roadLabelsCache = null; ask(); }
  let upBuf = new Uint8Array(0);
  const upTmp = n => upBuf.length >= n ? upBuf : (upBuf = new Uint8Array(n));
  function upload(t, A, r) {
    const w = r.x1 - r.x0 + 1, h = r.y1 - r.y0 + 1, b = upTmp(w * h);
    for (let y = 0; y < h; y++) { const o = (r.y0 + y) * W + r.x0; for (let x = 0; x < w; x++) { const d = dil[o + x]; b[y * w + x] = d >= 0 ? A[d] : 0; } }
    gl.bindTexture(gl.TEXTURE_2D, t); gl.texSubImage2D(gl.TEXTURE_2D, 0, r.x0, r.y0, w, h, gl.RED_INTEGER, gl.UNSIGNED_BYTE, b);
  }
  const envBuf = new Uint8Array(EN * 4), envBuf2 = new Uint8Array(EN * 4);
  /* Heights are kept as 256 whole levels, which would show as terraces on gentle ground. The renderer gets a copy with 8 more
     bits: smoothed again and again, wide strokes first, but never more than half a level from the stored height, so slopes
     come out even and nothing that was generated or sculpted moves. Only land counts, so the coast isn't pulled down. */
  function boxOn(a, on, w, h, r, sum, num) {
    for (let y = 0; y < h; y++) { const o = y * w; let s = 0, n = 0; for (let x = 0; x < Math.min(r, w); x++) if (on[o + x]) { s += a[o + x]; n++; } for (let x = 0; x < w; x++) { if (x + r < w && on[o + x + r]) { s += a[o + x + r]; n++; } if (x > r && on[o + x - r - 1]) { s -= a[o + x - r - 1]; n--; } sum[o + x] = s; num[o + x] = n; } }
    const cs = new Float64Array(w), cn = new Int32Array(w); for (let y = 0; y < Math.min(r, h); y++) for (let x = 0, o = y * w; x < w; x++) { cs[x] += sum[o + x]; cn[x] += num[o + x]; }
    for (let y = 0; y < h; y++) { const o = y * w, i1 = o + r * w, i0 = o - (r + 1) * w, add = y + r < h, sub = y > r; for (let x = 0; x < w; x++) { if (add) { cs[x] += sum[i1 + x]; cn[x] += num[i1 + x]; } if (sub) { cs[x] -= sum[i0 + x]; cn[x] -= num[i0 + x]; } if (on[o + x] && cn[x]) a[o + x] = cs[x] / cn[x]; } }
  }
  function smoothElev(r) {
    const M = 20, x0 = Math.max(0, r.x0 - M), y0 = Math.max(0, r.y0 - M), x1 = Math.min(EW - 1, r.x1 + M), y1 = Math.min(EH - 1, r.y1 + M), w = x1 - x0 + 1, h = y1 - y0 + 1, n = w * h, a = new Float32Array(n), v = new Uint8Array(n), on = new Uint8Array(n); let flat = true;
    for (let y = 0; y < h; y++) for (let x = 0, i = (y0 + y) * EW + x0, o = y * w; x < w; x++, i++, o++) { a[o] = v[o] = elevL[i]; on[o] = landHalf[i]; if (v[o] !== v[0]) flat = false; }
    if (!flat) { const sum = new Float64Array(n), num = new Int32Array(n); for (const q of [7, 7, 4, 4, 2, 2, 1]) { boxOn(a, on, w, h, q, sum, num); for (let i = 0; i < n; i++) { const d = a[i] - v[i]; if (d > .5) a[i] = v[i] + .5; else if (d < -.5) a[i] = v[i] - .5; } } boxOn(a, on, w, h, 1, sum, num); boxOn(a, on, w, h, 1, sum, num); }
    for (let y = r.y0; y <= r.y1; y++) for (let x = r.x0, o = (y * EW + x) * 4, q = (y - y0) * w + x - x0; x <= r.x1; x++, o += 4, q++) { const t = Math.max(0, Math.min(65535, Math.round(a[q] * 256))); envBuf[o] = t >> 8; envBuf[o + 3] = t & 255; }
  }
  function uploadEnv(r) {
    r = {x0:Math.max(0, r.x0 - 16), y0:Math.max(0, r.y0 - 16), x1:Math.min(EW - 1, r.x1 + 16), y1:Math.min(EH - 1, r.y1 + 16)}; smoothElev(r);
    for (let y = r.y0; y <= r.y1; y++) for (let x = r.x0, i = y * EW + r.x0, o = i * 4; x <= r.x1; x++, i++, o += 4) {
      envBuf[o + 1] = moistL[i]; envBuf[o + 2] = varL[i];
      envBuf2[o] = tempL[i]; envBuf2[o + 1] = snowL[i]; envBuf2[o + 2] = 128; envBuf2[o + 3] = 255;
    }
    const w = r.x1 - r.x0 + 1, h = r.y1 - r.y0 + 1;
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, EW); gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, r.x0); gl.pixelStorei(gl.UNPACK_SKIP_ROWS, r.y0);
    gl.bindTexture(gl.TEXTURE_2D, tEnv2); gl.texSubImage2D(gl.TEXTURE_2D, 0, r.x0, r.y0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, envBuf2);
    gl.bindTexture(gl.TEXTURE_2D, tEnv); gl.texSubImage2D(gl.TEXTURE_2D, 0, r.x0, r.y0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, envBuf); gl.generateMipmap(gl.TEXTURE_2D);
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0); gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0); gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
  }
  /* the palette: rows 0-5 are the material layers of each terrain id (see FS_MATERIAL), row 6 the province colours,
     row 7 the real-world satellite & SRTM DEM atlas mapping [geoLayer, customTint, demWeight, expBoost] */
  function uploadPalette() {
    const b = new Uint8Array(256 * 8 * 4), v = V.mode, sat = v === 'sat' || v === 'hybrid', put = (row, id, r, g, bl, a) => b.set([r, g, bl, a].map(x => Math.max(0, Math.min(255, Math.round(x)))), (row * 256 + id) * 4), mix = (a, c, t) => a.map((x, i) => x + (c[i] - x) * t);
    const bare = sat ? [86, 108, 68] : [242, 240, 232];
    for (let i = 0; i < 256; i++) {
      put(0, i, ...bare, 255); put(1, i, 96, 114, 74, 100); put(5, i, 0, 0, 127.5, 0);
      put(7, i, 0, 0, (DEM_W.blank || 0.14) * 255, (EXP_B.blank || 0.66) * 255);
    }
    for (const t of S.terrains) {
      if (!t.id) continue; const kn = KIND[t.tex] != null ? t.tex : 'generic', c = rgb(t.color), c2 = rgb(t.color2 || DEFAULT_C2[t.tex] || t.color), [m, r] = MATS[kn] || MATS.generic, g = i => (m[i] || 0) * 255, ca = m[0] || 0;
      const forest = ca > .5, lawn = [118, 122, 82], base = sat ? forest ? mix(c, lawn, .6) : c : (MAP_TINT[kn] || mix([.92, .91, .88], c.map(x => x / 255), .25)).map(x => x * 255), second = forest ? mix(c2, lawn, .5) : c2, can = forest ? mix(c, c2, .25).map((x, i, a) => x * Math.pow(Math.max(1, 58 / Math.max(8, a[0] * .3 + a[1] * .59 + a[2] * .11)), .75)) : [58, 68, 42];
      put(0, t.id, ...base, 255); put(1, t.id, ...second, (t.variance ?? .45) * 255); put(2, t.id, can[0] * ca, can[1] * ca, can[2] * ca, ca * 255);
      put(3, t.id, g(1), g(2), g(3), g(4)); put(4, t.id, g(5), g(6), g(7), g(8)); put(5, t.id, (r[0] || 0) * 255, (r[1] || 0) * 255, (.5 + (r[2] || 0)) * 255, (r[3] || 0) * 255);
      const customTint = STARTER_IDS.has(t.id) ? 0 : 140;
      put(7, t.id, KIND[kn] || 0, customTint, (DEM_W[kn] ?? 0.25) * 255, (EXP_B[kn] ?? 0.52) * 255);
    }
    for (const p of S.provinces) put(6, p.id, ...rgb(p.color), 255);
    gl.bindTexture(gl.TEXTURE_2D, tPal); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 8, gl.RGBA, gl.UNSIGNED_BYTE, b);
  }
  /* terrain ids → material textures, only over the patch that changed */
  function drawMaterials(r) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, matFB); gl.useProgram(PM); gl.bindVertexArray(vao); gl.viewport(0, 0, W, H); gl.disable(gl.BLEND); gl.enable(gl.SCISSOR_TEST); gl.scissor(r.x0, r.y0, r.x1 - r.x0 + 1, r.y1 - r.y0 + 1);
    [tTerr, tPal, tSdf].forEach((t, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); }); gl.uniform1i(UM.uTerr, 0); gl.uniform1i(UM.uPal, 1); gl.uniform1i(UM.uSdf, 2); gl.uniform2f(UM.uMap, W, H);
    gl.activeTexture(gl.TEXTURE8); gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
    for (let l = 0; l < 6; l++) { gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, tMat, 0, l); gl.uniform1i(UM.uRow, l); gl.drawArrays(gl.TRIANGLES, 0, 3); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.disable(gl.SCISSOR_TEST); gl.bindTexture(gl.TEXTURE_2D_ARRAY, tMat); gl.generateMipmap(gl.TEXTURE_2D_ARRAY); gl.activeTexture(gl.TEXTURE0);
  }
  function flushGL() {
    if (!PT) return;
    const pm = V.mode === 'sat' || V.mode === 'hybrid' ? 1 : 2; if (palMode !== pm) { palMode = pm; palDirty = true; }
    if (dirty) {
      upload(tTerr, terr, dirty); upload(tProv, prov, dirty);
      const r = dirty, w = r.x1 - r.x0 + 1, h = r.y1 - r.y0 + 1;
      gl.pixelStorei(gl.UNPACK_ROW_LENGTH, W); gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, r.x0); gl.pixelStorei(gl.UNPACK_SKIP_ROWS, r.y0);
      gl.bindTexture(gl.TEXTURE_2D, tBlend); gl.texSubImage2D(gl.TEXTURE_2D, 0, r.x0, r.y0, w, h, gl.RED, gl.UNSIGNED_BYTE, blendL);
      gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0); gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0); gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
      matRect = matRect ? {x0:Math.min(matRect.x0, r.x0), y0:Math.min(matRect.y0, r.y0), x1:Math.max(matRect.x1, r.x1), y1:Math.max(matRect.y1, r.y1)} : r; dirty = null;
    }
    if (volDirty) { volDirty = false; uploadVolcanoes(); }
    if (envDirty) { envDirty = false; envRect = null; uploadEnv({x0:0, y0:0, x1:EW - 1, y1:EH - 1}); }
    else if (envRect) { uploadEnv(envRect); envRect = null; }
    if (palDirty) { palDirty = false; uploadPalette(); matRect = {x0:0, y0:0, x1:W - 1, y1:H - 1}; }
    if (matRect) { drawMaterials(matRect); matRect = null; }
    /* cities whose streets changed are rebuilt, a few per frame; while something is being dragged, at most every 120 ms,
       and never for more than about a third of the time */
    if (cityDirty) {
      const wait = (mode === 'dragPt' || mode === 'drag') && !exporting ? Math.max(120, cityCost * 2) - (performance.now() - cityLast) : 0;
      if (wait > 0) { clearTimeout(cityT); cityT = setTimeout(ask, wait); }
      else {
        const t0 = performance.now(), ids = fabric.update(S, exporting ? 0 : 40, toMap(cw / 2, ch / 2)); cityGL.upload(ids); if (ids.length) uploadTown(); cityLast = performance.now(); if (ids.length) cityCost = cityLast - t0; cityDirty = ids.left > 0; cityWait = cityDirty;
      }
    }
  }
  /* how built-up each map cell is: the area of its city blocks, shared out between the nearest cells */
  function uploadTown() {
    const a = new Float32Array(N); let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (const G of fabric.groups.values()) for (const b of G.blocks) {
      if (b.cx < 1 || b.cy < 1 || b.cx > W - 2 || b.cy > H - 2) continue; const x = b.cx - .5, y = b.cy - .5, ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, i = iy * W + ix, m = Math.min(1, b.area);
      a[i] += m * (1 - fx) * (1 - fy); a[i + 1] += m * fx * (1 - fy); a[i + W] += m * (1 - fx) * fy; a[i + W + 1] += m * fx * fy;
      if (ix < x0) x0 = ix; if (iy < y0) y0 = iy; if (ix + 1 > x1) x1 = ix + 1; if (iy + 1 > y1) y1 = iy + 1;
    }
    /* what was there before has to be cleared too */
    const now = x1 < 0 ? null : {x0, y0, x1, y1}, r = now && townRect ? {x0:Math.min(x0, townRect.x0), y0:Math.min(y0, townRect.y0), x1:Math.max(x1, townRect.x1), y1:Math.max(y1, townRect.y1)} : now || townRect; townRect = now; if (!r) return;
    const w = r.x1 - r.x0 + 1, h = r.y1 - r.y0 + 1, b = new Uint8Array(w * h); for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) b[y * w + x] = Math.min(255, a[(y + r.y0) * W + x + r.x0] * 255);
    gl.bindTexture(gl.TEXTURE_2D, tTown); gl.texSubImage2D(gl.TEXTURE_2D, 0, r.x0, r.y0, w, h, gl.RED, gl.UNSIGNED_BYTE, b);
  }
  let palMode = 0, volOn = false;

  /* ---------- volcano cones: distance to the cone's edge, normalised per cone, for terrain painted as a volcano ---------- */
  const GL_PAD = 14;
  const hasVolcano = () => S.terrains.some(t => t.tex === 'volcano');
  function relMark() { if (volOn || hasVolcano()) volDirty = true; needGL = true; }
  function relAll() { volDirty = true; ask(); }
  function uploadVolcanoes() {
    const ids = new Set(S.terrains.filter(t => t.tex === 'volcano').map(t => t.id)); let x0 = W, y0 = H, x1 = -1, y1 = -1;
    if (ids.size) for (let y = 0; y < H; y++) for (let x = 0, i = y * W; x < W; x++, i++) if (ids.has(terr[i]) && land[i]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < 0) { if (volOn) { gl.deleteTexture(tVol); tVol = mkTex(gl.RG8, gl.RG, gl.UNSIGNED_BYTE, 1, 1, gl.LINEAR, new Uint8Array(2)); volOn = false; } return; }
    x0 = Math.max(0, x0 - 8); y0 = Math.max(0, y0 - 8); x1 = Math.min(W - 1, x1 + 8); y1 = Math.min(H - 1, y1 + 8);
    const w = x1 - x0 + 1, h = y1 - y0 + 1, n = w * h, d = new Float32Array(n), on = new Uint8Array(n), a = new Float32Array(n), b = new Float32Array(n);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y + y0) * W + x + x0, j = y * w + x; if (ids.has(terr[i]) && land[i]) { on[j] = 1; d[j] = 1e6; } }
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const j = y * w + x; let v = d[j]; if (!v) continue; if (x) v = Math.min(v, d[j - 1] + 1); if (y) { v = Math.min(v, d[j - w] + 1); if (x) v = Math.min(v, d[j - w - 1] + 1.414); if (x < w - 1) v = Math.min(v, d[j - w + 1] + 1.414); } d[j] = v; }
    for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) { const j = y * w + x; let v = d[j]; if (!v) continue; if (x < w - 1) v = Math.min(v, d[j + 1] + 1); if (y < h - 1) { v = Math.min(v, d[j + w] + 1); if (x < w - 1) v = Math.min(v, d[j + w + 1] + 1.414); if (x) v = Math.min(v, d[j + w - 1] + 1.414); } d[j] = v; }
    for (let i = 0; i < n; i++) {
      if (on[i] !== 1) continue; let c = 0, mx = 1; const cone = [i]; on[i] = 2;
      while (c < cone.length) { const j = cone[c++], x = j % w; if (d[j] > mx) mx = d[j]; if (x > 0 && on[j - 1] === 1) { on[j - 1] = 2; cone.push(j - 1); } if (x < w - 1 && on[j + 1] === 1) { on[j + 1] = 2; cone.push(j + 1); } if (j >= w && on[j - w] === 1) { on[j - w] = 2; cone.push(j - w); } if (j < n - w && on[j + w] === 1) { on[j + w] = 2; cone.push(j + w); } }
      const size = Math.min(1, mx / 40); for (const j of cone) { a[j] = d[j] / mx; b[j] = size; }
    }
    const t = new Float32Array(n), cs = new Float64Array(w); for (const [f, r] of [[a, 3], [a, 3], [b, 2]]) { boxH(f, t, w, h, r); boxV(t, f, w, h, r, cs); }
    const out = new Uint8Array(N * 2); for (let y = 0; y < h; y++) for (let x = 0, j = y * w, o = ((y + y0) * W + x0) * 2; x < w; x++, j++, o += 2) { out[o] = a[j] * 255; out[o + 1] = b[j] * 255; }
    gl.deleteTexture(tVol); tVol = mkTex(gl.RG8, gl.RG, gl.UNSIGNED_BYTE, W, H, gl.LINEAR, out); volOn = true;
  }
  /* sliding box blurs over a ww×wh window, clamped at the window edges */
  function boxH(a, b, ww, wh, r) {
    const n = 2 * r + 1;
    for (let y = 0; y < wh; y++) {
      const o = y * ww; let s = 0;
      for (let x = -r; x <= r; x++) s += a[o + (x < 0 ? 0 : x >= ww ? ww - 1 : x)];
      for (let x = 0; x < ww; x++) { b[o + x] = s / n; const xa = x + r + 1, xs = x - r; s += a[o + (xa >= ww ? ww - 1 : xa)] - a[o + (xs < 0 ? 0 : xs)]; }
    }
  }
  function boxV(a, b, ww, wh, r, cs) {
    const n = 2 * r + 1; cs.fill(0, 0, ww);
    for (let y = -r; y <= r; y++) { const o = (y < 0 ? 0 : y >= wh ? wh - 1 : y) * ww; for (let x = 0; x < ww; x++) cs[x] += a[o + x]; }
    for (let y = 0; y < wh; y++) {
      const o = y * ww, ya = y + r + 1, ys = y - r, oa = (ya >= wh ? wh - 1 : ya) * ww, os = (ys < 0 ? 0 : ys) * ww;
      for (let x = 0; x < ww; x++) { b[o + x] = cs[x] / n; cs[x] += a[oa + x] - a[os + x]; }
    }
  }

  /* ---------- rivers: a natural channel built from the drawn line ----------
     The drawn line is the river's course; what is drawn on the map is derived from it, so every river, old or
     new, gets the same treatment:
     - a centripetal Catmull-Rom spline through the drawn points (no corners);
     - a width that grows downstream the way discharge does (hydraulic geometry, width ∝ distance^0.6), reaching
       the river's set width at the mouth;
     - free meanders scaled to the channel: wavelength about 11 channel widths, amplitude under one width,
       sinuosity that varies reach by reach, with the skewed, flattened loops of the Kinoshita curve;
     - no bend tighter than real channels allow (radius of curvature at least ~1.7 widths).
     At far zoom the line is relaxed further so no bend is tighter than its ribbon, which keeps the mesh from
     folding over itself (the old source of spiky artefacts). */
  const riverCache = new WeakMap(); let rivMesh = {pc:-1, gs:[], runs:[]};
  function splineRiver(pts, step, tag) {
    const P = []; for (const q of pts) if (!P.length || Math.hypot(q[0] - P[P.length - 1][0], q[1] - P[P.length - 1][1]) > 1e-3) P.push([q[0], q[1]]);
    if (P.length < 2) return P;
    const out = [tag ? [P[0][0], P[0][1], 0, 0] : [P[0][0], P[0][1]]], n = P.length;
    const ghost0 = [2 * P[0][0] - P[1][0], 2 * P[0][1] - P[1][1]], ghost1 = [2 * P[n - 1][0] - P[n - 2][0], 2 * P[n - 1][1] - P[n - 2][1]];
    const tj = (a, b) => Math.sqrt(Math.hypot(b[0] - a[0], b[1] - a[1])) || 1e-4;   // centripetal parameterisation
    for (let i = 0; i < n - 1; i++) {
      const p0 = i ? P[i - 1] : ghost0, p1 = P[i], p2 = P[i + 1], p3 = i + 2 < n ? P[i + 2] : ghost1;
      const t1 = tj(p0, p1), t2 = t1 + tj(p1, p2), t3 = t2 + tj(p2, p3), m = Math.max(1, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / step));
      const lerp = (a, b, ta, tb, t) => [((tb - t) * a[0] + (t - ta) * b[0]) / (tb - ta), ((tb - t) * a[1] + (t - ta) * b[1]) / (tb - ta)];
      for (let j = 1; j <= m; j++) {   // Barry–Goldman pyramid
        const t = t1 + (t2 - t1) * j / m, A1 = lerp(p0, p1, 0, t1, t), A2 = lerp(p1, p2, t1, t2, t), A3 = lerp(p2, p3, t2, t3, t);
        const q = lerp(lerp(A1, A2, 0, t2, t), lerp(A2, A3, t1, t3, t), t1, t2, t); if (tag) q.push(i, j / m); out.push(q);
      }
    }
    return out;
  }
  const hash1 = (i, sd) => { const x = Math.sin(i * 127.1 + sd * 311.7) * 43758.5453; return x - Math.floor(x); };
  const noise1 = (x, sd) => { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return hash1(i, sd) * (1 - u) + hash1(i + 1, sd) * u; };
  function cumOf(p) { const c = [0]; for (let i = 1; i < p.length; i++) c.push(c[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1])); return c; }
  /* signed curvature at i from its neighbours (positive = turning left, towards the left-hand normal) */
  function curvAt(p, i, m = 1) {
    const a = p[Math.max(0, i - m)], b = p[i], c = p[Math.min(p.length - 1, i + m)];
    const ab = Math.hypot(b[0] - a[0], b[1] - a[1]), bc = Math.hypot(c[0] - b[0], c[1] - b[1]), ac = Math.hypot(c[0] - a[0], c[1] - a[1]);
    if (ab < 1e-9 || bc < 1e-9 || ac < 1e-9) return 0;
    const cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    return 2 * cr / (ab * bc * ac);
  }
  /* resample a line (spacing ~need/3, kept between minSp and maxSp) and relax it until no bend is tighter than the radius it needs there */
  function relaxLine(src, needAt, minSp, maxSp = Infinity) {
    const cum = cumOf(src.p), len = cum[cum.length - 1];
    const p = [], al = [], hw = [];
    let s = 0, j = 0;
    while (true) {
      while (j < cum.length - 2 && cum[j + 1] < s) j++;
      const f = Math.max(0, Math.min(1, (s - cum[j]) / ((cum[j + 1] - cum[j]) || 1)));
      p.push([src.p[j][0] + (src.p[j + 1][0] - src.p[j][0]) * f, src.p[j][1] + (src.p[j + 1][1] - src.p[j][1]) * f]);
      al.push(src.al[j] + (src.al[j + 1] - src.al[j]) * f); hw.push(src.hw[j] + (src.hw[j + 1] - src.hw[j]) * f);
      if (s >= len) break;
      s = Math.min(len, s + Math.min(maxSp, Math.max(minSp, needAt(hw[hw.length - 1], al[al.length - 1]) / 3)));
    }
    const n = p.length;
    for (let it = 0; it < 240 && n > 2; it++) {
      let bad = false;
      for (let i = 1; i < n - 1; i++) {
        const k = Math.abs(curvAt(p, i)), need = needAt(hw[i], al[i]);
        if (k * need > 1) { bad = true; const mx = (p[i - 1][0] + p[i + 1][0]) / 2, my = (p[i - 1][1] + p[i + 1][1]) / 2; p[i][0] += (mx - p[i][0]) * .5; p[i][1] += (my - p[i][1]) * .5; }
      }
      if (!bad) break;
    }
    return {p, al, hw};
  }
  function riverGeom(L) {
    /* its points can be dragged in place, so compare them and not just the list */
    let sig = L.pts.length; for (const q of L.pts) sig = Math.imul(Math.imul(sig ^ (q[0] * 1024 | 0), 16777619) ^ (q[1] * 1024 | 0), 16777619);
    let g = riverCache.get(L); if (g && g.sig === sig && g.w === L.width) return g;
    const seed = [...String(L.id)].reduce((a, c) => a * 31 + c.charCodeAt(0) & 65535, 7) / 97;
    let p = splineRiver(L.pts, .15);
    if (!L.dir && p.length > 1 && sdfBil(p[0][0], p[0][1]) < sdfBil(p[p.length - 1][0], p[p.length - 1][1])) p.reverse();   // source first (rivers the generator made are already drawn that way: dir)
    let cum = cumOf(p); const len = cum[cum.length - 1] || 1;
    /* wider downstream, and flaring into an estuary over the last stretch if it ends in the sea */
    let shore = Infinity; if (sdfBil(p[p.length - 1][0], p[p.length - 1][1]) < .3) { let i = p.length - 1; while (i > 0 && sdfBil(p[i][0], p[i][1]) <= 0) i--; shore = cum[i]; }
    const flare = 1.5 + 2.4 * L.width, hw = cum.map(c => { const t = Math.max(0, 1 - Math.max(0, shore - c) / flare); return L.width / 2 * (.18 + .82 * Math.pow(c / len, .6)) * (1 + .95 * t * t); });
    /* meanders: displace the spline sideways along its own normal */
    const nrm0 = p.map((_, i) => { const a = p[Math.max(0, i - 2)], b = p[Math.min(p.length - 1, i + 2)], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1; return [-dy / l, dx / l]; });
    let ph = noise1(seed, 3) * 6.283; const mp = [];
    for (let i = 0; i < p.length; i++) {
      const w = 2 * hw[i], ds = i ? cum[i] - cum[i - 1] : 0, lam = 11 * w * (.75 + .5 * noise1(cum[i] / (w * 30) + seed, 5));
      ph += 6.2832 * ds / lam;
      const sinu = Math.max(0, noise1(cum[i] / (w * 40) + seed * 2, 9) * 1.3 - .25);           // straight reaches and winding ones
      const kb = Math.abs(curvAt(p, i)), calm = 1 / (1 + (kb * 6 * hw[i]) ** 2);               // the drawn line already bends here: leave it be
      const ends = Math.min(1, cum[i] / (w * 4), (len - cum[i]) / (w * 6));                      // fade in at the source, out at the mouth
      const a = .55 * w * sinu * calm * Math.max(0, ends), off = a * (Math.sin(ph) - .12 * Math.sin(3 * ph) + .1 * Math.cos(3 * ph));   // Kinoshita-style skew and flattening
      mp.push([p[i][0] + nrm0[i][0] * off, p[i][1] + nrm0[i][1] * off]);
    }
    /* relax at a spacing of a third of the bend radius (so whole bends round off, not just single points),
       then run a fine spline back through the result */
    const coarse = relaxLine({p:mp, al:cum, hw}, h => 3.4 * h, .02);
    const fine = coarse.p.length > 1 ? splineRiver(coarse.p, .05, true) : [];
    const base = fine.length > 1 ? {p:fine.map(q => [q[0], q[1]]), al:fine.map(q => coarse.al[q[2]] + (coarse.al[Math.min(q[2] + 1, coarse.al.length - 1)] - coarse.al[q[2]]) * q[3]),
      hw:fine.map(q => coarse.hw[q[2]] + (coarse.hw[Math.min(q[2] + 1, coarse.hw.length - 1)] - coarse.hw[q[2]]) * q[3])} : coarse;
    /* from here on `al` counts half-widths, not cells: the wobble of the banks keeps pace with the channel as it widens */
    { let q = 0, was = base.al[0]; base.al = base.al.map((a, i) => { q += (a - was) / (base.hw[i] + .03); was = a; return q; }); }
    g = {sig, w:L.width, base, seed, lod:new Map()};
    riverCache.set(L, g);
    return g;
  }
  /* one ribbon (triangle strip) along a line: x, y, along, across, half width of the channel, curvature × half width */
  function riverStrip(line, half) {
    const {p, al, hw} = line, n = p.length, v = new Float32Array(n * 12), cum = cumOf(p), sp = (cum[n - 1] || 1) / Math.max(1, n - 1);
    /* bend curvature measured over about a channel width (point-to-point curvature is too jittery for point bars),
       then averaged along the river; the ribbon is never wider than the tightest nearby bend allows */
    const kr = p.map((_, i) => curvAt(p, i, Math.max(1, Math.round(hw[i] * 2 / sp)))), ks = kr.map((_, i) => { let t = 0, c = 0; const m = Math.max(1, Math.round(hw[i] * 2 / sp)); for (let j = Math.max(0, i - m); j <= Math.min(n - 1, i + m); j++) { t += kr[j]; c++; } return t / c; });
    for (let i = 0; i < n; i++) {
      const a = p[Math.max(0, i - 1)], b = p[Math.min(n - 1, i + 1)], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, nx = -dy / l, ny = dx / l;
      const kmax = Math.max(Math.abs(curvAt(p, i)), Math.abs(kr[i])), h = Math.max(Math.min(half(i), .95 / Math.max(kmax, 1e-6)), 1e-4), kh = ks[i] * hw[i], o = i * 12;
      v.set([p[i][0] + nx * h, p[i][1] + ny * h, al[i], h, hw[i], kh, p[i][0] - nx * h, p[i][1] - ny * h, al[i], -h, hw[i], kh], o);
    }
    return v;
  }
  /* the water ribbon and the wider riparian (bankside vegetation) ribbon for a river at pixel size pc (cells) */
  function riverMeshes(g, pc) {
    const b = Math.round(Math.log(Math.max(pc, 1e-3)) / Math.log(1.35)); let m = g.lod.get(b);
    if (!m) {
      const pcb = Math.pow(1.35, b);
      const wNeed = h => Math.max(3.4 * h, (h * 1.35 + 1.6 * pcb) / .95), cNeed = h => (h * 1.3 + Math.max(h * 2.6, .14) + 1.6 * pcb) / .95;
      const sp = Math.max(.05, pcb * .5), wl = pcb * 2 < 3.4 * Math.min(...g.base.hw) ? g.base : relaxLine(g.base, wNeed, sp, sp * 2);
      m = {water:wl, corr:relaxLine(g.base, cNeed, sp, sp * 2)};
      if (g.lod.size > 12) g.lod.clear(); g.lod.set(b, m);
    }
    const wv = riverStrip(m.water, i => { return m.water.hw[i] * 1.35 + 1.6 * pc; });
    const cv = riverStrip(m.corr, i => { const h = m.corr.hw[i]; return h * 1.3 + Math.max(h * 2.6, .14) + 1.6 * pc; });
    return {wv, cv};
  }
  function geoUni(u, g) { gl.uniform4f(u.uGeo, g ? 1 : 0, g ? g.region : 0, g ? g.pc : 0, 0); if (g) { gl.uniform4f(u.uGeoBox, ...g.box); gl.uniform4f(u.uGeoRef, ...g.ref); gl.uniform1f(u.uGeoKm, g.km); } }
  const viewModeNum = () => V.mode === 'map' ? 1 : V.mode === 'hybrid' ? 2 : V.mode === 'topo' ? 3 : V.mode === 'pol' ? 4 : 0;
  /* the uniforms every map program shares */
  function viewUni(u, v) { gl.uniform2f(u.uRes, v.w, v.h); gl.uniform2f(u.uOrigin, v.ox, v.oy); gl.uniform3f(u.uView, 0, 0, v.k); gl.uniform1f(u.uScale, v.sc); gl.uniform2f(u.uMap, W, H); geoUni(u, v.geo); }

  function activeOverlay() {
    if (exporting) return 0;
    if (tool === 'sculpt' && autoOverlay) return 1;
    if (tool === 'climate' && autoOverlay) {
      if (climateMode === 'warmer' || climateMode === 'colder') return 4;
      if (climateMode === 'snowAdd' || climateMode === 'snowMelt') return 5;
      return climateMode.startsWith('var') ? 3 : 2;
    }
    return V.overlay;
  }

  /* rivers, in two parts: 0 the green banks (under the city), 1 the water (over it, under the bridges) */
  function drawRivers(part, v) {
    if (!PR) return; const E = S.env || defaultEnv(), pcell = v.geo ? v.geo.pc : 1 / (v.k * v.sc);
    const gs = []; for (const L of S.lines) if (L.kind === 'river' && L.pts && L.pts.length > 1) gs.push(riverGeom(L)); if (!gs.length) return;
    gl.useProgram(PR); viewUni(UR, v); gl.uniform1f(UR.uViewMode, v.mode); gl.uniform1f(UR.uCoastRough, E.coastRough); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tSdf); gl.uniform1i(UR.uSdf, 0);
    gl.bindVertexArray(vaoRiver); gl.bindBuffer(gl.ARRAY_BUFFER, rbuf);
    /* every river's two ribbons in one buffer, rebuilt only when the rivers or the zoom change */
    if (rivMesh.pc !== pcell || rivMesh.gs.length !== gs.length || gs.some((g, i) => g !== rivMesh.gs[i])) {
      const ms = gs.map(g => riverMeshes(g, pcell)); let tot = 0; for (const m of ms) tot += m.wv.length + m.cv.length;
      const a = new Float32Array(tot), runs = []; let o = 0;
      for (let i = 0; i < ms.length; i++) { a.set(ms[i].cv, o); runs.push([0, gs[i].seed, o / 6, ms[i].cv.length / 6]); o += ms[i].cv.length; }
      for (let i = 0; i < ms.length; i++) { a.set(ms[i].wv, o); runs.push([1, gs[i].seed, o / 6, ms[i].wv.length / 6]); o += ms[i].wv.length; }
      gl.bufferData(gl.ARRAY_BUFFER, a, gl.DYNAMIC_DRAW); rivMesh = {pc:pcell, gs, runs};
      const A = VMCityGL.SLOTS; for (const [s, n, off] of [[A.aPos, 2, 0], [A.aUV, 2, 8], [A.aHw, 1, 16], [A.aK, 1, 20]]) { gl.enableVertexAttribArray(s); gl.vertexAttribPointer(s, n, gl.FLOAT, false, 24, off); }
    }
    const run = mode => { gl.uniform1f(UR.uPart, mode); for (const [p, seed, first, count] of rivMesh.runs) if (p === part) { gl.uniform1f(UR.uSeed, seed); gl.drawArrays(gl.TRIANGLE_STRIP, first, count); } };
    if (!part) return run(0);
    /* first settle which river owns each pixel (in the depth buffer), then colour each pixel once */
    gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.depthFunc(gl.LESS); gl.colorMask(false, false, false, false); run(2);
    gl.colorMask(true, true, true, true); gl.depthMask(false); gl.depthFunc(gl.LEQUAL); run(1);
    gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT); gl.disable(gl.DEPTH_TEST);
  }

  /* Draw the map into framebuffer fb (null = the screen), limited to rects rs [x0, y0, x1, y1] (top-left origin, px).
     The terrain goes first, in bands so that no single draw keeps the card busy for long, then everything on top of it
     once per rect. budget: ms to spend on new building tiles (0 = make all of them now). Returns the tiles still to come. */
  function paint(fb, rs, w, h, vx, vy, vk, sc, geo, budget = 0) {
    if (!PT) return [];
    const E = S.env || defaultEnv(), az = E.sunAz * Math.PI / 180, alt = E.sunAlt * Math.PI / 180, ov = activeOverlay(), left = [];
    const v = {w, h, fb, ox:-vx / vk, oy:-vy / vk, k:vk, sc, geo, mode:viewModeNum(), rough:E.coastRough, budget, lpc:geo ? geo.pc : 1 / (vk * (exporting ? sc : dpr)), show:{roads:V.roads, rail:V.rail, buildings:V.buildings, rivers:V.lines && S.lines.length > 0}, river:p => drawRivers(p, v)};
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.viewport(0, 0, w, h); gl.disable(gl.BLEND); gl.useProgram(PT); gl.bindVertexArray(vao); viewUni(U, v);
    [tSdf, tProv, tPal, tBlend, tEnv, tEnv2, tVol, tNoise].forEach((t, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); });
    gl.activeTexture(gl.TEXTURE8); gl.bindTexture(gl.TEXTURE_2D_ARRAY, tMat);
    gl.activeTexture(gl.TEXTURE9); gl.bindTexture(gl.TEXTURE_2D, tTown);
    gl.activeTexture(gl.TEXTURE10); gl.bindTexture(gl.TEXTURE_2D, tTerr);
    const gt = geoTex ? geoTex.textures() : null;
    if (gt) {
      gl.activeTexture(gl.TEXTURE11); gl.bindTexture(gl.TEXTURE_2D_ARRAY, gt.macro);
      gl.activeTexture(gl.TEXTURE12); gl.bindTexture(gl.TEXTURE_2D_ARRAY, gt.meso);
      gl.activeTexture(gl.TEXTURE13); gl.bindTexture(gl.TEXTURE_2D_ARRAY, gt.micro);
      gl.activeTexture(gl.TEXTURE14); gl.bindTexture(gl.TEXTURE_2D_ARRAY, gt.dem);
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform2i(U.uMapI, W, H); gl.uniform1f(U.uBorderPx, 1.15 * sc); gl.uniform4f(U.uFlags, V.terrain ? 1 : 0, showProv() ? 1 : 0, V.alpha, V.borders ? 1 : 0); gl.uniform1f(U.uViewMode, v.mode);
    gl.uniform4f(U.uSun, Math.cos(alt) * Math.sin(az), -Math.cos(alt) * Math.cos(az), Math.sin(alt), E.relief); gl.uniform4f(U.uStyle, E.softness, E.contours ? 1 : 0, E.coastRough, ov); gl.uniform1f(U.uShowBlend, tool === 'blend' && !exporting ? 1 : 0);
    const gr = geoTex ? geoTex.readyVec() : [0, 0, 0, 0];
    if (U.uGeoReady) gl.uniform4f(U.uGeoReady, gr[0], gr[1], gr[2], gr[3]);
    gl.enable(gl.SCISSOR_TEST);
    for (const [x0, y0, x1, y1] of rs) for (let y = y0; y < y1; y += 384) { const yb = Math.min(y1, y + 384); gl.scissor(x0, h - yb, x1 - x0, yb - y); gl.drawArrays(gl.TRIANGLES, 0, 3); if (y1 - y0 > 384) gl.flush(); }
    gl.disable(gl.SCISSOR_TEST);
    const B = 2048; for (const [x0, y0, x1, y1] of rs) for (let y = y0; y < y1; y += B) for (let x = x0; x < x1; x += B * 2) { const xb = Math.min(x1, x + B * 2), yb = Math.min(y1, y + B); left.push(...cityGL.draw({...v, x, y:h - yb, rw:xb - x, rh:yb - y})); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    if (exporting && !geo) { gl.colorMask(false, false, false, true); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); gl.colorMask(true, true, true, true); } // alpha held the hill shade
    return left;
  }
  const showProv = () => V.provFill || V.mode === 'pol' || tab === 'prov';
  let lowQ = false, lowT = 0; function interact() { lowQ = true; clearTimeout(lowT); lowT = setTimeout(() => { lowQ = false; needGL = true; }, 220); }
  let exporting = false;
  /* the picture in the bound framebuffer as a canvas */
  function readCanvas(w, h) {
    const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d'), rows = 512, a = new Uint8Array(w * rows * 4);
    for (let y = 0; y < h; y += rows) { const n = Math.min(rows, h - y), id = x.createImageData(w, n); gl.readPixels(0, y, w, n, gl.RGBA, gl.UNSIGNED_BYTE, a); for (let r = 0; r < n; r++) id.data.set(a.subarray((n - 1 - r) * w * 4, (n - r) * w * 4), r * w * 4); x.putImageData(id, 0, h - y - n); }
    return c;
  }
  function offscreen(w, h, fn) {
    const fb = gl.createFramebuffer(), rb = gl.createRenderbuffer(); gl.bindRenderbuffer(gl.RENDERBUFFER, rb); gl.renderbufferStorage(gl.RENDERBUFFER, gl.RGBA8, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, rb);
    try { fn(fb); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); return readCanvas(w, h); } finally { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(fb); gl.deleteRenderbuffer(rb); cityGL.trim(); }
  }
  function exportGL(s) {
    exporting = true; const w = Math.round(W * s), h = Math.round(H * s);
    try { return offscreen(w, h, fb => { flushGL(); paint(fb, [[0, 0, w, h]], w, h, 0, 0, s, 1); }); } finally { exporting = false; needGL = true; ask(); }
  }
  function exportGeo(q) {
    const mx = Math.min(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE), gl.getParameter(gl.MAX_VIEWPORT_DIMS)[0], gl.getParameter(gl.MAX_VIEWPORT_DIMS)[1]);
    const w = Math.max(1, Math.min(mx, q.w | 0)), h = Math.max(1, Math.min(mx, q.h | 0)), V0 = {...V}, t0 = tab;
    exporting = true; tab = 'view';
    const mode = (q.style === 'streets' || q.style === 'dark') ? 'map' : q.style === 'topo' ? 'topo' : q.style === 'pol' ? 'pol' : 'sat';
    Object.assign(V, {mode, terrain:true, lines:q.rivers !== false, roads:q.roads !== false, buildings:q.roads !== false, provFill:!!q.provFill, borders:!!q.borders});
    const geo = {region:q.region === 'harper' ? 1 : 0, box:q.box, ref:q.ref, km:q.km, pc:q.pc * (q.w / w)};
    try { const c = offscreen(w, h, fb => { flushGL(); paint(fb, [[0, 0, w, h]], w, h, 0, 0, 1, 1, geo); }); return new Promise(r => c.toBlob(r, 'image/png')); }
    finally { Object.assign(V, V0); tab = t0; exporting = false; needGL = true; ask(); }
  }

  /* ---------- view ---------- */
  const cv = $('#map'), ctx = cv.getContext('2d'), stage = $('#stage');
  let k = 1, px = 0, py = 0, cw = 0, ch = 0, dpr = 1, moved = false, need = true, needGL = true, mouse = null;
  /* redraw requests: ask = everything; askRect = only part of the terrain (map cells); askO = the label/marker
     layer; askC = only the cursor and in-progress shapes drawn over it */
  let glFull = true, glRects = [], baseDirty = true;
  const ask = () => { need = true; needGL = true; glFull = true; baseDirty = true; dirty3d = true; }, askO = () => { need = true; baseDirty = true; }, askC = () => { need = true; };
  function askRect(x0, y0, x1, y1) { needGL = true; need = true; dirty3d = true; if (!glFull) glRects.push([x0 - GL_PAD, y0 - GL_PAD, x1 + GL_PAD, y1 + GL_PAD]); }
  const snapPx = v => Math.round(v * dpr) / dpr;

  /* The finished terrain picture is kept in a texture (cache). An edit redraws only the patch it touched,
     a pan slides the cached picture and draws only the strip that came into view; zooming draws a
     half-resolution preview until it settles, then one full-quality frame. */
  let fbA = null, fbB = null, fbL = null, cacheOk = false, cV = {px:0, py:0, k:0}, PB = null, UB = {};
  function mkFbo(w, h) {
    const tex = mkTex(gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, w, h, gl.LINEAR, null), fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return {fb, tex, w, h};
  }
  const dropFbo = f => { if (f) { gl.deleteFramebuffer(f.fb); gl.deleteTexture(f.tex); } return null; };
  /* copy a finished picture to another target, moved by (dx, dy) GL pixels, or stretched to fill it */
  function blit(src, dst, w, h, dx = 0, dy = 0) {
    gl.disable(gl.SCISSOR_TEST); gl.bindFramebuffer(gl.READ_FRAMEBUFFER, src.fb); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, dst ? dst.fb : null);
    if (src.w !== w || src.h !== h) gl.blitFramebuffer(0, 0, src.w, src.h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.LINEAR);
    else { const x0 = Math.max(0, dx), y0 = Math.max(0, dy), x1 = Math.min(w, w + dx), y1 = Math.min(h, h + dy); if (x1 > x0 && y1 > y0) gl.blitFramebuffer(x0 - dx, y0 - dy, x1 - dx, y1 - dy, x0, y0, x1, y1, gl.COLOR_BUFFER_BIT, gl.NEAREST); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  function renderGL() {
    const w = Math.max(1, Math.round(cw * dpr)), h = Math.max(1, Math.round(ch * dpr));
    if (glc.width !== w || glc.height !== h) { glc.width = w; glc.height = h; }
    flushGL();
    if (!fbA || fbA.w !== w || fbA.h !== h) { fbA = dropFbo(fbA); fbB = dropFbo(fbB); fbA = mkFbo(w, h); fbB = mkFbo(w, h); cacheOk = false; }
    const full = glFull || !cacheOk, rects = glRects; glFull = false; glRects = [];
    const toScreen = r => { const x0 = Math.max(0, Math.floor((px + r[0] * k) * dpr) - 2), y0 = Math.max(0, Math.floor((py + r[1] * k) * dpr) - 2), x1 = Math.min(w, Math.ceil((px + (r[2] + 1) * k) * dpr) + 2), y1 = Math.min(h, Math.ceil((py + (r[3] + 1) * k) * dpr) + 2); return x1 > x0 && y1 > y0 ? [x0, y0, x1, y1] : null; };
    const dx = Math.round((px - cV.px) * dpr), dy = Math.round((py - cV.py) * dpr);
    const same = !full && cV.k === k && cV.px === px && cV.py === py;
    const slide = !full && !same && cV.k === k && Math.abs((px - cV.px) * dpr - dx) < 1e-3 && Math.abs((py - cV.py) * dpr - dy) < 1e-3 && Math.abs(dx) < w && Math.abs(dy) < h;
    let scr = rects.map(toScreen).filter(Boolean), area = 0, todo = []; for (const r of scr) area += (r[2] - r[0]) * (r[3] - r[1]);
    if (scr.length > 6 || area > w * h) { let a0 = w, b0 = h, a1 = 0, b1 = 0; for (const r of scr) { a0 = Math.min(a0, r[0]); b0 = Math.min(b0, r[1]); a1 = Math.max(a1, r[2]); b1 = Math.max(b1, r[3]); } scr = [[a0, b0, a1, b1]]; area = (a1 - a0) * (b1 - b0); }
    if (same && !(lowQ && area > w * h * .5)) {
      if (scr.length) todo = paint(fbA.fb, scr, w, h, px, py, k, dpr, undefined, 10);
    } else if (slide) {
      blit(fbA, fbB, w, h, dx, -dy); const t = fbA; fbA = fbB; fbB = t;
      const strips = [];
      if (dx > 0) strips.push([0, 0, dx, h]); else if (dx < 0) strips.push([w + dx, 0, w, h]);
      if (dy > 0) strips.push([0, 0, w, dy]); else if (dy < 0) strips.push([0, h + dy, w, h]);
      todo = paint(fbA.fb, strips.concat(scr), w, h, px, py, k, dpr, undefined, 5); cV = {px, py, k};
    } else if (lowQ) {
      /* moving fast: a quarter-cost preview; the full-quality frame follows when it settles */
      const sl = Math.max(.5, dpr * .5), lw = Math.max(1, Math.round(cw * sl)), lh = Math.max(1, Math.round(ch * sl));
      if (!fbL || fbL.w !== lw || fbL.h !== lh) { fbL = dropFbo(fbL); fbL = mkFbo(lw, lh); }
      cacheOk = false; paint(fbL.fb, [[0, 0, lw, lh]], lw, lh, px, py, k, lw / cw, undefined, 4); blit(fbL, null, w, h); return;
    } else {
      todo = paint(fbA.fb, [[0, 0, w, h]], w, h, px, py, k, dpr, undefined, 14); cacheOk = true; cV = {px, py, k};
    }
    blit(fbA, null, w, h);
    /* building tiles still to be made: carry on next frame, redrawing only where they go */
    if (todo.length) { for (const b of todo) glRects.push([b[0] - .4, b[1] - .4, b[2] - .6, b[3] - .6]); needGL = need = true; }
    if (cityWait) { cityWait = false; setTimeout(ask, 0); }
  }

  /* ---------- Interactive 3D Geography Mesh view ---------- */
  let dirty3d = true;
  function rectFor3D() {
    if (scope3d === 'main') return [HAS_INSET ? HX : 0, 0, W - (HAS_INSET ? HX : 0), H];
    if (scope3d === 'harper' && HAS_INSET) return [0, HY, HX, H - HY];
    /* current 2D viewport clamped to map bounds */
    const x0 = Math.max(0, -px / k), y0 = Math.max(0, -py / k);
    const x1 = Math.min(W, (cw - px) / k), y1 = Math.min(H, (ch - py) / k);
    const rw = Math.max(12, x1 - x0), rh = Math.max(12, y1 - y0);
    const side = Math.min(Math.max(rw, rh), Math.max(W, H));
    const cx = (x0 + x1) * 0.5, cy = (y0 + y1) * 0.5;
    const bx = Math.max(0, Math.min(W - side, cx - side * 0.5));
    const by = Math.max(0, Math.min(H - side, cy - side * 0.5));
    return [bx, by, Math.min(side, W - bx), Math.min(side, H - by)];
  }
  function refresh3D() { dirty3d = true; if (mode3d) { needGL = true; need = true; } }
  function render3D() {
    if (!mesh3d || !PT) return;
    const w = Math.max(1, Math.round(cw * dpr)), h = Math.max(1, Math.round(ch * dpr));
    if (glc.width !== w || glc.height !== h) { glc.width = w; glc.height = h; }
    flushGL();
    if (dirty3d) {
      dirty3d = false;
      const oldExp = exporting; exporting = true;
      try {
        mesh3d.capture((fb, tw, th, vx, vy, vk) => {
          paint(fb, [[0, 0, tw, th]], tw, th, vx, vy, vk, 1, undefined, 0);
        }, rectFor3D());
      } finally { exporting = oldExp; }
    }
    const E = S.env || defaultEnv(), az = E.sunAz * Math.PI / 180, alt = E.sunAlt * Math.PI / 180;
    mesh3d.draw(w, h, { W, H, HX, HY, tEnv, tSdf, tVol, sun: [Math.cos(alt) * Math.sin(az), -Math.cos(alt) * Math.cos(az), Math.sin(alt)] });
  }
  function updateBar3D() {
    const bar = $('#bar3d'); if (!bar) return;
    bar.hidden = !mode3d;
    const btn = $('#btn3d'); if (btn) btn.classList.toggle('on', mode3d);
    const oEl = $('#opts'), zEl = $('#zoom');
    if (oEl) oEl.style.display = mode3d ? 'none' : '';
    if (zEl) zEl.style.display = mode3d ? 'none' : '';
    if (!mode3d || !mesh3d) return;
    const c = mesh3d.cam;
    bar.innerHTML = `<b>3D Geography Mesh</b>
      <span class="seg" id="sc3d"><button data-s="view" class="${scope3d==='view'?'on':''}">Current Area</button><button data-s="main" class="${scope3d==='main'?'on':''}">Full Mainland</button>${HAS_INSET?`<button data-s="harper" class="${scope3d==='harper'?'on':''}">Harper Island</button>`:''}</span>
      <label>Relief <input type="range" id="ex3d" min="0.4" max="4" step="0.1" value="${c.exag}"> <span id="ex3dv">${c.exag.toFixed(1)}×</span></label>
      <label>Haze <input type="range" id="hz3d" min="0" max="2" step="0.1" value="${c.haze}"></label>
      <button class="btn" id="rst3d" style="min-height:30px;padding:0 10px">Reset View</button>
      <button class="btn" id="snap3d" style="min-height:30px;padding:0 10px">Snapshot .png</button>
      <button class="btn pri" id="exit3d" style="min-height:30px;padding:0 12px">Back to 2D</button>
      <span style="font-size:12px;color:var(--muted)">Drag: orbit · Right-drag/Shift: pan · Scroll: zoom</span>`;
    const sc = $('#sc3d'); if (sc) sc.onclick = e => { const b = e.target.closest('button'); if (b) { scope3d = b.dataset.s; Object.assign(mesh3d.cam, { tx: 0, tz: 0, dist: 2.15 }); refresh3D(); updateBar3D(); } };
    const ex = $('#ex3d'); if (ex) ex.oninput = e => { mesh3d.cam.exag = +e.target.value; const v = $('#ex3dv'); if (v) v.textContent = mesh3d.cam.exag.toFixed(1) + '×'; needGL = true; };
    const hz = $('#hz3d'); if (hz) hz.oninput = e => { mesh3d.cam.haze = +e.target.value; needGL = true; };
    const rs = $('#rst3d'); if (rs) rs.onclick = () => { Object.assign(mesh3d.cam, { yaw: -0.45, pitch: 0.58, dist: 2.15, tx: 0, tz: 0 }); needGL = true; };
    const sn = $('#snap3d'); if (sn) sn.onclick = () => { render3D(); const c2 = readCanvas(glc.width, glc.height); c2.toBlob(b => { if (b) saveLink(MAPID + '-3d-mesh.png', b); }, 'image/png'); };
    const xt = $('#exit3d'); if (xt) xt.onclick = () => toggle3D(false);
  }
  function toggle3D(on) {
    if (!mesh3d) return toast('3D Geography Mesh is still loading…');
    mode3d = on === undefined ? !mode3d : !!on;
    if (mode3d) { dirty3d = true; needGL = true; need = true; stage.style.cursor = 'grab'; }
    else { stage.style.cursor = tool === 'pan' ? 'grab' : tool === 'select' ? 'default' : 'crosshair'; ask(); }
    updateBar3D();
  }
  const btn3d = $('#btn3d'); if (btn3d) btn3d.onclick = () => toggle3D();

  /* Effective brush radius in map cells (automatically adapts to zoom when brushAuto is on) */
  function effBrush() {
    if (!brushAuto) return brush;
    return Math.max(0.8, Math.min(110, brush / Math.max(0.35, Math.pow(k, 0.72))));
  }
  function updateZoomRead() { const el = $('#zread'); if (el) el.textContent = k >= 100 ? `${Math.round(k)}×` : k >= 10 ? `${k.toFixed(1)}×` : `${k.toFixed(2)}×`; }
  function fit() { k = Math.min(cw / W, ch / H) * .94; px = snapPx((cw - W * k) / 2); py = snapPx((ch - H * k) / 2); updateZoomRead(); ask(); }
  new ResizeObserver(() => {
    const r = stage.getBoundingClientRect(); cw = r.width; ch = r.height; dpr = window.devicePixelRatio || 1;
    cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr);
    if (!moved && cw > 0) fit(); ask();
  }).observe(stage);
  let panR = null; // unsnapped view offset while a drag-pan is in progress
  function zoomAt(f, sx, sy) {
    moved = true; interact(); const nk = Math.min(4500, Math.max(.15, k * f));
    // zoom from the exact (unsnapped) offset when mid-pan, and keep the pan's running offset in sync so the next move doesn't jump back
    const bx = panR ? panR[0] : px, by = panR ? panR[1] : py, nx = sx - (sx - bx) * nk / k, ny = sy - (sy - by) * nk / k;
    if (panR) { panR[0] = nx; panR[1] = ny; }
    px = snapPx(nx); py = snapPx(ny); k = nk; updateZoomRead(); ask();
  }
  const toMap = (sx, sy) => [(sx - px) / k, (sy - py) / k];

  /* ---------- overlay: labels, markers, road shields, node handles, coast, compass ---------- */
  const smoothCache = new WeakMap();
  function smooth(L) {
    let s = smoothCache.get(L); if (s && s.src === L.pts) return s.p;
    let p = L.pts;
    for (let n = 0; n < 3; n++) {
      if (p.length < 3) break;
      const q = [p[0]];
      for (let i = 0; i < p.length - 1; i++) { const [a,b] = p[i], [c,d] = p[i + 1]; q.push([.75*a+.25*c,.75*b+.25*d],[.25*a+.75*c,.25*b+.75*d]); }
      q.push(p[p.length - 1]); p = q;
    }
    smoothCache.set(L, {src:L.pts, p}); return p;
  }
  const fs = t => Math.min(2.2, Math.max(.65, Math.sqrt(t.k)));
  function drawLine(c, L, t, hi) {
    const pts = smooth(L).map(([x,y]) => [t.x + x * t.k, t.y + y * t.k]); if (pts.length < 2) return;
    c.lineCap = 'round'; c.lineJoin = 'round'; c.beginPath(); c.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
    if (hi) { c.strokeStyle = 'rgba(255,214,102,.55)'; c.lineWidth = Math.max(6, L.width * t.k * 1.2 + 6); c.stroke(); }
    else { c.strokeStyle = 'rgba(0,0,0,.35)'; c.lineWidth = 4; c.stroke(); c.strokeStyle = '#8fc9ee'; c.lineWidth = 2; c.stroke(); }
  }
  function drawPolyEdit(c, ptsRaw, t, closed, col = 'rgba(255,214,102,.7)') {
    const pts = ptsRaw.map(([x,y]) => [t.x + x * t.k, t.y + y * t.k]); if (pts.length < 2) return;
    c.save(); c.lineCap = 'round'; c.lineJoin = 'round';
    c.beginPath(); c.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
    if (closed) c.closePath();
    c.strokeStyle = col; c.lineWidth = 5; c.stroke();
    /* Midpoint insert handles */
    const segN = closed ? pts.length : pts.length - 1;
    for (let i = 0; i < segN; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 16) continue;
      const mx = (a[0] + b[0]) * 0.5, my = (a[1] + b[1]) * 0.5;
      c.beginPath(); c.arc(mx, my, 3.2, 0, 7); c.fillStyle = 'rgba(255,255,255,.75)'; c.fill(); c.strokeStyle = '#0b1118'; c.lineWidth = 1; c.stroke();
    }
    /* Vertex handles */
    for (let i = 0; i < pts.length; i++) {
      const [x, y] = pts[i];
      c.beginPath(); c.arc(x, y, i === selVi ? 6 : 4.5, 0, 7);
      c.fillStyle = i === selVi ? '#fff' : '#ffd166'; c.fill();
      c.strokeStyle = '#0b1118'; c.lineWidth = 1.5; c.stroke();
    }
    c.restore();
  }
  function halo(c, txt, x, y, fill, hw) { c.lineWidth = hw; c.strokeStyle = 'rgba(6,10,16,.7)'; c.lineJoin = 'round'; c.strokeText(txt, x, y); c.fillStyle = fill; c.fillText(txt, x, y); }
  /* ---- room for labels ----
     Every label and marker claims its place on the screen, the most important first (cities, then what you placed
     yourself, stations and ports, districts, streets), and one that would land on another is left out. */
  let taken = new Map(); const GRID = 72;
  const cells = (b, f) => { const x1 = Math.floor(b[2] / GRID), y1 = Math.floor(b[3] / GRID); for (let y = Math.floor(b[1] / GRID); y <= y1; y++) for (let x = Math.floor(b[0] / GRID); x <= x1; x++) if (f(x * 8192 + y)) return true; return false; };
  const isFree = b => !cells(b, k => { const a = taken.get(k); if (a) for (const q of a) if (b[0] < q[2] && b[2] > q[0] && b[1] < q[3] && b[3] > q[1]) return true; return false; });
  const claim = b => { cells(b, k => { const a = taken.get(k); if (a) a.push(b); else taken.set(k, [b]); return false; }); };
  const claimIf = bs => { for (const b of bs) if (!isFree(b)) return false; for (const b of bs) claim(b); return true; };
  /* a tilted label as a row of small boxes */
  const alongBoxes = (x, y, a, w, h) => { const n = Math.max(1, Math.ceil(w / (h * 1.6))), r = h * .62, o = [], ca = Math.cos(a), sa = Math.sin(a); for (let i = 0; i < n; i++) { const d = n > 1 ? (i / (n - 1) - .5) * (w - h) : 0; o.push([x + ca * d - r, y + sa * d - r, x + ca * d + r, y + sa * d + r]); } return o; };
  /* measuring text is the slow part of drawing labels, and the answer never changes */
  const widths = new Map(), widthOf = (c, txt) => { const key = c.font + (c.letterSpacing || '') + txt; let w = widths.get(key); if (w === undefined) { if (widths.size > 8000) widths.clear(); widths.set(key, w = c.measureText(txt).width); } return w; };
  const lightMap = () => V.mode === 'map' || V.mode === 'topo' || V.mode === 'pol';

  function drawRoadLabels(c, t) {
    if (!V.roads || !S.roads.length || t.k < 1.6) return;
    if (!roadLabelsCache) { const rank = {highway:0, hsr:1, rail:1, arterial:2, collector:3, local:4}; roadLabelsCache = VMStreets.buildRoadLabels(S.roads).filter(r => r.name || r.shield).sort((a, b) => (rank[a.kind] ?? 5) - (rank[b.kind] ?? 5) || b.len - a.len); }
    const light = lightMap(), at = new Map(), again = (key, x, y, r) => { const l = at.get(key); if (l) { for (const q of l) if ((q[0] - x) ** 2 + (q[1] - y) ** 2 < r * r) return true; l.push([x, y]); } else at.set(key, [[x, y]]); return false; };
    const from = {arterial:14, collector:44, local:110, rail:24, hsr:14, metro:60, ferry:8, highway:14};
    c.save(); c.textAlign = 'center'; c.textBaseline = 'middle';
    for (const rl of roadLabelsCache) {
      const shield = rl.shield && rl.kind === 'highway'; if (!shield && t.k < (from[rl.kind] ?? 30)) continue;
      const sx = t.x + rl.x * t.k, sy = t.y + rl.y * t.k; if (offView(sx, sy, 60)) continue;
      if (shield) {
        c.font = '700 10px "Barlow Condensed",Barlow,sans-serif'; const tw = Math.max(22, widthOf(c, rl.shield) + 10), box = [sx - tw / 2 - 3, sy - 11, sx + tw / 2 + 3, sy + 11];
        if (!isFree(box) || again(rl.shield, sx, sy, 300)) continue; claim(box);
        c.fillStyle = '#d1495b'; c.strokeStyle = '#fff'; c.lineWidth = 1.3; c.beginPath(); c.roundRect(sx - tw / 2, sy - 8, tw, 16, 4); c.fill(); c.stroke(); c.fillStyle = '#fff'; c.fillText(rl.shield, sx, sy + .5); continue;
      }
      /* a street's name goes on it only where the street is long enough to carry it */
      if (!rl.name || rl.len * t.k < 30) continue; c.font = `600 ${rl.kind === 'local' ? 10 : 10.5}px Barlow,sans-serif`;
      const w = widthOf(c, rl.name); if (rl.len * t.k < w * .95 + 8) continue; const bs = alongBoxes(sx, sy, rl.angle, w + 8, 14); if (!bs.every(isFree) || again(rl.name, sx, sy, 420)) continue; bs.forEach(claim);
      c.save(); c.translate(sx, sy); c.rotate(rl.angle);
      if (light) { c.lineJoin = 'round'; c.lineWidth = 2.8; c.strokeStyle = 'rgba(255,255,255,.9)'; c.strokeText(rl.name, 0, 0); c.fillStyle = '#3d4852'; c.fillText(rl.name, 0, 0); } else halo(c, rl.name, 0, 0, '#eef4f8', 2.6);
      c.restore();
    }
    c.restore();
  }
  /* the room a place name takes; used both to keep other labels off it and to draw it */
  let nameLeft = new Set(); // places whose name goes left of the dot, because a neighbour's name has the right side
  function cityBox(c, C, t, left = nameLeft.has(C.id)) { const [,r0,f0,wt] = CK[C.kind] || CK.city, s = fs(t), r = r0 * s, x = t.x + C.x * t.k, y = t.y + C.y * t.k; c.font = `${wt} ${f0 * s}px "Barlow Condensed",Barlow,sans-serif`; const txt = C.kind === 'capital' ? C.name.toUpperCase() : C.name; const w = r + 5 * s + widthOf(c, txt) + 4; return [x - (left ? w : r + 3), y - Math.max(r + 3, f0 * s * .6), x + (left ? r + 3 : w), y + Math.max(r + 3, f0 * s * .6)]; }
  function placeCityNames(c, t) {
    nameLeft = new Set(); const set = [], hits = (a, me) => set.some(([b, C]) => C !== me && a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]);
    for (const C of S.cities) { const dot = CK[C.kind] ? CK[C.kind][1] * fs(t) + 3 : 8, text = (b, left) => left ? [b[0], b[1], b[2] - 2 * dot, b[3]] : [b[0] + 2 * dot, b[1], b[2], b[3]]; let b = cityBox(c, C, t, false), q = text(b, false); if (offView(b[0], b[1], 300)) continue;
      if (hits(q, C)) { const l = cityBox(c, C, t, true), ql = text(l, true); if (!hits(ql, C)) { nameLeft.add(C.id); b = l; q = ql; } } set.push([q, C]); claim(b); }
  }
  function drawCity(c, C, t, hi) {
    const [,r0,f0,wt] = CK[C.kind] || CK.city, s = fs(t), r = r0 * s, x = t.x + C.x * t.k, y = t.y + C.y * t.k;
    if (offView(x, y, 260)) return;
    const fadeDot = t.k > 18 ? Math.max(0.15, 1 - (t.k - 18) / 26) : 1;
    c.save();
    if (hi) { c.fillStyle = 'rgba(255,214,102,.4)'; c.beginPath(); c.arc(x, y, r + 8, 0, 7); c.fill(); }
    c.globalAlpha = fadeDot;
    c.lineWidth = Math.max(1.2, 1.6 * s); c.strokeStyle = '#0b1118';
    if (C.kind === 'capital') { c.beginPath(); c.arc(x, y, r + 2 * s, 0, 7); c.fillStyle = '#fff'; c.fill(); c.stroke(); c.fillStyle = '#d1495b'; star(c, x, y, r * .95, r * .42); c.fill(); }
    else if (C.kind === 'base') { c.beginPath(); c.moveTo(x, y - r * 1.2); c.lineTo(x + r * 1.1, y + r * .8); c.lineTo(x - r * 1.1, y + r * .8); c.closePath(); c.fillStyle = '#7fc48f'; c.fill(); c.stroke(); }
    else if (C.kind === 'landmark') { c.beginPath(); c.moveTo(x, y - r); c.lineTo(x + r, y); c.lineTo(x, y + r); c.lineTo(x - r, y); c.closePath(); c.fillStyle = '#f2c57c'; c.fill(); c.stroke(); }
    else { c.beginPath(); c.arc(x, y, r, 0, 7); c.fillStyle = C.kind === 'port' ? '#8fd0ff' : C.kind === 'town' ? '#e8e4dc' : '#fff'; c.fill(); c.stroke(); }
    c.globalAlpha = t.k > 30 ? Math.max(0.45, 1 - (t.k - 30) / 40) : 1;
    c.font = `${wt} ${f0 * s}px "Barlow Condensed",Barlow,sans-serif`; c.textBaseline = 'middle'; c.textAlign = 'left';
    const left = nameLeft.has(C.id); if (left) c.textAlign = 'right'; halo(c, C.kind === 'capital' ? C.name.toUpperCase() : C.name, left ? x - r - 5 * s : x + r + 5 * s, y, '#fff', 3.4 * s);
    c.restore();
  }
  function drawDistrictLabels(c, t) {
    if (!V.districtLabels || t.k < 20 || t.k > 1400 || !S.districts || !S.districts.length) return;
    const light = lightMap(); c.save(); c.textAlign = 'center'; c.textBaseline = 'middle';
    c.font = `600 ${Math.min(13, Math.max(9.5, 8.5 + Math.log2(t.k) * .6))}px "Barlow Condensed",Barlow,sans-serif`; if ('letterSpacing' in c) c.letterSpacing = '1.4px';
    for (const D of S.districts) {
      if (!D.pts || D.pts.length < 3 || !D.name) continue;
      let cx = 0, cy = 0, x0 = 1e9, x1 = -1e9; for (const p of D.pts) { cx += p[0]; cy += p[1]; if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; } cx /= D.pts.length; cy /= D.pts.length;
      const sx = t.x + cx * t.k, sy = t.y + cy * t.k; if (offView(sx, sy, 140)) continue; const txt = D.name.toUpperCase(), w = widthOf(c, txt);
      if ((x1 - x0) * t.k < w * .8 || !claimIf([[sx - w / 2 - 6, sy - 9, sx + w / 2 + 6, sy + 9]])) continue;
      if (light) { c.lineJoin = 'round'; c.lineWidth = 2.5; c.strokeStyle = 'rgba(255,255,255,.85)'; c.strokeText(txt, sx, sy); c.fillStyle = '#5a6673'; c.fillText(txt, sx, sy); } else halo(c, txt, sx, sy, 'rgba(240,244,248,.86)', 2.4);
    }
    if ('letterSpacing' in c) c.letterSpacing = '0px'; c.restore();
  }
  const INFRA_RANK = {airport_intl:0, airport_reg:1, airbase:1, port_major:1, naval_base:1, station_main:2, dam:3, marina:4, ferry_term:5, station_local:7};
  function drawInfra(c, t, live) {
    if (!V.infra || !S.infra || !S.infra.length) return;
    const isSel = F => live && sel && sel.t === 'infra' && sel.id === F.id, big = [], stops = [];
    for (const F of S.infra) { const meta = VMStreets.INFRA_TYPES[F.kind] || {icon:'pin', minK:2, cat:'air'}, sx = t.x + F.x * t.k, sy = t.y + F.y * t.k; if (offView(sx, sy, 120)) continue; const on = isSel(F), stop = F.kind === 'station_local'; if (!on && t.k < (stop ? 45 : meta.minK)) continue; (stop && !on ? stops : big).push([F, meta, sx, sy, on]); }
    big.sort((a, b) => b[4] - a[4] || (INFRA_RANK[a[0].kind] ?? 6) - (INFRA_RANK[b[0].kind] ?? 6)); const light = lightMap(); c.save(); c.textBaseline = 'middle';
    for (const [F, meta, sx, sy, on] of big) {
      if (!claimIf([[sx - 10, sy - 10, sx + 10, sy + 10]]) && !on) continue;
      const col = meta.cat === 'air' ? '#2563eb' : meta.cat === 'rail' ? '#d1495b' : meta.cat === 'sea' ? '#0d9488' : meta.cat === 'civic' ? '#d97706' : meta.cat === 'ind' ? '#475569' : '#64748b';
      if (on) { c.fillStyle = 'rgba(255,214,102,.45)'; c.beginPath(); c.arc(sx, sy, 13, 0, 7); c.fill(); }
      c.fillStyle = col; c.strokeStyle = '#fff'; c.lineWidth = 1.5; c.beginPath(); c.roundRect(sx - 7.5, sy - 7.5, 15, 15, 4); c.fill(); c.stroke();
      c.fillStyle = '#fff'; c.font = '700 9.5px Barlow,sans-serif'; c.textAlign = 'center';
      const i = meta.icon, glyph = i === 'plane' || i === 'jet' ? '✈' : i === 'train' || i === 'metro' || i === 'yard' ? '🚆' : i === 'anchor' || i === 'ferry' || i === 'naval' ? '⚓' : i === 'sail' ? '⛵' : i === 'mall' ? 'M' : i === 'stadium' ? 'S' : i === 'factory' ? 'W' : '◆';
      c.fillText(glyph, sx, sy + .5); placeName(F, sx + 11, sy, on || t.k >= meta.minK * 1.6);
    }
    /* metro stops are only dots until you are close enough to read the streets */
    const r = Math.min(4.6, 2 + t.k * .009); c.lineWidth = 1.6;
    for (const [F, , sx, sy] of stops) { if (!claimIf([[sx - r - 1, sy - r - 1, sx + r + 1, sy + r + 1]])) continue; c.beginPath(); c.arc(sx, sy, r, 0, 7); c.fillStyle = '#fff'; c.fill(); c.strokeStyle = '#d1495b'; c.stroke(); placeName(F, sx + r + 5, sy, t.k > 120); c.lineWidth = 1.6; }
    c.restore();
    function placeName(F, x, y, on) { const lbl = F.code || F.name; if (!on || !lbl) return; c.font = '600 10.5px Barlow,sans-serif'; c.textAlign = 'left'; if (!claimIf([[x - 1, y - 7, x + widthOf(c, lbl) + 3, y + 7]])) return; if (light) { c.lineJoin = 'round'; c.lineWidth = 2.8; c.strokeStyle = 'rgba(255,255,255,.9)'; c.strokeText(lbl, x, y); c.fillStyle = '#2d3740'; c.fillText(lbl, x, y); } else halo(c, lbl, x, y, '#f4f7fa', 2.6); }
  }
  function star(c, x, y, R, r) { c.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, d = i % 2 ? r : R; c.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d); } c.closePath(); }
  function labelFont(L, s) { const z = L.size * s; return L.style === 'region' ? `600 ${z}px "Barlow Condensed",Barlow,sans-serif` : `italic 500 ${z}px "Barlow Condensed",Barlow,sans-serif`; }
  function drawLabel(c, L, t, hi) {
    const s = fs(t), x = t.x + L.x * t.k, y = t.y + L.y * t.k; if (offView(x, y, 40 + L.size * s * Math.max(4, L.text.length * .8))) return; c.font = labelFont(L, s); c.textAlign = 'center'; c.textBaseline = 'middle';
    const txt = L.style === 'region' ? L.text.toUpperCase() : L.text;
    if ('letterSpacing' in c) c.letterSpacing = L.style === 'region' ? `${.18 * L.size * s}px` : '0px';
    const lw2 = widthOf(c, txt) / 2; claim([x - lw2, y - L.size * s * .6, x + lw2, y + L.size * s * .6]);
    if (hi) { const m = lw2 * 2; c.fillStyle = 'rgba(255,214,102,.3)'; c.fillRect(x - m / 2 - 6, y - L.size * s * .75, m + 12, L.size * s * 1.5); }
    if (L.style === 'water') { c.fillStyle = V.mode === 'map' || V.mode === 'topo' || V.mode === 'pol' ? '#497ca0' : '#a9cbe4'; c.fillText(txt, x, y); }
    else halo(c, txt, x, y, L.style === 'feature' ? '#f1e1c2' : '#f6f1e7', 3 * s);
    if ('letterSpacing' in c) c.letterSpacing = '0px';
  }
  function drawProvLabels(c, t) {
    const s = fs(t); c.textAlign = 'center'; c.textBaseline = 'middle';
    for (const p of S.provinces) {
      const st = stat.p[p.id]; if (!st || !st.km) continue;
      const z = Math.min(24, Math.max(10, 8 + Math.sqrt(st.km) / 14)) * s * .8;
      c.font = `700 ${z}px "Barlow Condensed",Barlow,sans-serif`;
      if ('letterSpacing' in c) c.letterSpacing = `${z * .12}px`;
      const lx = t.x + st.lx * t.k, ly = t.y + st.ly * t.k; if (offView(lx, ly, 40 + z * p.name.length)) continue; const w = widthOf(c, p.name.toUpperCase()), box = [lx - w / 2, ly - z * .6, lx + w / 2, ly + z * .6]; if (t.k > 6 && !isFree(box)) continue; claim(box);
      halo(c, p.name.toUpperCase(), lx, ly, '#fff', 3 * s);
    }
    if ('letterSpacing' in c) c.letterSpacing = '0px';
  }
  const INSET = {x0:2,y0:676,x1:123,y1:1018};
  function drawInset(c, t) {
    if (!HAS_INSET) return;
    const x = t.x + INSET.x0 * t.k, y = t.y + INSET.y0 * t.k, w = (INSET.x1 - INSET.x0) * t.k, h = (INSET.y1 - INSET.y0) * t.k;
    c.lineJoin = 'miter'; c.lineWidth = Math.max(3, 4.5 * Math.min(t.k, 3)); c.strokeStyle = 'rgba(0,0,0,.55)'; c.strokeRect(x, y, w, h);
    c.lineWidth = Math.max(1.3, 1.8 * Math.min(t.k, 3)); c.strokeStyle = 'rgba(255,255,255,.92)'; c.strokeRect(x, y, w, h);
    const s = fs(t), lx = x + 4 * Math.min(t.k, 3) + 3, ly = y + 4 * Math.min(t.k, 3) + 3; c.textAlign = 'left'; c.textBaseline = 'top';
    c.font = `700 ${10 * s}px "Barlow Condensed",Barlow,sans-serif`; halo(c, 'HARPER ISLAND', lx, ly, '#fff', 2.6 * s);
    c.font = `500 ${8.5 * s}px "Barlow Condensed",Barlow,sans-serif`; halo(c, 'inset, larger scale', lx, ly + 12 * s, '#d5dde4', 2.4 * s);
  }
  /* labels and markers well outside the visible area are skipped (never in exports) */
  let cullView = null;
  const offView = (x, y, m) => !!cullView && (x < -m || y < -m || x > cullView[0] + m || y > cullView[1] + m);
  function drawVectors(c, t, live) {
    cullView = live ? [cw, ch] : null;
    if (V.coastStroke && V.mode !== 'sat' && V.mode !== 'hybrid') coast.drawCoast(c, t, {color:V.mode === 'pol' ? '#4f6d7e' : '#5c7f91'});
    if (live && sel) {
      const it = findSel();
      if (it) {
        if (it[0] === 'line') drawPolyEdit(c, it[1].pts, t, false, 'rgba(143,201,238,.8)');
        else if (it[0] === 'road') drawPolyEdit(c, it[1].pts, t, false);
        else if (it[0] === 'park' || it[0] === 'district') drawPolyEdit(c, it[1].pts, t, true, it[0] === 'district' ? 'rgba(156,106,222,.75)' : 'rgba(129,178,154,.75)');
      }
    }
    if (live && (tool === 'poly' || (sel && sel.t === 'district'))) {
      c.save(); c.setLineDash([4, 3]); c.strokeStyle = 'rgba(156,106,222,.85)'; c.lineWidth = 1.6;
      for (const D of S.districts || []) {
        if (!D.pts || D.pts.length < 3) continue;
        c.beginPath(); D.pts.forEach(([x,y], i) => { const sx = t.x + x * t.k, sy = t.y + y * t.k; i ? c.lineTo(sx, sy) : c.moveTo(sx, sy); });
        c.closePath(); c.stroke();
      }
      c.restore();
    }
    taken = new Map(); if (V.cities) placeCityNames(c, t);
    if (V.provLabels) drawProvLabels(c, t);
    if (V.labels) for (const L of S.labels) drawLabel(c, L, t, live && sel && sel.t === 'label' && sel.id === L.id);
    drawInfra(c, t, live); drawDistrictLabels(c, t); drawRoadLabels(c, t);
    if (V.cities) for (const C of S.cities) drawCity(c, C, t, live && sel && sel.t === 'city' && sel.id === C.id);
  }
  function drawWindCompass(c) {
    const cx = cw - 32, cy = 178, r = 20, ang = ((S.env.wind ?? 270) * Math.PI) / 180;
    c.save();
    c.fillStyle = 'rgba(11,17,24,.72)'; c.strokeStyle = 'rgba(255,255,255,.28)'; c.lineWidth = 1.2;
    c.beginPath(); c.arc(cx, cy, r, 0, 7); c.fill(); c.stroke();
    c.translate(cx, cy); c.rotate(ang);
    c.strokeStyle = '#ffd166'; c.lineWidth = 2.2; c.beginPath(); c.moveTo(-11, 0); c.lineTo(11, 0); c.lineTo(5, -5); c.moveTo(11, 0); c.lineTo(5, 5); c.stroke();
    c.restore();
    c.save(); c.font = '600 10px Barlow,sans-serif'; c.fillStyle = '#e4ecf0'; c.textAlign = 'center';
    c.fillText('WIND', cx, cy + r + 11); c.restore();
  }
  function drawOverlayLegend(c) {
    if (cw < 600) return;
    const ov = activeOverlay();
    if (ov !== 4 && ov !== 5) return;
    const x = 10, y = ch - 78, w = 210, h = 32;
    c.save();
    c.fillStyle = 'rgba(11,17,24,.78)'; c.strokeStyle = 'rgba(255,255,255,.22)'; c.lineWidth = 1;
    c.beginPath(); c.roundRect(x, y, w, h, 8); c.fill(); c.stroke();
    const gx = x + 10, gy = y + 7, gw = w - 20, gh = 8;
    const grad = c.createLinearGradient(gx, 0, gx + gw, 0);
    if (ov === 4) {
      grad.addColorStop(0, '#293dad'); grad.addColorStop(0.28, '#47c2f2'); grad.addColorStop(0.54, '#57c775'); grad.addColorStop(0.76, '#f5d947'); grad.addColorStop(1, '#e03d29');
    } else {
      grad.addColorStop(0, '#2a3742'); grad.addColorStop(0.45, '#6bc2f5'); grad.addColorStop(1, '#fafcff');
    }
    c.fillStyle = grad; c.fillRect(gx, gy, gw, gh);
    c.font = '600 10px Barlow,sans-serif'; c.fillStyle = '#e4ecf0'; c.textBaseline = 'top';
    if (ov === 4) {
      c.textAlign = 'left'; c.fillText('−20°C', gx, gy + 11);
      c.textAlign = 'center'; c.fillText('0°C', gx + gw * 0.34, gy + 11); c.fillText('15°C', gx + gw * 0.66, gy + 11);
      c.textAlign = 'right'; c.fillText('35°C', gx + gw, gy + 11);
    } else {
      c.textAlign = 'left'; c.fillText('Bare', gx, gy + 11);
      c.textAlign = 'center'; c.fillText('Light snow', gx + gw * 0.5, gy + 11);
      c.textAlign = 'right'; c.fillText('Deep snow', gx + gw, gy + 11);
    }
    c.restore();
  }
  function scaleBar(c, t, x, y, z = 1) {
    const kmpx = (KMM * ((S.env && S.env.worldScale) || 1.0)) / t.k; let best = 10;
    for (const v of [.002,.005,.01,.02,.05,.1,.2,.5,1,2,5,10,20,25,50,100,200,250,500]) { if (v / kmpx >= 60 * z && v / kmpx <= 170 * z) { best = v; break; } if (v / kmpx < 60 * z) best = v; }
    const L = best / kmpx, lab = best < 1 ? `${Math.round(best * 1000)} m (${Math.round(best * 3281)} ft)` : `${best} km (${Math.round(best * .621)} mi)`;
    c.fillStyle = 'rgba(6,10,16,.62)'; c.fillRect(x - 8 * z, y - 22 * z, L + 16 * z, 34 * z); c.fillStyle = '#fff'; c.fillRect(x, y, L, 4 * z); c.fillRect(x, y - 5 * z, 2 * z, 9 * z); c.fillRect(x + L - 2 * z, y - 5 * z, 2 * z, 9 * z);
    c.font = `600 ${12 * z}px Barlow,sans-serif`; c.textAlign = 'center'; c.textBaseline = 'bottom'; c.fillText(lab, x + L / 2, y - 3 * z); return L;
  }

  let lasso=null, drawing=null, roadDraw=null, polyDraw=null, ridgeDraw=null, gradDrag=null, snapPt=null;
  function frame() {
    requestAnimationFrame(frame);
    if (RENDER) return; // the hidden renderer for the world map only draws pictures on request
    if (mode3d) {
      if (needGL && PT) { needGL = false; render3D(); }
      if (need && cv.width && cv.height) { need = false; ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height); }
      return;
    }
    if (needGL && PT) { needGL = false; renderGL(); }
    if (!need || !cv.width || !cv.height) return; need = false; // nothing to draw on until the page has been laid out
    const t = {x:px, y:py, k};
    /* labels, markers and map furniture go to their own layer, redrawn only when they change;
       the cursor and shapes being drawn are painted over it every time */
    if (ovc.width !== cv.width || ovc.height !== cv.height) { ovc.width = cv.width; ovc.height = cv.height; baseDirty = true; }
    if (baseDirty) {
      baseDirty = false;
      octx.setTransform(1, 0, 0, 1, 0, 0); octx.clearRect(0, 0, ovc.width, ovc.height); octx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (!PT) { octx.fillStyle = '#fff'; octx.font = '600 16px Barlow,sans-serif'; octx.textAlign = 'center'; octx.fillText(glLost ? 'The graphics driver reset — restoring the map…' : glPending ? 'Preparing the map renderer…' : 'This browser can’t run the map renderer (WebGL2 is needed). ' + glErr, cw / 2, ch / 2); }
      else {
        drawInset(octx, t); drawVectors(octx, t, true);
        if (tab === 'gen' || tool === 'climate') drawWindCompass(octx);
        if (cw < 600) scaleBar(octx, t, 16, 34); else { drawOverlayLegend(octx); scaleBar(octx, t, cw - 210, ch - 26); }
      }
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height); ctx.drawImage(ovc, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!PT) return;
    const actCol = (actName() || {}).color || '#d1495b';
    if (lasso && lasso.length > 1) {
      ctx.beginPath(); lasso.forEach(([x,y], i) => { const sx = px + x * k, sy = py + y * k; i ? ctx.lineTo(sx, sy) : ctx.moveTo(sx, sy); });
      ctx.closePath(); ctx.fillStyle = actCol + '55'; ctx.fill();
      ctx.setLineDash([6,4]); ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.8; ctx.stroke(); ctx.setLineDash([]);
    }
    if (shapePts && shapePts.length > 0) {
      ctx.save(); ctx.beginPath();
      shapePts.forEach(([x,y], i) => { const sx = px + x * k, sy = py + y * k; i ? ctx.lineTo(sx, sy) : ctx.moveTo(sx, sy); });
      if (mouse) { const [mxp, myp] = toMap(...mouse); ctx.lineTo(px + mxp * k, py + myp * k); }
      ctx.closePath(); ctx.fillStyle = actCol + '48'; ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.setLineDash([6,4]); ctx.stroke(); ctx.setLineDash([]);
      shapePts.forEach(([x,y], i) => {
        const sx = px + x * k, sy = py + y * k;
        const nearStart = i === 0 && shapePts.length >= 3 && mouse && Math.hypot(mouse[0] - sx, mouse[1] - sy) < 14;
        ctx.beginPath(); ctx.arc(sx, sy, nearStart ? 8 : i === 0 ? 5.5 : 4, 0, 7);
        ctx.fillStyle = nearStart ? '#22c55e' : i === 0 ? '#ffd166' : '#fff'; ctx.fill();
        ctx.strokeStyle = '#0b1118'; ctx.lineWidth = 1.5; ctx.stroke();
      });
      ctx.restore();
    }
    if (shapeDrag) {
      const ptsS = makeDragShapePts(shapeDrag.x0, shapeDrag.y0, shapeDrag.x1, shapeDrag.y1, shapeMode);
      if (ptsS.length > 2) {
        ctx.save(); ctx.beginPath();
        ptsS.forEach(([x,y], i) => { const sx = px + x * k, sy = py + y * k; i ? ctx.lineTo(sx, sy) : ctx.moveTo(sx, sy); });
        ctx.closePath(); ctx.fillStyle = actCol + '48'; ctx.fill();
        ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.setLineDash([6,4]); ctx.stroke(); ctx.setLineDash([]); ctx.restore();
      }
    }
    if (drawing && drawing.pts.length > 1) drawLine(ctx, {kind:'river',width:LK.river[1],pts:drawing.pts}, t, false);
    if (ridgeDraw && ridgeDraw.pts.length > 1) {
      ctx.save(); ctx.beginPath(); ridgeDraw.pts.forEach(([x,y], i) => { const sx = px + x * k, sy = py + y * k; i ? ctx.lineTo(sx, sy) : ctx.moveTo(sx, sy); });
      ctx.strokeStyle = sculptMode === 'valleyLine' ? '#6ec4ff' : '#ff9f45'; ctx.lineWidth = Math.max(3, effBrush() * k * 0.4); ctx.lineCap = 'round'; ctx.stroke(); ctx.restore();
    }
    if (roadDraw && roadDraw.pts.length > 0) {
      ctx.save(); ctx.beginPath();
      roadDraw.pts.forEach(([x,y], i) => { const sx = px + x * k, sy = py + y * k; i ? ctx.lineTo(sx, sy) : ctx.moveTo(sx, sy); });
      if (mouse && roadMode === 'poly') { const [mxp, myp] = snapPt || toMap(...mouse); ctx.lineTo(px + mxp * k, py + myp * k); }
      ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 3; ctx.setLineDash([6,4]); ctx.stroke(); ctx.setLineDash([]);
      for (const [x,y] of roadDraw.pts) { ctx.beginPath(); ctx.arc(px + x * k, py + y * k, 4, 0, 7); ctx.fillStyle = '#fff'; ctx.fill(); }
      ctx.restore();
    }
    if (polyDraw && polyDraw.pts.length > 0) {
      ctx.save(); ctx.beginPath();
      polyDraw.pts.forEach(([x,y], i) => { const sx = px + x * k, sy = py + y * k; i ? ctx.lineTo(sx, sy) : ctx.moveTo(sx, sy); });
      if (mouse && polyTrace === 'poly') { const [mxp, myp] = toMap(...mouse); ctx.lineTo(px + mxp * k, py + myp * k); }
      ctx.closePath(); ctx.fillStyle = polyMode === 'district' ? 'rgba(156,106,222,.28)' : 'rgba(129,178,154,.35)'; ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.setLineDash([5,4]); ctx.stroke(); ctx.setLineDash([]);
      if (polyTrace === 'poly') {
        polyDraw.pts.forEach(([x,y], i) => {
          const sx = px + x * k, sy = py + y * k;
          const near0 = i === 0 && polyDraw.pts.length >= 3 && mouse && Math.hypot(mouse[0] - sx, mouse[1] - sy) < 14;
          ctx.beginPath(); ctx.arc(sx, sy, near0 ? 8 : i === 0 ? 5.5 : 3.8, 0, 7);
          ctx.fillStyle = near0 ? '#22c55e' : i === 0 ? '#ffd166' : '#fff'; ctx.fill();
          ctx.strokeStyle = '#0b1118'; ctx.lineWidth = 1.4; ctx.stroke();
        });
      }
      ctx.restore();
    }
    if (tool === 'road' && snapPt) {
      ctx.save(); ctx.beginPath(); ctx.arc(px + snapPt[0] * k, py + snapPt[1] * k, 7, 0, 7);
      ctx.strokeStyle = '#5fd18b'; ctx.lineWidth = 2; ctx.stroke(); ctx.restore();
    }
    if (gradDrag) {
      ctx.save();
      const x0 = px + gradDrag.x0 * k, y0 = py + gradDrag.y0 * k, x1 = px + gradDrag.x1 * k, y1 = py + gradDrag.y1 * k;
      ctx.setLineDash([5,4]); ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
      if (gradMode === 'radial') { ctx.beginPath(); ctx.arc(x0, y0, Math.hypot(x1 - x0, y1 - y0), 0, 7); ctx.stroke(); }
      ctx.setLineDash([]); ctx.fillStyle = gradTarget === 'biome' ? ((T(activeTerr)||{}).color || '#fff') : '#ff9f45'; ctx.beginPath(); ctx.arc(x0, y0, 5, 0, 7); ctx.fill();
      ctx.fillStyle = gradTarget === 'biome' ? ((T(gradTerr2)||{}).color || '#fff') : '#5fd18b'; ctx.beginPath(); ctx.arc(x1, y1, 5, 0, 7); ctx.fill();
      ctx.restore();
    }
    if (mouse && tool === 'stamp') {
      const rpx = Math.max(8, stampRadius * k);
      ctx.save();
      ctx.beginPath(); ctx.arc(mouse[0], mouse[1], rpx, 0, 7);
      ctx.fillStyle = stampMode === 'carve' ? 'rgba(110,196,255,.14)' : 'rgba(255,196,96,.16)'; ctx.fill();
      ctx.lineWidth = 2.4; ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.stroke();
      ctx.setLineDash([7, 4]); ctx.lineWidth = 1.5; ctx.strokeStyle = stampMode === 'carve' ? '#6ec4ff' : '#ffd166'; ctx.stroke(); ctx.setLineDash([]);
      /* rotation indicator arrow */
      const ax = Math.cos(stampAngle) * rpx * 0.72, ay = Math.sin(stampAngle) * rpx * 0.72;
      ctx.beginPath(); ctx.moveTo(mouse[0], mouse[1]); ctx.lineTo(mouse[0] + ax, mouse[1] + ay);
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.stroke();
      const st = geoTex && geoTex.stamp(stampId);
      if (st) { ctx.font = '600 12px Barlow,sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom'; halo(ctx, st.name, mouse[0], mouse[1] - rpx - 5, '#fff', 3); }
      ctx.restore();
    }
    if (mouse && (['brush','erase','blend','scatter','climate','coast'].includes(tool) || (tool === 'sculpt' && sculptMode !== 'ridgeLine' && sculptMode !== 'valleyLine'))) {
      const rpx = Math.max(2, effBrush() * k);
      ctx.beginPath(); ctx.arc(mouse[0], mouse[1], rpx, 0, 7);
      ctx.lineWidth = 2.5; ctx.strokeStyle = 'rgba(0,0,0,.6)'; ctx.stroke();
      ctx.lineWidth = 1.2; ctx.strokeStyle = '#fff'; ctx.stroke();
    }
  }
  const ovc = document.createElement('canvas'), octx = ovc.getContext('2d');
  requestAnimationFrame(frame);

  /* ---------- synchronous history ----------
     Steps keep only what changed: the pixels a stroke touched, or for whole-map tools a sparse
     (or, when most of a layer changed, packed) before/after of just the layers that changed.
     The whole history is held under a memory budget as well as a step count. */
  let undo = [], redo = [], undoBytes = 0, jsonTail = '';
  const HIST_MAX = 80, HIST_BYTES = 160e6;
  const snap = () => JSON.stringify(S);
  const LAYER_LIST = ['terr','prov','blend','elev','moist','var','temp','snow','land'];
  const HALF = {elev:1, moist:1, var:1, temp:1, snow:1};
  /* the "before" of a whole-map tool: a copy of every layer, compared against afterwards */
  const snapBuf = () => { const o = {s:snap(), coastEdited}; for (const L of LAYER_LIST) o[L] = LAYERS[L].slice(); return o; };
  function idxBox(idx, w) {
    let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
    for (let j = 0; j < idx.length; j++) { const i = idx[j], x = i % w, y = (i / w) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    return x1 < 0 ? null : [x0, y0, x1, y1];
  }
  function diffLayers(b) {
    const parts = [];
    for (const L of LAYER_LIST) {
      const A = LAYERS[L], B0 = b[L], n = A.length, w = HALF[L] ? EW : W, h = n / w;
      let cnt = 0, x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
      for (let y = 0, i = 0; y < h; y++) {
        let c0 = cnt;
        for (let x = 0; x < w; x++, i++) if (A[i] !== B0[i]) { cnt++; if (x < x0) x0 = x; if (x > x1) x1 = x; }
        if (cnt !== c0) { if (y < y0) y0 = y; y1 = y; }
      }
      if (!cnt) continue;
      const box = [x0, y0, x1, y1];
      if (cnt * 3 < n) {
        const idx = new Int32Array(cnt), old = new Uint8Array(cnt), val = new Uint8Array(cnt);
        for (let i = 0, j = 0; i < n; i++) if (A[i] !== B0[i]) { idx[j] = i; old[j] = B0[i]; val[j] = A[i]; j++; }
        parts.push({L, idx, old, val, box});
      } else parts.push({L, b:B0, a:A.slice(), box});
    }
    return parts;
  }
  /* what a restored layer needs redrawn / recomputed */
  function touched(L, box) {
    if (!box) return;
    if (L === 'land') return;
    if (HALF[L]) { if (box[2] - box[0] > EW * .6 && box[3] - box[1] > EH * .6) envDirty = true; else envMark(box[0], box[1], box[2], box[3]); return; }
    raster(box[0], box[1], box[2], box[3]);
    if (L === 'terr' || L === 'blend') relMark(box[0], box[1], box[2], box[3]);
  }
  const actBytes = a => a.k === 'multi' ? a.list.reduce((s, x) => s + actBytes(x), 0)
    : (a.idx ? a.idx.byteLength + a.old.byteLength + (a.val && a.val.byteLength || 0) : 0)
    + (a.parts ? a.parts.reduce((s, p) => s + (p.idx ? p.idx.byteLength * 1.5 : p.a.byteLength * 2), 0) : 0)
    + 2 * ((a.b && a.b.length || 0) + (a.a && a.a.length || 0) + (a.s ? a.s[0].length + a.s[1].length : 0));
  function pushAct(a) {
    /* consecutive steps share their JSON snapshots instead of each keeping a copy */
    if (a.k === 'json') { if (a.b === jsonTail) a.b = jsonTail; jsonTail = a.a; }
    if (a.k === 'diff' && a.s) { if (a.s[0] === jsonTail) a.s[0] = jsonTail; jsonTail = a.s[1]; }
    a.bytes = actBytes(a); undo.push(a); undoBytes += a.bytes;
    while (undo.length > HIST_MAX || (undoBytes > HIST_BYTES && undo.length > 1)) undoBytes -= undo.shift().bytes;
    redo = []; btns(); changed();
  }
  function pushJson(before) { const after = snap(); if (after !== before) pushAct({k:'json', b:before, a:after}); }
  function pushFullBuf(before) {
    const parts = diffLayers(before), after = snap();
    if (!parts.length && after === before.s) return;
    pushAct({k:'diff', parts, s:after !== before.s ? [before.s, after] : null, ce:[before.coastEdited, coastEdited]});
  }
  let histJson = false;
  function setJson(str) {
    const o = S; S = JSON.parse(str); histJson = true;
    relAll();
  }
  function apply(a, fwd) {
    if (a.k === 'multi') { (fwd ? a.list : [...a.list].reverse()).forEach(x => apply(x, fwd)); return; }
    if (a.k === 'px' || a.k === 'pxv') {
      const A = LAYERS[a.L];
      for (let j = 0; j < a.idx.length; j++) A[a.idx[j]] = fwd ? (a.k === 'px' ? a.val : a.val[j]) : a.old[j];
      if (a.L === 'land') { coastEdited = true; rebuildCoast(); }
      else touched(a.L, a.box || (a.box = idxBox(a.idx, HALF[a.L] ? EW : W)));
    }
    if (a.k === 'diff') {
      if (a.s) setJson(fwd ? a.s[1] : a.s[0]);
      let landCh = false;
      for (const p of a.parts) {
        const A = LAYERS[p.L];
        if (p.idx) { const v = fwd ? p.val : p.old; for (let j = 0; j < p.idx.length; j++) A[p.idx[j]] = v[j]; }
        else A.set(fwd ? p.a : p.b);
        if (p.L === 'land') landCh = true; else touched(p.L, p.box);
      }
      coastEdited = fwd ? a.ce[1] : a.ce[0];
      if (landCh) rebuildCoast();
    }
    if (a.k === 'json') setJson(fwd ? a.a : a.b);
    if (a.k === 'full') { load(JSON.parse(fwd ? a.a : a.b), true); histJson = true; }
  }
  function doUndo() { const a = undo.pop(); if (!a) return; undoBytes -= a.bytes || 0; histJson = false; apply(a, false); redo.push(a); after(); }
  function doRedo() { const a = redo.pop(); if (!a) return; histJson = false; apply(a, true); a.bytes = a.bytes || actBytes(a); undo.push(a); undoBytes += a.bytes; after(); }
  function after() { if (sel && !findSel()) sel = null; if (histJson) { colors(); markRoads(); raster(); } refresh3D(); btns(); changed(); panel(); }
  function btns() { $('#undo').disabled = !undo.length; $('#redo').disabled = !redo.length; }

  /* ---------- painting, sculpting, smudge, gradient, coast ---------- */
  const stamp = new Uint32Array(N); let sid = 0, stroke = null, sbox = null;
  const growBox = (x0, y0, x1, y1) => { sbox = sbox ? [Math.min(sbox[0], x0), Math.min(sbox[1], y0), Math.max(sbox[2], x1), Math.max(sbox[3], y1)] : [x0, y0, x1, y1]; };
  function begin(val, L) { sbox = null; sid++; L = L || layer; stroke = {id:sid, L, A:LAYERS[L], val, idx:[], old:[], blendMap:null}; }
  function setBlendPx(s, i, v) {
    v = Math.max(0, Math.min(255, v | 0));
    if (blendL[i] >= v) return;
    if (!s.blendMap) s.blendMap = new Map();
    if (!s.blendMap.has(i)) s.blendMap.set(i, blendL[i]);
    blendL[i] = v;
  }
  function setPx(i, force) {
    const s = stroke; if (stamp[i] === s.id) return;
    if (s.L !== 'land' && !land[i]) return;
    const cur = s.A[i]; if (cur === s.val) return;
    if (protect && !force && s.L !== 'blend' && s.L !== 'land') { if (s.val !== 0 && cur !== 0) return; if (s.val === 0 && cur !== activeVal()) return; }
    stamp[i] = s.id; s.idx.push(i); s.old.push(cur); s.A[i] = s.val;
  }
  function disc(cx, cy, r) {
    const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(W - 1, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(H - 1, Math.ceil(cy + r)), r2 = r * r;
    const isOrg = (tool === 'brush' && brushEdge === 'organic' && layer === 'terr');
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const dx = x + .5 - cx, dy = y + .5 - cy, d2 = dx * dx + dy * dy;
      if (d2 > r2) continue;
      if (isOrg) {
        const dist = Math.sqrt(d2) / Math.max(1, r);
        const n = ((Math.sin(x * .47 + y * .31) + Math.cos(x * .29 - y * .53)) * 0.25 + 0.5);
        if (dist > 0.65 && n < (dist - 0.65) / 0.35) continue;
        if (dist > 0.55 && land[y * W + x]) setBlendPx(stroke, y * W + x, Math.round(115 + (dist - 0.55) * 240));
      }
      setPx(y * W + x);
    }
    growBox(x0, y0, x1, y1); interact(); raster(x0, y0, x1, y1);
  }
  function packBlendAct(bm) {
    if (!bm || !bm.size) return null;
    const n = bm.size, idx = new Int32Array(n), old = new Uint8Array(n), val = new Uint8Array(n);
    let j = 0; for (const [i, ov] of bm.entries()) { idx[j] = i; old[j] = ov; val[j] = blendL[i]; j++; }
    return {k:'pxv', L:'blend', idx, old, val};
  }
  function end() {
    const s = stroke; stroke = null; if (!s) return;
    const bAct = packBlendAct(s.blendMap);
    if (!s.idx.length && !bAct) return;
    if (s.L === 'land') { coastEdited = true; rebuildCoast(); }
    else if (s.L !== 'prov' && sbox) relMark(sbox[0], sbox[1], sbox[2], sbox[3]);
    const mainAct = s.idx.length ? {k:'px', L:s.L, idx:Int32Array.from(s.idx), old:Uint8Array.from(s.old), val:s.val} : null;
    if (mainAct && bAct) pushAct({k:'multi', list:[mainAct, bAct]});
    else pushAct(mainAct || bAct);
  }

  let varStroke = null;
  function beginVar(L) { sbox = null; sid++; varStroke = {id:sid, L, A:LAYERS[L], map:new Map(), blendMap:null}; }
  function setVarPx(i, newVal) {
    const s = varStroke; if (!s) return;
    newVal = Math.max(0, Math.min(255, newVal | 0));
    if (s.A[i] === newVal) return;
    if (!s.map.has(i)) s.map.set(i, s.A[i]);
    s.A[i] = newVal;
  }
  function endVar() {
    const s = varStroke; varStroke = null; if (!s) return;
    const bAct = packBlendAct(s.blendMap);
    if (!s.map.size && !bAct) return;
    let mainAct = null;
    if (s.map.size) {
      const n = s.map.size, idx = new Int32Array(n), old = new Uint8Array(n), val = new Uint8Array(n);
      let k = 0; for (const [i, ov] of s.map.entries()) { idx[k] = i; old[k] = ov; val[k] = s.A[i]; k++; }
      mainAct = {k:'pxv', L:s.L, idx, old, val};
    }
    if ((s.L === 'terr' || s.L === 'blend') && sbox) relMark(sbox[0], sbox[1], sbox[2], sbox[3]);
    if (mainAct && bAct) pushAct({k:'multi', list:[mainAct, bAct]});
    else pushAct(mainAct || bAct);
  }

  function smudgeDisc(cx, cy, r, vx, vy) {
    const len = Math.hypot(vx, vy); if (len < 0.2) return;
    const sx = -(vx / len) * Math.min(4, len * 0.8), sy = -(vy / len) * Math.min(4, len * 0.8);
    const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(W - 1, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(H - 1, Math.ceil(cy + r)), r2 = r * r;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = y * W + x; if (!land[i]) continue;
      const dx = x + .5 - cx, dy = y + .5 - cy; if (dx * dx + dy * dy > r2) continue;
      const n = Math.sin(x * .5 + y * .3) * 1.2;
      const qx = Math.max(0, Math.min(W - 1, Math.round(x + sx + n)));
      const qy = Math.max(0, Math.min(H - 1, Math.round(y + sy - n)));
      const qi = qy * W + qx;
      if (land[qi] && terr[qi]) { setVarPx(i, terr[qi]); setBlendPx(varStroke, i, 150); }
    }
    growBox(x0, y0, x1, y1); interact(); raster(x0, y0, x1, y1);
  }

  function scatterDisc(cx, cy, r) {
    const val = activeVal();
    const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(W - 1, Math.ceil(cx + r));
    const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(H - 1, Math.ceil(cy + r)), r2 = r * r;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = y * W + x; if (!land[i]) continue;
      const dx = x + .5 - cx, dy = y + .5 - cy, d2 = dx * dx + dy * dy; if (d2 > r2) continue;
      const falloff = 1 - Math.sqrt(d2) / Math.max(1, r);
      const n = ((Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1 + 1) % 1;
      if (n < falloff * scatterDens) {
        if (protect && terr[i] !== 0 && terr[i] !== val) continue;
        setVarPx(i, val);
      }
    }
    growBox(x0, y0, x1, y1); interact(); raster(x0, y0, x1, y1);
  }

  function applyGradient(x0, y0, x1, y1) {
    const vx = x1 - x0, vy = y1 - y0, len2 = vx * vx + vy * vy;
    if (len2 < 4) return;
    const len = Math.sqrt(len2);
    const before = snapBuf();
    if (gradTarget === 'elev' || gradTarget === 'moist' || gradTarget === 'temp' || gradTarget === 'snow') {
      const A = gradTarget === 'elev' ? elevL : gradTarget === 'moist' ? moistL : gradTarget === 'temp' ? tempL : snowL;
      const hx0 = x0 * 0.5, hy0 = y0 * 0.5, hx1 = x1 * 0.5, hy1 = y1 * 0.5, hvx = hx1 - hx0, hvy = hy1 - hy0, hl2 = hvx * hvx + hvy * hvy || 1, hlen = Math.sqrt(hl2);
      const hb = gradBand * 0.5;
      for (let y = 0; y < EH; y++) for (let x = 0; x < EW; x++) {
        const i = y * EW + x; if (!landHalf[i]) continue;
        let t;
        if (gradMode === 'radial') { const d = Math.hypot(x - hx0, y - hy0); if (d > hlen) continue; t = d / hlen; }
        else {
          const perp = Math.abs((x - hx0) * (-hvy / hlen) + (y - hy0) * (hvx / hlen));
          if (perp > hb) continue;
          t = Math.max(0, Math.min(1, ((x - hx0) * hvx + (y - hy0) * hvy) / hl2));
        }
        A[i] = Math.round(gradE0 + (gradE1 - gradE0) * t);
      }
      envDirty = true; ask(); pushFullBuf(before); return;
    }

    const tA = activeTerr, tB = gradTerr2;
    const smoothstep = (e0, e1, v) => { const u = Math.max(0, Math.min(1, (v - e0) / (e1 - e0))); return u * u * (3 - 2 * u); };
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x; if (!land[i]) continue;
      let t;
      if (gradMode === 'radial') { const d = Math.hypot(x - x0, y - y0); if (d > len) continue; t = d / len; }
      else {
        const perp = Math.abs((x - x0) * (-vy / len) + (y - y0) * (vx / len));
        if (perp > gradBand) continue;
        t = Math.max(0, Math.min(1, ((x - x0) * vx + (y - y0) * vy) / len2));
      }
      const nMacro = (Math.sin(x * .07 + y * .05) * 0.5 + Math.cos(x * .04 - y * .08) * 0.5) * 0.14;
      const nMed = (Math.sin(x * .23 + y * .17) * 0.5 + Math.cos(x * .19 - y * .29) * 0.5) * 0.10;
      const nFine = ((Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1 + 1) % 1;
      const pB = smoothstep(0.05, 0.95, t + nMacro + nMed);
      const chosen = nFine < pB ? tB : tA;
      if (!protect || terr[i] === 0) terr[i] = chosen;
      blendL[i] = Math.max(blendL[i], Math.round(Math.sin(t * Math.PI) * 255));
    }
    relAll(); raster(); stats(); pushFullBuf(before);
  }

  let flatTarget = 128;
  function sculptDisc(cx, cy, r) {
    const rx = r * 0.5, ex0 = Math.max(0, Math.floor(cx * 0.5 - rx)), ex1 = Math.min(EW - 1, Math.ceil(cx * 0.5 + rx));
    const ey0 = Math.max(0, Math.floor(cy * 0.5 - rx)), ey1 = Math.min(EH - 1, Math.ceil(cy * 0.5 + rx)), r2 = rx * rx;
    for (let y = ey0; y <= ey1; y++) for (let x = ex0; x <= ex1; x++) {
      const ei = y * EW + x; if (!landHalf[ei]) continue;
      const dx = x + .5 - cx * 0.5, dy = y + .5 - cy * 0.5, d2 = dx * dx + dy * dy; if (d2 > r2) continue;
      const f = Math.pow(1 - Math.sqrt(d2) / Math.max(1, rx), 1.5);
      const cur = elevL[ei];
      let nv = cur;
      if (sculptMode === 'raise') nv = cur + sculptStr * f;
      else if (sculptMode === 'lower') nv = cur - sculptStr * f;
      else if (sculptMode === 'ridge') { const rd = 1 - Math.abs(Math.sin(x * 0.25 + y * 0.18)); nv = cur + sculptStr * f * (0.4 + 0.9 * rd); }
      else if (sculptMode === 'flatten') nv = cur + (flatTarget - cur) * Math.min(1, f * 0.55);
      else if (sculptMode === 'terrace') { const tgt = Math.round(cur / 24) * 24; nv = cur + (tgt - cur) * f * 0.7; }
      else if (sculptMode === 'smooth') { const l = x > 0 ? elevL[ei - 1] : cur, rr = x < EW - 1 ? elevL[ei + 1] : cur, u = y > 0 ? elevL[ei - EW] : cur, d = y < EH - 1 ? elevL[ei + EW] : cur; nv = cur + ((l + rr + u + d) * 0.25 - cur) * f * 0.65; }
      else if (sculptMode === 'roughen') { const n = Math.sin(x * 12.98 + y * 78.23) * 0.5; nv = cur + n * sculptStr * f; }
      setVarPx(ei, Math.round(nv));
    }
    interact(); envMark(ex0, ey0, ex1, ey1);
  }

  function climateDisc(cx, cy, r) {
    const isVar = climateMode.startsWith('var');
    const isTemp = climateMode === 'warmer' || climateMode === 'colder';
    const isSnow = climateMode === 'snowAdd' || climateMode === 'snowMelt';
    const A = isVar ? varL : isTemp ? tempL : isSnow ? snowL : moistL;
    const rx = r * 0.5, ex0 = Math.max(0, Math.floor(cx * 0.5 - rx)), ex1 = Math.min(EW - 1, Math.ceil(cx * 0.5 + rx));
    const ey0 = Math.max(0, Math.floor(cy * 0.5 - rx)), ey1 = Math.min(EH - 1, Math.ceil(cy * 0.5 + rx)), r2 = rx * rx;
    for (let y = ey0; y <= ey1; y++) for (let x = ex0; x <= ex1; x++) {
      const ei = y * EW + x; if (!landHalf[ei]) continue;
      const dx = x + .5 - cx * 0.5, dy = y + .5 - cy * 0.5, d2 = dx * dx + dy * dy; if (d2 > r2) continue;
      const f = 1 - Math.sqrt(d2) / Math.max(1, rx), cur = A[ei];
      let nv = cur;
      if (climateMode === 'wetter' || climateMode === 'varUp' || climateMode === 'warmer' || climateMode === 'snowAdd') nv = cur + climateStr * f;
      else if (climateMode === 'drier' || climateMode === 'varDown' || climateMode === 'colder' || climateMode === 'snowMelt') nv = cur - climateStr * f;
      else nv = 128 + Math.sin(x * 0.31 + y * 0.27) * 90;
      setVarPx(ei, Math.round(nv));
    }
    interact(); envMark(ex0, ey0, ex1, ey1);
  }

  function makeDragShapePts(x0, y0, x1, y1, kind) {
    if (kind === 'box') return [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    const cx = (x0 + x1) * 0.5, cy = (y0 + y1) * 0.5, rx = Math.abs(x1 - x0) * 0.5, ry = Math.abs(y1 - y0) * 0.5;
    if (rx < 0.5 || ry < 0.5) return [];
    const pts = []; for (let i = 0; i < 36; i++) { const a = (i / 36) * Math.PI * 2; pts.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]); }
    return pts;
  }
  function fillPoly(pts, softEdge = false) {
    if (!pts || pts.length < 3) return;
    begin(activeVal());
    let ax = W, bx = 0, a = H, b = 0;
    for (const p of pts) { ax = Math.min(ax, p[0]); bx = Math.max(bx, p[0]); a = Math.min(a, p[1]); b = Math.max(b, p[1]); }
    const xMin = Math.max(0, Math.floor(ax)), xMax = Math.min(W - 1, Math.ceil(bx));
    const yMin = Math.max(0, Math.floor(a)), yMax = Math.min(H - 1, Math.ceil(b));
    for (let y = yMin; y <= yMax; y++) {
      const yc = y + .5, xs = [];
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xa,ya] = pts[j], [xb,yb] = pts[i]; if ((ya <= yc) !== (yb <= yc)) xs.push(xa + (yc - ya) / (yb - ya) * (xb - xa)); }
      xs.sort((m,n) => m - n);
      for (let q = 0; q + 1 < xs.length; q += 2) { const xa = Math.max(0, Math.ceil(xs[q] - .5)), xb = Math.min(W - 1, Math.floor(xs[q + 1] - .5)); for (let x = xa; x <= xb; x++) setPx(y * W + x); }
    }
    if (softEdge && layer === 'terr' && stroke && stroke.idx.length) {
      const val = activeVal();
      for (let y = Math.max(1, yMin - 2); y <= Math.min(H - 2, yMax + 2); y++) for (let x = Math.max(1, xMin - 2); x <= Math.min(W - 2, xMax + 2); x++) {
        const i = y * W + x; if (!land[i]) continue;
        if (terr[i] === val && (terr[i - 1] !== val || terr[i + 1] !== val || terr[i - W] !== val || terr[i + W] !== val)) {
          for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
            const j = (y + dy) * W + (x + dx); if (j >= 0 && j < N && land[j]) setBlendPx(stroke, j, Math.round(180 - Math.hypot(dx, dy) * 35));
          }
        }
      }
    }
    growBox(xMin, yMin, xMax, yMax);
    raster(xMin, yMin, xMax, yMax); end();
  }
  function finishShape() {
    if (shapePts && shapePts.length >= 3) fillPoly(shapePts, shapeSoft);
    shapePts = null; ask();
  }
  function flood(x, y) {
    const A = arr(), s0 = y * W + x; if (!land[s0]) return;
    const tgt = A[s0], val = activeVal(); if (tgt === val) return;
    begin(val); const vis = new Uint8Array(N), st = new Int32Array(N); let n = 0;
    let x0 = x, x1 = x, y0 = y, y1 = y;
    const add = j => { if (!vis[j] && land[j] && A[j] === tgt) { vis[j] = 1; st[n++] = j; } };
    add(s0);
    while (n) { const i = st[--n]; setPx(i, true); const xx = i % W, yy = (i / W) | 0; if (xx < x0) x0 = xx; if (xx > x1) x1 = xx; if (yy < y0) y0 = yy; if (yy > y1) y1 = yy; if (xx > 0) add(i - 1); if (xx < W - 1) add(i + 1); if (i >= W) add(i - W); if (i < N - W) add(i + W); }
    growBox(x0, y0, x1, y1); raster(x0, y0, x1, y1); end();
  }
  /* 1-click smart fill helpers */
  function fillByRule(label, pred) {
    const val = activeVal(); if (!val) return toast('Choose a ' + (layer === 'terr' ? 'terrain type' : 'province') + ' first');
    begin(val); let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x; if (!land[i] || !pred(i, x, y)) continue;
      setPx(i); if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    if (x1 >= 0) { growBox(x0, y0, x1, y1); raster(x0, y0, x1, y1); end(); toast(label); }
    else { stroke = null; toast('Nothing matched that fill rule'); }
  }

  /* ---------- stats ---------- */
  let stat = {p:{}, t:{}, assigned:0}, statT = 0;
  function stats() {
    const cm = new Float64Array(256), chh = new Float64Array(256), sx = new Float64Array(256), sy = new Float64Array(256), tm = new Float64Array(256);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x; if (!land[i]) continue;
      const h = inH(x, y), f = h ? KM2H : KM2M, p = prov[i];
      if (p) { if (h) chh[p]++; else { cm[p]++; sx[p] += x; sy[p] += y; } }
      tm[terr[i]] += f;
    }
    const out = {p:{}, t:{}, assigned:0}, cx = {}, cy = {}, bd = {}, bx = {}, by = {};
    for (const p of S.provinces) { const km = cm[p.id] * KM2M + chh[p.id] * KM2H; out.p[p.id] = {km}; out.assigned += km; if (cm[p.id]) { cx[p.id] = sx[p.id] / cm[p.id]; cy[p.id] = sy[p.id] / cm[p.id]; bd[p.id] = 1e18; } }
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const p = prov[y * W + x]; if (!p || bd[p] === undefined || inH(x, y)) continue; const d = (x - cx[p]) ** 2 + (y - cy[p]) ** 2; if (d < bd[p]) { bd[p] = d; bx[p] = x; by[p] = y; } }
    for (const p of S.provinces) { const o = out.p[p.id]; if (bx[p.id] !== undefined) { o.lx = bx[p.id]; o.ly = by[p.id]; } else if (o.km) { for (let i = 0; i < N; i++) if (prov[i] === p.id) { o.lx = i % W; o.ly = (i / W) | 0; break; } } }
    for (const t of S.terrains) out.t[t.id] = tm[t.id]; out.unpainted = tm[0]; stat = out; ask(); statsUI();
  }
  function statsSoon() { clearTimeout(statT); statT = setTimeout(stats, 120); }

  /* ---------- saving ---------- */
  const RENDER = new URLSearchParams(location.search).has('render');
  const KEY = BOOT.lsKey || MAPID + '-map-editor-v1';
  let db = null, saveT = 0, saving = false, again = false, last = {}, cloudOff = false;
  function setStatus(s) { $('#status').textContent = s; }
  function changed() { S.updated = Date.now(); statsSoon(); clearTimeout(saveT); setStatus('Unsaved changes'); saveT = setTimeout(saveAll, 1500); lastAct = Date.now(); bcastSoon(); }

  let envCv = null;
  /* Saving and live sync re-encode only layers whose content changed since the last encode. */
  function hashArr(A) {
    const q = A.length >> 2, u = new Uint32Array(A.buffer, A.byteOffset, q); let h1 = 0x811c9dc5 | 0, h2 = 0x9e3779b9 | 0;
    for (let i = 0; i < q; i++) { const v = u[i]; h1 = Math.imul(h1 ^ v, 16777619); h2 = Math.imul(h2 + v | 0, 0x85ebca6b) ^ (h2 >>> 13); }
    for (let i = q * 4; i < A.length; i++) h1 = Math.imul(h1 ^ A[i], 16777619);
    return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36) + A.length;
  }
  const encC = {};
  function cached(name, key, make) { const c = encC[name]; if (c && c.key === key) return c.v; const v = make(); encC[name] = {key, v}; return v; }
  const rleC = (name, A) => cached(name, hashArr(A), () => rle(A));
  const envKey = () => hashArr(elevL) + hashArr(moistL) + hashArr(varL), env2Key = () => hashArr(tempL) + hashArr(snowL);
  const packEnvPng = () => cached('envPng', envKey(), packEnvPngRaw), packEnv2Png = () => cached('env2Png', env2Key(), packEnv2PngRaw);
  function packEnvPngRaw() {
    if (!envCv) { envCv = document.createElement('canvas'); envCv.width = EW; envCv.height = EH; }
    const x = envCv.getContext('2d'), id = x.createImageData(EW, EH), d = id.data;
    for (let i = 0; i < EN; i++) { const o = i * 4; d[o] = elevL[i]; d[o + 1] = moistL[i]; d[o + 2] = varL[i]; d[o + 3] = 255; }
    x.putImageData(id, 0, 0); return envCv.toDataURL('image/png');
  }
  function unpackEnvPng(url) {
    if (!url) { elevL.fill(128); moistL.fill(128); varL.fill(128); envDirty = true; return; }
    if (encC.envPng && encC.envPng.v === url && encC.envPng.key === envKey()) return; // already showing exactly this
    const img = new Image();
    img.onload = () => {
      if (!envCv) { envCv = document.createElement('canvas'); envCv.width = EW; envCv.height = EH; }
      const x = envCv.getContext('2d'); x.clearRect(0, 0, EW, EH); x.drawImage(img, 0, 0, EW, EH);
      const d = x.getImageData(0, 0, EW, EH).data;
      for (let i = 0; i < EN; i++) { const o = i * 4; elevL[i] = d[o]; moistL[i] = d[o + 1]; varL[i] = d[o + 2]; }
      encC.envPng = {key:envKey(), v:url}; envDirty = true; ask();
    };
    img.src = url;
  }
  function packEnv2PngRaw() {
    if (!envCv) { envCv = document.createElement('canvas'); envCv.width = EW; envCv.height = EH; }
    const x = envCv.getContext('2d'), id = x.createImageData(EW, EH), d = id.data;
    for (let i = 0; i < EN; i++) { const o = i * 4; d[o] = tempL[i]; d[o + 1] = snowL[i]; d[o + 2] = 128; d[o + 3] = 255; }
    x.putImageData(id, 0, 0); return envCv.toDataURL('image/png');
  }
  function unpackEnv2Png(url) {
    if (!url) { tempL.fill(145); snowL.fill(0); envDirty = true; return; }
    if (encC.env2Png && encC.env2Png.v === url && encC.env2Png.key === env2Key()) return;
    const img = new Image();
    img.onload = () => {
      if (!envCv) { envCv = document.createElement('canvas'); envCv.width = EW; envCv.height = EH; }
      const x = envCv.getContext('2d'); x.clearRect(0, 0, EW, EH); x.drawImage(img, 0, 0, EW, EH);
      const d = x.getImageData(0, 0, EW, EH).data;
      for (let i = 0; i < EN; i++) { const o = i * 4; tempL[i] = d[o]; snowL[i] = d[o + 1]; }
      encC.env2Png = {key:env2Key(), v:url}; envDirty = true; ask();
    };
    img.src = url;
  }

  const bc = typeof BroadcastChannel === 'function' ? new BroadcastChannel(MAPID + '-map') : null; let bcT = 0, lastB = null;
  function bcastSoon() {
    if (!bc || RENDER) return; clearTimeout(bcT);
    bcT = setTimeout(() => {
      try {
        const m = {type:'state', meta:snap(), pr:rleC('prov', prov), te:rleC('terr', terr), bl:rleC('blend', blendL), ln:coastEdited ? rleC('land', land) : '', envPng:packEnvPng(), env2Png:packEnv2Png()};
        if (lastB && Object.keys(m).every(k => m[k] === lastB[k])) return; // nothing new for the other windows
        lastB = m; bc.postMessage(m);
      } catch (e) {}
    }, 250);
  }
  function hashStr(s) {
    let h1 = 0x811c9dc5 | 0, h2 = 0x9e3779b9 | 0;
    for (let i = 0; i < s.length; i++) { const v = s.charCodeAt(i); h1 = Math.imul(h1 ^ v, 16777619); h2 = Math.imul(h2 + v | 0, 0x85ebca6b) ^ (h2 >>> 13); }
    return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36) + s.length;
  }
  const hasGzip = typeof CompressionStream === 'function' && typeof DecompressionStream === 'function';
  function b64Of(u8) { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); }
  function u8Of(b64) { const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u; }
  async function gzBytes(u8) {
    const cs = new CompressionStream('gzip'), out = new Response(cs.readable).arrayBuffer();
    const w = cs.writable.getWriter(); await w.write(u8); await w.close();
    return b64Of(new Uint8Array(await out));
  }
  async function gunzBytes(b64) {
    const ds = new DecompressionStream('gzip'), out = new Response(ds.readable).arrayBuffer();
    const w = ds.writable.getWriter(); await w.write(u8Of(b64)); await w.close();
    return new Uint8Array(await out);
  }
  function deltaEnc(A) { const d = new Uint8Array(A.length); let p = 0; for (let i = 0; i < A.length; i++) { const v = A[i]; d[i] = (v - p) & 255; p = v; } return d; }
  function deltaDec(d) { const A = new Uint8Array(d.length); let p = 0; for (let i = 0; i < d.length; i++) { p = (p + d[i]) & 255; A[i] = p; } return A; }
  function httpDb() {
    const api = '/api/db';
    return {
      http:true,
      doc:p => ({
        async get() { const r = await fetch(api + '?path=' + encodeURIComponent(p), {cache:'no-store'}); if (!r.ok) throw Object.assign(new Error('db ' + r.status), {code:'http'}); const j = await r.json(); if (liveSeq < 0 && typeof j.seq === 'number') liveSeq = j.seq; return {exists:!!j.exists, data:() => j.data}; },
        async set(d) { const r = await fetch(api, {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({writes:[{path:p, data:d}], since:liveSeq >= 0 ? liveSeq : undefined, watch:[]})}); if (!r.ok) throw Object.assign(new Error('db ' + r.status), {code:r.status === 413 ? 'quota_exceeded' : 'http'}); const j = await r.json().catch(() => null); if (j && typeof j.seq === 'number') liveSeq = Math.max(liveSeq, j.seq); }
      }),
      async getMany(paths) {
        if (!paths.length) return new Map();
        const r = await fetch(api + '?noseq=1&paths=' + encodeURIComponent(paths.join(',')), {cache:'no-store'});
        if (!r.ok) throw Object.assign(new Error('db ' + r.status), {code:'http'});
        const j = await r.json(), m = new Map();
        for (const d of j.docs || []) m.set(d.path, d.exists ? d.data : null);
        return m;
      },
      async batch(writes) {
        if (!writes.length) return;
        let part = [], bytes = 64, lastJ = null;
        const send = async ws => {
          const body = JSON.stringify({writes:ws, since:liveSeq >= 0 ? liveSeq : undefined, watch:[]});
          const r = await fetch(api, {method:'POST', headers:{'Content-Type':'application/json'}, body});
          if (!r.ok) throw Object.assign(new Error('db ' + r.status), {code:r.status === 413 ? 'quota_exceeded' : 'http'});
          lastJ = await r.json().catch(() => null);
          if (lastJ && typeof lastJ.seq === 'number') liveSeq = Math.max(liveSeq, lastJ.seq);
        };
        for (const w of writes) {
          const n = JSON.stringify(w).length + 1;
          if (part.length && (bytes + n > 3e6 || part.length >= 90)) { await send(part); part = []; bytes = 64; }
          part.push(w); bytes += n;
        }
        if (part.length) await send(part);
        return lastJ;
      }
    };
  }
  const LIVE_WATCH = DOC;
  let liveSeq = -1, liveT = 0, lastAct = Date.now(), polling = false;
  function livePoll(now) {
    clearTimeout(liveT); if (!db || !db.http || document.hidden) return; const idle = Date.now() - lastAct;
    liveT = setTimeout(async () => {
      if (polling) return; polling = true;
      try { const r = await fetch(`/api/db?since=${liveSeq}&watch=${encodeURIComponent(LIVE_WATCH)}`, {cache:'no-store'}); if (r.ok) await takeLive(await r.json()); }
      catch (e) {} finally { polling = false; livePoll(); }
    }, now ? 0 : RENDER ? (idle < 120000 ? 30000 : idle < 600000 ? 120000 : 300000) : (idle < 120000 ? 15000 : idle < 600000 ? 60000 : 300000));
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { lastAct = Date.now(); livePoll(true); } });
  for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, () => { const slow = Date.now() - lastAct > 120000; lastAct = Date.now(); if (slow) livePoll(true); }, true);
  const busy = () => !!(saveT || saving || stroke || varStroke);
  const CHUNK_GZ = 500000, CHUNK_RLE = 200000;
  const sliceStr = (s, size) => { const o = []; for (let i = 0; i < s.length; i += size) o.push(s.slice(i, i + size)); return o.length ? o : ['']; };
  async function encodeLayer(name, A) {
    if (hasGzip) {
      const key = name === 'blend' ? 'gzd' : 'gz';
      const b64 = await gzBytes(name === 'blend' ? deltaEnc(A) : A);
      return sliceStr(b64, CHUNK_GZ).map(s => ({[key]:s}));
    }
    return sliceStr(rleC(name, A), CHUNK_RLE).map(s => ({rle:s}));
  }
  async function encodeVec(str) {
    if (hasGzip) {
      const b64 = await gzBytes(new TextEncoder().encode(str));
      return sliceStr(b64, CHUNK_GZ).map(s => ({gzs:s}));
    }
    return sliceStr(str, CHUNK_RLE).map(s => ({rle:s}));
  }
  async function decodeLayerDocs(docs) {
    const valid = docs.filter(Boolean);
    if (!valid.length) return new Uint8Array(N);
    if (typeof valid[0].gzd === 'string') return deltaDec(await gunzBytes(valid.map(d => d.gzd).join('')));
    if (typeof valid[0].gz === 'string') return await gunzBytes(valid.map(d => d.gz).join(''));
    const out = new Uint8Array(N); unrle(valid.map(d => String(d.rle || '')).join(''), out); return out;
  }
  async function decodeVecDocs(docs) {
    const valid = docs.filter(Boolean);
    if (!valid.length) return '';
    if (typeof valid[0].gzs === 'string') return new TextDecoder().decode(await gunzBytes(valid.map(d => d.gzs).join('')));
    return valid.map(d => String(d.rle || '')).join('');
  }
  function layerCounts(md) {
    return {prov:+md.prov || 0, terr:+md.terr || 0, blend:+md.blend || 0, vec:+md.vec || 0, land:+md.land || 0, env:md.env ? 1 : 0, env2:md.env2 ? 1 : 0};
  }
  function layerPaths(name, cnt) { return Array.from({length:cnt}, (_, i) => `${DOC}-${name}-${i}`); }
  async function fetchMapLayers(md, onlyNames) {
    const cnts = layerCounts(md), names = onlyNames || ['prov', 'terr', 'blend', 'vec', 'land', 'env', 'env2'];
    const paths = [];
    for (const n of names) if (cnts[n]) paths.push(...layerPaths(n, cnts[n]));
    const got = db.getMany ? await db.getMany(paths) : new Map(await Promise.all(paths.map(async p => { const d = await db.doc(p).get(); return [p, d.exists ? d.data() : null]; })));
    const read = n => layerPaths(n, cnts[n]).map(p => got.get(p) || null);
    return {cnts, read};
  }
  function curHashes(vecStr, ep, ep2) {
    return {prov:hashArr(prov), terr:hashArr(terr), blend:hashArr(blendL), vec:hashStr(vecStr), land:coastEdited ? hashArr(land) : '0', env:hashStr(ep), env2:hashStr(ep2)};
  }
  async function takeLive(j) {
    if (typeof j.seq === 'number') liveSeq = Math.max(liveSeq, j.seq);
    let md = null;
    for (const c of j.changes || []) if (c.path === DOC) md = c.exists ? c.data : null;
    if (!md || md.json === last.meta || md.json === snap() || busy()) return;
    const prevH = last.h || {}, nextH = md.h || {};
    const changedNames = ['prov', 'terr', 'blend', 'vec', 'land', 'env', 'env2'].filter(n => !nextH[n] || nextH[n] !== prevH[n]);
    const {cnts, read} = await fetchMapLayers(md, changedNames);
    if (busy()) return;
    const pr = changedNames.includes('prov') ? await decodeLayerDocs(read('prov')) : prov.slice();
    const te = changedNames.includes('terr') ? await decodeLayerDocs(read('terr')) : terr.slice();
    const bg = changedNames.includes('blend') ? await decodeLayerDocs(read('blend')) : blendL.slice();
    const ln = changedNames.includes('land') ? (cnts.land ? await decodeLayerDocs(read('land')) : null) : (coastEdited ? land.slice() : null);
    const vc = changedNames.includes('vec') ? (cnts.vec ? await decodeVecDocs(read('vec')) : '') : JSON.stringify({roads:S.roads, parks:S.parks, districts:S.districts, infra:S.infra});
    const ep = changedNames.includes('env') ? String((read('env')[0] || {}).png || '') : (last.envPng || '');
    const ep2 = changedNames.includes('env2') ? String((read('env2')[0] || {}).png || '') : (last.env2Png || '');
    if (busy()) return;
    const vecObj = vc ? JSON.parse(vc) : {};
    applyRemote({...JSON.parse(String(md.json || '{}')), ...vecObj, prov:pr, terr:te, blend:bg, land:ln || '', envPng:ep, env2Png:ep2});
    last.meta = md.json; last.envPng = ep; last.env2Png = ep2;
    last.np = cnts.prov; last.nt = cnts.terr; last.nb = cnts.blend; last.nv = cnts.vec; last.nl = cnts.land;
    last.h = curHashes(vc, ep, ep2);
    if (!RENDER) { try { localStorage.setItem(KEY, JSON.stringify({meta:md.json, pr:rleC('prov', prov), te:rleC('terr', terr), bl:rleC('blend', blendL), ln:coastEdited ? rleC('land', land) : '', envPng:ep, env2Png:ep2})); } catch (e) {} setStatus('All changes saved'); }
  }
  function applyRemote(o) {
    const a = activeProv, b = activeTerr;
    try { load(o, true); } catch (e) { return; }
    if (P(a)) activeProv = a; if (T(b)) activeTerr = b;
    if (!RENDER) { undo = []; redo = []; btns(); panel(); opts(); toast('Updated with someone else’s changes'); }
  }
  function flushLocal() { if (!saveT) return; try { localStorage.setItem(KEY, JSON.stringify({meta:snap(), pr:rleC('prov', prov), te:rleC('terr', terr), bl:rleC('blend', blendL), ln:coastEdited ? rleC('land', land) : '', envPng:packEnvPng(), env2Png:packEnv2Png()})); } catch (e) {} }
  addEventListener('pagehide', flushLocal);
  document.addEventListener('visibilitychange', () => { if (document.hidden) { flushLocal(); if (saveT) { clearTimeout(saveT); saveAll(); } } });
  function rle(A) { const o = []; let v = A[0], n = 0; for (let i = 0; i < N; i++) { if (A[i] === v) n++; else { o.push(v.toString(36) + '.' + n.toString(36)); v = A[i]; n = 1; } } o.push(v.toString(36) + '.' + n.toString(36)); return o.join(','); }
  function unrle(s, A) { let p = 0; for (const t of String(s || '').split(',')) { if (!t) continue; const [v,n] = t.split('.').map(z => parseInt(z, 36)); if (!(n > 0) || p + n > N) throw new Error('bad layer'); A.fill(v & 255, p, p + n); p += n; } if (p !== N) throw new Error('bad layer'); }
  const serial = () => ({...S, prov:rleC('prov', prov), terr:rleC('terr', terr), blend:rleC('blend', blendL), land:coastEdited ? rleC('land', land) : undefined, envPng:packEnvPng(), env2Png:packEnv2Png()});
  async function saveAll() {
    saveT = 0; if (RENDER) return;
    const vecStr = JSON.stringify({roads:S.roads, parks:S.parks, districts:S.districts, infra:S.infra});
    const metaCore = {...S, roads:undefined, parks:undefined, districts:undefined, infra:undefined};
    const meta = JSON.stringify(metaCore), ep = packEnvPng(), ep2 = packEnv2Png();
    let local = false;
    try { localStorage.setItem(KEY, JSON.stringify({meta:snap(), pr:rleC('prov', prov), te:rleC('terr', terr), bl:rleC('blend', blendL), ln:coastEdited ? rleC('land', land) : '', envPng:ep, env2Png:ep2})); local = true; } catch (e) {}
    if (!db || cloudOff) { setStatus(local ? 'Saved in this browser — download a map file to back it up' : 'Not saved — download a map file to keep it'); return; }
    if (saving) { again = true; return; } saving = true; setStatus('Saving…');
    try {
      const prevH = last.h || {};
      const nextH = curHashes(vecStr, ep, ep2);
      const writes = [], stale = [];
      let np = last.np || 0, nt = last.nt || 0, nb = last.nb || 0, nv = last.nv || 0, nl = last.nl || 0;
      const stageLayer = async (name, prevCnt, makeDocs) => {
        if (nextH[name] === prevH[name] && prevCnt > 0) return prevCnt;
        if (name === 'land' && !coastEdited) { for (let i = 0; i < prevCnt; i++) stale.push({path:`${DOC}-land-${i}`, del:true, nohist:true}); return 0; }
        const docs = await makeDocs();
        for (let i = 0; i < docs.length; i++) writes.push({path:`${DOC}-${name}-${i}`, data:docs[i], nohist:true});
        for (let i = docs.length; i < prevCnt; i++) stale.push({path:`${DOC}-${name}-${i}`, del:true, nohist:true});
        return docs.length;
      };
      np = await stageLayer('prov', np, () => encodeLayer('prov', prov));
      nt = await stageLayer('terr', nt, () => encodeLayer('terr', terr));
      nb = await stageLayer('blend', nb, () => encodeLayer('blend', blendL));
      nv = await stageLayer('vec', nv, () => encodeVec(vecStr));
      nl = await stageLayer('land', nl, () => encodeLayer('land', land));
      if (nextH.env !== prevH.env) writes.push({path:DOC + '-env-0', data:{png:ep}, nohist:true});
      if (nextH.env2 !== prevH.env2) writes.push({path:DOC + '-env2-0', data:{png:ep2}, nohist:true});
      const metaChanged = meta !== last.meta || np !== last.np || nt !== last.nt || nb !== last.nb || nv !== last.nv || nl !== last.nl || writes.length > 0 || stale.length > 0;
      if (metaChanged) {
        writes.push({path:DOC, data:{json:meta, prov:np, terr:nt, blend:nb, vec:nv, land:nl, env:1, env2:1, h:nextH, updated:S.updated}});
      }
      if (writes.length || stale.length) {
        const allWrites = writes.concat(stale);
        if (db.batch) await db.batch(allWrites);
        else { for (const w of allWrites) if (!w.del) await db.doc(w.path).set(w.data); }
        last.meta = meta; last.envPng = ep; last.env2Png = ep2; last.h = nextH;
        last.np = np; last.nt = nt; last.nb = nb; last.nv = nv; last.nl = nl;
      }
      setStatus('All changes saved');
    } catch (e) {
      const c = e && e.code;
      if (c === 'invalid_argument' || c === 'quota_exceeded' || c === 'revoked' || c === 'not_granted' || c === 'capability_disabled') {
        cloudOff = true; setStatus(local ? 'Saved in this browser only — download a map file to keep it' : 'Not saved — download a map file');
      } else setStatus('Couldn’t reach storage — will retry on your next change');
    } finally { saving = false; if (again) { again = false; saveAll(); } }
  }
  function load(o, silent) {
    if (!o || !Array.isArray(o.provinces) || !Array.isArray(o.terrains)) throw new Error(`Not a ${NAME} map file`);
    const np = new Uint8Array(N), nt = new Uint8Array(N), nb = new Uint8Array(N);
    const fillLay = (src, dst) => { if (src instanceof Uint8Array) dst.set(src); else unrle(src, dst); };
    fillLay(o.prov, np); fillLay(o.terr, nt); if (o.blend) fillLay(o.blend, nb);
    /* the coastline is only rebuilt (slow) when the land actually differs */
    const sameArr = (a, b) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };
    if (o.land) { const nl = new Uint8Array(N); fillLay(o.land, nl); coastEdited = true; if (!sameArr(nl, land)) { land.set(nl); rebuildCoast(); } }
    else if (coastEdited) { coastEdited = false; if (!sameArr(land, CANON_LAND)) { land.set(CANON_LAND); rebuildCoast(); } }
    /* the relief is recomputed only around terrain / blend pixels that differ from what is loaded now */
    let bx0 = W, by0 = H, bx1 = -1, by1 = -1;
    for (let i = 0; i < N; i++) if (nt[i] !== terr[i] || nb[i] !== blendL[i]) { const x = i % W, y = (i / W) | 0; if (x < bx0) bx0 = x; if (x > bx1) bx1 = x; if (y < by0) by0 = y; if (y > by1) by1 = y; }
    const S0 = S;
    prov.set(np); terr.set(nt); blendL.set(nb);
    unpackEnvPng(o.envPng || '');
    unpackEnv2Png(o.env2Png || '');
    S = {
      v:1, tv:5, title:o.title || BOOT.title || 'Republic of Vennsa', provinces:o.provinces, terrains:migrate(o.terrains, o.tv, terr),
      lines:(o.lines || []).filter(l => l.kind === 'river'), roads:o.roads || [], parks:o.parks || [], districts:o.districts || [], infra:o.infra || [],
      cities:o.cities || [], labels:o.labels || [], env:{...defaultEnv(), ...(o.env || {})},
      seq:o.seq || 100, updated:o.updated || Date.now()
    };
    sel = null; selVi = -1; activeProv = S.provinces[0] ? S.provinces[0].id : 0; activeTerr = S.terrains[0] ? S.terrains[0].id : 0;
    relAll();
    if (bx1 >= 0) relMark(bx0, by0, bx1, by1);
    colors(); markRoads(); raster(); stats(); panel(); opts();
    if (!silent) toast('Map loaded'); postState();
  }
  /* traced mountains (Zaraya): raise them on top of whatever relief was just generated */
  function addPeaks(scopeHalf) { if (PEAKS && genOpts.usePeaks) VMGen.sculptPeaks(elevL, landHalf, EW, EH, PEAKS, {seed:genOpts.seed, jaggedness:genOpts.jag, scopeHalf}); }
  /* the very first time a map with traced mountains is opened (nothing saved anywhere yet), build its terrain from them:
     relief, the traced ranges, erosion, climate, biomes and rivers. It is deterministic, so every browser builds the same map;
     the first editor to open it saves it for everyone. */
  /* towns that already have streets, with how far they reach: new rivers keep clear of them */
  const builtTowns = () => S.cities.filter(c => S.roads.some(r => r.cityId === c.id)).map(c => ({x:c.x, y:c.y, r:c.fringe && c.fringe.r ? Math.max(...c.fringe.r) : (c.radius || 2)}));
  function seedIfNew() {
    if (!PEAKS || S.updated) return false;
    const P0 = VMGen.BASE_PRESETS[genOpts.preset] || {};
    if (P0.topo) Object.assign(genOpts, {topo:P0.topo, mScale:P0.mScale, jag:P0.jag, minFlow:P0.minFlow, meander:P0.meander, cityStyle:P0.cityStyle});
    VMGen.generateRelief(elevL, landHalf, sdfHalf, EW, EH, {seed:genOpts.seed, topo:genOpts.topo, mountainScale:genOpts.mScale, jaggedness:genOpts.jag});
    addPeaks(null);
    VMGen.erodeElevation(elevL, landHalf, EW, EH, {seed:genOpts.seed});
    VMGen.thermalErosion(elevL, landHalf, EW, EH, {});
    VMGen.simulateClimate(elevL, moistL, landHalf, EW, EH, {seed:genOpts.seed, windAngleDeg:S.env.wind, raininess:S.env.rain, rainShadow:S.env.shadow});
    VMGen.simulateTemperature(elevL, tempL, landHalf, sdfHalf, EW, EH, {baseTemp:S.env.baseTemp, latGrad:S.env.latGrad, seed:genOpts.seed});
    VMGen.simulateSnowfall(elevL, moistL, tempL, snowL, landHalf, EW, EH, {snowSeason:S.env.snowSeason, seed:genOpts.seed});
    VMGen.autoPaintBiomes(terr, blendL, elevL, moistL, varL, land, sdfArr, S.terrains, W, H, EW, EH, {seed:genOpts.seed, preserveUrban:true, tempL, snowL});
    S.lines = VMGen.generateRivers(elevL, land, sdfArr, W, H, EW, EH, {seed:genOpts.seed, avoid:builtTowns(), minFlow:genOpts.minFlow, meander:genOpts.meander});
    S.updated = Date.now();
    envDirty = true; relAll(); markRoads(); raster(); stats(); panel(); postState();
    return true;
  }
  async function connect() {
    if (/^https?:$/.test(location.protocol)) db = httpDb();
    if (!db) { seedIfNew(); setStatus('Saved in this browser — download a map file to back it up'); return; }
    setStatus('Loading your saved map…');
    try {
      const m = await db.doc(DOC).get();
      if (m.exists) {
        const md = m.data(), cm = JSON.parse(String(md.json || '{}'));
        if ((cm.updated || 0) >= (S.updated || 0)) {
          const {cnts, read} = await fetchMapLayers(md);
          const pr = await decodeLayerDocs(read('prov')), te = await decodeLayerDocs(read('terr')), bg = await decodeLayerDocs(read('blend'));
          const vc = cnts.vec ? await decodeVecDocs(read('vec')) : '', ln = cnts.land ? await decodeLayerDocs(read('land')) : '';
          const ep = cnts.env ? String((read('env')[0] || {}).png || '') : '';
          const ep2 = cnts.env2 ? String((read('env2')[0] || {}).png || '') : '';
          if (!undo.length) {
            if (!RENDER) stashLocal(md.json);
            const vecObj = vc ? JSON.parse(vc) : {};
            load({...cm, ...vecObj, prov:pr, terr:te, blend:bg, land:ln || '', envPng:ep, env2Png:ep2}, true);
            last.meta = md.json; last.envPng = ep; last.env2Png = ep2;
            last.np = cnts.prov; last.nt = cnts.terr; last.nb = cnts.blend; last.nv = cnts.vec; last.nl = cnts.land;
            last.h = curHashes(vc, ep, ep2);
            setStatus('All changes saved'); livePoll(); return;
          }
        }
      }
      seedIfNew();
      if (S.updated && !RENDER) saveAll(); else setStatus('Ready — changes save for everyone automatically'); livePoll();
    } catch (e) { if (db && db.http) db = null; seedIfNew(); setStatus('Saved in this browser for now — download a map file to back it up'); }
  }
  function stashLocal(remote) {
    try {
      const l = localStorage.getItem(KEY); if (!l) return; const o = JSON.parse(l);
      if (!o.meta || o.meta === remote || !JSON.parse(o.meta).updated) return;
      localStorage.setItem(KEY + '-before-sync', l); $('#keepLocal').hidden = false;
    } catch (e) {}
  }
  $('#keepLocal').onclick = () => {
    try {
      const o = JSON.parse(localStorage.getItem(KEY + '-before-sync'));
      importText(JSON.stringify({...JSON.parse(o.meta), prov:o.pr, terr:o.te, blend:o.bl, land:o.ln || '', envPng:o.envPng || '', env2Png:o.env2Png || ''}));
      localStorage.removeItem(KEY + '-before-sync'); $('#keepLocal').hidden = true;
    } catch (e) { toast('Couldn’t read this browser’s copy'); }
  };
  try { if (!RENDER && localStorage.getItem(KEY + '-before-sync')) $('#keepLocal').hidden = false; } catch (e) {}

  /* ---------- render-only mode (/vennsa-map/?render=1, /zaraya-map/?render=1) ---------- */
  /* where Vennsa sits on the globe: the notes' areas (112,628 and 427 sq mi) and centre points, fitted to the coastline */
  const NOTES = {main:{km2:291705, lat:MC.lat, lon:MC.lon}, harper:{km2:1106, lat:HC.lat, lon:HC.lon}}, KMDEG = 111.19508;
  function geoRef() { if (BOOT.geo) return coast._geo || (coast._geo = {main:BOOT.geo, harper:BOOT.geo, cal:1, W, H, HX, HY}); if (!coast._geo) { const g = coast.geoRef ? coast.geoRef(NOTES) : {}; coast._geo = {main:g.main || {lat:MC.lat,lon:MC.lon,cx:MC.x,cy:MC.y,km:KMM}, harper:g.harper || {lat:HC.lat,lon:HC.lon,cx:HC.x,cy:HC.y,km:KMH}, cal:g.cal || 0, W, H, HX, HY}; } return coast._geo; }
  function cellGeo(x, y) { const g = geoRef()[inH(x, y) ? 'harper' : 'main'], lat = g.lat + (g.cy - y) * g.km / KMDEG; return [g.lon + (x - g.cx) * g.km / (KMDEG * Math.cos(lat * Math.PI / 180)), lat]; }
  function postState() {
    if (!RENDER || parent === window) return;
    const provs = S.provinces.map(p => { const st = stat.p[p.id] || {}; return {id:p.id, name:p.name, color:p.color, km:st.km || 0, lx:st.lx, ly:st.ly}; });
    parent.postMessage({type:'vennsa-state', ok:PT ? true : glPending || glLost ? null : false, err:glErr, live:!!(db && db.http), state:{title:S.title, cities:S.cities, labels:S.labels, provinces:provs, updated:S.updated}, geo:geoRef(), hulls:coast.hulls(), outlines:coast.outlines()}, location.origin);
  }
  if (RENDER) {
    let q = Promise.resolve();
    addEventListener('message', e => {
      if (e.origin !== location.origin || e.source !== parent) return;
      const m = e.data || {};
      if (m.type === 'vennsa-hello') postState();
      if (m.type === 'vennsa-render') q = q.then(async () => { let blob = null; try { if (geoTex) await Promise.race([geoTex.corePromise, new Promise(r => setTimeout(r, 3500))]); if (PT) blob = await exportGeo(m); } catch (err) { console.error(err); } parent.postMessage({type:'vennsa-image', id:m.id, blob}, location.origin); });
    });
    if (bc) bc.onmessage = e => { const d = e.data || {}; if (d.type !== 'state' || d.meta === snap()) return; try { load({...JSON.parse(d.meta), prov:d.pr, terr:d.te, blend:d.bl, land:d.ln || '', envPng:d.envPng || '', env2Png:d.env2Png || ''}, true); } catch (err) {} };
  }

  /* ---------- UI: tools ---------- */
  const IC = {
    select:'<path d="M5 3l13 7.5-5.5 1.6L10 18z"/>',
    pan:'<path d="M12 3v18M3 12h18M12 3l-3 3M12 3l3 3M12 21l-3-3M12 21l3-3M3 12l3-3M3 12l3 3M21 12l-3-3M21 12l-3 3"/>',
    brush:'<path d="M14.5 4.5l5 5L11 18l-5-5z"/><path d="M6 13c-2 0-3 2-3 4v3h3c2 0 4-1 4-3"/>',
    lasso:'<polygon points="5,8 13,4 20,10 16,19 6,17"/><circle cx="5" cy="8" r="1.5" fill="currentColor"/><circle cx="13" cy="4" r="1.5" fill="currentColor"/><circle cx="20" cy="10" r="1.5" fill="currentColor"/>',
    scatter:'<circle cx="7" cy="9" r="1.5"/><circle cx="13" cy="7" r="1.8"/><circle cx="17" cy="11" r="1.4"/><circle cx="10" cy="14" r="1.6"/><circle cx="15" cy="17" r="1.5"/><circle cx="6" cy="17" r="1.2"/>',
    gradient:'<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M4 14l5-5 4 4 7-7"/>',
    blend:'<circle cx="6" cy="12" r="3"/><circle cx="12.5" cy="12" r="2.1" opacity=".75"/><circle cx="18" cy="12" r="1.3" opacity=".5"/>',
    fill:'<path d="M5 11l7-7 7 7-7 7z"/><path d="M19.5 15s2 2.6 2 3.8a2 2 0 0 1-4 0c0-1.2 2-3.8 2-3.8z"/>',
    erase:'<path d="M4 16l8-8 6 6-5 5H8z"/><path d="M13 7l3-3 4 4-3 3M10 20h10"/>',
    pick:'<path d="M4 20l1-4 9-9 3 3-9 9z"/><path d="M14 4l6 6M16.5 7.5l2-2"/>',
    stamp:'<path d="M2 19l5-9 4 5 4-7 7 11z"/><circle cx="17" cy="6" r="2.2"/>',
    sculpt:'<path d="M3 19l6-11 4 6 3-4 5 9z"/>',
    climate:'<path d="M12 3s5 6 5 10a5 5 0 0 1-10 0c0-4 5-10 5-10z"/>',
    coast:'<path d="M3 16c3-3 6 1 9-2s6-5 9-2"/><path d="M4 9l4-4 4 4M8 5v7"/>',
    line:'<path d="M3 18c3-7 6 2 9-3s5-9 9-7"/>',
    road:'<path d="M6 20L10 4M18 20L14 4M12 6v3M12 12v3M12 18v2"/>',
    poly:'<polygon points="5,6 15,4 20,13 13,20 4,15"/>',
    city:'<path d="M12 21s-7-6.5-7-12a7 7 0 0 1 14 0c0 5.5-7 12-7 12z"/><circle cx="12" cy="9" r="2.5"/>',
    label:'<path d="M5 6h14M12 6v13M9 19h6"/>'
  };
  const TOOLS = [
    ['select','Select & edit nodes (V)'],['pan','Move map (H, or hold Space)'],null,
    ['brush','Paint Brush — drag to paint, Shift+click straight line (B)'],['lasso','Smart Shape Fill — click corners, freehand, box or oval (L)'],['fill','Smart Fill — click area, province or elevation band (F)'],['blend','Soften / Smudge biome edges (G)'],['scatter','Natural Biome Scatter (S)'],['gradient','Biome / Elevation Gradient (D)'],['erase','Eraser (E)'],['pick','Eyedropper (I)'],null,
    ['stamp','Real-Earth Geography Stamp — SRTM 3D landforms (X)'],['sculpt','Sculpt elevation & ridges (U)'],['climate','Climate, temperature & snow (M)'],['coast','Sculpt coastline / land (W)'],null,
    ['line','Draw / trace river (R)'],['road','Draw street / road / rail (K)'],['poly','Parks, districts & airports (P)'],['city','Place or grow city (C)'],['label','Add a label (T)']
  ];
  $('#rail').innerHTML = TOOLS.map(t => t ? `<button class="tb" data-tool="${t[0]}" title="${t[1]}" aria-label="${t[1]}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${IC[t[0]]}</svg></button>` : '<hr>').join('');
  const PAINT = ['brush','lasso','scatter','gradient','blend','fill','erase','pick'];
  function setTool(t) {
    if (mode3d) toggle3D(false);
    tool = t;
    if ((t === 'blend' || t === 'scatter' || t === 'gradient' || t === 'sculpt' || t === 'climate' || t === 'stamp') && tab !== 'terr' && tab !== 'gen') setTab('terr');
    else if (PAINT.includes(t) && tab !== 'prov' && tab !== 'terr') setTab(layer);
    if (['line','road','poly','city','label'].includes(t) && tab !== 'feat' && tab !== 'gen') setTab('feat');
    if (t !== 'city') pending = null;
    if (t !== 'road') roadDraw = null;
    if (t !== 'poly') polyDraw = null;
    if (t !== 'lasso') { shapePts = null; shapeDrag = null; lasso = null; }
    document.querySelectorAll('.tb').forEach(b => b.classList.toggle('on', b.dataset.tool === t));
    stage.style.cursor = t === 'pan' ? 'grab' : t === 'select' ? 'default' : 'crosshair';
    opts(); ask();
  }
  $('#rail').onclick = e => { const b = e.target.closest('.tb'); if (b) setTool(b.dataset.tool); };

  function opts() {
    const a = actName(), lay = layer === 'terr' ? 'terrain' : 'province';
    const chip = a ? `<span class="chipc"><span class="dot" style="background:${esc(a.color)}"></span>${esc(a.name)}</span>` : `<span class="chipc">No ${lay} chosen</span>`;
    const size = `<label>Size <input type="range" min="1" max="80" value="${brush}" id="bsz" aria-label="Brush size"></label> <label class="ck" style="min-height:0" title="Brush stays a comfortable screen size as you zoom in/out"><input type="checkbox" id="bauto" ${brushAuto?'checked':''}> Auto-zoom</label>`;
    const prot = `<label class="ck" style="min-height:0"><input type="checkbox" id="prot" ${protect ? 'checked' : ''}> Protect existing</label>`;
    let h = '';
    if (tool === 'brush') h = `<b>Brush</b> ${chip} ${size} <span class="seg" id="bed"><button data-k="organic" class="${brushEdge==='organic'?'on':''}">Soft Organic</button><button data-k="hard" class="${brushEdge==='hard'?'on':''}">Hard</button></span> ${prot} <span style="font-size:12px;color:var(--muted)">Shift+click: straight line · Alt+scroll: size</span>`;
    else if (tool === 'lasso') h = `<b>Shape Fill</b> ${chip} <span class="seg" id="shmd"><button data-k="poly" class="${shapeMode==='poly'?'on':''}">Click Points</button><button data-k="free" class="${shapeMode==='free'?'on':''}">Freehand</button><button data-k="box" class="${shapeMode==='box'?'on':''}">Box</button><button data-k="oval" class="${shapeMode==='oval'?'on':''}">Oval</button></span> ${layer==='terr'?`<label class="ck" style="min-height:0"><input type="checkbox" id="shsft" ${shapeSoft?'checked':''}> Soft edges</label>`:''} ${prot} <span style="font-size:12px;color:var(--muted)">${shapeMode==='poly'?'Click corners · click start dot or Enter to fill · Backspace undoes point':shapeMode==='free'?'Drag to draw any shape &amp; release to fill':'Drag corner to corner'}</span>`;
    else if (tool === 'scatter') h = `<b>Scatter</b> ${chip} ${size} <label>Density <input type="range" min="0.15" max="1" step="0.05" value="${scatterDens}" id="sdn"></label> ${prot}`;
    else if (tool === 'gradient') h = `<b>Gradient</b> <select id="gtgt">${[['biome','Biome'],['elev','Elevation'],['moist','Moisture'],['temp','Temperature'],['snow','Snowfall']].map(([k,n])=>`<option value="${k}" ${k===gradTarget?'selected':''}>${n}</option>`).join('')}</select> <span class="seg" id="gm"><button data-k="linear" class="${gradMode==='linear'?'on':''}">Linear</button><button data-k="radial" class="${gradMode==='radial'?'on':''}">Radial</button></span> ${gradTarget==='biome'?`From ${chip} to <select id="gt2">${S.terrains.map(t=>`<option value="${t.id}" ${t.id===gradTerr2?'selected':''}>${esc(t.name)}</option>`).join('')}</select>`:`<label>Start <input type="range" min="10" max="250" value="${gradE0}" id="ge0"></label><label>End <input type="range" min="10" max="250" value="${gradE1}" id="ge1"></label>`} ${gradMode==='linear'?`<label>Band <input type="range" min="10" max="160" value="${gradBand}" id="gbd"></label>`:''}`;
    else if (tool === 'erase') h = `<b>Eraser</b> Clears ${lay}s ${size} ${prot}`;
    else if (tool === 'blend') h = `<b>Blend</b> <span class="seg" id="bm"><button data-k="soften" class="${blendMode==='soften'?'on':''}">Blend</button><button data-k="sharpen" class="${blendMode==='sharpen'?'on':''}">Unblend</button><button data-k="smudge" class="${blendMode==='smudge'?'on':''}">Smudge</button></span> ${size} ${blendMode!=='smudge'?`<label>Strength <input type="range" min="40" max="255" value="${blendStr}" id="bst"></label>`:''}`;
    else if (tool === 'fill') h = `<b>Smart Fill</b> ${chip} Click an area, or: <button class="btn" id="fUnp" style="min-height:28px;padding:0 9px;font-size:12.5px">Fill Unpainted</button> ${layer==='terr'&&activeProv?`<button class="btn" id="fProv" style="min-height:28px;padding:0 9px;font-size:12.5px">Fill ${esc((P(activeProv)||{}).name||'Province')}</button>`:''} ${layer==='terr'?`<span style="display:inline-flex;align-items:center;gap:5px;font-size:12.5px">Elev <input type="number" id="fEMin" value="${fillElevMin}" style="width:58px;padding:2px 4px">–<input type="number" id="fEMax" value="${fillElevMax}" style="width:58px;padding:2px 4px">m <button class="btn" id="fElev" style="min-height:28px;padding:0 8px;font-size:12.5px">Fill Band</button></span>`:''}`;
    else if (tool === 'pick') h = `<b>Pick</b> Click the map to choose the ${lay} there`;
    else if (tool === 'stamp') {
      const sts = geoTex ? geoTex.stamps() : [];
      h = `<b>Real-Earth Stamp</b> <select id="stSel">${sts.length ? sts.map(s => `<option value="${esc(s.id)}" ${s.id===stampId?'selected':''}>${esc(s.name)} (${esc(s.loc)})</option>`).join('') : '<option>Loading SRTM DEMs…</option>'}</select>
        <span class="seg" id="stMod"><button data-k="raise" class="${stampMode==='raise'?'on':''}">Raise</button><button data-k="carve" class="${stampMode==='carve'?'on':''}">Carve</button><button data-k="replace" class="${stampMode==='replace'?'on':''}">Set</button></span>
        <label>Size <input type="range" min="12" max="180" value="${stampRadius}" id="stRad"></label>
        <label>Height <input type="range" min="15" max="130" value="${stampStr}" id="stStr"></label>
        <label class="ck" style="min-height:0"><input type="checkbox" id="stBio" ${stampPaintBiome?'checked':''}> Paint biome</label>
        <button class="btn" id="stLive" style="min-height:28px;padding:0 9px;font-size:12.5px" title="Pull live SRTM 30m DEM from any real Earth coordinates">Pull Live Earth…</button>
        <span style="font-size:12px;color:var(--muted)">Q/E rotate · Alt+scroll resize · Click to stamp</span>`;
    }
    else if (tool === 'sculpt') h = `<b>Topology</b> <select id="scm">${[['raise','Raise'],['ridge','Mountain Ridge'],['lower','Lower'],['flatten','Flatten'],['terrace','Terrace / Mesa'],['smooth','Smooth'],['roughen','Roughen'],['ridgeLine','Draw Mountain Spine'],['valleyLine','Draw Valley / Canyon']].map(([v,n])=>`<option value="${v}" ${v===sculptMode?'selected':''}>${n}</option>`).join('')}</select> ${size} <label>Power <input type="range" min="4" max="45" value="${sculptStr}" id="scs"></label> <label class="ck" style="min-height:0"><input type="checkbox" id="aov" ${autoOverlay?'checked':''}> Elevation</label> <label class="ck" style="min-height:0"><input type="checkbox" id="lcl" ${liveClimate?'checked':''}> Live climate</label>`;
    else if (tool === 'climate') h = `<b>Climate</b> <select id="clm">${[['wetter','Wetter'],['drier','Drier'],['warmer','Warmer'],['colder','Colder'],['snowAdd','Add Snow'],['snowMelt','Melt Snow'],['varUp','Variance +'],['varDown','Variance −'],['varRand','Jitter Variance']].map(([v,n])=>`<option value="${v}" ${v===climateMode?'selected':''}>${n}</option>`).join('')}</select> ${size} <label>Power <input type="range" min="4" max="45" value="${climateStr}" id="cls"></label> <label class="ck" style="min-height:0"><input type="checkbox" id="aov" ${autoOverlay?'checked':''}> Show overlay</label>`;
    else if (tool === 'coast') h = `<b>Coastline</b> <span class="seg" id="cmod"><button data-k="add" class="${coastMode==='add'?'on':''}">Add Land</button><button data-k="carve" class="${coastMode==='carve'?'on':''}">Carve Sea</button></span> ${size} Vector outline updates on release`;
    else if (tool === 'line') h = `<b>River</b> <span class="seg" id="rmd"><button data-k="draw" class="${riverMode==='draw'?'on':''}">Draw</button><button data-k="auto" class="${riverMode==='auto'?'on':''}">Auto-flow downhill</button></span> ${riverMode === 'auto' ? 'Click high ground to trace river to sea' : 'Drag from source toward sea'}`;
    else if (tool === 'road') h = `<b>Street / Road</b> <select id="rkd">${Object.entries(VMStreets.ROAD_CLASSES).map(([k,v])=>`<option value="${k}" ${k===roadKind?'selected':''}>${v.label}</option>`).join('')}</select> <span class="seg" id="rdm"><button data-k="poly" class="${roadMode==='poly'?'on':''}">Polyline</button><button data-k="free" class="${roadMode==='free'?'on':''}">Freehand</button></span> <label class="ck" style="min-height:0"><input type="checkbox" id="rsnp" ${roadSnap?'checked':''}> Snap</label> <span style="font-size:12px;color:var(--muted)">Backspace undoes vertex · Enter finishes</span>`;
    else if (tool === 'poly') {
      const rots = `<option value="auto" ${ (polyMode==='park'?parkRot:polyMode==='building'?bldRot:infraRot)==='auto'?'selected':''}>Auto</option>${[0,15,30,45,60,75,90,105,120,135,150,165].map(a=>`<option value="${a}" ${String(polyMode==='park'?parkRot:polyMode==='building'?bldRot:infraRot)===String(a)?'selected':''}>${a}°</option>`).join('')}`;
      const szOpts = cur => ['small','medium','large'].map(s=>`<option value="${s}" ${s===cur?'selected':''}>${s[0].toUpperCase()+s.slice(1)}</option>`).join('');
      const trToggle = `<span class="seg" id="ptr"><button data-k="poly" class="${polyTrace==='poly'?'on':''}">Click Points</button><button data-k="free" class="${polyTrace==='free'?'on':''}">Freehand</button></span>`;
      h = `<b>Zone &amp; Infra</b> <span class="seg" id="pmd"><button data-k="park" class="${polyMode==='park'?'on':''}">Park / Plaza</button><button data-k="building" class="${polyMode==='building'?'on':''}">Building</button><button data-k="district" class="${polyMode==='district'?'on':''}">Urban District</button><button data-k="infra" class="${polyMode==='infra'?'on':''}">Infrastructure</button></span> `;
      if (polyMode === 'park') {
        h += `<span class="seg" id="pkm"><button data-k="stamp" class="${parkMode==='stamp'?'on':''}">Place Preset</button><button data-k="draw" class="${parkMode==='draw'?'on':''}">Draw Shape</button></span> `;
        if (parkMode === 'stamp') h += `<select id="pkpre">${Object.entries(VMStreets.PARK_TYPES).map(([k,v])=>`<option value="${k}" ${k===parkPreset?'selected':''}>${v.label}</option>`).join('')}</select> <select id="pksz">${szOpts(parkSize)}</select> <label>Rot <select id="pkrot">${rots}</select></label> Click map to place park`;
        else h += `<select id="pksty">${Object.entries(VMStreets.PARK_STYLES).map(([k,v])=>`<option value="${k}" ${k===parkStyle?'selected':''}>${v.label}</option>`).join('')}</select> ${trToggle}`;
      } else if (polyMode === 'building') {
        h += `<span class="seg" id="bm2"><button data-k="stamp" class="${bldMode==='stamp'?'on':''}">Place Building</button><button data-k="draw" class="${bldMode==='draw'?'on':''}">Draw Footprint</button></span> <select id="btyp">${Object.entries(VMStreets.BUILDING_TYPES).map(([k,v])=>`<option value="${k}" ${k===bldType?'selected':''}>${v.label}</option>`).join('')}</select> `;
        if (bldMode === 'stamp') h += `<select id="bsz2">${szOpts(bldSize)}</select> <label>Rot <select id="brot">${rots}</select></label> Click map to place building`;
        else h += `Click corners, click start dot / Enter to close`;
      } else if (polyMode === 'district') {
        h += `<select id="dsty">${Object.entries(VMStreets.DISTRICT_ZONES).map(([k,v])=>`<option value="${k}" ${k===distStyle?'selected':''}>${v.label}</option>`).join('')}</select> ${trToggle}`;
      } else {
        h += `<select id="ityp">${Object.entries(VMStreets.INFRA_TYPES).map(([k,v])=>`<option value="${k}" ${k===infraType?'selected':''}>${v.label}</option>`).join('')}</select> <label>Rot <select id="irot">${rots}</select></label> Click map to place facility`;
      }
    }
    else if (tool === 'city') h = pending ? `<b>Place</b> Click the map to place <span class="chipc">${esc(pending[0])}</span>` : `<b>City</b> <span class="seg" id="cmd"><button data-k="place" class="${cityMode==='place'?'on':''}">Marker</button><button data-k="grow" class="${cityMode==='grow'?'on':''}">Place & Grow Streets</button></span> <select id="ck">${Object.entries(CK).map(([k,v])=>`<option value="${k}" ${k===cityKind?'selected':''}>${v[0]}</option>`).join('')}</select> ${cityMode==='grow'?`<select id="cst">${CITY_STYLES.map(([k,n])=>`<option value="${k}" ${k===cityStyle?'selected':''}>${n}</option>`).join('')}</select>`:''}`;
    else if (tool === 'label') h = `<b>Label</b> <span class="seg" id="ls">${Object.entries(LS).map(([k,v])=>`<button data-k="${k}" class="${k===labelStyle?'on':''}">${v}</button>`).join('')}</span> Click to add text`;
    else if (tool === 'select') h = `<b>Select</b> Drag vertices, click "+" midpoints to add nodes, Alt/Right-click vertex to delete.`;
    else h = `<b>Move</b> Drag to pan. Scroll or pinch to zoom.`;
    $('#opts').innerHTML = h;
    const bs = $('#bsz'); if (bs) bs.oninput = e => { brush = +e.target.value; askC(); };
    const ba = $('#bauto'); if (ba) ba.onchange = e => { brushAuto = e.target.checked; askC(); };
    const pr = $('#prot'); if (pr) pr.onchange = e => { protect = e.target.checked; };
    const bed = $('#bed'); if (bed) bed.onclick = e => { const b = e.target.closest('button'); if (b) { brushEdge = b.dataset.k; opts(); } };
    const shmd = $('#shmd'); if (shmd) shmd.onclick = e => { const b = e.target.closest('button'); if (b) { shapeMode = b.dataset.k; shapePts = null; shapeDrag = null; lasso = null; opts(); askC(); } };
    const shsft = $('#shsft'); if (shsft) shsft.onchange = e => { shapeSoft = e.target.checked; };
    const fUnp = $('#fUnp'); if (fUnp) fUnp.onclick = () => fillByRule('Filled unpainted land', i => arr()[i] === 0);
    const fProv = $('#fProv'); if (fProv) fProv.onclick = () => fillByRule(`Filled ${(P(activeProv)||{}).name||'province'}`, i => prov[i] === activeProv);
    const fEMin = $('#fEMin'); if (fEMin) fEMin.onchange = e => { fillElevMin = +e.target.value; };
    const fEMax = $('#fEMax'); if (fEMax) fEMax.onchange = e => { fillElevMax = +e.target.value; };
    const fElev = $('#fElev'); if (fElev) fElev.onclick = () => {
      const lo = Math.min(fillElevMin, fillElevMax), hi = Math.max(fillElevMin, fillElevMax);
      fillByRule(`Filled ${lo}–${hi} m elevation band`, (i, x, y) => {
        const ei = Math.min(EH - 1, y >> 1) * EW + Math.min(EW - 1, x >> 1);
        const elM = ((elevL[ei] - 128) / 127) * 3200;
        return elM >= lo && elM <= hi;
      });
    };
    const stSel = $('#stSel'); if (stSel) stSel.onchange = e => { stampId = e.target.value; const st = geoTex && geoTex.stamp(stampId); if (st) { stampMode = st.mode || 'raise'; opts(); } askC(); };
    const stMod = $('#stMod'); if (stMod) stMod.onclick = e => { const b = e.target.closest('button'); if (b) { stampMode = b.dataset.k; opts(); askC(); } };
    const stRad = $('#stRad'); if (stRad) stRad.oninput = e => { stampRadius = +e.target.value; askC(); };
    const stStr = $('#stStr'); if (stStr) stStr.oninput = e => { stampStr = +e.target.value; };
    const stBio = $('#stBio'); if (stBio) stBio.onchange = e => { stampPaintBiome = e.target.checked; };
    const stLive = $('#stLive'); if (stLive) stLive.onclick = async () => {
      if (!geoTex) return;
      const ans = prompt('Enter real-world Earth coordinates "lat, lon" (e.g. 35.36, 138.73 for Mt Fuji, 36.11, -112.11 for Grand Canyon, -43.60, 170.14 for NZ Alps):', '37.75, -119.59');
      if (!ans) return;
      const parts = ans.split(/[,\s]+/).map(Number).filter(Number.isFinite);
      if (parts.length < 2) return toast('Enter valid lat, lon numbers');
      toast('Downloading live real-world 30m SRTM DEM…');
      try {
        const st = await geoTex.fetchLiveStamp(parts[0], parts[1], 10, stampMode, `Earth (${parts[0].toFixed(2)}, ${parts[1].toFixed(2)})`);
        stampId = st.id; opts(); askC(); toast(`Ready to stamp ${st.name}`);
      } catch (err) { toast('Could not download live DEM: ' + err.message); }
    };
    const ptr = $('#ptr'); if (ptr) ptr.onclick = e => { const b = e.target.closest('button'); if (b) { polyTrace = b.dataset.k; polyDraw = null; opts(); askC(); } };
    const sdn = $('#sdn'); if (sdn) sdn.oninput = e => { scatterDens = +e.target.value; };
    const gtgt = $('#gtgt'); if (gtgt) gtgt.onchange = e => { gradTarget = e.target.value; opts(); };
    const gm = $('#gm'); if (gm) gm.onclick = e => { const b = e.target.closest('button'); if (b) { gradMode = b.dataset.k; opts(); } };
    const gt2 = $('#gt2'); if (gt2) gt2.onchange = e => { gradTerr2 = +e.target.value; };
    const ge0 = $('#ge0'); if (ge0) ge0.oninput = e => { gradE0 = +e.target.value; };
    const ge1 = $('#ge1'); if (ge1) ge1.oninput = e => { gradE1 = +e.target.value; };
    const gbd = $('#gbd'); if (gbd) gbd.oninput = e => { gradBand = +e.target.value; };
    const bm = $('#bm'); if (bm) bm.onclick = e => { const b = e.target.closest('button'); if (b) { blendMode = b.dataset.k; opts(); } };
    const bst = $('#bst'); if (bst) bst.oninput = e => { blendStr = +e.target.value; };
    const scm = $('#scm'); if (scm) scm.onchange = e => { sculptMode = e.target.value; opts(); ask(); };
    const scs = $('#scs'); if (scs) scs.oninput = e => { sculptStr = +e.target.value; };
    const lcl = $('#lcl'); if (lcl) lcl.onchange = e => { liveClimate = e.target.checked; };
    const clm = $('#clm'); if (clm) clm.onchange = e => { climateMode = e.target.value; ask(); };
    const cls = $('#cls'); if (cls) cls.oninput = e => { climateStr = +e.target.value; };
    const aov = $('#aov'); if (aov) aov.onchange = e => { autoOverlay = e.target.checked; ask(); };
    const cmod = $('#cmod'); if (cmod) cmod.onclick = e => { const b = e.target.closest('button'); if (b) { coastMode = b.dataset.k; opts(); } };
    const rmd = $('#rmd'); if (rmd) rmd.onclick = e => { const b = e.target.closest('button'); if (b) { riverMode = b.dataset.k; opts(); } };
    const rkd = $('#rkd'); if (rkd) rkd.onchange = e => { roadKind = e.target.value; };
    const rdm = $('#rdm'); if (rdm) rdm.onclick = e => { const b = e.target.closest('button'); if (b) { roadMode = b.dataset.k; roadDraw = null; opts(); ask(); } };
    const rsnp = $('#rsnp'); if (rsnp) rsnp.onchange = e => { roadSnap = e.target.checked; };
    const pmd = $('#pmd'); if (pmd) pmd.onclick = e => { const b = e.target.closest('button'); if (b) { polyMode = b.dataset.k; polyDraw = null; opts(); ask(); } };
    const pkm = $('#pkm'); if (pkm) pkm.onclick = e => { const b = e.target.closest('button'); if (b) { parkMode = b.dataset.k; polyDraw = null; opts(); ask(); } };
    const pkpre = $('#pkpre'); if (pkpre) pkpre.onchange = e => { parkPreset = e.target.value; const pt = VMStreets.PARK_TYPES[parkPreset]; if (pt && pt.defaultSize) { parkSize = pt.defaultSize; opts(); } };
    const pksz = $('#pksz'); if (pksz) pksz.onchange = e => { parkSize = e.target.value; };
    const pkrot = $('#pkrot'); if (pkrot) pkrot.onchange = e => { parkRot = e.target.value; };
    const pksty = $('#pksty'); if (pksty) pksty.onchange = e => { parkStyle = e.target.value; };
    const bm2 = $('#bm2'); if (bm2) bm2.onclick = e => { const b = e.target.closest('button'); if (b) { bldMode = b.dataset.k; polyDraw = null; opts(); ask(); } };
    const btyp = $('#btyp'); if (btyp) btyp.onchange = e => { bldType = e.target.value; };
    const bsz2 = $('#bsz2'); if (bsz2) bsz2.onchange = e => { bldSize = e.target.value; };
    const brot = $('#brot'); if (brot) brot.onchange = e => { bldRot = e.target.value; };
    const dsty = $('#dsty'); if (dsty) dsty.onchange = e => { distStyle = e.target.value; };
    const ityp = $('#ityp'); if (ityp) ityp.onchange = e => { infraType = e.target.value; };
    const irot = $('#irot'); if (irot) irot.onchange = e => { infraRot = e.target.value; };
    const cmd = $('#cmd'); if (cmd) cmd.onclick = e => { const b = e.target.closest('button'); if (b) { cityMode = b.dataset.k; opts(); } };
    const ck = $('#ck'); if (ck) ck.onchange = e => { cityKind = e.target.value; };
    const cst = $('#cst'); if (cst) cst.onchange = e => { cityStyle = e.target.value; };
    const ls = $('#ls'); if (ls) ls.onclick = e => { const b = e.target.closest('button'); if (b) { labelStyle = b.dataset.k; opts(); } };
  }

  /* ---------- scoped masks for generators ---------- */
  /* "Active province only" with no province chosen must not turn into "everywhere" */
  const scopeOk = () => genOpts.scope !== 'prov' || activeProv ? true : (toast('Choose a province first (Provinces tab), or pick another area'), false);
  function getScopes() {
    if (genOpts.scope === 'whole') return { scopeHalf: null, scopeFull: null, regionHalf: null };
    const scopeFull = new Uint8Array(N), scopeHalf = new Uint8Array(EN);
    let regionHalf = null;
    if (genOpts.scope === 'main' || genOpts.scope === 'harper') {
      /* one landmass: its land, plus (regionHalf) the sea around it, so its climate run leaves the other one's sea alone */
      const har = genOpts.scope === 'harper';
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (land[i] && inH(x, y) === har) scopeFull[i] = 1; }
      regionHalf = new Uint8Array(EN);
      for (let y = 0; y < EH; y++) for (let x = 0; x < EW; x++) if (inH(x * 2, y * 2) === har) regionHalf[y * EW + x] = 1;
    } else if (genOpts.scope === 'unpainted') {
      for (let i = 0; i < N; i++) if (land[i] && terr[i] === 0) scopeFull[i] = 1;
    } else if (genOpts.scope === 'prov' && activeProv) {
      for (let i = 0; i < N; i++) if (land[i] && prov[i] === activeProv) scopeFull[i] = 1;
    } else return { scopeHalf: null, scopeFull: null, regionHalf: null };
    for (let y = 0; y < EH; y++) for (let x = 0; x < EW; x++) if (scopeFull[(y * 2) * W + (x * 2)]) scopeHalf[y * EW + x] = 1;
    return { scopeHalf, scopeFull, regionHalf };
  }

  /* ---------- UI: panel ---------- */
  function setTab(t) {
    const was = showProv(); tab = t; if (showProv() !== was) ask();
    if (t === 'prov' || t === 'terr') layer = t;
    document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.t === t));
    panel(); opts();
  }
  $('#tabs').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    setTab(b.dataset.t);
    if (!PAINT.includes(tool) && (b.dataset.t === 'prov' || b.dataset.t === 'terr')) setTool('brush');
  };
  const area = km => `${fmt(km)} km²`;
  function catRow(o, on, meta, extra) {
    return `<li class="it${on ? ' on' : ''}" data-id="${o.id}"><input type="color" value="${esc(o.color)}" aria-label="Colour"><input class="nm" value="${esc(o.name)}" aria-label="Name"><span class="meta" data-m="${o.id}">${meta}</span><button class="x" data-del="${o.id}" aria-label="Delete">×</button>${extra || ''}</li>`;
  }
  function terrRow(o, on, meta, extra) {
    if (!STARTER_IDS.has(o.id)) return catRow(o, on, meta, extra);
    const ki = KIND[o.tex] || 0, th = geoTex && geoTex.thumb(ki), bi = geoTex && geoTex.biomeInfo(ki);
    const sw = th ? `<img class="tthumb" src="${th}" alt="">` : `<span class="dot" style="background:${esc(o.color)};border-radius:6px;width:28px;height:28px;display:inline-block"></span>`;
    const sub = on && bi ? `<div class="more" style="padding:4px 2px 2px"><div style="font-size:12px;color:var(--muted)">Real satellite: <b>${esc(bi.loc)}</b></div><div class="row2" style="margin:2px 0"><button class="btn" data-quick="brush" style="min-height:30px;padding:0 9px;font-size:12.5px">Paint</button><button class="btn" data-quick="lasso" style="min-height:30px;padding:0 9px;font-size:12.5px">Shape</button><button class="btn" data-swap="${ki}" style="min-height:30px;padding:0 9px;font-size:12.5px" title="Swap this biome with live satellite imagery from any real Earth coordinates">Live Earth…</button></div></div>` : '';
    return `<li class="it${on ? ' on' : ''}" data-id="${o.id}" style="grid-template-columns:28px minmax(0,1fr) auto">${sw}<span class="nm" style="display:flex;align-items:center;padding:0 4px;cursor:pointer">${esc(o.name)}</span><span class="meta" data-m="${o.id}">${meta}</span>${sub}</li>`;
  }
  function panel() {
    const p = $('#pane'); let h = '';
    const E = S.env || defaultEnv();
    if (tab === 'prov') {
      h = `<p class="note">Choose a province, paint freely with <b>Brush (B)</b>, outline with <b>Shape (L)</b>, or use <b>Smart Fill (F)</b>.</p><div class="row2"><button class="btn pri" id="addP">+ Add province</button></div>`;
      h += S.provinces.length ? `<ul class="list" id="cl">${S.provinces.map(o => {
        const st = stat.p[o.id] || {km:0};
        return catRow(o, o.id === activeProv, `${area(st.km)} · ${(st.km / TOTAL * 100).toFixed(1)}%`, o.id === openProv ? `<div class="more"><label class="f">Capital<input data-f="capital" value="${esc(o.capital)}"></label><label class="f">Population<input data-f="population" inputmode="numeric" value="${esc(o.population)}"></label><label class="f">Notes<textarea data-f="notes">${esc(o.notes)}</textarea></label></div>` : '');
      }).join('')}</ul>` : `<div class="empty">No provinces yet. Add one, then draw it onto the map.</div>`;
      h += `<div class="sum" id="psum"></div>`;
    } else if (tab === 'terr') {
      const rf = geoTex ? geoTex.readyFlags() : {};
      const tiers = [['Macro',rf.macro],['SRTM DEM',rf.dem],['Meso',rf.meso],['Micro',rf.micro]].map(([n,ok]) => `<span style="opacity:${ok?1:.45}">${ok?'✓':'…'} ${n}</span>`).join(' · ');
      h = `<div class="card"><b>Real-World Satellite &amp; DEM Geography</b><div style="font-size:12px;color:var(--muted)">${tiers}</div><div class="row2" style="margin:2px 0"><button class="btn pri" id="qBrush" style="min-height:34px;flex:1">Brush (B)</button><button class="btn" id="qShape" style="min-height:34px;flex:1">Shape (L)</button><button class="btn" id="qStamp" style="min-height:34px;flex:1">Earth Stamp (X)</button></div><label class="f">Biome edge softness: <span id="softV">${E.softness.toFixed(2)}</span><input type="range" id="soft" min="0" max="3" step="0.05" value="${E.softness}"></label><button class="btn" id="softAll">Soften All Biome Edges</button><label class="f">Data overlay<select id="ovSel">${[['0','None'],['1','Elevation'],['2','Moisture / Rainfall'],['3','Intra-biome Variance'],['4','Temperature Map'],['5','Snowfall / Snowpack']].map(([v,n])=>`<option value="${v}" ${+v===V.overlay?'selected':''}>${n}</option>`).join('')}</select></label></div>`;
      h += `<div class="row2"><button class="btn" id="addT">+ Add custom terrain</button></div><ul class="list" id="cl">${S.terrains.map(o => terrRow(o, o.id === activeTerr, area(stat.t[o.id] || 0), (o.id === activeTerr && !STARTER_IDS.has(o.id)) ? `<div class="more"><label class="f">Real Earth texture<select data-f="tex">${SURF_OPTS.map(([v,n])=>`<option value="${v}" ${v===o.tex?'selected':''}>${n}</option>`).join('')}</select></label><div class="row2" style="margin:2px 0;align-items:center"><label class="f" style="flex:1">Tint tone<input type="color" data-f="color2" value="${esc(o.color2||DEFAULT_C2[o.tex]||o.color)}" style="width:100%;height:32px"></label><label class="f" style="flex:2">Variance amount<input type="range" data-f="variance" min="0" max="1" step="0.05" value="${o.variance??0.45}"></label></div></div>` : '')).join('')}</ul><div class="sum" id="tsum"></div>`;
    } else if (tab === 'gen') {
      h = `<div class="card"><b>Quick Start: 1-Click Island Base</b><label class="f">Preset<select id="gPreset">${Object.entries(VMGen.BASE_PRESETS).filter(([k,v]) => !v.scope || HX > 0).map(([k,v])=>`<option value="${k}" ${k===genOpts.preset?'selected':''}>${v.label}</option>`).join('')}</select></label>${PEAKS ? `<label class="ck"><input type="checkbox" id="gPeaks" ${genOpts.usePeaks?'checked':''}> Keep ${esc(NAME)}’s traced mountain ranges</label>` : ''}<button class="btn pri" id="gAll">Build Full Realistic Base</button><label class="f">Generation scope<select id="gScope">${[['whole', HX > 0 ? 'Both landmasses' : 'Whole island'], ...(HX > 0 ? [['main','Vennsa mainland only'],['harper','Harper Island only']] : []),['unpainted','Unpainted land only'],['prov','Active province only']].map(([k,n])=>`<option value="${k}" ${k===genOpts.scope?'selected':''}>${n}</option>`).join('')}</select></label></div>`;
      h += `<div class="card"><b>1. Topology &amp; Erosion</b><label class="f">Seed<input type="number" id="gSeed" value="${genOpts.seed}"></label><label class="f">Topology style<select id="gTopo">${TOPO_STYLES.map(([k,n])=>`<option value="${k}" ${k===genOpts.topo?'selected':''}>${n}</option>`).join('')}</select></label><label class="f">Mountain height: <span id="gMscV">${genOpts.mScale.toFixed(2)}</span><input type="range" id="gMsc" min="0.3" max="2" step="0.05" value="${genOpts.mScale}"></label><label class="f">Jaggedness: <span id="gJagV">${genOpts.jag.toFixed(2)}</span><input type="range" id="gJag" min="0.4" max="2" step="0.05" value="${genOpts.jag}"></label><div class="row2"><button class="btn pri" id="gRel">Generate Relief</button><button class="btn" id="gErode">Hydraulic Erosion</button><button class="btn" id="gTherm">Thermal Erosion</button></div></div>`;
      h += `<div class="card"><b>2. Wind, Climate, Temperature &amp; Snowfall</b><label class="f">Wind direction: <span id="gWindV">${E.wind}°</span><input type="range" id="gWind" min="0" max="360" step="5" value="${E.wind}"></label><label class="f">Raininess: <span id="gRainV">${E.rain.toFixed(2)}</span><input type="range" id="gRain" min="0.3" max="2" step="0.05" value="${E.rain}"></label><label class="f">Rain shadow: <span id="gShadV">${E.shadow.toFixed(2)}</span><input type="range" id="gShad" min="0.2" max="2" step="0.05" value="${E.shadow}"></label><label class="f">Base temperature: <span id="gTempV">${(E.baseTemp??11)}°C</span><input type="range" id="gTemp" min="-12" max="28" step="1" value="${E.baseTemp??11}"></label><label class="f">North–South gradient: <span id="gLatV">${(E.latGrad??14)}°C</span><input type="range" id="gLat" min="0" max="30" step="1" value="${E.latGrad??14}"></label><label class="f">Snowfall / Winter: <span id="gSnowV">${Math.round((E.snowSeason??0.35)*100)}%</span><input type="range" id="gSnow" min="0" max="1" step="0.05" value="${E.snowSeason??0.35}"></label><label class="ck"><input type="checkbox" id="gPresU" ${genOpts.preserveUrban?'checked':''}> Preserve existing cities</label><div class="row2"><button class="btn" id="gClim">Simulate Climate &amp; Snow</button><button class="btn pri" id="gBio">Auto-Paint Biomes</button></div></div>`;
      h += `<div class="card"><b>3. Hydrology Rivers</b><label class="f">Min watershed flow: <span id="gFlowV">${genOpts.minFlow}</span><input type="range" id="gFlow" min="60" max="450" step="10" value="${genOpts.minFlow}"></label><label class="f">Meander: <span id="gMeanV">${genOpts.meander.toFixed(2)}</span><input type="range" id="gMean" min="0" max="1" step="0.05" value="${genOpts.meander}"></label><div class="row2"><button class="btn pri" id="gRiv">Generate Rivers</button></div></div>`;
      if (genOpts.cityTarget !== 'click' && !S.cities.some(c => c.id === genOpts.cityTarget)) {
        genOpts.cityTarget = S.cities.length ? S.cities[0].id : 'click';
        const tgt0 = S.cities[0];
        if (tgt0 && tgt0.cfg) Object.assign(genOpts, tgt0.cfg);
      }
      h += `<div class="card"><b>4. Cities, Districts &amp; Infrastructure</b>
        <label class="f">Target city<select id="gCtgt">${S.cities.map(c=>`<option value="${c.id}" ${c.id===genOpts.cityTarget?'selected':''}>${esc(c.name)}</option>`).join('')}<option value="click" ${genOpts.cityTarget==='click'?'selected':''}>Click map to place new…</option></select></label>
        ${(() => { const tc = S.cities.find(c => c.id === genOpts.cityTarget), pf = tc && VMStreets.cityProfile(tc.name); return pf ? `<div class="hint" style="background:#eef5ff;border:1px solid #c9dcf5;border-radius:8px;padding:8px;margin:6px 0;font-size:12px;line-height:1.4"><b>From your notes:</b> ${esc(pf.summary)}</div><label class="ck"><input type="checkbox" id="gNotes" ${genOpts.useNotes?'checked':''}> Build ${esc(tc.name)} as described in the Scrapbook</label>` : ''; })()}
        <label class="f">City preset<select id="gCpre">${Object.entries(VMStreets.CITY_PRESETS).map(([k,v])=>`<option value="${k}" ${k===genOpts.cityPreset?'selected':''}>${v.label}</option>`).join('')}</select></label>
        <div class="row2" style="margin:0;align-items:flex-end"><label class="f" style="flex:2">City seed<input type="number" id="gCseed" value="${genOpts.citySeed}"></label><button class="btn" id="gCseedRnd" type="button" style="flex:1;height:32px">🎲 Random</button></div>
        <label class="ck"><input type="checkbox" id="gAutoSeed" ${genOpts.autoCitySeed?'checked':''}> New random seed on each Generate</label>
        <div class="row2" style="margin:0"><label class="f" style="flex:1">City size<select id="gCsiz">${[['hamlet','Hamlet'],['town','Town'],['small','Small City'],['city','Major City'],['metro','Metropolis'],['megacity','Megacity']].map(([k,n])=>`<option value="${k}" ${k===genOpts.citySize?'selected':''}>${n}</option>`).join('')}</select></label>
        <label class="f" style="flex:1">Street detail<select id="gCdet"><option value="full" ${genOpts.cityDetail==='full'?'selected':''}>Full + Buildings</option><option value="major" ${genOpts.cityDetail==='major'?'selected':''}>Arterials only</option></select></label></div>
        <label class="f">Footprint irregularity: <span id="gIrrV">${Math.round(genOpts.irregularity*100)}%</span><input type="range" id="gIrr" min="0" max="1" step="0.05" value="${genOpts.irregularity}"></label>
        <label class="f">Grid imperfection / breaks: <span id="gImpV">${Math.round(genOpts.imperfection*100)}%</span><input type="range" id="gImp" min="0" max="1" step="0.05" value="${genOpts.imperfection}"></label>
        <label class="f">Core density: <span id="gDenV">${Math.round(genOpts.density*100)}%</span><input type="range" id="gDen" min="0.2" max="1" step="0.05" value="${genOpts.density}"></label>
        <label class="f">Suburban sprawl: <span id="gSprV">${Math.round(genOpts.sprawl*100)}%</span><input type="range" id="gSpr" min="0" max="1" step="0.05" value="${genOpts.sprawl}"></label>
        <label class="f">Parks &amp; greenery: <span id="gGrnV">${Math.round(genOpts.greenery*100)}%</span><input type="range" id="gGrn" min="0" max="1" step="0.05" value="${genOpts.greenery}"></label>
        <label class="f">Historic quarter: <span id="gHisV">${Math.round(genOpts.historic*100)}%</span><input type="range" id="gHis" min="0" max="1" step="0.05" value="${genOpts.historic}"></label>
        <label class="f">Industrial / port share: <span id="gIndV">${Math.round(genOpts.industrial*100)}%</span><input type="range" id="gInd" min="0" max="1" step="0.05" value="${genOpts.industrial}"></label>
        <label class="f">City scale multiplier: <span id="gSszV">${genOpts.sizeScale.toFixed(2)}×</span><input type="range" id="gSsz" min="0.5" max="2" step="0.05" value="${genOpts.sizeScale}"></label>
        <label class="ck"><input type="checkbox" id="gPTerr" ${genOpts.paintCityTerr?'checked':''}> Paint irregular urban terrain</label>
        <label class="ck"><input type="checkbox" id="gStat" ${genOpts.includeStation?'checked':''}> Train station &amp; rail yard</label>
        <label class="ck"><input type="checkbox" id="gMetr" ${genOpts.includeMetro?'checked':''}> Urban metro / light rail</label>
        <label class="ck"><input type="checkbox" id="gPiers" ${genOpts.includePiers?'checked':''}> Port / marina (if coastal)</label>
        <label class="ck"><input type="checkbox" id="gAir" ${genOpts.includeAirport?'checked':''}> Airport complex</label>
        <label class="ck"><input type="checkbox" id="gKeepA" ${genOpts.keepAnchors?'checked':''}> Keep stations, ports &amp; landmarks where they are (drag them to move)</label>
        <div class="row2"><button class="btn pri" id="gCityGo">Generate / Regenerate City</button><button class="btn warn" id="gCityClr">Clear City</button></div>
        <div class="row2"><button class="btn" id="gNetH">Highways</button><button class="btn" id="gNetR">Mainline Rail</button><button class="btn" id="gNetHsr">High-Speed Rail</button><button class="btn" id="gNetF">Ferry Routes</button></div>
        <div class="row2"><button class="btn" id="gSug">Suggest Settlements</button></div></div>`;
    } else if (tab === 'feat') {
      const it = findSel();
      if (it) {
        const [t, o] = it;
        h += `<div class="card"><b>${t==='city'?'Selected place':t==='label'?'Selected label':t==='road'?'Selected road':t==='park'?(VMStreets.BUILDING_TYPES[o.kind]?'Selected building':'Selected park/feature'):t==='district'?'Selected district':t==='infra'?'Selected infrastructure':'Selected river'}</b>`;
        if (t === 'city') {
          genOpts.cityTarget = o.id;
          const cPre = (o.cfg && o.cfg.cityPreset) || genOpts.cityPreset;
          const cSiz = (o.cfg && o.cfg.citySize) || genOpts.citySize;
          h += `<label class="f">Name<input id="sn" value="${esc(o.name)}"></label><label class="f">Type<select id="sk">${Object.entries(CK).map(([k,v])=>`<option value="${k}" ${k===o.kind?'selected':''}>${v[0]}</option>`).join('')}</select></label><label class="f">City preset<select id="cPreSel">${Object.entries(VMStreets.CITY_PRESETS).map(([k,v])=>`<option value="${k}" ${k===cPre?'selected':''}>${v.label}</option>`).join('')}</select></label><div class="row2" style="margin:0"><label class="f" style="flex:1">Urban style<select id="scsSel">${CITY_STYLES.map(([k,n])=>`<option value="${k}" ${k===(o.style||'grid')?'selected':''}>${n}</option>`).join('')}</select></label><label class="f" style="flex:1">Size<select id="cSizSel">${[['hamlet','Hamlet'],['town','Town'],['small','Small City'],['city','Major City'],['metro','Metropolis'],['megacity','Megacity']].map(([k,n])=>`<option value="${k}" ${k===cSiz?'selected':''}>${n}</option>`).join('')}</select></label></div><label class="f">Notes<textarea id="so">${esc(o.notes)}</textarea></label><div class="note" style="margin:0">${geo(o.x, o.y)}</div><div class="row2"><button class="btn pri" id="growHere">Regenerate City</button><button class="btn" id="tuneCity">Tune in Generator</button><button class="btn" id="unlockBld">${o.bakedBuildings?'Re-lock Buildings':'Edit Buildings'}</button><button class="btn" id="addAir">+ Airport</button><button class="btn" id="addStn">+ Train Station</button><button class="btn" id="addPrt">+ Port</button><button class="btn warn" id="clrHere">Clear City</button></div>`;
        }
        if (t === 'infra') h += `<label class="f">Name<input id="sn" value="${esc(o.name)}"></label><label class="f">Type<select id="isk">${Object.entries(VMStreets.INFRA_TYPES).map(([k,v])=>`<option value="${k}" ${k===o.kind?'selected':''}>${v.label}</option>`).join('')}</select></label>${o.code!==undefined?`<label class="f">Code<input id="icd" value="${esc(o.code||'')}"></label>`:''}<div class="note" style="margin:0">${geo(o.x, o.y)}</div>`;
        if (t === 'label') h += `<label class="f">Text<input id="sn" value="${esc(o.text)}"></label><label class="f">Style<select id="sk">${Object.entries(LS).map(([k,v])=>`<option value="${k}" ${k===o.style?'selected':''}>${v}</option>`).join('')}</select></label><label class="f">Size<input id="sz" type="range" min="8" max="44" value="${o.size}"></label>`;
        if (t === 'line') h += `<label class="f">Name<input id="sn" value="${esc(o.name)}"></label><label class="f">Width at mouth: <span id="szv">${fmt(o.width * KMM * 1000)} m</span><input id="sz" type="range" min="0.15" max="4" step="0.05" value="${o.width}"></label><div class="note" style="margin:0">Length about ${fmt(lineKm(o))} km</div>${selVi>0&&selVi<o.pts.length-1?`<button class="btn" id="splitBtn">Split river at vertex #${selVi}</button>`:''}`;
        if (t === 'road') h += `<label class="f">Name<input id="sn" value="${esc(o.name)}"></label><label class="f">Shield (e.g. V-1)<input id="rsh" value="${esc(o.shield||'')}"></label><label class="f">Class<select id="sk">${Object.entries(VMStreets.ROAD_CLASSES).map(([k,v])=>`<option value="${k}" ${k===o.kind?'selected':''}>${v.label}</option>`).join('')}</select></label><div class="note" style="margin:0">Length about ${fmt(lineKm(o))} km</div>${selVi>0&&selVi<o.pts.length-1?`<button class="btn" id="splitBtn">Split road at vertex #${selVi}</button>`:''}`;
        if (t === 'park') {
          const allKinds = { ...VMStreets.PARK_STYLES, ...VMStreets.BUILDING_TYPES };
          if (o.kind && !allKinds[o.kind]) allKinds[o.kind] = { label: o.kind };
          const rgbHex = c => '#' + c.map(v => Math.max(0, Math.min(255, Math.round(v * 255))).toString(16).padStart(2, '0')).join('');
          const curCol = o.color ? rgbHex(o.color) : '#5fa878';
          h += `<label class="f">Name<input id="sn" value="${esc(o.name||'Park')}"></label><label class="f">Type<select id="pkKind">${Object.entries(allKinds).map(([k,v])=>`<option value="${k}" ${k===(o.kind||'park')?'selected':''}>${v.label}</option>`).join('')}</select></label><label class="f">Colour<input type="color" id="pkCol" value="${curCol}"></label>`;
        }
        if (t === 'district') h += `<label class="f">Name<input id="sn" value="${esc(o.name||'District')}"></label><label class="f">Zone<select id="dSt">${Object.entries(VMStreets.DISTRICT_ZONES).map(([k,v])=>`<option value="${k}" ${k===(o.zone||o.style||'midrise')?'selected':''}>${v.label}</option>`).join('')}</select></label>`;
        h += `<div class="row2" style="margin:0"><button class="btn warn" id="sdel">Delete</button><button class="btn" id="sdone">Done</button></div></div>`;
      }
      h += `<h3>Cities &amp; places</h3>`;
      h += S.cities.length ? `<ul class="list">${S.cities.map(c => `<li class="it${sel && sel.id === c.id ? ' on' : ''}" data-sel="city:${c.id}" style="grid-template-columns:22px minmax(0,1fr) auto"><span class="dot" style="background:${c.kind==='capital'?'#d1495b':c.kind==='port'?'#2f6f9a':c.kind==='base'?'#3d6b4f':'#1d2b36'}"></span><span>${esc(c.name)}</span><span class="meta">${CK[c.kind]?CK[c.kind][0]:''}</span></li>`).join('')}</ul>` : '<div class="empty">No places yet.</div>';
      const q = QUICK.filter(([n]) => !S.cities.some(c => c.name.toLowerCase() === n.toLowerCase()));
      if (q.length) h += `<h3>From your notes</h3>` + q.map(([n,kd,hint]) => `<div class="qk"><span>${esc(n)}<small>${esc(hint)}</small></span><button class="btn" data-place="${esc(n)}" data-kind="${kd}">Place</button></div>`).join('');
      h += `<h3>Roads &amp; Streets (${S.roads.length})</h3>`;
      if (S.roads.length) {
        h += `<ul class="list" style="max-height:160px;overflow:auto">${S.roads.slice(0, 60).map(r => `<li class="it${sel && sel.id === r.id ? ' on' : ''}" data-sel="road:${r.id}" style="grid-template-columns:22px minmax(0,1fr) auto"><span class="dot" style="background:${r.kind==='highway'?'#f59d56':r.kind==='arterial'?'#ffd97d':r.kind==='rail'?'#5a646e':'#ccc'};border-radius:3px"></span><span>${esc(r.shield ? `[${r.shield}] ${r.name}` : r.name || r.kind)}</span><span class="meta">${r.kind}</span></li>`).join('')}</ul>`;
      } else h += '<div class="empty">Use Street/Road (K) or Generate tab.</div>';
      h += `<h3>Parks, Piers &amp; Districts (${S.parks.length + (S.districts||[]).length})</h3>`;
      if (S.parks.length || (S.districts||[]).length) {
        h += `<ul class="list" style="max-height:130px;overflow:auto">${S.parks.slice(0, 30).map(pk => `<li class="it${sel && sel.id === pk.id ? ' on' : ''}" data-sel="park:${pk.id}" style="grid-template-columns:22px minmax(0,1fr) auto"><span class="dot" style="background:#5fa878;border-radius:3px"></span><span>${esc(pk.name||'Park')}</span><span class="meta">${pk.kind||'park'}</span></li>`).join('')}${(S.districts||[]).map(d => `<li class="it${sel && sel.id === d.id ? ' on' : ''}" data-sel="district:${d.id}" style="grid-template-columns:22px minmax(0,1fr) auto"><span class="dot" style="background:#9c6ade;border-radius:3px"></span><span>${esc(d.name||'District')}</span><span class="meta">${d.style}</span></li>`).join('')}</ul>`;
      } else h += '<div class="empty">Use Zone tool (P) to draw parks or urban style districts.</div>';
      h += `<h3>Infrastructure (${(S.infra||[]).length})</h3>`;
      if ((S.infra||[]).length) {
        h += `<ul class="list" style="max-height:140px;overflow:auto">${S.infra.slice(0, 60).map(f => `<li class="it${sel && sel.id === f.id ? ' on' : ''}" data-sel="infra:${f.id}" style="grid-template-columns:22px minmax(0,1fr) auto"><span class="dot" style="background:#2563eb;border-radius:3px"></span><span>${esc(f.name)}</span><span class="meta">${(VMStreets.INFRA_TYPES[f.kind]||{}).cat||f.kind}</span></li>`).join('')}</ul>`;
      } else h += '<div class="empty">Use Zone &amp; Infra tool (P) to place airports, stations, or ports.</div>';
      h += `<h3>Rivers</h3>` + (S.lines.length ? `<ul class="list">${S.lines.map(l => `<li class="it${sel && sel.id === l.id ? ' on' : ''}" data-sel="line:${l.id}" style="grid-template-columns:22px minmax(0,1fr) auto"><span class="dot" style="background:#3b86c6;border-radius:3px"></span><span>${esc(l.name)}</span><span class="meta">${fmt(lineKm(l))} km</span></li>`).join('')}</ul>` : '<div class="empty">No rivers yet.</div>');
      h += `<h3>Labels</h3>` + (S.labels.length ? `<ul class="list">${S.labels.map(l => `<li class="it${sel && sel.id === l.id ? ' on' : ''}" data-sel="label:${l.id}" style="grid-template-columns:22px minmax(0,1fr) auto"><span style="font-weight:700">T</span><span>${esc(l.text)}</span><span class="meta">${LS[l.style]}</span></li>`).join('')}</ul>` : '<div class="empty">No labels yet.</div>');
    } else {
      h = `<h3>Map style</h3><div class="row2">${[['sat','Satellite'],['map','Map'],['hybrid','Hybrid'],['topo','Topo'],['pol','Political']].map(([m,n])=>`<button class="btn${V.mode===m?' pri':''}" data-mode="${m}">${n}</button>`).join('')}</div>`;
      h += [['terrain','Terrain'],['roads','Streets & roads'],['rail','Rail & transit lines'],['buildings','Building footprints'],['infra','Infrastructure icons'],['districtLabels','District labels'],['coastStroke','Vector coastline (Map/Topo)'],['lines','Rivers'],['provFill','Province colours'],['borders','Province borders'],['provLabels','Province names'],['cities','Cities & places'],['labels','Labels']].map(([k,n]) => `<label class="ck"><input type="checkbox" data-v="${k}" ${V[k] ? 'checked' : ''}> ${n}</label>`).join('');
      h += `<label class="f" style="margin-top:6px">Province colour strength<input type="range" id="alpha" min="0.15" max="1" step="0.05" value="${V.alpha}"></label>`;
      h += `<h3>Lighting, Relief &amp; Scale</h3><div class="card"><label class="f">Scale bar multiplier: <span id="sWscV">${(E.worldScale||1).toFixed(2)}×</span><input type="range" id="sWsc" min="0.5" max="3" step="0.05" value="${E.worldScale||1}"></label><label class="f">Sun direction: <span id="sAzV">${E.sunAz}°</span><input type="range" id="sAz" min="0" max="360" step="5" value="${E.sunAz}"></label><label class="f">Sun altitude: <span id="sAltV">${E.sunAlt}°</span><input type="range" id="sAlt" min="12" max="85" step="1" value="${E.sunAlt}"></label><label class="f">Relief height: <span id="sRelV">${E.relief.toFixed(2)}</span><input type="range" id="sRel" min="0.2" max="2.5" step="0.05" value="${E.relief}"></label><label class="f">Coastline detail: <span id="sCstV">${E.coastRough.toFixed(2)}</span><input type="range" id="sCst" min="0" max="0.8" step="0.02" value="${E.coastRough}"></label><label class="ck"><input type="checkbox" id="sCnt" ${E.contours?'checked':''}> Elevation contour lines</label></div>`;
      h += `<h3>Save &amp; share</h3><label class="f">Title on exported image<input id="ttl" value="${esc(S.title)}"></label><div class="row2"><button class="btn pri" id="expP">Download image (.png)</button><button class="btn" id="expJ">Download map file</button></div><div class="row2"><button class="btn" id="expSvg">Coastline .svg</button><button class="btn" id="expGeo">Coastline .geojson</button></div><div class="row2"><button class="btn" id="imp">Open a map file…</button><button class="btn" id="paste">Paste map data</button></div><div id="io"></div>`;
      h += `<h3>Start over</h3><div class="row2"><button class="btn warn" id="clrP">Clear provinces</button><button class="btn warn" id="clrT">Clear terrain</button><button class="btn warn" id="clrUrb">Clear urban splodges</button><button class="btn warn" id="clrR">Clear roads</button><button class="btn warn" id="clrE">Reset elevation/climate</button><button class="btn warn" id="rstCst">Reset coastline</button></div>`;
    }
    p.innerHTML = h; statsUI(); bindPanel();
  }
  function statsUI() {
    if (tab === 'prov') {
      for (const o of S.provinces) { const e = document.querySelector(`[data-m="${o.id}"]`), st = stat.p[o.id] || {km:0}; if (e) e.textContent = `${area(st.km)} · ${(st.km / TOTAL * 100).toFixed(1)}%`; }
      const s = $('#psum'); if (s) { const pct = stat.assigned / TOTAL * 100, pop = S.provinces.reduce((a,o) => a + (+String(o.population || '').replace(/[^\d.]/g, '') || 0), 0); s.innerHTML = `${pct.toFixed(1)}% of ${NAME} assigned · ${fmt(TOTAL - stat.assigned)} km² left${pop ? ` · population entered: ${fmt(pop)}` : ''}<div class="bar"><i style="width:${Math.min(100, pct)}%"></i></div>`; }
    }
    if (tab === 'terr') {
      for (const o of S.terrains) { const e = document.querySelector(`[data-m="${o.id}"]`); if (e) e.textContent = area(stat.t[o.id] || 0); }
      const s = $('#tsum'); if (s) s.textContent = `${fmt(stat.unpainted || 0)} km² not painted yet`;
    }
  }
  let focusBefore = null;
  function paintCityFootprint(districts, cx, cy, radius, seed, fringe) {
    const byTex = {}; for (const t of S.terrains) if (!byTex[t.tex]) byTex[t.tex] = t.id;
    const idDown = byTex.downtown || byTex.urban, idUrb = byTex.urban || byTex.downtown, idSub = byTex.suburbs || byTex.urban;
    if (!idDown) return;
    const hasFringe = VMStreets.validFringe(fringe);
    const pad = Math.max(radius * 1.6, hasFringe ? VMStreets.cityReach({ radius, fringe }) : 0) + 3;
    const x0 = Math.max(0, Math.floor(cx - pad)), x1 = Math.min(W - 1, Math.ceil(cx + pad));
    const y0 = Math.max(0, Math.floor(cy - pad)), y1 = Math.min(H - 1, Math.ceil(cy + pad));
    const fillZone = (pts, tid, feather) => {
      if (!pts || pts.length < 3) return;
      let pa = H, pb = 0; for (const p of pts) { pa = Math.min(pa, p[1]); pb = Math.max(pb, p[1]); }
      for (let y = Math.max(y0, Math.floor(pa)); y <= Math.min(y1, Math.ceil(pb)); y++) {
        const yc = y + .5, xs = [];
        for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xa,ya] = pts[j], [xb,yb] = pts[i]; if ((ya <= yc) !== (yb <= yc)) xs.push(xa + (yc - ya) / (yb - ya) * (xb - xa)); }
        xs.sort((m,n) => m - n);
        for (let q = 0; q + 1 < xs.length; q += 2) {
          const xa = Math.max(x0, Math.ceil(xs[q] - .5)), xb = Math.min(x1, Math.floor(xs[q + 1] - .5));
          for (let x = xa; x <= xb; x++) {
            const i = y * W + x; if (!land[i]) continue;
            terr[i] = tid;
            if (feather) blendL[i] = Math.max(blendL[i], 145);
          }
        }
      }
    };
    if (districts && districts.length) {
      for (const D of districts) {
        if (D.zone === 'airport') continue;
        const tid = (D.zone === 'cbd' || D.zone === 'historic' || D.zone === 'financial' || D.zone === 'highrise') ? idDown : (D.zone === 'residential' || D.zone === 'civic') ? idSub : idUrb;
        fillZone(D.pts, tid, false);
      }
      /* urban fringe: the district ground's outer ring builds it along the fringe streets themselves (see
         deriveBuildingsAndParks), so the terrain there stays countryside rather than a made-up street pattern */
    } else {
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
        const i = y * W + x; if (!land[i]) continue;
        const d = Math.hypot(x - cx, y - cy) / radius + Math.sin(x * .4 + y * .3 + seed) * 0.14;
        if (d < 0.35) terr[i] = idDown;
        else if (d < 0.72) terr[i] = idUrb;
        else if (d < 1.0) { terr[i] = idSub; blendL[i] = Math.max(blendL[i], 140); }
      }
    }
    relMark(x0, y0, x1, y1); raster(x0, y0, x1, y1);
  }
  function urbanTerrIds() {
    const ids = new Set();
    for (const t of S.terrains) if (t.tex === 'urban' || t.tex === 'downtown' || t.tex === 'suburbs') ids.add(t.id);
    return ids;
  }
  function clearUrbanInBox(x0, y0, x1, y1) {
    const uIds = urbanTerrIds();
    if (!uIds.size) return false;
    x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(W - 1, x1); y1 = Math.min(H - 1, y1);
    /* Find most common surrounding non-urban land terrain in a 4px border ring, fallback to Grass (1) */
    const counts = new Map();
    for (let y = Math.max(0, y0 - 4); y <= Math.min(H - 1, y1 + 4); y++) {
      for (let x = Math.max(0, x0 - 4); x <= Math.min(W - 1, x1 + 4); x++) {
        if (x >= x0 && x <= x1 && y >= y0 && y <= y1) continue;
        const i = y * W + x; if (!land[i]) continue;
        const tid = terr[i]; if (tid && !uIds.has(tid)) counts.set(tid, (counts.get(tid) || 0) + 1);
      }
    }
    let fillId = 1, bestC = 0;
    for (const [tid, c] of counts) if (c > bestC) { bestC = c; fillId = tid; }
    let changed = false;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
      const i = y * W + x;
      if (land[i] && uIds.has(terr[i])) { terr[i] = fillId; blendL[i] = 0; changed = true; }
    }
    if (changed) { relMark(x0, y0, x1, y1); raster(x0, y0, x1, y1); }
    return changed;
  }
  function clearCityStreets(cityId) {
    if (!cityId) return;
    const cityObj = S.cities.find(c => c.id === cityId);
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (const d of (S.districts || [])) {
      if (d.cityId !== cityId) continue;
      for (const p of d.pts || []) { x0 = Math.min(x0, Math.floor(p[0]) - 2); y0 = Math.min(y0, Math.floor(p[1]) - 2); x1 = Math.max(x1, Math.ceil(p[0]) + 2); y1 = Math.max(y1, Math.ceil(p[1]) + 2); }
    }
    if (cityObj) {
      const r = Math.ceil(Math.max((cityObj.radius || 8) * 1.65, VMStreets.cityReach(cityObj) + 1));
      delete cityObj.fringe;
      x0 = Math.min(x0, Math.floor(cityObj.x - r)); y0 = Math.min(y0, Math.floor(cityObj.y - r));
      x1 = Math.max(x1, Math.ceil(cityObj.x + r)); y1 = Math.max(y1, Math.ceil(cityObj.y + r));
    }
    if (x1 >= x0 && y1 >= y0) clearUrbanInBox(x0, y0, x1, y1);
    S.roads = S.roads.filter(r => r.cityId !== cityId);
    S.parks = S.parks.filter(p => p.cityId !== cityId);
    S.districts = (S.districts || []).filter(d => d.cityId !== cityId);
    S.infra = (S.infra || []).filter(f => f.cityId !== cityId);
  }
  function runGrowCity(cx, cy, name, style, size, detail, paintTerr, targetCity) {
    const before = snapBuf(), oldR = targetCity && targetCity.radius || 8;
    const oldReach = targetCity ? VMStreets.cityReach(targetCity) : 0;
    const cid = targetCity ? targetCity.id : ('c' + S.seq);
    if (genOpts.autoCitySeed) {
      genOpts.citySeed = Math.floor(1 + Math.random() * 999999);
      const csEl = $('#gCseed'); if (csEl) csEl.value = genOpts.citySeed;
    }
    /* a city described in the Scrapbook is built to its description (unless that is switched off) */
    const prof = genOpts.useNotes ? VMStreets.cityProfile(name) : null;
    if (prof && genOpts.profileFor !== cid) {
      Object.assign(genOpts, prof.cfg); genOpts.profileFor = cid;
      style = prof.cfg.cityStyle; size = prof.cfg.citySize;
    }
    /* Harper Island is drawn at a larger scale than the mainland: the same city needs more map cells there */
    const hScale = inH(cx, cy) && KMH > 0 ? KMM / KMH : 1;
    /* stations, ports and big landmarks already in the city (kept from the last build, or moved by hand) stay
       where they are, and the new layout is built around and connected to them */
    const anchors = {};
    if (targetCity && genOpts.keepAnchors) {
      for (const f of S.infra || []) {
        if (f.cityId !== cid || !f.group) continue;
        const a = {x:f.x, y:f.y, ang:f.ang};
        if (f.group.includes(':station:') && (f.kind === 'station_main' || !anchors.station)) anchors.station = a;
        else if (f.group.includes(':port:') && /port_major|ferry_term|marina/.test(f.kind)) anchors.port = anchors.port || a;
        else if (f.kind === 'ind_park') anchors.ind_park = a;
        else if (f.kind === 'stadium') anchors.stadium = a;
        else if (f.kind === 'mall') (anchors.mall = anchors.mall || []).push(a);
      }
    }
    if (targetCity) clearCityStreets(cid);
    const res = VMCity.generate({
      anchors,
      cx, cy, cityId: cid, preset: genOpts.cityPreset, style, size, detail, seed: genOpts.citySeed, paintTerrain: paintTerr,
      includePiers: genOpts.includePiers, includePort: genOpts.includePiers,
      includeStation: genOpts.includeStation, includeMetro: genOpts.includeMetro, includeAirport: genOpts.includeAirport,
      irregularity: genOpts.irregularity, imperfection: genOpts.imperfection, density: genOpts.density,
      sprawl: genOpts.sprawl, greenery: genOpts.greenery, historic: genOpts.historic, industrial: genOpts.industrial, sizeScale: genOpts.sizeScale * hScale,
      features: prof ? prof.features : null,
      windDeg: (S.env && S.env.wind) ?? 270,
      land, sdfBil:sdfFine, elevL, EW, EH, W, H, coastRough: (S.env && S.env.coastRough) || 0, existingRoads: S.roads, cityName: name || 'City',
      rivers: S.lines.filter(L => L.kind === 'river' && L.pts && L.pts.length > 1).map(L => { const c = riverCourses().find(q => q.id === L.id); return {...L, course: c && c.course}; }),
      otherCities: S.cities.filter(c => c.id !== cid)
    }, VMStreets);
    if (res.trims.length) { const cut = new Map(res.trims.map(t => [t.id, t.pts])); S.roads = S.roads.map(r => cut.has(r.id) ? {...r, pts:cut.get(r.id)} : r); } // highways now end where the city's own streets take over
    S.roads.push(...res.roads); S.parks.push(...res.parks);
    if (res.districts) { S.districts = S.districts || []; S.districts.push(...res.districts); }
    if (res.infra) { S.infra = S.infra || []; S.infra.push(...res.infra); }
    if (targetCity) {
      genOpts.cityTarget = targetCity.id;
      targetCity.style = style; targetCity.radius = res.radius;
      targetCity.bakedBuildings = false; delete targetCity.bakedR;
      targetCity.subCenters = res.subCenters || [];
      if (res.fringe) targetCity.fringe = res.fringe; else delete targetCity.fringe;
      targetCity.cfg = {
        cityPreset: genOpts.cityPreset, cityStyle: style, citySize: size, cityDetail: detail, citySeed: genOpts.citySeed,
        paintCityTerr: paintTerr, includePiers: genOpts.includePiers, includeStation: genOpts.includeStation,
        includeMetro: genOpts.includeMetro, includeAirport: genOpts.includeAirport,
        irregularity: genOpts.irregularity, imperfection: genOpts.imperfection, density: genOpts.density,
        sprawl: genOpts.sprawl, greenery: genOpts.greenery, historic: genOpts.historic, industrial: genOpts.industrial, sizeScale: genOpts.sizeScale
      };
    }
    if (paintTerr) paintCityFootprint(res.districts, cx, cy, res.radius, genOpts.seed, res.fringe);
    const newReach = res.fringe ? VMStreets.cityReach({ radius: res.radius, fringe: res.fringe }) : 0;
    markRoads(); pushFullBuf(before);
    toast(`Generated ${res.districts ? res.districts.length : 0} districts, ${res.roads.length} connected streets & ${res.infra ? res.infra.length : 0} landmarks`);
  }

  function bindPanel() {
    const p = $('#pane'), cats = tab === 'terr' ? 'terrains' : 'provinces';
    const cl = $('#cl');
    if (cl) {
      cl.onclick = e => {
        const li = e.target.closest('.it'); if (!li) return; const id = +li.dataset.id; const del = e.target.closest('[data-del]');
        if (del) { if (tab === 'terr' && STARTER_IDS.has(id)) return; if (!del.classList.contains('sure')) { del.classList.add('sure'); del.textContent = 'Delete?'; setTimeout(() => { if (del.isConnected) { del.classList.remove('sure'); del.textContent = '×'; } }, 3000); return; } removeCat(id); return; }
        const qk = e.target.closest('[data-quick]');
        if (qk) { activeTerr = id; setTool(qk.dataset.quick); return; }
        const sw = e.target.closest('[data-swap]');
        if (sw) {
          if (!geoTex) return;
          const ki = +sw.dataset.swap, bi = geoTex.biomeInfo(ki);
          const ans = prompt(`Replace "${bi ? bi.loc : 'biome'}" with live real-Earth satellite imagery.\nEnter "lat, lon" (e.g. 46.54, 7.98 Swiss Alps · 36.11, -112.11 Grand Canyon · 35.36, 138.73 Mt Fuji · -43.60, 170.14 NZ Alps):`, bi ? `${bi.lat}, ${bi.lon}` : '44.3, -110.6');
          if (!ans) return;
          const parts = ans.split(/[,\s]+/).map(Number).filter(Number.isFinite);
          if (parts.length < 2) return toast('Enter valid lat, lon numbers');
          toast('Pulling live multi-zoom Earth satellite tiles…');
          geoTex.replaceBiomeFromEarth(ki, parts[0], parts[1], 11).then(() => {
            if (bi) { bi.loc = `Live (${parts[0].toFixed(2)}, ${parts[1].toFixed(2)})`; bi.lat = parts[0]; bi.lon = parts[1]; }
            panel(); ask(); toast('Updated biome with live real-Earth imagery');
          }).catch(err => toast('Live Earth fetch failed: ' + err.message));
          return;
        }
        if (e.target.closest('input,textarea,select,.more')) return;
        if (tab === 'terr') activeTerr = id; else { activeProv = id; openProv = openProv === id ? 0 : id; }
        if (!PAINT.includes(tool)) setTool('brush'); panel(); opts();
      };
      cl.addEventListener('focusin', e => { if (e.target.matches('input,textarea,select')) { focusBefore = snap(); const li = e.target.closest('.it'); if (li) { const id = +li.dataset.id; if (tab === 'terr') activeTerr = id; else activeProv = id; opts(); } } });
      cl.addEventListener('input', e => {
        const li = e.target.closest('.it'); if (!li) return; const id = +li.dataset.id;
        if (tab === 'terr' && STARTER_IDS.has(id)) return;
        const o = S[cats].find(x => x.id === id); if (!o) return;
        if (e.target.type === 'color' && !e.target.dataset.f) { o.color = e.target.value; colors(); }
        else if (e.target.dataset.f === 'color2') { o.color2 = e.target.value; colors(); }
        else if (e.target.dataset.f === 'variance') { o.variance = +e.target.value; colors(); }
        else if (e.target.dataset.f === 'tex') { o.tex = e.target.value; colors(); relAll(); statsSoon(); }
        else if (e.target.classList.contains('nm')) o.name = e.target.value;
        else if (e.target.dataset.f) o[e.target.dataset.f] = e.target.value;
        ask(); opts(); if (e.target.dataset.f === 'population') statsUI();
      });
      cl.addEventListener('change', () => { if (focusBefore) { pushJson(focusBefore); focusBefore = snap(); } });
    }
    const qBrush = $('#qBrush'); if (qBrush) qBrush.onclick = () => setTool('brush');
    const qShape = $('#qShape'); if (qShape) qShape.onclick = () => setTool('lasso');
    const qStamp = $('#qStamp'); if (qStamp) qStamp.onclick = () => setTool('stamp');
    const soft = $('#soft'); if (soft) soft.oninput = e => { S.env.softness = +e.target.value; $('#softV').textContent = S.env.softness.toFixed(2); ask(); };
    const softAll = $('#softAll'); if (softAll) softAll.onclick = () => {
      const b = snapBuf();
      const rawB = new Float32Array(N), tmpB = new Float32Array(N);
      for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
        const i = y * W + x; if (!land[i]) continue;
        const t = terr[i]; if (terr[i - 1] !== t || terr[i + 1] !== t || terr[i - W] !== t || terr[i + W] !== t) rawB[i] = 255;
      }
      for (let pass = 0; pass < 5; pass++) {
        for (let y = 2; y < H - 2; y++) { const o = y * W; for (let x = 2; x < W - 2; x++) tmpB[o + x] = (rawB[o + x - 2] + rawB[o + x - 1] + rawB[o + x] + rawB[o + x + 1] + rawB[o + x + 2]) * 0.2; }
        for (let y = 2; y < H - 2; y++) { const o = y * W; for (let x = 2; x < W - 2; x++) rawB[o + x] = (tmpB[o + x - 2 * W] + tmpB[o + x - W] + tmpB[o + x] + tmpB[o + x + W] + tmpB[o + x + 2 * W]) * 0.2; }
      }
      for (let i = 0; i < N; i++) if (land[i]) blendL[i] = Math.max(blendL[i], Math.min(255, Math.round(rawB[i] * 1.45)));
      relAll(); raster(); pushFullBuf(b); toast('Softened all biome transitions');
    };
    const ovSel = $('#ovSel'); if (ovSel) ovSel.onchange = e => { V.overlay = +e.target.value; ask(); };
    const ap = $('#addP'); if (ap) ap.onclick = () => { const b = snap(), id = freeId(S.provinces); if (!id) return toast('255 provinces is the limit'); S.provinces.push({id,name:`Province ${S.provinces.length+1}`,color:PAL[(S.provinces.length)%PAL.length],capital:'',population:'',notes:''}); activeProv = id; openProv = id; colors(); pushJson(b); panel(); opts(); setTool('brush'); const inp = document.querySelector(`.it[data-id="${id}"] .nm`); if (inp) { inp.focus(); inp.select(); } };
    const at = $('#addT'); if (at) at.onclick = () => { const b = snap(), id = freeId(S.terrains, 28); if (!id) return toast('255 terrain types is the limit'); S.terrains.push({id,name:'Custom terrain',color:'#b9a27a',color2:'#8a7452',variance:0.45,tex:'generic'}); activeTerr = id; colors(); pushJson(b); panel(); opts(); const inp = document.querySelector(`.it[data-id="${id}"] .nm`); if (inp) { inp.focus(); inp.select(); } };

    /* Generate tab wiring */
    const gPreset = $('#gPreset'); if (gPreset) gPreset.onchange = e => {
      genOpts.preset = e.target.value;
      const P0 = VMGen.BASE_PRESETS[genOpts.preset];
      if (P0) { Object.assign(genOpts, {topo:P0.topo, mScale:P0.mScale, jag:P0.jag, minFlow:P0.minFlow, meander:P0.meander, cityStyle:P0.cityStyle}); if (P0.scope) genOpts.scope = P0.scope; Object.assign(S.env, {wind:P0.wind, rain:P0.rain, shadow:P0.shadow, baseTemp:P0.baseTemp??11, latGrad:P0.latGrad??14, snowSeason:P0.snowSeason??0.35, recycle:P0.recycle??0, wind2:P0.wind2, wind2Share:P0.wind2Share}); panel(); ask(); }
    };
    const gScope = $('#gScope'); if (gScope) gScope.onchange = e => { genOpts.scope = e.target.value; };
    const gPeaks = $('#gPeaks'); if (gPeaks) gPeaks.onchange = e => { genOpts.usePeaks = e.target.checked; };
    const gSeed = $('#gSeed'); if (gSeed) gSeed.onchange = e => { genOpts.seed = +e.target.value || 101; };
    const gTopo = $('#gTopo'); if (gTopo) gTopo.onchange = e => { genOpts.topo = e.target.value; };
    const gMsc = $('#gMsc'); if (gMsc) gMsc.oninput = e => { genOpts.mScale = +e.target.value; const el = $('#gMscV'); if (el) el.textContent = genOpts.mScale.toFixed(2); };
    const gJag = $('#gJag'); if (gJag) gJag.oninput = e => { genOpts.jag = +e.target.value; const el = $('#gJagV'); if (el) el.textContent = genOpts.jag.toFixed(2); };
    const gWind = $('#gWind'); if (gWind) gWind.oninput = e => { S.env.wind = +e.target.value; const el = $('#gWindV'); if (el) el.textContent = S.env.wind + '°'; askO(); };
    const gRain = $('#gRain'); if (gRain) gRain.oninput = e => { S.env.rain = +e.target.value; const el = $('#gRainV'); if (el) el.textContent = S.env.rain.toFixed(2); };
    const gShad = $('#gShad'); if (gShad) gShad.oninput = e => { S.env.shadow = +e.target.value; const el = $('#gShadV'); if (el) el.textContent = S.env.shadow.toFixed(2); };
    const gTemp = $('#gTemp'); if (gTemp) gTemp.oninput = e => { S.env.baseTemp = +e.target.value; const el = $('#gTempV'); if (el) el.textContent = S.env.baseTemp + '°C'; };
    const gLat = $('#gLat'); if (gLat) gLat.oninput = e => { S.env.latGrad = +e.target.value; const el = $('#gLatV'); if (el) el.textContent = S.env.latGrad + '°C'; };
    const gSnow = $('#gSnow'); if (gSnow) gSnow.oninput = e => { S.env.snowSeason = +e.target.value; const el = $('#gSnowV'); if (el) el.textContent = Math.round(S.env.snowSeason * 100) + '%'; };
    const gPresU = $('#gPresU'); if (gPresU) gPresU.onchange = e => { genOpts.preserveUrban = e.target.checked; };
    const gFlow = $('#gFlow'); if (gFlow) gFlow.oninput = e => { genOpts.minFlow = +e.target.value; const el = $('#gFlowV'); if (el) el.textContent = String(genOpts.minFlow); };
    const gMean = $('#gMean'); if (gMean) gMean.oninput = e => { genOpts.meander = +e.target.value; const el = $('#gMeanV'); if (el) el.textContent = genOpts.meander.toFixed(2); };
    const gCtgt = $('#gCtgt'); if (gCtgt) gCtgt.onchange = e => {
      genOpts.cityTarget = e.target.value;
      const tgt = S.cities.find(c => c.id === genOpts.cityTarget);
      const pf = tgt && genOpts.useNotes ? VMStreets.cityProfile(tgt.name) : null;
      if (pf) { Object.assign(genOpts, pf.cfg); genOpts.profileFor = tgt.id; panel(); }
      else if (tgt && tgt.cfg) { Object.assign(genOpts, tgt.cfg); panel(); }
    };
    const gKeepA = $('#gKeepA'); if (gKeepA) gKeepA.onchange = e => { genOpts.keepAnchors = e.target.checked; };
    const gNotes = $('#gNotes'); if (gNotes) gNotes.onchange = e => {
      genOpts.useNotes = e.target.checked;
      const tgt = S.cities.find(c => c.id === genOpts.cityTarget), pf = tgt && VMStreets.cityProfile(tgt.name);
      if (pf && genOpts.useNotes) { Object.assign(genOpts, pf.cfg); genOpts.profileFor = tgt.id; }
      else genOpts.profileFor = '';
      panel();
    };
    const gCpre = $('#gCpre'); if (gCpre) gCpre.onchange = e => {
      genOpts.cityPreset = e.target.value;
      const cp = VMStreets.CITY_PRESETS[genOpts.cityPreset];
      if (cp) {
        Object.assign(genOpts, {
          cityStyle: cp.style, irregularity: cp.irregularity, imperfection: cp.imperfection,
          density: cp.density, sprawl: cp.sprawl, greenery: cp.greenery, historic: cp.historic,
          industrial: cp.industrial, sizeScale: cp.sizeScale
        });
        cityStyle = cp.style; panel();
      }
    };
    const bindRng = (id, key, vid, fmtFn) => { const el = $(id); if (el) el.oninput = e => { genOpts[key] = +e.target.value; const v = $(vid); if (v) v.textContent = fmtFn(genOpts[key]); }; };
    bindRng('#gIrr', 'irregularity', '#gIrrV', v => Math.round(v * 100) + '%');
    bindRng('#gImp', 'imperfection', '#gImpV', v => Math.round(v * 100) + '%');
    bindRng('#gDen', 'density', '#gDenV', v => Math.round(v * 100) + '%');
    bindRng('#gSpr', 'sprawl', '#gSprV', v => Math.round(v * 100) + '%');
    bindRng('#gGrn', 'greenery', '#gGrnV', v => Math.round(v * 100) + '%');
    bindRng('#gHis', 'historic', '#gHisV', v => Math.round(v * 100) + '%');
    bindRng('#gInd', 'industrial', '#gIndV', v => Math.round(v * 100) + '%');
    bindRng('#gSsz', 'sizeScale', '#gSszV', v => v.toFixed(2) + '×');
    const gCseed = $('#gCseed'); if (gCseed) gCseed.onchange = e => { genOpts.citySeed = +e.target.value || 101; };
    const gCseedRnd = $('#gCseedRnd'); if (gCseedRnd) gCseedRnd.onclick = () => {
      genOpts.citySeed = Math.floor(1 + Math.random() * 999999);
      const csEl = $('#gCseed'); if (csEl) csEl.value = genOpts.citySeed;
    };
    const gAutoSeed = $('#gAutoSeed'); if (gAutoSeed) gAutoSeed.onchange = e => { genOpts.autoCitySeed = e.target.checked; };
    const gCsiz = $('#gCsiz'); if (gCsiz) gCsiz.onchange = e => { genOpts.citySize = e.target.value; citySize = e.target.value; };
    const gCdet = $('#gCdet'); if (gCdet) gCdet.onchange = e => { genOpts.cityDetail = e.target.value; };
    const gPTerr = $('#gPTerr'); if (gPTerr) gPTerr.onchange = e => { genOpts.paintCityTerr = e.target.checked; };
    const gStat = $('#gStat'); if (gStat) gStat.onchange = e => { genOpts.includeStation = e.target.checked; };
    const gMetr = $('#gMetr'); if (gMetr) gMetr.onchange = e => { genOpts.includeMetro = e.target.checked; };
    const gPiers = $('#gPiers'); if (gPiers) gPiers.onchange = e => { genOpts.includePiers = e.target.checked; };
    const gAir = $('#gAir'); if (gAir) gAir.onchange = e => { genOpts.includeAirport = e.target.checked; };

    const gAll = $('#gAll'); if (gAll) gAll.onclick = () => {
      if (!scopeOk()) return;
      const before = snapBuf(), P0 = VMGen.BASE_PRESETS[genOpts.preset] || {};
      const { scopeHalf, scopeFull, regionHalf } = getScopes();
      const inScope = (x, y) => { if (!scopeFull) return true; const xi = Math.max(0, Math.min(W - 1, Math.round(x))), yi = Math.max(0, Math.min(H - 1, Math.round(y))); return !!scopeFull[yi * W + xi]; };
      VMGen.generateRelief(elevL, landHalf, sdfHalf, EW, EH, {seed:genOpts.seed, topo:P0.topo || genOpts.topo, mountainScale:P0.mScale || genOpts.mScale, jaggedness:P0.jag || genOpts.jag, scopeHalf});
      addPeaks(scopeHalf);
      VMGen.erodeElevation(elevL, landHalf, EW, EH, {seed:genOpts.seed, scopeHalf});
      VMGen.thermalErosion(elevL, landHalf, EW, EH, {scopeHalf});
      VMGen.simulateClimate(elevL, moistL, landHalf, EW, EH, {seed:genOpts.seed, windAngleDeg:P0.wind ?? S.env.wind, raininess:P0.rain ?? S.env.rain, rainShadow:P0.shadow ?? S.env.shadow, recycle:P0.recycle ?? S.env.recycle ?? 0, wind2Deg:P0.wind2 ?? S.env.wind2, wind2Share:P0.wind2Share ?? S.env.wind2Share, scopeHalf});
      VMGen.simulateTemperature(elevL, tempL, landHalf, sdfHalf, EW, EH, {baseTemp:P0.baseTemp ?? S.env.baseTemp, latGrad:P0.latGrad ?? S.env.latGrad, seed:genOpts.seed, scopeHalf, regionHalf});
      VMGen.simulateSnowfall(elevL, moistL, tempL, snowL, landHalf, EW, EH, {snowSeason:P0.snowSeason ?? S.env.snowSeason, seed:genOpts.seed, scopeHalf});
      VMGen.autoPaintBiomes(terr, blendL, elevL, moistL, varL, land, sdfArr, S.terrains, W, H, EW, EH, {seed:genOpts.seed, preserveUrban:genOpts.preserveUrban, tempL, snowL, scopeFull});
      /* rivers and suggested towns are replaced only inside the scope; the rest of the map keeps its own */
      const rvs = VMGen.generateRivers(elevL, land, sdfArr, W, H, EW, EH, {seed:genOpts.seed, avoid:builtTowns(), minFlow:P0.minFlow ?? genOpts.minFlow, meander:P0.meander ?? genOpts.meander, scopeHalf});
      S.lines = scopeFull ? S.lines.filter(l => !(l.pts && l.pts.length && inScope(l.pts[0][0], l.pts[0][1]))).concat(rvs.filter(l => l.pts && l.pts.length && inScope(l.pts[0][0], l.pts[0][1])).map(l => ({...l, id:'l' + S.seq++}))) : rvs;
      S.cities = S.cities.filter(c => !c.auto || !inScope(c.x, c.y));
      const sug = VMGen.suggestCities(elevL, moistL, land, sdfArr, S.lines, S.cities, W, H, EW, EH, {count:scopeFull ? 8 : 5, defaultStyle:P0.cityStyle || genOpts.cityStyle});
      for (const c of sug.filter(c => inScope(c.x, c.y)).slice(0, genOpts.scope === 'harper' ? 2 : 5)) S.cities.push({id:'c' + S.seq++, ...c});
      S.roads = S.roads.filter(r => !String(r.id || '').startsWith('net_h_'));
      S.roads.push(...VMStreets.generateIntercityNetwork({cities:S.cities, rivers:S.lines, roads:S.roads, mode:'highway', land, elevL, EW, EH, W, H, HX, HY, seed:genOpts.seed}));
      envDirty = true; relAll(); markRoads(); raster(); stats(); pushFullBuf(before);
      toast(`Built ${P0.label || 'island'} base`);
    };
    const gRel = $('#gRel'); if (gRel) gRel.onclick = () => {
      if (!scopeOk()) return;
      const b = snapBuf(), { scopeHalf } = getScopes();
      VMGen.generateRelief(elevL, landHalf, sdfHalf, EW, EH, {seed:genOpts.seed, topo:genOpts.topo, mountainScale:genOpts.mScale, jaggedness:genOpts.jag, scopeHalf});
      addPeaks(scopeHalf);
      envDirty = true; pushFullBuf(b); ask(); toast('Relief generated');
    };
    const gErode = $('#gErode'); if (gErode) gErode.onclick = () => {
      if (!scopeOk()) return;
      const b = snapBuf(), { scopeHalf } = getScopes();
      VMGen.erodeElevation(elevL, landHalf, EW, EH, {seed:genOpts.seed, scopeHalf});
      envDirty = true; pushFullBuf(b); ask(); toast('Hydraulic erosion applied');
    };
    const gTherm = $('#gTherm'); if (gTherm) gTherm.onclick = () => {
      if (!scopeOk()) return;
      const b = snapBuf(), { scopeHalf } = getScopes();
      VMGen.thermalErosion(elevL, landHalf, EW, EH, {scopeHalf});
      envDirty = true; pushFullBuf(b); ask(); toast('Thermal erosion applied');
    };
    const gClim = $('#gClim'); if (gClim) gClim.onclick = () => {
      if (!scopeOk()) return;
      const b = snapBuf(), { scopeHalf } = getScopes();
      VMGen.simulateClimate(elevL, moistL, landHalf, EW, EH, {seed:genOpts.seed, windAngleDeg:S.env.wind, raininess:S.env.rain, rainShadow:S.env.shadow, recycle:S.env.recycle ?? 0, wind2Deg:S.env.wind2, wind2Share:S.env.wind2Share, scopeHalf});
      VMGen.simulateTemperature(elevL, tempL, landHalf, sdfHalf, EW, EH, {baseTemp:S.env.baseTemp, latGrad:S.env.latGrad, seed:genOpts.seed, scopeHalf, regionHalf:getScopes().regionHalf});
      VMGen.simulateSnowfall(elevL, moistL, tempL, snowL, landHalf, EW, EH, {snowSeason:S.env.snowSeason, seed:genOpts.seed, scopeHalf});
      envDirty = true; pushFullBuf(b); ask(); toast('Climate, temperature & snowfall simulated');
    };
    const gBio = $('#gBio'); if (gBio) gBio.onclick = () => {
      if (!scopeOk()) return;
      const b = snapBuf(), { scopeFull } = getScopes();
      VMGen.autoPaintBiomes(terr, blendL, elevL, moistL, varL, land, sdfArr, S.terrains, W, H, EW, EH, {seed:genOpts.seed, preserveUrban:genOpts.preserveUrban, tempL, snowL, scopeFull});
      envDirty = true; relAll(); raster(); stats(); pushFullBuf(b); toast('Biomes auto-painted');
    };
    const gRiv = $('#gRiv'); if (gRiv) gRiv.onclick = () => {
      if (!scopeOk()) return;
      const b = snap(), { scopeHalf } = getScopes();
      const rvs = VMGen.generateRivers(elevL, land, sdfArr, W, H, EW, EH, {seed:genOpts.seed, avoid:builtTowns(), minFlow:genOpts.minFlow, meander:genOpts.meander, widthScale:genOpts.wScale, scopeHalf});
      S.lines = scopeHalf ? S.lines.concat(rvs.map(l => ({...l, id:'l' + S.seq++}))) : rvs; pushJson(b); ask(); toast(`Generated ${rvs.length} rivers`);
    };
    const gCityGo = $('#gCityGo'); if (gCityGo) gCityGo.onclick = () => {
      const tgt = S.cities.find(c => c.id === genOpts.cityTarget);
      if (tgt) runGrowCity(tgt.x, tgt.y, tgt.name, genOpts.cityStyle, genOpts.citySize, genOpts.cityDetail, genOpts.paintCityTerr, tgt);
      else { cityMode = 'grow'; cityStyle = genOpts.cityStyle; citySize = genOpts.citySize; setTool('city'); toast('Click anywhere on land to place & grow a city'); }
    };
    const gCityClr = $('#gCityClr'); if (gCityClr) gCityClr.onclick = () => {
      const tgt = S.cities.find(c => c.id === genOpts.cityTarget);
      if (!tgt) return toast('Choose a target city first');
      const b = snap(); clearCityStreets(tgt.id); markRoads(); pushJson(b); toast(`Cleared ${tgt.name}’s streets`);
    };
    const gNetH = $('#gNetH'); if (gNetH) gNetH.onclick = () => {
      if (S.cities.length < 2) return toast('Place at least 2 cities first');
      const b = snap();
      S.roads = S.roads.filter(r => !String(r.id || '').startsWith('net_h_'));
      const net = VMStreets.generateIntercityNetwork({cities:S.cities, rivers:S.lines, roads:S.roads, mode:'highway', land, elevL, EW, EH, W, H, HX, HY, seed:genOpts.seed});
      S.roads.push(...net); markRoads(); pushJson(b); toast(`Connected ${net.length} highways`);
    };
    const gNetR = $('#gNetR'); if (gNetR) gNetR.onclick = () => {
      if (S.cities.length < 2) return toast('Place at least 2 cities first');
      const b = snap();
      S.roads = S.roads.filter(r => !String(r.id || '').startsWith('net_r_'));
      const net = VMStreets.generateIntercityNetwork({cities:S.cities, rivers:S.lines, infra:S.infra||[], roads:S.roads, mode:'rail', land, elevL, EW, EH, W, H, HX, HY, seed:genOpts.seed});
      S.roads.push(...net); markRoads(); pushJson(b); toast(`Connected ${net.length} mainline rail links`);
    };
    const gNetHsr = $('#gNetHsr'); if (gNetHsr) gNetHsr.onclick = () => {
      if (S.cities.length < 2) return toast('Place at least 2 cities first');
      const b = snap();
      S.roads = S.roads.filter(r => !String(r.id || '').startsWith('net_hsr_'));
      const net = VMStreets.generateIntercityNetwork({cities:S.cities, rivers:S.lines, infra:S.infra||[], roads:S.roads, mode:'hsr', land, elevL, EW, EH, W, H, HX, HY, seed:genOpts.seed});
      S.roads.push(...net); markRoads(); pushJson(b); toast(`Connected ${net.length} high-speed rail lines`);
    };
    const gNetF = $('#gNetF'); if (gNetF) gNetF.onclick = () => {
      if (S.cities.length < 2) return toast('Place at least 2 cities first');
      const b = snap(), net = VMStreets.generateIntercityNetwork({cities:S.cities, rivers:S.lines, infra:S.infra||[], mode:'ferry', land, elevL, EW, EH, W, H, HX, HY, seed:genOpts.seed});
      S.roads = S.roads.filter(r => !String(r.id || '').startsWith('net_f_'));
      S.roads.push(...net); markRoads(); pushJson(b); toast(`Connected ${net.length} ferry routes`);
    };
    const gSug = $('#gSug'); if (gSug) gSug.onclick = () => {
      const b = snap(), sug = VMGen.suggestCities(elevL, moistL, land, sdfArr, S.lines, S.cities, W, H, EW, EH, {count:5, defaultStyle:genOpts.cityStyle});
      if (!sug.length) return toast('No suitable new settlement sites found');
      for (const c of sug) S.cities.push({id:'c' + S.seq++, ...c});
      pushJson(b); panel(); ask(); toast(`Placed ${sug.length} suggested settlements`);
    };

    p.querySelectorAll('[data-sel]').forEach(li => li.onclick = () => {
      const [t, id] = li.dataset.sel.split(':'); sel = {t, id}; selVi = -1; const o = findSel();
      if (o) { const x = o[1].x ?? o[1].pts[0][0], y = o[1].y ?? o[1].pts[0][1]; if (k < 2) zoomAt(2 / k, px + x * k, py + y * k); px = snapPx(cw / 2 - x * k); py = snapPx(ch / 2 - y * k); ask(); }
      setTool('select'); panel();
    });
    p.querySelectorAll('[data-place]').forEach(b => b.onclick = () => { setTool('city'); pending = [b.dataset.place, b.dataset.kind]; opts(); toast(`Click the map to place ${b.dataset.place}`); });
    const it = tab === 'feat' && findSel();
    if (it) {
      const [t, o] = it; let before = snap();
      const sn = $('#sn'); if (sn) { sn.oninput = () => { if (t === 'label') o.text = sn.value; else o.name = sn.value; roadLabelsCache = null; ask(); }; sn.onchange = () => { pushJson(before); before = snap(); panel(); }; }
      const rsh = $('#rsh'); if (rsh) { rsh.oninput = () => { o.shield = rsh.value; roadLabelsCache = null; ask(); }; rsh.onchange = () => { pushJson(before); before = snap(); panel(); }; }
      const sk = $('#sk'); if (sk) sk.onchange = () => { if (t === 'city') o.kind = sk.value; else if (t === 'label') o.style = sk.value; else if (t === 'road') { o.kind = sk.value; markRoads(); } else o.kind = sk.value; pushJson(before); before = snap(); ask(); panel(); };
      const dSt = $('#dSt'); if (dSt) dSt.onchange = () => { o.zone = dSt.value; o.style = dSt.value; markRoads(); pushJson(before); before = snap(); };
      const pkKind = $('#pkKind'); if (pkKind) pkKind.onchange = () => { o.kind = pkKind.value; markRoads(); pushJson(before); before = snap(); panel(); };
      const pkCol = $('#pkCol'); if (pkCol) {
        pkCol.oninput = () => { const v = pkCol.value; o.color = [parseInt(v.slice(1,3),16)/255, parseInt(v.slice(3,5),16)/255, parseInt(v.slice(5,7),16)/255]; markRoads(); };
        pkCol.onchange = () => { pushJson(before); before = snap(); };
      }
      const unlockBld = $('#unlockBld'); if (unlockBld) unlockBld.onclick = () => {
        const b = snap();
        if (!o.bakedBuildings) {
          const {list, radius, whole} = fabric.bake(o.id);
          S.parks.push(...list);
          o.bakedBuildings = true; o.bakedR = radius;
          markRoads(); pushJson(b); panel();
          toast(`Unlocked ${list.length} buildings in ${whole ? '' : 'the centre of '}${o.name} for individual editing`);
        } else {
          S.parks = S.parks.filter(p => !String(p.id || '').startsWith(`cb_${o.id}_`));
          o.bakedBuildings = false; delete o.bakedR;
          markRoads(); pushJson(b); panel();
          toast(`Re-locked procedural buildings for ${o.name}`);
        }
      };
      const isk = $('#isk'); if (isk) isk.onchange = () => { o.kind = isk.value; pushJson(before); before = snap(); askO(); panel(); };
      const icd = $('#icd'); if (icd) { icd.oninput = () => { o.code = icd.value; askO(); }; icd.onchange = () => { pushJson(before); before = snap(); panel(); }; }
      const scsSel = $('#scsSel'); if (scsSel) scsSel.onchange = () => { o.style = scsSel.value; if (o.cfg) o.cfg.cityStyle = scsSel.value; markRoads(); pushJson(before); before = snap(); };
      const cPreSel = $('#cPreSel'); if (cPreSel) cPreSel.onchange = () => {
        const cp = VMStreets.CITY_PRESETS[cPreSel.value];
        o.cfg = o.cfg || {}; o.cfg.cityPreset = cPreSel.value;
        if (cp) {
          Object.assign(o.cfg, { cityStyle: cp.style, irregularity: cp.irregularity, imperfection: cp.imperfection, density: cp.density, sprawl: cp.sprawl, greenery: cp.greenery, historic: cp.historic, industrial: cp.industrial, sizeScale: cp.sizeScale });
          o.style = cp.style;
          Object.assign(genOpts, o.cfg);
        }
        panel();
      };
      const cSizSel = $('#cSizSel'); if (cSizSel) cSizSel.onchange = () => { o.cfg = o.cfg || {}; o.cfg.citySize = cSizSel.value; genOpts.citySize = cSizSel.value; };
      const tuneCity = $('#tuneCity'); if (tuneCity) tuneCity.onclick = () => {
        genOpts.cityTarget = o.id;
        if (o.cfg) Object.assign(genOpts, o.cfg);
        setTab('gen');
      };
      const growHere = $('#growHere'); if (growHere) growHere.onclick = () => {
        if (o.cfg) Object.assign(genOpts, o.cfg);
        runGrowCity(o.x, o.y, o.name, o.style || genOpts.cityStyle, (o.cfg && o.cfg.citySize) || genOpts.citySize, genOpts.cityDetail, genOpts.paintCityTerr, o);
        panel();
      };
      const clrHere = $('#clrHere'); if (clrHere) clrHere.onclick = () => { const b = snap(); clearCityStreets(o.id); markRoads(); pushJson(b); panel(); toast(`Cleared ${o.name}’s streets & infra`); };
      const addAir = $('#addAir'); if (addAir) addAir.onclick = () => { const b = snap(), ap = VMStreets.generateAirport({cx:o.x, cy:o.y, radius:o.radius||5, cityId:o.id, cityName:o.name, tier:'intl', windDeg:(S.env&&S.env.wind)??270, land, sdfBil:sdfFine, elevL, EW, EH, W, H, seed:genOpts.seed, findSite:true}); if (!ap.parks.length) return toast('No flat land for an airport nearby'); S.parks.push(...ap.parks); S.roads.push(...ap.roads); S.districts.push(...ap.districts); (S.infra=S.infra||[]).push(...ap.infra); markRoads(); pushJson(b); panel(); toast(`Added airport near ${o.name}`); };
      const addStn = $('#addStn'); if (addStn) addStn.onclick = () => { const b = snap(), st = VMStreets.generateTrainStation({cx:o.x + 0.5, cy:o.y + 0.3, cityId:o.id, cityName:o.name, tier:'main', seed:genOpts.seed}); S.parks.push(...st.parks); S.roads.push(...st.roads); (S.infra=S.infra||[]).push(...st.infra); markRoads(); pushJson(b); panel(); toast(`Added train station in ${o.name}`); };
      const addPrt = $('#addPrt'); if (addPrt) addPrt.onclick = () => { const b = snap(), pt = VMStreets.generatePort({cx:o.x, cy:o.y, radius:o.radius||5, cityId:o.id, cityName:o.name, tier:'port_major', land, sdfBil:sdfFine, seed:genOpts.seed}); if (!pt.infra.length) return toast('No coastline nearby'); S.parks.push(...pt.parks); S.roads.push(...pt.roads); S.districts.push(...(pt.districts || [])); (S.infra=S.infra||[]).push(...pt.infra); markRoads(); pushJson(b); panel(); toast(`Added port for ${o.name}`); };
      const splitBtn = $('#splitBtn'); if (splitBtn) splitBtn.onclick = () => {
        const sp = VMStreets.splitPolylineAt(o.pts, selVi); if (!sp) return;
        const b = snap(); o.pts = sp[0];
        const copy = {...JSON.parse(JSON.stringify(o)), id:(t==='road'?'r':'l')+S.seq++, pts:sp[1]};
        (t === 'road' ? S.roads : S.lines).push(copy);
        selVi = -1; if (t === 'road') markRoads(); pushJson(b); panel(); ask(); toast('Split into 2 segments');
      };
      const so = $('#so'); if (so) { so.oninput = () => { o.notes = so.value; }; so.onchange = () => { pushJson(before); before = snap(); }; }
      const sz = $('#sz'); if (sz) { sz.oninput = () => { if (t === 'label') o.size = +sz.value; else { o.width = +sz.value; const sv = $('#szv'); if (sv) sv.textContent = fmt(o.width * KMM * 1000) + ' m'; } ask(); }; sz.onchange = () => { pushJson(before); before = snap(); }; }
      $('#sdel').onclick = () => { delSel(); }; $('#sdone').onclick = () => { sel = null; selVi = -1; panel(); ask(); };
    }

    p.querySelectorAll('[data-v]').forEach(c => c.onchange = () => {
      V[c.dataset.v] = c.checked;
      raster();
    });
    p.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => {
      const m = b.dataset.mode; V.mode = m;
      if (m === 'pol') V.provFill = true; else if (m === 'sat') V.provFill = false;
      raster(); panel();
    });
    const al = $('#alpha'); if (al) al.oninput = () => { V.alpha = +al.value; ask(); };
    const sWsc = $('#sWsc'); if (sWsc) sWsc.oninput = e => { S.env.worldScale = +e.target.value; const el = $('#sWscV'); if (el) el.textContent = S.env.worldScale.toFixed(2) + '×'; ask(); };
    const sAz = $('#sAz'); if (sAz) sAz.oninput = e => { S.env.sunAz = +e.target.value; const el = $('#sAzV'); if (el) el.textContent = S.env.sunAz + '°'; ask(); };
    const sAlt = $('#sAlt'); if (sAlt) sAlt.oninput = e => { S.env.sunAlt = +e.target.value; const el = $('#sAltV'); if (el) el.textContent = S.env.sunAlt + '°'; ask(); };
    const sRel = $('#sRel'); if (sRel) sRel.oninput = e => { S.env.relief = +e.target.value; const el = $('#sRelV'); if (el) el.textContent = S.env.relief.toFixed(2); ask(); };
    const sCst = $('#sCst'); if (sCst) sCst.oninput = e => { S.env.coastRough = +e.target.value; const el = $('#sCstV'); if (el) el.textContent = S.env.coastRough.toFixed(2); ask(); };
    const sCnt = $('#sCnt'); if (sCnt) sCnt.onchange = e => { S.env.contours = e.target.checked; ask(); };

    const tt = $('#ttl'); if (tt) { let b = snap(); tt.oninput = () => { S.title = tt.value; }; tt.onchange = () => { pushJson(b); b = snap(); }; }
    const ej = $('#expJ'); if (ej) ej.onclick = exportJson; const ep = $('#expP'); if (ep) ep.onclick = exportPng;
    const eSvg = $('#expSvg'); if (eSvg) eSvg.onclick = () => saveLink(MAPID + '-coastline.svg', new Blob([coast.toSVG(W, H)], {type:'image/svg+xml'}));
    const eGeo = $('#expGeo'); if (eGeo) eGeo.onclick = () => saveLink(MAPID + '-coastline.geojson', new Blob([coast.toGeoJSON((x,y)=>{const [lon,lat]=cellGeo(x,y);return[lon>180?lon-360:lon,lat]}, {main:BOOT.landName})], {type:'application/geo+json'}));
    const im = $('#imp'); if (im) im.onclick = () => $('#file').click();
    const pa = $('#paste'); if (pa) pa.onclick = () => { $('#io').innerHTML = `<textarea class="io" id="pt" placeholder="Paste the contents of a ${esc(NAME)} map file here"></textarea><div class="row2"><button class="btn pri" id="pgo">Load pasted map</button></div>`; $('#pgo').onclick = () => importText($('#pt').value); };
    const cp = $('#clrP'); if (cp) cp.onclick = () => twoStep(cp, () => { const b = snapBuf(); prov.fill(0); S.provinces = []; activeProv = 0; pushFullBuf(b); after(); });
    const ct = $('#clrT'); if (ct) ct.onclick = () => twoStep(ct, () => { const b = snapBuf(); terr.fill(0); blendL.fill(0); relAll(); raster(); pushFullBuf(b); after(); });
    const cu = $('#clrUrb'); if (cu) cu.onclick = () => {
      const b = snapBuf(), uIds = urbanTerrIds();
      let n = 0;
      for (let i = 0; i < N; i++) if (land[i] && uIds.has(terr[i])) { terr[i] = 1; blendL[i] = 0; n++; }
      if (n) { relAll(); raster(); pushFullBuf(b); after(); toast(`Cleared ${n.toLocaleString()} urban/suburb terrain cells`); }
      else toast('No urban/suburb terrain splodges found');
    };
    const cr = $('#clrR'); if (cr) cr.onclick = () => twoStep(cr, () => { const b = snap(); S.roads = []; S.parks = []; S.districts = []; S.infra = []; relAll(); markRoads(); pushJson(b); after(); });
    const ce = $('#clrE'); if (ce) ce.onclick = () => twoStep(ce, () => { const b = snapBuf(); elevL.fill(128); moistL.fill(128); varL.fill(128); tempL.fill(145); snowL.fill(0); envDirty = true; pushFullBuf(b); after(); });
    const rcst = $('#rstCst'); if (rcst) rcst.onclick = () => twoStep(rcst, () => { const b = snapBuf(); land.set(CANON_LAND); coastEdited = false; rebuildCoast(); pushFullBuf(b); toast('Coastline reset'); });
  }
  function twoStep(btn, fn) { if (btn.dataset.sure) { fn(); return; } btn.dataset.sure = 1; const t = btn.textContent; btn.textContent = 'Click again to confirm'; setTimeout(() => { if (btn.isConnected) { delete btn.dataset.sure; btn.textContent = t; } }, 3000); }
  function freeId(list, minId = 1) { for (let i = minId; i < 256; i++) if (!list.some(o => o.id === i)) return i; return 0; }
  function removeCat(id) {
    if (tab === 'terr' && STARTER_IDS.has(id)) return;
    const L = tab === 'terr' ? 'terr' : 'prov'; if (L === 'terr') relAll();
    const A = L === 'terr' ? terr : prov, b = snap(), idx = [], old = [];
    for (let i = 0; i < N; i++) if (A[i] === id) { idx.push(i); old.push(id); A[i] = 0; }
    const list = L === 'terr' ? 'terrains' : 'provinces'; S[list] = S[list].filter(o => o.id !== id);
    const acts = []; if (idx.length) acts.push({k:'px', L, idx:Int32Array.from(idx), old:Uint8Array.from(old), val:0}); acts.push({k:'json', b, a:snap()});
    if (L === 'terr' && activeTerr === id) activeTerr = S.terrains[0] ? S.terrains[0].id : 0; if (L === 'prov' && activeProv === id) activeProv = S.provinces[0] ? S.provinces[0].id : 0;
    pushAct({k:'multi', list:acts}); colors(); raster(); panel(); opts();
  }

  /* ---------- features ---------- */
  function findSel() {
    if (!sel) return null;
    const L = sel.t === 'city' ? S.cities : sel.t === 'label' ? S.labels : sel.t === 'road' ? S.roads : sel.t === 'park' ? S.parks : sel.t === 'district' ? (S.districts || []) : sel.t === 'infra' ? (S.infra || []) : S.lines;
    const o = L.find(x => x.id === sel.id); return o ? [sel.t, o] : null;
  }
  function delSel() {
    const it = findSel(); if (!it) return;
    const b = snap(), key = it[0] === 'city' ? 'cities' : it[0] === 'label' ? 'labels' : it[0] === 'road' ? 'roads' : it[0] === 'park' ? 'parks' : it[0] === 'district' ? 'districts' : it[0] === 'infra' ? 'infra' : 'lines';
    S[key] = S[key].filter(o => o.id !== sel.id); sel = null; selVi = -1;
    if (key === 'roads' || key === 'parks' || key === 'districts' || key === 'infra') markRoads();
    if (key === 'cities') markRoads();
    pushJson(b); panel(); ask();
  }
  function lineKm(L) { let d = 0; for (let i = 1; i < L.pts.length; i++) { const [a,b] = L.pts[i - 1], [c,e] = L.pts[i]; d += Math.hypot(c - a, e - b) * (inH(a, b) ? KMH : KMM); } return d; }
  function geo(x, y) { let [lon, lat] = cellGeo(x, y); const ew = lon > 180 ? 'W' : 'E'; if (lon > 180) lon = 360 - lon; return `${Math.abs(lat).toFixed(2)}°${lat >= 0 ? 'N' : 'S'}, ${lon.toFixed(2)}°${ew}`; }
  function simplify(p, eps) {
    if (p.length < 3) return p; let dm = 0, ix = 0; const [a,b] = p[0], [c,d] = p[p.length - 1], L = Math.hypot(c - a, d - b) || 1;
    for (let i = 1; i < p.length - 1; i++) { const dd = Math.abs((d - b) * p[i][0] - (c - a) * p[i][1] + c * b - d * a) / L; if (dd > dm) { dm = dd; ix = i; } }
    if (dm > eps) { const l = simplify(p.slice(0, ix + 1), eps), r = simplify(p.slice(ix), eps); return l.slice(0, -1).concat(r); }
    return [p[0], p[p.length - 1]];
  }
  function hit(sx, sy) {
    if (V.cities) for (let i = S.cities.length - 1; i >= 0; i--) { const C = S.cities[i], x = px + C.x * k, y = py + C.y * k; if (Math.hypot(sx - x, sy - y) < 12) return {t:'city', id:C.id}; }
    if (V.infra) for (let i = (S.infra||[]).length - 1; i >= 0; i--) { const F = S.infra[i], x = px + F.x * k, y = py + F.y * k; if (Math.hypot(sx - x, sy - y) < 12) return {t:'infra', id:F.id}; }
    if (V.labels) for (let i = S.labels.length - 1; i >= 0; i--) { const L = S.labels[i], s = fs({k}); ctx.font = labelFont(L, s); const w = ctx.measureText(L.text).width * (L.style === 'region' ? 1.4 : 1) / 2 + 6, hh = L.size * s * .7, x = px + L.x * k, y = py + L.y * k; if (Math.abs(sx - x) < w && Math.abs(sy - y) < hh) return {t:'label', id:L.id}; }
    if (V.roads) for (let i = S.roads.length - 1; i >= 0; i--) { const pts = S.roads[i].pts; for (let j = 1; j < pts.length; j++) { const ax = px + pts[j - 1][0] * k, ay = py + pts[j - 1][1] * k, bx = px + pts[j][0] * k, by = py + pts[j][1] * k, dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1; let t = ((sx - ax) * dx + (sy - ay) * dy) / l2; t = Math.max(0, Math.min(1, t)); if (Math.hypot(sx - ax - t * dx, sy - ay - t * dy) < 8) return {t:'road', id:S.roads[i].id}; } }
    if (V.lines) for (let i = S.lines.length - 1; i >= 0; i--) { const pts = smooth(S.lines[i]); for (let j = 1; j < pts.length; j++) { const ax = px + pts[j - 1][0] * k, ay = py + pts[j - 1][1] * k, bx = px + pts[j][0] * k, by = py + pts[j][1] * k, dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1; let t = ((sx - ax) * dx + (sy - ay) * dy) / l2; t = Math.max(0, Math.min(1, t)); if (Math.hypot(sx - ax - t * dx, sy - ay - t * dy) < 8) return {t:'line', id:S.lines[i].id}; } }
    const [mxp, myp] = toMap(sx, sy);
    const ptIn = (x, y, pts) => { let ins = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) if ((pts[i][1] > y) !== (pts[j][1] > y) && x < (pts[j][0] - pts[i][0]) * (y - pts[i][1]) / (pts[j][1] - pts[i][1] + 1e-12) + pts[i][0]) ins = !ins; return ins; };
    for (let i = (S.districts || []).length - 1; i >= 0; i--) if (ptIn(mxp, myp, S.districts[i].pts)) return {t:'district', id:S.districts[i].id};
    for (let i = S.parks.length - 1; i >= 0; i--) if (ptIn(mxp, myp, S.parks[i].pts)) return {t:'park', id:S.parks[i].id};
    return null;
  }

  /* ---------- pointer input ---------- */
  const pts = new Map(); let mode = null, drag = null, pinch = null, last2 = null, space = false;
  const rel = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  function finishRoad() {
    if (!roadDraw || roadDraw.pts.length < 2) { roadDraw = null; askO(); return; }
    const b = snap(), id = 'r' + S.seq++, rc = VMStreets.ROAD_CLASSES[roadKind];
    const cnt = S.roads.filter(r => r.kind === roadKind).length + 1;
    const shield = rc.shieldPrefix ? `${rc.shieldPrefix}${cnt}` : '';
    const sp = roadMode === 'free' ? simplify(roadDraw.pts, Math.max(.08, .8 / k)).map(([x,y]) => [+x.toFixed(2), +y.toFixed(2)]) : roadDraw.pts.map(([x,y]) => [+x.toFixed(2), +y.toFixed(2)]);
    S.roads.push({id, kind:roadKind, name:`${rc.label.split(' ')[0]} ${cnt}`, shield, pts:sp});
    roadDraw = null; sel = {t:'road', id}; selVi = -1; markRoads(); pushJson(b); panel();
  }
  function finishPoly() {
    if (!polyDraw || polyDraw.pts.length < 3) { polyDraw = null; askO(); return; }
    const b = snap(), ptsClean = polyDraw.pts.map(([x,y]) => [+x.toFixed(2), +y.toFixed(2)]);
    if (polyMode === 'district') {
      const id = 'd' + S.seq++; S.districts.push({id, name:`District ${S.districts.length+1}`, zone:distStyle, style:distStyle, pts:ptsClean});
      sel = {t:'district', id};
    } else if (polyMode === 'building') {
      const id = 'pk' + S.seq++;
      const meta = VMStreets.BUILDING_TYPES[bldType];
      S.parks.push({id, kind:bldType, name:meta ? meta.label.split(' / ')[0] : 'Building', pts:ptsClean});
      sel = {t:'park', id};
    } else {
      const id = 'pk' + S.seq++;
      const meta = VMStreets.PARK_STYLES[parkStyle];
      S.parks.push({id, kind:parkStyle || 'park', name:meta ? meta.label.split(' / ')[0] : `Park ${S.parks.length+1}`, pts:ptsClean});
      sel = {t:'park', id};
    }
    polyDraw = null; selVi = -1; markRoads(); pushJson(b); panel();
  }

  cv.addEventListener('pointerdown', e => {
    if (document.activeElement && document.activeElement.matches('input,textarea,select')) document.activeElement.blur();
    e.preventDefault();
    cv.setPointerCapture(e.pointerId); const p = rel(e); pts.set(e.pointerId, p); panR = null;
    if (mode3d && mesh3d) {
      e.preventDefault();
      drag3d = { btn: e.button, shift: e.shiftKey, x: p[0], y: p[1], yaw: mesh3d.cam.yaw, pitch: mesh3d.cam.pitch, tx: mesh3d.cam.tx, tz: mesh3d.cam.tz };
      mode = 'orbit3d'; stage.style.cursor = 'grabbing'; return;
    }
    if (pts.size === 2) { if (stroke) end(); if (varStroke) endVar(); lasso = null; shapeDrag = null; drawing = null; ridgeDraw = null; gradDrag = null; drag = null; const [a,b] = [...pts.values()]; pinch = {d:Math.hypot(a[0] - b[0], a[1] - b[1]), m:[(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]}; mode = 'pinch'; return; }
    if (pts.size > 2) return;
    const [mxp, myp] = toMap(...p), xi = Math.floor(mxp), yi = Math.floor(myp), inside = xi >= 0 && yi >= 0 && xi < W && yi < H;
    if (e.button === 1 || (e.button === 2 && tool !== 'select') || space || tool === 'pan') { mode = 'pan'; last2 = p; stage.style.cursor = 'grabbing'; return; }
    const br = effBrush();
    if (tool === 'blend') {
      if (blendMode === 'smudge') { beginVar('terr'); mode = 'smudge'; last2 = [mxp, myp]; return; }
      begin(blendMode === 'soften' ? blendStr : 0, 'blend'); disc(mxp, myp, br); mode = 'paint'; last2 = [mxp, myp]; return;
    }
    if (tool === 'coast') { begin(coastMode === 'add' ? 1 : 0, 'land'); disc(mxp, myp, br); mode = 'paint'; last2 = [mxp, myp]; return; }
    if (tool === 'brush' || tool === 'erase') {
      if (tool === 'brush' && !activeVal()) { toast('Choose or add a ' + (layer === 'terr' ? 'terrain type' : 'province') + ' first'); return; }
      begin(tool === 'erase' ? 0 : activeVal());
      if (e.shiftKey && lastBrushPt) {
        const [lx, ly] = lastBrushPt, dist = Math.hypot(mxp - lx, myp - ly), step = Math.max(.4, br * .3), n = Math.max(1, Math.ceil(dist / step));
        for (let i = 0; i <= n; i++) disc(lx + (mxp - lx) * i / n, ly + (myp - ly) * i / n, br);
      } else disc(mxp, myp, br);
      lastBrushPt = [mxp, myp]; mode = 'paint'; last2 = [mxp, myp]; return;
    }
    if (tool === 'scatter') { if (!activeVal()) { toast('Choose a terrain type first'); return; } beginVar(layer); scatterDisc(mxp, myp, br); mode = 'scatter'; last2 = [mxp, myp]; return; }
    if (tool === 'gradient') { gradDrag = {x0:mxp, y0:myp, x1:mxp, y1:myp}; mode = 'gradient'; return; }
    if (tool === 'stamp') {
      if (!geoTex) return;
      const st = geoTex.stamp(stampId) || geoTex.stamps()[0];
      if (!st) return toast('SRTM elevation stamps are still loading…');
      if (!inside || !land[yi * W + xi]) return toast('Click on land to stamp real-world geography');
      const b = snapBuf();
      let paintBiomeId = 0;
      if (stampPaintBiome) {
        const bt = S.terrains.find(t => t.tex === st.biome);
        paintBiomeId = bt ? bt.id : activeTerr;
      }
      const res = geoTex.applyStamp(st, mxp, myp, stampRadius, {
        elevL, landHalf, EW, EH, terr, blendL, land, W, H,
        paintBiomeId, angle: stampAngle, strength: stampStr, mode: stampMode
      });
      if (res.ebox) envMark(res.ebox[0], res.ebox[1], res.ebox[2], res.ebox[3]);
      if (res.tbox) { relMark(res.tbox[0], res.tbox[1], res.tbox[2], res.tbox[3]); raster(res.tbox[0], res.tbox[1], res.tbox[2], res.tbox[3]); }
      pushFullBuf(b); statsSoon(); ask();
      toast(`Stamped ${st.name} (${st.loc})`);
      return;
    }
    if (tool === 'sculpt') {
      if (sculptMode === 'ridgeLine' || sculptMode === 'valleyLine') { ridgeDraw = {pts:[[mxp, myp]]}; mode = 'ridgeLine'; return; }
      if (inside && sculptMode === 'flatten') flatTarget = elevL[Math.min(EH - 1, yi >> 1) * EW + Math.min(EW - 1, xi >> 1)];
      beginVar('elev'); sculptDisc(mxp, myp, br); mode = 'sculpt'; last2 = [mxp, myp]; return;
    }
    if (tool === 'climate') { const lay = climateMode.startsWith('var') ? 'var' : (climateMode === 'warmer' || climateMode === 'colder') ? 'temp' : (climateMode === 'snowAdd' || climateMode === 'snowMelt') ? 'snow' : 'moist'; beginVar(lay); climateDisc(mxp, myp, br); mode = 'climate'; last2 = [mxp, myp]; return; }
    if (tool === 'lasso') {
      if (!activeVal()) { toast('Choose or add a ' + (layer === 'terr' ? 'terrain type' : 'province') + ' first'); return; }
      if (shapeMode === 'poly') {
        if (shapePts && shapePts.length >= 3) {
          const s0x = px + shapePts[0][0] * k, s0y = py + shapePts[0][1] * k;
          if (Math.hypot(p[0] - s0x, p[1] - s0y) < 14) { finishShape(); return; }
        }
        if (!shapePts) shapePts = [[mxp, myp]]; else shapePts.push([mxp, myp]);
        askC(); return;
      }
      if (shapeMode === 'box' || shapeMode === 'oval') {
        shapeDrag = { x0: mxp, y0: myp, x1: mxp, y1: myp }; mode = 'shapeDrag'; askC(); return;
      }
      lasso = [[mxp, myp]]; mode = 'lasso'; return;
    }
    if (tool === 'fill') { if (!activeVal()) return toast('Choose or add a ' + (layer === 'terr' ? 'terrain type' : 'province') + ' first'); if (inside) flood(xi, yi); return; }
    if (tool === 'pick') { if (!inside || !land[yi * W + xi]) return; const v = arr()[yi * W + xi]; if (!v) return toast('Nothing painted here yet'); if (layer === 'terr') activeTerr = v; else activeProv = v; panel(); opts(); toast('Picked ' + ((layer === 'terr' ? T(v) : P(v)) || {}).name); return; }
    if (tool === 'line') {
      if (riverMode === 'auto') {
        if (!inside || !land[yi * W + xi]) return toast('Click on land to trace a river');
        const rPts = VMGen.traceRiverFrom(mxp, myp, elevL, land, sdfArr, S.lines, W, H, EW, EH);
        if (rPts.length > 2) { const b = snap(), id = 'l' + S.seq++, cnt = S.lines.length + 1; S.lines.push({id, kind:'river', name:`River ${cnt}`, width:0.75, dir:1, pts:rPts}); sel = {t:'line', id}; pushJson(b); panel(); ask(); }
        return;
      }
      drawing = {pts:[[mxp, myp]], sx:p}; mode = 'line'; return;
    }
    if (tool === 'road') {
      const sn = roadSnap ? VMStreets.snapToRoads(mxp, myp, S.roads, 10 / k) : {x:mxp, y:myp};
      if (roadMode === 'free') { roadDraw = {pts:[[sn.x, sn.y]]}; mode = 'roadFree'; return; }
      if (!roadDraw) roadDraw = {pts:[[sn.x, sn.y]]}; else roadDraw.pts.push([sn.x, sn.y]);
      askO(); return;
    }
    if (tool === 'poly') {
      if (polyMode === 'park' && parkMode === 'stamp') {
        if (!inside || !land[yi * W + xi]) return toast('Click on land to place a park');
        const b = snap();
        const ang = parkRot === 'auto' ? 0 : (+parkRot * Math.PI) / 180;
        const res = VMStreets.generatePark({ cx: mxp, cy: myp, type: parkPreset, size: parkSize, angle: ang, cityName: '', seed: genOpts.seed + S.seq++ });
        S.parks.push(...res.parks);
        if (res.parks[0]) sel = { t: 'park', id: res.parks[0].id };
        markRoads(); pushJson(b); panel();
        toast(`Placed ${(VMStreets.PARK_TYPES[parkPreset] || {}).label || 'park'}`);
        return;
      }
      if (polyMode === 'building' && bldMode === 'stamp') {
        if (!inside || !land[yi * W + xi]) return toast('Click on land to place a building');
        const b = snap();
        const ang = bldRot === 'auto' ? 0 : (+bldRot * Math.PI) / 180;
        const bld = VMStreets.generateBuilding({ cx: mxp, cy: myp, kind: bldType, size: bldSize, angle: ang });
        S.parks.push(bld);
        sel = { t: 'park', id: bld.id };
        markRoads(); pushJson(b); panel();
        toast(`Placed ${(VMStreets.BUILDING_TYPES[bldType] || {}).label || 'building'}`);
        return;
      }
      if (polyMode === 'infra') {
        if (!inside) return;
        const b = snap();
        const ang = infraRot === 'auto' ? null : (+infraRot * Math.PI) / 180;
        let res = { parks: [], roads: [], districts: [], infra: [] };
        if (infraType === 'airport_intl' || infraType === 'airport_reg' || infraType === 'airbase') {
          if (!land[yi * W + xi]) return toast('Click on land to place an airport');
          const tier = infraType === 'airport_intl' ? 'intl' : infraType === 'airbase' ? 'airbase' : 'reg';
          res = VMStreets.generateAirport({cx:mxp, cy:myp, cityName:NAME, tier, angle:ang, windDeg:(S.env&&S.env.wind)??270, land, sdfBil:sdfFine, elevL, EW, EH, W, H, seed:genOpts.seed + S.seq, findSite:false});
        } else if (infraType === 'station_main' || infraType === 'station_local' || infraType === 'railyard') {
          if (!land[yi * W + xi]) return toast('Click on land to place a station');
          const tier = infraType === 'station_main' ? 'main' : infraType === 'railyard' ? 'railyard' : 'local';
          res = VMStreets.generateTrainStation({cx:mxp, cy:myp, cityName:NAME, tier, angle:ang ?? 0, seed:genOpts.seed + S.seq});
        } else if (infraType === 'port_major' || infraType === 'marina' || infraType === 'ferry_term' || infraType === 'naval_base') {
          res = VMStreets.generatePort({cx:mxp, cy:myp, cityName:NAME, tier:infraType, angle:ang, land, sdfBil:sdfFine, seed:genOpts.seed + S.seq});
        } else if (infraType === 'dam') {
          res = VMStreets.generateDam({cx:mxp, cy:myp, angle:ang ?? 0, rivers:S.lines, seed:genOpts.seed + S.seq});
        } else if (infraType === 'lighthouse') {
          res = VMStreets.generateLighthouse({cx:mxp, cy:myp, sdfBil:sdfFine, seed:genOpts.seed + S.seq});
        } else if (infraType === 'mall') {
          if (!land[yi * W + xi]) return toast('Click on land to place a mall');
          res = VMStreets.generateMall({cx:mxp, cy:myp, cityName:NAME, angle:ang ?? 0, seed:genOpts.seed + S.seq});
        } else if (infraType === 'stadium') {
          if (!land[yi * W + xi]) return toast('Click on land to place a stadium');
          res = VMStreets.generateStadium({cx:mxp, cy:myp, cityName:NAME, angle:ang ?? 0, seed:genOpts.seed + S.seq});
        } else if (infraType === 'ind_park') {
          if (!land[yi * W + xi]) return toast('Click on land to place a logistics park');
          res = VMStreets.generateIndustrialPark({cx:mxp, cy:myp, cityName:NAME, angle:ang ?? 0, seed:genOpts.seed + S.seq});
        }
        if (!(res.parks || []).length && !(res.roads || []).length) return toast(infraType.startsWith('airport') || infraType === 'airbase' ? 'Not enough flat land here for that airport' : 'Nothing could be placed here');
        S.parks.push(...(res.parks || [])); S.roads.push(...(res.roads || []));
        S.districts = (S.districts || []).concat(res.districts || []);
        S.infra = (S.infra || []).concat(res.infra || []);
        if (res.infra && res.infra[0]) sel = {t:'infra', id:res.infra[0].id};
        markRoads(); pushJson(b); panel(); toast(`Placed ${(VMStreets.INFRA_TYPES[infraType]||{}).label || 'facility'}`); return;
      }
      if (polyTrace === 'free' && (polyMode === 'district' || (polyMode === 'park' && parkMode === 'draw'))) {
        polyDraw = { pts: [[mxp, myp]] }; mode = 'polyFree'; askC(); return;
      }
      if (polyDraw && polyDraw.pts.length >= 3) {
        const s0x = px + polyDraw.pts[0][0] * k, s0y = py + polyDraw.pts[0][1] * k;
        if (Math.hypot(p[0] - s0x, p[1] - s0y) < 14) { finishPoly(); return; }
      }
      if (!polyDraw) polyDraw = {pts:[[mxp, myp]]}; else polyDraw.pts.push([mxp, myp]);
      askC(); return;
    }
    if (tool === 'city') {
      if (!inside) return;
      const b = snap(), id = 'c' + S.seq++, nm = pending ? pending[0] : 'New place', kd = pending ? pending[1] : cityKind;
      const nc = {id, name:nm, kind:kd, x:+mxp.toFixed(1), y:+myp.toFixed(1), style:cityStyle, notes:''};
      S.cities.push(nc); pending = null; sel = {t:'city', id}; genOpts.cityTarget = id;
      if (cityMode === 'grow') { runGrowCity(nc.x, nc.y, nc.name, cityStyle, citySize, genOpts.cityDetail, genOpts.paintCityTerr, nc); panel(); return; }
      pushJson(b); panel(); opts(); ask(); if (nm === 'New place') focusName(); return;
    }
    if (tool === 'label') { if (!inside) return; const b = snap(), id = 't' + S.seq++; S.labels.push({id, text:'New label', style:labelStyle, size:labelStyle === 'region' ? 16 : 14, x:+mxp.toFixed(1), y:+myp.toFixed(1)}); sel = {t:'label', id}; pushJson(b); panel(); ask(); focusName(); return; }
    if (tool === 'select') {
      const curIt = findSel();
      if (curIt && ['road','line','park','district'].includes(curIt[0])) {
        const [st, obj] = curIt, ptsA = obj.pts, closed = (st === 'park' || st === 'district'), minPts = closed ? 3 : 2;
        for (let i = 0; i < ptsA.length; i++) {
          if (Math.hypot(p[0] - (px + ptsA[i][0] * k), p[1] - (py + ptsA[i][1] * k)) < 9) {
            if ((e.altKey || e.button === 2) && ptsA.length > minPts) {
              const b = snap(); ptsA.splice(i, 1); selVi = -1;
              if (st === 'road' || st === 'park' || st === 'district') markRoads();
              pushJson(b); panel(); ask(); return;
            }
            selVi = i; drag = {st, obj, vi:i, b:snap(), moved:false}; mode = 'dragPt'; panel(); askO(); return;
          }
        }
        const segN = closed ? ptsA.length : ptsA.length - 1;
        for (let i = 0; i < segN; i++) {
          const a = ptsA[i], b = ptsA[(i + 1) % ptsA.length], mx = px + (a[0] + b[0]) * 0.5 * k, my = py + (a[1] + b[1]) * 0.5 * k;
          if (Math.hypot(p[0] - mx, p[1] - my) < 8) {
            const bSnap = snap(), np = [+((a[0] + b[0]) * 0.5).toFixed(4), +((a[1] + b[1]) * 0.5).toFixed(4)];
            ptsA.splice(i + 1, 0, np); selVi = i + 1;
            drag = {st, obj, vi:i + 1, b:bSnap, moved:true}; mode = 'dragPt'; askO(); return;
          }
        }
      }
      if (e.button === 2) { mode = 'pan'; last2 = p; stage.style.cursor = 'grabbing'; return; }
      const h = hit(...p); sel = h; selVi = -1; panel(); ask();
      if (h && (h.t === 'city' || h.t === 'label' || h.t === 'infra')) {
        const o = findSel()[1]; drag = {o, b:snap(), dx:mxp - o.x, dy:myp - o.y, ox:o.x, oy:o.y, city:h.t === 'city', moved:false}; mode = 'drag';
        /* a station, port or landmark moves with everything that belongs to it (platforms, tracks, quays, labels) */
        if (h.t === 'infra' && o.group) {
          const g = o.group;
          drag.group = {parks:S.parks.filter(p => p.group === g), roads:S.roads.filter(r => r.group === g), districts:(S.districts || []).filter(d => d.group === g), infra:(S.infra || []).filter(f => f.group === g && f !== o)};
        }
      }
      else if (!h) { mode = 'pan'; last2 = p; }
    }
  });

  cv.addEventListener('dblclick', () => {
    if (tool === 'lasso' && shapeMode === 'poly' && shapePts) finishShape();
    if (tool === 'road' && roadMode === 'poly' && roadDraw) finishRoad();
    if (tool === 'poly' && polyDraw) finishPoly();
  });

  cv.addEventListener('pointermove', e => {
    const p = rel(e); mouse = p; if (pts.has(e.pointerId)) pts.set(e.pointerId, p);
    if (mode === 'orbit3d' && drag3d && mesh3d) {
      const dx = p[0] - drag3d.x, dy = p[1] - drag3d.y;
      if (drag3d.btn === 2 || drag3d.btn === 1 || drag3d.shift) {
        const cy = Math.cos(mesh3d.cam.yaw), sy = Math.sin(mesh3d.cam.yaw), sc = mesh3d.cam.dist * 0.0022;
        mesh3d.cam.tx = Math.max(-1.6, Math.min(1.6, drag3d.tx - (dx * cy + dy * sy) * sc));
        mesh3d.cam.tz = Math.max(-1.6, Math.min(1.6, drag3d.tz - (-dx * sy + dy * cy) * sc));
      } else {
        mesh3d.cam.yaw = drag3d.yaw - dx * 0.006;
        mesh3d.cam.pitch = Math.max(0.10, Math.min(1.48, drag3d.pitch + dy * 0.0055));
      }
      needGL = true; return;
    }
    if (mode3d) return;
    const [mxp, myp] = toMap(...p); readout(mxp, myp);
    const br = effBrush();
    if (mode === 'pinch' && pts.size === 2) { const [a,b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]; px += m[0] - pinch.m[0]; py += m[1] - pinch.m[1]; zoomAt(d / pinch.d, m[0], m[1]); pinch = {d, m}; return; }
    if (mode === 'pan') { moved = true; interact(); if (!panR) panR = [px, py]; panR[0] += p[0] - last2[0]; panR[1] += p[1] - last2[1]; px = snapPx(panR[0]); py = snapPx(panR[1]); last2 = p; ask(); return; }
    if (mode === 'paint') { const [lx,ly] = last2, dist = Math.hypot(mxp - lx, myp - ly), step = Math.max(.4, br * .32), n = Math.ceil(dist / step); for (let i = 1; i <= n; i++) disc(lx + (mxp - lx) * i / n, ly + (myp - ly) * i / n, br); last2 = [mxp, myp]; if (tool === 'brush' || tool === 'erase') lastBrushPt = [mxp, myp]; return; }
    if (mode === 'smudge') { smudgeDisc(mxp, myp, br, mxp - last2[0], myp - last2[1]); last2 = [mxp, myp]; return; }
    if (mode === 'scatter') { const [lx,ly] = last2, dist = Math.hypot(mxp - lx, myp - ly), step = Math.max(.8, br * .45), n = Math.ceil(dist / step); for (let i = 1; i <= n; i++) scatterDisc(lx + (mxp - lx) * i / n, ly + (myp - ly) * i / n, br); last2 = [mxp, myp]; return; }
    if (mode === 'sculpt') { const [lx,ly] = last2, dist = Math.hypot(mxp - lx, myp - ly), step = Math.max(.8, br * .4), n = Math.ceil(dist / step); for (let i = 1; i <= n; i++) sculptDisc(lx + (mxp - lx) * i / n, ly + (myp - ly) * i / n, br); last2 = [mxp, myp]; return; }
    if (mode === 'climate') { const [lx,ly] = last2, dist = Math.hypot(mxp - lx, myp - ly), step = Math.max(.8, br * .4), n = Math.ceil(dist / step); for (let i = 1; i <= n; i++) climateDisc(lx + (mxp - lx) * i / n, ly + (myp - ly) * i / n, br); last2 = [mxp, myp]; return; }
    if (mode === 'ridgeLine' && ridgeDraw) { const l = ridgeDraw.pts[ridgeDraw.pts.length - 1]; if (Math.hypot(mxp - l[0], myp - l[1]) * k > 4) ridgeDraw.pts.push([mxp, myp]); askC(); return; }
    if (mode === 'gradient' && gradDrag) { gradDrag.x1 = mxp; gradDrag.y1 = myp; askC(); return; }
    if (mode === 'shapeDrag' && shapeDrag) { shapeDrag.x1 = mxp; shapeDrag.y1 = myp; askC(); return; }
    if (mode === 'lasso') { const l = lasso[lasso.length - 1]; if (Math.hypot(mxp - l[0], myp - l[1]) * k > 3) lasso.push([mxp, myp]); askC(); return; }
    if (mode === 'polyFree' && polyDraw) { const l = polyDraw.pts[polyDraw.pts.length - 1]; if (Math.hypot(mxp - l[0], myp - l[1]) * k > 3) polyDraw.pts.push([mxp, myp]); askC(); return; }
    if (mode === 'line') { const l = drawing.pts[drawing.pts.length - 1]; if (Math.hypot(mxp - l[0], myp - l[1]) * k > 3) drawing.pts.push([mxp, myp]); askC(); return; }
    if (mode === 'roadFree' && roadDraw) { const l = roadDraw.pts[roadDraw.pts.length - 1]; if (Math.hypot(mxp - l[0], myp - l[1]) * k > 4) roadDraw.pts.push([mxp, myp]); askC(); return; }
    if (mode === 'drag') {
      const nx = +(mxp - drag.dx).toFixed(drag.group ? 3 : 1), ny = +(myp - drag.dy).toFixed(drag.group ? 3 : 1), ddx = nx - drag.o.x, ddy = ny - drag.o.y;
      drag.o.x = nx; drag.o.y = ny; drag.moved = true;
      if (drag.group && (ddx || ddy)) {
        const mv = pts => pts.map(p => [+(p[0] + ddx).toFixed(4), +(p[1] + ddy).toFixed(4)]);
        for (const P of drag.group.parks) P.pts = mv(P.pts);
        for (const R of drag.group.roads) R.pts = mv(R.pts);
        for (const D of drag.group.districts) D.pts = mv(D.pts);
        for (const F of drag.group.infra) { F.x = +(F.x + ddx).toFixed(3); F.y = +(F.y + ddy).toFixed(3); }
        markRoads();
      }
      askO(); return;
    }
    if (mode === 'dragPt') {
      { const dg = drag.st === 'line' ? 2 : 4; drag.obj.pts[drag.vi] = [+mxp.toFixed(dg), +myp.toFixed(dg)]; } drag.moved = true;
      if (drag.st === 'road' || drag.st === 'park' || drag.st === 'district') markRoads(); else ask();
      return;
    }
    if (tool === 'road') {
      const sn = roadSnap ? VMStreets.snapToRoads(mxp, myp, S.roads, 10 / k) : {snapped:false};
      snapPt = sn.snapped ? [sn.x, sn.y] : null; askC(); return;
    }
    if (['brush','erase','blend','scatter','sculpt','climate','coast','poly','stamp'].includes(tool) || (tool === 'lasso' && shapePts)) askC();
  });

  function up(e) {
    pts.delete(e.pointerId);
    if (mode === 'orbit3d') { drag3d = null; stage.style.cursor = 'grab'; mode = null; return; }
    if (mode === 'pinch') { if (pts.size < 2) mode = null; return; }
    if (mode === 'paint') end();
    if (mode === 'smudge' || mode === 'scatter' || mode === 'climate') endVar();
    if (mode === 'sculpt') {
      endVar();
      if (liveClimate) {
        VMGen.simulateClimate(elevL, moistL, landHalf, EW, EH, {seed:genOpts.seed, windAngleDeg:S.env.wind, raininess:S.env.rain, rainShadow:S.env.shadow, recycle:S.env.recycle ?? 0, wind2Deg:S.env.wind2, wind2Share:S.env.wind2Share});
        VMGen.simulateTemperature(elevL, tempL, landHalf, sdfHalf, EW, EH, {baseTemp:S.env.baseTemp, latGrad:S.env.latGrad, seed:genOpts.seed});
        VMGen.simulateSnowfall(elevL, moistL, tempL, snowL, landHalf, EW, EH, {snowSeason:S.env.snowSeason, seed:genOpts.seed});
        envDirty = true; ask();
      }
    }
    if (mode === 'ridgeLine') {
      const rd = ridgeDraw; ridgeDraw = null;
      if (rd && rd.pts.length > 1) {
        const b = snapBuf();
        if (sculptMode === 'valleyLine') VMGen.sculptValleyLine(elevL, landHalf, EW, EH, rd.pts, {radius:effBrush(), depth:sculptStr * 3.2});
        else VMGen.sculptRidgeLine(elevL, landHalf, EW, EH, rd.pts, {radius:effBrush(), height:sculptStr * 3.8, jaggedness:genOpts.jag, seed:genOpts.seed});
        if (liveClimate) {
          VMGen.simulateClimate(elevL, moistL, landHalf, EW, EH, {seed:genOpts.seed, windAngleDeg:S.env.wind, raininess:S.env.rain, rainShadow:S.env.shadow, recycle:S.env.recycle ?? 0, wind2Deg:S.env.wind2, wind2Share:S.env.wind2Share});
          VMGen.simulateTemperature(elevL, tempL, landHalf, sdfHalf, EW, EH, {baseTemp:S.env.baseTemp, latGrad:S.env.latGrad, seed:genOpts.seed});
          VMGen.simulateSnowfall(elevL, moistL, tempL, snowL, landHalf, EW, EH, {snowSeason:S.env.snowSeason, seed:genOpts.seed});
        }
        envDirty = true; pushFullBuf(b); ask();
      }
      askO();
    }
    if (mode === 'gradient') { const g = gradDrag; gradDrag = null; if (g) applyGradient(g.x0, g.y0, g.x1, g.y1); ask(); }
    if (mode === 'shapeDrag') { const sd = shapeDrag; shapeDrag = null; if (sd) { const ptsS = makeDragShapePts(sd.x0, sd.y0, sd.x1, sd.y1, shapeMode); if (ptsS.length >= 3) fillPoly(ptsS, shapeSoft); } ask(); }
    if (mode === 'lasso') { const l = lasso; lasso = null; if (l && l.length > 2) fillPoly(l, shapeSoft); ask(); }
    if (mode === 'polyFree') { if (polyDraw && polyDraw.pts.length >= 3) { polyDraw.pts = simplify(polyDraw.pts, Math.max(.2, 1.0 / k)); finishPoly(); } else { polyDraw = null; askC(); } }
    if (mode === 'line') { const d = drawing; drawing = null; if (d && d.pts.length > 1) { const sp = simplify(d.pts, Math.max(.35, 1.2 / k)).map(([x,y]) => [+x.toFixed(1), +y.toFixed(1)]); if (sp.length > 1) { const b = snap(), id = 'l' + S.seq++, cnt = S.lines.filter(l => l.kind === lineKind).length + 1; S.lines.push({id, kind:lineKind, name:`${LK[lineKind][0]} ${cnt}`, width:LK[lineKind][1], pts:sp}); sel = {t:'line', id}; pushJson(b); panel(); } } ask(); }
    if (mode === 'roadFree') finishRoad();
    if (mode === 'drag' || mode === 'dragPt') { if (drag.moved) { if (drag.city || drag.st === 'line') markRoads(); pushJson(drag.b); panel(); } drag = null; }
    if (mode === 'pan') panR = null;
    if (mode === 'pan') stage.style.cursor = tool === 'pan' || space ? 'grab' : tool === 'select' ? 'default' : 'crosshair';
    mode = null;
  }
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('pointerleave', () => { mouse = null; snapPt = null; askC(); });
  cv.addEventListener('contextmenu', e => e.preventDefault());
  cv.addEventListener('wheel', e => {
    e.preventDefault(); const p = rel(e), f = e.deltaMode === 1 ? 16 : 1;
    if (mode3d && mesh3d) {
      mesh3d.cam.dist = Math.max(0.42, Math.min(5.5, mesh3d.cam.dist * Math.exp(e.deltaY * f * 0.0011)));
      needGL = true; return;
    }
    if (e.altKey) {
      if (tool === 'stamp') {
        stampRadius = Math.max(12, Math.min(180, Math.round(stampRadius * Math.exp(-e.deltaY * f * 0.0015))));
        const el = $('#stRad'); if (el) el.value = stampRadius; askC(); return;
      }
      if (['brush','erase','blend','scatter','sculpt','climate','coast'].includes(tool)) {
        brush = Math.max(1, Math.min(80, Math.round(brush * Math.exp(-e.deltaY * f * 0.0018))));
        const el = $('#bsz'); if (el) el.value = brush; askC(); return;
      }
    }
    if (e.shiftKey) { px = snapPx(px - (e.deltaX || e.deltaY) * f); ask(); return; }
    if (e.deltaX) { px = snapPx(px - e.deltaX * f); ask(); }
    if (e.deltaY) zoomAt(Math.exp(-e.deltaY * f * (e.ctrlKey ? .007 : .0011)), p[0], p[1]);
  }, {passive:false});

  function readout(x, y) {
    const xi = Math.floor(x), yi = Math.floor(y), r = $('#read');
    if (xi < 0 || yi < 0 || xi >= W || yi >= H) { r.textContent = ''; return; }
    const i = yi * W + xi;
    if (!land[i]) { r.textContent = `Sea · ${geo(x, y)}`; return; }
    const p = P(prov[i]), t = T(terr[i]);
    const ei = Math.min(EH - 1, yi >> 1) * EW + Math.min(EW - 1, xi >> 1);
    const elM = Math.round(((elevL[ei] - 128) / 127) * 3200);
    const tC = Math.round(VMGen.tempByteToC(tempL[ei]));
    const snPct = Math.round((snowL[ei] / 255) * 100);
    const snTxt = snPct > 5 ? ` · Snow ${snPct}%` : '';
    r.textContent = `${p ? p.name : 'No province'} · ${t ? t.name : 'Unpainted'} · ${elM} m · ${tC}°C${snTxt} · ${geo(x, y)}`;
  }
  $('#zin').onclick = () => zoomAt(1.28, cw / 2, ch / 2); $('#zout').onclick = () => zoomAt(1 / 1.28, cw / 2, ch / 2); $('#zfit').onclick = () => { fit(); moved = false; };
  $('#undo').onclick = doUndo; $('#redo').onclick = doRedo;
  window.addEventListener('keydown', e => {
    const typing = e.target.matches('input,textarea,select');
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); return; }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y' && !typing) { e.preventDefault(); doRedo(); return; }
    if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === ' ') { e.preventDefault(); if (!space) { space = true; stage.style.cursor = 'grab'; } return; }
    if (e.key === '3') { toggle3D(); return; }
    if (e.key === 'Enter' && tool === 'lasso' && shapePts) { e.preventDefault(); finishShape(); return; }
    if (e.key === 'Enter' && tool === 'road' && roadDraw) { e.preventDefault(); finishRoad(); return; }
    if (e.key === 'Enter' && tool === 'poly' && polyDraw) { e.preventDefault(); finishPoly(); return; }
    if (e.key === 'Backspace') {
      if (tool === 'lasso' && shapePts && shapePts.length) { e.preventDefault(); shapePts.pop(); if (!shapePts.length) shapePts = null; askC(); return; }
      if (tool === 'road' && roadDraw && roadDraw.pts.length) { e.preventDefault(); roadDraw.pts.pop(); if (!roadDraw.pts.length) roadDraw = null; askC(); return; }
      if (tool === 'poly' && polyDraw && polyDraw.pts.length) { e.preventDefault(); polyDraw.pts.pop(); if (!polyDraw.pts.length) polyDraw = null; askC(); return; }
    }
    const lk = e.key.toLowerCase();
    if (tool === 'stamp' && (lk === 'q' || lk === 'e')) {
      stampAngle += (lk === 'q' ? -1 : 1) * (Math.PI / 12); askC(); return;
    }
    const m = {v:'select',h:'pan',l:'lasso',b:'brush',s:'scatter',d:'gradient',e:'erase',g:'blend',f:'fill',i:'pick',x:'stamp',u:'sculpt',m:'climate',w:'coast',r:'line',k:'road',p:'poly',c:'city',t:'label'}[lk];
    if (m) { setTool(m); return; }
    if (e.key === '[') { if (tool === 'stamp') stampRadius = Math.max(12, stampRadius - 6); else brush = Math.max(1, brush - 2); opts(); askC(); }
    if (e.key === ']') { if (tool === 'stamp') stampRadius = Math.min(180, stampRadius + 6); else brush = Math.min(80, brush + 2); opts(); askC(); }
    if ((e.key === 'Delete' || e.key === 'Backspace') && sel) { e.preventDefault(); delSel(); }
    if (e.key === 'Escape') { if (mode3d) { toggle3D(false); return; } lasso = null; shapePts = null; shapeDrag = null; drawing = null; roadDraw = null; polyDraw = null; ridgeDraw = null; gradDrag = null; pending = null; sel = null; selVi = -1; panel(); opts(); ask(); }
  });
  window.addEventListener('keyup', e => { if (e.key === ' ') { space = false; setTool(tool); } });
  function focusName() { setTimeout(() => { const sn = $('#sn'); if (sn) { sn.focus(); sn.select(); } }, 60); }
  let toastT = 0; function toast(s) { const t = $('#toast'); t.textContent = s; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 2200); }

  /* ---------- import / export ---------- */
  function importText(txt) { let o; try { o = JSON.parse(txt); } catch (e) { return toast('That isn’t a valid map file'); } const b = snapBuf(); try { load(o); } catch (e) { return toast(e.message || 'Couldn’t read that map'); } pushFullBuf(b); }
  $('#file').onchange = e => { const f = e.target.files[0]; if (!f) return; const r = new FileReader(); r.onload = () => importText(r.result); r.readAsText(f); e.target.value = ''; };
  function saveLink(name, blob) { const a = document.createElement('a'), u = URL.createObjectURL(blob); a.href = u; a.download = name; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 5000); toast('Downloaded ' + name); }
  function exportJson() { saveLink(MAPID + '-map.json', new Blob([JSON.stringify(serial())], {type:'application/json'})); }
  function renderExport() {
    const mx = PT ? Math.min(gl.getParameter(gl.MAX_RENDERBUFFER_SIZE), gl.getParameter(gl.MAX_VIEWPORT_DIMS)[0]) : 0, s = Math.max(1, Math.min(3, Math.floor(mx / W))), c = exportGL(s), x = c.getContext('2d');
    const t = {x:0, y:0, k:s}; drawInset(x, t); drawVectors(x, t, false);
    const f = s / 2, EW2 = W * 2, EH2 = H * 2; x.save(); x.scale(f, f);
    x.textAlign = 'left'; x.textBaseline = 'top'; x.fillStyle = '#fff'; x.font = `700 ${42}px "Barlow Condensed",Barlow,sans-serif`;
    if ('letterSpacing' in x) x.letterSpacing = '4px'; x.fillText((S.title || '').toUpperCase(), 28, 26); if ('letterSpacing' in x) x.letterSpacing = '0px';
    x.font = '500 20px Barlow,sans-serif'; x.fillStyle = '#b9c6d2'; x.fillText(V.provFill && S.provinces.length ? `${S.provinces.length} provinces` : `${V.mode.toUpperCase()} view`, 30, 76);
    let sy = EH2 - 44;
    if (V.terrain && V.mode === 'sat') {
      const used = S.terrains.filter(o => (stat.t[o.id] || 0) > 1);
      if (used.length) {
        const x0 = EW2 - 400, y0 = EH2 - 36 - used.length * 30; sy = y0 - 90;
        x.fillStyle = 'rgba(6,10,16,.66)'; x.fillRect(x0 - 16, y0 - 46, 384, used.length * 30 + 62);
        x.fillStyle = '#fff'; x.font = '700 20px Barlow Condensed,Barlow,sans-serif'; x.fillText('TERRAIN', x0, y0 - 36);
        used.forEach((o, i) => { x.fillStyle = o.color; x.fillRect(x0, y0 + i * 30, 26, 20); x.strokeStyle = 'rgba(255,255,255,.5)'; x.lineWidth = 1; x.strokeRect(x0 + .5, y0 + i * 30 + .5, 25, 19); x.fillStyle = '#fff'; x.font = '500 18px Barlow,sans-serif'; x.fillText(o.name, x0 + 38, y0 + i * 30); });
      }
    }
    scaleBar(x, {x:0, y:0, k:2}, EW2 - 400, sy, 1.6); x.restore(); return c;
  }
  function exportPng() {
    renderExport().toBlob(b => { if (b) saveLink(MAPID + '-map.png', b); else toast('Couldn’t create the image'); }, 'image/png');
  }

  /* ---------- start ---------- */
  colors(); relAll(); raster(); stats(); panel(); setTool('brush'); btns();
  try { const l = JSON.parse(localStorage.getItem(KEY) || 'null'); if (l) { const m = JSON.parse(l.meta); load({...m, prov:l.pr, terr:l.te, blend:l.bl, land:l.ln || '', envPng:l.envPng || '', env2Png:l.env2Png || ''}, true); } } catch (e) {}
  postState(); connect();
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(ask);
})();
