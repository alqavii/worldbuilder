'use strict';
/* World map core: the globe, each country's map editor running hidden as its renderer, shared geometry and helpers,
   settings, places (capitals and cities of every country), map layers, and the panel framework the tools plug into.
   Countries come from lands.js; the tools (tools/*.js, forces.js) load after this file and register with tool(). */
const $=s=>document.querySelector(s),$$=s=>[...document.querySelectorAll(s)];
const KMDEG=111.19508,RE=6371.0088,NMI=1.852,rad=d=>d*Math.PI/180,deg=r=>r*180/Math.PI;
const mercY=lat=>Math.log(Math.tan(Math.PI/4+rad(lat)/2));
const fmt=n=>Math.round(n).toLocaleString('en');
const fmtT=h=>{const m=Math.round(h*60);return `${Math.floor(m/60)}h ${String(m%60).padStart(2,'0')}m`};
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const wrapLon=l=>((l+180)%360+360)%360-180;
const near=(l,ref)=>{while(l-ref>180)l-=360;while(l-ref<-180)l+=360;return l};
const ll=p=>[wrapLon(p[0]),p[1]];
const fmtLL=p=>`${Math.abs(p[1]).toFixed(2)}°${p[1]>=0?'N':'S'} ${Math.abs(wrapLon(p[0])).toFixed(2)}°${wrapLon(p[0])>=0?'E':'W'}`;
const slug=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
const EMPTY={type:'FeatureCollection',features:[]};
/* set an element's HTML only when it changed, so an open <select> or a focused control isn't rebuilt under the pointer */
const setHTML=(el,h)=>{if(el&&el._h!==h){el._h=h;el.innerHTML=h}};
const FONT=['Noto Sans Bold'],HALO={'text-halo-color':'rgba(0,0,0,.85)','text-halo-width':1.4};
const dprNow=()=>Math.min(2,devicePixelRatio||1);
const zoomFor=(lat,kmpx)=>Math.log2(40075*Math.cos(rad(lat))/(512*kmpx*dprNow()));
/* weapon colours by kind, shared by Military reach and the forces planner */
const WEAPON_COL={icbm:'#ff2e63',bm:'#ff5d73',hgv:'#ff7ae0',rkt:'#ff8fa3',lacm:'#ff9f45',arm:'#ffb86b',glide:'#e9c46a',bomb:'#d4a373',asm:'#4cc9f0',sam:'#80ed99',bmd:'#b8f2e6',laser:'#c7f9cc',aam:'#ffd166',torp:'#b197fc'};
const weaponKm=w=>w?(w.nmi?w.nmi*NMI:w.r||0):0;

/* ---------- geometry on the globe ---------- */
function distKm(a,b){const p1=rad(a[1]),p2=rad(b[1]),dp=p2-p1,dl=rad(b[0]-a[0]);return 2*RE*Math.asin(Math.sqrt(Math.sin(dp/2)**2+Math.cos(p1)*Math.cos(p2)*Math.sin(dl/2)**2))}
function dest(p,brg,km){const d=km/RE,t=rad(brg),p1=rad(p[1]),l1=rad(p[0]),p2=Math.asin(Math.sin(p1)*Math.cos(d)+Math.cos(p1)*Math.sin(d)*Math.cos(t));
  return [deg(l1+Math.atan2(Math.sin(t)*Math.sin(d)*Math.cos(p1),Math.cos(d)-Math.sin(p1)*Math.sin(p2))),deg(p2)]}
/* keep longitudes continuous so lines cross the date line cleanly (MapLibre wraps them onto the globe) */
function unwrap(pts){for(let i=1;i<pts.length;i++)pts[i][0]=near(pts[i][0],pts[i-1][0]);return pts}
function gcPath(a,b,n=160){const p1=rad(a[1]),l1=rad(a[0]),p2=rad(b[1]),l2=rad(b[0]),d=distKm(a,b)/RE,out=[];if(d<1e-9)return [[a[0],a[1]],[b[0],b[1]]];
  for(let i=0;i<=n;i++){const f=i/n,A=Math.sin((1-f)*d)/Math.sin(d),B=Math.sin(f*d)/Math.sin(d),x=A*Math.cos(p1)*Math.cos(l1)+B*Math.cos(p2)*Math.cos(l2),
    y=A*Math.cos(p1)*Math.sin(l1)+B*Math.cos(p2)*Math.sin(l2),z=A*Math.sin(p1)+B*Math.sin(p2);out.push([deg(Math.atan2(y,x)),deg(Math.atan2(z,Math.hypot(x,y)))])}
  out[0]=[a[0],a[1]];return unwrap(out)}
function circle(c,km,n=240){const o=[];for(let i=0;i<=n;i++)o.push(dest(c,360*i/n,km));o[0][0]=near(o[0][0],c[0]);return unwrap(o)}
const vec=([lon,lat])=>{const p=rad(lat),l=rad(lon);return [Math.cos(p)*Math.cos(l),Math.cos(p)*Math.sin(l),Math.sin(p)]};
const unvec=v=>[deg(Math.atan2(v[1],v[0])),deg(Math.asin(Math.max(-1,Math.min(1,v[2]))))];
const mm=(A,B)=>A.map(r=>[0,1,2].map(j=>r[0]*B[0][j]+r[1]*B[1][j]+r[2]*B[2][j]));
const Rz=a=>{const c=Math.cos(a),s=Math.sin(a);return [[c,-s,0],[s,c,0],[0,0,1]]},Ry=a=>{const c=Math.cos(a),s=Math.sin(a);return [[c,0,s],[0,1,0],[-s,0,c]]},Rx=a=>{const c=Math.cos(a),s=Math.sin(a);return [[1,0,0],[0,c,-s],[0,s,c]]};
/* a familiar country of about the same area */
function likeArea(a){const C=[['Hong Kong',1114],['Luxembourg',2586],['Belgium',30689],['Taiwan',36197],['Netherlands',41850],['Denmark',42933],['Switzerland',41285],['Sri Lanka',65610],['Ireland',70273],['Austria',83879],['Portugal',92212],['Hungary',93028],['South Korea',100210],['Iceland',103000],['Cuba',109884],['Greece',131957],['Bangladesh',148460],['Tunisia',163610],['Suriname',163820],['Uruguay',176215],['Cambodia',181035],['Syria',185180],['Senegal',196722],['Kyrgyzstan',199951],['Belarus',207600],['Guyana',214969],['Romania',238397],['United Kingdom',242495],['Ecuador',283561],['Italy',301340],['Philippines',300000],['Norway',385207],['Japan',377975]];
  const [n,v]=C.reduce((b,c)=>Math.abs(Math.log(c[1]/a))<Math.abs(Math.log(b[1]/a))?c:b);const r=a/v;return r>.97&&r<1.03?`about the size of ${n}`:`a little ${r>1?'larger':'smaller'} than ${n}`}

/* ---------- settings (kept in this browser) ---------- */
const SKEY='vennsa-world-map-v1';
const O=Object.assign({base:'satellite',proj:'globe',grid:false,dl:true,cities:true,labels:true,provnames:true,borders:true,roads:true,provfill:false},
  (()=>{try{return JSON.parse(localStorage.getItem(SKEY))||{}}catch(e){return{}}})());
const saveO=()=>{try{localStorage.setItem(SKEY,JSON.stringify(O))}catch(e){}};

/* ---------- the countries: each has its own map editor, running hidden as its renderer ---------- */
const LANDS=LAND_DEFS.map(d=>({...d,src:d.editor+'?render=1',regionIds:Object.keys(d.regions),
  G:null,HULL:null,OUT:null,ST:{cities:[],labels:[],provinces:[]},ok:null,live:false,box:{},polys:null,eng:null,busy:false,again:false}));
const LAND_BY=new Map(LANDS.map(L=>[L.id,L]));
/* fit the editor's cells to the notes exactly: km per cell from the coastline's area, and the reference cell chosen so the
   area-weighted mean latitude and longitude of the land is the noted point (cells map to the globe equal-area: 1 cell = km²) */
function calibrate(geo,outs,notes){if(!geo||!outs||!outs.length||!notes)return geo;const g={...geo};
  for(const r of Object.keys(notes)){
    const rings=outs.filter(o=>!!o.h===(r==='harper')).map(o=>{const c=[];for(let i=0;i+1<o.p.length;i+=2)c.push([o.p[i],o.p[i+1]]);return{hole:!!o.hole,c}}).filter(R=>R.c.length>=3);
    if(!rings.length)continue;
    /* ∫∫ f dA as ∮ F dy around every ring (Green's theorem), land counted up and lakes down whatever way a ring runs */
    const simp=(F,x0,y0,x1,y1)=>(y1-y0)*(F(x0,y0)+4*F((x0+x1)/2,(y0+y1)/2)+F(x1,y1))/6;
    const integ=F=>{let tot=0;for(const R of rings){const c=R.c;let a=0,s=0;for(let i=0;i<c.length;i++){const [x0,y0]=c[i],[x1,y1]=c[(i+1)%c.length];a+=(x0+x1)/2*(y1-y0);s+=simp(F,x0,y0,x1,y1)}tot+=(R.hole?-1:1)*Math.sign(a)*s}return tot};
    const A=integ(x=>x),cy=integ((x,y)=>x*y)/A,N=notes[r],km=Math.sqrt(N.km2/A),w=y=>1/Math.cos(rad(N.lat+(cy-y)*km/KMDEG));
    g[r]={...geo[r],lat:N.lat,lon:N.lon,cy,km,cx:integ((x,y)=>x*x/2*w(y))/integ((x,y)=>x*w(y))}}
  return g}
/* a country's cells ↔ the globe (must match the editor's shader) */
function lGeo(L,r,x,y){const g=L.G[r],lat=g.lat+(g.cy-y)*g.km/KMDEG;return [g.lon+(x-g.cx)*g.km/(KMDEG*Math.cos(rad(lat))),lat]}
const lRegion=(L,x,y)=>L.regions.harper&&x<L.G.HX&&y>=L.G.HY?'harper':'main';
const lGeoOf=(L,x,y)=>lGeo(L,lRegion(L,x,y),x,y);
const hasRegion=(L,r)=>!!(L.G&&L.HULL&&(L.HULL[r]||[]).length);
function lBox(L,r){if(L.box[r])return L.box[r];const P=(L.HULL[r]||[]).map(([x,y])=>lGeo(L,r,x,y));
  let l0=Infinity,l1=-Infinity,a0=Infinity,a1=-Infinity;for(const [lo,la] of P){const l=near(lo,L.G[r].lon);l0=Math.min(l0,l);l1=Math.max(l1,l);a0=Math.min(a0,la);a1=Math.max(a1,la)}
  const pl=Math.max(.12,(l1-l0)*.04),pa=Math.max(.1,(a1-a0)*.04);return L.box[r]={lon0:l0-pl,lon1:l1+pl,lat0:a0-pa,lat1:a1+pa}}
/* land area from the coastline rings (km² per cell = km × km), lakes taken off; one region, or all of them */
function lArea(L,r){if(!L.OUT||!L.G)return 0;let a=0;for(const o of L.OUT){const rr=o.h?'harper':'main';if(r&&rr!==r)continue;const p=o.p,g=L.G[rr];let s=0;for(let i=0;i+3<p.length;i+=2)s+=p[i]*p[i+3]-p[i+2]*p[i+1];if(p.length>=6)s+=p[p.length-2]*p[1]-p[0]*p[p.length-1];a+=(o.hole?-1:1)*Math.abs(s/2)*g.km*g.km}return a}
const islandCount=(L,r)=>(L.OUT||[]).filter(o=>!o.hole&&(!r||(o.h?'harper':'main')===r)).length;
/* the coastline as polygons of unit vectors (lakes attached to the land around them), for true-size copies and the date line */
function landPolys(L){if(L.polys||!L.G)return L.polys;
  const src=L.OUT&&L.OUT.length?L.OUT:L.regionIds.map(r=>({h:r==='harper',hole:false,p:(L.HULL[r]||[]).flat()}));
  const rings=src.map(o=>{const c=[];for(let i=0;i+1<o.p.length;i+=2)c.push([o.p[i],o.p[i+1]]);return{r:o.h?'harper':'main',hole:!!o.hole,c}}).filter(r=>r.c.length>=3);
  const inside=(c,[x,y])=>{let k=false;for(let i=0,j=c.length-1;i<c.length;j=i++){const [xi,yi]=c[i],[xj,yj]=c[j];if((yi>y)!==(yj>y)&&x<(xj-xi)*(y-yi)/(yj-yi)+xi)k=!k}return k};
  const outers=rings.filter(r=>!r.hole).map(r=>({...r,holes:[]}));
  for(const h of rings.filter(r=>r.hole)){const o=outers.find(o=>o.r===h.r&&inside(o.c,h.c[0]));if(o)o.holes.push(h)}
  const toV=(r,c)=>c.map(([x,y])=>vec(lGeo(L,r,x,y)));
  return L.polys=outers.map(o=>({r:o.r,rings:[toV(o.r,o.c),...o.holes.map(hh=>toV(o.r,hh.c))]}))}

/* ---------- places: every country's capital and cities, for the tools' "from" and "centre" pickers ---------- */
function capitalOf(L){const C=L.ST.cities||[],c=(L.capital&&C.find(c=>L.capital.test(c.name)))||C.find(c=>c.kind==='capital')||C[0];
  if(c&&L.G)return {id:L.id+':'+slug(c.name),name:c.name,land:L,kind:'capital',p:lGeoOf(L,c.x,c.y),region:lRegion(L,c.x,c.y)};
  const r=L.G&&L.G.main;return {id:L.id+':centre',name:L.name,land:L,kind:'centre',p:r?[r.lon,r.lat]:L.view.center.slice(),region:'main'}}
function placesOf(L){const cap=capitalOf(L),out=[cap];if(!L.G)return out;
  for(const c of [...(L.ST.cities||[])].sort((a,b)=>a.name.localeCompare(b.name))){const id=L.id+':'+slug(c.name);if(id===cap.id)continue;out.push({id,name:c.name,land:L,kind:c.kind||'city',p:lGeoOf(L,c.x,c.y),region:lRegion(L,c.x,c.y)})}
  return out}
const allPlaces=()=>LANDS.flatMap(placesOf);
/* a saved place: a place id, or a point [lon, lat] picked on the map */
function placeOf(v){if(Array.isArray(v))return {id:null,name:fmtLL(v),p:v,kind:'point'};
  const L=LAND_BY.get(String(v||'').split(':')[0])||LANDS[0];return placesOf(L).find(p=>p.id===v)||capitalOf(L)}
/* a <select> of places, grouped by country (capital first); a picked point shows as its own option */
function placeOptions(v){const cur=Array.isArray(v)?'pt':placeOf(v).id;
  return (Array.isArray(v)?`<option value="pt" selected>${esc(fmtLL(v))} (picked on the map)</option>`:'')
    +LANDS.map(L=>`<optgroup label="${esc(L.name)}">${placesOf(L).map(p=>`<option value="${esc(p.id)}"${p.id===cur?' selected':''}>${esc(p.name)}${p.kind==='capital'?' (capital)':p.kind==='centre'?' (centre)':''}</option>`).join('')}</optgroup>`).join('')}

/* ---------- the map ---------- */
const GLYPHS='https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf';
const STYLES={
  satellite:{version:8,glyphs:GLYPHS,sources:{
      sat:{type:'raster',tiles:['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],tileSize:256,maxzoom:13,attribution:'Imagery © Esri, Maxar, Earthstar Geographics'},
      ref:{type:'raster',tiles:['https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}'],tileSize:256,maxzoom:12}},
    layers:[{id:'bg',type:'background',paint:{'background-color':'#081521'}},{id:'sat',type:'raster',source:'sat'},{id:'ref',type:'raster',source:'ref',paint:{'raster-opacity':.9}}]},
  streets:'https://tiles.openfreemap.org/styles/liberty',
  dark:'https://tiles.openfreemap.org/styles/dark'};
const map=new maplibregl.Map({container:'map',style:STYLES[O.base]||STYLES.satellite,center:LANDS[0].view.center,zoom:2.3,attributionControl:{compact:true},maxPitch:60});
map.addControl(new maplibregl.NavigationControl({visualizePitch:true}),'top-left');
map.addControl(new maplibregl.ScaleControl({unit:'metric'}),'bottom-left');
const popup=new maplibregl.Popup({closeButton:true,maxWidth:'280px',offset:12});

/* GeoJSON sources: tools declare theirs with source(); every one is re-added after a basemap change */
const data={};let ready=false;
const source=k=>{if(!(k in data))data[k]=EMPTY;if(ready&&!map.getSource(k))map.addSource(k,{type:'geojson',data:data[k]})};
function setData(k,fc){data[k]=fc;const s=ready&&map.getSource(k);if(s)s.setData(fc)}
/* tools add their layers in an overlay hook, run on first load and after every basemap change */
const overlayHooks=[];
function onOverlays(fn){overlayHooks.push(fn);if(ready)fn()}

/* the countries' pictures sit below every overlay (above the basemap): pieces go in before the 'ov-start' marker layer */
const pieces=new Map(); // id -> {url, coords, kind, zr}
function beforePiece(kind){if(kind==='base'){for(const [id,p] of pieces)if(p.kind==='detail'&&map.getLayer('vr-'+id))return 'vr-'+id}return map.getLayer('ov-start')?'ov-start':undefined}
function addPiece(id,p){if(map.getSource('vs-'+id))return;map.addSource('vs-'+id,{type:'image',url:p.url,coordinates:p.coords});
  map.addLayer({id:'vr-'+id,type:'raster',source:'vs-'+id,minzoom:p.zr?p.zr[0]:0,maxzoom:p.zr?p.zr[1]:24,paint:{'raster-fade-duration':0,'raster-resampling':'linear'}},beforePiece(p.kind))}
function setPiece(id,url,coords,kind,zr){const old=pieces.get(id);pieces.set(id,{url,coords,kind,zr});
  if(ready){const s=map.getSource('vs-'+id);if(s){s.updateImage({url,coordinates:coords});if(zr)map.setLayerZoomRange('vr-'+id,zr[0],zr[1])}else addPiece(id,pieces.get(id))}
  if(old)setTimeout(()=>URL.revokeObjectURL(old.url),20000)}
function dropPiece(id){const p=pieces.get(id);if(!p)return;pieces.delete(id);if(ready){if(map.getLayer('vr-'+id))map.removeLayer('vr-'+id);if(map.getSource('vs-'+id))map.removeSource('vs-'+id)}setTimeout(()=>URL.revokeObjectURL(p.url),20000)}

function addOverlays(){
  ready=false;try{map.setProjection({type:O.proj==='mercator'?'mercator':'globe'})}catch(e){}
  try{map.setSky({'sky-color':'#0b1d2e','horizon-color':'#27486a','fog-color':'#0b1d2e','atmosphere-blend':['interpolate',['linear'],['zoom'],0,1,5,1,7,0]})}catch(e){}
  for(const k of Object.keys(data))if(!map.getSource(k))map.addSource(k,{type:'geojson',data:data[k]});
  if(!map.getSource('ov'))map.addSource('ov',{type:'geojson',data:EMPTY});
  map.addLayer({id:'ov-start',type:'line',source:'ov'});
  for(const [id,p] of pieces)if(p.kind==='base')addPiece(id,p);
  for(const [id,p] of pieces)if(p.kind==='detail')addPiece(id,p);
  ready=true;for(const fn of overlayHooks)fn()}
map.on('style.load',addOverlays);
const hover=(layer,ok=()=>true)=>{map.on('mouseenter',layer,()=>{if(ok())map.getCanvas().style.cursor='pointer'});map.on('mouseleave',layer,()=>{if(ok())map.getCanvas().style.cursor=''})};

/* ---------- the renderers: each country's map editor running hidden, drawing pictures on request ---------- */
let reqId=0;const waiting=new Map();let engOk=null,live=false;
function render(L,q){return new Promise(res=>{const id=++reqId;waiting.set(id,res);L.eng.contentWindow.postMessage({type:'vennsa-render',id,...q},location.origin)})}
addEventListener('message',e=>{if(e.origin!==location.origin)return;const L=LANDS.find(L=>L.eng&&e.source===L.eng.contentWindow);if(!L)return;const m=e.data||{};
  if(m.type==='vennsa-image'){const r=waiting.get(m.id);if(r){waiting.delete(m.id);r(m.blob)}}
  if(m.type==='vennsa-state')onState(L,m)});
for(const L of LANDS){const f=document.createElement('iframe');f.className='eng';f.title=L.name+' map renderer';f.setAttribute('aria-hidden','true');f.tabIndex=-1;L.eng=f;
  f.addEventListener('load',()=>f.contentWindow.postMessage({type:'vennsa-hello'},location.origin));f.src=L.src;document.body.append(f)}
let moved=false;map.on('dragstart',()=>moved=true);map.on('zoomstart',e=>{if(e.originalEvent)moved=true});
const stateHooks=[];
function onState(L,m){const first=!L.G;L.OUT=m.outlines||null;L.G=m.geo&&m.geo.cal?m.geo:calibrate(m.geo,L.OUT,L.notes);L.HULL=m.hulls;L.ST=m.state||{cities:[],labels:[],provinces:[]};L.ok=m.ok;L.live=m.live;L.box={};L.polys=null;
  engOk=LANDS.some(l=>l.ok)?true:LANDS.every(l=>l.ok===false)?false:null;live=LANDS.some(l=>l.live);
  markers();countries();drawDateLine();status();renderBase(L);for(const fn of stateHooks)fn(L);refreshTools();
  if(first&&L===LANDS[0]&&!moved&&map.getZoom()<2.5){const c=capitalOf(L).p;map.easeTo({center:[c[0],c[1]-2],zoom:2.6,duration:1200})}}

const opts=()=>({borders:O.borders,provFill:O.provfill,style:O.base,roads:O.roads});
/* split a longitude span at the date line; each part is shown as its own picture */
function spans(l0,l1){const out=[];let a=l0;while(a<l1){const cut=180+360*Math.floor((a-180)/360+1);const b=Math.min(l1,cut);if(b-a>1e-9)out.push([a,b]);a=b}return out}
const shown=(a,b)=>{const m=(a+b)/2,s=wrapLon(m)-m;return [a+s,b+s]};
function quad(a,b,lat0,lat1){const [sa,sb]=shown(a,b);return [[sa,lat1],[sb,lat1],[sb,lat0],[sa,lat0]]}
async function drawSpan(L,r,a,b,lat0,lat1,kmpx,maxPx){const g=L.G[r],myT=mercY(lat1),myB=mercY(lat0),spanKm=(b-a)*KMDEG*Math.cos(rad(g.lat));
  let w=Math.max(8,Math.round(spanKm/kmpx)),h=Math.max(8,Math.round(w*(myT-myB)/rad(b-a)));const f=Math.min(1,maxPx/Math.max(w,h));w=Math.round(w*f);h=Math.round(h*f);
  const blob=await render(L,{region:r,w,h,box:[a,b,myT,myB],ref:[g.lat,g.lon,g.cx,g.cy],km:g.km,pc:spanKm/w/g.km,...opts()});
  return blob?{url:URL.createObjectURL(blob),coords:quad(a,b,lat0,lat1)}:null}
let drawing=0;
/* levels: full-island pictures at a few resolutions (km per pixel), each shown only near 1:1 so nothing shimmers;
   past the finest one, a picture of just the visible area is drawn at screen resolution */
async function renderBase(L){if(!L){for(const l of LANDS)renderBase(l);return}
  if(!L.G||!L.ok)return;if(L.busy){L.again=true;return}L.busy=true;drawing++;status();
  try{const keep=new Set();
    for(const r of L.regionIds){if(!hasRegion(L,r))continue;const B=lBox(L,r),LV=L.regions[r].levels,lat=L.G[r].lat;
      for(let li=LV.length-1;li>=0;li--){const zr=[li?zoomFor(lat,LV[li-1]*.7):0,li<LV.length-1?zoomFor(lat,LV[li]*.7):24];let i=0;
        for(const [a,b] of spans(B.lon0,B.lon1)){const id=`${L.id}-${r}-L${li}-${i++}`,p=await drawSpan(L,r,a,b,B.lat0,B.lat1,LV[li],4096);if(p){setPiece(id,p.url,p.coords,'base',zr);keep.add(id)}}}}
    for(const [id,p] of [...pieces])if(p.kind==='base'&&id.startsWith(L.id+'-')&&!keep.has(id))dropPiece(id)}
  finally{L.busy=false;drawing--;status();if(L.again){L.again=false;renderBase(L)}else renderDetail()}}
let detailBusy=false,detailAgain=false,detailT=0;
async function renderDetail(){if(!LANDS.some(l=>l.G&&l.ok))return;if(detailBusy||LANDS.some(l=>l.busy)){detailAgain=true;return}
  const dpr=dprNow(),c=map.getCenter(),kmpx=40075*Math.cos(rad(c.lat))/(512*2**map.getZoom())/dpr,b=map.getBounds(),want=[];
  for(const L of LANDS){if(!L.G||!L.ok)continue;for(const r of L.regionIds){const LV=L.regions[r].levels;if(kmpx>LV[LV.length-1]*.7||!hasRegion(L,r))continue;const B=lBox(L,r),g=L.G[r];let w=near(b.getWest(),g.lon),e=near(b.getEast(),g.lon);if(e<=w)e+=360;
    const a0=Math.max(B.lon0,w),a1=Math.min(B.lon1,e),t0=Math.max(B.lat0,b.getSouth()),t1=Math.min(B.lat1,b.getNorth());if(a0<a1&&t0<t1)want.push([L,r,a0,a1,t0,t1])}}
  detailBusy=true;drawing++;status();
  try{const keep=new Set();
    for(const [L,r,a0,a1,t0,t1] of want){let i=0;for(const [a,b2] of spans(a0,a1)){const id=`detail-${L.id}-${r}-${i++}`,p=await drawSpan(L,r,a,b2,t0,t1,kmpx,2048);if(p){setPiece(id,p.url,p.coords,'detail');keep.add(id)}}}
    for(const [id,p] of [...pieces])if(p.kind==='detail'&&!keep.has(id))dropPiece(id)}
  finally{detailBusy=false;drawing--;status();if(detailAgain){detailAgain=false;renderDetail()}}}
map.on('moveend',()=>{clearTimeout(detailT);detailT=setTimeout(renderDetail,250)});

/* ---------- status line ---------- */
function ago(t){if(!t)return'';const s=Math.max(0,(Date.now()-t)/1000);return s<60?'just now':s<3600?`${Math.round(s/60)} min ago`:s<86400?`${Math.round(s/3600)} h ago`:new Date(t).toLocaleDateString()}
function status(){const el=$('#live'),t=el.querySelector('span');el.className='';
  if(engOk===null){t.textContent='Starting the map renderer…';return}
  if(!engOk){el.className='warn';t.textContent='This browser can’t draw the countries’ terrain (it needs WebGL2). Cities and overlays still work.';return}
  el.className=live?'on':'';const last=Math.max(0,...LANDS.map(L=>L.ST.updated||0));
  t.textContent=(live?'Live: follows the map editors for everyone':'Showing the maps saved in this browser')+(last?` · last edit ${ago(last)}`:'')+(drawing?' · drawing…':'')}
setInterval(status,30000);

/* ---------- pick a point on the map (one tool at a time; Esc cancels) ---------- */
let picking=null,pickCb=null;
function pick(key,cb){picking=key;pickCb=cb;$('#map').classList.toggle('picking',!!key);refreshTools()}
const cancelPick=()=>{if(picking)pick(null,null)};
map.on('click',e=>{if(!picking)return;const cb=pickCb;pick(null,null);cb&&cb([e.lngLat.lng,e.lngLat.lat])});
addEventListener('keydown',e=>{if(e.key==='Escape')cancelPick()});

/* ---------- moving the view ---------- */
function fitTo(pts,maxZoom=7){if(!pts.length)return;let r=pts[0][0],a=Infinity,b=-Infinity,c=Infinity,d=-Infinity;for(const p of pts){const l=r=near(p[0],r);a=Math.min(a,l);b=Math.max(b,l);c=Math.min(c,p[1]);d=Math.max(d,p[1])}
  const wide=innerWidth>820;map.fitBounds([[a,c],[b,d]],{padding:{top:60,bottom:60,left:60,right:wide?420:60},maxZoom,duration:1400})}
function landPts(L,regions){const out=[];for(const r of regions||L.regionIds)if(hasRegion(L,r)){const B=lBox(L,r);out.push([B.lon0,B.lat0],[B.lon1,B.lat1])}return out}
function goLand(id,r){const L=LAND_BY.get(id);if(!L)return;const pts=landPts(L,r?[r]:['main']);
  if(pts.length)fitTo(pts,r&&r!=='main'?9.5:7);else map.flyTo({center:L.view.center,zoom:L.view.zoom,duration:1600})}
function goAll(){const pts=LANDS.flatMap(L=>L.G?landPts(L):[L.view.center]);fitTo(pts,5)}

/* ---------- countries' markers: cities, labels, province names (hidden at globe zooms) ---------- */
let mk=[];
const KINDS={capital:'Capital',city:'City',town:'Town',port:'Port',base:'Military base',landmark:'Landmark'};
function markers(){mk.forEach(m=>m.remove());mk=[];
  const add=(p,cls,html,click)=>{const el=document.createElement('div');el.className='vm '+cls;el.innerHTML=html;if(click)el.addEventListener('click',ev=>{ev.stopPropagation();click()});mk.push(new maplibregl.Marker({element:el,anchor:'center'}).setLngLat(ll(p)).addTo(map))};
  for(const L of LANDS){if(!L.G)continue;const S=L.ST,gof=(x,y)=>lGeoOf(L,x,y),cap=capitalOf(L);
    for(const c of S.cities||[]){const p=gof(c.x,c.y),kind=KINDS[c.kind]?c.kind:'city',d=cap.kind==='capital'&&cap.name!==c.name?distKm(cap.p,p):0;
      add(p,kind+(kind!=='capital'?' city':''),`<i class="d"></i><span class="t">${esc(kind==='capital'?c.name.toUpperCase():c.name)}</span>`,
        ()=>popup.setLngLat(ll(p)).setHTML(`<b>${esc(c.name)}</b><br><small>${KINDS[kind]} · ${esc(L.name)} · ${fmtLL(p)}${d>5?` · ${fmt(d)} km from ${esc(cap.name)}`:''}</small>${c.notes?`<p style="margin:6px 0 0">${esc(c.notes)}</p>`:''}`).addTo(map))}
    for(const T of S.labels||[]){if(!T.text)continue;const z=Math.max(11,Math.min(26,(T.size||14)*.9));
      add(gof(T.x,T.y),'lab '+(T.style||'region'),`<span class="t" style="font-size:${z}px;line-height:${z+6}px;top:${-(z+6)/2}px">${esc(T.text)}</span>`)}
    for(const p of S.provinces||[]){if(!p.km||p.lx==null)continue;add(gof(p.lx+.5,p.ly+.5),'prov',`<span class="t">${esc(p.name)}</span>`)}}
  applyVis()}
function zoomClass(){const z=map.getZoom();$('#map').dataset.z=z<3.6?'0':z<5.2?'1':z<6.4?'2':'3'}
map.on('zoom',zoomClass);zoomClass();
function applyVis(){const m=$('#map').classList;m.toggle('no-cities',!O.cities);m.toggle('no-labels',!O.labels);m.toggle('no-provnames',!O.provnames)}

/* ---------- latitude and longitude lines (spacing follows the zoom) ---------- */
let gridStep=0;source('grid');
function drawGrid(force){if(!O.grid){gridStep=0;setData('grid',EMPTY);return}const z=map.getZoom(),st=z<2?30:z<3.2?15:z<4.5?10:z<6?5:z<7.5?2:1;if(st===gridStep&&!force)return;gridStep=st;
  const f=[],d=Math.min(2,st/2),nm=(v,p,n)=>v===0?(p==='N'?'Equator':'0°'):Math.abs(v)===180?'180°':`${Math.abs(v)}°${v>0?p:n}`;
  for(let lon=-180;lon<180;lon+=st){const c=[];for(let la=-85;la<=85.001;la+=d)c.push([lon,Math.min(85,la)]);f.push({type:'Feature',properties:{lab:nm(lon,'E','W'),major:lon===0||lon===-180},geometry:{type:'LineString',coordinates:c}})}
  for(let la=-90+st;la<90;la+=st){if(Math.abs(la)>85)continue;for(const h of [-180,0]){const c=[];for(let lo=h;lo<=h+180.001;lo+=d)c.push([lo,la]);f.push({type:'Feature',properties:{lab:nm(la,'N','S'),major:la===0},geometry:{type:'LineString',coordinates:c}})}}
  setData('grid',{type:'FeatureCollection',features:f})}
map.on('zoomend',()=>drawGrid());
onOverlays(()=>{
  map.addLayer({id:'grid-line',type:'line',source:'grid',paint:{'line-color':'#ffffff','line-width':['case',['get','major'],1.2,.6],'line-opacity':['case',['get','major'],.55,.3]}});
  map.addLayer({id:'grid-label',type:'symbol',source:'grid',layout:{'symbol-placement':'line','symbol-spacing':420,'text-field':['get','lab'],'text-font':FONT,'text-size':11,'text-keep-upright':true},paint:{'text-color':'#e6eef3','text-opacity':.8,...HALO}})});

/* ---------- International Date Line (Natural Earth), bent around any country near 180° that keeps one time zone
   (east of it for a UTC+ country, so all of it stays on the Asian side; west for a UTC− one) ---------- */
const IDL=[[180,90],[180,75],[183.301,73.113],[186.34,71.242],[188.863,69.558],[191,68],[191,65.5],[190.166,65.117],[186.214,63.048],[183.62,61.614],[180.507,59.806],[175.289,56.564],[172.699,54.855],[170,53],[174.86,50.618],[180,48],
  [180,-2.5],[201.513,-2.509],[201.513,-.228],[199.36,1.498],[199.36,4.937],[204.471,4.937],[210,-9.909],[210,-11.645],[205.434,-11.645],[203.92,-5.842],[190.604,-5.842],[189.007,-9.428],[188.706,-11.057],[188.997,-13.968],[188.763,-14.431],[187.5,-15],[187.5,-45],[180,-51.005],[180,-90]];
source('dl');
function dateBends(){const out=[];
  for(const L of LANDS){if(!L.tz||!landPolys(L))continue;let E=-Infinity,Wl=Infinity,N=-Infinity,S=Infinity;
    for(const p of L.polys)for(const v of p.rings[0]){const [lo,la]=unvec(v),l=near(lo,180);if(Math.abs(l-180)>10)continue;E=Math.max(E,l);Wl=Math.min(Wl,l);N=Math.max(N,la);S=Math.min(S,la)}
    if(N>-Infinity)out.push({L,N,S,x:L.tz.utc>=0?Math.max(180.5,E+.8):Math.min(179.5,Wl-.8)})}
  return out}
function dateLine(){const out=[],B=dateBends();
  for(let i=0;i<IDL.length;i++){const a=IDL[i],b=IDL[i+1];out.push(a);if(!b||a[0]!==180||b[0]!==180)continue;
    for(const k of B.filter(k=>k.N+1.2<a[1]&&k.S-1.2>b[1]).sort((p,q)=>q.N-p.N))out.push([180,k.N+1.2],[k.x,k.N+.4],[k.x,k.S-.4],[180,k.S-1.2])}
  return out}
function drawDateLine(){setData('dl',O.dl?{type:'FeatureCollection',features:[{type:'Feature',properties:{lab:'International Date Line'},geometry:{type:'LineString',coordinates:dateLine()}}]}:EMPTY);dlClock()}
const utcLab=h=>`UTC${h>=0?'+':'−'}${Math.abs(h)}`;
function dlText(){return dateBends().map(({L})=>{const d=new Date(Date.now()+L.tz.utc*3600e3),s=d.toLocaleString('en-GB',{timeZone:'UTC',weekday:'short',day:'numeric',month:'short',hour:'2-digit',minute:'2-digit'});
  return `Bends ${L.tz.utc>=0?'east':'west'} around ${L.name} (${L.tz.name}, ${utcLab(L.tz.utc)}) so the whole country shares one date. ${capitalOf(L).name} now: ${s}.`}).join(' ')}
function dlClock(){const el=$('#dlNote');if(el)el.textContent=O.dl?dlText():''}
setInterval(dlClock,30000);
onOverlays(()=>{
  map.addLayer({id:'dl-line',type:'line',source:'dl',layout:{'line-join':'round'},paint:{'line-color':'#ff9f45','line-width':['interpolate',['linear'],['zoom'],1,1.4,6,2.4],'line-opacity':.95,'line-dasharray':[4,2]}});
  map.addLayer({id:'dl-label',type:'symbol',source:'dl',layout:{'symbol-placement':'line','symbol-spacing':360,'text-field':['get','lab'],'text-font':FONT,'text-size':11.5,'text-keep-upright':true,'text-offset':[0,-.8]},paint:{'text-color':'#ffc58a',...HALO}})});
map.on('click','dl-line',e=>{if(picking)return;popup.setLngLat(e.lngLat).setHTML(`<b>International Date Line</b><br><small>${esc(dlText()||'Cross it heading east and the date goes back a day.')}</small>`).addTo(map)});
hover('dl-line',()=>!picking);

/* ---------- panel: countries, layers, and the tools ---------- */
function countries(){
  $('#lands').innerHTML=LANDS.map(L=>{const a=lArea(L),np=(L.ST.provinces||[]).length,ni=islandCount(L);
    const extra=L.regionIds.filter(r=>r!=='main'&&hasRegion(L,r));
    const info=a?`${fmt(a)} km² (${fmt(a/2.58999)} sq mi), ${likeArea(a)}${ni>1?` · ${ni} islands`:''}${np?` · ${np} provinces`:''}`:(L.ok===false?'Can’t be drawn in this browser':'Loading…');
    return `<li><span class="nm"><span class="sw-dot" style="background:${L.color}"></span>${esc(L.name)}<small>${esc(info)}</small></span>
      <span class="acts"><button class="btn sm" data-go="${L.id}">Go</button>${extra.map(r=>`<button class="btn sm" data-go="${L.id}" data-r="${r}" title="${esc(L.regions[r].name)}: ${fmt(lArea(L,r))} km²">${esc(L.regions[r].name)}</button>`).join('')}<a class="btn sm" href="${esc(L.editor)}" target="_blank" rel="noopener" title="Open ${esc(L.name)}’s map editor; this map follows your edits">Edit ↗</a></span></li>`}).join('')}
$('#lands').addEventListener('click',e=>{const b=e.target.closest('[data-go]');if(b)goLand(b.dataset.go,b.dataset.r)});
$('#goAll').onclick=goAll;

const LAYERS=[['cities','Cities'],['labels','Labels'],['provnames','Province names'],['borders','Borders'],['roads','Roads'],['provfill','Province colours'],['grid','Lat/long lines'],['dl','Date line']];
function layerChips(){$('#layers').innerHTML=LAYERS.map(([k,n])=>`<button class="chip${O[k]?' on':''}" data-k="${k}" aria-pressed="${!!O[k]}">${n}</button>`).join('')}
$('#layers').addEventListener('click',e=>{const b=e.target.closest('[data-k]');if(!b)return;const k=b.dataset.k;O[k]=!O[k];saveO();layerChips();
  if(['cities','labels','provnames'].includes(k))applyVis();else if(k==='grid')drawGrid(true);else if(k==='dl')drawDateLine();else renderBase()});

/* projection: a globe is true to scale everywhere; tools that compare sizes (true size) ask for the flat map while they're on */
function setProj(p){O.proj=p==='mercator'?'mercator':'globe';saveO();seg();try{map.setProjection({type:O.proj})}catch(e){}refreshTools()}
function seg(){$$('#base button').forEach(b=>b.classList.toggle('on',b.dataset.b===O.base));$$('#proj button').forEach(b=>b.classList.toggle('on',b.dataset.p===O.proj))}
$('#proj').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;O.projAuto=null;setProj(b.dataset.p)});
$('#base').addEventListener('click',e=>{const b=e.target.closest('button');if(!b||b.dataset.b===O.base)return;O.base=b.dataset.b;saveO();seg();ready=false;map.setStyle(STYLES[O.base]);renderBase()});
$('#ptog').onclick=()=>{const p=$('#panel'),c=p.classList.toggle('closed');$('#ptog').textContent=c?'Show':'Hide';$('#ptog').setAttribute('aria-expanded',String(!c))};

/* tools: {id, title, order, html, init(sec), draw(), toggled(on)}; each is a switch with its controls under it.
   O[id] says whether it's on; draw() runs on every change of the countries' maps and whenever the tool asks. */
const TOOLS=[];
function tool(t){const sec=document.createElement('section');sec.className='tool';sec.id='s-'+t.id;sec.dataset.order=t.order||0;
  sec.innerHTML=`<label class="sw"><input type="checkbox" id="t-${t.id}"> ${esc(t.title)}</label><div class="sub">${t.html||''}</div>`;
  const after=[...$('#tools').children].find(s=>+s.dataset.order>(t.order||0));$('#tools').insertBefore(sec,after||null);
  t.sec=sec;t.q=s=>sec.querySelector(s);TOOLS.push(t);
  sec.querySelector('#t-'+t.id).addEventListener('change',e=>setTool(t.id,e.target.checked));
  if(t.init)t.init(sec);syncTool(t);if(t.draw)t.draw();return t}
function syncTool(t){t.sec.querySelector('#t-'+t.id).checked=!!O[t.id];t.sec.classList.toggle('on',!!O[t.id])}
function setTool(id,on){const t=TOOLS.find(t=>t.id===id);if(!t)return;on=!!on;if(!!O[id]===on){syncTool(t);return}O[id]=on;saveO();syncTool(t);if(!on&&picking===id)cancelPick();if(t.toggled)t.toggled(on);if(t.draw)t.draw()}
function refreshTools(){for(const t of TOOLS)if(t.draw)t.draw()}

seg();layerChips();countries();status();drawGrid();drawDateLine();
