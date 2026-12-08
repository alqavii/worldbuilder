'use strict';
/* True size: real-size copies of any country or island (from lands.js), dragged anywhere on Earth. A copy is carried by a
   rotation of the globe, so its shape and area stay exact; on the flat map it grows away from the equator just like the
   land underneath. Copies are kept in this browser: O.copies = [{id, land, regions, at, spin, place}]. */
(()=>{
/* places to compare against: [group, [[id, name, lat, lon, km²]]] */
const PLACES=[
  ['Europe',[['uk','United Kingdom',54.3,-2.4,242495],['ireland','Ireland',53.4,-8.0,84421],['france','France',46.6,2.4,551695],['spain','Spain',40.2,-3.6,505990],['italy','Italy',42.6,12.7,301340],['germany','Germany',51.2,10.4,357588],['poland','Poland',52.1,19.4,312696],['sweden','Sweden',62.6,16.4,450295],['iceland','Iceland',64.9,-18.6,103000],['greece','Greece',39.3,22.4,131957]]],
  ['Asia and the Pacific',[['japan','Japan',36.6,138.4,377975],['korea','South Korea',36.4,127.9,100210],['taiwan','Taiwan',23.7,121.0,36197],['philippines','Philippines',12.6,122.4,300000],['vietnam','Vietnam',16.0,106.3,331212],['srilanka','Sri Lanka',7.9,80.7,65610],['borneo','Borneo',0.6,114.0,743330],['nz','New Zealand',-41.3,173.0,268021],['hawaii','Hawaii',20.5,-157.4,28311]]],
  ['The Americas',[['texas','Texas',31.3,-99.3,695662],['arizona','Arizona',34.3,-111.7,295234],['california','California',37.2,-119.5,423970],['florida','Florida',28.3,-82.4,170312],['newyork','New York State',42.9,-75.5,141297],['alaska','Alaska',64.4,-152.3,1723337],['cuba','Cuba',21.7,-79.3,109884],['ecuador','Ecuador',-1.5,-78.4,283561],['chile','Central Chile',-33.5,-71.0,null]]],
  ['Africa and the Middle East',[['egypt','Egypt',26.6,30.0,1002450],['israel','Israel',31.3,35.0,22072],['uae','United Arab Emirates',24.0,54.3,83600],['madagascar','Madagascar',-19.2,46.7,587041],['kenya','Kenya',0.3,37.9,580367]]],
  ['Polar',[['greenland','Greenland',72.0,-40.0,2166086],['svalbard','Svalbard',78.6,16.4,61022],['antarctica','Antarctic Peninsula',-68.5,-64.5,null]]],
  ['Islands',[['hongkong','Hong Kong',22.36,114.13,1114],['singapore','Singapore',1.35,103.82,735],['okinawa','Okinawa Island',26.48,127.93,1207],['guam','Guam',13.44,144.79,544],['oahu','Oʻahu',21.47,-157.98,1545],['maui','Maui',20.8,-156.33,1883],['tenerife','Tenerife',28.29,-16.63,2034],['mauritius','Mauritius (main island)',-20.28,57.57,1865],['bahrain','Bahrain',26.07,50.55,786],['isleofman','Isle of Man',54.23,-4.55,572],['malta','Malta',35.92,14.41,316],['barbados','Barbados',13.17,-59.55,439]]],
  ['Cities and small countries',[['nyc','New York City',40.71,-73.98,778],['london','Greater London',51.5,-0.12,1572],['tokyo','Tokyo (23 wards)',35.68,139.74,627],['luxembourg','Luxembourg',49.78,6.1,2586]]]];
const PLACE_BY=new Map();for(const [,l] of PLACES)for(const [id,name,lat,lon,km2] of l)PLACE_BY.set(id,{id,name,lat,lon,km2});
const PAL=['#5ee0c9','#b197fc','#80ed99','#4cc9f0','#ffb86b','#ff8fab','#ffd166'];

/* settings: carry over the three fixed copies of the old panel (Vennsa, Harper Island, Zaraya) */
if(!Array.isArray(O.copies)){O.copies=[];const old=(on,land,regions,k)=>{if(on&&LAND_BY.has(land))O.copies.push({id:'c'+O.copies.length,land,regions,at:O[k+'At']||null,spin:O[k+'Spin']||0,place:O[k+'Place']||null})};
  old(O.ts,'vennsa',O.tsHarper?['main','harper']:['main'],'ts');old(O.th,'vennsa',['harper'],'th');old(O.tz,'zaraya',['main'],'tz');
  O.ts=O.copies.length>0;if(O.tsPrevProj)O.projAuto=O.tsPrevProj;saveO()}
const copies=()=>O.copies.filter(c=>LAND_BY.has(c.land));
const nid=()=>'c'+Date.now().toString(36)+Math.random().toString(36).slice(2,5);

/* what can be copied: each country whole, and each of its landmasses when it has several */
function choices(){const out=[];for(const L of LANDS){const rs=L.regionIds;
  if(rs.length>1){for(const r of rs)out.push({land:L.id,regions:[r],name:L.regions[r].name});out.push({land:L.id,regions:rs,name:`${L.name}, all of it`})}
  else out.push({land:L.id,regions:rs,name:L.name})}return out}
const nameOf=c=>{const L=LAND_BY.get(c.land);return c.regions.length===L.regionIds.length?L.name:c.regions.map(r=>L.regions[r].name).join(' + ')};
const areaOf=c=>{const L=LAND_BY.get(c.land);return c.regions.reduce((a,r)=>a+lArea(L,r),0)};
const colOf=c=>{const L=LAND_BY.get(c.land),cs=copies(),i=cs.indexOf(c);return cs.slice(0,i).some(o=>o.land===c.land)||c.regions[0]!=='main'?PAL[i%PAL.length]:L.color};
const scale=c=>Math.sqrt(Math.max(1,areaOf(c)));               // km across, roughly
const homeKm=c=>Math.max(2,scale(c)*.1),cmpKm=c=>Math.max(300,scale(c)*3);
/* the copy turns about its first landmass's centre point (from the notes, where the country has them) */
function home(c){const L=LAND_BY.get(c.land);if(!hasRegion(L,c.regions[0])||!landPolys(L))return null;const g=L.G[c.regions[0]];
  const cityP=placesOf(L).find(p=>p.kind!=='centre'&&c.regions.includes(p.region));
  return {anchor:[g.lon,g.lat],city:cityP?{name:cityP.name,v:vec(cityP.p)}:null,polys:L.polys.filter(p=>c.regions.includes(p.r))}}
const atOf=c=>c.at||(home(c)?home(c).anchor:LAND_BY.get(c.land).view.center);
/* rotate the anchor to the equator at 0°, turn it about its own vertical, then up to the target: north stays up at the target */
function matrix(H,c,t){const [l0,p0]=H.anchor;return mm(Rz(rad(t[0])),mm(Ry(-rad(t[1])),mm(Rx(-rad(c.spin||0)),mm(Ry(rad(p0)),Rz(-rad(l0))))))}
function shape(c){const H=home(c);if(!H)return null;const t=atOf(c),M=matrix(H,c,t);
  const g=v=>unvec([M[0][0]*v[0]+M[0][1]*v[1]+M[0][2]*v[2],M[1][0]*v[0]+M[1][1]*v[1]+M[1][2]*v[2],M[2][0]*v[0]+M[2][1]*v[1]+M[2][2]*v[2]]);
  const polys=H.polys.map(p=>p.rings.map(r=>{const q=r.map(g);q[0][0]=near(q[0][0],t[0]);unwrap(q);q.push([...q[0]]);return q}));
  return {t,H,polys,city:H.city?{name:H.city.name,p:g(H.city.v)}:null}}
const cmpArea=(name,a,pl)=>{const r=a/pl.km2;return `${name} (${fmt(a)} km²) is ${r>=1.05?`${r<10?r.toFixed(1):fmt(r)}× the area of ${pl.name}`:r>.95?`about the same area as ${pl.name}`:`${Math.round(r*100)}% of the area of ${pl.name}`} (${fmt(pl.km2)} km²).`};
const closestPlace=a=>[...PLACE_BY.values()].filter(p=>p.km2).reduce((b,p)=>Math.abs(Math.log(p.km2/a))<Math.abs(Math.log(b.km2/a))?p:b);
function note(c,S){const name=nameOf(c),home0=distKm(S.H.anchor,S.t)<homeKm(c),pl=c.place&&PLACE_BY.get(c.place),spin=c.spin||0,out=[];
  out.push(home0?`Sitting on ${name}’s real position (${fmtLL(S.H.anchor)}).`:`Centred on ${fmtLL(S.t)}${spin?`, turned ${Math.abs(spin)}° ${spin>0?'clockwise':'anticlockwise'}`:''}.`);
  if(pl&&pl.km2&&distKm([pl.lon,pl.lat],S.t)<cmpKm(c))out.push(cmpArea(name,areaOf(c),pl));
  if(!home0){const m=(Math.cos(rad(S.H.anchor[1]))/Math.cos(rad(S.t[1])))**2;
    if(O.proj!=='mercator')out.push('On the globe nothing is stretched, so it stays the same size wherever you drag it; the flat map shows it grow and shrink like a normal web map would.');
    else if(Math.abs(m-1)>.05)out.push(`Drawn ${m>1?(m<10?m.toFixed(1):fmt(m))+'× as big here as at home':'at '+Math.round(m*100)+'% of its size at home'}, though the land is the same size: the flat map stretches everything more the further it is from the equator.`)}
  return out.join(' ')}

/* the flat map is where the true-size comparison shows: switch to it while copies are out, and back when they're put away */
function flat(){const on=O.ts&&copies().length>0;
  if(on&&O.proj!=='mercator'){O.projAuto=O.proj;setProj('mercator')}else if(!on&&O.projAuto){const p=O.projAuto;O.projAuto=null;setProj(p)}}
const zoomOf=c=>{const a=areaOf(c);return a>50000?7:a>5000?8.5:10};
function fit(c){const S=shape(c);if(S)fitTo(S.polys.flatMap(r=>r[0]),zoomOf(c))}
function moveTo(c,p,place){c.at=[wrapLon(p[0]),Math.max(-84,Math.min(84,p[1]))];c.place=place||null;saveO();draw()}
function add(land,regions){const c={id:nid(),land,regions,at:null,spin:0,place:null};O.copies.push(c);
  /* drop it in the middle of the view, unless that's near a country's real position: then over a place of about its size */
  const m=map.getCenter(),p=[m.lng,m.lat],nearHome=LANDS.some(L=>L.regionIds.some(r=>hasRegion(L,r)&&distKm(p,[L.G[r].lon,L.G[r].lat])<2500));
  if(nearHome&&areaOf(c)){const pl=closestPlace(areaOf(c));c.at=[pl.lon,pl.lat];c.place=pl.id}else c.at=[wrapLon(p[0]),Math.max(-80,Math.min(80,p[1]))];
  O.ts=true;saveO();syncTool(T);flat();list();draw();fit(c)}
function remove(c){O.copies=O.copies.filter(o=>o!==c);if(picking==='ts:'+c.id)cancelPick();saveO();flat();list();draw()}

const placeOpts=`<option value="">Move it over a place…</option>`+PLACES.map(([g,l])=>`<optgroup label="${esc(g)}">${l.map(([id,n])=>`<option value="${id}">${esc(n)}</option>`).join('')}</optgroup>`).join('');
function list(){const ul=T.q('#tsList'),cs=copies();
  ul.innerHTML=cs.length?cs.map(c=>`<li class="copy" data-c="${c.id}">
    <div class="ch"><span class="sw-dot" style="background:${colOf(c)}"></span><b>${esc(nameOf(c))}</b><small>${areaOf(c)?fmt(areaOf(c))+' km²':''}</small><button class="x" data-a="del" aria-label="Remove this copy">×</button></div>
    <select class="f" data-a="place" aria-label="Move it over a place">${placeOpts}</select>
    <div class="row" style="margin-top:6px"><button class="btn sm" data-a="pick">Click to place</button><button class="btn sm" data-a="fit">Zoom to it</button><button class="btn sm" data-a="home">Back home</button></div>
    <label class="rng">Turn <input type="range" data-a="spin" min="-180" max="180" step="5" value="${c.spin||0}" aria-label="Turn the copy"><b>${c.spin||0}°</b></label>
    <p class="note" data-a="note"></p></li>`).join(''):'<li class="empty">No copies yet. Pick a country or island above to add one.</li>'}
let T;
function draw(){if(!T)return;const f=[],cs=copies();
  for(const c of cs){const li=T.q(`[data-c="${c.id}"]`);if(!li)continue;const S=O.ts&&shape(c);
    li.querySelector('[data-a="pick"]').classList.toggle('on',picking==='ts:'+c.id);li.querySelector('[data-a="place"]').value=c.place&&PLACE_BY.has(c.place)?c.place:'';
    li.querySelector('[data-a="note"]').textContent=S?note(c,S):O.ts?'Waiting for the map renderer…':'';
    if(!S)continue;const col=colOf(c),small=areaOf(c)<5000;
    for(const rings of S.polys)f.push({type:'Feature',properties:{w:c.id,col},geometry:{type:'Polygon',coordinates:rings}});
    f.push({type:'Feature',properties:{w:c.id,k:'name',label:nameOf(c).toUpperCase(),tcol:col,up:small},geometry:{type:'Point',coordinates:ll(S.t)}});
    if(S.city)f.push({type:'Feature',properties:{w:c.id,k:'city',label:S.city.name},geometry:{type:'Point',coordinates:ll(S.city.p)}})}
  setData('ts',f.length?{type:'FeatureCollection',features:f}:EMPTY)}

source('ts');
onOverlays(()=>{
  map.addLayer({id:'ts-fill',type:'fill',source:'ts',filter:['==',['geometry-type'],'Polygon'],paint:{'fill-color':['get','col'],'fill-opacity':.32}});
  map.addLayer({id:'ts-line',type:'line',source:'ts',filter:['==',['geometry-type'],'Polygon'],layout:{'line-join':'round'},paint:{'line-color':['get','col'],'line-width':2}});
  map.addLayer({id:'ts-dot',type:'circle',source:'ts',filter:['==',['get','k'],'city'],paint:{'circle-radius':4,'circle-color':'#fff','circle-stroke-color':'#d1495b','circle-stroke-width':2}});
  map.addLayer({id:'ts-label',type:'symbol',source:'ts',filter:['==',['geometry-type'],'Point'],layout:{'text-field':['get','label'],'text-font':FONT,'text-size':['case',['==',['get','k'],'name'],14,11.5],'text-allow-overlap':true,'text-anchor':['case',['==',['get','k'],'city'],'left',['get','up'],'bottom','center'],'text-offset':['case',['==',['get','k'],'city'],['literal',[.7,0]],['get','up'],['literal',[0,-1.4]],['literal',[0,0]]]},paint:{'text-color':['case',['==',['get','k'],'name'],['get','tcol'],'#ffffff'],...HALO}})});

/* dragging a copy: it moves by as many degrees as the pointer does */
let drag=null,raf=0;
function down(e){const oe=e.originalEvent,id=e.features&&e.features[0]&&e.features[0].properties.w,c=copies().find(c=>c.id===id);if(!c||!O.ts||picking||(oe.touches&&oe.touches.length>1)||oe.button)return;
  e.preventDefault();drag={c,p0:[e.lngLat.lng,e.lngLat.lat],t0:atOf(c).slice()};map.getCanvas().style.cursor='grabbing';
  map.on('mousemove',move);map.on('touchmove',move);addEventListener('mouseup',up);addEventListener('touchend',up);addEventListener('touchcancel',up)}
function move(e){if(!drag)return;const d=drag;d.c.at=[wrapLon(d.t0[0]+near(e.lngLat.lng-d.p0[0],0)),Math.max(-84,Math.min(84,d.t0[1]+e.lngLat.lat-d.p0[1]))];
  if(!raf)raf=requestAnimationFrame(()=>{raf=0;draw()})}
function up(){if(!drag)return;const c=drag.c;drag=null;map.off('mousemove',move);map.off('touchmove',move);removeEventListener('mouseup',up);removeEventListener('touchend',up);removeEventListener('touchcancel',up);
  map.getCanvas().style.cursor='';const pl=c.place&&PLACE_BY.get(c.place);if(pl&&distKm([pl.lon,pl.lat],c.at)>cmpKm(c))c.place=null;saveO();draw()}
map.on('mousedown','ts-fill',down);map.on('touchstart','ts-fill',down);
map.on('mouseenter','ts-fill',()=>{if(!drag&&!picking)map.getCanvas().style.cursor='grab'});map.on('mouseleave','ts-fill',()=>{if(!drag)map.getCanvas().style.cursor=''});

T=tool({id:'ts',title:'True size',order:10,
  html:`<p class="note" style="margin-top:0">Real-size copies to drag anywhere on Earth. They keep their true area, so on the flat map they grow away from the equator, just like the land they pass over.</p>
    <select class="f" id="tsAdd" aria-label="Add a copy"></select><ul class="lst copies" id="tsList"></ul>`,
  init(){T=this;const sel=this.q('#tsAdd'),fill=()=>{sel.innerHTML='<option value="">Add a copy of…</option>'+choices().map(o=>`<option value="${o.land}:${o.regions.join('+')}">${esc(o.name)}</option>`).join('')};fill();
    sel.onchange=()=>{const [land,rs]=sel.value.split(':');sel.value='';if(land)add(land,rs.split('+'))};
    const ul=this.q('#tsList');
    ul.addEventListener('click',e=>{const b=e.target.closest('[data-a]'),li=e.target.closest('[data-c]');if(!b||!li||b.tagName==='SELECT'||b.tagName==='INPUT')return;const c=copies().find(c=>c.id===li.dataset.c);if(!c)return;const a=b.dataset.a;
      if(a==='del')remove(c);else if(a==='fit')fit(c);else if(a==='home'){c.at=null;c.place=null;c.spin=0;saveO();list();draw();fit(c)}
      else if(a==='pick')pick(picking==='ts:'+c.id?null:'ts:'+c.id,p=>moveTo(c,p))});
    ul.addEventListener('change',e=>{const li=e.target.closest('[data-c]'),c=li&&copies().find(c=>c.id===li.dataset.c);if(!c||e.target.dataset.a!=='place')return;const p=PLACE_BY.get(e.target.value);if(p){moveTo(c,[p.lon,p.lat],p.id);fit(c)}});
    ul.addEventListener('input',e=>{const li=e.target.closest('[data-c]'),c=li&&copies().find(c=>c.id===li.dataset.c);if(!c||e.target.dataset.a!=='spin')return;c.spin=+e.target.value;e.target.nextElementSibling.textContent=c.spin+'°';saveO();draw()});
    list()},
  toggled(on){if(on&&!copies().length){const o=choices()[0];if(o)add(o.land,o.regions)}flat();list()},
  draw});
stateHooks.push(()=>list());
})();
