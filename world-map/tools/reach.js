'use strict';
/* Military reach: how far a country's weapons reach from its own territory. The weapons are every weapon its forces
   carry in arsenal.js (the country's `country` id in lands.js), so new kit shows up here on its own.
   Settings: O.mr (on), O.mrLand (lands.js id), O.mrFrom ('all', a region id, or 'capital'), O.mrSel {country: [weapon ids]}. */
(()=>{
const A=ARSENAL,KIND={icbm:'ICBM / SLBM',bm:'Ballistic missile',hgv:'Hypersonic missile',rkt:'Guided rocket',lacm:'Land-attack cruise missile',arm:'Anti-radiation missile',glide:'Glide bomb',bomb:'Gravity bomb',asm:'Anti-ship missile',sam:'Surface-to-air missile',bmd:'Missile defence',laser:'Laser air defence',aam:'Air-to-air missile',torp:'Torpedo'};
const STRIKE=new Set(['icbm','bm','hgv','lacm','asm']);
const armed=()=>LANDS.filter(L=>L.country&&A.platforms.some(p=>p.c.includes(L.country)));
/* a country's weapons: everything its platforms carry, longest range first */
function weapons(cty){const ids=new Set();for(const p of A.platforms)if(p.c.includes(cty))for(const w of p.w||[])ids.add(w);
  return [...ids].map(id=>({id,...A.weapons[id]})).filter(w=>w.n&&weaponKm(w)>0).sort((a,b)=>weaponKm(b)-weaponKm(a))}
/* settings: the old panel's Vennsa-only list carries over */
if(!O.mrSel){O.mrSel={};if(Array.isArray(O.arms))O.mrSel.VNS=O.arms.filter(id=>A.weapons[id]);O.mrFrom=O.from==='kalon'?'capital':O.from||'all';saveO()}
const land=()=>{const L=LAND_BY.get(O.mrLand);return L&&armed().includes(L)?L:armed()[0]||null};
const selOf=L=>{if(!O.mrSel[L.country])O.mrSel[L.country]=weapons(L.country).filter(w=>STRIKE.has(w.k)).slice(0,4).map(w=>w.id);return new Set(O.mrSel[L.country])};
/* reach from an area = its outline pushed out by the range: for each bearing, start from the hull point furthest
   that way and travel the range along the globe (exact for a single point, close for an island) */
function reachShape(L,r,km){const g=L.G[r],P=L.HULL[r].map(([x,y])=>[(x-g.cx)*g.km,(g.cy-y)*g.km]),out=[];
  for(let i=0;i<=180;i++){const t=i*2,ux=Math.sin(rad(t)),uy=Math.cos(rad(t));let best=P[0],bv=-Infinity;for(const p of P){const v=p[0]*ux+p[1]*uy;if(v>bv){bv=v;best=p}}
    out.push(dest(lGeo(L,r,g.cx+best[0]/g.km,g.cy-best[1]/g.km),t,km))}
  out[0][0]=near(out[0][0],g.lon);unwrap(out);out[out.length-1]=[...out[0]];return out}
let T;
function draw(){if(!T)return;const L=land(),none=T.q('#mrNone');
  none.hidden=!!L;T.q('#mrBody').hidden=!L;
  if(!L){none.textContent=`No forces are listed for ${LANDS.map(L=>L.name).join(' or ')} yet: add the country to arsenal.js and set its country id in lands.js.`;setData('reach',EMPTY);return}
  setHTML(T.q('#mrLand'),armed().map(l=>`<option value="${l.id}"${l===L?' selected':''}>${esc(l.name)}</option>`).join('')+LANDS.filter(l=>!armed().includes(l)).map(l=>`<option disabled>${esc(l.name)} (no forces listed yet)</option>`).join(''));
  const cap=capitalOf(L),from=O.mrFrom==='capital'||L.regions[O.mrFrom]?O.mrFrom:'all';
  setHTML(T.q('#mrFrom'),[['all',`Anywhere in ${L.name}`],...(L.regionIds.length>1?L.regionIds.map(r=>[r,L.regions[r].name]):[]),['capital',cap.name]].map(([v,n])=>`<option value="${v}"${v===from?' selected':''}>${esc(n)}</option>`).join(''));
  const W=weapons(L.country),on=selOf(L);
  setHTML(T.q('#mrList'),W.map(w=>{const km=weaponKm(w),col=WEAPON_COL[w.k]||'#ccc';return `<li data-a="${w.id}"><input type="checkbox" ${on.has(w.id)?'checked':''} aria-label="Show ${esc(w.n)} range"><span class="nm"><span class="sw-dot" style="background:${col}"></span>${esc(w.n)}<small>${esc(KIND[w.k]||w.k||'')}${w.nuc?' · nuclear-capable':''}</small></span><span class="v"><b style="color:${col}">${fmt(km)} km</b><small>${fmt(km/NMI)} nmi</small></span></li>`}).join(''));
  if(!O.mr||!L.G){setData('reach',EMPTY);return}
  const f=[];W.filter(w=>on.has(w.id)).forEach((w,i)=>{const km=weaponKm(w),col=WEAPON_COL[w.k]||'#ccc';
    const shapes=from==='capital'?[circle(cap.p,km,180)]:(from==='all'?L.regionIds:[from]).filter(r=>hasRegion(L,r)).map(r=>reachShape(L,r,km));if(!shapes.length)return;
    for(const s of shapes)f.push({type:'Feature',properties:{color:col},geometry:{type:'Polygon',coordinates:[s]}});
    const s0=shapes[0],k=Math.round((.3+.045*i)*(s0.length-1));
    f.push({type:'Feature',properties:{color:col,label:`${w.n.replace(/^[A-Z]+-\d+\w*\s(\/\s\S+\s)?/,'')} · ${fmt(km)} km`},geometry:{type:'Point',coordinates:ll(s0[k])}})});
  setData('reach',{type:'FeatureCollection',features:f})}
source('reach');
/* added first, so the reach areas sit under every other overlay */
overlayHooks.unshift(()=>{
  map.addLayer({id:'reach-fill',type:'fill',source:'reach',filter:['==',['geometry-type'],'Polygon'],paint:{'fill-color':['get','color'],'fill-opacity':.06}});
  map.addLayer({id:'reach-line',type:'line',source:'reach',filter:['==',['geometry-type'],'Polygon'],paint:{'line-color':['get','color'],'line-width':1.6,'line-opacity':.95}});
  map.addLayer({id:'reach-label',type:'symbol',source:'reach',filter:['==',['geometry-type'],'Point'],layout:{'text-field':['get','label'],'text-font':FONT,'text-size':12,'text-allow-overlap':false},paint:{'text-color':['get','color'],...HALO}})});
if(ready)overlayHooks[0]();
T=tool({id:'mr',title:'Military reach',order:40,
  html:`<p class="note" id="mrNone" style="margin-top:0" hidden></p><div id="mrBody">
    <div class="fcols"><label>Country<select class="f" id="mrLand"></select></label><label>Launched from<select class="f" id="mrFrom"></select></label></div>
    <ul class="lst scroll" id="mrList"></ul>
    <p class="note">Every weapon the country’s forces carry (from the forces planner’s catalogue), at its maximum range, drawn from the edge of the launch area. Air- and sea-launched weapons reach further once the aircraft or ship moves out: place them with Military forces.</p></div>`,
  init(){T=this;
    this.q('#mrLand').onchange=e=>{O.mrLand=e.target.value;O.mrFrom='all';saveO();draw()};
    this.q('#mrFrom').onchange=e=>{O.mrFrom=e.target.value;saveO();draw()};
    this.q('#mrList').addEventListener('click',e=>{const li=e.target.closest('li');const L=land();if(!li||!L)return;const id=li.dataset.a,s=selOf(L);
      s.has(id)?s.delete(id):s.add(id);O.mrSel[L.country]=[...s];saveO();setTool('mr',true);draw()})},
  toggled(on){const L=land();if(on&&L&&map.getZoom()>3){const c=capitalOf(L).p;map.flyTo({center:[wrapLon(c[0]),c[1]-3],zoom:2.5,duration:1400})}},
  draw});
})();
