'use strict';
/* Distance rings: kilometres or flight hours around any capital or city of any country (lands.js), or a point picked
   on the map. Settings: O.rg (on), O.rgAt (a place id, or [lon, lat]), O.unit ('km' or 'h'). */
(()=>{
const RINGS={km:[500,1000,2000,3000,5000],h:[1,2,3,4,6]},KMH=850;
if(O.rgAt===undefined){O.rgAt=Array.isArray(O.centre)?O.centre:null;saveO()}
const centre=()=>placeOf(O.rgAt);
let T;
function draw(){if(!T)return;const C=centre(),u=O.unit==='h'?'h':'km';
  setHTML(T.q('#rgAt'),placeOptions(O.rgAt));
  T.q('#rgPick').classList.toggle('on',picking==='rg');
  T.q('#rgUnit').querySelectorAll('button').forEach(b=>b.classList.toggle('on',b.dataset.u===u));
  setData('marks',O.rg&&C.kind==='point'?{type:'FeatureCollection',features:[{type:'Feature',properties:{},geometry:{type:'Point',coordinates:ll(C.p)}}]}:EMPTY);
  if(!O.rg){setData('rings',EMPTY);return}const f=[];
  for(const v of RINGS[u]){const km=u==='h'?(v-.5)*KMH:v,lab=u==='h'?`${v} h flight · ${fmt(km)} km`:`${fmt(v)} km · ${fmt(v/1.609)} mi`;
    f.push({type:'Feature',properties:{},geometry:{type:'LineString',coordinates:circle(C.p,km)}});
    f.push({type:'Feature',properties:{label:lab},geometry:{type:'Point',coordinates:ll(dest(C.p,152,km))}})}
  setData('rings',{type:'FeatureCollection',features:f})}
source('rings');source('marks');
onOverlays(()=>{
  map.addLayer({id:'rings-line',type:'line',source:'rings',filter:['==',['geometry-type'],'LineString'],paint:{'line-color':'#ffffff','line-width':1.3,'line-opacity':.8,'line-dasharray':[3,2]}});
  map.addLayer({id:'marks-dot',type:'circle',source:'marks',paint:{'circle-radius':5,'circle-color':'#fff','circle-stroke-color':'#d1495b','circle-stroke-width':2.5}});
  map.addLayer({id:'rings-label',type:'symbol',source:'rings',filter:['==',['geometry-type'],'Point'],layout:{'text-field':['get','label'],'text-font':FONT,'text-size':12},paint:{'text-color':'#ffffff',...HALO}})});
T=tool({id:'rg',title:'Distance rings',order:30,
  html:`<div class="seg" id="rgUnit"><button data-u="km">Kilometres</button><button data-u="h">Flight hours</button></div>
    <label class="lab">Centred on<select class="f" id="rgAt" aria-label="Centre the rings on"></select></label>
    <div class="row" style="margin-top:8px"><button class="btn sm" id="rgPick">Pick a centre on the map</button></div>
    <p class="note">Flight hours assume ${KMH} km/h cruise, less 30 min for take-off and landing.</p>`,
  init(){T=this;
    this.q('#rgUnit').addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;O.unit=b.dataset.u;saveO();draw()});
    this.q('#rgAt').onchange=e=>{if(e.target.value==='pt')return;O.rgAt=e.target.value;saveO();draw()};
    this.q('#rgPick').onclick=()=>pick(picking==='rg'?null:'rg',p=>{O.rgAt=p;saveO();setTool('rg',true);draw()})},
  draw});
})();
