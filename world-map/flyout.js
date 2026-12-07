'use strict';
/* Flight-performance model for the forces planner: how far a missile really reaches from a given launch altitude and
   speed, against a target at a given altitude.

   Published ranges are for one set of launch conditions, so every figure here is anchored to the published range at
   that reference launch, and physics works out how the range grows or shrinks away from it:

   - Air-to-air and rocket-powered air-to-surface missiles are flown out step by step: ISA 1976 standard atmosphere
     (density and speed of sound by altitude), thrust from the motor's specific impulse and burn time, zero-lift drag
     from a Mach-dependent drag curve, induced drag from the lift the missile pulls, gravity, a lofted climb, a
     coast to the top of the arc, a shallow glide that stays in thin air as long as lift allows, and level
     flight at the target's altitude. Rmax is the head-on range against a target closing at Mach 0.9; the no-escape zone (NEZ) is the range
     from which the missile still catches a target that turns away and runs at Mach 1.1.
   - Glide bombs: range scales with energy height, h + v²/2g (altitude plus the height the launch speed is worth),
     times the bomb's glide ratio.
   - Cruise missiles (turbofan, turbojet, ramjet): Breguet range equation. Flying the whole way at sea level instead of
     at cruise altitude changes lift-to-drag (dynamic pressure far from the design point), true airspeed and fuel
     consumption; an air launch adds the energy height of the release times the glide ratio.
   - Surface-to-air missiles: the radar horizon, 4.12·(√h_radar + √h_target) km with heights in metres (standard 4/3
     Earth refraction), caps the ring against low-flying targets.
   - Ballistic, hypersonic and surface-launched missiles are launched from the ground or a ship, so launch speed and
     altitude don't apply: their published range stands.

   These are physics-shaped estimates anchored to open-source ranges, not real firing tables. */
const FLY=(()=>{
const g0=9.80665,Rair=287.053,GAM=1.4,FT=.3048,NM=1.852;

/* ---------- ISA 1976 standard atmosphere ---------- */
const LAYERS=[[0,288.15,-.0065,101325],[11000,216.65,0,22632.06],[20000,216.65,.001,5474.889],[32000,228.65,.0028,868.0187],
  [47000,270.65,0,110.9063],[51000,270.65,-.0028,66.93887],[71000,214.65,-.002,3.956420]];
function atm(h){h=Math.max(0,Math.min(h,84000));let L=LAYERS[0];for(const l of LAYERS)if(h>=l[0])L=l;
  const [hb,Tb,lap,pb]=L,dh=h-hb,T=Tb+lap*dh,p=lap===0?pb*Math.exp(-g0*dh/(Rair*Tb)):pb*Math.pow(T/Tb,-g0/(lap*Rair));
  return{T,p,rho:p/(Rair*T),a:Math.sqrt(GAM*Rair*T)}}

/* zero-lift drag coefficient of a slender missile body by Mach number (transonic rise, then falling as 1/√(M²−1)) */
const CD=[[0,.32],[.8,.34],[.95,.5],[1.05,.72],[1.2,.7],[1.5,.6],[2,.48],[2.5,.42],[3,.37],[4,.32],[5,.29],[8,.26],[25,.24]];
function cd0(M){if(M<=CD[0][0])return CD[0][1];for(let i=1;i<CD.length;i++)if(M<=CD[i][0]){const [m0,c0]=CD[i-1],[m1,c1]=CD[i];return c0+(c1-c0)*(M-m0)/(m1-m0)}return CD[CD.length-1][1]}

/* ---------- generic missile classes (mass kg, propellant kg, diameter m, Isp s, burn s) ----------
   The class fixes how a missile's range responds to altitude and speed; its absolute range is set by the
   published figure. p2/tb2: share of propellant and burn time of a long second pulse (dual-pulse motors, modelled
   as a boost then a sustained burn so the envelope stays smooth). ram: ducted-rocket / ramjet
   sustainer (fuel kg, Isp s, cruise Mach). n: manoeuvre limit (g). loft: climb angle (deg). ki: induced-drag factor. */
const CLS={
  aamS:{m0:88,mp:27,d:.127,isp:240,tb:5,n:40,loft:12,ki:.1},
  aamM:{m0:157,mp:52,d:.178,isp:245,tb:8,n:35,loft:25,ki:.1},
  aamDP:{m0:210,mp:72,d:.203,isp:250,tb:6,p2:.4,tb2:20,n:35,loft:28,ki:.1},
  aamL:{m0:560,mp:235,d:.38,isp:250,tb:12,n:25,loft:30,ki:.1},
  aamLDP:{m0:450,mp:190,d:.3,isp:250,tb:9,p2:.4,tb2:25,n:25,loft:32,ki:.1},
  aamR:{m0:190,mp:14,d:.178,isp:235,tb:3,ram:{fuel:42,isp:800,M:3.6},n:35,loft:12,ki:.1},
  rkt:{m0:900,mp:400,d:.46,isp:250,tb:15,n:15,loft:35,ki:.08}};

/* fly one missile out; returns samples [t s, x m downrange, h m, V m/s] while it is still a threat */
function fly(c,h0,M0,ht,vend){const S=Math.PI*c.d*c.d/4,a0=atm(h0);
  let V=Math.max(M0*a0.a,60),gam=0,x=0,h=h0,m=c.m0,t=0,phase='boost';
  const p1=c.mp*(1-(c.p2||0)),md1=p1/c.tb,T1=md1*c.isp*g0,md2=c.p2?c.mp*c.p2/c.tb2:0,T2=md2*c.isp*g0;
  let fuel=c.ram?c.ram.fuel:0;const loft=c.loft*Math.PI/180,out=[];let apexSeen=false,lastRec=-1;
  for(let i=0;i<40000&&t<1500;i++){const A=atm(h),M=V/A.a,q=.5*A.rho*V*V,dt=t<c.tb+2?.02:.1;
    let T=0,md=0;
    if(t<c.tb){T=T1;md=md1}
    else if(c.p2&&t<c.tb+c.tb2){T=T2;md=md2}
    else if(c.ram&&fuel>0){const Vc=c.ram.M*A.a,D=q*S*cd0(M)+m*g0*Math.sin(gam);const Tmax=6500*Math.min(1,A.rho/.12);
      T=Math.max(0,Math.min(Tmax,D+(Vc-V)*m*.5));md=T/(c.ram.isp*g0);if(md*dt>fuel){md=fuel/dt;T=md*c.ram.isp*g0}fuel-=md*dt}
    const thrust=T>0;
    /* guidance: loft while the motor burns, coast to the top of the arc, glide down shallowly, hold the target's altitude */
    let gc=null;
    const up=Math.min(.9,Math.atan2(ht-h,6000));   // target above: climb towards it
    if(phase==='boost'){gc=Math.max(loft,up);if(c.ram&&t>=c.tb&&fuel>0){const hc=Math.min(18000,Math.max(h0,ht)+3000);gc=Math.max(-.15,Math.min(.25,(hc-h)/4000))}
      if(!thrust&&t>=c.tb&&!(c.ram&&fuel>0))phase='coast'}
    if(phase==='coast'&&gam<=0)phase='glide';
    if(phase==='coast'&&h<ht)gc=Math.max(0,up);
    if(phase==='glide'){apexSeen=true;gc=h>ht+300?-.08:Math.max(-.3,Math.min(.1,(ht-h)/2000))}   // shallow glide: stay high in thin air as long as lift allows
    let L=0;
    /* guidance pulls at most a few g and no more lift than the body and fins make (CL 3) */
    if(gc!==null){const want=m*(g0*Math.cos(gam)+V*(gc-gam)/2),lim=Math.min(6*m*g0,q*S*3);L=Math.max(-lim,Math.min(lim,want))}
    const D=q*S*cd0(M)+(q>1?c.ki*L*L/(q*S):0);
    const dV=(T-D)/m-g0*Math.sin(gam),dG=(L/m-g0*Math.cos(gam))/V;
    V+=dV*dt;gam+=dG*dt;x+=V*Math.cos(gam)*dt;h+=V*Math.sin(gam)*dt;m-=md*dt;t+=dt;
    if(phase==='coast'&&gam<=0)apexSeen=true;
    if(h<0){if(t<3){h=0;gam=Math.max(gam,0)}else break}
    const Ah=atm(h);
    if(V<20||V<.4*Ah.a&&!thrust)break;
    if(t>=c.tb&&!thrust&&h<=ht+1500&&V<vend(Ah))break;   // too slow near the target's altitude: the shot is over
    if(Math.floor(t*2)!==lastRec){lastRec=Math.floor(t*2);out.push([t,x,h,V])}}
  out.push([t,x,h,V]);return out}

/* Rmax (head-on, target closing) and NEZ (target running away) from a flyout: only points where the missile is
   at or above the target's altitude and still fast enough to manoeuvre count */
function envelope(tr,ht,vt,vend){let rmax=0,nez=0;const ve=vt?atm(ht).a*1.1:0;
  for(const [t,x,h,V] of tr){if(h<ht-500)continue;const A=atm(h);if(V<vend(A))continue;rmax=Math.max(rmax,x+vt*t);
    /* a fleeing target turns away (~6 s) and runs at Mach 1.1 with afterburner; the missile needs 300 m/s more than it
       to run it down and still manoeuvre */
    if(V>=Math.max(1.3*A.a,ve+300))nez=Math.max(nez,x-ve*Math.max(0,t-6))}
  return{rmax,nez}}

/* ---------- which model a weapon uses ---------- */
function kind(w,km){
  if(w.k==='aam'){if(w.mot==='ram')return'aamR';if(km>=280)return w.mot==='dp'?'aamLDP':'aamL';if(w.mot==='dp')return'aamDP';return km<60?'aamS':'aamM'}
  if(w.k==='glide'||w.k==='bomb')return'glide';
  if(w.k==='arm'||w.mot==='srm')return'rkt';
  if(w.k==='lacm'||w.k==='asm')return(w.m||0)>=1.5||w.mot==='ram'?'ram':'tf';
  if(w.k==='sam'||w.k==='laser')return'sam';
  return'fixed'}

const REF={aam:{h:40000*FT,M:1.2},rkt:{h:35000*FT,M:.9},glide:{h:40000*FT,M:.9},tf:{h:33000*FT,M:.8},ram:{h:33000*FT,M:.9}};
const LD={glide:7,tf:6,ram:4};
const vt=h=>.9*atm(h).a;
const vendAAM=A=>Math.max(1.1*A.a,.9*A.a+150),vendRkt=A=>.7*A.a;

const cache=new Map();
function flyCached(cls,h,M,ht,vend,vtFn){const k=[cls,Math.round(h/50),Math.round(M*100),Math.round(ht/50),vtFn?1:0].join('|');
  if(cache.has(k))return cache.get(k);const tr=fly(CLS[cls],h,M,ht,vend),e=envelope(tr,ht,vtFn?vtFn(ht):0,vend);
  if(cache.size>4000)cache.clear();cache.set(k,e);return e}

/* sea-level cruise vs. design cruise altitude for a Breguet-range missile (same Mach): L/D, true airspeed, fuel burn */
function seaLevelFactor(cls){const hd=cls==='ram'?15000:9000,s=atm(0),d=atm(hd);
  const qr=(s.rho*s.a*s.a)/(d.rho*d.a*d.a),ld=2/(qr+1/qr),v=s.a/d.a,c=cls==='ram'?1:Math.sqrt(d.T/s.T);return ld*v*c}
const eh=(h,V)=>h+V*V/(2*g0);   // energy height, m

/* range of weapon w (published km = pub) under conditions c:
   {air: launched from an aircraft, h launch altitude m, M launch Mach, ht target altitude m, lo sea-skimming the whole
   way, mast radar height m}. Returns {km, nez (air-to-air only), dyn (whether conditions change it), why} */
function range(w,pub,c){const k=kind(w,pub),out={km:pub,nez:null,dyn:false,why:'Published range'};
  if(k==='sam'){out.dyn=true;const hor=4.12*(Math.sqrt(c.mast||10)+Math.sqrt(Math.max(0,c.ht)));
    if(hor<pub){out.km=hor;out.why=`Radar horizon against a target at ${Math.round(c.ht/FT).toLocaleString('en')} ft`}else out.why='Published range (target above the radar horizon)';return out}
  if(k==='fixed')return out;
  if(k.startsWith('aam')){if(!c.air){out.why='Published range';return out}
    const r=REF.aam,ref=flyCached(k,r.h,r.M,r.h,vendAAM,vt),cur=flyCached(k,c.h,c.M,c.ht,vendAAM,vt),s=pub*1000/ref.rmax;
    out.km=cur.rmax*s/1000;out.nez=Math.max(0,cur.nez*s/1000);out.dyn=true;out.why='Head-on against a Mach 0.9 target; NEZ against one turning away';return out}
  if(k==='rkt'){if(!c.air)return out;const r=REF.rkt,ref=flyCached('rkt',r.h,r.M,0,vendRkt),cur=flyCached('rkt',c.h,c.M,0,vendRkt);
    out.km=pub*cur.rmax/ref.rmax;out.dyn=true;out.why='Rocket flyout from this altitude and speed';return out}
  if(k==='glide'){if(!c.air)return out;const r=REF.glide,e0=eh(r.h,r.M*atm(r.h).a),e1=eh(c.h,c.M*atm(c.h).a);
    out.km=pub*e1/e0;out.dyn=true;out.why='Glide: energy height × glide ratio';return out}
  /* cruise missiles: Breguet; sea-skimming profile only matters for those whose published range assumes high cruise */
  let km=pub;const why=[];
  if(c.lo&&w.pf==='hi'){km=w.lo?w.lo*(w.nmi?NM:1):pub*seaLevelFactor(k);why.push('sea-skimming the whole way')}
  if(c.air){const r=w.ap?REF[k]:{h:0,M:0},e0=eh(r.h,r.M*atm(r.h).a),e1=eh(c.h,c.M*atm(c.h).a);
    km=Math.max(km*.3,km+(e1-e0)/1000*LD[k]);why.push(w.ap?'air-launch energy vs. a 33,000 ft release':'air-launch energy (published range is for a surface launch)')}
  out.km=km;out.dyn=c.air||w.pf==='hi';out.why=why.length?why.join('; ').replace(/^./,s=>s.toUpperCase()):'Published range';return out}

return{atm,cd0,fly,range,kind,seaLevelFactor,FT,CLS}})();
if(typeof module!=='undefined')module.exports=FLY;
