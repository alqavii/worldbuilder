'use strict';
/* Military forces planner for the world map: place aircraft, tankers, ships, submarines and missile batteries from
   ARSENAL (arsenal.js) on the globe and see their combat radius, ferry range, strike reach, missile rings, radar
   coverage, tanker-extended reach, and who can hit whom. Deployments are scenarios kept only in this browser;
   a scenario is shared by sending a link or a file, which adds a copy for whoever opens it.
   Runs after core.js and registers itself as a panel tool; uses core's map, helpers and settings (map, O, saveO, setData,
   dest, circle…) and its countries (lands.js): every country's capitals, ports and bases are bases here. */
(()=>{
const A=ARSENAL,W=A.weapons,PL=new Map(A.platforms.map(p=>[p.id,p])),CTY=new Map(A.countries.map(c=>[c.id,c]));
const SIDES={blue:{n:'Blue',col:'#4da3ff'},red:{n:'Red',col:'#ff5a5a'},green:{n:'Green',col:'#5fd18b'},neutral:{n:'Neutral',col:'#d9c27a'}};
const GROUP={icbm:'strat',bm:'bal',hgv:'bal',rkt:'bal',lacm:'cru',arm:'cru',glide:'cru',bomb:'cru',asm:'ash',sam:'ad',bmd:'ad',laser:'ad',aam:'aam',torp:'tor'};
const KCOL=WEAPON_COL;
const KLAB={icbm:'ICBM / SLBM',bm:'Ballistic missile',hgv:'Hypersonic missile',rkt:'Guided rocket',lacm:'Land-attack cruise missile',arm:'Anti-radiation missile',
  glide:'Glide bomb',bomb:'Gravity bomb',asm:'Anti-ship missile',sam:'Surface-to-air missile',bmd:'Missile-defence interceptor',laser:'Laser weapon',aam:'Air-to-air missile',torp:'Torpedo'};
const RK=[['rad','Combat radius','#9fb0bc'],['fer','Ferry range','#9fb0bc'],['str','Strike reach','#ffb703'],['tnk','Tanker reach','#ffe066'],['wing','Carrier air wings','#9fb0bc'],
  ['sen','Radar coverage','#7bdff2'],['day','One day’s sailing','#ffffff'],['strat','ICBM / SLBM',KCOL.icbm],['bal','Ballistic & hypersonic',KCOL.bm],['cru','Cruise missiles',KCOL.lacm],
  ['ash','Anti-ship',KCOL.asm],['ad','Air & missile defence',KCOL.sam],['tor','Torpedoes',KCOL.torp]];
const RDEF={rad:true,fer:false,str:true,tnk:true,wing:true,sen:false,day:false,strat:false,bal:true,cru:true,ash:true,ad:true,tor:false};
const CATS={fighter:'Fighter',bomber:'Bomber',aew:'Early warning',mpa:'Maritime patrol',drone:'Drone',tanker:'Tanker',carrier:'Carrier',lhd:'Amphibious',cruiser:'Cruiser',
  destroyer:'Destroyer',frigate:'Frigate',corvette:'Corvette',ssn:'Attack submarine',ssgn:'Cruise-missile submarine',ssbn:'Ballistic-missile submarine',ssk:'Diesel submarine',
  icbm:'ICBM',bm:'Ballistic missiles',cm:'Cruise missiles',coastal:'Coastal defence',sam:'Air defence',mlrs:'Rockets',launch:'Launch point'};
const TABS={air:p=>p.d==='air'&&p.cat!=='tanker',tanker:p=>p.cat==='tanker',sea:p=>p.d==='sea',sub:p=>p.d==='sub',land:p=>p.d==='land'};
const ICON={fighter:'M10 1l1.3 6 6.7 4v1.5l-6.7-1.7-.3 4.2 2.5 2v1L10 17.2 6.5 18v-1l2.5-2-.3-4.2L2 12.5V11l6.7-4z',
  bomber:'M10 4l9 9-3 1-3-1.5-3 2-3-2-3 1.5-3-1z',
  transport:'M9.2 1.5h1.6l.4 6.5 7.8 3v1.6l-7.8-1.4-.3 5.3 2.6 1.6v1.1l-3.5-.8-3.5.8v-1.1l2.6-1.6-.3-5.3-7.8 1.4V11l7.8-3z',
  drone:'M9.5 4h1l.3 4 8.2 1.2v1.2l-8.2.3-.3 5 2 1v.8H7.5v-.8l2-1-.3-5-8.2-.3V9.2l8.2-1.2z',
  carrier:'M6.5 2h6l1.5 3v11.5L12.5 18h-6L5.5 16.5V5z',lhd:'M7 2h6l1 2v13l-1 1H7l-1-1V4z',
  ship:'M10 1.5c2.5 2.5 3 5.5 3 8.5v7l-1 1.5H8L7 17v-7c0-3 .5-6 3-8.5z',
  sub:'M10 2c2 0 2.5 3 2.5 6v7c0 2-1 3.5-2.5 3.5S7.5 17 7.5 15V8c0-3 .5-6 2.5-6z',
  missile:'M15.5 2.5l2 2-8.5 8.5-3 .5.5-3zM5.5 12.5l2 2L4 18H2v-2z',
  sam:'M6 2.5l1.5 3V14h-3V5.5zM14 2.5l1.5 3V14h-3V5.5zM3 15.5h14V18H3z',
  coastal:'M14.5 2.5l2 2-7 7-2.5.5.5-2.5zM2 15c2-1.5 3-1.5 5 0s3 1.5 5 0 3-1.5 5 0v2.5c-2-1.5-3-1.5-5 0s-3 1.5-5 0-3-1.5-5 0z',
  mlrs:'M3 9h14v6H3zM4 4.5l10 2.5v1.5L4 6zM3 16h3v2H3zM14 16h3v2h-3z'};
const ICAT={fighter:'fighter',bomber:'bomber',tanker:'transport',mpa:'transport',aew:'transport',drone:'drone',carrier:'carrier',lhd:'lhd',cruiser:'ship',destroyer:'ship',
  frigate:'ship',corvette:'ship',ssn:'sub',ssgn:'sub',ssbn:'sub',ssk:'sub',icbm:'missile',bm:'missile',cm:'missile',launch:'missile',sam:'sam',coastal:'coastal',mlrs:'mlrs'};

/* ---------- helpers ---------- */
const rid=()=>Math.random().toString(36).slice(2,9);
const kmOf=w=>w.nmi?w.nmi*NMI:w.r;
/* launch conditions: an aircraft's altitude and speed, its target's altitude, and (for anti-ship missiles) whether they
   fly low the whole way; flyout.js turns these into the range each weapon really has */
const FT=.3048,DEF={alt:35000,mach:.9,salt:30000};
const shooter=P=>P.d==='air'&&P.cat!=='tanker';
function cond(u,P){u=u||{};const air=P.d==='air',h=(u.alt??DEF.alt)*FT;
  return{air,h,M:u.mach??DEF.mach,ht:air?(u.talt==null?h:u.talt*FT):(u.talt??DEF.salt)*FT,lo:!!u.lo,mast:P.mast||(P.d==='sea'?25:10)}}
const rng=(u,P,w)=>FLY.range(w,kmOf(w),cond(u,P));
const effKm=(u,P,w)=>rng(u,P,w).km;
const ftTxt=f=>`${fmt(f)} ft`;
const sn=P=>P.n.split(' (')[0];
const wsn=w=>w.n.replace(/\s*\(.*\)$/,'');
const plat=t=>{if(String(t).startsWith('w:')){const id=t.slice(2),w=W[id];return w&&{id:t,c:[],d:'land',cat:'launch',n:wsn(w)+' launch point',role:KLAB[w.k],w:[id],sq:1}}return PL.get(t)};
const svg=P=>{const ic=ICON[ICAT[P.cat]||'missile'];let x='';
  if(P.cat==='aew')x='<ellipse cx="10" cy="9.6" rx="5.2" ry="1.9" fill="#0b1118" stroke="currentColor" stroke-width="1.3"/>';
  if(P.cat==='tanker')x='<path d="M16.2 13.6c1 1.4 1.6 2.3 1.6 3a1.6 1.6 0 01-3.2 0c0-.7.6-1.6 1.6-3z"/>';
  if(P.d==='sub')x='<rect x="9" y="6" width="2" height="4" rx="1" fill="#0b1118"/>';
  return `<svg viewBox="0 0 20 20" aria-hidden="true"><path d="${ic}"/>${x}</svg>`};
function brgTo(a,b){const p1=rad(a[1]),p2=rad(b[1]),dl=rad(b[0]-a[0]);return (deg(Math.atan2(Math.sin(dl)*Math.cos(p2),Math.cos(p1)*Math.sin(p2)-Math.sin(p1)*Math.cos(p2)*Math.cos(dl)))+360)%360}
function tmin(w){const km=kmOf(w);if(w.kn)return km/(w.kn*1.852)*60;if(w.m)return km/(w.m*1225)*60;if(['icbm','bm','hgv','rkt'].includes(w.k))return .3*Math.sqrt(km);return 0}
const fmtMin=m=>m<1?'<1 min':m<90?`${Math.round(m)} min`:`${Math.floor(m/60)} h ${String(Math.round(m%60)).padStart(2,'0')} min`;
const compat=(tk,ar)=>!!ar&&(tk==='both'||tk===ar);
const AR={boom:'Boom receptacle',probe:'Probe (hose and drogue)'},TK={boom:'Boom',probe:'Hose and drogue',both:'Boom and drogue'};

/* ---------- this browser's scenarios ----------
   Scenarios live only in this browser (localStorage), so trying things out never changes anyone else's map.
   To share one, send a link (the scenario is packed into the address after #share=) or a file; opening
   either adds a copy to that browser, and the two copies are independent from then on. */
const LKEY='vennsa-world-forces-v2',OLD='vennsa-world-forces-v1',COPIED='vennsa-world-forces-shared-copied';
const blank=()=>({v:0,scen:[]});
const clone=o=>JSON.parse(JSON.stringify(o));
const canon=o=>JSON.stringify(o,(k,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.entries(v).sort((a,b)=>a[0]<b[0]?-1:1)):v);
const same=(a,b)=>canon(a)===canon(b);
const okXY=p=>Array.isArray(p)&&p.length>=2&&Number.isFinite(+p[0])&&Number.isFinite(+p[1]);
function cleanSides(x){const o={};if(x&&typeof x==='object')for(const [c,s] of Object.entries(x))if(SIDES[s])o[c]=s;return o}
/* scenarios from this browser, a file or a link, made safe to draw (unknown kit is kept, just not drawn).
   Sides belong to each scenario; older data kept one set for all, which every scenario now starts from. */
function clean(d){if(!d||typeof d!=='object'||!Array.isArray(d.scen))return null;
  const all=cleanSides(d.sides),out={v:+d.v||0,scen:[]},ids=new Set();
  for(const s of d.scen){if(!s||typeof s!=='object')continue;let id=String(s.id||'')||rid();if(ids.has(id))id=rid();ids.add(id);
    const us=[],uids=new Set();
    for(const u of Array.isArray(s.units)?s.units:[]){if(!u||typeof u!=='object'||typeof u.t!=='string'||!okXY(u.p))continue;
      const v={...u,id:String(u.id||'')||rid(),c:String(u.c||''),p:[+u.p[0],+u.p[1]],n:Math.max(1,Math.min(999,Math.round(+u.n)||1))};
      if(uids.has(v.id))v.id=rid();uids.add(v.id);if('o' in v){if(okXY(v.o))v.o=[+v.o[0],+v.o[1]];else delete v.o}if('off' in v&&!Array.isArray(v.off))delete v.off;
      for(const k of ['lab','at'])if(k in v&&typeof v[k]!=='string')delete v[k];
      for(const [k,lo,hi] of [['alt',0,80000],['mach',.1,4],['talt',0,80000]])if(k in v){const x=+v[k];if(v[k]===null||!Number.isFinite(x))delete v[k];else v[k]=Math.max(lo,Math.min(hi,x))}
      if('lo' in v)v.lo=!!v.lo;if('wr' in v)v.wr=Array.isArray(v.wr)?v.wr.filter(x=>typeof x==='string').slice(0,40):[];us.push(v)}
    out.scen.push({id,name:String(s.name||'Untitled').slice(0,60),sides:{...all,...cleanSides(s.sides)},units:us})}
  return out}

const readLocal=k=>{try{return JSON.parse(localStorage.getItem(k)||'null')}catch(e){return null}};
let DOC=blank(),localOk=true,dragging=false,behind=false;
const hadOld=!!readLocal(OLD);
{const d=clean(readLocal(LKEY));if(d)DOC=d;else{const o=clean(readLocal(OLD)?.doc);if(o){DOC=o;keepLocal()}}}   // the old synced copy, kept on
function keepLocal(){try{localStorage.setItem(LKEY,JSON.stringify(DOC));localOk=true}catch(e){localOk=false}saveNote()}
/* another tab in this browser saved: show its version (each tab saves on every change, so it's the newest) */
addEventListener('storage',e=>{if(e.key!==LKEY||!e.newValue)return;try{const d=clean(JSON.parse(e.newValue));if(!d||same(d.scen,DOC.scen))return;DOC=d;show()}catch(err){}});
Object.assign(O,{fo:!!O.fo,foR:{...RDEF,...(O.foR||{})},foMode:O.foMode||'all',foBases:O.foBases!==false,foCty:CTY.has(O.foCty)?O.foCty:'USA',foTab:O.foTab||'air',foQ:''});
const scen=()=>DOC.scen.find(s=>s.id===O.foScen)||DOC.scen[0]||null;
const units=()=>scen()?.units||[];
const byId=id=>units().find(u=>u.id===id);
const sideOf=c=>scen()?.sides?.[c]||CTY.get(c)?.side||'neutral';
const sideCol=c=>SIDES[sideOf(c)]?.col||SIDES.neutral.col;
const hostile=(a,b)=>{const x=sideOf(a),y=sideOf(b);return x!==y&&x!=='neutral'&&y!=='neutral'};
function ensureScen(){if(!DOC.scen.length){const s={id:rid(),name:'Scenario 1',sides:{},units:[]};DOC.scen.push(s);O.foScen=s.id;saveO()}return scen()}

function commit(){DOC.v=Date.now();keepLocal()}
/* someone typing in the unit card or dragging a marker keeps their view; it catches up when they stop */
const typing=()=>{const a=document.activeElement;return !!a&&a.matches('input:not([type=checkbox]),textarea')&&!!a.closest('#fcard,#foName')};
function show(){if(dragging||typing()){behind=true;return}behind=false;if(sel&&!byId(sel))sel=null;render()}
const FO_HTML=`<p class="note" id="foSave" style="margin-top:0"></p>
  <h3>Scenario</h3>
  <select class="f" id="foScen" aria-label="Scenario"></select>
  <input class="f" id="foName" aria-label="Scenario name" maxlength="60">
  <div class="row" style="margin-top:6px"><button class="btn" id="foNew">New</button><button class="btn" id="foCopy">Copy</button><button class="btn" id="foDel">Delete</button><button class="btn" id="foShare" title="Copy a link that adds a copy of this scenario for whoever opens it">Share link</button></div>
  <input class="f" id="foLink" readonly hidden aria-label="Share link"><p class="note warn" id="foLinkNote"></p>
  <select class="f" id="foPreset" aria-label="Load a preset"></select>
  <h3>Add a unit</h3>
  <div class="ctys" id="foCty" role="group" aria-label="Country"></div>
  <div class="seg" id="foTab"><button data-t="air">Aircraft</button><button data-t="tanker">Tankers</button><button data-t="sea">Ships</button><button data-t="sub">Subs</button><button data-t="land">Ground</button><button data-t="wpn">Missiles</button></div>
  <input class="f" id="foQ" type="search" placeholder="Search this country’s kit…" aria-label="Search">
  <ul class="lst" id="foCat"></ul>
  <p class="note" id="foHint"></p>
  <h3>Rings</h3>
  <div class="seg" id="foMode"><button data-m="all">All units</button><button data-m="sel">Selected only</button><button data-m="none">None</button></div>
  <div class="chips" id="foRings"></div>
  <label class="ck" style="margin-top:6px"><input type="checkbox" id="foBases"> Show known bases</label>
  <h3>Deployed <span id="foCount"></span></h3>
  <ul class="lst" id="foDep"></ul>
  <details><summary>Sides</summary><div id="foSides"></div><p class="note">Sides are set per scenario. Units on different sides (other than Neutral) are treated as hostile for the “can hit” checks.</p></details>
  <details id="foBak"><summary>Files and backups</summary>
    <div class="row" style="margin-top:6px"><button class="btn" id="foExport">Export all to a file</button><button class="btn" id="foImport">Import a file…</button><input type="file" id="foFile" accept=".json,application/json" hidden></div>
    <p class="note">Scenarios live only in this browser, so clearing its site data deletes them: export a file now and then to keep a backup, or to share several at once. Importing adds the file’s scenarios as new ones; nothing already here is replaced.</p>
  </details>
  <p class="note">Aircraft rings are drawn from their base: combat radius (out and back), strike reach (radius plus their longest stand-off weapon) and, with a friendly tanker in range, reach after refuelling at the tanker’s orbit. Ships, subs and batteries show each weapon’s range. Real-world figures are open-source, unclassified approximations; “est.” marks estimates.</p>`;
let foLive=false;
tool({id:'fo',title:'Military forces',order:50,html:FO_HTML,toggled:on=>onToggle(on),draw:()=>{if(foLive)drawBases()}});
document.addEventListener('focusout',()=>setTimeout(()=>{if(behind)show()},0));
function saveNote(){const el=$('#foSave');if(!el)return;
  el.textContent=localOk?'Kept in this browser only: nobody else sees these scenarios unless you send them a share link or a file.'
    :'Not saved: this browser’s storage is full. Export to a file now (under Files and backups), then delete some scenarios.';
  el.classList.toggle('warn',!localOk)}

/* ---------- map layers ---------- */
for(const k of ['fring','fline','fbase'])if(!data[k])data[k]=EMPTY;
const FL=['fo-fill','fo-l-solid','fo-l-dash','fo-l-dot','fo-link-dash','fo-link-solid','fo-base-dot','fo-base-lab','fo-lab'];
function addLayers(){for(const k of ['fring','fline','fbase'])if(!map.getSource(k))map.addSource(k,{type:'geojson',data:data[k]});
  if(map.getLayer('fo-fill'))return;
  const halo={'text-halo-color':'rgba(0,0,0,.85)','text-halo-width':1.4},op=['case',['==',['get','dim'],1],.28,.95];
  map.addLayer({id:'fo-fill',type:'fill',source:'fring',filter:['all',['==',['geometry-type'],'Polygon']],paint:{'fill-color':['get','col'],'fill-opacity':.07}});
  for(const [st,da] of [['solid',null],['dash',[4,3]],['dot',[1,2.2]]]){const paint={'line-color':['get','col'],'line-width':['get','w'],'line-opacity':op};if(da)paint['line-dasharray']=da;
    map.addLayer({id:'fo-l-'+st,type:'line',source:'fring',filter:['all',['==',['geometry-type'],'LineString'],['==',['get','st'],st]],layout:{'line-cap':'round'},paint})}
  map.addLayer({id:'fo-link-dash',type:'line',source:'fline',filter:['==',['get','st'],'dash'],paint:{'line-color':['get','col'],'line-width':2,'line-dasharray':[2,2]}});
  map.addLayer({id:'fo-link-solid',type:'line',source:'fline',filter:['==',['get','st'],'solid'],layout:{'line-cap':'round'},paint:{'line-color':['get','col'],'line-width':1.8,'line-opacity':.9}});
  map.addLayer({id:'fo-base-dot',type:'circle',source:'fbase',paint:{'circle-radius':['interpolate',['linear'],['zoom'],1,2.2,6,4.5],'circle-color':['get','col'],'circle-stroke-color':'#0b1118','circle-stroke-width':1.2,'circle-opacity':.85}});
  map.addLayer({id:'fo-base-lab',type:'symbol',source:'fbase',minzoom:4.2,layout:{'text-field':['get','n'],'text-font':FONT,'text-size':11,'text-anchor':'top','text-offset':[0,.6],'text-optional':true},paint:{'text-color':'#d7e0e6',...halo}});
  map.addLayer({id:'fo-lab',type:'symbol',source:'fring',filter:['==',['geometry-type'],'Point'],layout:{'text-field':['get','lab'],'text-font':FONT,'text-size':11.5},paint:{'text-color':['get','col'],'text-opacity':op,...halo}})}
/* core runs this after it re-adds its own layers (first load and every basemap change) */
onOverlays(addLayers);
map.on('click','fo-base-dot',e=>{if(arm)return;const f=e.features[0].properties;
  popup.setLngLat(e.lngLat).setHTML(`<b>${esc(f.n)}</b><br><small>${esc(f.cty)} · ${esc(f.k)} base</small>`).addTo(map)});
map.on('mouseenter','fo-base-dot',()=>{if(!arm)map.getCanvas().style.cursor='pointer'});map.on('mouseleave','fo-base-dot',()=>{if(!arm)map.getCanvas().style.cursor=''});

/* ---------- bases ---------- */
/* every country's capitals, ports and bases (from its map editor); a country with none shows its capital */
function landBases(){const out=[];for(const L of LANDS){const c=L.country||L.id.toUpperCase();let n=0;
  for(const p of placesOf(L))if(['base','port','capital'].includes(p.kind)){out.push({n:p.name,p:p.p,k:p.kind==='port'?'naval':p.kind==='base'?'military':'capital',c:[c]});n++}
  if(!n){const cap=capitalOf(L);out.push({n:cap.name,p:cap.p,k:'capital',c:[c]})}}return out}
const allBases=()=>A.bases.concat(landBases());
function drawBases(){if(!O.fo||!O.foBases){setData('fbase',EMPTY);return}
  setData('fbase',{type:'FeatureCollection',features:allBases().map(b=>({type:'Feature',properties:{n:b.n,k:b.k,cty:b.c.map(c=>CTY.get(c)?.n||c).join(', '),col:CTY.get(b.c[0])?.col||'#ccc'},geometry:{type:'Point',coordinates:ll(b.p)}}))})}
/* a preset unit's position: a base name, a point, or {v} relative to the unit's own country (lands.js):
   v 'port' / 'base' = its i-th port or base, 'veridia' / 'island' = its outlying island, otherwise its capital; km/brg offset it */
function locate(w,cty){if(Array.isArray(w))return w;const L=LANDS.find(L=>L.country===cty)||LANDS[0],cap=capitalOf(L).p;
  const isle=()=>{const P=placesOf(L).filter(p=>p.region!=='main'&&p.kind!=='centre');return P.length?P[0].p:L.regionIds.filter(r=>r!=='main'&&hasRegion(L,r)).map(r=>[L.G[r].lon,L.G[r].lat])[0]||cap};
  if(typeof w==='string'){const b=allBases().find(b=>b.n===w);return b?b.p:cap}
  let p;if(w.v==='veridia'||w.v==='island')p=isle();else if(w.v==='port'||w.v==='base'){const P=placesOf(L).filter(p=>p.kind===w.v);p=P.length?P[(w.i||0)%P.length].p:[cap,isle()][(w.i||0)%2]}else p=cap;
  return w.km?dest(p,w.brg||0,w.km):p}

/* ---------- markers ---------- */
const MK=new Map();let sel=null,arm=null;
function stacks(){const g=new Map(),off=new Map();for(const u of units()){const k=u.p[0].toFixed(3)+','+u.p[1].toFixed(3);if(!g.has(k))g.set(k,[]);g.get(k).push(u.id)}
  for(const ids of g.values()){const n=ids.length,cols=Math.min(n,4);ids.forEach((id,i)=>off.set(id,[((i%cols)-(cols-1)/2)*34,Math.floor(i/cols)*34]))}return off}
function unitLabel(u,P){return u.lab||sn(P)}
function markers(){const keep=new Set();if(O.fo){const off=stacks();
  for(const u of units()){const P=plat(u.t);if(!P)continue;keep.add(u.id);let m=MK.get(u.id);
    if(!m){const el=document.createElement('div');el.className='fu';el.dataset.id=u.id;
      el.addEventListener('click',ev=>{ev.stopPropagation();select(el.dataset.id===sel?null:el.dataset.id)});
      const mk=new maplibregl.Marker({element:el,anchor:'center',draggable:true}).setLngLat(ll(u.p)).addTo(map);
      mk.on('dragstart',()=>{dragging=true;select(u.id,true)});
      mk.on('drag',()=>{const x=byId(u.id);if(!x)return;const q=mk.getLngLat();x.p=[q.lng,q.lat];x.at=null;soon()});
      mk.on('dragend',()=>{dragging=false;mk.setOffset([0,0]);const x=byId(u.id);if(x)x.p=[mk.getLngLat().lng,mk.getLngLat().lat];commit();render()});
      m={mk,el};MK.set(u.id,m)}
    const c=CTY.get(u.c);
    m.el.classList.toggle('sel',u.id===sel);for(const d of ['air','sea','sub','land'])m.el.classList.toggle('d-'+d,P.d===d);m.el.style.setProperty('--s',sideCol(u.c));m.el.title=`${unitLabel(u,P)} · ${P.n} (${c?.n||u.c}) — click for details, drag to move`;
    const html=`<span class="fi">${svg(P)}${u.n>1?`<b class="fn">${u.n>999?'999+':u.n}</b>`:''}</span><span class="fl">${esc(c?.short||u.c)} · ${esc(unitLabel(u,P))}</span>`;
    if(m.html!==html){m.el.innerHTML=html;m.html=html}
    if(!dragging){m.mk.setLngLat(ll(u.p));m.mk.setOffset(off.get(u.id)||[0,0])}
    /* tanker orbit handle */
    const oid='o:'+u.id;
    if(P.cat==='tanker'){keep.add(oid);if(!u.o)u.o=defaultOrbit(u.p,P);let om=MK.get(oid);
      if(!om){const el=document.createElement('div');el.className='fo-orbit';el.title='Tanker orbit: drag to move where the tanker waits';el.innerHTML='<i></i>';
        el.addEventListener('click',ev=>{ev.stopPropagation();select(u.id)});
        const mk=new maplibregl.Marker({element:el,anchor:'center',draggable:true}).setLngLat(ll(u.o)).addTo(map);
        mk.on('dragstart',()=>{dragging=true});
        mk.on('drag',()=>{const x=byId(u.id);if(!x)return;const q=mk.getLngLat();x.o=[q.lng,q.lat];soon()});
        mk.on('dragend',()=>{dragging=false;commit();render()});om={mk,el};MK.set(oid,om)}
      if(!dragging)om.mk.setLngLat(ll(u.o));om.el.style.setProperty('--s',sideCol(u.c))}}}
  for(const [id,m] of [...MK])if(!keep.has(id)){m.mk.remove();MK.delete(id)}}
function defaultOrbit(p,P){const c=map.getCenter(),cc=[c.lng,c.lat],far=distKm(p,cc)>300;return dest(p,far?brgTo(p,cc):90,Math.min((P.tk?.r||1000)*.5,900))}

/* ---------- reach ---------- */
const targetCode=P=>P.d==='sea'?'S':P.d==='sub'?'U':'L';
/* the furthest this platform can hit a target of the given kind, measured from where it sits (aircraft: from base) */
function reachOf(P,code,u){let b=null;const up=(km,via)=>{if(!b||km>b.km)b={km,via}};if(!P)return null;
  if(P.d==='air'){if(P.cat==='tanker'||!P.r)return null;for(const id of P.w||[]){const w=W[id];if(!w||w.k==='aam'||!w.vs.includes(code))continue;up(P.r+effKm(u,P,w),`${sn(P)} + ${wsn(w)}`)}}
  else{for(const id of P.w||[]){const w=W[id];if(w&&w.vs.includes(code))up(effKm(u,P,w),wsn(w))}for(const pid of P.wing||[]){const r=reachOf(PL.get(pid),code);if(r)up(r.km,'air wing: '+r.via)}}
  return b}
function strikeW(P,u){let b=null,bk=0;for(const id of P.w||[]){const w=W[id];if(!w||['aam','sam','bmd','laser','torp'].includes(w.k))continue;const k=effKm(u,P,w);if(!b||k>bk){b=w;bk=k}}return b&&{w:b,km:bk}}
function analyse(u){const P=plat(u.t),code=targetCode(P),out={threats:[],targets:[],cover:[]};
  for(const v of units()){if(v.id===u.id)continue;const Q=plat(v.t);if(!Q)continue;const d=distKm(u.p,v.p);
    if(hostile(u.c,v.c)){const r=reachOf(Q,code,v);if(r&&d<=r.km)out.threats.push({u:v,Q,d,r});const t=reachOf(P,targetCode(Q),u);if(t&&d<=t.km)out.targets.push({u:v,Q,d,r:t})}
    else if(sideOf(u.c)===sideOf(v.c)){let best=null,bk=0;for(const id of Q.w||[]){const w=W[id];if(!w||(w.k!=='sam'&&w.k!=='bmd'))continue;const k=effKm(v,Q,w);if(k>=d&&(!best||k>bk)){best=w;bk=k}}if(best)out.cover.push({u:v,Q,d,w:best,km:bk})}}
  if(P.w)for(const id of P.w){const w=W[id];if(w&&(w.k==='sam'||w.k==='bmd')){out.cover.unshift({u,Q:P,d:0,w,km:effKm(u,P,w)});break}}
  for(const k of ['threats','targets'])out[k].sort((a,b)=>(a.d/a.r.km)-(b.d/b.r.km));return out}
function tankersFor(u,P){if(P.d!=='air'||P.cat==='tanker'||!P.r)return[];const out=[];
  for(const t of units()){const T=plat(t.t);if(!T||T.cat!=='tanker'||sideOf(t.c)!==sideOf(u.c))continue;const o=t.o||t.p,dT=distKm(t.p,o),dA=distKm(u.p,o);
    const why=!compat(T.tk.t,P.ar)?(P.ar?`needs ${P.ar==='boom'?'a boom':'a drogue'}`:'can’t refuel in the air'):dT>T.tk.r?'tanker orbit is beyond its own range':dA>P.r?'orbit is beyond this aircraft’s radius':'';
    out.push({t,T,o,dA,ok:!why,why,reach:dA+P.r})}
  return out.sort((a,b)=>b.ok-a.ok||b.reach-a.reach)}

/* ---------- rings ---------- */
let soonF=0;function soon(){if(soonF)return;soonF=requestAnimationFrame(()=>{soonF=0;rings();if(sel)card()})}
function rings(){const F=[],L=[];if(!O.fo){setData('fring',EMPTY);setData('fline',EMPTY);return}
  const R=O.foR,mode=O.foMode,tankDone=new Set();
  for(const u of units()){const P=plat(u.t);if(!P)continue;const isSel=u.id===sel,on=k=>!(u.off||[]).includes(k),side=sideCol(u.c);
    const showR=!u.hide&&(mode==='all'||(mode==='sel'&&isSel)),dim=sel&&!isSel?1:0,lw=isSel?2.4:1.4;let k=0;
    const add=(c,km,col,st,lab,w)=>{km=Math.min(km,19900);if(km<=0)return;const pts=circle(c,km,km>3000?220:150);
      F.push({type:'Feature',properties:{col,st,w:w||lw,dim},geometry:{type:'LineString',coordinates:pts}});
      if(isSel&&km<9000&&st!=='dot')F.push({type:'Feature',properties:{col,dim:0},geometry:{type:'Polygon',coordinates:[pts]}});
      F.push({type:'Feature',properties:{col,lab,dim},geometry:{type:'Point',coordinates:ll(dest(c,(140+k++*23)%360,km))}})};
    if(P.cat==='tanker'){const o=u.o||u.p,ok=distKm(u.p,o)<=P.tk.r;
      if(!u.hide)L.push({type:'Feature',properties:{col:ok?'#ffe066':'#ff5a5a',st:'dash'},geometry:{type:'LineString',coordinates:gcPath(u.p,o,48)}});
      if(showR&&R.tnk&&on('tnk'))add(u.p,P.tk.r,'#ffe066','solid',`${sn(P)} offload radius · ${fmt(P.tk.r)} km`,isSel?2:1.1)}
    if(!showR)continue;
    if(P.d==='air'&&P.cat!=='tanker'){
      if(R.rad&&on('rad')&&P.r)add(u.p,P.r,side,'solid',`${sn(P)} radius · ${fmt(P.r)} km`);
      if(R.fer&&on('fer')&&P.f)add(u.p,P.f,side,'dash',`${sn(P)} ferry (one way) · ${fmt(P.f)} km`,1);
      const s=strikeW(P,u);if(R.str&&on('str')&&s&&P.r)add(u.p,P.r+s.km,'#ffb703','dot',`${sn(P)} + ${wsn(s.w)} · ${fmt(P.r+s.km)} km`);
      /* missiles picked in the unit card: their real range from where the aircraft is, at its altitude and speed */
      for(const id of u.wr||[]){const w=W[id];if(!w||!(P.w||[]).includes(id))continue;const r=rng(u,P,w);
        add(u.p,r.km,KCOL[w.k],'solid',`${wsn(w)} · ${fmt(r.km)} km`,isSel?2.6:1.6);
        if(r.nez)add(u.p,r.nez,KCOL[w.k],'dash',`${wsn(w)} no-escape zone · ${fmt(r.nez)} km`,isSel?2.2:1.3)}
      if(R.tnk&&on('tnk'))for(const x of tankersFor(u,P)){if(!x.ok)continue;const key=u.t+'|'+x.t.id+'|'+sideOf(u.c);if(tankDone.has(key)&&!isSel)continue;tankDone.add(key);
        add(x.o,P.r,'#ffe066','dash',`${sn(P)} via ${sn(x.T)} · ${fmt(x.reach)} km from base`)}}
    if(P.d!=='air')for(const id of P.w||[]){const w=W[id];if(!w)continue;const g=GROUP[w.k];if(g==='aam'||!R[g]||!on(id))continue;const km=effKm(u,P,w);
      add(u.p,km,KCOL[w.k],w.k==='bmd'?'dash':'solid',`${wsn(w)} · ${fmt(km)} km`)}
    if(R.wing)for(const pid of P.wing||[]){const Q=PL.get(pid);if(!Q||!on('wing:'+pid))continue;add(u.p,Q.r,side,'solid',`${sn(Q)} (embarked) · ${fmt(Q.r)} km`,isSel?2:1.1);
      const s=strikeW(Q);if(R.str&&s)add(u.p,Q.r+s.km,'#ffb703','dot',`${sn(Q)} + ${wsn(s.w)} · ${fmt(Q.r+s.km)} km`,isSel?2:1.1)}
    if(R.sen&&on('sen')&&P.sen)add(u.p,P.sen,'#7bdff2','dash',`${sn(P)} radar · ${fmt(P.sen)} km`,1.2);
    if(R.day&&on('day')&&P.kt)add(u.p,P.kt*1.852*24,'#ffffff','dash',`1 day at ${P.kt} kt · ${fmt(P.kt*1.852*24)} km`,1)}
  if(sel){const u=byId(sel);if(u){const a=analyse(u);
    for(const x of a.threats)L.push({type:'Feature',properties:{col:'#ff5a5a',st:'solid'},geometry:{type:'LineString',coordinates:gcPath(x.u.p,u.p,64)}});
    for(const x of a.targets)if(!a.threats.some(y=>y.u.id===x.u.id))L.push({type:'Feature',properties:{col:sideCol(u.c),st:'dash'},geometry:{type:'LineString',coordinates:gcPath(u.p,x.u.p,64)}})}}
  setData('fring',{type:'FeatureCollection',features:F});setData('fline',{type:'FeatureCollection',features:L})}

/* ---------- selection & unit card ---------- */
function select(id,quiet){sel=id&&byId(id)?id:null;for(const [k,m] of MK)if(!k.startsWith('o:'))m.el.classList.toggle('sel',k===sel);rings();card();if(!quiet)deployed()}
const card$=()=>$('#fcard');
function row(lab,val){return `<div><span>${lab}</span><b>${val}</b></div>`}
function kmTxt(km){return `${fmt(km)} km <small>${fmt(km/NMI)} nmi</small>`}
function card(){const el=card$(),u=sel&&byId(sel);if(!u||!O.fo){el.hidden=true;return}const P=plat(u.t);if(!P){el.hidden=true;return}
  const c=CTY.get(u.c),on=k=>!(u.off||[]).includes(k),side=sideOf(u.c),a=analyse(u);let h='';
  h+=`<header><span class="fi d-${P.d}" style="--s:${sideCol(u.c)}">${svg(P)}</span><div class="t"><b>${esc(unitLabel(u,P))}</b><small>${esc(P.n)} · ${esc(c?.n||u.c)} · ${SIDES[side].n}</small></div><button class="x" data-a="close" aria-label="Close">×</button></header>`;
  h+=`<p class="role">${esc(P.role||CATS[P.cat]||'')}${P.note?` — ${esc(P.note)}`:''}${P.est?' <span class="est">ranges estimated</span>':''}</p>`;
  h+=`<div class="fcols"><label>Name<input data-f="lab" value="${esc(u.lab||'')}" placeholder="${esc(sn(P))}"></label><label class="n">Number<input data-f="n" type="number" min="1" max="999" value="${u.n||1}"></label></div>`;
  let kv='';
  if(P.d==='air'){if(P.r)kv+=row('Combat radius',kmTxt(P.r));if(P.f)kv+=row('Ferry range',kmTxt(P.f));if(P.kmh)kv+=row('Cruise',`${fmt(P.kmh)} km/h`);
    if(P.cat!=='tanker')kv+=row('Air refuelling',P.ar?AR[P.ar]:'None');if(P.tk){kv+=row('Refuels with',TK[P.tk.t]);kv+=row('Offload',`≈${P.tk.off} t at ${fmt(P.tk.r)} km`)}}
  else if(P.d!=='land'){kv+=row('Transit speed',`${P.kt} kt · ${fmt(P.kt*1.852*24)} km/day`);kv+=row('Endurance',P.rng?kmTxt(P.rng):/^(ssn|ssgn|ssbn)$/.test(P.cat)||/nuclear/i.test(P.role)?'Nuclear: limited by food':'—')}
  if(P.sen)kv+=row('Radar',`${fmt(P.sen)} km`);kv+=row('Position',`${fmtLL(u.p)}${u.at?` · ${esc(u.at)}`:''}`);h+=`<div class="kv">${kv}</div>`;
  /* rings */
  const ck=(k,lab,val,col)=>`<li><label><input type="checkbox" data-k="${k}" ${on(k)?'checked':''}><span class="sw-dot" style="background:${col}"></span><span class="nm">${lab}</span></label><span class="v">${val}</span></li>`;
  let rl='';
  if(P.d==='air'&&P.cat!=='tanker'){if(P.r)rl+=ck('rad','Combat radius',fmt(P.r)+' km',sideCol(u.c));if(P.f)rl+=ck('fer','Ferry range',fmt(P.f)+' km',sideCol(u.c));
    const s=strikeW(P,u);if(s&&P.r)rl+=ck('str',`Strike reach (+ ${esc(wsn(s.w))})`,`<span data-sv>${fmt(P.r+s.km)} km</span>`,'#ffb703');if(P.ar)rl+=ck('tnk','Reach with tanker support','','#ffe066')}
  if(P.cat==='tanker')rl+=ck('tnk','Offload radius',fmt(P.tk.r)+' km','#ffe066');
  if(P.sen)rl+=ck('sen','Radar coverage',fmt(P.sen)+' km','#7bdff2');if(P.kt)rl+=ck('day','One day’s sailing',fmt(P.kt*1.852*24)+' km','#ffffff');
  if(rl)h+=`<h4>Rings</h4><ul class="lst ck">${rl}</ul>`;
  if(P.w&&P.w.length){const air=P.d==='air',ws=P.w.map(id=>W[id]).filter(Boolean);
    /* launch conditions (aircraft) or engagement conditions (ships and ground units) */
    const sl=(k,lab,min,max,step,val,txt)=>`<label class="rng"><span>${lab}</span><input type="range" data-c="${k}" min="${min}" max="${max}" step="${step}" value="${val}"><b data-cv="${k}">${txt}</b></label>`;
    let cc='';
    if(shooter(P)){const alt=u.alt??DEF.alt,m=u.mach??DEF.mach,same=u.talt==null;
      cc+=sl('alt','Altitude',0,55000,500,alt,ftTxt(alt))+sl('mach','Speed',.3,2.5,.05,m,machTxt(m));
      if(ws.some(w=>w.k==='aam')){cc+=`<label class="lc-ck"><input type="checkbox" data-c="tsame" ${same?'checked':''}>Air targets at the same altitude</label>`;
        if(!same)cc+=sl('talt','Target alt.',0,55000,500,u.talt,ftTxt(u.talt))}}
    else if(ws.some(w=>w.k==='sam'||w.k==='laser')){const t=u.talt??DEF.salt;cc+=sl('talt','Target alt.',0,60000,250,t,ftTxt(t))}
    if(ws.some(w=>w.pf==='hi'))cc+=`<label class="lc-ck"><input type="checkbox" data-c="lo" ${u.lo?'checked':''}>Anti-ship missiles fly low the whole way</label>`;
    if(cc)h+=`<h4>${shooter(P)?'Launch conditions':'Engagement conditions'}</h4><div class="lc">${cc}<p class="note">${shooter(P)
      ?'Tick a missile to draw its range from where this aircraft is. Solid ring: head-on range against a Mach 0.9 target. Dashed: no-escape zone, where a target that turns and runs can’t outrun it.'
      :'Against low-flying targets, air-defence rings shrink to the radar horizon.'} Estimates from a physics model anchored to published ranges.</p></div>`;
    let wl='';for(const id of P.w){const w=W[id];if(!w)continue;const t=tmin(w),r=rng(u,P,w),pub=kmOf(w),moved=r.dyn&&Math.abs(r.km-pub)>=1;
      const box=air?(shooter(P)?`<input type="checkbox" data-wr="${id}" ${(u.wr||[]).includes(id)?'checked':''} aria-label="Show ${esc(w.n)} range from this aircraft">`:'<span></span>')
        :`<input type="checkbox" data-k="${id}" ${on(id)&&GROUP[w.k]!=='aam'?'checked':''} ${GROUP[w.k]==='aam'?'disabled':''} aria-label="Show ${esc(w.n)} ring">`;
      wl+=`<li>${box}<span class="nm"><span class="sw-dot" style="background:${KCOL[w.k]}"></span>${esc(w.n)}${w.nuc?' <span class="nuc" title="Nuclear-capable">N</span>':''}${w.est?' <span class="est">est.</span>':''}<small>${KLAB[w.k]}${t?` · ${fmtMin(t)} to max range`:''} · <span data-ew="${id}">${moved?`published ${fmt(pub)} km`:esc(r.why)}</span>${w.note?` · ${esc(w.note)}`:''}</small></span><span class="v"><b style="color:${KCOL[w.k]}" data-ev="${id}">${fmt(r.km)} km</b><small data-en="${id}">${r.nez!=null?`NEZ ${fmt(r.nez)} km`:`${fmt(r.km/NMI)} nmi`}</small></span></li>`}
    h+=`<h4>Weapons</h4><ul class="lst wl">${wl}</ul>`;if(P.d!=='air'&&!O.foR[GROUP[W[P.w[0]]?.k]])h+=`<p class="note">Some weapon groups are switched off under <i>Rings</i> in the panel.</p>`}
  if(P.wing&&P.wing.length){let wl='';for(const pid of P.wing){const Q=PL.get(pid);if(!Q)continue;const s=strikeW(Q);
      wl+=`<li><input type="checkbox" data-k="wing:${pid}" ${on('wing:'+pid)?'checked':''} aria-label="Show ${esc(Q.n)} radius"><span class="nm">${esc(Q.n)}<small>${esc(Q.role)}${s?` · strike ${fmt(Q.r+s.km)} km with ${esc(wsn(s.w))}`:''}</small></span><span class="v"><b>${fmt(Q.r)} km</b><small>radius</small></span></li>`}
    h+=`<h4>Air wing</h4><ul class="lst wl">${wl}</ul>`}
  if(P.d==='air'&&P.cat!=='tanker'&&P.r){const T=tankersFor(u,P);h+=`<h4>Tanker support</h4>`;
    h+=T.length?`<ul class="lst links">${T.map(x=>`<li data-go="${x.t.id}"><span class="nm">${esc(unitLabel(x.t,x.T))}<small>${x.ok?`Meets it ${fmt(x.dA)} km out: reaches ${fmt(x.reach)} km from base`:esc(x.why)}</small></span><span class="v"><b style="color:${x.ok?'#ffe066':'var(--muted)'}">${x.ok?'+'+fmt(x.dA)+' km':'—'}</b></span></li>`).join('')}</ul>`
      :`<p class="note">${P.ar?`Place a ${side==='neutral'?'':'friendly '}tanker with a ${P.ar==='boom'?'boom':'drogue'} (Tankers tab) and drag its orbit within ${fmt(P.r)} km of this base to extend reach.`:'This aircraft can’t refuel in the air.'}</p>`}
  if(P.cat==='tanker'){const o=u.o||u.p,d=distKm(u.p,o),rec=units().filter(v=>{const Q=plat(v.t);return Q&&Q.d==='air'&&Q.cat!=='tanker'&&sideOf(v.c)===side&&compat(P.tk.t,Q.ar)&&distKm(v.p,o)<=Q.r});
    h+=`<h4>Orbit</h4><p class="note">Waiting ${fmt(d)} km from base${d>P.tk.r?` — <b style="color:#ff5a5a">beyond its ${fmt(P.tk.r)} km offload radius</b>`:''}. Drag the gold ring marker to move it.</p>`;
    h+=rec.length?`<ul class="lst links">${rec.map(v=>`<li data-go="${v.id}"><span class="nm">${esc(unitLabel(v,plat(v.t)))}<small>${esc(CTY.get(v.c)?.n||v.c)}</small></span><span class="v"><small>can refuel here</small></span></li>`).join('')}</ul>`:`<p class="note">No friendly aircraft that use a ${TK[P.tk.t].toLowerCase()} can reach this orbit yet.</p>`}
  const lst=(arr,f)=>arr.length?`<ul class="lst links">${arr.slice(0,10).map(f).join('')}${arr.length>10?`<li class="more">+${arr.length-10} more</li>`:''}</ul>`:'<p class="note">None.</p>';
  h+=`<h4>Can be hit by <span class="cnt r">${a.threats.length}</span></h4>`+lst(a.threats,x=>`<li data-go="${x.u.id}"><span class="nm">${esc(unitLabel(x.u,x.Q))}<small>${esc(CTY.get(x.u.c)?.n||x.u.c)} · ${esc(x.r.via)}</small></span><span class="v"><b style="color:#ff8a8a">${fmt(x.d)} km</b><small>of ${fmt(x.r.km)}</small></span></li>`);
  h+=`<h4>Can hit <span class="cnt b">${a.targets.length}</span></h4>`+lst(a.targets,x=>`<li data-go="${x.u.id}"><span class="nm">${esc(unitLabel(x.u,x.Q))}<small>${esc(CTY.get(x.u.c)?.n||x.u.c)} · ${esc(x.r.via)}</small></span><span class="v"><b>${fmt(x.d)} km</b><small>of ${fmt(x.r.km)}</small></span></li>`);
  h+=`<h4>Air-defence cover <span class="cnt g">${a.cover.length}</span></h4>`+lst(a.cover,x=>`<li data-go="${x.u.id}"><span class="nm">${esc(x.u.id===u.id?'Own':unitLabel(x.u,x.Q))}<small>${esc(wsn(x.w))}</small></span><span class="v"><b style="color:#80ed99">${fmt(x.km)} km</b><small>${x.d?fmt(x.d)+' km away':'on board'}</small></span></li>`);
  h+=`<footer><button class="btn" data-a="fly">Fly to</button><button class="btn" data-a="dup">Duplicate</button><button class="btn" data-a="hide">${u.hide?'Show rings':'Hide rings'}</button><button class="btn danger" data-a="del">Delete</button></footer>`;
  const sc=el.querySelector('.fbody')?.scrollTop||0;el.innerHTML=`<div class="fbody">${h}</div>`;el.querySelector('.fbody').scrollTop=sc;el.hidden=false}
const machTxt=m=>`Mach ${(+m).toFixed(2)}`;
/* while a slider moves, only the numbers and rings change (rebuilding the card would drop the slider mid-drag) */
function vals(){const u=byId(sel),el=card$();if(!u||el.hidden)return;const P=plat(u.t);if(!P)return;
  for(const b of el.querySelectorAll('[data-ev]')){const w=W[b.dataset.ev];if(!w)continue;const r=rng(u,P,w),pub=kmOf(w);b.textContent=`${fmt(r.km)} km`;
    const n=el.querySelector(`[data-en="${b.dataset.ev}"]`);if(n)n.textContent=r.nez!=null?`NEZ ${fmt(r.nez)} km`:`${fmt(r.km/NMI)} nmi`;
    const y=el.querySelector(`[data-ew="${b.dataset.ev}"]`);if(y)y.textContent=r.dyn&&Math.abs(r.km-pub)>=1?`published ${fmt(pub)} km`:r.why}
  const sv=el.querySelector('[data-sv]'),s=sv&&strikeW(P,u);if(s)sv.textContent=`${fmt(P.r+s.km)} km`}
let liveF=0;const live=()=>{if(liveF)return;liveF=requestAnimationFrame(()=>{liveF=0;rings();vals()})};
const cardEl=card$();
cardEl.addEventListener('input',e=>{const t=e.target,k=t.dataset.c;if(!k||t.type!=='range')return;const u=byId(sel);if(!u)return;
  u[k]=+t.value;const lab=cardEl.querySelector(`[data-cv="${k}"]`);if(lab)lab.textContent=k==='mach'?machTxt(u[k]):ftTxt(u[k]);live()});
cardEl.addEventListener('click',e=>{const u=byId(sel);if(!u)return;const b=e.target.closest('[data-a]'),g=e.target.closest('[data-go]');
  if(b){const a=b.dataset.a;if(a==='close')select(null);if(a==='fly')flyTo(u);
    if(a==='dup'){const v=JSON.parse(JSON.stringify(u));v.id=rid();v.p=dest(u.p,90,40);if(v.o)v.o=dest(v.o,90,40);v.at=null;units().push(v);commit();sel=v.id;render()}
    if(a==='hide'){u.hide=!u.hide;commit();render()}
    if(a==='del')removeUnit(u.id);return}
  if(g&&!e.target.closest('input')){const v=byId(g.dataset.go);if(v){select(v.id);flyTo(v,true)}}});
cardEl.addEventListener('change',e=>{const u=byId(sel);if(!u)return;const t=e.target;
  if(t.dataset.k){const s=new Set(u.off||[]);t.checked?s.delete(t.dataset.k):s.add(t.dataset.k);u.off=[...s];commit();rings();return}
  if(t.dataset.wr){const s=new Set(u.wr||[]);t.checked?s.add(t.dataset.wr):s.delete(t.dataset.wr);u.wr=[...s];commit();rings();return}
  if(t.dataset.c){const k=t.dataset.c;
    if(k==='tsame'){if(t.checked)delete u.talt;else u.talt=u.alt??DEF.alt}
    else if(k==='lo'){if(t.checked)u.lo=true;else delete u.lo}
    else u[k]=+t.value;
    commit();rings();card();return}
  if(t.dataset.f==='lab'){u.lab=t.value.trim().slice(0,80)||undefined;commit();render()}
  if(t.dataset.f==='n'){u.n=Math.max(1,Math.min(999,Math.round(+t.value)||1));commit();render()}});
function flyTo(u,keep){const z=Math.max(map.getZoom(),keep?map.getZoom():4.5);map.flyTo({center:ll(u.p),zoom:Math.min(z,8),duration:1100})}
let undo=null;
function removeUnit(id){const s=scen();if(!s)return;const i=s.units.findIndex(u=>u.id===id);if(i<0)return;const [u]=s.units.splice(i,1);if(sel===id)sel=null;
  undo={sid:s.id,i,u};commit();render();toast(`Deleted ${unitLabel(u,plat(u.t))}`,()=>{const t=DOC.scen.find(x=>x.id===undo.sid);if(t){t.units.splice(undo.i,0,undo.u);commit();render()}})}

/* ---------- toast ---------- */
let toastT=0;
function toast(msg,undoFn){const el=$('#ftoast');el.innerHTML=`<span>${esc(msg)}</span>${undoFn?'<button class="btn">Undo</button>':''}`;el.hidden=false;
  if(undoFn)el.querySelector('button').onclick=()=>{el.hidden=true;undoFn()};clearTimeout(toastT);toastT=setTimeout(()=>el.hidden=true,undoFn?8000:3500)}

/* ---------- placing ---------- */
function setArm(a){arm=a;$('#map').classList.toggle('placing',!!arm);map.getCanvas().style.cursor=arm?'crosshair':'';catalogue();hint()}
function hint(){const el=$('#foHint');if(!arm){el.textContent='Pick a unit, then click the map to place it. Clicks near a base snap to it. Drag units to move them.';return}
  const P=plat(arm.t);el.innerHTML=`Placing <b>${esc(sn(P))}</b> (${esc(CTY.get(arm.c)?.n)}): click the map. Bases snap. Shift-click to place several. <button class="lnk" id="foStop">Stop</button>`;
  $('#foStop').onclick=()=>setArm(null)}
function place(t,c,p,at){const P=plat(t);if(!P)return;const s=ensureScen(),u={id:rid(),t,c,p:[p[0],p[1]],n:P.sq||1};if(at)u.at=at;if(P.cat==='tanker')u.o=defaultOrbit(u.p,P);
  s.units.push(u);sel=u.id;commit();render()}
map.on('click',e=>{if(!O.fo)return;
  if(arm){let p=[e.lngLat.lng,e.lngLat.lat],at=null,best=16;
    if(O.foBases)for(const b of allBases()){const q=map.project(ll(b.p)),d=Math.hypot(q.x-e.point.x,q.y-e.point.y);if(d<best){best=d;p=b.p;at=b.n}}
    place(arm.t,arm.c,p,at);if(!(e.originalEvent&&e.originalEvent.shiftKey))setArm(null);return}
  if(sel&&!picking)select(null)});
addEventListener('keydown',e=>{if(!O.fo||/INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName))return;
  if(e.key==='Escape'){if(arm)setArm(null);else if(sel)select(null)}
  if((e.key==='Delete'||e.key==='Backspace')&&sel){e.preventDefault();removeUnit(sel)}});

/* ---------- panel ---------- */
function catalogue(){const box=$('#foCat'),q=O.foQ.trim().toLowerCase(),cty=O.foCty;
  $$('#foCty button').forEach(b=>b.classList.toggle('on',b.dataset.c===cty));$$('#foTab button').forEach(b=>b.classList.toggle('on',b.dataset.t===O.foTab));
  let rows=[];
  if(O.foTab==='wpn'){const ids=new Set();for(const p of A.platforms)if(p.c.includes(cty)){for(const id of p.w||[])ids.add(id);for(const pid of p.wing||[])for(const id of PL.get(pid)?.w||[])ids.add(id)}
    rows=[...ids].map(id=>({id,w:W[id]})).filter(x=>x.w&&(!q||(x.w.n+' '+KLAB[x.w.k]).toLowerCase().includes(q))).sort((a,b)=>kmOf(b.w)-kmOf(a.w));
    box.innerHTML=rows.map(({id,w})=>{const t='w:'+id,P=plat(t);return `<li data-t="${t}" class="${arm&&arm.t===t?'on':''}" title="Place a launch point with this weapon's range ring"><span class="fi d-land" style="--s:${sideCol(cty)}">${svg(P)}</span><span class="nm">${esc(w.n)}${w.nuc?' <span class="nuc">N</span>':''}<small>${KLAB[w.k]}${w.est?' · est.':''}</small></span><span class="v"><b style="color:${KCOL[w.k]}">${fmt(kmOf(w))} km</b><small>${fmt(kmOf(w)/NMI)} nmi</small></span></li>`}).join('')}
  else{rows=A.platforms.filter(p=>p.c.includes(cty)&&TABS[O.foTab](p)&&(!q||(p.n+' '+p.role+' '+(CATS[p.cat]||'')).toLowerCase().includes(q)));
    box.innerHTML=rows.map(P=>{let v='',s='';
      if(P.cat==='tanker'){v=fmt(P.tk.r)+' km';s=`${TK[P.tk.t].toLowerCase()} · ≈${P.tk.off} t`}else if(P.d==='air'){v=fmt(P.r)+' km';s='combat radius'}
      else{const w=(P.w||[]).map(id=>W[id]).filter(Boolean).sort((a,b)=>kmOf(b)-kmOf(a))[0];const ws=(P.wing||[]).map(id=>PL.get(id)).filter(Boolean).sort((a,b)=>b.r-a.r)[0];
        if(w){v=fmt(kmOf(w))+' km';s=wsn(w)}else if(ws){v=fmt(ws.r)+' km';s=sn(ws)+' radius'}}
      return `<li data-t="${P.id}" class="${arm&&arm.t===P.id?'on':''}"><span class="fi d-${P.d}" style="--s:${sideCol(cty)}">${svg(P)}</span><span class="nm">${esc(P.n)}${P.est?' <span class="est">est.</span>':''}<small>${esc(CATS[P.cat]||'')} · ${esc(P.role)}</small></span><span class="v"><b>${v}</b><small>${esc(s)}</small></span></li>`}).join('')}
  if(!rows.length)box.innerHTML=`<li class="empty">Nothing here${q?' matches':''} for ${esc(CTY.get(cty).n)}.</li>`}
function ringChips(){$('#foRings').innerHTML=RK.map(([k,lab,col])=>`<button class="chip ${O.foR[k]?'on':''}" data-r="${k}" aria-pressed="${!!O.foR[k]}"><span class="sw-dot" style="background:${col}"></span>${lab}</button>`).join('');
  $$('#foMode button').forEach(b=>b.classList.toggle('on',b.dataset.m===O.foMode));$('#foBases').checked=O.foBases}
function deployed(){const us=units(),box=$('#foDep');$('#foCount').textContent=us.length?`(${us.length})`:'';
  if(!us.length){box.innerHTML='<li class="empty">No units yet. Pick one above, or load a preset.</li>';return}
  const g=new Map();for(const u of us){if(!g.has(u.c))g.set(u.c,[]);g.get(u.c).push(u)}
  box.innerHTML=[...g].map(([c,list])=>`<li class="grp"><span class="sw-dot" style="background:${sideCol(c)}"></span>${esc(CTY.get(c)?.n||c)} <small>${SIDES[sideOf(c)].n} · ${list.length}</small></li>`+
    list.map(u=>{const P=plat(u.t);if(!P)return'';return `<li data-u="${u.id}" class="${u.id===sel?'on':''}"><span class="fi d-${P.d}" style="--s:${sideCol(c)}">${svg(P)}</span><span class="nm">${esc(unitLabel(u,P))}<small>${u.n>1?`${u.n} × `:''}${esc(sn(P))}${u.at?` · ${esc(u.at)}`:''}${u.hide?' · rings hidden':''}</small></span><button class="x" data-del="${u.id}" aria-label="Delete ${esc(unitLabel(u,P))}">×</button></li>`}).join('')).join('')}
function sides(){const used=new Set(units().map(u=>u.c));
  $('#foSides').innerHTML=A.countries.map(c=>`<label class="srow"><span class="nm">${esc(c.n)}${used.has(c.id)?'':' <small>(none placed)</small>'}</span><select data-c="${c.id}">${Object.entries(SIDES).map(([k,s])=>`<option value="${k}" ${sideOf(c.id)===k?'selected':''}>${s.n}</option>`).join('')}</select></label>`).join('')}
function scenUI(){const s=scen();$('#foScen').innerHTML=DOC.scen.length?DOC.scen.map(x=>`<option value="${x.id}" ${s&&x.id===s.id?'selected':''}>${esc(x.name)} (${x.units.length})</option>`).join(''):'<option>Scenario 1 (empty)</option>';
  $('#foName').value=s?s.name:'Scenario 1';$('#foDel').disabled=!s}
function render(){behind=false;const s=$('#s-fo');s.classList.toggle('on',O.fo);$('#t-fo').checked=O.fo;
  if(sel&&!byId(sel))sel=null;markers();rings();drawBases();card();scenUI();deployed();sides();catalogue();ringChips();hint();saveNote()}

$('#foCty').innerHTML=A.countries.map(c=>`<button class="cty" data-c="${c.id}" title="${esc(c.n)}"><i style="background:${c.col}"></i>${esc(c.n)}</button>`).join('');
$('#foCty').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;O.foCty=b.dataset.c;saveO();if(arm&&!plat(arm.t)?.c.includes(O.foCty)&&!arm.t.startsWith('w:'))setArm(null);else catalogue()});
$('#foTab').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;O.foTab=b.dataset.t;saveO();catalogue()});
$('#foQ').addEventListener('input',e=>{O.foQ=e.target.value;catalogue()});
$('#foCat').addEventListener('click',e=>{const li=e.target.closest('li[data-t]');if(!li)return;const t=li.dataset.t;if(!O.fo){O.fo=true;saveO();render()}
  setArm(arm&&arm.t===t?null:{t,c:O.foCty})});
$('#foRings').addEventListener('click',e=>{const b=e.target.closest('[data-r]');if(!b)return;O.foR[b.dataset.r]=!O.foR[b.dataset.r];saveO();ringChips();rings();card()});
$('#foMode').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;O.foMode=b.dataset.m;saveO();ringChips();rings()});
$('#foBases').onchange=e=>{O.foBases=e.target.checked;saveO();drawBases()};
$('#foDep').addEventListener('click',e=>{const d=e.target.closest('[data-del]');if(d){removeUnit(d.dataset.del);return}const li=e.target.closest('li[data-u]');if(!li)return;const u=byId(li.dataset.u);if(u){select(u.id);flyTo(u)}});
$('#foSides').addEventListener('change',e=>{const s=e.target.closest('select');if(!s)return;const x=ensureScen();x.sides=x.sides||{};x.sides[s.dataset.c]=s.value;commit();render()});
$('#foScen').onchange=e=>{O.foScen=e.target.value;saveO();sel=null;setArm(null);render()};
$('#foName').onchange=e=>{const s=ensureScen();s.name=e.target.value.trim().slice(0,60)||'Untitled';commit();scenUI()};
$('#foNew').onclick=()=>{const s={id:rid(),name:`Scenario ${DOC.scen.length+1}`,sides:{},units:[]};DOC.scen.push(s);O.foScen=s.id;saveO();sel=null;commit();render();$('#foName').select()};
$('#foCopy').onclick=()=>{const c=scen();if(!c)return;const s=JSON.parse(JSON.stringify(c));s.id=rid();s.name=c.name+' (copy)';for(const u of s.units)u.id=rid();DOC.scen.push(s);O.foScen=s.id;saveO();sel=null;commit();render()};
let delArm=0;
$('#foDel').onclick=()=>{const s=scen();if(!s)return;const b=$('#foDel');
  if(s.units.length&&Date.now()-delArm>4000){delArm=Date.now();b.textContent='Click again to delete';setTimeout(()=>b.textContent='Delete',4000);return}
  delArm=0;b.textContent='Delete';const i=DOC.scen.indexOf(s);DOC.scen.splice(i,1);O.foScen=DOC.scen[0]?.id||null;saveO();sel=null;commit();render();
  toast(`Deleted “${s.name}”`,()=>{DOC.scen.splice(i,0,s);O.foScen=s.id;saveO();commit();render()})};
$('#foPreset').innerHTML='<option value="">Load a preset as a new scenario…</option>'+A.presets.map(p=>`<option value="${p.id}">${esc(p.name)}</option>`).join('');
$('#foPreset').onchange=e=>{const pr=A.presets.find(p=>p.id===e.target.value);e.target.value='';if(!pr)return;
  const s={id:rid(),name:pr.name,sides:{},units:[]};for(const [t,c,where,n,lab] of pr.units){const P=plat(t);if(!P)continue;const p=locate(where,c),u={id:rid(),t,c,p:[p[0],p[1]],n:n||P.sq||1};
    if(lab)u.lab=lab;if(typeof where==='string')u.at=where;if(P.cat==='tanker')u.o=dest(u.p,brgTo(u.p,[150,25]),Math.min(P.tk.r*.45,900));s.units.push(u)}
  DOC.scen.push(s);O.foScen=s.id;O.fo=true;if(s.units.length>20)O.foMode='sel';saveO();sel=null;commit();render();
  toast(`Loaded “${pr.name}”.${s.units.length>20?' Rings show for the unit you select (switch to All units under Rings).':''}${pr.note?' '+pr.note:''}`);
  const home=LANDS.find(L=>L.country&&s.units.filter(u=>u.c===L.country).length*2>=s.units.length);if(home)goLand(home.id);else map.flyTo({center:[138,28],zoom:2.6,duration:1400})};
function onToggle(on){if(!on){setArm(null);sel=null}render()}

/* ---------- sharing: links and files ---------- */
/* add scenarios as new ones (fresh ids), never replacing anything; Undo takes them out again */
function addScens(list,suffix,msg){const added=[];
  for(const x of list){const s=clone(x);s.id=rid();for(const u of s.units)u.id=rid();s.name=(s.name+suffix).slice(0,60);DOC.scen.push(s);added.push(s.id)}
  if(!added.length)return;O.foScen=added[0];O.fo=true;saveO();sel=null;commit();render();
  toast(msg.replace('#',added.length).replace('(s)',added.length>1?'s':''),()=>{DOC.scen=DOC.scen.filter(s=>!added.includes(s.id));O.foScen=DOC.scen[0]?.id||null;saveO();commit();render()})}
/* what a link carries: no ids, positions to ~10 m */
const r4=p=>[+(+p[0]).toFixed(4),+(+p[1]).toFixed(4)];
function strip(s){return{name:s.name,sides:s.sides||{},units:s.units.map(u=>{const{id,...v}=u;v.p=r4(v.p);if(v.o)v.o=r4(v.o);for(const k in v)if(v[k]==null||(k==='off'&&!v.off.length))delete v[k];return v})}}
const b64u=a=>{let t='';for(let i=0;i<a.length;i+=0x8000)t+=String.fromCharCode(...a.subarray(i,i+0x8000));return btoa(t).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'')};
const unb64u=t=>{const s=atob(t.replace(/-/g,'+').replace(/_/g,'/'));const a=new Uint8Array(s.length);for(let i=0;i<s.length;i++)a[i]=s.charCodeAt(i);return a};
async function streamed(bytes,ts,cap){const r=new Blob([bytes]).stream().pipeThrough(ts).getReader(),parts=[];let n=0;
  for(;;){const{done,value}=await r.read();if(done)break;n+=value.length;if(n>cap){r.cancel();throw new Error('too big')}parts.push(value)}
  return new Uint8Array(await new Blob(parts).arrayBuffer())}
/* 'z' + deflated JSON, or 'j' + plain JSON where the browser can't compress */
async function pack(obj){const raw=new TextEncoder().encode(JSON.stringify(obj));
  if(typeof CompressionStream==='function')try{return 'z'+b64u(await streamed(raw,new CompressionStream('deflate-raw'),5e6))}catch(e){}
  return 'j'+b64u(raw)}
async function unpack(t){const bytes=unb64u(t.slice(1));
  const raw=t[0]==='z'?await streamed(bytes,new DecompressionStream('deflate-raw'),5e6):t[0]==='j'?bytes:null;
  if(!raw)throw new Error('format');return JSON.parse(new TextDecoder().decode(raw))}
const fitScen=s=>{if(s&&s.units.length)fitTo(s.units.map(u=>u.p))};
$('#foShare').onclick=async()=>{const s=scen(),inp=$('#foLink');if(!s||!s.units.length){toast('Place some units first, then share the scenario');return}
  const url=`${location.origin}${location.pathname}#share=${await pack({k:'vennsa-world-forces',scen:[strip(s)]})}`;
  inp.value=url;inp.hidden=false;inp.focus();inp.select();
  $('#foLinkNote').textContent=url.length>8000?`This link is long (${fmt(url.length)} characters); some chat apps cut long links. If it doesn’t open properly, send a file instead (Files and backups).`:'';
  if(navigator.share&&matchMedia('(pointer:coarse)').matches){try{await navigator.share({title:s.name,url});return}catch(e){if(e.name==='AbortError')return}}
  try{await navigator.clipboard.writeText(url);toast(`Link to “${s.name}” copied. Opening it adds a copy; later edits aren’t shared.`)}
  catch(e){toast('Copy the link from the box below the buttons')}};
/* someone opened a share link: add the scenario (once; opening the same link again just shows it) */
async function fromLink(){const m=location.hash.match(/^#share=([A-Za-z0-9_-]{2,})$/);if(!m)return;
  history.replaceState(null,'',location.pathname+location.search);
  try{const d=clean(await unpack(m[1]));if(!d||!d.scen.length)throw new Error('empty');
    const fresh=d.scen.filter(x=>{const have=DOC.scen.find(y=>same(strip(y),strip(x)));if(have)O.foScen=have.id;return !have});
    if(!fresh.length){O.fo=true;saveO();sel=null;render();fitScen(scen());toast(`“${scen().name}” from that link is already here`);return}
    for(const x of fresh)if(DOC.scen.some(y=>y.name===x.name))x.name=(x.name+' (shared)').slice(0,60);
    addScens(fresh,'','Added # shared scenario(s) to this browser');fitScen(scen())}
  catch(e){toast('That share link is damaged or incomplete')}}
addEventListener('hashchange',fromLink);
$('#foExport').onclick=()=>{if(!DOC.scen.length){toast('There are no scenarios to export');return}
  const d={kind:'vennsa-world-forces',exported:new Date().toISOString(),scen:DOC.scen};
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(d,null,1)],{type:'application/json'}));
  a.download=`world-forces-${new Date().toISOString().slice(0,10)}.json`;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),10000)};
$('#foImport').onclick=()=>$('#foFile').click();
$('#foFile').onchange=async e=>{const f=e.target.files[0];e.target.value='';if(!f)return;
  try{const raw=JSON.parse(await f.text()),d=clean(Array.isArray(raw?.scen)?raw:Array.isArray(raw?.units)?{scen:[raw]}:null);
    if(!d||!d.scen.length)throw new Error('no scenarios');addScens(d.scen,' (imported)',`Imported # scenario(s) from ${f.name}`)}
  catch(err){toast('That file isn’t a scenarios export')}};
/* the planner used to share one list through the server: browsers that used it get a copy of that list, once */
async function copyShared(){if(!hadOld||readLocal(COPIED))return;
  try{const r=await fetch('/api/db?path=maps/world-forces',{cache:'no-store'});if(!r.ok)return;const j=await r.json(),d=j.exists&&clean(j.data);
    const add=d?d.scen.filter(x=>!DOC.scen.some(y=>y.id===x.id)):[];
    if(add.length){DOC.scen.push(...add);commit();render();toast(`Copied ${add.length} scenario${add.length>1?'s':''} from the old shared list into this browser`)}
    localStorage.setItem(COPIED,String(Date.now()))}catch(e){}}

foLive=true;render();fromLink();copyShared();
})();
