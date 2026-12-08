'use strict';
/* Flight paths: great-circle routes and flight times from any capital or city of any country (lands.js) to world hubs,
   the other countries' capitals, and the origin country's own far-off ports and islands.
   Settings: O.fl (on), O.flFrom (a place id), O.flOff (destinations switched off). */
(()=>{
const KMH=850,TURN=.5; // cruise speed, plus 30 min for take-off and landing
const HUBS=[['HND','Tokyo Haneda',35.5494,139.7798],['ICN','Seoul Incheon',37.4602,126.4407],['TPE','Taipei Taoyuan',25.0797,121.2342],
  ['HKG','Hong Kong',22.308,113.9185],['MNL','Manila',14.5086,121.0198],['SIN','Singapore Changi',1.3644,103.9915],['SYD','Sydney',-33.9399,151.1753],
  ['HNL','Honolulu',21.3245,-157.9251],['ANC','Anchorage',61.1743,-149.9963],['YVR','Vancouver',49.1967,-123.1815],['SFO','San Francisco',37.6213,-122.379],
  ['LAX','Los Angeles',33.9416,-118.4085],['DXB','Dubai',25.2532,55.3657],['DEL','Delhi',28.5562,77.1],['JNB','Johannesburg',-26.1392,28.246],
  ['LHR','London Heathrow',51.47,-0.4543],['JFK','New York JFK',40.6413,-73.7781]].map(([id,name,lat,lon])=>({id,name,code:id,p:[lon,lat]}));
if(O.flOff===undefined){O.flOff=Array.isArray(O.hubs)?HUBS.map(h=>h.id).filter(id=>!O.hubs.includes(id)):[];saveO()}
const from=()=>placeOf(O.flFrom);
/* destinations: the hubs, every other country's capital, and places in the origin's country on another island or a port far away */
function rows(){const F=from(),out=HUBS.map(h=>({...h,grp:'World hubs'}));
  for(const L of LANDS){if(F.land===L){for(const p of placesOf(L))if(p.id!==F.id&&p.kind!=='centre'&&(p.region!==F.region||['port','capital'].includes(p.kind))&&distKm(F.p,p.p)>200)out.push({id:p.id,name:p.name,code:'Domestic',p:p.p,grp:L.name})}
    else{const c=capitalOf(L);out.push({id:c.id,name:c.name,code:L.name,p:c.p,grp:'Countries'})}}
  return out.map(r=>{const d=distKm(F.p,r.p);return{...r,d,t:d/KMH+TURN}}).filter(r=>r.d>50).sort((a,b)=>a.t-b.t)}
let T;
function draw(){if(!T)return;const F=from(),R=rows(),off=new Set(O.flOff);
  setHTML(T.q('#flFrom'),placeOptions(O.flFrom));
  setHTML(T.q('#flList'),R.map(r=>`<li data-h="${esc(r.id)}"><input type="checkbox" ${off.has(r.id)?'':'checked'} aria-label="Show route to ${esc(r.name)}"><span class="nm">${esc(r.name)}<small>${esc(r.code)}</small></span><span class="v"><b>${fmtT(r.t)}</b><small>${fmt(r.d)} km</small></span></li>`).join(''));
  if(!O.fl){setData('routes',EMPTY);setData('hubs',EMPTY);return}
  const sel=R.filter(r=>!off.has(r.id));
  setData('routes',{type:'FeatureCollection',features:sel.map(r=>({type:'Feature',properties:{label:`${r.name.split(' (')[0]} · ${fmtT(r.t)}`},geometry:{type:'LineString',coordinates:gcPath(F.p,r.p)}}))});
  setData('hubs',{type:'FeatureCollection',features:sel.map(r=>({type:'Feature',properties:{name:r.name,from:F.name,d:r.d,t:r.t},geometry:{type:'Point',coordinates:ll(r.p)}}))})}
source('routes');source('hubs');
onOverlays(()=>{
  map.addLayer({id:'routes-line',type:'line',source:'routes',layout:{'line-cap':'round'},paint:{'line-color':'#ffd166','line-width':['interpolate',['linear'],['zoom'],1,1.4,6,2.4],'line-opacity':.92}});
  map.addLayer({id:'hubs-dot',type:'circle',source:'hubs',paint:{'circle-radius':4.5,'circle-color':'#ffd166','circle-stroke-color':'#1d2b36','circle-stroke-width':1.5}});
  map.addLayer({id:'routes-label',type:'symbol',source:'routes',layout:{'symbol-placement':'line-center','text-field':['get','label'],'text-font':FONT,'text-size':12,'text-offset':[0,-.8]},paint:{'text-color':'#ffe6a7',...HALO}});
  map.addLayer({id:'hubs-label',type:'symbol',source:'hubs',layout:{'text-field':['get','name'],'text-font':FONT,'text-size':12.5,'text-anchor':'top','text-offset':[0,.7]},paint:{'text-color':'#fff',...HALO}})});
map.on('click','hubs-dot',e=>{if(picking)return;const f=e.features[0].properties;popup.setLngLat(e.lngLat).setHTML(`<b>${esc(f.name)}</b><br><small>From ${esc(f.from)}</small><br>${fmtT(+f.t)} · ${fmt(+f.d)} km`).addTo(map)});
hover('hubs-dot',()=>!picking);
T=tool({id:'fl',title:'Flight paths',order:20,
  html:`<label class="lab">From<select class="f" id="flFrom" aria-label="Fly from"></select></label>
    <ul class="lst" id="flList"></ul><div class="mini"><button data-all="1">Show all</button><button data-all="0">Hide all</button></div>
    <p class="note">Great-circle routes. Time = distance ÷ ${KMH} km/h cruise + 30 min for take-off and landing.</p>`,
  init(){T=this;
    this.q('#flFrom').onchange=e=>{O.flFrom=e.target.value;saveO();draw();const F=from();if(O.fl)map.flyTo({center:ll(F.p),zoom:Math.min(map.getZoom(),2.4),duration:1200})};
    this.q('#flList').addEventListener('click',e=>{const li=e.target.closest('li');if(!li)return;const id=li.dataset.h,off=new Set(O.flOff);
      if(e.target.tagName!=='INPUT'&&!off.has(id)&&O.fl){const r=rows().find(r=>r.id===id);if(r)fitTo(gcPath(from().p,r.p,64));return}
      off.has(id)?off.delete(id):off.add(id);O.flOff=[...off];saveO();setTool('fl',true);draw()});
    this.sec.querySelector('.mini').addEventListener('click',e=>{const b=e.target.closest('[data-all]');if(!b)return;O.flOff=b.dataset.all==='1'?[]:rows().map(r=>r.id);saveO();draw()})},
  toggled(on){if(on&&map.getZoom()>3){const F=from();map.flyTo({center:[wrapLon(F.p[0]),Math.max(-50,Math.min(50,F.p[1]+5))],zoom:1.9,duration:1400})}},
  draw});
})();
