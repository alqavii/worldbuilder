/* WebGL2 shaders for Vennsa Map Editor:
   - Vector-SDF coastline, continuous Mapgen4 elevation/moisture/variance fields
   - High-precision uOrigin + uWorldScale for jitter-free deep zoom (up to 4500x)
   - Fast-pathed 17-tap Gaussian Vogel-disc 3-biome ecotone blending
   - Rigid Voronoi Neighborhood Engine (9 urban zones, zero-swirl architecture, seam boulevards)
   - All-view Rail, High-Speed Rail, Metro, Ferry & Canal rendering
   - Rich UV-mapped infrastructure polygons (runways, taxiways, aprons, terminals, aircraft, cranes, ships, containers, marinas, dams, plazas)
   - Opaque per-district ground surfaces for generated cities; urban edges switch in whole patches, never cross-fade */
(function (global) {
  'use strict';

  function build(HX = 121, HY = 679) {
    const GEO_GLSL = `uniform vec4 uGeo,uGeoBox,uGeoRef;uniform float uGeoKm;
const float KMDEG=111.19508;
vec2 geoToCell(vec2 ll){float dl=ll.x-uGeoRef.y;dl-=360.*floor((dl+180.)/360.);return vec2(uGeoRef.z+dl*KMDEG*cos(radians(ll.y))/uGeoKm,uGeoRef.w-(ll.y-uGeoRef.x)*KMDEG/uGeoKm);}
vec2 cellToGeo(vec2 p){float lat=uGeoRef.x+(uGeoRef.w-p.y)*uGeoKm/KMDEG;return vec2(uGeoRef.y+(p.x-uGeoRef.z)*uGeoKm/(KMDEG*cos(radians(lat))),lat);}
float mercY(float lat){return log(tan(radians(45.+lat*.5)));}
float latOf(float my){return degrees(atan(sinh(my)));}
`;

    const GLSL_COMMON = `#version 300 es
precision highp float;precision highp int;precision highp usampler2D;precision highp sampler2D;
uniform vec2 uRes,uOrigin;uniform vec3 uView;uniform float uScale,uWorldScale;uniform vec2 uMap;uniform sampler2D uSdf;
/* LOOP0 is 0 at run time but opaque to the compiler: loops stay loops instead of being unrolled at every call site (keeps D3D/ANGLE compile times sane) */
#define LOOP0 min(0,int(uMap.x))
${GEO_GLSL}
float geoMask(vec2 p){if(p.x<0.||p.y<0.||p.x>uMap.x||p.y>uMap.y)return 0.;bool h=p.x<${HX}.&&p.y>=${HY}.;return (uGeo.y>.5)==h?1.:0.;}
uint hsh(uvec2 q){q*=uvec2(1597334673u,3812015801u);uint n=(q.x^q.y)*1597334673u;return n^(n>>16u);}
float h21(ivec2 i){return float(hsh(uvec2(i)))*2.3283064e-10;}
float vn(vec2 p){vec2 i=floor(p),f=p-i,u=f*f*(3.-2.*f);ivec2 I=ivec2(i);return mix(mix(h21(I),h21(I+ivec2(1,0)),u.x),mix(h21(I+ivec2(0,1)),h21(I+ivec2(1,1)),u.x),u.y);}
float fbm(vec2 p,float px,int oc){float a=.5,s=0.,t=0.,f=1.;int nO=oc+LOOP0;for(int i=0;i<nO;i++){float w=1.-smoothstep(.45,1.,px*f);s+=a*(w>0.?mix(.5,vn(p*f+vec2(float(i)*17.31,float(i)*-9.17)),w):.5);t+=a;a*=.5;f*=2.03;}return s/t;}
float rfbm(vec2 p,float px,int oc){float a=.5,s=0.,t=0.,f=1.,g=1.;int nO=oc+LOOP0;for(int i=0;i<nO;i++){float w=1.-smoothstep(.45,1.,px*f);float n=.3;if(w>0.){n=1.-abs(2.*vn(p*f+vec2(float(i)*5.7,float(i)*13.1))-1.);n*=n;n=mix(.3,n,w);}s+=a*n*g;g=clamp(n*1.8,0.,1.);t+=a;a*=.5;f*=2.07;}return s/t;}
const mat2 ROT=mat2(.8,-.6,.6,.8);
vec2 g2(ivec2 i){float a=h21(i)*6.2831853;return vec2(cos(a),sin(a));}
float gn(vec2 p){vec2 i=floor(p),f=p-i,u=f*f*f*(f*(f*6.-15.)+10.);ivec2 I=ivec2(i);
  return mix(mix(dot(g2(I),f),dot(g2(I+ivec2(1,0)),f-vec2(1,0)),u.x),mix(dot(g2(I+ivec2(0,1)),f-vec2(0,1)),dot(g2(I+ivec2(1,1)),f-vec2(1,1)),u.x),u.y);}
float gfbm(vec2 p,float px,int oc){float a=.5,s=0.,t=0.,f=1.;vec2 q=p;int nO=oc+LOOP0;for(int i=0;i<nO;i++){float w=1.-smoothstep(.45,1.,px*f);if(w>0.)s+=a*w*gn(q);t+=a;a*=.5;f*=2.;q=ROT*q*2.+vec2(3.1,-1.7);}return s/t;}
float ridge(vec2 p,float px,int oc){float a=.5,s=0.,t=0.,f=1.,g=1.;vec2 q=p;int nO=oc+LOOP0;for(int i=0;i<nO;i++){float w=1.-smoothstep(.45,1.,px*f),n=.4;if(w>0.){n=clamp(1.-abs(gn(q))*1.6,0.,1.);n*=n;n=mix(.4,n,w);}s+=a*n*g;g=clamp(n*1.8,0.,1.);t+=a;a*=.5;f*=2.;q=ROT*q*2.+vec2(5.3,1.1);}return s/t;}
float sdfAt(vec2 p){return texture(uSdf,p/uMap).r;}
float landS(vec2 p,float pc,float rough){return sdfAt(p)+(fbm(p*1.4,pc*1.4,8)-.5)*rough;}
const vec3 SHELF=vec3(34,118,120)/255.,MIDW=vec3(17,58,86)/255.,DEEPA=vec3(13,19,40)/255.,DEEPB=vec3(25,29,51)/255.,SURF=vec3(150,176,172)/255.;

/* ---------- Shared Cute Procedural City & Suburb Texture Engine ---------- */
float boxD(vec2 p,vec2 c,vec2 hs){vec2 d=abs(p-c)-hs;return max(d.x,d.y);}
float cv(float d,float pxm){return 1.-smoothstep(-pxm*.5-.05,pxm*.5+.05,d);}

vec2 crowns(vec2 P,float dens,float pxm){
  if(dens<=.01||pxm>24.)return vec2(0.,1.);
  vec2 gi=floor(P/8.5);float m=0.,s=1.;
  int n9=9+LOOP0;for(int k9=0;k9<n9;k9++){int i=k9%3-1,j=k9/3-1;
    vec2 cc=gi+vec2(float(i),float(j));ivec2 ic=ivec2(cc);
    if(h21(ic+ivec2(77,19))>dens)continue;
    vec2 ctr=(cc+.16+.68*vec2(h21(ic+ivec2(3,5)),h21(ic+ivec2(9,1))))*8.5;
    float r=2.2+3.4*h21(ic+ivec2(2,2)),d=length(P-ctr),a=1.-smoothstep(r-pxm-.05,r+pxm+.05,d);
    if(a>m){m=a;s=.92+.18*clamp(dot((ctr-P)/max(r,.1),vec2(.7,.7)),-1.,1.);}
  }
  return vec2(m,s);
}

/* Cute classic suburb roof palette (warm shingles, slate, terracotta, taupe) */
vec3 sroof(float h,float era){
  vec3 a=h<.2?vec3(.56,.34,.27):h<.4?vec3(.34,.35,.37):h<.6?vec3(.62,.52,.41):h<.8?vec3(.45,.41,.36):vec3(.67,.64,.58);
  vec3 b=h<.25?vec3(.36,.37,.40):h<.5?vec3(.52,.38,.31):h<.75?vec3(.58,.55,.49):vec3(.39,.42,.44);
  return mix(a,b,era);
}

struct SubLot{vec2 uv,hs;float sd,lw,lx,ly,row,h,h2,empty;vec2 bi;};
SubLot subLotOf(vec2 q,vec2 spitch,float vac){
  SubLot L;L.bi=floor(q/spitch);vec2 bl=q-L.bi*spitch;
  float sw=10.5;
  L.sd=sw*.5-min(min(bl.x,spitch.x-bl.x),min(bl.y,spitch.y-bl.y));
  vec2 inner=bl-sw*.5,Ls=spitch-sw;
  L.row=inner.y<Ls.y*.5?0.:1.;L.ly=L.row<.5?inner.y:Ls.y-inner.y;
  float nLots=max(2.,floor(Ls.x/mix(14.,21.,h21(ivec2(L.bi)+ivec2(4,9)))));
  L.lw=Ls.x/nLots;float li=floor(clamp(inner.x,0.,Ls.x-.01)/L.lw);L.lx=inner.x-li*L.lw;
  ivec2 lid=ivec2(L.bi*vec2(64.,2.))+ivec2(int(li),int(L.row));
  L.h=h21(lid+ivec2(17,3));L.h2=h21(lid+ivec2(5,29));
  L.empty=step(L.h,vac);
  L.uv=vec2(L.lx,L.ly);L.hs=vec2(max(3.2,(L.lw-2.*mix(2.,3.6,L.h2))*.5),mix(11.,15.,L.h2)*.5);
  return L;
}

float subHouseD(SubLot L,out vec2 uv,out vec2 hs){
  float sm=mix(2.,3.6,L.h2),sb=mix(6.,9.5,L.h),hd=mix(11.,15.,L.h2);
  hs=vec2(max(3.2,(L.lw-2.*sm)*.5),hd*.5);
  vec2 ctr=vec2(L.lw*.5,sb+hd*.5);uv=vec2(L.lx,L.ly)-ctr;
  return L.empty>.5||L.sd>0.?1e3:boxD(vec2(L.lx,L.ly),ctr,hs);
}

vec3 suburbDetailTex(vec2 ql,vec2 P,vec2 Ll,vec2 spitch,float vac,float pxm,float era,float can,vec3 lawn){
  vec3 tree=vec3(.13,.2,.1),asph=vec3(.34,.35,.36),side=vec3(.64,.63,.60);
  SubLot L=subLotOf(ql,spitch,vac);vec2 uv,hs;float dH=subHouseD(L,uv,hs);
  float stC=cv(-L.sd,pxm),swk=cv(-L.sd-1.8,pxm)*stC;
  vec3 g=mix(asph*(.95+.06*vn(P*.4)),side,cv(L.sd+1.8,pxm)*stC);
  vec3 lw=lawn*(.88+.22*fract(L.h*17.));if(fract(L.h*23.)>.86)lw=mix(lw,vec3(.52,.48,.35),.55);
  float sm=mix(2.,3.6,L.h2),sb=mix(6.,9.5,L.h),hd=mix(11.,15.,L.h2),dx=L.h2<.5?sm+.5:L.lw-sm-5.5;
  vec3 yard=lw;
  float dv=cv(boxD(vec2(L.lx,L.ly),vec2(dx+2.5,sb*.5),vec2(2.5,sb*.5)),pxm)*(1.-L.empty);
  yard=mix(yard,vec3(.60,.59,.56),dv);
  float hp=h21(ivec2(L.bi*vec2(64.,2.))+ivec2(int(floor(L.lx/max(L.lw,1.))),int(L.row))+ivec2(11,11));
  float pl=cv(boxD(vec2(L.lx,L.ly),vec2(L.lw*.5,sb+hd+5.8),vec2(4.,2.6)),pxm)*step(hp,.14)*(1.-L.empty);
  yard=mix(yard,mix(vec3(.82,.81,.78),vec3(.30,.70,.78),cv(boxD(vec2(L.lx,L.ly),vec2(L.lw*.5,sb+hd+5.8),vec2(3.3,1.9)),pxm)),pl);
  vec3 c=mix(yard,g,stC);
  SubLot Ls1=subLotOf(ql+Ll*3.,spitch,vac),Ls2=subLotOf(ql+Ll*6.,spitch,vac);vec2 uv1,hs1,uv2,hs2;
  float sh=max(cv(subHouseD(Ls1,uv1,hs1),pxm),cv(subHouseD(Ls2,uv2,hs2),pxm)*.8);
  c*=1.-.36*sh*(1.-cv(dH,pxm));
  float td=mix(can*.75,can*1.5,step(sb+hd,L.ly))*(1.-stC)+swk*can*1.6;
  vec2 tc=crowns(P,td,pxm);c=mix(c,tree*tc.y*(.88+.24*vn(P*.3)),tc.x*.94*(1.-cv(dH,pxm)*.85));
  vec2 nr=L.h<.45?vec2(0.,sign(uv.y)):(abs(uv.x)-(hs.x-hs.y)>abs(uv.y)?vec2(sign(uv.x),0.):vec2(0.,sign(uv.y)));
  float lit=.90+.24*dot(nr,vec2(Ll.x,L.row<.5?Ll.y:-Ll.y))*(1.-smoothstep(1.,3.,pxm));
  vec3 rf=sroof(L.h,era)*(.92+.12*fract(L.h*31.))*lit;
  rf*=1.-.15*(1.-smoothstep(.2,.2+pxm,-dH))*(1.-smoothstep(1.,3.,pxm));
  return mix(c,rf,cv(dH,pxm));
}

vec3 stripMallTex(vec2 af,vec2 qd,float h,float pxm){
  vec2 b0=vec2(70.+h*50.,80.+fract(h*7.)*40.),b1=b0+vec2(95.+fract(h*13.)*80.,60.+fract(h*3.)*40.);
  float d=boxD(af,(b0+b1)*.5,(b1-b0)*.5),bc=cv(d,pxm);
  vec3 r=mix(vec3(.80,.80,.78),vec3(.66,.66,.64),fract(h*5.))*(1.-.14*(1.-smoothstep(.4,.4+pxm,-d))*(1.-smoothstep(1.,3.,pxm)));
  r*=1.-.1*step(.86,h21(ivec2(floor(af/6.))+ivec2(5,5)))*(1.-smoothstep(1.,3.,pxm));
  float pad=cv(boxD(af,vec2(b1.x+40.,b0.y-35.),vec2(18.,14.)),pxm)*step(.4,fract(h*29.));
  float sl=abs(fract(af.x/2.8)-.5)*2.8,ln=(1.-smoothstep(.1,.1+pxm,sl))*step(fract(af.y/17.),.62)*(1.-smoothstep(.6,2.,pxm));
  vec3 lot=mix(vec3(.34,.35,.37),vec3(.78,.78,.76),ln*.7);
  float sh=cv(boxD(af-qd*7.,(b0+b1)*.5,(b1-b0)*.5),pxm)*(1.-bc);lot*=1.-.4*sh;
  return mix(mix(lot,vec3(.72,.70,.66),pad),r,bc);
}

const vec3 RF_CBD[6]=vec3[6](vec3(.30,.36,.44),vec3(.44,.51,.58),vec3(.22,.26,.32),vec3(.54,.58,.62),vec3(.25,.34,.42),vec3(.62,.64,.66));
const vec3 RF_FIN[6]=vec3[6](vec3(.24,.35,.46),vec3(.36,.48,.58),vec3(.18,.24,.32),vec3(.46,.54,.60),vec3(.30,.38,.44),vec3(.56,.61,.65));
const vec3 RF_HIS[5]=vec3[5](vec3(.69,.37,.27),vec3(.60,.32,.24),vec3(.43,.45,.48),vec3(.74,.58,.45),vec3(.52,.36,.29));
const vec3 CONT_C[6]=vec3[6](vec3(.74,.20,.18),vec3(.16,.38,.62),vec3(.14,.48,.46),vec3(.78,.44,.16),vec3(.26,.46,.24),vec3(.56,.58,.60));

/* Mid-zoom urban mosaic (keeps street grids & rooftop blocks visible when zoomed out past individual-building LOD) */
vec3 midZoomCityTex(int z,vec2 q,vec2 p,float pxm,float D){
  vec2 bp=(z==0||z==11)?vec2(78.,92.):z==1?vec2(68.,82.):z==2?vec2(94.,114.):z==3?vec2(126.,98.):z==4?vec2(114.,122.):(z==6||z==7)?vec2(146.,108.):z==8?vec2(132.,112.):z==5?vec2(160.,84.):vec2(118.,94.);
  vec2 bi=floor(q/bp),bl=q-bi*bp;
  float stD=min(min(bl.x,bp.x-bl.x),min(bl.y,bp.y-bl.y));
  float gridFade=1.-smoothstep(240.,660.,pxm);
  float rdW=z==1?5.5:z==5?6.5:8.5;
  float rd=cv(stD-rdW*.5,max(pxm*.45,1.))*gridFade;
  vec2 lotSz=z==5?vec2(20.,19.):(z==6||z==7)?vec2(42.,32.):(z==0||z==11)?vec2(26.,26.):vec2(24.,22.);
  ivec2 lid=ivec2(floor(q/lotSz))+ivec2(z*23,7);
  float lh=h21(lid),lh2=h21(lid+ivec2(13,29));
  vec2 lf=fract(q/lotSz)-.5;
  vec3 ground,roof;
  float bld;
  if(z==0||z==11){
    ground=vec3(.24,.26,.30);
    roof=z==11?RF_FIN[int(lh*6.)%6]:RF_CBD[int(lh*6.)%6];
    bld=step(abs(lf.x),.44)*step(abs(lf.y),.44)*step(.04,lh);
  }else if(z==1){
    ground=vec3(.44,.41,.38);
    roof=RF_HIS[int(lh*5.)%5];
    bld=step(abs(lf.x),.45)*step(abs(lf.y),.45)*step(.04,lh);
  }else if(z==3){
    ground=vec3(.26,.27,.29);
    roof=mix(vec3(.74,.73,.70),vec3(.56,.64,.70),lh2);
    bld=step(abs(lf.x),.43)*step(abs(lf.y),.38)*step(.18,lh);
  }else if(z==5){
    ground=mix(vec3(.27,.35,.19),vec3(.35,.38,.22),vn(p*2.5));
    roof=sroof(lh,.5);
    bld=step(abs(lf.x),.36)*step(abs(lf.y),.34)*step(.10,lh)*clamp(D*1.1+.35,0.,1.);
  }else if(z==6||z==9){
    ground=vec3(.45,.44,.42);
    roof=mix(vec3(.62,.64,.66),vec3(.78,.77,.75),lh);
    bld=step(abs(lf.x),.44)*step(abs(lf.y),.42)*step(.10,lh);
  }else if(z==7){
    ground=vec3(.52,.52,.50);
    roof=lh<.70?CONT_C[int(lh2*6.)%6]:vec3(.62,.63,.65);
    bld=step(abs(lf.x),.42)*step(abs(lf.y),.38)*step(.10,lh);
  }else if(z==8){
    ground=mix(vec3(.30,.39,.22),vec3(.56,.54,.50),step(.55,lh2));
    roof=mix(vec3(.76,.73,.68),vec3(.66,.40,.32),step(.50,lh));
    bld=step(abs(lf.x),.42)*step(abs(lf.y),.38)*step(.18,lh);
  }else{
    ground=vec3(.38,.38,.36);
    roof=z==4?mix(vec3(.62,.65,.68),vec3(.44,.47,.50),lh):sroof(lh,.5);
    bld=step(abs(lf.x),.43)*step(abs(lf.y),.41)*step(.06,lh);
  }
  vec3 mosaic=mix(ground,roof*(.90+.18*lh2),bld*gridFade);
  mosaic=mix(mosaic,vec3(.27,.28,.30),rd*.82);
  vec3 macro=(z==0||z==11)?vec3(.28,.31,.35):z==1?vec3(.55,.40,.33):z==2?vec3(.46,.45,.43):z==3?vec3(.42,.43,.45):z==4?vec3(.47,.48,.49):z==5?mix(vec3(.32,.38,.24),vec3(.48,.46,.42),D*.6+.2):z==6?vec3(.46,.46,.45):z==7?vec3(.52,.52,.51):z==8?vec3(.44,.47,.39):vec3(.43,.42,.40);
  macro*=.90+.14*vn(p*2.8)+.06*vn(p*11.);
  return mix(macro,mosaic,gridFade);
}

/* z: 0=cbd, 1=historic, 2=midrise, 3=commercial, 4=asian, 5=residential/suburbs, 6=industrial, 7=port, 8=civic, 9=transit, 10=airport */
vec3 cityZoneTex(int z,vec2 p,float pc,float D,vec2 sunXY){
  float ws=max(.5,uWorldScale);
  vec2 P=p*(713.*ws);float pxm=pc*(713.*ws);
  if(z==10){
    float stripe=step(.5,fract((P.x+P.y*.35)/16.))*.035;
    vec3 turf=mix(vec3(.27,.35,.19),vec3(.33,.41,.23),vn(P*.04)+stripe)*(.94+.10*vn(P*.35));
    vec2 ap=abs(fract(P/180.)-.5)*180.;
    float pad=step(ap.x,32.)*step(ap.y,22.)*step(.45,h21(ivec2(floor(P/180.))));
    float hang=step(ap.x,16.)*step(ap.y,10.)*step(.65,h21(ivec2(floor(P/180.))+ivec2(9,3)));
    float serv=cv(min(ap.x,ap.y)-2.5,pxm)*(1.-smoothstep(180.,420.,pxm));
    vec3 air=mix(turf,vec3(.52,.52,.50),pad*.88);
    air=mix(air,vec3(.68,.70,.72),hang);
    return mix(air,vec3(.36,.37,.38),serv*.7);
  }

  /* Organic neighborhood rotation + gentle street-grid warp (zero grass overlay) */
  float nbA=vn(p*.55+3.1),nbB=vn(p*.55+11.7),nbC=vn(p*1.3+5.5);
  float ang=floor(vn(p/7.+float(z)*1.7)*5.)*.33+.15;
  mat2 R=mat2(cos(ang),sin(ang),-sin(ang),cos(ang));
  vec2 qa=R*P;
  vec2 q=qa+vec2(gfbm(p*.9,pc*.9,3),gfbm(p*.9+5.,pc*.9,3))*(z==0||z==6?35.:85.)+vec2(gfbm(p*2.9+2.,pc*2.9,3),gfbm(p*2.9+7.,pc*2.9,3))*(z==0?15.:35.);
  vec2 Lq=R*normalize(-sunXY-vec2(1e-4));

  /* Residential / Suburbs (z==5): full cute classic suburbDetail + strip malls + boulevards */
  if(z==5){
    float era=nbB,can=clamp(mix(.08,.42,nbA)*(1.2-D*.6),0.,.52),vac=mix(.02,.06,1.-D);
    vec3 lawn=mix(vec3(.30,.37,.20),vec3(.41,.41,.27),smoothstep(.45,.95,nbC));
    ivec2 nid=ivec2(floor(qa/900.));bool sw=h21(nid+ivec2(7,7))>.5;
    vec2 spitch=vec2(mix(135.,210.,h21(nid+ivec2(2,9))),mix(66.,80.,h21(nid+ivec2(6,1))));
    vec2 ql=sw?q.yx:q,Ll=sw?Lq.yx:Lq;
    vec3 avg=midZoomCityTex(5,q,p,pxm,D);
    float wD=1.-smoothstep(52.,118.,pxm);vec3 c=avg;
    if(wD>0.)c=mix(avg,suburbDetailTex(ql,P,Ll,spitch,vac,pxm,era,can,lawn),wD);
    vec2 fr=fract(qa/1600.+.5)-.5,af=abs(fr)*1600.,ai=floor(qa/1600.+.5),qd=sign(fr);float da=min(af.x,af.y);
    float hq=h21(ivec2(ai)*2+ivec2(qd.x>0.?1:0,qd.y>0.?1:0)+ivec2(21,4));
    if(hq<.32&&max(af.x,af.y)<300.&&pxm<400.){
      float m=1.-smoothstep(290.-pxm,300.+pxm,max(af.x,af.y));
      vec2 qd2=vec2(-Lq.x*qd.x,-Lq.y*qd.y);
      c=mix(c,stripMallTex(af,qd2,hq*3.1,pxm),m*(1.-smoothstep(.3,.6,1.-step(22.,da))));
    }
    float aw=17.,ww=max(aw,pxm),aA=(1.-smoothstep(ww-pxm*.5,ww+pxm*.5,da))*min(1.,aw*3.5/pxm)*(1.-smoothstep(240.,520.,pxm));
    vec3 art=vec3(.34,.35,.36)*(.96+.06*vn(P*.2));
    art=mix(art,vec3(.31,.40,.22),cv(da-1.6,pxm)*(1.-smoothstep(1.,3.,pxm)));
    art=mix(art,vec3(.82,.80,.75),cv(abs(da-7.5)-.15,pxm)*(1.-smoothstep(.4,1.2,pxm))*.7);
    art=mix(art,vec3(.64,.63,.60),cv(abs(da-15.5)-1.4,pxm)*(1.-smoothstep(2.,5.,pxm)));
    return mix(c,art,aA*.95);
  }

  /* All other urban zones: rich built-up urban ground at every zoom + detailed blocks */
  vec3 avgCol=midZoomCityTex(z,q,p,pxm,D);
  float wD=1.-smoothstep(50.,115.,pxm);
  if(wD<=.005)return avgCol;

  vec2 bp=(z==0||z==11)?vec2(78.,92.):z==1?vec2(68.,82.):z==2?vec2(94.,114.):z==3?vec2(126.,98.):z==4?vec2(114.,122.):(z==6||z==7)?vec2(146.,108.):z==8?vec2(132.,112.):vec2(118.,94.);
  float sw=(z==0||z==11)?10.5:z==1?7.:z==2?9.5:z==3?11.:z==4?10.:11.5;
  vec2 bi=floor(q/bp),bl=q-bi*bp;
  float stD=min(min(bl.x,bp.x-bl.x),min(bl.y,bp.y-bl.y));
  float stC=cv(stD-sw*.5,pxm),swkC=cv(stD-(sw*.5+2.1),pxm)*(1.-stC);
  vec3 asph=vec3(.28,.29,.31)*(.94+.08*vn(P*.45)),side=vec3(.62,.61,.58);
  vec3 roadCol=mix(asph,side,swkC);
  vec2 inner=bl-sw*.5,L=bp-sw;
  ivec2 bid=ivec2(bi)+ivec2(z*37,19);
  float bh=h21(bid+ivec2(19,73));
  vec3 blkGround=vec3(.46,.45,.42);float crD=0.;

  if(z==1){
    /* European Historic: cobblestone plazas, perimeter courtyard blocks, warm terracotta/slate pitched roofs */
    if(bh<.08){
      blkGround=vec3(.30,.39,.22)*(.92+.12*vn(P*.2));crD=.42;
    }else{
      float dOut=boxD(inner,L*.5,L*.5-1.0),dIn=boxD(inner,L*.5,L*.5-mix(12.,17.,bh));
      float isRing=cv(dOut,pxm)*(1.-cv(dIn,pxm));
      vec3 court=mix(vec3(.56,.53,.48),vec3(.31,.39,.22),step(.62,fract(bh*13.)));
      float subI=floor(inner.x/14.)+floor(inner.y/14.)*7.;
      float rh=h21(bid+ivec2(int(subI),11));
      vec3 rf=RF_HIS[int(rh*5.)%5]*(.90+.18*fract(rh*29.));
      rf*=.92+.20*dot(normalize(inner-L*.5+vec2(1e-4)),Lq)*(1.-smoothstep(1.,3.,pxm));
      court*=1.-.38*cv(boxD(inner-Lq*4.5,L*.5,L*.5-1.0),pxm)*(1.-isRing);
      blkGround=mix(court,rf,isRing);
    }
  }else if(z==6||z==9){
    /* Industrial / Transit: concrete/gravel yards, skylight warehouses, storage tanks */
    float nW=bh<.55?2.:1.,wh=L.y/nW,wi=floor(clamp(inner.y,0.,L.y-.01)/wh),ly=inner.y-wi*wh;
    float whH=h21(bid+ivec2(0,int(wi)*17+3));
    vec2 wHs=vec2(L.x*(.36+.08*whH),wh*.36),wCtr=vec2(L.x*.5,wh*.5);
    float dW=stD<sw*.5?1e3:boxD(vec2(inner.x,ly),wCtr,wHs),rc=cv(dW,pxm);
    float sh=cv(boxD(vec2(inner.x,ly)-Lq*5.,wCtr,wHs),pxm)*(1.-rc);
    vec3 apron=vec3(.48,.47,.45)*(1.-.35*sh);
    vec3 wRoof=mix(vec3(.67,.68,.69),vec3(.77,.76,.74),whH);
    wRoof*=1.-.10*step(.82,fract((inner.x-wCtr.x)/9.))*step(.4,abs(ly-wCtr.y)/wHs.y)*(1.-smoothstep(1.,3.5,pxm));
    if(whH>.80){float dT=length(vec2(inner.x,ly)-wCtr)-min(wHs.x,wHs.y)*.62;rc=cv(dT,pxm);wRoof=vec3(.82,.83,.84)*(.94+.08*dot(normalize(vec2(inner.x,ly)-wCtr+vec2(1e-4)),Lq));}
    blkGround=mix(apron,wRoof,rc);
  }else if(z==7){
    /* Port: concrete wharves + colorful shipping container rows */
    vec3 conc=vec3(.55,.55,.53)*(.95+.08*vn(P*.2));
    if(bh<.68&&stD>=sw*.5){
      vec2 cp=inner-6.;float col=floor(cp.x/14.),row=floor(cp.y/3.4);
      vec2 clp=vec2(cp.x-col*14.,cp.y-row*3.4);
      float inC=step(0.,cp.x)*step(0.,cp.y)*step(cp.x,L.x-12.)*step(cp.y,L.y-12.);
      float cc=cv(boxD(clp,vec2(6.5,1.45),vec2(5.9,1.2))*inC+(1.-inC)*1e3,pxm);
      float ch=h21(bid+ivec2(int(col),int(row)));
      blkGround=mix(conc,CONT_C[int(ch*6.)%6]*(.88+.2*fract(ch*19.)),cc*step(.18,ch));
    }else{
      blkGround=mix(conc,vec3(.60,.61,.63),cv(boxD(inner,L*.5,L*.36),pxm));
    }
  }else if(z==3){
    /* Commercial / Retail: dense retail strips + outparcel pads + striped parking */
    vec3 lot=vec3(.28,.29,.31)*(.94+.08*vn(P*.3));
    float stall=step(.72,fract(inner.x/5.5))*step(.15,fract(inner.y/12.))*step(fract(inner.y/12.),.85)*(1.-smoothstep(1.,3.5,pxm));
    lot=mix(lot,vec3(.74,.74,.72),stall*.35);
    vec2 rCtr=vec2(L.x*.5,L.y*(bh<.5?.28:.72)),rHs=vec2(L.x*.44,L.y*.22);
    vec2 r2Ctr=vec2(L.x*(bh<.5?.28:.72),L.y*(bh<.5?.76:.24)),r2Hs=vec2(L.x*.20,L.y*.16);
    float rc=max(cv(stD<sw*.5?1e3:boxD(inner,rCtr,rHs),pxm),cv(stD<sw*.5?1e3:boxD(inner,r2Ctr,r2Hs),pxm));
    lot*=1.-.38*cv(boxD(inner-Lq*4.5,rCtr,rHs),pxm)*(1.-rc);
    vec3 rCol=mix(vec3(.75,.74,.72),vec3(.63,.65,.67),fract(bh*17.));
    rCol=mix(rCol,vec3(.52,.64,.74),step(.84,fract((inner.x-rCtr.x)/12.))*(1.-smoothstep(1.,3.5,pxm))*.4);
    blkGround=mix(lot,rCol,rc);crD=.10*(1.-rc);
  }else if(z==8){
    /* Civic / Campus: paved quads, manicured greens & multi-wing institutional halls */
    vec3 quad=mix(vec3(.32,.40,.23),vec3(.58,.56,.52),step(.78,fract(inner.x/18.))*.6);
    float rc1=cv(boxD(inner,vec2(L.x*.5,L.y*.32),vec2(L.x*.36,L.y*.14)),pxm);
    float rc2=cv(boxD(inner,vec2(L.x*.25,L.y*.66),vec2(L.x*.14,L.y*.20)),pxm);
    float rc3=cv(boxD(inner,vec2(L.x*.75,L.y*.68),vec2(L.x*.14,L.y*.18)),pxm);
    float rc=max(rc1,max(rc2,rc3));
    quad*=1.-.38*cv(boxD(inner-Lq*5.5,vec2(L.x*.5,L.y*.32),vec2(L.x*.36,L.y*.14)),pxm)*(1.-rc);
    blkGround=mix(quad,mix(vec3(.74,.71,.66),vec3(.64,.36,.28),step(.55,bh)),rc);crD=.34*(1.-rc);
  }else{
    /* Financial / Skyrise (11), CBD (0), Midrise (2), East Asian (4) */
    bool isSky=(z==0||z==11);
    if(bh<(z==11?.02:z==0?.04:.09)){
      blkGround=vec3(.29,.38,.21)*(.92+.12*vn(P*.2));crD=.42;
    }else{
      float nx=z==11?3.:z==4?3.:z==0?3.:3.,ny=z==11?3.:z==4?3.:3.;
      vec2 ls=vec2(L.x/nx,L.y/ny),li=floor(clamp(inner,vec2(0.),L-.01)/ls),lp=inner-li*ls;
      ivec2 lid=bid*ivec2(4,4)+ivec2(li);
      float lh=h21(lid+ivec2(13,71)),lh2=h21(lid+ivec2(5,9));
      float mar=z==11?0.7:z==0?0.8:1.2;vec2 bHs=max(vec2(3.5),ls*.5-mar);
      float dB=stD<sw*.5?1e3:boxD(lp,ls*.5,bHs),rc=cv(dB,pxm);
      float shLen=z==11?(14.+lh*26.):z==0?(10.+lh*20.):(3.+lh*6.);
      vec3 lot=mix(vec3(.38,.39,.40),vec3(.48,.48,.46),fract(lh*7.))*(1.-.46*cv(boxD(lp-Lq*shLen,ls*.5,bHs),pxm)*(1.-rc));
      vec3 rCol=z==2?sroof(lh,.5):z==4?mix(vec3(.66,.68,.71),vec3(.44,.47,.50),lh):z==11?RF_FIN[int(lh*6.)%6]*(.90+.18*fract(lh*29.)):RF_CBD[int(lh*6.)%6]*(.90+.16*fract(lh*29.));
      if(isSky&&lh>(z==11?.18:.32)){
        float dT=boxD(lp,ls*.5,bHs*.64),tc2=cv(dT,pxm);
        rCol*=1.-.30*cv(boxD(lp-Lq*(6.+lh*12.),ls*.5,bHs*.64),pxm)*(1.-tc2);
        rCol=mix(rCol,(z==11?RF_FIN[(int(lh2*6.)+2)%6]:RF_CBD[(int(lh2*6.)+2)%6])*1.10,tc2);
        /* Second tall skyrise crown / penthouse + helipad */
        if(lh>(z==11?.48:.65)){
          float dT2=boxD(lp,ls*.5,bHs*.34),tc3=cv(dT2,pxm);
          rCol*=1.-.26*cv(boxD(lp-Lq*(4.+lh*8.),ls*.5,bHs*.34),pxm)*(1.-tc3);
          rCol=mix(rCol,vec3(.68,.74,.80),tc3*.9);
          if(lh2>.78){float hp=cv(abs(length(lp-ls*.5)-2.4)-.35,pxm);rCol=mix(rCol,vec3(.88,.84,.42),hp*.85);}
        }
      }
      float hvac=cv(boxD(lp,ls*.5+vec2(2.,-1.5),vec2(1.8,1.2)),pxm)*step(.45,lh2)*(1.-smoothstep(1.,3.5,pxm));
      rCol=mix(rCol,vec3(.76,.77,.78),hvac*.75);
      blkGround=mix(lot,rCol,rc);
      if(!isSky)crD=.16*(1.-rc);
    }
  }
  if(crD>0.){vec2 tc=crowns(P,crD,pxm);blkGround=mix(blkGround,vec3(.13,.20,.10)*tc.y,tc.x*.9);}
  vec3 det=mix(blkGround,roadCol,max(stC,swkC));
  return mix(avgCol,det,wD);
}
`;

    const FS_TERRAIN = GLSL_COMMON + `
uniform usampler2D uTerr,uProv;
uniform sampler2D uRelA,uRelB,uPal,uBlend,uEnv,uEnv2;
uniform vec4 uFlags,uSun,uStyle;
uniform ivec2 uMapI;
uniform float uBorderPx,uShowBlend,uViewMode;
/* PASS 0 is the whole terrain in one program. On Windows the browser hands shaders to Direct3D, whose compiler
   took the best part of a minute (or longer) over it, long enough for Chrome to reset the GPU, so where float
   render targets exist the same maths runs as four small programs that pass exact float results through
   textures: 1 heights, 2 terrain surface (and where a city goes), 3 city picture, 4 final picture. */
#ifndef PASS
#define PASS 0
#endif
#if PASS==2
layout(location=0) out vec4 o;layout(location=1) out vec4 o2;layout(location=2) out vec4 o3;
#else
out vec4 o;
#endif
#if PASS!=0
uniform vec2 uFC,uIO; // uFC: this draw's pixel -> picture pixel; uIO: picture pixel -> intermediate texel
/* the picture pixel, added up as integers: as a float add it can be folded into the view maths, and the
   rounding would then depend on where a band starts */
#define FC (vec2(ivec2(gl_FragCoord.xy)+ivec2(uFC))+.5)
#endif
#if PASS==2
uniform sampler2D uIH;
#elif PASS==3
uniform sampler2D uIR,uIM;
#elif PASS==4
uniform sampler2D uIH,uIS,uIR,uIM,uIC;
#endif
const vec3 BLANK=vec3(206,202,193)/255.;

int tl(usampler2D T,ivec2 i){return int(texelFetch(T,clamp(i,ivec2(0),uMapI-1),0).r);}
int vote(usampler2D T,vec2 p){
  vec2 q=p-.5,f=fract(q);ivec2 i=ivec2(floor(q));
  int a=tl(T,i),b=tl(T,i+ivec2(1,0)),c=tl(T,i+ivec2(0,1)),d=tl(T,i+ivec2(1,1));
  if(a==b&&b==c&&c==d)return a;
  float wa=(1.-f.x)*(1.-f.y),wb=f.x*(1.-f.y),wc=(1.-f.x)*f.y,wd=f.x*f.y;
  float sa=wa+(b==a?wb:0.)+(c==a?wc:0.)+(d==a?wd:0.);
  float sb=wb+(a==b?wa:0.)+(c==b?wc:0.)+(d==b?wd:0.);
  float sc=wc+(a==c?wa:0.)+(b==c?wb:0.)+(d==c?wd:0.);
  float sd=wd+(a==d?wa:0.)+(b==d?wb:0.)+(c==d?wc:0.);
  int r=a;float m=sa;
  if(sb>m){m=sb;r=b;}if(sc>m){m=sc;r=c;}if(sd>m)r=d;
  return r;
}

float envElev(vec2 p){
  vec2 uv=p/uMap,px=vec2(1.5)/uMap;
  float c=textureLod(uEnv,uv,0.).r*.4+(textureLod(uEnv,uv+vec2(px.x,0.),0.).r+textureLod(uEnv,uv-vec2(px.x,0.),0.).r+textureLod(uEnv,uv+vec2(0.,px.y),0.).r+textureLod(uEnv,uv-vec2(0.,px.y),0.).r)*.15;
  return (c*255.-128.)/127.;
}

vec2 Hgt(vec2 p,float pc){
  vec2 uv=p/uMap;
  vec4 a=textureLod(uRelA,uv,0.);
  vec2 vb=textureLod(uRelB,uv,0.).rg;
  float V=vb.x,envE=envElev(p);
  bool mtn=a.r>.004||envE>.12,hil=a.g>.004,dun=a.a>.004,vol=V>.004;
  float fd=1.-smoothstep(.25,.7,pc);
  /* All noise goes through one gfbm, one ridge and one fbm call site (same values as calling each directly):
     g0 base, g1 mountain detail, g2/g3 hills, g4 dune warp; r0 mountain ridges, r1 volcano; f0/f1 dune warp. */
  float g[5];for(int i=0;i<5;i++)g[i]=0.;
  int nG=5+LOOP0;
  for(int i=0;i<nG;i++){
    if((i==1&&!mtn)||((i==2||i==3)&&!hil)||(i==4&&!dun))continue;
    vec2 q=i==0?p*.8:i==1?p*.5:i==2?p/7.:i==3?p/2.2+7.:p/12.;
    float qp=i==0?pc*.8:i==1?pc*.5:i==2?pc/7.:i==3?pc/2.2:pc/12.;
    g[i]=gfbm(q,qp,i==0||i==1?6:i==2?7:i==3?5:4);
  }
  float rm=0.,rv=0.;
  int nR=2+LOOP0;
  for(int i=0;i<nR;i++){
    if((i==0&&!mtn)||(i==1&&!vol))continue;
    float r=ridge(i==0?p/19.:p/2.5,i==0?pc/19.:pc/2.5,i==0?7:5);
    if(i==0)rm=r;else rv=r;
  }
  float f0=0.,f1=0.;
  if(dun&&fd>0.){
    int nF=2+LOOP0;
    for(int i=0;i<nF;i++){float r=fbm(i==0?p*.12:p*.12+9.,pc*.12,4);if(i==0)f0=r;else f1=r;}
  }
  float h=(a.b-.5)*6.+envE*2.2+g[0]*.10;
  if(mtn)h+=a.r*(6.*rm+g[1]*.7)+max(0.,envE-.15)*2.4*rm;
  if(hil)h+=a.g*(3.2*g[2]+.6*g[3]);
  if(dun){
    if(fd>0.){vec2 q=p*.8+vec2(f0*4.,f1*2.);float d=1.-abs(2.*fract(dot(q,vec2(.94,.34)))-1.);h+=a.a*.3*d*d*fd;}
    vec2 q2=p/4.+vec2(g[4]*3.,0.);float d2=1.-abs(2.*fract(dot(q2,vec2(.9,.43)))-1.);h+=a.a*.9*d2*d2*(1.-smoothstep(1.2,3.,pc));
  }
  if(vol){float hv=2.+12.*vb.y;h+=hv*pow(V,1.4)-hv*.22*smoothstep(.86,.97,V)+V*(1.-V)*1.6*rv;}
  return vec2(h*uSun.w,rm);
}

vec3 city(vec2 p,float pc,float D,vec3 tint,int uzone){
  int z=uzone==6?0:uzone==2?1:uzone==10?3:uzone==3?4:uzone==7?5:uzone==5?6:uzone==4?7:uzone==8?8:uzone==9?10:2;
  return cityZoneTex(z,p,pc,D,uSun.xy)*tint;
}

const vec3 RF_LEGACY=vec3(.467,.447,.384);
/* Urban kinds don't shade here: they return their city() arguments, and landCol makes the single city() call.
   (city() is very large; every extra inlined copy multiplies the D3D/ANGLE compile time.) */
vec3 surface(int kd,vec3 colA,vec3 colB,float varAmt,vec2 p,float pc,float h,float sl,float rm,float D,float moist,float envVar,int uzone,out vec4 cityArg,out int cityUz){
  cityArg=vec4(-1.);cityUz=0;
  /* every fbm this function needs (two shared + one kind-specific) goes through ONE call site */
  vec2 ks=vec2(0.);float kpc=0.;int koc=0;
  if(kd==1||kd==19){ks=vec2(2.2);kpc=2.2;koc=6;}
  else if(kd==3){ks=vec2(4.5);kpc=4.5;koc=7;}
  else if(kd==4){ks=vec2(5.5);kpc=5.5;koc=7;}
  else if(kd==5){ks=vec2(.9);kpc=.9;koc=7;}
  else if(kd==7){ks=vec2(2.);kpc=2.;koc=6;}
  else if(kd==9){ks=vec2(.5,1.8);kpc=1.8;koc=7;}
  else if(kd==10){ks=vec2(7.);kpc=7.;koc=6;}
  else if(kd==24){ks=vec2(5.2);kpc=5.2;koc=7;}
  else if(kd==25){ks=vec2(2.4);kpc=2.4;koc=6;}
  else if(kd==26){ks=vec2(1.4,3.2);kpc=2.5;koc=5;}
  else if(kd==28){ks=vec2(4.2);kpc=4.2;koc=7;}
  float n1=.5,nMacro=.5,nk=.5;
  int nF=(koc>0?3:2)+LOOP0;
  for(int f=0;f<nF;f++){
    float r=fbm(f==0?p*1.6:f==1?p/14.+2.7:p*ks,f==0?pc*1.6:f==1?pc/14.:pc*kpc,f==0?6:f==1?4:koc);
    if(f==0)n1=r;else if(f==1)nMacro=r;else nk=r;
  }
  float n2=vn(p/3.5),n3=vn(p/18.+5.);
  float vf=clamp(varAmt*(0.55*nMacro+0.45*n3+envVar*0.65-moist*0.25),0.,1.);
  vec3 b=mix(colA,colB,vf);
  vec3 c=b;float m=1.;
  switch(kd){
    case 1: case 19:{
      float dr=1.-abs(gfbm(p*.45,pc*.45,6)*2.6),lod=1.-smoothstep(.15,.5,pc),cl=smoothstep(.6,.72,nk)*(1.-smoothstep(.2,.6,pc)*.6);
      m=.93+.12*n2+.05*(n1-.5)-.16*smoothstep(.9,.98,dr)*lod-.17*cl;
      float y=n3-.45;c*=vec3(1.+.13*y,1.+.05*y,1.-.1*y);
      c=mix(c,c*vec3(1.18,1.12,.95),smoothstep(.55,.75,vn(p/1.3))*.3);
      break;
    }
    case 2:{
      float ang=floor(vn(p/45.+3.)*4.)*.45;mat2 R=mat2(cos(ang),sin(ang),-sin(ang),cos(ang));
      vec2 q=R*p*vec2(.95,.75);float hh=h21(ivec2(floor(q))+ivec2(91,17));
      vec3 v=hh<.16?vec3(.55,.75,.68):hh<.32?vec3(1.):hh<.46?vec3(1.55,1.35,1.36):hh<.6?vec3(1.25,1.02,.95):hh<.75?vec3(.8,1.,.8):hh<.88?vec3(.62,.72,.64):vec3(1.35,1.25,1.05);
      vec2 fr=fract(q);float ed=min(min(fr.x,1.-fr.x),min(fr.y,1.-fr.y)),ln=1.-smoothstep(0.,pc*1.1+.015,ed),lod=smoothstep(.2,.55,pc);
      c=b*mix(v*(.93+.1*n1)*(1.-.14*ln),vec3(1.,.98,.93)*(.86+.18*vn(p/2.5)+.1*vn(p/6.+4.)),lod);
      break;
    }
    case 3:{float cn=nk;m=.82+.32*cn+.08*(n2-.5);if(n3<.3)m*=.93;break;}
    case 4:{float cn=nk;m=.74+.5*cn*cn+.06*(n2-.5);break;}
    case 5:{float wv=nk,wt=1.-smoothstep(.3,.36,wv);c=mix(b*(.84+.26*n1),vec3(36,50,54)/255.,wt);break;}
    case 6:m=.95+.08*n1+.05*(n2-.5);break;
    case 7:{float cl=smoothstep(.58,.7,nk);m=.9+.14*n2+.05*(n1-.5)-.15*cl;c=mix(c,c*vec3(1.2,1.16,1.02),smoothstep(.2,.6,sl)*.3);break;}
    case 8: case 16:{
      vec3 veg=vec3(.22,.27,.16);float rk=clamp(smoothstep(.55,1.4,sl)+smoothstep(.42,.62,rm),0.,1.);
      c=mix(veg,b,rk);m=.93+.1*n1;
      if(kd==16){float sn=smoothstep(.5,.62,rm+(n2-.5)*.12+(n1-.5)*.06)*(1.-smoothstep(1.3,2.2,sl));c=mix(c,vec3(.9,.92,.94),sn);}
      break;
    }
    case 9:m=.78+.3*nk+.08*n1;break;
    case 10:{m=.88+.2*n2;float sp=nk;m*=1.-.28*smoothstep(.62,.75,sp);break;}
    case 11: case 22: case 23:{
      vec3 df=kd==22?vec3(.44,.43,.41):kd==23?vec3(.38,.39,.31):RF_LEGACY;
      int uz=uzone;
      if(kd==22&&uz==1)uz=6;
      else if(kd==23&&uz==1)uz=7;
      float dens=kd==22?max(D,.85):kd==23?clamp(D,.28,.48):max(D,.45);
      cityArg=vec4(clamp(b/df,.62,1.6),dens);cityUz=uz;c=vec3(0.);
      break;
    }
    case 12:m=.93+.1*vn(vec2(p.x*.3,p.y*2.))+.04*n1;break;
    case 13:m=.9+.15*n3+.04*n1;break;
    case 15:m=.95+.06*n1;break;
    case 17:{c=b*(1.+.1*sin(h*5.+n2*2.));m=.92+.12*n1;break;}
    case 18:{c=b*(1.+.15*sin(h*8.+n2*3.));m=.88+.16*n1;c=mix(c,b*.75,smoothstep(.4,1.2,sl)*.3);break;}
    case 20:{float V=textureLod(uRelB,p/uMap,0.).r;c=b*(.85+.25*n1);c=mix(c,b*vec3(1.25,1.12,1.),smoothstep(.2,.9,sl)*.25);c=mix(c,vec3(.5,.47,.42),smoothstep(.82,.88,V)*(1.-smoothstep(.9,.96,V))*.5);c=mix(c,vec3(.17,.15,.14),smoothstep(.93,.98,V)*.7);c=mix(c,vec3(.2,.26,.16),(1.-smoothstep(.05,.3,V))*.5);break;}
    case 21:{m=.95+.06*n1;c=mix(c,c*1.12,clamp(h*1.5,0.,1.)*.3);break;}
    case 24:{
      float cn=nk;m=.76+.36*cn+.08*(n2-.5);
      c=mix(c,c*vec3(1.1,1.15,1.18),smoothstep(.64,.82,n3)*.22);
      break;
    }
    case 25:{
      float td=nk;m=.84+.24*td+.06*(n1-.5);
      c=mix(c,vec3(.44,.43,.39),smoothstep(.35,1.0,sl)*.42);
      break;
    }
    case 26:{
      float dr=nk;m=.93+.10*dr+.04*(n1-.5);
      c=mix(c,vec3(.78,.84,.90),(1.-dr)*.18);
      break;
    }
    case 27:{
      float cr=rfbm(p*1.8,pc*1.8,5);m=.92+.12*cr;
      c=mix(c,vec3(.92,.97,1.),smoothstep(.55,.85,cr)*.38);
      break;
    }
    case 28:{
      float cn=nk;m=.80+.32*cn+.08*(n2-.5);
      c=mix(c,c*vec3(1.16,1.03,.82),smoothstep(.55,.78,n2)*.35);
      break;
    }
    default:m=.85+.22*n2+.08*(n1-.5);
  }
  if(kd!=11&&kd!=22&&kd!=23&&kd!=13&&kd!=15&&kd!=26&&kd!=27){
    if(moist<-.1)c=mix(c,c*vec3(1.16,1.05,.82),clamp((-moist-.1)*.7,0.,.55));
    if(moist>.1)c=mix(c,c*vec3(.88,1.06,.86),clamp((moist-.1)*.65,0.,.45));
    if(h>3.8){float snw=smoothstep(3.8,6.2,h+(n2-.5)*.8)*(1.-smoothstep(1.2,2.4,sl));c=mix(c,vec3(.9,.93,.95),snw*.75);}
  }
  return c*m;
}

vec3 mapTint(int kd,vec3 colA){
  switch(kd){
    case 1: return vec3(.90,.93,.85);
    case 2: return vec3(.94,.93,.84);
    case 3: return vec3(.80,.89,.74);
    case 4: return vec3(.73,.86,.66);
    case 5: return vec3(.82,.89,.86);
    case 6: case 19: return vec3(.97,.92,.77);
    case 7: return vec3(.87,.90,.80);
    case 8: return vec3(.86,.85,.82);
    case 15: return vec3(.95,.97,.99);
    case 16: return vec3(.90,.91,.93);
    case 21: return vec3(.96,.90,.74);
    case 13: return vec3(.67,.83,.91);
    case 11: case 22: case 23: return vec3(.88,.86,.83);
    case 9: case 18: return vec3(.82,.79,.76);
    case 10: case 17: return vec3(.92,.88,.79);
    case 24: return vec3(.73,.84,.76);
    case 25: return vec3(.86,.87,.80);
    case 26: return vec3(.93,.96,.99);
    case 27: return vec3(.81,.91,.96);
    case 28: return vec3(.83,.89,.76);
    default: return mix(vec3(.92,.91,.88),colA,.25);
  }
}

vec3 topoRamp(float h){
  float t=clamp((h+1.5)/8.5,0.,1.);
  if(t<.22)return mix(vec3(.68,.82,.68),vec3(.85,.89,.72),t/.22);
  if(t<.48)return mix(vec3(.85,.89,.72),vec3(.92,.83,.63),(t-.22)/.26);
  if(t<.74)return mix(vec3(.92,.83,.63),vec3(.78,.63,.49),(t-.48)/.26);
  return mix(vec3(.78,.63,.49),vec3(.95,.95,.96),(t-.74)/.26);
}

vec3 evalTerrain(int t,vec2 p,float pc,float h,float sl,float rm,float D,float moist,float envVar,int uzone,out int kd,out vec4 cityArg,out int cityUz){
  cityArg=vec4(-1.);cityUz=0;
  vec4 pl=texelFetch(uPal,ivec2(t,0),0);
  vec4 p2=texelFetch(uPal,ivec2(t,2),0);
  kd=int(pl.a*255.+.5);
  if(uViewMode>.5&&uViewMode<1.5)return mapTint(kd,pl.rgb);
  if(uViewMode>2.5&&uViewMode<3.5)return topoRamp(h);
  if(uViewMode>3.5)return vec3(.95,.94,.91);
  return surface(kd,pl.rgb,p2.rgb,p2.a,p,pc,h,sl,rm,D,moist,envVar,uzone,cityArg,cityUz);
}

vec3 ocean(vec2 p,float d,float pc){
  if(uViewMode>.5&&uViewMode<1.5||uViewMode>2.5){
    vec3 deepM=uViewMode>3.5?vec3(.74,.86,.93):vec3(.66,.83,.88);
    vec3 shelfM=vec3(.77,.90,.94);
    return mix(shelfM,deepM,smoothstep(0.,4.5,d));
  }
  float L=vn(p/90.)*.85+vn(p/14.+vec2(3.,7.))*.15;
  vec3 deep=mix(DEEPA,DEEPB,L)+(fbm(p*1.2,pc*1.2,7)-.5)*.014;
  float wm=.45+1.3*vn(p/40.+vec2(9.,2.)),dn=max(0.,d/wm+(fbm(p/6.,pc/6.,6)-.5)*2.);
  vec3 c=deep;
  if(dn<7.)c=dn<1.6?mix(SHELF,MIDW,dn/1.6):mix(MIDW,deep,smoothstep(0.,1.,(dn-1.6)/5.4));
  c=mix(c,SURF,.2*(1.-smoothstep(0.,.8,d)));
  float fo=(1.-smoothstep(0.,.1,d))*smoothstep(.45,.7,fbm(p*7.,pc*7.,6));
  return mix(c,vec3(.85,.9,.9),fo*.6);
}

/* 17-tap Gaussian Vogel-disc helper */
const vec2 TAPS16[16]=vec2[16](
  vec2(.46,0.),vec2(.325,.325),vec2(0.,.46),vec2(-.325,.325),vec2(-.46,0.),vec2(-.325,-.325),vec2(0.,-.46),vec2(.325,-.325),
  vec2(.868,.360),vec2(.360,.868),vec2(-.360,.868),vec2(-.868,.360),vec2(-.868,-.360),vec2(-.360,-.868),vec2(.360,-.868),vec2(.868,-.360)
);

bool isRockOrSnow(int kd){return kd==8||kd==15||kd==16||kd==26||kd==27;}
bool isUrbanK(int kd){return kd==11||kd==22||kd==23;}
/* block-scale patch noise: urban edges interlock in whole patches instead of alpha-blending */
float urbanDither(vec2 p){return vn(p*5.5)*.6+vn(p*19.)*.4;}

#if PASS==0||PASS==2||PASS==4
vec3 landCol(vec2 p,float pc,float s){
  vec3 c=uViewMode>.5&&uViewMode<1.5||uViewMode>2.5?vec3(.95,.94,.91):BLANK;
  vec2 uv=p/uMap;
  float bl=texture(uBlend,uv).r;
  vec3 env=(texture(uEnv,uv).rgb*255.-128.)/127.;
  vec2 env2=texture(uEnv2,uv).rg;
  float tempC=-25.+env2.r*65.,snowCov=env2.g;
#if PASS==0
  /* centre + two gradient taps through one Hgt call site (three inlined copies were a big part of the compile time) */
  float e=max(pc,.012);
  vec2 h0=vec2(0.);float hx=0.,hy=0.;
  int n3=3+LOOP0;
  for(int k=0;k<n3;k++){
    vec2 hh=Hgt(p+(k==1?vec2(e,0.):k==2?vec2(0.,e):vec2(0.)),pc);
    if(k==0)h0=hh;else if(k==1)hx=hh.x;else hy=hh.x;
  }
#else
  ivec2 ic=ivec2(gl_FragCoord.xy-uIO);
  vec4 hh=texelFetch(uIH,ic,0);
  float e=max(pc,.012);
  vec2 h0=hh.xy;float hx=hh.z,hy=hh.w;
#endif
  vec2 g=vec2(hx-h0.x,hy-h0.x)/e;
  float sl=length(g);
  float D=texture(uRelB,uv).b;
  vec2 uj=(vec2(fbm(p*1.1,pc*1.1,4),fbm(p*1.1+vec2(17.3,-9.1),pc*1.1,4))-.5)*.65;
  int uzone=int(texelFetch(uRelB,clamp(ivec2(p+uj),ivec2(0),uMapI-1),0).a*255.+.5);
  if(uzone<=0)uzone=1;

  if(uFlags.x>.5||uViewMode>2.5){
#if PASS==4
    vec4 sk=texelFetch(uIS,ic,0);
    c=sk.rgb;int kdMain=int(sk.a);
    float waterFrac=texelFetch(uIM,ic,0).x;
    if(texelFetch(uIR,ic,0).w>=0.)c=texelFetch(uIC,ic,0).rgb;
#else
    vec2 w=vec2(fbm(p*.3,pc*.3,9),fbm(p*.3+vec2(31.7,-12.3),pc*.3,9))-.5;
    vec2 w2=bl>.01?vec2(gfbm(p*.85,pc*.85,8),gfbm(p*.85+vec2(8.,3.),pc*.85,8))*bl*5.0:vec2(0.);
    vec2 pw=p+w*(1.6+bl*4.2)+w2;
    float rad=clamp((1.2+bl*12.5)*uStyle.x,.35,34.0);

    int t0=vote(uTerr,pw);
    bool fast=true;
    if(rad>.4){
      if(vote(uTerr,pw+vec2(rad,0.))!=t0||vote(uTerr,pw+vec2(-rad,0.))!=t0||vote(uTerr,pw+vec2(0.,rad))!=t0||vote(uTerr,pw+vec2(0.,-rad))!=t0)fast=false;
      else if(rad>2.0){
        float dr=rad*.72;
        if(vote(uTerr,pw+vec2(dr,dr))!=t0||vote(uTerr,pw+vec2(-dr,dr))!=t0||vote(uTerr,pw+vec2(dr,-dr))!=t0||vote(uTerr,pw+vec2(-dr,-dr))!=t0)fast=false;
      }
    }

    int kdMain=14;
    float waterFrac=0.;
    /* Pick up to three terrain layers first, then shade them in ONE loop: surface() is inlined at a single
       call site (five call sites made the D3D/ANGLE compile run for minutes and fail). */
    int tL0=0,tL1=0,tL2=0,nL=0;float f2=0.,f3=0.;
    if(fast){
      if(t0>0||uViewMode>2.5){tL0=t0;nL=1;}
    }else{
      int kd0=int(texelFetch(uPal,ivec2(t0,0),0).a*255.+.5);
      if(t0>0&&kd0==13){tL0=t0;nL=1;}
      else{
        int t1=0,t2=0,t3=0;float w1=0.,w2v=0.,w3=0.;
        if(t0>0){t1=t0;w1=1.65;}
        int nT=16+LOOP0;
        for(int i=0;i<nT;i++){
          int id=vote(uTerr,pw+TAPS16[i]*rad);
          if(id<=0)continue;
          float tw=i<8?1.0:.52;
          int kdt=int(texelFetch(uPal,ivec2(id,0),0).a*255.+.5);
          if(kdt==13)tw*=.25;
          if(id==t1)w1+=tw;
          else if(id==t2)w2v+=tw;
          else if(id==t3)w3+=tw;
          else if(tw>w1){t3=t2;w3=w2v;t2=t1;w2v=w1;t1=id;w1=tw;}
          else if(tw>w2v){t3=t2;w3=w2v;t2=id;w2v=tw;}
          else if(tw>w3){t3=id;w3=tw;}
        }
        /* Sort top 3 */
        if(w2v>w1){int ti=t1;t1=t2;t2=ti;float tf=w1;w1=w2v;w2v=tf;}
        if(w3>w2v){int ti=t2;t2=t3;t3=ti;float tf=w2v;w2v=w3;w3=tf;}
        if(w2v>w1){int ti=t1;t1=t2;t2=ti;float tf=w1;w1=w2v;w2v=tf;}
        if(t1>0||uViewMode>2.5){
          float tot=max(w1+w2v+w3,.001);
          f2=w2v/tot;f3=w3/tot;
          tL0=t1;nL=1;
          if(uViewMode<2.5){
            if(t2>0&&f2>.015){tL1=t2;nL=2;if(t3>0&&f3>.025){tL2=t3;nL=3;}}
            else if(t3>0&&f3>.025){tL1=t3;f2=-1.;nL=2;}
          }
        }
      }
    }
    /* pending city() call: (tint.rgb, density) + zone; set by whichever urban layer wins the pixel */
    vec4 cityArg=vec4(-1.);int cityUz=0;
    if(nL>0){
      float eco=nL>1?(fbm(p*1.4,pc*1.4,5)-.5)*.42+(vn(p*5.)-.5)*.16:0.;
      int kdFirst=14;
      for(int L=0;L<nL;L++){
        int tl=L==0?tL0:L==1?tL1:tL2;
        int kdl=14;vec4 ca=vec4(-1.);int cz=0;
        vec3 cl=tl>0?evalTerrain(tl,p,pc,h0.x,sl,h0.y,D,env.g,env.b,uzone,kdl,ca,cz):topoRamp(h0.x);
        if(L==0){c=cl;kdMain=kdl;kdFirst=kdl;waterFrac=kdl==13?1.:0.;cityArg=ca;cityUz=cz;continue;}
        float m;
        if(L==1&&f2>=0.){
          float bias=0.;
          if(isRockOrSnow(kdl)&&!isRockOrSnow(kdFirst))bias=(smoothstep(.35,1.2,sl)*.22+smoothstep(.45,.75,h0.y)*.18);
          else if(isRockOrSnow(kdFirst)&&!isRockOrSnow(kdl))bias=-(smoothstep(.35,1.2,sl)*.22+smoothstep(.45,.75,h0.y)*.18);
          m=clamp(f2+4.*f2*(1.-f2)*(eco+bias),0.,1.);
          if(isUrbanK(kdFirst)||isUrbanK(kdl)){m=step(urbanDither(p),m);if(m>.5)kdMain=kdl;}
        }else{
          m=clamp(f3+4.*f3*(1.-f3)*eco*.7,0.,1.);
          if(isUrbanK(kdMain)||isUrbanK(kdl)){m=step(urbanDither(p+11.7),m);if(m>.5)kdMain=kdl;}
        }
        c=mix(c,cl,m);
        /* any blend that touches an urban layer is a hard 0/1 switch, so the winner owns the pixel */
        if(isUrbanK(kdl)&&m>.5){cityArg=ca;cityUz=cz;}
        else if(cityArg.w>=0.&&m>.5){cityArg=vec4(-1.);}
        if(kdl==13)waterFrac=max(waterFrac,m);
      }
    }

    if(uViewMode<.5||(uViewMode>1.5&&uViewMode<2.5)){
#if PASS==0
      if(cityArg.w>=0.)c=city(p,pc,cityArg.w,cityArg.rgb,cityUz);
#endif
    }
#endif
#if PASS==2
    o=vec4(c,float(kdMain)); // the surface pass stops here: colour + kind, city request, water share + city zone
    o2=uViewMode<.5||(uViewMode>1.5&&uViewMode<2.5)?cityArg:vec4(-1.);
    o3=vec4(waterFrac,float(cityUz),0.,0.);
  }
  return c;
#else
    if(snowCov>.01&&waterFrac<.5){
      float snNoise=fbm(p*1.4,pc*1.4,5)*.28+vn(p/5.)*.16-.22;
      float cliffKeep=1.-smoothstep(1.15,2.35,sl);
      float sMask=clamp(smoothstep(.06,.72,snowCov+snNoise)*cliffKeep,0.,1.)*(1.-waterFrac);
      if(uViewMode<.5||(uViewMode>1.5&&uViewMode<2.5)){
        vec3 snCol=vec3(.90,.93,.97)*(.96+.06*fbm(p*2.4,pc*2.4,4));
        float sf=(kdMain==3||kdMain==4||kdMain==24||kdMain==28)?.56:(kdMain==11||kdMain==22||kdMain==23)?.54:.90;
        c=mix(c,snCol,sMask*sf);
      }else if((uViewMode>.5&&uViewMode<1.5)||(uViewMode>2.5&&uViewMode<3.5)){
        c=mix(c,vec3(.94,.97,.99),sMask*.62);
      }
    }
    if(waterFrac>.5&&tempC<-4.){
      c=mix(c,vec3(.78,.89,.95),smoothstep(-4.,-14.,tempC)*.55*waterFrac);
    }
    if(waterFrac<.85){
      vec3 L=normalize(uSun.xyz);
      vec3 N=normalize(vec3(-g*.85,1.));
      float sh=clamp(.36+.64*max(dot(N,L),0.)/max(L.z,.35),.36,1.24);
      float shStr=uViewMode>.5&&uViewMode<1.5?.10:uViewMode>3.5?.08:uViewMode>2.5?.78:.82;
      c*=mix(1.,sh,shStr*(1.-waterFrac));
    }
    if((uViewMode<.5||(uViewMode>1.5&&uViewMode<2.5))&&kdMain!=11&&kdMain!=13){
      float f=1.-smoothstep(.03,.1,s);c=mix(c,vec3(.72,.67,.56),f*.55);
    }
  }

  /* Contour lines */
  float contStr=uViewMode>2.5&&uViewMode<3.5?.8:uStyle.y;
  if(contStr>.01){
    float stepH=.45;
    float f=fract(h0.x/stepH),df=max(fwidth(h0.x/stepH),1e-4);
    float ln=1.-smoothstep(0.,df*1.3,min(f,1.-f));
    float fm=fract(h0.x/(stepH*5.)),dfm=max(fwidth(h0.x/(stepH*5.)),1e-4);
    float lnm=1.-smoothstep(0.,dfm*1.6,min(fm,1.-fm));
    c=mix(c,vec3(.32,.26,.20),max(ln*.28,lnm*.62)*contStr);
  }

  int pv=vote(uProv,p);
  if(uFlags.y>.5&&pv>0)c=mix(c,texelFetch(uPal,ivec2(pv,1),0).rgb,uFlags.z);
  if(uFlags.w>.5){
    float bo=uBorderPx*pc;
    if(vote(uProv,p+vec2(bo,0.))!=pv||vote(uProv,p+vec2(0.,bo))!=pv){
      c=mix(c,uViewMode>.5&&uViewMode<1.5||uViewMode>2.5?vec3(.25,.28,.32):vec3(1.),.68);
    }
  }
  /* Sculpt / Climate overlay preview */
  if(uStyle.w>.5){
    if(uStyle.w<1.5){
      vec3 ec=env.r<0.?mix(vec3(.2,.45,.8),vec3(.92,.92,.88),env.r+1.):mix(vec3(.92,.92,.88),vec3(.82,.28,.2),env.r);
      c=mix(c,ec,.48);
    }else if(uStyle.w<2.5){
      vec3 mc=env.g<0.?mix(vec3(.82,.56,.24),vec3(.9,.9,.85),env.g+1.):mix(vec3(.9,.9,.85),vec3(.16,.58,.88),env.g);
      c=mix(c,mc,.52);
    }else if(uStyle.w<3.5){
      vec3 vc=env.b<0.?mix(vec3(.32,.52,.82),vec3(.88,.88,.88),env.b+1.):mix(vec3(.88,.88,.88),vec3(.86,.42,.22),env.b);
      c=mix(c,vc,.48);
    }else if(uStyle.w<4.5){
      vec3 tc;
      if(tempC<-12.)tc=vec3(.16,.24,.68);
      else if(tempC<0.)tc=mix(vec3(.16,.24,.68),vec3(.28,.76,.95),(tempC+12.)/12.);
      else if(tempC<12.)tc=mix(vec3(.28,.76,.95),vec3(.34,.78,.46),tempC/12.);
      else if(tempC<22.)tc=mix(vec3(.34,.78,.46),vec3(.96,.85,.28),(tempC-12.)/10.);
      else tc=mix(vec3(.96,.85,.28),vec3(.88,.24,.16),clamp((tempC-22.)/14.,0.,1.));
      float iso=smoothstep(.65,.1,abs(tempC));
      tc=mix(tc,vec3(1.),iso*.75);
      c=mix(c,tc,.58);
    }else{
      vec3 sc=mix(vec3(.42,.76,.96),vec3(.98,.99,1.),clamp(snowCov*1.25,0.,1.));
      c=mix(c,sc,smoothstep(.02,.16,snowCov)*.72);
    }
  }
  if(uShowBlend>.5&&bl>.01)c=mix(c,vec3(1.,.82,.3),bl*.45*step(.5,fract((gl_FragCoord.x+gl_FragCoord.y)/(9.*uScale))));
  return clamp(c,0.,1.);
#endif
}
#endif

#if PASS!=0
/* the same map position and pixel size as the one-program main() works out */
void pixelAt(out vec2 p,out float pc){
  pc=1./(uView.z*uScale);
  p=uOrigin+vec2(FC.x,uRes.y-FC.y)*pc;
  if(uGeo.x>.5){
    vec2 f=vec2(FC.x,uRes.y-FC.y)/uRes;
    p=geoToCell(vec2(mix(uGeoBox.x,uGeoBox.y,f.x),latOf(mix(uGeoBox.z,uGeoBox.w,f.y))));
    pc=uGeo.z;
  }
}
#endif
#if PASS==1
void main(){
  vec2 p;float pc;pixelAt(p,pc);
  o=vec4(0.);
  if(landS(p,pc,uStyle.z)>-pc){
    float e=max(pc,.012);
    vec2 h0=vec2(0.);float hx=0.,hy=0.;
    int n3=3+LOOP0;
    for(int k=0;k<n3;k++){
      vec2 hh=Hgt(p+(k==1?vec2(e,0.):k==2?vec2(0.,e):vec2(0.)),pc);
      if(k==0)h0=hh;else if(k==1)hx=hh.x;else hy=hh.x;
    }
    o=vec4(h0,hx,hy);
  }
}
#elif PASS==2
void main(){
  vec2 p;float pc;pixelAt(p,pc);
  o=vec4(0.,0.,0.,14.);o2=vec4(-1.);o3=vec4(0.);
  float s=landS(p,pc,uStyle.z);
  if(s>-pc)landCol(p,pc,max(s,0.));
}
#elif PASS==3
void main(){
  vec2 p;float pc;pixelAt(p,pc);
  ivec2 ic=ivec2(gl_FragCoord.xy-uIO);
  vec4 ca=texelFetch(uIR,ic,0);
  o=vec4(0.);
  if(ca.w>=0.)o=vec4(city(p,pc,ca.w,ca.rgb,int(texelFetch(uIM,ic,0).y)),1.);
}
#else
void main(){
#if PASS==0
  float pc=1./(uView.z*uScale);
  vec2 p=uOrigin+vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y)*pc;
  if(uGeo.x>.5){
    vec2 f=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y)/uRes;
    p=geoToCell(vec2(mix(uGeoBox.x,uGeoBox.y,f.x),latOf(mix(uGeoBox.z,uGeoBox.w,f.y))));
    pc=uGeo.z;
  }
#else
  vec2 p;float pc;pixelAt(p,pc);
#endif
  float s=landS(p,pc,uStyle.z),aa=pc;
  vec3 sea=vec3(0),ld=vec3(0);
  if(s<aa)sea=ocean(p,max(0.,-s),pc);
  if(s>-aa)ld=landCol(p,pc,max(s,0.));
  float m=smoothstep(-aa,aa,s);
  o=vec4(mix(sea,ld,m),1.);
  if(uGeo.x>.5)o.a=max(m,(1.-smoothstep(0.,9.,-s))*.85)*geoMask(p);
}
#endif
`;

    const VS_FULL = `#version 300 es
void main(){vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);gl_Position=vec4(p,0.,1.);}`;

    const VS_RIVER = `#version 300 es
in vec2 aPos;in vec2 aUV;in float aHw;in float aK;uniform vec2 uRes,uOrigin;uniform vec3 uView;uniform float uScale;out vec2 vP;out vec2 vUV;out float vHw;out float vK;
${GEO_GLSL}
void main(){
  vec2 n;
  if(uGeo.x>.5){vec2 ll=cellToGeo(aPos);n=vec2((ll.x-uGeoBox.x)/(uGeoBox.y-uGeoBox.x),(mercY(ll.y)-uGeoBox.z)/(uGeoBox.w-uGeoBox.z));}
  else{vec2 d=(aPos-uOrigin)*(uView.z*uScale);n=d/uRes;}
  gl_Position=vec4(n.x*2.-1.,1.-n.y*2.,0.,1.);vP=aPos;vUV=aUV;vHw=aHw;vK=aK;}`;

    /* Rivers as they look from orbit. Two ribbons per river (see riverMeshes in editor.js):
       uPart 0, the riparian corridor: bankside trees and floodplain vegetation, a darker, patchy green band that
       is often what gives a river away in satellite imagery;
       uPart 1, the water: dark and clear in deep mid-channel, lighter and silty over the shallows, sand and gravel
       point bars on the inside of bends, a thin wet margin, and estuaries that take on the colour of the sea.
       Anything narrower than a pixel is spread over a pixel at lower opacity (it keeps the same overall darkness),
       so at far zoom a river fades to a faint line as it does in real imagery instead of a thick outline.
       Map, Topo and Political views keep the cartographic blue line. */
    const FS_RIVER = GLSL_COMMON + `
in vec2 vP;in vec2 vUV;in float vHw;in float vK;uniform float uSeed,uViewMode,uCoastRough,uPart;out vec4 o;
void main(){
  float pc=uGeo.x>.5?uGeo.z:1./(uView.z*uScale),s=landS(vP,pc,uCoastRough);
  if(s<-pc||uGeo.x>.5&&geoMask(vP)<.5)discard;
  bool carto=uViewMode>.5&&uViewMode<1.5||uViewMode>2.5;
  float along=vUV.x,ac=vUV.y,d=abs(ac),est=1.-smoothstep(0.,2.5,s),cf=smoothstep(-pc,pc,s);
  float hw=vHw*(1.+1.3*est);
  /* real banks are never parallel: a slow swell in width plus small scallops */
  float e=hw*(1.+.32*(vn(vec2(along/(hw*9.+.4),uSeed))-.5)+.12*(vn(vec2(along/(hw*1.6+.05),uSeed*1.7))-.5));
  float aa=max(fwidth(ac),pc*.3);
  if(uPart<.5){
    if(carto)discard;
    /* riparian corridor: patchy trees and floodplain greenery fading away from the banks */
    float cw=max(hw*1.9,.1),cwE=max(cw,.8*pc),lod=cw/cwE;
    float band=1.-smoothstep(0.,cwE,max(d-e*.9,0.));band*=band;
    /* tree crowns and gaps: soft clumps, denser right at the bank */
    float clump=smoothstep(.3,.68,fbm(vP*11.+uSeed,pc*11.,5)+.25*(1.-smoothstep(0.,cwE*.5,max(d-e,0.))));
    float a=band*mix(.15,1.,clump)*.6*lod*(1.-est*.85);
    vec3 veg=mix(vec3(.13,.19,.08),vec3(.20,.25,.11),fbm(vP*5.+uSeed*3.,pc*5.,3));
    o=vec4(veg*a*cf,a*cf);return;
  }
  if(carto){
    float hc=max(e,.6*pc),wa=1.-smoothstep(hc-aa*.5,hc+aa*.5,d),edge=(1.-smoothstep(hc,hc+pc*1.1,d))*(1.-wa);
    vec3 wc=vec3(.53,.77,.92),ec=vec3(.38,.62,.78);
    float A=wa*clamp(e/(.6*pc),.6,1.),B=edge*.5;
    o=vec4((wc*A+ec*B*(1.-A))*cf,(A+B*(1.-A))*cf);return;
  }
  float he=max(e,.55*pc),cov=e/he;
  float water=(1.-smoothstep(he-aa*.5,he+aa*.5,d))*cov;
  float q=clamp(1.-d/max(e,1e-5),0.,1.);
  float sed=vn(vec2(along*.04+uSeed*7.,uSeed));
  vec3 deep=mix(vec3(.10,.17,.20),vec3(.19,.23,.20),sed),shoal=mix(vec3(.31,.35,.31),vec3(.45,.42,.33),sed);
  float depth=smoothstep(0.,.85,q)*clamp(hw/.3,.45,.9);
  vec3 wc=mix(shoal,deep,depth);
  wc=mix(wc,mix(SHELF,MIDW,.45),est*.7);
  /* point bars: sand and gravel on the inside of bends, wider where the bend is tighter */
  float inner=step(0.,ac*vK),barW=clamp(abs(vK)*2.4,0.,.5)*(1.-est);
  float bn=vn(vec2(along/(hw*2.5+.05)+uSeed,ac/(hw+1e-4)*1.2));
  float bar=inner*smoothstep(1.-barW,1.-barW*.45,d/max(e,1e-5))*smoothstep(.3,.6,bn)*smoothstep(2.,6.,e/pc);
  vec3 col=mix(wc,mix(vec3(.62,.57,.47),vec3(.55,.52,.45),bn),bar*.9);
  /* thin wet margin of mud and shadow just outside the water */
  float mW=max(hw*.3,.6*pc),bank=(1.-smoothstep(he,he+mW,d))*step(he-aa*.5,d)*min(1.,e/pc)*.45*(1.-est);
  float A=water,B=bank*(1.-A);
  o=vec4((col*A+vec3(.27,.26,.20)*B)*cf,(A+B)*cf);
}`;

    const VS_ROAD = `#version 300 es
in vec2 aCenter;in vec2 aNormal;in float aSide;in float aAlong;in vec4 aMeta;
uniform vec2 uRes,uOrigin;uniform vec3 uView;uniform float uScale,uViewMode,uPass;
${GEO_GLSL}
out vec2 vP;out float vSide;out float vAlong;out vec4 vMeta;out float vHw;
void main(){
  float pc=uGeo.x>.5?uGeo.z:1./(uView.z*uScale);
  float baseHw=max(aMeta.x,aMeta.y*pc);
  float pad=(uPass<.5&&(uViewMode>.5))?max(pc*.85,baseHw*.35):0.;
  float hw=baseHw+pad;
  vec2 pos=aCenter+aNormal*(aSide*hw);
  vec2 n;
  if(uGeo.x>.5){
    vec2 ll=cellToGeo(pos);
    n=vec2((ll.x-uGeoBox.x)/(uGeoBox.y-uGeoBox.x),(mercY(ll.y)-uGeoBox.z)/(uGeoBox.w-uGeoBox.z));
  }else{
    vec2 d=(pos-uOrigin)*(uView.z*uScale);
    n=d/uRes;
  }
  gl_Position=vec4(n.x*2.-1.,1.-n.y*2.,0.,1.);
  vP=pos;vSide=aSide;vAlong=aAlong;vMeta=aMeta;vHw=hw;
}`;

    const FS_ROAD = GLSL_COMMON + `
in vec2 vP;in float vSide;in float vAlong;in vec4 vMeta;in float vHw;
uniform float uViewMode,uPass,uCoastRough;
out vec4 o;
void roadMain(){
  float pc=uGeo.x>.5?uGeo.z:1./(uView.z*uScale);
  if(uGeo.x>.5&&geoMask(vP)<.5)discard;
  int cls=int(vMeta.z+.5)&15;
  float bridge=floor(vMeta.z/16.+.1);
  float s=landS(vP,pc,uCoastRough);
  if(cls!=7&&bridge<.5&&s<-pc*.5)discard;
  if(cls==7&&s>pc*.6)discard;

  /* Zoom-adaptive LOD fade per road/transit class (Rail=4, HSR=5, Ferry=7 are ALWAYS visible) */
  float lod=1.;
  if(cls==1)lod=1.-smoothstep(1.8,3.2,pc);
  else if(cls==2)lod=1.-smoothstep(.45,.85,pc);
  else if(cls==3)lod=1.-smoothstep(.14,.28,pc);
  else if(cls==6)lod=1.-smoothstep(1.2,2.2,pc);
  else if(cls==8)lod=1.-smoothstep(1.6,2.8,pc);
  if(lod<.02)discard;

  float u=abs(vSide);
  float aa=max(fwidth(u),.015);
  float edge=1.-smoothstep(1.-aa,1.,u);
  float ws=max(.5,uWorldScale);
  float alongM=vAlong*(713.*ws);

  /* Ferry / Shipping lane (class 7): always visible on water in ALL views */
  if(cls==7){
    float dashPeriod=max(26.,pc*713.*ws*16.);
    float dash=step(.42,fract(alongM/dashPeriod));
    if(dash<.5)discard;
    vec3 fc=uViewMode>.5?vec3(.12,.48,.68):vec3(.45,.86,.98);
    float a=edge*lod*.85;
    o=vec4(fc*a,a);
    return;
  }

  /* Canal / Waterway (class 8) */
  if(cls==8){
    vec3 wc=uViewMode>.5?vec3(.53,.77,.92):mix(SHELF,MIDW,.35);
    vec3 wall=uViewMode>.5?vec3(.42,.56,.66):vec3(.64,.62,.58);
    vec3 col=mix(wc,wall,smoothstep(.76,.86,u));
    float a=edge*lod*smoothstep(-pc,pc,s+(bridge>.5?999.:0.));
    o=vec4(col*a,a);
    return;
  }

  /* Cartographic Map / Hybrid / Topo / Political views */
  if(uViewMode>.5){
    vec3 casing,fill;
    if(cls==0){casing=vec3(.78,.42,.16);fill=vec3(.96,.62,.34);}
    else if(cls==1){casing=vec3(.78,.60,.23);fill=vec3(1.,.85,.49);}
    else if(cls==2){casing=vec3(.71,.68,.64);fill=vec3(1.,1.,1.);}
    else if(cls==3){casing=vec3(.78,.76,.72);fill=vec3(.99,.98,.97);}
    else if(cls==4){casing=vec3(.28,.31,.35);fill=vec3(.96,.96,.96);}
    else if(cls==5){casing=vec3(.08,.42,.72);fill=vec3(.88,.96,1.);}
    else{casing=vec3(.80,.20,.30);fill=vec3(1.,.88,.90);}

    if(uPass<.5){
      float a=edge*lod*(uViewMode>1.5&&uViewMode<2.5?.88:1.);
      o=vec4(casing*a,a);
      return;
    }
    if(cls==4||cls==5){
      float per=max(16.,pc*713.*ws*10.);
      float dash=step(.5,fract(alongM/per));
      vec3 rc=mix(casing,fill,dash);
      float a=edge*lod;
      o=vec4(rc*a,a);
      return;
    }
    vec3 col=fill;
    if(cls==0&&pc<.22){
      float med=1.-smoothstep(.04,.1,u);
      col=mix(col,casing,med*.45);
    }
    float a=edge*lod*(uViewMode>1.5&&uViewMode<2.5?.92:1.);
    o=vec4(col*a,a);
    return;
  }

  /* Satellite view */
  float grain=(vn(vP*420.)-.5)*.06;
  vec3 asph=vec3(.24,.25,.26)+grain;
  vec3 swCol=vec3(.62,.61,.58);
  vec3 col=asph;
  if(cls==4){
    vec3 ballast=vec3(.42,.39,.35)+grain;
    float tie=step(.58,fract(alongM/.85))*(1.-smoothstep(.45,.75,u))*(1.-smoothstep(.12,.4,pc));
    float rail=(1.-smoothstep(.03,.08,abs(u-.30)))*(1.-smoothstep(.15,.45,pc));
    col=mix(ballast,vec3(.22,.18,.15),tie*.7);
    col=mix(col,vec3(.74,.76,.78),rail);
    if(pc>.25){
      float farH=step(.5,fract(alongM/max(16.,pc*713.*ws*10.)));
      col=mix(col,mix(vec3(.22,.24,.26),vec3(.72,.70,.66),farH*.65),smoothstep(.25,.75,pc)*.88);
    }
  }else if(cls==5){
    vec3 viaduct=vec3(.64,.65,.66)+grain;
    float rail=(1.-smoothstep(.03,.08,abs(u-.28)))*(1.-smoothstep(.15,.45,pc));
    col=mix(viaduct,vec3(.24,.46,.72),rail*.9);
    if(pc>.25){
      float farH=step(.5,fract(alongM/max(18.,pc*713.*ws*11.)));
      col=mix(col,mix(vec3(.14,.46,.76),vec3(.88,.94,1.),farH*.75),smoothstep(.25,.75,pc)*.90);
    }
  }else if(cls==6){
    vec3 guide=vec3(.32,.34,.38)+grain;
    float rail=(1.-smoothstep(.04,.09,abs(u-.28)))*(1.-smoothstep(.12,.35,pc));
    col=mix(guide,vec3(.82,.26,.34),rail*.85);
  }else{
    if(pc<.06&&cls!=0){
      float sw=smoothstep(.78,.84,u);
      col=mix(col,swCol,sw);
    }
    if(cls==0){
      float med=1.-smoothstep(.1,.16,u);
      col=mix(col,vec3(.25,.33,.19),med*.85);
      if(pc<.14){
        float ln=1.-smoothstep(.015,.035,abs(u-.48));
        float dash=step(.4,fract(alongM/10.));
        col=mix(col,vec3(.88,.86,.8),ln*dash*.85);
      }
    }else if(cls==1&&pc<.12){
      float ln=1.-smoothstep(.01,.035,u);
      col=mix(col,vec3(.85,.74,.34),ln*.85);
    }else if(cls==2&&pc<.06){
      float ln=1.-smoothstep(.01,.035,u);
      float dash=step(.45,fract(alongM/8.));
      col=mix(col,vec3(.85,.85,.82),ln*dash*.7);
    }
    if(bridge>.5){
      float par=smoothstep(.86,.94,u);
      col=mix(col,vec3(.74,.73,.70),par);
    }
  }
  float a=edge*lod*smoothstep(-pc,pc,s+(bridge>.5?999.:0.));
  o=vec4(col*a,a);
}
/* Draw roads at their true width: the strip is widened to a minimum on-screen size so it still rasterises,
   but its opacity is scaled by real width / drawn width, so a 20 m motorway seen from island zoom reads as a
   faint thread instead of a kilometre-wide band. */
void main(){
  roadMain();
  int cls=int(vMeta.z+.5)&15;
  if(cls==7||cls==8)return;
  float floorA=cls==0?.38:(cls==4||cls==5)?.34:cls==1?.22:.14;
  o*=max(floorA,clamp(vMeta.x/max(vHw,1e-6),0.,1.));
}`;

    /* Street field: every road segment is drawn as a wide quad; each pixel keeps (depth test) the road it is
       nearest to and records how far it is from that road's edge, how far along the road it is, which side it is
       on and which road it is. The city ground then lays its lots out in those coordinates, so every lot, yard
       and building fronts a real street, at any angle and on any curve. */
    const VS_FIELD = `#version 300 es
in vec2 aPos;in vec2 aA;in vec4 aSeg;in float aId;
uniform vec2 uRes,uOrigin;uniform vec3 uView;uniform float uScale;
out vec2 vRel;flat out vec4 vSeg;flat out float vId;
void main(){
  vec2 n=(aPos-uOrigin)*(uView.z*uScale)/uRes;
  gl_Position=vec4(n.x*2.-1.,1.-n.y*2.,0.,1.);
  vRel=aPos-aA;vSeg=aSeg;vId=aId;
}`;
    const FS_FIELD = `#version 300 es
precision highp float;
in vec2 vRel;flat in vec4 vSeg;flat in float vId;
uniform float uFieldP,uFieldE;
layout(location=0) out vec4 o0;layout(location=1) out vec4 o1;
vec2 pack16(float x){float q=floor(clamp(x,0.,1.)*65535.+.5),hi=floor(q/256.);return vec2(hi,q-hi*256.)/255.;}
void main(){
  vec2 ab=vSeg.xy;float L2=max(dot(ab,ab),1e-12);
  float tr=dot(vRel,ab)/L2,t=clamp(tr,0.,1.);
  float e=length(vRel-ab*t)-vSeg.w;
  if(e>uFieldE)discard;
  float id=mod(vId,256.),fl=floor(vId/256.);
  /* past the end of a road (a junction or a dead end): a corner, which the cross street takes if it is near */
  bool cap=(tr<0.&&mod(fl,2.)>.5)||(tr>1.&&fl>1.5);
  float side=(ab.x*vRel.y-ab.y*vRel.x)>0.?1.:0.;
  /* 0: distance along the road and back from its kerb (16 bits each); 1: which road and side, and its heading */
  o0=vec4(pack16(fract((vSeg.z+t*sqrt(L2))/uFieldP)),pack16(max(e,0.)/uFieldE));
  o1=vec4((side*128.+(cap?64.:0.)+id)/255.,pack16(fract(atan(ab.y,ab.x)/6.2831853+1.)),1.);
  gl_FragDepth=clamp((e+.03)/(uFieldE+.03)+(cap?.22:0.),0.,1.);
}`;

    const VS_POLY = `#version 300 es
in vec2 aPos;in vec4 aCol;in float aKind;in vec2 aUV;
uniform vec2 uRes,uOrigin;uniform vec3 uView;uniform float uScale;
${GEO_GLSL}
out vec4 vCol;out float vKind;out vec2 vUV;
void main(){
  vec2 n;
  if(uGeo.x>.5){
    vec2 ll=cellToGeo(aPos);
    n=vec2((ll.x-uGeoBox.x)/(uGeoBox.y-uGeoBox.x),(mercY(ll.y)-uGeoBox.z)/(uGeoBox.w-uGeoBox.z));
  }else{
    vec2 d=(aPos-uOrigin)*(uView.z*uScale);
    n=d/uRes;
  }
  gl_Position=vec4(n.x*2.-1.,1.-n.y*2.,0.,1.);
  vCol=aCol;vKind=aKind;vUV=aUV;
}`;

    const FS_POLY = GLSL_COMMON + `
in vec4 vCol;in float vKind;in vec2 vUV;
uniform float uViewMode,uCoastRough;
out vec4 o;
float bx(vec2 p,vec2 c,vec2 h,float aa){vec2 d=abs(p-c)-h;return 1.-smoothstep(-aa,aa,max(d.x,d.y));}
float disc(vec2 p,vec2 c,float r,float aa){return 1.-smoothstep(r-aa,r+aa,length(p-c));}
/* hull outline in uv (x along the ship 0=stern..1=bow, y across): pointed bow, rounded stern */
float hullMask(vec2 uv,float bowStart,float aa){
  float x=uv.x,y=abs(uv.y-.5);
  float hw=.5;
  if(x>bowStart){float t=(x-bowStart)/(1.-bowStart);hw*=sqrt(max(0.,1.-t*t));}
  if(x<.06){float t=(.06-x)/.06;hw*=sqrt(max(0.,1.-t*t*.6));}
  return (1.-smoothstep(hw-aa*2.,hw,y))*step(0.,x)*step(x,1.);
}
const vec3 BOX_C[6]=vec3[6](vec3(.74,.22,.18),vec3(.18,.38,.62),vec3(.16,.48,.46),vec3(.78,.46,.16),vec3(.28,.46,.24),vec3(.62,.62,.64));
vec3 zoneMap(int z){
  if(z==0)return vec3(.80,.78,.76);if(z==1)return vec3(.90,.84,.78);if(z==2)return vec3(.87,.85,.81);if(z==3)return vec3(.91,.87,.82);
  if(z==4)return vec3(.85,.85,.87);if(z==5)return vec3(.92,.91,.86);if(z==6)return vec3(.86,.84,.87);if(z==7)return vec3(.83,.85,.88);
  if(z==8)return vec3(.86,.90,.82);if(z==9)return vec3(.85,.83,.80);if(z==12)return vec3(.80,.82,.86);return vec3(.88,.91,.85);
}
vec3 zoneGround(int z,vec2 p,float pc){
  return cityZoneTex(z,p,pc,.55,vec2(-.7,-.7));
}
uniform highp sampler2D uField,uField2;uniform float uFieldOn,uFieldP,uFieldE;
struct Fld{float u;float v;float side;float id;float cap;bool ok;vec2 dirU;vec2 dirV;};
float un16(vec2 c){return (floor(c.x*255.+.5)*256.+floor(c.y*255.+.5))/65535.;}
/* u: metres along the nearest street, v: metres back from its kerb, side/id: which street and which side,
   dirU/dirV: map directions (cells) in which u and v grow */
Fld fld(ivec2 c,float M){
  vec4 t=texelFetch(uField,c,0),t2=texelFetch(uField2,c,0);Fld r;
  float a=floor(t2.r*255.+.5),vv=un16(t.ba);
  r.u=un16(t.rg)*uFieldP*M;r.v=vv*uFieldE*M;r.side=step(128.,a);a-=r.side*128.;r.cap=step(64.,a);r.id=a-r.cap*64.;r.ok=vv<.999&&t2.a>.5;
  float an=un16(t2.gb)*6.2831853;r.dirU=vec2(cos(an),sin(an));r.dirV=r.side>.5?vec2(-r.dirU.y,r.dirU.x):vec2(r.dirU.y,-r.dirU.x);
  return r;
}
/* per zone: x = lots per field period, y = front setback (m), z = building depth (m), w = gap between buildings */
vec4 zoneLot(int z){
  if(z==0)return vec4(9.,3.,34.,.04);if(z==11)return vec4(8.,5.,40.,.14);if(z==1)return vec4(30.,1.5,13.,0.);
  if(z==2)return vec4(16.,3.,20.,.04);if(z==3)return vec4(6.,24.,34.,.16);if(z==4)return vec4(26.,1.5,15.,.07);
  if(z==5)return vec4(22.,7.5,11.,.30);if(z==6)return vec4(5.,12.,46.,.18);if(z==7)return vec4(4.,10.,40.,.16);
  if(z==8)return vec4(5.,14.,30.,.30);if(z==9)return vec4(7.,6.,30.,.10);if(z==12)return vec4(6.,14.,28.,.46);return vec4(3.,30.,40.,.30);
}
float zoneShadowM(int z){return z==12?75.:z==11?50.:z==0?28.:z==2?12.:z==4?10.:z==1?7.:z==6?7.:z==8?7.:z==9?7.:z==7?6.:z==3?6.:4.5;}
bool denseZone(int z){return z==0||z==11||z==1||z==2||z==4;}
struct Lot{float lw,lx,h,h2,sb,bd,dk;bool front;};
Lot lotOf(Fld f,int z,float Pm){
  vec4 L=zoneLot(z);Lot l;l.lw=Pm/L.x;
  float li=floor(f.u/l.lw);l.lx=f.u-li*l.lw;
  l.h=h21(ivec2(int(li)+int(f.id)*131,int(f.side)*977+z*31));l.h2=fract(l.h*13.7+.31);
  l.sb=L.y*(z==5?(.8+.5*l.h2):1.);l.bd=L.z*(.72+.4*fract(l.h*7.3));l.front=true;l.dk=1.;
  return l;
}
/* does the street that owns pixel c also own the point du metres along it and dv metres further back from it?
   (the block must be deep enough for a building there: where two streets' lots meet, it isn't) */
bool sameOwner(Fld a,Fld b){return b.ok&&abs(a.id-b.id)<.5&&abs(a.side-b.side)<.5;}
float backDepth(ivec2 c,Fld f,Lot l,float M,float pc,bool dense){
  vec2 res=vec2(textureSize(uField,0));
  float du=l.lw*.5-l.lx;
  /* probe the back of the lot, behind its middle, at full, 60% and 35% building depth */
  for(int i=0;i<3;i++){
    float k=i==0?1.:i==1?.6:.35;
    vec2 w=(f.dirU*du+f.dirV*(l.sb+l.bd*k+4.-f.v))/M; /* map cells */
    vec2 q=vec2(c)+.5+vec2(w.x,-w.y)/pc;
    if(q.x<0.||q.y<0.||q.x>=res.x||q.y>=res.y)return k;
    Fld g=fld(ivec2(q),M);
    if(sameOwner(f,g))return k;
    /* in a built-up street wall the corner belongs to both streets: only the street behind limits the depth */
    if(dense&&g.ok&&abs(dot(g.dirU,f.dirU))<.6)return k;
  }
  return 0.;
}
/* signed distance (m) to this lot's building footprint, in lot coordinates (x along the street, y back from it) */
float bldD(Fld f,int z,Lot l){
  if(f.id<.5||f.cap>.5)return 1e3; /* motorways and railways have no frontage; corners past a road's end stay open */
  vec4 L=zoneLot(z);
  float vac=z==5?.06:z==3?.12:z==8?.2:.03;
  float g=L.w*l.lw*(.6+.8*l.h2)*.5,bd=l.bd*l.dk;
  float d=boxD(vec2(l.lx,f.v),vec2(l.lw*.5,l.sb+bd*.5),vec2(max(1.,l.lw*.5-g),bd*.5));
  if(l.h<vac||bd<5.)d=1e3;
  /* dense zones: a second row of buildings (rear wings, courtyard blocks) behind the street front */
  if(denseZone(z)&&l.dk>.99){
    float li2=floor((f.u+l.lw*.5)/l.lw),lx2=f.u+l.lw*.5-li2*l.lw,h3=h21(ivec2(int(li2)+int(f.id)*57,int(f.side)*311+z*7));
    float y0=l.sb+L.z*1.08+6.;
    if(h3>.25)d=min(d,boxD(vec2(lx2,f.v),vec2(l.lw*.5,y0+L.z*.35),vec2(l.lw*(.32+.12*h3),L.z*.35)));
  }
  return d;
}
vec3 zoneRoof(int z,float h){
  if(z==0)return RF_CBD[int(h*6.)%6]*(.9+.16*fract(h*29.));
  if(z==11)return RF_FIN[int(h*6.)%6]*(.9+.18*fract(h*29.));
  if(z==1)return RF_HIS[int(h*5.)%5]*(.9+.18*fract(h*29.));
  if(z==2)return sroof(h,.5);
  if(z==3)return mix(vec3(.76,.75,.73),vec3(.62,.64,.66),fract(h*17.));
  if(z==4)return mix(vec3(.66,.68,.71),vec3(.44,.47,.50),h);
  if(z==5)return sroof(h,fract(h*3.1));
  if(z==6||z==9)return mix(vec3(.64,.66,.68),vec3(.78,.77,.75),h);
  if(z==7)return h<.6?CONT_C[int(fract(h*7.)*6.)%6]:vec3(.62,.63,.65);
  if(z==8)return mix(vec3(.74,.71,.66),vec3(.64,.36,.28),step(.55,h));
  if(z==12)return mix(RF_FIN[int(h*6.)%6],vec3(.78,.80,.82),.25*fract(h*7.))*(.92+.16*fract(h*29.));
  return vec3(.7);
}
vec3 zoneYard(int z,vec2 P,float pxm,bool front,float v,float sb){
  vec3 lawn=mix(vec3(.31,.39,.20),vec3(.38,.42,.25),vn(P*.05));
  vec3 pave=vec3(.62,.61,.58)*(.95+.07*vn(P*.3));
  if(z==5)return lawn;
  if(z==8)return front&&v<4.?pave:lawn;
  if(z==3)return vec3(.30,.31,.33)*(.95+.06*vn(P*.25));
  if(z==6||z==9)return vec3(.50,.49,.46)*(.92+.12*vn(P*.12));
  if(z==7)return vec3(.55,.55,.53)*(.95+.08*vn(P*.2));
  if(z==1)return vec3(.56,.53,.48)*(.94+.1*vn(P*.4));
  if(z==12)return front?vec3(.66,.65,.62):mix(vec3(.32,.40,.22),vec3(.60,.59,.56),step(.5,vn(P*.04)));
  if(z==11||z==0)return front?vec3(.60,.59,.57):vec3(.40,.41,.42);
  return front?vec3(.58,.57,.54):vec3(.44,.44,.43);
}
/* the city's ground from the street field: lots, yards and buildings that front the real streets */
vec3 fieldCity(int z,vec2 p,float pc,bool roofs,float e,out float lotHash,out bool okOut,out float bMask){
  float ws=max(.5,uWorldScale),M=713.*ws,pxm=pc*M,Pm=uFieldP*M;
  vec2 P=p*M;
  ivec2 fc=ivec2(gl_FragCoord.xy);
  Fld f=fld(fc,M);okOut=f.ok;lotHash=0.;bMask=0.;
  vec4 L=zoneLot(z);
  if(!f.ok){
    /* far from any street: block interiors and leftover land */
    if(z==5||z==8){vec3 g=mix(vec3(.27,.35,.18),vec3(.35,.39,.23),vn(P*.03));vec2 tc=crowns(P,.55,pxm);return mix(g,vec3(.17,.26,.12)*tc.y,tc.x*.9);}
    return zoneYard(z,P,pxm,false,99.,0.)*(.92+.1*vn(P*.02));
  }
  Lot l=lotOf(f,z,Pm);lotHash=l.h;
  /* intensity falls off from the centre to the edge: emptier, smaller plots outward, lower towers */
  float out1=smoothstep(.55,1.25,e);
  if(z==5||z==8)l.h=l.h<.06+.3*out1?0.:l.h; /* more gaps between houses near the edge */
  /* inner suburbs, close to the centre, are tighter: shallower front gardens, fewer big trees */
  float in1=1.-smoothstep(.3,.75,e);
  if(z==5)l.sb*=mix(1.,.55,in1);
  l.bd*=mix(1.08,.82,out1);
  if(roofs&&pxm<6.&&f.v>l.sb-1.&&f.v<l.sb+l.bd*1.9+12.)l.dk=backDepth(fc,f,l,M,pc,denseZone(z));
  float dB=roofs?bldD(f,z,l):1e3,inB=cv(dB,pxm);bMask=inB;
  bool front=f.v<l.sb;
  vec3 col=zoneYard(z,P,pxm,front,f.v,l.sb);
  /* kerbside: pavement, and for houses a verge and a driveway */
  float swW=denseZone(z)?min(l.sb,4.):2.;
  if(f.v<swW)col=vec3(.66,.65,.62)*(.96+.05*vn(P*.5));
  if(z==5){
    float dw=cv(boxD(vec2(l.lx,f.v),vec2(l.lw*(.14+.1*l.h2),l.sb*.5),vec2(1.6,l.sb*.5+.5)),pxm);
    col=mix(col,vec3(.58,.57,.54),dw*step(swW,f.v));
    if(l.h2>.86&&f.v>l.sb+l.bd+3.){float pl=cv(boxD(vec2(l.lx,f.v),vec2(l.lw*.5,l.sb+l.bd+7.),vec2(2.4,1.6)),pxm);col=mix(col,vec3(.30,.66,.76),pl);}
  }
  if(z==3&&front){float st=step(.86,fract(l.lx/2.7))*step(5.,f.v)*step(f.v,l.sb-2.)*(1.-smoothstep(.6,1.6,pxm));col=mix(col,vec3(.8,.8,.78),st*.6);}
  if(z==7&&f.v>l.sb+2.){vec2 cp=vec2(l.lx,f.v-l.sb);float cr=floor(cp.x/14.),rw=floor(cp.y/3.2);vec2 cl=cp-vec2(cr,rw)*vec2(14.,3.2);
    float cc=cv(boxD(cl,vec2(7.,1.6),vec2(6.,1.2)),pxm)*step(.25,h21(ivec2(int(cr),int(rw))+ivec2(int(l.h*99.),3)));col=mix(col,CONT_C[int(h21(ivec2(int(cr),int(rw)+9))*6.)%6],cc*.9);}
  /* trees: street trees in the verge, and gardens behind houses */
  if(z==5||z==8||z==2||z==1||z==12){
    float dens=z==5?(f.v<l.sb?.35:.5)*(1.-.45*in1):z==8?.4:z==12?.32:.18;
    if(z!=5&&f.v>swW&&f.v<swW+3.)dens=.5;
    vec2 tc=crowns(P,dens,pxm);col=mix(col,vec3(.16,.27,.12)*tc.y*(.9+.2*vn(P*.3)),tc.x*.9*(1.-inB));
  }
  /* back fences / hedges where the lots of two streets meet */
  if(f.v>l.sb+l.bd*.6&&(z==5||z==8)){
    Fld fx=fld(fc+ivec2(2,0),M),fy=fld(fc+ivec2(0,2),M);
    float diff=max(abs(fx.id-f.id)+abs(fx.side-f.side),abs(fy.id-f.id)+abs(fy.side-f.side));
    if(diff>.5&&pxm<1.2)col=mix(col,z==5?vec3(.20,.30,.14):vec3(.36,.36,.35),.65);
  }
  /* shadows cast onto the ground by the buildings of this and neighbouring lots */
  float shM=zoneShadowM(z)*mix(1.25,.55,clamp(e,0.,1.)),shPx=min(shM/max(pxm,.05),64.);
  if(roofs&&shPx>.7&&inB<.99){
    vec2 off=vec2(-.72,.69)*shPx;
    Fld fs=fld(fc+ivec2(off),M);
    if(fs.ok){Lot ls=lotOf(fs,z,Pm);if(fs.v>ls.sb-1.&&fs.v<ls.sb+ls.bd*1.9+12.)ls.dk=backDepth(fc+ivec2(off),fs,ls,M,pc,denseZone(z));float ds=bldD(fs,z,ls);col*=1.-.42*cv(ds,pxm)*(1.-inB);}
  }
  /* high-rise: each tower stands on a wider, low podium */
  if(z==12&&roofs&&l.h>=.03){
    float pd=cv(boxD(vec2(l.lx,f.v),vec2(l.lw*.5,l.sb+l.bd*.55),vec2(l.lw*.44,l.bd*.72)),pxm);
    col=mix(col,vec3(.58,.58,.57)*(.95+.08*fract(l.h*41.)),pd*(1.-inB));bMask=max(bMask,pd);
  }
  /* roofs */
  vec3 rf=zoneRoof(z,l.h);
  float rel=(f.v-l.sb)/max(l.bd,1.);
  if(z==5||z==1)rf*=rel<.5?1.08:.88; /* pitched: the ridge runs along the street */
  else rf*=1.-.12*(1.-smoothstep(.6,.6+pxm,-dB))*(1.-smoothstep(1.,3.,pxm)); /* parapet */
  if((z==6||z==9)&&pxm<.8)rf*=1.-.08*step(.85,fract(l.lx/6.));
  if(z!=5&&z!=1&&pxm<.7){
    /* rooftop plant on flat roofs */
    vec2 hc=vec2(l.lw*(.3+.4*l.h2),l.sb+l.bd*(.3+.4*fract(l.h*5.1)));
    float hv=cv(boxD(vec2(l.lx,f.v),hc,vec2(1.6+2.*l.h2,1.2+1.5*fract(l.h*3.3))),pxm);
    rf=mix(rf,rf*1.18+.04,hv*.7);
  }
  col=mix(col,rf,inB);
  /* zoomed out: each lot settles to its average colour, so the mosaic still follows the streets */
  float cover=clamp(l.bd*(1.-L.w)/max(l.sb+l.bd+8.,1.),0.,.95)*(l.h<.06?0.:1.);
  if(!roofs)cover=0.;
  vec3 avg=mix(zoneYard(z,P,pxm,false,99.,0.),zoneRoof(z,l.h),cover);
  if(f.v<swW)avg=mix(avg,vec3(.6,.6,.58),.5);
  /* zoomed out, the streets themselves read as a fine dark mesh, exactly where the roads are */
  float stCov=clamp((3.5+pxm*.55-f.v)/max(pxm,1.),0.,1.)*smoothstep(2.,6.,pxm)*(f.id>.5?.75:.4);
  avg=mix(avg,vec3(.26,.27,.29),stCov);
  return mix(col,avg,smoothstep(2.5,8.,pxm));
}
vec3 zoneMacro(int z,vec2 p){
  vec3 m=(z==0||z==11||z==12)?vec3(.36,.38,.42):z==1?vec3(.55,.42,.35):z==2?vec3(.50,.49,.47):z==3?vec3(.44,.45,.47):z==4?vec3(.48,.49,.50):z==5?vec3(.38,.43,.30):z==6?vec3(.52,.52,.50):z==7?vec3(.54,.54,.53):z==8?vec3(.44,.48,.38):vec3(.46,.45,.43);
  return m*(.92+.12*vn(p*2.8)+.05*vn(p*11.));
}
void main(){
  float pc=uGeo.x>.5?uGeo.z:1./(uView.z*uScale);
  int k=int(vKind+.5);
  bool sat=uViewMode<.5||(uViewMode>1.5&&uViewMode<2.5);
  vec2 aa2=fwidth(vUV);float aa=max(max(aa2.x,aa2.y),1e-4);
  float pSeed=fract(dot(vCol.rgb,vec3(12.9898,78.233,37.719))*43.5453);
  float pS2=fract(pSeed*7.13+.37);
  vec2 pOff=vec2(pSeed*17.3,pS2*23.9);
  if(k>=40&&k<56){
    /* generated district ground (vUV = world position); never painted over the sea */
    if(landS(vUV,pc,uCoastRough)<0.)discard;
    if(uViewMode>3.5)discard;
    int z=k-40;
    float e=vCol.b,typ=vCol.a,rr=vCol.r;
    bool ring=typ<.4,band=typ>.4&&typ<.75;
    /* how much of the ground still shows: full in the city, fading into the countryside across the fringe */
    float gA=1.-smoothstep(.8,1.55,e);
    if(sat&&uFieldOn>.5&&z!=10){
      /* built from the real streets: lots, yards and buildings face the roads that are actually there */
      float ws=max(.5,uWorldScale),M=713.*ws;
      Fld f=fld(ivec2(gl_FragCoord.xy),M);
      /* parcels (~60 m of street frontage) decide where one zone gives way to another, whatever the zones' lot sizes */
      float hp=f.ok?h21(ivec2(int(floor(f.u/60.))+int(f.id)*173,int(f.side)*59+int(floor(f.v/45.))*7)):.5;
      if(band){
        /* this district's lots reaching into its neighbour: half of them at the border, none by the band's far side */
        if(!f.ok||hp>.5*(1.-rr))discard;
      }
      bool built=vCol.g<.5;
      if(ring&&(!f.ok||f.id<.5||f.cap>.5))discard;
      /* towards the edge and out across the fringe: fewer buildings and fainter yards, until only countryside */
      if(hp>1.-smoothstep(.85,1.7,e))built=false;
      float lh,bm;bool ok;
      int zz=ring?(z==6||z==7||z==9?6:5):z;
      vec3 col=fieldCity(zz,vUV,pc,built,e,lh,ok,bm);
      float a=max(gA,bm);
      if(a<.01)discard;
      o=vec4(col*a,a);return;
    }
    /* zoomed out (no street field): thinning patches at borders and across the fringe */
    vec2 P=vUV*713.*max(.5,uWorldScale);
    float n=.5*h21(ivec2(floor(P/60.))+ivec2(k*31,11))+.5*vn(vUV*6.5+float(k)*3.1);
    if(band&&n>.5*(1.-rr))discard;
    if(ring&&n>gA*1.1)discard;
    vec3 col=sat?(z==10?zoneGround(z,vUV,pc):zoneMacro(z,vUV)):zoneMap(z);
    float a=clamp(gA*1.4,0.,1.);
    if(a<.01)discard;
    o=vec4(col*a,a);return;
  }
  if(k==0){
    /* park polygon: realistic top-down lawn with randomized tree-canopy clusters */
    float lod=1.-smoothstep(.9,2.0,pc);
    if(lod<.02)discard;
    vec3 col;
    if(uViewMode>.5){
      col=vec3(.76,.89,.69);
    }else{
      float lawn=vn(vUV*vec2(18.,15.)+pOff);
      float canopy=smoothstep(.44+.12*pSeed,.74,vn(vUV*vec2(34.,29.)+pOff*1.7));
      vec3 base=vCol.rgb*(.88+.22*lawn);
      col=mix(base,base*.72+vec3(.01,.05,.01),canopy*.72);
    }
    float a=vCol.a*lod*(uViewMode>.5?.92:.96);
    o=vec4(col*a,a);
    return;
  }
  if(k==3){
    /* harbor pier / quay / conveyor */
    float lod=1.-smoothstep(1.2,2.4,pc);
    if(lod<.02)discard;
    vec3 col=uViewMode>.5?vec3(.86,.85,.81):vCol.rgb;
    float rim=1.-smoothstep(0.,.06,min(min(vUV.x,1.-vUV.x),min(vUV.y,1.-vUV.y)));
    if(uViewMode<=.5)col*=1.-.14*rim;
    float a=lod;
    o=vec4(col*a,a);
    return;
  }
  if(k==4){
    /* runway: own surface colour, threshold piano keys, centreline, touchdown zones & edge stripes */
    float lod=1.-smoothstep(2.0,3.6,pc);
    if(lod<.02)discard;
    if(uViewMode>.5){
      vec3 col=vec3(.78,.76,.72);
      float cl=step(.4,fract(vUV.x*26.))*(1.-smoothstep(.04,.09,abs(vUV.y-.5)));
      col=mix(col,vec3(.98,.98,.98),cl*.7);
      o=vec4(col*lod,lod);return;
    }
    vec3 col=vCol.rgb*(.94+.08*vn(vUV*vec2(90.,6.)));
    float tire=(smoothstep(.0,.06,vUV.x)*(1.-smoothstep(.06,.22,vUV.x))+smoothstep(.78,.94,vUV.x)*(1.-smoothstep(.94,1.,vUV.x)))*(1.-smoothstep(.05,.2,abs(vUV.y-.5)));
    col=mix(col,vec3(.08,.08,.09),tire*.45);
    float edge=1.-smoothstep(.03,.07,min(vUV.y,1.-vUV.y));
    float cl=step(.42,fract(vUV.x*28.))*(1.-smoothstep(.03,.07,abs(vUV.y-.5)))*step(.09,vUV.x)*step(vUV.x,.91);
    float thr=(step(vUV.x,.065)+step(.935,vUV.x))*step(.12,fract(vUV.y*12.))*step(.12,vUV.y)*step(vUV.y,.88);
    float td=((step(.11,vUV.x)*step(vUV.x,.16))+(step(.84,vUV.x)*step(vUV.x,.89)))*(1.-smoothstep(.08,.12,abs(abs(vUV.y-.5)-.22)));
    float paint=clamp(max(max(edge,cl),max(thr,td)),0.,1.)*(1.-smoothstep(.35,1.1,pc));
    col=mix(col,vec3(.93,.93,.91),paint);
    o=vec4(col*lod,lod);return;
  }
  if(k==5){
    /* taxiway / blast pad */
    float lod=1.-smoothstep(1.5,2.8,pc);
    if(lod<.02)discard;
    vec3 col=uViewMode>.5?vec3(.86,.84,.80):vCol.rgb*(.95+.07*vn(vUV*vec2(40.,4.)));
    if(uViewMode<=.5&&pc<.22){
      float cl=1.-smoothstep(.03,.08,abs(vUV.y-.5));
      col=mix(col,vec3(.88,.72,.22),cl*.8);
      float ed=1.-smoothstep(.02,.05,min(vUV.y,1.-vUV.y));
      col=mix(col,vec3(.86,.70,.20),ed*.5);
    }
    o=vec4(col*lod,lod);return;
  }
  if(k==19){
    /* apron: concrete slabs (uv counts slabs), stains, yellow stand lines */
    float lod=1.-smoothstep(1.5,2.8,pc);
    if(lod<.02)discard;
    if(!sat){vec3 col=vec3(.86,.84,.80);o=vec4(col*lod,lod);return;}
    vec2 f=fract(vUV);vec2 fw=fwidth(vUV);
    float joint=max(1.-smoothstep(0.,fw.x*1.2,min(f.x,1.-f.x)),1.-smoothstep(0.,fw.y*1.2,min(f.y,1.-f.y)))*(1.-smoothstep(.15,.6,max(fw.x,fw.y)));
    vec3 col=vCol.rgb*(.95+.08*h21(ivec2(floor(vUV))));
    col*=1.-.12*joint;
    col*=1.-.14*smoothstep(.62,.8,vn(vUV*.35));
    float lead=(1.-smoothstep(fw.x,fw.x*2.5,abs(fract(vUV.x/7.)-.5)*7.-.0))*(1.-smoothstep(.2,.6,max(fw.x,fw.y)));
    col=mix(col,vec3(.86,.70,.20),lead*.55);
    o=vec4(col*lod,lod);return;
  }
  if(k==20){
    /* aircraft: fuselage, swept wings, tailplane, engines; tail in the airline colour */
    float lod=1.-smoothstep(.22,.5,pc);
    if(lod<.02)discard;
    vec2 u=vUV;float y=abs(u.y-.5);
    float fw=.06;if(u.x>.86)fw*=sqrt(max(0.,1.-pow((u.x-.86)/.13,2.)));
    float fus=(1.-smoothstep(fw-aa,fw+aa,y))*step(.02,u.x)*step(u.x,.99);
    float le=.62-y*.42,te=le-.17*(1.-y*1.1);
    float wing=step(te,u.x)*step(u.x,le)*step(y,.5);
    float tle=.16-y*.35,tte=tle-.07;
    float tail=step(tte,u.x)*step(u.x,tle)*step(y,.2);
    float eng=bx(vec2(u.x,y),vec2(.585,.2),vec2(.05,.028),aa);
    float m=max(max(fus,wing),max(tail,eng));
    if(m<.05)discard;
    if(!sat){o=vec4(vec3(.62,.62,.66)*lod*m,lod*m);return;}
    vec3 body=vec3(.91,.92,.93);
    vec3 col=mix(body,vCol.rgb,max(step(u.x,.18)*fus,tail*.8));
    col=mix(col,vec3(.36,.38,.42),clamp(eng,0.,1.)*(1.-fus));
    col=mix(col,body*.82,wing*(1.-fus)*.25);
    col*=1.-.18*smoothstep(fw*.2,fw,y)*fus;
    float a=lod*m;o=vec4(col*a,a);return;
  }
  if(k==21){
    /* hangar: barrel-vault roof ribs, doors on the long front edge */
    float lod=1.-smoothstep(.6,1.4,pc);
    if(lod<.02)discard;
    if(!sat){vec3 col=vec3(.84,.83,.81);o=vec4(col*lod,lod);return;}
    float vault=.78+.32*sin(vUV.y*3.14159);
    float rib=step(.9,fract(vUV.x*14.))*(1.-smoothstep(.1,.3,pc));
    vec3 col=vCol.rgb*vault*(1.-.12*rib);
    col=mix(col,col*.62,step(.94,vUV.y));
    o=vec4(col*lod,lod);return;
  }
  if(k==22){
    /* gantry crane seen from above: portal legs + boom reaching over the water */
    float lod=1.-smoothstep(.35,.8,pc);
    if(lod<.02)discard;
    float boom=bx(vUV,vec2(.5,.5),vec2(.5,.16),aa);
    float portal=bx(vUV,vec2(.32,.5),vec2(.1,.5),aa)-bx(vUV,vec2(.32,.5),vec2(.07,.36),aa);
    float mach=bx(vUV,vec2(.22,.5),vec2(.06,.3),aa);
    float m=clamp(max(max(boom,portal),mach),0.,1.);
    if(m<.05)discard;
    vec3 col=sat?vCol.rgb*(1.-.25*step(.85,fract(vUV.x*12.))*boom):vec3(.6,.6,.62);
    col=mix(col,vec3(.85,.86,.86),mach*.6);
    float a=lod*m;o=vec4(col*a,a);return;
  }
  if(k==23||k==29||k==30||k==31||k==32||k==28){
    /* ships & boats: hull silhouette with a deck that depends on the type */
    float lod=1.-smoothstep(k==28?.18:.5,k==28?.4:1.1,pc);
    if(lod<.02)discard;
    vec2 u=vUV;float y=abs(u.y-.5);
    float bowS=k==31?.62:k==28?.6:k==32?.82:.8;
    float m=hullMask(u,bowS,aa*.5);
    if(m<.05)discard;
    if(!sat){o=vec4(vec3(.55,.56,.6)*lod*m,lod*m);return;}
    vec3 hull=vCol.rgb,col=hull;
    float deck=hullMask(vec2((u.x-.04)/.92,(u.y-.5)/.8+.5),bowS,aa*.5);
    if(k==23){
      /* container ship: bays of coloured boxes, white bridge aft */
      vec3 d=vec3(.32,.30,.28);
      float bay=floor((u.x-.14)/.044),row=floor((u.y-.5)/.11+3.);
      float inB=step(.14,u.x)*step(u.x,.80)*step(.004,fract((u.x-.14)/.044))*step(y,.33);
      vec3 bc=BOX_C[int(h21(ivec2(int(bay),int(row))+ivec2(int(vCol.r*97.),5))*6.)%6];
      d=mix(d,bc*(.85+.2*h21(ivec2(int(bay)*3,int(row)))),inB*step(.15,h21(ivec2(int(bay),int(row)+40))));
      d=mix(d,vec3(.92,.92,.90),bx(u,vec2(.1,.5),vec2(.035,.36),aa));
      col=mix(hull,d,deck);
    }else if(k==29){
      /* tanker: red/green deck, pipe run on the centreline, manifold amidships */
      vec3 d=mix(hull*1.15,vec3(.42,.16,.12),.5);
      d=mix(d,vec3(.70,.70,.68),max(1.-smoothstep(.015,.025,y),bx(u,vec2(.5,.5),vec2(.012,.3),aa))*step(.14,u.x)*step(u.x,.86));
      d=mix(d,vec3(.92,.92,.90),bx(u,vec2(.08,.5),vec2(.04,.34),aa));
      col=mix(hull,d,deck);
    }else if(k==30){
      /* bulk / general cargo: dark hatch covers along the hold */
      vec3 d=hull*1.2;
      float hatch=step(.16,u.x)*step(u.x,.8)*step(.25,fract((u.x-.16)/.09))*step(y,.25);
      d=mix(d,vec3(.18,.2,.22)+hull*.3,hatch);
      d=mix(d,vec3(.92,.92,.90),bx(u,vec2(.09,.5),vec2(.04,.34),aa));
      col=mix(hull,d,deck);
    }else if(k==31){
      /* warship: grey superstructure, aft helideck, forward gun */
      vec3 d=hull*1.08;
      d=mix(d,hull*1.25,bx(u,vec2(.48,.5),vec2(.14,.22),aa));
      d=mix(d,vec3(.36,.38,.4),disc(u,vec2(.12,.5),.07,aa));
      d=mix(d,vec3(.85,.86,.86),disc(u,vec2(.12,.5),.045,aa)-disc(u,vec2(.12,.5),.035,aa));
      d=mix(d,vec3(.28,.3,.32),disc(u,vec2(.74,.5),.03,aa));
      col=mix(hull,d,deck);
    }else if(k==32){
      /* ferry / ro-ro: white superstructure with window bands and a funnel */
      vec3 d=vec3(.94,.94,.95);
      d=mix(d,vec3(.18,.24,.32),step(.5,fract(u.x*30.))*step(.28,y)*step(y,.34));
      d=mix(d,hull,disc(u,vec2(.3,.5),.06,aa));
      col=mix(hull,d,deck);
    }else{
      /* yacht: teak deck, white cabin */
      vec3 d=vec3(.62,.48,.32);
      d=mix(d,vec3(.95,.95,.94),bx(u,vec2(.45,.5),vec2(.18,.22),aa));
      col=mix(hull,d,deck*.9);
    }
    float a=lod*m;o=vec4(col*a,a);return;
  }
  if(k==24){
    /* bulk stockpile: elongated mound with a lit ridge */
    float lod=1.-smoothstep(.6,1.4,pc);
    if(lod<.02)discard;
    vec2 d=(vUV-.5)*2.;float r=length(d*vec2(1.,1.));
    float m=1.-smoothstep(1.-aa*4.,1.,r);
    if(m<.05)discard;
    vec3 col=vCol.rgb;
    if(sat){float h=sqrt(max(0.,1.-r*r));col*=(.62+.5*h)*(.9+.2*clamp(-d.y*.6+d.x*.2,-1.,1.))*(.93+.12*vn(vUV*vec2(40.,12.)));}
    else col=vec3(.78,.76,.72);
    float a=lod*m;o=vec4(col*a,a);return;
  }
  if(k==25){
    /* car lot: rows of parked cars on asphalt (uv counts car slots) */
    float lod=1.-smoothstep(.4,.9,pc);
    if(lod<.02)discard;
    if(!sat){vec3 col=vec3(.88,.88,.86);o=vec4(col*lod,lod);return;}
    vec2 f=fract(vUV);ivec2 id=ivec2(floor(vUV));float h=h21(id+ivec2(9,31));
    vec3 col=vCol.rgb;
    float car=bx(f,vec2(.5,.27),vec2(.36,.19),max(fwidth(vUV).x,.02))*step(.12,h);
    vec3 cc=h<.3?vec3(.9,.9,.9):h<.5?vec3(.62,.63,.66):h<.65?vec3(.1,.1,.12):h<.8?vec3(.62,.12,.1):vec3(.16,.26,.5);
    col=mix(col,cc,car*(1.-smoothstep(.25,.6,pc)));
    o=vec4(col*lod,lod);return;
  }
  if(k==26){
    /* tower / light: round base with dark glass ring */
    float lod=1.-smoothstep(.5,1.2,pc);
    if(lod<.02)discard;
    vec2 d=(vUV-.5)*2.;float r=length(d);
    if(r>1.)discard;
    vec3 col=sat?mix(vCol.rgb,vec3(.16,.22,.28),smoothstep(.55,.6,r)*(1.-smoothstep(.85,.9,r))):vec3(.6,.6,.62);
    o=vec4(col*lod,lod);return;
  }
  if(k==27){
    /* dry dock: concrete rim, stepped walls, dark flooded floor */
    float lod=1.-smoothstep(.8,1.6,pc);
    if(lod<.02)discard;
    float e=min(min(vUV.x,1.-vUV.x),min(vUV.y,1.-vUV.y));
    vec3 col=sat?mix(vec3(.58,.58,.56),mix(vec3(.38,.38,.37),vec3(.10,.17,.21),smoothstep(.16,.22,e)),smoothstep(.06,.1,e)):vec3(.8,.8,.82);
    if(sat)col*=1.-.15*step(.5,fract(e*40.))*step(.1,e)*(1.-step(.2,e));
    o=vec4(col*lod,lod);return;
  }
  if(k==6){
    /* airport terminal / train station concourse / generic flat roof */
    float lod=1.-smoothstep(1.5,3.0,pc);
    if(lod<.02)discard;
    vec3 col=uViewMode>.5?vec3(.74,.76,.80):vCol.rgb;
    float rib=step(.85,fract(vUV.x*10.));
    if(uViewMode<=.5){col*=1.-.10*rib;float rim=1.-smoothstep(0.,.08,min(min(vUV.x,1.-vUV.x),min(vUV.y,1.-vUV.y)));col*=1.-.12*rim;}
    o=vec4(col*lod,lod);return;
  }
  if(k==7){
    /* breakwater / seawall: armour-stone texture */
    float lod=1.-smoothstep(1.5,2.8,pc);
    if(lod<.02)discard;
    vec3 col=uViewMode>.5?vec3(.76,.75,.72):vec3(.50,.49,.46)*(.82+.3*vn(vUV*vec2(60.,4.)));
    o=vec4(col*lod,lod);return;
  }
  if(k==8){
    /* container stacking yard: uv counts container slots */
    float lod=1.-smoothstep(1.2,2.4,pc);
    if(lod<.02)discard;
    if(uViewMode>.5){vec3 col=vec3(.84,.82,.77);o=vec4(col*lod,lod);return;}
    vec3 conc=vec3(.50,.50,.48);
    vec2 g=fract(vUV);
    float inBox=step(.06,g.x)*step(g.x,.96)*step(.12,g.y)*step(g.y,.88);
    ivec2 id=ivec2(floor(vUV));
    float h=h21(id+ivec2(int(vCol.r*50.),3));
    float stack=h21(ivec2(id.x/3,id.y)+ivec2(17,int(vCol.g*40.)));
    vec3 cCol=BOX_C[int(h*6.)%6]*(.82+.3*stack);
    vec3 col=mix(conc,cCol,inBox*step(.14,h)*(1.-smoothstep(.25,.8,pc)));
    col=mix(col,mix(conc,vec3(.52,.42,.36),.4),smoothstep(.25,.8,pc));
    o=vec4(col*lod,lod);return;
  }
  if(k==9){
    /* marina pontoon */
    float lod=1.-smoothstep(1.0,2.2,pc);
    if(lod<.02)discard;
    vec3 col=uViewMode>.5?vec3(.84,.88,.90):vec3(.70,.66,.58);
    o=vec4(col*lod,lod);return;
  }
  if(k==10){
    /* dam / lock wall */
    float lod=1.-smoothstep(1.8,3.2,pc);
    if(lod<.02)discard;
    vec3 col=uViewMode>.5?vec3(.68,.70,.72):vec3(.74,.73,.70);
    float sp=smoothstep(.75,.95,vUV.y);
    if(uViewMode<=.5)col=mix(col,vec3(.86,.91,.94),sp*.55);
    o=vec4(col*lod,lod);return;
  }
  if(k==11){
    /* paved civic plaza: weathered stone pavers with subtle variation */
    float lod=1.-smoothstep(.9,1.8,pc);
    if(lod<.02)discard;
    vec3 col=uViewMode>.5?vec3(.90,.88,.82):mix(vec3(.64,.61,.55),vec3(.70,.67,.61),pSeed)*(.94+.10*vn(vUV*14.+pOff));
    if(uViewMode<=.5&&pc<.22){
      float n=8.+floor(pS2*5.);
      float tile=max(step(.90,fract(vUV.x*n)),step(.90,fract(vUV.y*n)));
      col*=1.-.09*tile*(1.-smoothstep(.08,.22,pc));
    }
    o=vec4(col*lod,lod);return;
  }
  if(k==12){
    /* Pitched / gabled roof house & rowhouse (randomized ridge orientation & shingle weathering) */
    float lod=1.-smoothstep(.20,.48,pc);
    if(lod<.02)discard;
    if(uViewMode>.5){vec3 col=vec3(.87,.85,.82);float a=vCol.a*lod;o=vec4(col*a,a);return;}
    float ax=pSeed>.5?vUV.x:vUV.y;
    float slope=ax<.5?1.09:.85;
    float ridge=1.-smoothstep(.0,.06,abs(ax-.5));
    float rim=1.-smoothstep(0.,.07,min(min(vUV.x,1.-vUV.x),min(vUV.y,1.-vUV.y)));
    float tex=.95+.10*vn(vUV*18.+pOff);
    vec3 col=vCol.rgb*slope*tex*(1.-.12*rim)*(1.-.10*ridge);
    float a=vCol.a*lod;o=vec4(col*a,a);return;
  }
  if(k==13){
    /* Skyscraper / high-rise glass tower crown (randomized setback & mechanical penthouse) */
    float lod=1.-smoothstep(.35,.75,pc);
    if(lod<.02)discard;
    if(uViewMode>.5){vec3 col=vec3(.78,.80,.84);float a=vCol.a*lod;o=vec4(col*a,a);return;}
    vec3 col=vCol.rgb*(.94+.12*pS2);
    float rim=1.-smoothstep(0.,.08,min(min(vUV.x,1.-vUV.x),min(vUV.y,1.-vUV.y)));
    float c0=.25+.10*pSeed,c1=1.-c0;
    float core=step(c0,vUV.x)*step(vUV.x,c1)*step(c0,vUV.y)*step(vUV.y,c1);
    float bev=smoothstep(.88,1.,1.-vUV.x)+smoothstep(.88,1.,1.-vUV.y);
    col=mix(col,col*.76,core*.65);
    col*=1.-.18*rim;
    col+=vec3(.07)*clamp(bev,0.,1.)*(1.-smoothstep(.15,.4,pc));
    float a=vCol.a*lod;o=vec4(col*a,a);return;
  }
  if(k==14){
    /* Warehouse / distribution center (randomized skylight & HVAC layout) */
    float lod=1.-smoothstep(.30,.65,pc);
    if(lod<.02)discard;
    if(uViewMode>.5){vec3 col=vec3(.84,.83,.81);float a=vCol.a*lod;o=vec4(col*a,a);return;}
    vec3 col=vCol.rgb*(.93+.12*vn(vUV*8.+pOff));
    float cols=6.+floor(pSeed*5.);
    float sky=step(.82,fract(vUV.x*cols+pS2))*step(.15,vUV.y)*step(vUV.y,.85)*(1.-smoothstep(.12,.35,pc));
    float rib=step(.88,fract(vUV.y*14.))*(1.-smoothstep(.08,.25,pc));
    col=mix(col,vec3(.56,.64,.70),sky*.45);
    col*=1.-.08*rib;
    float a=vCol.a*lod;o=vec4(col*a,a);return;
  }
  if(k==15){
    /* Shopping mall / retail center with glass atrium spine */
    float lod=1.-smoothstep(.32,.70,pc);
    if(lod<.02)discard;
    if(uViewMode>.5){vec3 col=vec3(.92,.86,.80);float a=vCol.a*lod;o=vec4(col*a,a);return;}
    vec3 col=vCol.rgb;
    float atr=1.-smoothstep(.10,.15,abs(vUV.y-.5));
    float seam=step(.92,fract(vUV.x*5.))*(1.-smoothstep(.15,.4,pc));
    col=mix(col,vec3(.44,.62,.74),atr*.72);
    col*=1.-.10*seam;
    float a=vCol.a*lod;o=vec4(col*a,a);return;
  }
  if(k==16){
    /* Surface parking lot with white stall grids */
    float lod=1.-smoothstep(.25,.55,pc);
    if(lod<.02)discard;
    if(uViewMode>.5){vec3 col=vec3(.88,.88,.86);float a=vCol.a*lod;o=vec4(col*a,a);return;}
    vec3 col=vec3(.25,.26,.28);
    if(pc<.14){
      float sx=step(.88,fract(vUV.x*16.));
      float sy=step(.18,fract(vUV.y*6.))*step(fract(vUV.y*6.),.82);
      col=mix(col,vec3(.78,.78,.76),sx*sy*.55*(1.-smoothstep(.06,.14,pc)));
    }
    float a=vCol.a*lod;o=vec4(col*a,a);return;
  }
  if(k==17){
    /* Stadium / sports arena */
    float lod=1.-smoothstep(.55,1.2,pc);
    if(lod<.02)discard;
    vec2 d=(vUV-.5)*2.;
    float er=length(d);
    if(er>1.)discard;
    if(uViewMode>.5){vec3 col=er>.52?vec3(.78,.80,.82):vec3(.70,.86,.66);float a=vCol.a*lod;o=vec4(col*a,a);return;}
    vec3 col;
    if(er>.62){
      float ang=atan(d.y,d.x);
      float rib=step(.84,fract(ang*4.5));
      col=mix(vec3(.78,.79,.81),vec3(.62,.64,.67),rib*.45);
    }else if(er>.48){
      col=vec3(.42,.44,.48);
    }else{
      float st=step(.5,fract(vUV.x*14.));
      col=mix(vec3(.20,.48,.20),vec3(.24,.54,.23),st);
      float mid=1.-smoothstep(.01,.025,abs(vUV.x-.5));
      col=mix(col,vec3(.92,.92,.90),mid*.75);
    }
    float a=vCol.a*lod;o=vec4(col*a,a);return;
  }
  if(k==18){
    /* Cylindrical storage silo / tank */
    float lod=1.-smoothstep(.20,.45,pc);
    if(lod<.02)discard;
    vec2 d=(vUV-.5)*2.;
    float cr=length(d);
    if(cr>1.)discard;
    if(uViewMode>.5){vec3 col=vec3(.82,.83,.84);float a=vCol.a*lod;o=vec4(col*a,a);return;}
    float lit=.92+.14*dot(normalize(d+vec2(1e-4)),vec2(-.7,-.7));
    float rim=1.-smoothstep(.82,1.,cr);
    vec3 col=vCol.rgb*lit*(.88+.12*rim);
    float a=vCol.a*lod;o=vec4(col*a,a);return;
  }
  if(k==33){
    /* park pond / lake: natural water depth & shoreline variation from above */
    float lod=1.-smoothstep(.8,1.7,pc);
    if(lod<.02)discard;
    vec2 d=(vUV-.5)*2.;
    float warp=(vn(vUV*5.+pOff)-.5)*.28;
    float r=length(d)+warp;
    vec3 col;
    if(uViewMode>.5){
      col=vec3(.64,.82,.91);
    }else{
      float rip=vn(vUV*vec2(26.,21.)+pOff);
      float bank=smoothstep(.76,1.04,r);
      col=mix(vec3(.12,.27,.33),vec3(.19,.36,.38),rip*.65);
      col=mix(col,vec3(.36,.37,.28),bank*.55);
    }
    o=vec4(col*lod,lod);return;
  }
  if(k==34){
    /* park walkway / crushed gravel trail */
    float lod=1.-smoothstep(.45,.95,pc);
    if(lod<.02)discard;
    vec3 col=uViewMode>.5?vec3(.93,.91,.86):vec3(.65,.61,.54)*(.93+.12*vn(vUV*vec2(28.,28.)+pOff));
    o=vec4(col*lod,lod);return;
  }
  if(k==35){
    /* sports field: realistic top-down mowed grass pitch with subtle wear & fine chalk lines */
    float lod=1.-smoothstep(.55,1.2,pc);
    if(lod<.02)discard;
    if(uViewMode>.5){vec3 col=vec3(.68,.86,.60);o=vec4(col*lod,lod);return;}
    float ax=pSeed>.5?vUV.x:vUV.y;
    float st=step(.5,fract(ax*(8.+floor(pS2*4.))));
    float wear=smoothstep(.25,0.,length(vUV-.5))*.18;
    vec3 col=mix(vec3(.21,.44,.19),vec3(.25,.49,.21),st);
    col=mix(col,vec3(.34,.42,.24),wear*(.5+.5*vn(vUV*14.+pOff)));
    if(pc<.14){
      float edge=max(1.-smoothstep(.015,.035,min(vUV.x,1.-vUV.x)),1.-smoothstep(.015,.035,min(vUV.y,1.-vUV.y)));
      float mid=1.-smoothstep(.01,.022,abs(vUV.x-.5));
      float line=max(edge,mid)*(1.-smoothstep(.06,.14,pc));
      col=mix(col,vec3(.86,.86,.82),line*.48);
    }
    o=vec4(col*lod,lod);return;
  }
  if(k==36){
    /* woodland / nature reserve canopy: multi-scale randomized tree crowns */
    float lod=1.-smoothstep(1.2,2.6,pc);
    if(lod<.02)discard;
    if(uViewMode>.5){vec3 col=vec3(.68,.84,.62);o=vec4(col*lod,lod);return;}
    float c1=vn(vUV*vec2(24.,21.)+pOff);
    float c2=vn(vUV*vec2(56.,49.)+pOff*1.9);
    vec3 col=mix(vec3(.13,.24,.11),vec3(.23,.36,.16),c1*.62+c2*.38);
    o=vec4(col*lod,lod);return;
  }
  if(k==37){
    /* botanical garden: realistic top-down landscaped beds, hedges & paths */
    float lod=1.-smoothstep(.7,1.5,pc);
    if(lod<.02)discard;
    if(uViewMode>.5){vec3 col=vec3(.78,.90,.72);o=vec4(col*lod,lod);return;}
    float n1=vn(vUV*12.+pOff),n2=vn(vUV*32.+pOff*1.5);
    vec2 g=abs(fract(vUV*(3.+floor(pSeed*2.)))-.5);
    float bed=step(.16,g.x)*step(.16,g.y);
    vec3 lawn=vec3(.22,.39,.18)*(.92+.16*n1);
    vec3 shrub=mix(vec3(.18,.31,.15),vec3(.38,.36,.24),smoothstep(.45,.82,n2));
    vec3 col=mix(lawn,shrub,bed*.52);
    o=vec4(col*lod,lod);return;
  }
  if(k==38){
    /* Courtyard block / perimeter apartment with randomized courtyard garden or paved court */
    float lod=1.-smoothstep(.22,.50,pc);
    if(lod<.02)discard;
    float m=.20+.08*pS2;
    float inX=step(m,vUV.x)*step(vUV.x,1.-m);
    float inY=step(m,vUV.y)*step(vUV.y,1.-m);
    float court=inX*inY;
    if(uViewMode>.5){
      vec3 col=mix(vec3(.86,.84,.80),vec3(.76,.88,.68),court);
      o=vec4(col*lod,lod);return;
    }
    vec3 roof=vCol.rgb*(.90+.14*h21(ivec2(floor(vUV*6.))+ivec2(int(pSeed*19.),3)));
    float rim=1.-smoothstep(0.,.07,min(min(vUV.x,1.-vUV.x),min(vUV.y,1.-vUV.y)));
    roof*=1.-.14*rim;
    vec3 garden=pSeed>.35?vec3(.22,.37,.18)*(.9+.18*vn(vUV*vec2(22.,18.)+pOff)):vec3(.52,.50,.46)*(.94+.10*vn(vUV*16.+pOff));
    vec3 col=mix(roof,garden,court);
    float a=vCol.a*lod;o=vec4(col*a,a);return;
  }
  if(k==39){
    /* Civic Hall / Museum / Courthouse: stepped classical stone/copper roof */
    float lod=1.-smoothstep(.35,.78,pc);
    if(lod<.02)discard;
    if(uViewMode>.5){vec3 col=vec3(.88,.86,.82);o=vec4(col*lod,lod);return;}
    vec3 col=vCol.rgb*(.94+.10*pS2);
    float step1=step(.14,vUV.x)*step(vUV.x,.86)*step(.14,vUV.y)*step(vUV.y,.86);
    col=mix(col*.92,col*1.04,step1);
    float dr=length((vUV-.5)*vec2(1.,1.1));
    float dome=1.-smoothstep(.14+.05*pSeed,.18+.05*pSeed,dr);
    vec3 domeCol=pS2>.5?vec3(.42,.54,.50):vec3(.54,.52,.48);
    col=mix(col,domeCol*(1.08-.35*dr),dome);
    float a=vCol.a*lod;o=vec4(col*a,a);return;
  }
  if(k==56){
    /* Hospital / Medical Center: realistic multi-unit flat roof, mechanicals & muted helipad */
    float lod=1.-smoothstep(.32,.72,pc);
    if(lod<.02)discard;
    if(uViewMode>.5){vec3 col=vec3(.92,.88,.88);o=vec4(col*lod,lod);return;}
    vec3 col=vCol.rgb*(.94+.10*vn(vUV*10.+pOff));
    float rim=1.-smoothstep(0.,.07,min(min(vUV.x,1.-vUV.x),min(vUV.y,1.-vUV.y)));
    col*=1.-.12*rim;
    float mech=step(.18,vUV.x)*step(vUV.x,.42)*step(.28,vUV.y)*step(vUV.y,.72);
    col=mix(col,col*.82,mech*.5);
    vec2 hd=(vUV-vec2(.68+.06*pSeed,.5))*vec2(4.6,4.6);
    float hr=length(hd);
    float pad=1.-smoothstep(.85,1.,hr);
    float ring=smoothstep(.68,.76,hr)*(1.-smoothstep(.82,.88,hr));
    col=mix(col,vec3(.34,.36,.38),pad*.82);
    col=mix(col,vec3(.78,.78,.74),ring*(1.-smoothstep(.06,.16,pc))*.55);
    float a=vCol.a*lod;o=vec4(col*a,a);return;
  }
  if(k==57){
    /* School / University Campus: brick/stone wings around landscaped quad */
    float lod=1.-smoothstep(.26,.60,pc);
    if(lod<.02)discard;
    float qx0=.28+.08*pSeed,qx1=1.-qx0;
    float quad=step(qx0,vUV.x)*step(vUV.x,qx1)*step(.32,vUV.y)*step(vUV.y,.88);
    if(uViewMode>.5){vec3 col=mix(vec3(.88,.85,.80),vec3(.78,.88,.70),quad);o=vec4(col*lod,lod);return;}
    vec3 col=vCol.rgb*(.93+.10*step(.5,fract(vUV.x*6.+pS2)));
    vec3 qLawn=vec3(.26,.41,.20)*(.92+.16*vn(vUV*18.+pOff));
    col=mix(col,qLawn,quad);
    float a=vCol.a*lod;o=vec4(col*a,a);return;
  }
  if(k==58){
    /* Cathedral / Church: realistic slate/stone nave roof with subtle transept & spire */
    float lod=1.-smoothstep(.24,.56,pc);
    if(lod<.02)discard;
    float nave=step(.28,vUV.y)*step(vUV.y,.72);
    float trans=step(.36,vUV.x)*step(vUV.x,.64);
    if(max(nave,trans)<.5)discard;
    if(uViewMode>.5){vec3 col=vec3(.86,.83,.78);o=vec4(col*lod,lod);return;}
    float ridge=1.-smoothstep(0.,.06,min(abs(vUV.y-.5),abs(vUV.x-.5)));
    vec3 col=vCol.rgb*(.90+.14*ridge)*(.94+.10*pS2);
    float spire=1.-smoothstep(.05,.10,length(vUV-vec2(.26+.06*pSeed,.5)));
    col=mix(col,vec3(.36,.44,.42),spire);
    float a=vCol.a*lod;o=vec4(col*a,a);return;
  }
  if(k==59){
    /* Hotel / Resort Tower: concrete/stone roof terrace with pool */
    float lod=1.-smoothstep(.32,.72,pc);
    if(lod<.02)discard;
    if(uViewMode>.5){vec3 col=vec3(.84,.84,.88);o=vec4(col*lod,lod);return;}
    vec3 col=vCol.rgb*(.94+.10*pSeed);
    float deck=step(.24,vUV.x)*step(vUV.x,.76)*step(.24,vUV.y)*step(vUV.y,.76);
    float pool=step(.36,vUV.x)*step(vUV.x,.64)*step(.38,vUV.y)*step(vUV.y,.62);
    col=mix(col,vec3(.66,.63,.58),deck*.65);
    col=mix(col,vec3(.20,.50,.64),pool);
    float a=vCol.a*lod;o=vec4(col*a,a);return;
  }
  if(k==60){
    /* Sawtooth Factory / Manufacturing Plant (randomized bay count & roof weathering) */
    float lod=1.-smoothstep(.30,.68,pc);
    if(lod<.02)discard;
    if(uViewMode>.5){vec3 col=vec3(.82,.81,.80);o=vec4(col*lod,lod);return;}
    float bays=5.+floor(pSeed*4.);
    float saw=fract(vUV.x*bays+pS2);
    float shade=saw<.72?(.88+.18*saw):.60;
    vec3 col=vCol.rgb*shade*(.94+.10*vn(vUV*12.+pOff));
    float sky=step(.74,saw)*(1.-smoothstep(.10,.30,pc));
    col=mix(col,vec3(.50,.60,.66),sky*.5);
    float a=vCol.a*lod;o=vec4(col*a,a);return;
  }
  if(k==61){
    /* Power Plant / Utility Substation */
    float lod=1.-smoothstep(.32,.70,pc);
    if(lod<.02)discard;
    if(uViewMode>.5){vec3 col=vec3(.80,.80,.82);o=vec4(col*lod,lod);return;}
    vec3 col=vCol.rgb*(.94+.10*vn(vUV*10.+pOff));
    float bay=step(.76,fract(vUV.x*(4.+floor(pSeed*3.))))*(1.-smoothstep(.10,.28,pc));
    col*=1.-.18*bay;
    float cool=1.-smoothstep(.11,.15,length(vUV-vec2(.72+.08*pS2,.5)));
    col=mix(col,vec3(.30,.32,.34),cool*.85);
    float a=vCol.a*lod;o=vec4(col*a,a);return;
  }
  if(k==62){
    /* Multi-Story Parking Garage: weathered concrete deck + faint stall lines */
    float lod=1.-smoothstep(.26,.58,pc);
    if(lod<.02)discard;
    if(uViewMode>.5){vec3 col=vec3(.86,.86,.85);o=vec4(col*lod,lod);return;}
    vec3 col=vec3(.54,.54,.52)*(.93+.12*vn(vUV*12.+pOff));
    float rim=1.-smoothstep(0.,.07,min(min(vUV.x,1.-vUV.x),min(vUV.y,1.-vUV.y)));
    col*=1.-.18*rim;
    if(pc<.14){
      float sx=step(.86,fract(vUV.x*14.));
      float sy=step(.20,fract(vUV.y*4.))*step(fract(vUV.y*4.),.80);
      col=mix(col,vec3(.78,.78,.76),sx*sy*.42*(1.-smoothstep(.06,.14,pc)));
    }
    float a=vCol.a*lod;o=vec4(col*a,a);return;
  }
  if(k==63){
    /* Supermarket / Big-Box Retail: realistic gravel/TPO roof with HVAC rows */
    float lod=1.-smoothstep(.28,.62,pc);
    if(lod<.02)discard;
    if(uViewMode>.5){vec3 col=vec3(.90,.86,.82);o=vec4(col*lod,lod);return;}
    vec3 col=vCol.rgb*(.94+.10*vn(vUV*12.+pOff));
    float hvac=step(.72,fract(vUV.x*(5.+floor(pSeed*3.))+pS2))*step(.72,fract(vUV.y*4.))*(1.-smoothstep(.08,.22,pc));
    col=mix(col,col*.72,hvac*.65);
    float rim=1.-smoothstep(0.,.06,min(min(vUV.x,1.-vUV.x),min(vUV.y,1.-vUV.y)));
    col*=1.-.12*rim;
    float a=vCol.a*lod;o=vec4(col*a,a);return;
  }
  if(k==64){
    /* Rowhouse / Townhouse / Brownstone strip */
    float lod=1.-smoothstep(.24,.55,pc);
    if(lod<.02)discard;
    if(uViewMode>.5){vec3 col=vec3(.87,.84,.80);o=vec4(col*lod,lod);return;}
    float nU=3.+floor(pSeed*3.);
    float unit=floor(vUV.x*nU);
    float tint=.86+.24*h21(ivec2(int(unit)+int(pS2*17.),7));
    float wall=step(.90,fract(vUV.x*nU))*(1.-smoothstep(.06,.14,pc));
    vec3 col=vCol.rgb*tint*(1.-.22*wall);
    float a=vCol.a*lod;o=vec4(col*a,a);return;
  }
  if(k==65){
    /* Modern Glass / Stepped Office Building */
    float lod=1.-smoothstep(.30,.68,pc);
    if(lod<.02)discard;
    if(uViewMode>.5){vec3 col=vec3(.80,.84,.88);o=vec4(col*lod,lod);return;}
    float diag=step(.85,fract((vUV.x+vUV.y)*(5.+floor(pSeed*3.))))*(1.-smoothstep(.10,.28,pc));
    vec3 col=mix(vCol.rgb,vec3(.52,.66,.74),diag*.32);
    float core=step(.22,vUV.x)*step(vUV.x,.78)*step(.22,vUV.y)*step(vUV.y,.78);
    col=mix(col,col*.86,core*.45);
    float a=vCol.a*lod;o=vec4(col*a,a);return;
  }
  if(k==66){
    /* Fire / Police / Emergency Station: tar/gravel roof + bay skylights & muted brick parapet */
    float lod=1.-smoothstep(.20,.48,pc);
    if(lod<.02)discard;
    if(uViewMode>.5){vec3 col=vec3(.92,.82,.80);o=vec4(col*lod,lod);return;}
    vec3 col=vCol.rgb*(.93+.10*vn(vUV*14.+pOff));
    float front=step(vUV.y,.16);
    col=mix(col,vec3(.56,.34,.28),front*.55);
    float bay=step(.78,fract(vUV.x*4.+pS2))*step(.35,vUV.y)*(1.-smoothstep(.08,.20,pc));
    col*=1.-.14*bay;
    float a=vCol.a*lod;o=vec4(col*a,a);return;
  }
  if(k==67){
    /* Conservatory / Greenhouse: realistic glass roof panes */
    float lod=1.-smoothstep(.24,.54,pc);
    if(lod<.02)discard;
    if(uViewMode>.5){vec3 col=vec3(.82,.92,.88);o=vec4(col*lod,lod);return;}
    float rib=max(step(.88,fract(vUV.x*(8.+floor(pSeed*4.)))),step(.88,fract(vUV.y*5.)))*(1.-smoothstep(.08,.22,pc));
    vec3 col=mix(vec3(.54,.70,.68),vec3(.80,.86,.86),rib*.55)*(.94+.10*vn(vUV*14.+pOff));
    float a=vCol.a*lod*.92;o=vec4(col*a,a);return;
  }
  /* building shadow (1) or mid-rise apartment/office building (2) */
  float lod=1.-smoothstep(.28,.65,pc);
  if(lod<.02)discard;
  if(k==1){
    if(uViewMode>.5&&uViewMode<1.5||uViewMode>2.5)discard;
    float a=vCol.a*lod*.42;
    o=vec4(0.,0.,0.,a);
    return;
  }
  vec3 col=uViewMode>.5?vec3(.85,.83,.79):vCol.rgb*(.94+.10*vn(vUV*10.+pOff));
  if(uViewMode<=.5){
    float rim=1.-smoothstep(0.,.09,min(min(vUV.x,1.-vUV.x),min(vUV.y,1.-vUV.y)));
    float hx=.25+.35*pSeed,hy=.25+.35*pS2;
    float hvac=step(hx,vUV.x)*step(vUV.x,hx+.22)*step(hy,vUV.y)*step(vUV.y,hy+.22)*(1.-smoothstep(.06,.12,pc));
    col=mix(col,col*.82,hvac*.55);
    col*=1.-.14*rim;
  }
  float a=vCol.a*lod;
  o=vec4(col*a,a);
}`;

    /* the four pass programs (see PASS in FS_TERRAIN) */
    const TERRAIN_PASSES = [1, 2, 3, 4].map(n => FS_TERRAIN.replace('#version 300 es\n', '#version 300 es\n#define PASS ' + n + '\n'));

    return { GEO_GLSL, GLSL_COMMON, VS_FULL, FS_TERRAIN, TERRAIN_PASSES, VS_RIVER, FS_RIVER, VS_ROAD, FS_ROAD, VS_POLY, FS_POLY, VS_FIELD, FS_FIELD };
  }

  global.VMShaders = { build, ...build(121, 679) };
})(window);
