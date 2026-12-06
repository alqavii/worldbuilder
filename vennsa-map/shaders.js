/* WebGL2 shaders for Vennsa Map Editor:
   - Vector-SDF coastline, continuous Mapgen4 elevation/moisture/variance fields
   - Multi-tap biome ecotone blending + intra-biome variance
   - Multi-style procedural cities (Grid, European, Asian, Coastal, Industrial)
   - Dual-mode (Satellite + Standard Map / Hybrid / Topo / Political) Terrain, Rivers, Roads, Buildings & Parks */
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
uniform vec2 uRes;uniform vec3 uView;uniform float uScale;uniform vec2 uMap;uniform sampler2D uSdf;
${GEO_GLSL}
float geoMask(vec2 p){if(p.x<0.||p.y<0.||p.x>uMap.x||p.y>uMap.y)return 0.;bool h=p.x<${HX}.&&p.y>=${HY}.;return (uGeo.y>.5)==h?1.:0.;}
uint hsh(uvec2 q){q*=uvec2(1597334673u,3812015801u);uint n=(q.x^q.y)*1597334673u;return n^(n>>16u);}
float h21(ivec2 i){return float(hsh(uvec2(i)))*2.3283064e-10;}
float vn(vec2 p){vec2 i=floor(p),f=p-i,u=f*f*(3.-2.*f);ivec2 I=ivec2(i);return mix(mix(h21(I),h21(I+ivec2(1,0)),u.x),mix(h21(I+ivec2(0,1)),h21(I+ivec2(1,1)),u.x),u.y);}
float fbm(vec2 p,float px,int oc){float a=.5,s=0.,t=0.,f=1.;for(int i=0;i<12;i++){if(i>=oc)break;float w=1.-smoothstep(.45,1.,px*f);s+=a*(w>0.?mix(.5,vn(p*f+vec2(float(i)*17.31,float(i)*-9.17)),w):.5);t+=a;a*=.5;f*=2.03;}return s/t;}
float rfbm(vec2 p,float px,int oc){float a=.5,s=0.,t=0.,f=1.,g=1.;for(int i=0;i<12;i++){if(i>=oc)break;float w=1.-smoothstep(.45,1.,px*f);float n=.3;if(w>0.){n=1.-abs(2.*vn(p*f+vec2(float(i)*5.7,float(i)*13.1))-1.);n*=n;n=mix(.3,n,w);}s+=a*n*g;g=clamp(n*1.8,0.,1.);t+=a;a*=.5;f*=2.07;}return s/t;}
const mat2 ROT=mat2(.8,-.6,.6,.8);
vec2 g2(ivec2 i){float a=h21(i)*6.2831853;return vec2(cos(a),sin(a));}
float gn(vec2 p){vec2 i=floor(p),f=p-i,u=f*f*f*(f*(f*6.-15.)+10.);ivec2 I=ivec2(i);
  return mix(mix(dot(g2(I),f),dot(g2(I+ivec2(1,0)),f-vec2(1,0)),u.x),mix(dot(g2(I+ivec2(0,1)),f-vec2(0,1)),dot(g2(I+ivec2(1,1)),f-vec2(1,1)),u.x),u.y);}
float gfbm(vec2 p,float px,int oc){float a=.5,s=0.,t=0.,f=1.;vec2 q=p;for(int i=0;i<12;i++){if(i>=oc)break;float w=1.-smoothstep(.45,1.,px*f);if(w>0.)s+=a*w*gn(q);t+=a;a*=.5;f*=2.;q=ROT*q*2.+vec2(3.1,-1.7);}return s/t;}
float ridge(vec2 p,float px,int oc){float a=.5,s=0.,t=0.,f=1.,g=1.;vec2 q=p;for(int i=0;i<12;i++){if(i>=oc)break;float w=1.-smoothstep(.45,1.,px*f),n=.4;if(w>0.){n=clamp(1.-abs(gn(q))*1.6,0.,1.);n*=n;n=mix(.4,n,w);}s+=a*n*g;g=clamp(n*1.8,0.,1.);t+=a;a*=.5;f*=2.;q=ROT*q*2.+vec2(5.3,1.1);}return s/t;}
float sdfAt(vec2 p){return texture(uSdf,p/uMap).r;}
float landS(vec2 p,float pc,float rough){return sdfAt(p)+(fbm(p*1.4,pc*1.4,8)-.5)*rough;}
const vec3 SHELF=vec3(34,118,120)/255.,MIDW=vec3(17,58,86)/255.,DEEPA=vec3(13,19,40)/255.,DEEPB=vec3(25,29,51)/255.,SURF=vec3(150,176,172)/255.;
`;

    const FS_TERRAIN = GLSL_COMMON + `
uniform usampler2D uTerr,uProv;
uniform sampler2D uRelA,uRelB,uPal,uBlend,uEnv,uEnv2;
uniform vec4 uFlags,uSun,uStyle;
uniform ivec2 uMapI;
uniform float uBorderPx,uShowBlend,uViewMode;
out vec4 o;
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
  float c=texture(uEnv,uv).r*.4+(texture(uEnv,uv+vec2(px.x,0.)).r+texture(uEnv,uv-vec2(px.x,0.)).r+texture(uEnv,uv+vec2(0.,px.y)).r+texture(uEnv,uv-vec2(0.,px.y)).r)*.15;
  return (c*255.-128.)/127.;
}

vec2 Hgt(vec2 p,float pc){
  vec2 uv=p/uMap;
  vec4 a=texture(uRelA,uv);
  vec2 vb=texture(uRelB,uv).rg;
  float V=vb.x,envE=envElev(p);
  float h=(a.b-.5)*6.+envE*2.2+gfbm(p*.8,pc*.8,6)*.10,rm=0.;
  if(a.r>.004||envE>.12){
    rm=ridge(p/19.,pc/19.,7);
    h+=a.r*(6.*rm+gfbm(p*.5,pc*.5,6)*.7)+max(0.,envE-.15)*2.4*rm;
  }
  if(a.g>.004)h+=a.g*(3.2*gfbm(p/7.,pc/7.,7)+.6*gfbm(p/2.2+7.,pc/2.2,5));
  if(a.a>.004){
    float fd=1.-smoothstep(.25,.7,pc);
    if(fd>0.){vec2 q=p*.8+vec2(fbm(p*.12,pc*.12,4)*4.,fbm(p*.12+9.,pc*.12,4)*2.);float d=1.-abs(2.*fract(dot(q,vec2(.94,.34)))-1.);h+=a.a*.3*d*d*fd;}
    vec2 q2=p/4.+vec2(gfbm(p/12.,pc/12.,4)*3.,0.);float d2=1.-abs(2.*fract(dot(q2,vec2(.9,.43)))-1.);h+=a.a*.9*d2*d2*(1.-smoothstep(1.2,3.,pc));
  }
  if(V>.004){float hv=2.+12.*vb.y;h+=hv*pow(V,1.4)-hv*.22*smoothstep(.86,.97,V)+V*(1.-V)*1.6*ridge(p/2.5,pc/2.5,5);}
  return vec2(h*uSun.w,rm);
}

const vec3 RF[7]=vec3[7](vec3(.56,.56,.55),vec3(.74,.73,.7),vec3(.3,.31,.33),vec3(.66,.6,.5),vec3(.52,.36,.3),vec3(.84,.84,.82),vec3(.36,.41,.46));
const vec3 RFEU[5]=vec3[5](vec3(.66,.35,.26),vec3(.59,.32,.24),vec3(.42,.43,.46),vec3(.72,.58,.46),vec3(.51,.36,.29));
const float SD[6]=float[6](3.,7.,14.,28.,55.,110.);

vec3 roofCol(float hh,float D,int cstyle){
  if(cstyle==2){return RFEU[int(hh*5.)%5]*(.88+.2*fract(hh*31.));}
  if(cstyle==3){return mix(vec3(.68,.7,.72),vec3(.42,.45,.48),hh)*(.92+.14*fract(hh*29.));}
  if(cstyle==4){return mix(vec3(.72,.52,.42),vec3(.82,.81,.78),step(.55,hh))*(.9+.16*fract(hh*23.));}
  if(cstyle==5){return mix(vec3(.58,.6,.62),vec3(.76,.76,.74),step(.45,hh));}
  int ri=int(hh*7.);if(D>.6)ri=hh<.32?0:hh<.52?2:hh<.66?1:hh<.8?6:hh<.9?5:3;
  return RF[ri]*(.88+.16*fract(hh*37.));
}

vec4 bldAt(vec2 q,float D,float pitch,float sw){
  vec2 bi=floor(q/pitch),bl=q-bi*pitch;
  if(min(bl.x,bl.y)<sw)return vec4(0.,0.,0.,-1.);
  vec2 inner=bl-sw;float L=pitch-sw;
  float nl=max(1.,floor(mix(6.5,1.3,D)+h21(ivec2(bi)+ivec2(3,8))*1.2));
  float ny=max(1.,floor(nl*mix(.45,.8,D)+.5));
  vec2 ls=vec2(L/nl,L/ny),li=floor(inner/ls),lp=inner-li*ls;
  ivec2 id=ivec2(bi*8.+li);float hh=h21(id+ivec2(13,71)),mn=min(ls.x,ls.y);
  float mar=mn*mix(.2,.03,D)*(.7+.6*h21(id+ivec2(5,9))),fy=mix(mn*.18,0.,D);
  if(h21(id+ivec2(31,2))<mix(.08,.06,D))return vec4(0.,0.,hh,2.);
  if(lp.x<mar||lp.x>ls.x-mar||lp.y<mar+fy||lp.y>ls.y-mar)return vec4(0.,0.,hh,0.);
  return vec4(1.,6.+hh*3.+D*D*pow(hh,2.6)*190.,hh,1.);
}

vec2 crowns(vec2 P,float dens,float pxm){
  vec2 gi=floor(P/9.);float m=0.,s=1.;
  for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){
    vec2 cc=gi+vec2(i,j);ivec2 ic=ivec2(cc);
    if(h21(ic+ivec2(77,19))>dens)continue;
    vec2 ctr=(cc+.15+.7*vec2(h21(ic+ivec2(3,5)),h21(ic+ivec2(9,1))))*9.;
    float r=2.6+3.8*h21(ic+ivec2(2,2)),d=length(P-ctr),a=1.-smoothstep(r-pxm,r+pxm,d);
    if(a>m){m=a;s=.94+.16*clamp(dot((ctr-P)/r,vec2(.7,.7)),-1.,1.);}
  }
  return vec2(m,s);
}

vec3 core(vec2 p,float pc,float D,int cstyle){
  vec2 P=p*713.;float pxm=pc*713.;
  float ang=floor(vn(p/7.+2.)*5.)*.33+.15;
  mat2 R=mat2(cos(ang),sin(ang),-sin(ang),cos(ang));
  float warpAmt=cstyle==2?mix(240.,45.,D):cstyle==5?12.:mix(170.,8.,D);
  vec2 q=R*P+vec2(gfbm(p*.9,pc*.9,3),gfbm(p*.9+5.,pc*.9,3))*warpAmt;
  float pitch=cstyle==2?mix(130.,85.,D):cstyle==5?195.:mix(165.,110.,D);
  float sw=cstyle==2?mix(9.,13.,D):mix(11.,20.,D);
  float trF=mix(.42,.05,D)*(.55+.9*vn(p*2.+3.)),bsz=mix(16.,60.,D),fp=mix(.42,.8,D);
  vec3 street=mix(vec3(.5,.5,.49),vec3(.3,.3,.31),D),ground=mix(vec3(.31,.38,.22),vec3(.46,.45,.43),smoothstep(.35,.8,D)),tree=vec3(.14,.21,.1);
  vec3 roofAvg=cstyle==2?vec3(.59,.39,.31):mix(vec3(.56,.51,.46),vec3(.49,.49,.5),D);
  vec3 blockAvg=mix(mix(ground,roofAvg*mix(1.,.66,D*D),fp),tree,trF*.75);
  vec3 avg=mix(blockAvg,street,2.*sw/pitch)*(.9+.12*vn(p*3.1)+.08*vn(p*.8+7.));
  float wB=1.-smoothstep(pitch*.1,pitch*.35,pxm),wLot=1.-smoothstep(bsz*.22,bsz*.7,pxm),wL=1.-smoothstep(bsz*.07,bsz*.22,pxm);
  vec2 bi=floor(q/pitch),bl=q-bi*pitch;vec3 c=avg;
  if(wB>0.){
    float wq=max(sw,pxm),st=(1.-smoothstep(wq-pxm*.5,wq+pxm*.5,min(bl.x,bl.y)))*min(1.,sw/pxm);
    vec3 blk=blockAvg*(.84+.3*h21(ivec2(bi)+ivec2(41,7)));vec3 cb=blk;
    if(wLot>0.){
      vec4 b=bldAt(q,D,pitch,sw);
      vec3 lt=b.w>1.5?mix(vec3(.6,.59,.56),ground,1.-D):mix(ground,roofCol(b.z,D,cstyle)*(1.-.3*D*b.z),fp);
      lt=mix(lt,tree,clamp(trF*(.3+1.1*fract(b.z*53.)),0.,.9)*.8);cb=mix(cb,lt,wLot);
    }
    cb=mix(cb,street,st);
    if(wL>0.){
      vec4 b=bldAt(q,D,pitch,sw);vec3 lc;
      if(b.x>.5){lc=roofCol(b.z,D,cstyle);lc*=1.-.12*step(.82,h21(ivec2(floor(q/7.))+ivec2(int(b.z*50.),3)))*step(.3,D);}
      else{lc=b.w>1.5?mix(vec3(.6,.59,.56),ground,1.-D):ground;lc=mix(lc,street,st);}
      float hHere=b.x>.5?b.y:0.,sh=0.;vec2 Ld=R*normalize(-uSun.xy-vec2(1e-4));
      for(int i=0;i<6;i++){float dd=SD[i];if(dd>20.+D*120.)break;vec4 o=bldAt(q+Ld*dd,D,pitch,sw);if(o.x>.5&&o.y-hHere>dd){sh=1.;break;}}
      vec2 tc=crowns(P,b.x>.5?0.:trF,pxm);lc=mix(lc,tree*tc.y*(.9+.2*vn(P*.3)),tc.x*.95);
      lc*=1.-.48*sh;cb=mix(cb,lc,wL);
    }
    c=mix(avg,cb,wB);
  }
  if(pxm<pitch*2.4){vec2 am=mod(bi,7.);float aw=max(sw*1.8,pxm*.6),dl=min(am.x==0.?bl.x:1e5,am.y==0.?bl.y:1e5),a=(1.-smoothstep(aw-pxm*.5,aw+pxm*.5,dl))*min(1.,sw*1.8/pxm)*(1.-smoothstep(pitch*1.2,pitch*2.4,pxm));
    c=mix(c,mix(street,vec3(.55,.55,.53),.45),a*.65);}
  float park=1.-smoothstep(.112,.122,vn(p*2.6+9.));
  if(park>0.){vec3 pk=vec3(.29,.38,.21)*(.9+.14*vn(p*90.));if(wL>0.){vec2 tc=crowns(P,.3,pxm);pk=mix(pk,tree*tc.y,tc.x*.92*wL);}else pk=mix(pk,tree,.25);c=mix(c,pk,park*.96);}
  return c;
}

vec2 SPITCH=vec2(232.,88.);const float SSW=12.;
vec3 sroof(float h,float era){if(era>.55){return h<.4?vec3(.62,.55,.46):h<.7?vec3(.53,.53,.53):h<.9?vec3(.69,.67,.63):vec3(.5,.44,.38);}
  return h<.2?vec3(.55,.37,.31):h<.42?vec3(.34,.34,.36):h<.6?vec3(.46,.39,.33):h<.8?vec3(.64,.64,.62):vec3(.42,.45,.44);}
float sAx(float t,float P,float w){return t<w?-min(t,w-t):min(t-w,P-t);}
float boxD(vec2 p,vec2 c,vec2 hs){vec2 d=abs(p-c)-hs;return max(d.x,d.y);}
float cv(float d,float pxm){return 1.-smoothstep(-pxm*.5-.05,pxm*.5+.05,d);}
struct Lot{vec2 bi;float lx,ly,lw,row,h,h2,sd,empty;};
Lot lotOf(vec2 q,float vac){Lot L;vec2 bi=floor(q/SPITCH),bl=q-bi*SPITCH;L.bi=bi;L.sd=min(sAx(bl.x,SPITCH.x,SSW),sAx(bl.y,SPITCH.y,SSW));
  vec2 g=max(bl-SSW,0.),LL=SPITCH-SSW;L.row=g.y<LL.y*.5?0.:1.;L.ly=L.row<.5?g.y:LL.y-g.y;float n=max(1.,floor(LL.x/mix(17.,25.,h21(ivec2(bi)+ivec2(8,8)))));L.lw=LL.x/n;float li=floor(g.x/L.lw);L.lx=g.x-li*L.lw;
  ivec2 id=ivec2(bi)*ivec2(64,2)+ivec2(int(li),int(L.row));L.h=h21(id+ivec2(17,3));L.h2=h21(id+ivec2(5,29));L.empty=step(h21(id+ivec2(3,77)),vac);return L;}
float houseD(Lot L,out vec2 uv,out vec2 hs){float sm=mix(2.,3.6,L.h2),sb=mix(6.,9.5,L.h),hd=mix(11.,15.,L.h2);hs=vec2((L.lw-2.*sm)*.5,hd*.5);uv=vec2(L.lx-L.lw*.5,L.ly-(sb+hd*.5));
  return L.sd<0.||L.empty>.5?1e3:max(abs(uv.x)-hs.x,abs(uv.y)-hs.y);}
float roofCov(vec2 q,float vac,float pxm){Lot L=lotOf(q,vac);vec2 uv,hs;return cv(houseD(L,uv,hs),pxm);}

vec3 suburbDetail(vec2 ql,vec2 P,vec2 Ll,float vac,float pxm,float era,float can,vec3 lawn){
  vec3 tree=vec3(.13,.2,.1),asph=vec3(.41,.41,.4),side=vec3(.63,.62,.59);Lot L=lotOf(ql,vac);vec2 uv,hs;float dH=houseD(L,uv,hs);
  float stC=cv(L.sd,pxm),swk=cv(L.sd+1.7,pxm)*stC;vec3 g=mix(asph*(.95+.06*vn(P*.4)),side,cv(-L.sd-1.7,pxm)*stC);
  vec3 lw=lawn*(.86+.22*fract(L.h*17.));if(fract(L.h*23.)>.86)lw=mix(lw,vec3(.5,.47,.33),.6);
  float sm=mix(2.,3.6,L.h2),sb=mix(6.,9.5,L.h),hd=mix(11.,15.,L.h2),dx=L.h2<.5?sm+.5:L.lw-sm-5.5;
  vec3 yard=lw;float dv=cv(boxD(vec2(L.lx,L.ly),vec2(dx+2.5,sb*.5),vec2(2.5,sb*.5)),pxm)*(1.-L.empty);yard=mix(yard,vec3(.6,.59,.56),dv);
  float hp=h21(ivec2(L.bi*vec2(64.,2.))+ivec2(int(floor((ql.x-L.bi.x*SPITCH.x)/L.lw)),int(L.row))+ivec2(11,11));
  float pl=cv(boxD(vec2(L.lx,L.ly),vec2(L.lw*.5,sb+hd+5.8),vec2(4.,2.6)),pxm)*step(hp,.14)*(1.-L.empty);
  yard=mix(yard,mix(vec3(.82,.81,.78),vec3(.32,.72,.78),cv(boxD(vec2(L.lx,L.ly),vec2(L.lw*.5,sb+hd+5.8),vec2(3.3,1.9)),pxm)),pl);
  vec3 c=mix(yard,g,stC);
  float rc=cv(dH,pxm),sh=max(roofCov(ql+Ll*3.,vac,pxm),roofCov(ql+Ll*6.,vac,pxm)*.8);c*=1.-.38*sh*(1.-rc);
  float td=mix(can*.75,can*1.5,step(sb+hd,L.ly))*(1.-stC)+swk*can*1.6;vec2 tc=crowns(P,td,pxm);c=mix(c,tree*tc.y*(.88+.24*vn(P*.3)),tc.x*.95*(1.-rc*.85));
  vec2 nr=L.h<.45?vec2(0.,sign(uv.y)):(abs(uv.x)-(hs.x-hs.y)>abs(uv.y)?vec2(sign(uv.x),0.):vec2(0.,sign(uv.y)));
  float lit=.9+.24*dot(nr,vec2(Ll.x,L.row<.5?Ll.y:-Ll.y))*(1.-smoothstep(1.,3.,pxm));
  vec3 rf=sroof(L.h,era)*(.92+.12*fract(L.h*31.))*lit;rf*=1.-.15*(1.-smoothstep(.2,.2+pxm,-dH))*(1.-smoothstep(1.,3.,pxm));
  return mix(c,rf,rc);
}

vec3 strip(vec2 af,vec2 qd,float h,float pxm){
  vec2 b0=vec2(70.+h*50.,80.+fract(h*7.)*40.),b1=b0+vec2(95.+fract(h*13.)*80.,60.+fract(h*3.)*40.);
  float d=boxD(af,(b0+b1)*.5,(b1-b0)*.5),bc=cv(d,pxm);
  vec3 r=mix(vec3(.82,.82,.8),vec3(.68,.68,.66),fract(h*5.))*(1.-.14*(1.-smoothstep(.4,.4+pxm,-d))*(1.-smoothstep(1.,3.,pxm)));
  r*=1.-.1*step(.86,h21(ivec2(floor(af/6.))+ivec2(5,5)))*(1.-smoothstep(1.,3.,pxm));
  float pad=cv(boxD(af,vec2(b1.x+40.,b0.y-35.),vec2(18.,14.)),pxm)*step(.4,fract(h*29.));
  float sl=abs(fract(af.x/2.8)-.5)*2.8,ln=(1.-smoothstep(.1,.1+pxm,sl))*step(fract(af.y/17.),.62)*(1.-smoothstep(.6,2.,pxm));
  vec3 lot=mix(vec3(.41,.41,.42),vec3(.78,.78,.76),ln*.7);float sh=cv(boxD(af-qd*7.,(b0+b1)*.5,(b1-b0)*.5),pxm)*(1.-bc);lot*=1.-.4*sh;
  return mix(mix(lot,vec3(.74,.72,.68),pad),r,bc);
}

vec3 suburb(vec2 p,float pc,float D){
  vec2 P=p*713.;float pxm=pc*713.;
  float nbA=vn(p*.55+3.1),nbB=vn(p*.55+11.7),nbC=vn(p*1.3+5.5),era=nbB,can=clamp(mix(.05,.5,nbA)*(1.25-D),0.,.6),vac=1.-smoothstep(.12,.4,D)*.96;
  vec3 lawn=mix(vec3(.29,.36,.19),vec3(.42,.42,.27),smoothstep(.45,.95,nbC)),tree=vec3(.13,.2,.1);
  float ang=floor(vn(p/7.+2.)*5.)*.33+.15;mat2 R=mat2(cos(ang),sin(ang),-sin(ang),cos(ang));
  vec2 qa=R*P,q=qa+vec2(gfbm(p*.9,pc*.9,3),gfbm(p*.9+5.,pc*.9,3))*110.+vec2(gfbm(p*2.9+2.,pc*2.9,3),gfbm(p*2.9+7.,pc*2.9,3))*45.;
  ivec2 nid=ivec2(floor(qa/900.));bool sw=h21(nid+ivec2(7,7))>.5;
  SPITCH=vec2(mix(165.,310.,h21(nid+ivec2(2,9))),mix(80.,98.,h21(nid+ivec2(6,1))));
  vec2 ql=sw?q.yx:q,Lq=R*normalize(vec2(-1.,-1.)),Ll=sw?Lq.yx:Lq;
  float imp=.5*(1.-vac*.8);vec3 avg=mix(mix(lawn*vec3(1.04,1.,1.05),vec3(.5,.49,.46),imp),tree,can*.55)*(.93+.09*vn(p*3.1)+.05*vn(p*12.));
  float wD=1.-smoothstep(14.,36.,pxm);vec3 c=avg;
  if(wD>0.)c=mix(avg,suburbDetail(ql,P,Ll,vac,pxm,era,can,lawn),wD);
  vec2 fr=fract(qa/1600.+.5)-.5,af=abs(fr)*1600.,ai=floor(qa/1600.+.5),qd=sign(fr);float da=min(af.x,af.y);
  float hq=h21(ivec2(ai)*2+ivec2(qd.x>0.?1:0,qd.y>0.?1:0)+ivec2(21,4));
  if(hq<.3&&max(af.x,af.y)<300.&&D>.25&&pxm<600.){float m=1.-smoothstep(290.-pxm,300.+pxm,max(af.x,af.y));vec2 L2=normalize(vec2(-1.,-1.));vec2 lq=R*L2;vec2 qd2=vec2(-lq.x*qd.x,-lq.y*qd.y);c=mix(c,strip(af,qd2,hq*3.3,pxm),m*(1.-smoothstep(.3,.6,1.-step(22.,da))));}
  float aw=19.,ww=max(aw,pxm),aA=(1.-smoothstep(ww-pxm*.5,ww+pxm*.5,da))*min(1.,aw*3.5/pxm)*(1.-smoothstep(260.,600.,pxm))*smoothstep(.15,.3,D);
  vec3 art=vec3(.46,.46,.45)*(.96+.06*vn(P*.2));art=mix(art,vec3(.31,.4,.22),cv(da-1.8,pxm)*(1.-smoothstep(1.,3.,pxm)));
  art=mix(art,vec3(.8,.79,.75),cv(abs(da-8.)-.12,pxm)*(1.-smoothstep(.4,1.2,pxm))*.7);art=mix(art,vec3(.63,.62,.59),cv(abs(da-17.5)-1.5,pxm)*(1.-smoothstep(2.,5.,pxm)));
  return mix(c,art,aA*.95);
}

vec3 city(vec2 p,float pc,float D,vec3 tint,int cstyle){
  float wS=1.-smoothstep(.5,.78,D),n=vn(p*2.04+1.7),s=smoothstep(n-.07,n+.07,wS);
  if(cstyle==2||cstyle==3)s*=.45;
  vec3 c=vec3(0.);
  if(s>0.)c+=s*suburb(p,pc,D);
  if(s<1.)c+=(1.-s)*core(p,pc,D,cstyle);
  float park=1.-smoothstep(.112,.122,vn(p*2.6+9.));
  if(park>0.&&s>0.){float pxm=pc*713.;vec2 P=p*713.;vec3 pk=vec3(.29,.38,.21)*(.9+.14*vn(p*90.));float wL=1.-smoothstep(1.4,3.6,pxm);if(wL>0.){vec2 tc=crowns(P,.3,pxm);pk=mix(pk,vec3(.13,.2,.1)*tc.y,tc.x*.92*wL);}else pk=mix(pk,vec3(.13,.2,.1),.25);c=mix(c,pk,park*.96*s);}
  return c*tint;
}

vec3 surface(int kd,vec3 colA,vec3 colB,float varAmt,vec2 p,float pc,float h,float sl,float rm,float D,float moist,float envVar,int cstyle){
  float n1=fbm(p*1.6,pc*1.6,6),n2=vn(p/3.5),n3=vn(p/18.+5.),nMacro=fbm(p/14.+2.7,pc/14.,4);
  float vf=clamp(varAmt*(0.55*nMacro+0.45*n3+envVar*0.65-moist*0.25),0.,1.);
  vec3 b=mix(colA,colB,vf);
  vec3 c=b;float m=1.;
  switch(kd){
    case 1: case 19:{
      float dr=1.-abs(gfbm(p*.45,pc*.45,6)*2.6),lod=1.-smoothstep(.15,.5,pc),cl=smoothstep(.6,.72,fbm(p*2.2,pc*2.2,6))*(1.-smoothstep(.2,.6,pc)*.6);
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
    case 3:{float cn=fbm(p*4.5,pc*4.5,7);m=.82+.32*cn+.08*(n2-.5);if(n3<.3)m*=.93;break;}
    case 4:{float cn=fbm(p*5.5,pc*5.5,7);m=.74+.5*cn*cn+.06*(n2-.5);break;}
    case 5:{float wv=fbm(p*.9,pc*.9,7),wt=1.-smoothstep(.3,.36,wv);c=mix(b*(.84+.26*n1),vec3(36,50,54)/255.,wt);break;}
    case 6:m=.95+.08*n1+.05*(n2-.5);break;
    case 7:{float cl=smoothstep(.58,.7,fbm(p*2.,pc*2.,6));m=.9+.14*n2+.05*(n1-.5)-.15*cl;c=mix(c,c*vec3(1.2,1.16,1.02),smoothstep(.2,.6,sl)*.3);break;}
    case 8: case 16:{
      vec3 veg=vec3(.22,.27,.16);float rk=clamp(smoothstep(.55,1.4,sl)+smoothstep(.42,.62,rm),0.,1.);
      c=mix(veg,b,rk);m=.93+.1*n1;
      if(kd==16){float sn=smoothstep(.5,.62,rm+(n2-.5)*.12+(n1-.5)*.06)*(1.-smoothstep(1.3,2.2,sl));c=mix(c,vec3(.9,.92,.94),sn);}
      break;
    }
    case 9:m=.78+.3*fbm(vec2(p.x*.5,p.y*1.8),pc*1.8,7)+.08*n1;break;
    case 10:{m=.88+.2*n2;float sp=fbm(p*7.,pc*7.,6);m*=1.-.28*smoothstep(.62,.75,sp);break;}
    case 11: case 22: case 23:{
      vec3 df=kd==22?vec3(.44,.43,.41):kd==23?vec3(.38,.39,.31):vec3(.467,.447,.384);
      c=city(p,pc,max(D,kd==22?.6:kd==23?.3:.35),clamp(b/df,.5,2.),cstyle);
      break;
    }
    case 12:m=.93+.1*vn(vec2(p.x*.3,p.y*2.))+.04*n1;break;
    case 13:m=.9+.15*n3+.04*n1;break;
    case 15:m=.95+.06*n1;break;
    case 17:{c=b*(1.+.1*sin(h*5.+n2*2.));m=.92+.12*n1;break;}
    case 18:{c=b*(1.+.15*sin(h*8.+n2*3.));m=.88+.16*n1;c=mix(c,b*.75,smoothstep(.4,1.2,sl)*.3);break;}
    case 20:{float V=texture(uRelB,p/uMap).r;c=b*(.85+.25*n1);c=mix(c,b*vec3(1.25,1.12,1.),smoothstep(.2,.9,sl)*.25);c=mix(c,vec3(.5,.47,.42),smoothstep(.82,.88,V)*(1.-smoothstep(.9,.96,V))*.5);c=mix(c,vec3(.17,.15,.14),smoothstep(.93,.98,V)*.7);c=mix(c,vec3(.2,.26,.16),(1.-smoothstep(.05,.3,V))*.5);break;}
    case 21:{m=.95+.06*n1;c=mix(c,c*1.12,clamp(h*1.5,0.,1.)*.3);break;}
    case 24:{
      float cn=fbm(p*5.2,pc*5.2,7);m=.76+.36*cn+.08*(n2-.5);
      c=mix(c,c*vec3(1.1,1.15,1.18),smoothstep(.64,.82,n3)*.22);
      break;
    }
    case 25:{
      float td=fbm(p*2.4,pc*2.4,6);m=.84+.24*td+.06*(n1-.5);
      c=mix(c,vec3(.44,.43,.39),smoothstep(.35,1.0,sl)*.42);
      break;
    }
    case 26:{
      float dr=fbm(vec2(p.x*1.4,p.y*3.2),pc*2.5,5);m=.93+.10*dr+.04*(n1-.5);
      c=mix(c,vec3(.78,.84,.90),(1.-dr)*.18);
      break;
    }
    case 27:{
      float cr=rfbm(p*1.8,pc*1.8,5);m=.92+.12*cr;
      c=mix(c,vec3(.92,.97,1.),smoothstep(.55,.85,cr)*.38);
      break;
    }
    case 28:{
      float cn=fbm(p*4.2,pc*4.2,7);m=.80+.32*cn+.08*(n2-.5);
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
    case 11: case 22: case 23: return vec3(.89,.87,.84);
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

vec3 evalTerrain(int t,vec2 p,float pc,float h,float sl,float rm,float D,float moist,float envVar,int cstyle,out int kd){
  vec4 pl=texelFetch(uPal,ivec2(t,0),0);
  vec4 p2=texelFetch(uPal,ivec2(t,2),0);
  kd=int(pl.a*255.+.5);
  if(uViewMode>.5&&uViewMode<1.5)return mapTint(kd,pl.rgb);
  if(uViewMode>2.5&&uViewMode<3.5)return topoRamp(h);
  if(uViewMode>3.5)return vec3(.95,.94,.91);
  return surface(kd,pl.rgb,p2.rgb,p2.a,p,pc,h,sl,rm,D,moist,envVar,cstyle);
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

vec3 landCol(vec2 p,float pc,float s){
  vec3 c=uViewMode>.5&&uViewMode<1.5||uViewMode>2.5?vec3(.95,.94,.91):BLANK;
  vec2 uv=p/uMap;
  float bl=texture(uBlend,uv).r;
  vec3 env=(texture(uEnv,uv).rgb*255.-128.)/127.;
  vec2 env2=texture(uEnv2,uv).rg;
  float tempC=-25.+env2.r*65.,snowCov=env2.g;
  vec2 h0=Hgt(p,pc);
  float e=max(pc,.012);
  float hx=Hgt(p+vec2(e,0.),pc).x,hy=Hgt(p+vec2(0.,e),pc).x;
  vec2 g=vec2(hx-h0.x,hy-h0.x)/e;
  float sl=length(g);
  float D=texture(uRelB,uv).b;
  int cstyle=int(texture(uRelB,uv).a*255.+.5);

  if(uFlags.x>.5||uViewMode>2.5){
    vec2 w=vec2(fbm(p*.3,pc*.3,9),fbm(p*.3+vec2(31.7,-12.3),pc*.3,9))-.5;
    vec2 w2=bl>.01?vec2(gfbm(p*.9,pc*.9,8),gfbm(p*.9+vec2(8.,3.),pc*.9,8))*bl*9.:vec2(0.);
    vec2 pw=p+w*(2.4+bl*6.)+w2;
    float rad=max(.35,(.75+bl*6.5)*uStyle.x);
    int ids[5];float wts[5];
    ids[0]=vote(uTerr,pw);wts[0]=2.;
    ids[1]=vote(uTerr,pw+vec2(rad,0.));wts[1]=1.;
    ids[2]=vote(uTerr,pw+vec2(-rad,0.));wts[2]=1.;
    ids[3]=vote(uTerr,pw+vec2(0.,rad));wts[3]=1.;
    ids[4]=vote(uTerr,pw+vec2(0.,-rad));wts[4]=1.;
    int t1=0,t2=0;float w1=0.,w2v=0.;
    for(int i=0;i<5;i++){
      int id=ids[i];if(id<=0)continue;
      float tw=0.;for(int j=0;j<5;j++)if(ids[j]==id)tw+=wts[j];
      if(id==t1){w1=tw;}
      else if(tw>w1){t2=t1;w2v=w1;t1=id;w1=tw;}
      else if(id!=t1&&tw>w2v){t2=id;w2v=tw;}
    }
    if(t1>0||uViewMode>2.5){
      int kd1=14,kd2=14;
      vec3 c1=t1>0?evalTerrain(t1,p,pc,h0.x,sl,h0.y,D,env.g,env.b,cstyle,kd1):topoRamp(h0.x);
      float mixW=0.;
      if(t2>0&&t2!=t1&&(uViewMode<2.5)){
        float raw=w2v/max(w1+w2v,.001);
        mixW=smoothstep(.12,.88,raw+(fbm(p*2.2,pc*2.2,5)-.5)*(.35+bl*.45));
      }
      if(mixW>.02){
        vec3 c2=evalTerrain(t2,p,pc,h0.x,sl,h0.y,D,env.g,env.b,cstyle,kd2);
        c=mix(c1,c2,mixW);
      }else c=c1;
      if(uViewMode<.5||uViewMode>1.5&&uViewMode<2.5){
        if(kd1!=11&&kd1!=22&&kd1!=23&&kd1!=13&&D>.12)c=mix(c,city(p,pc,D,vec3(1.),cstyle),smoothstep(.12,.45,D)*.85);
      }
      if(snowCov>.01&&kd1!=13){
        float snNoise=fbm(p*1.4,pc*1.4,5)*.28+vn(p/5.)*.16-.22;
        float cliffKeep=1.-smoothstep(1.15,2.35,sl);
        float sMask=clamp(smoothstep(.06,.72,snowCov+snNoise)*cliffKeep,0.,1.);
        if(uViewMode<.5||(uViewMode>1.5&&uViewMode<2.5)){
          vec3 snCol=vec3(.90,.93,.97)*(.96+.06*fbm(p*2.4,pc*2.4,4));
          float sf=(kd1==3||kd1==4||kd1==24||kd1==28)?.56:(kd1==11||kd1==22||kd1==23)?.58:.90;
          c=mix(c,snCol,sMask*sf);
        }else if((uViewMode>.5&&uViewMode<1.5)||(uViewMode>2.5&&uViewMode<3.5)){
          c=mix(c,vec3(.94,.97,.99),sMask*.62);
        }
      }
      if(kd1==13&&tempC<-4.){
        c=mix(c,vec3(.78,.89,.95),smoothstep(-4.,-14.,tempC)*.55);
      }
      if(kd1!=13){
        vec3 L=normalize(uSun.xyz);
        vec3 N=normalize(vec3(-g*.85,1.));
        float sh=clamp(.36+.64*max(dot(N,L),0.)/max(L.z,.35),.36,1.24);
        float shStr=uViewMode>.5&&uViewMode<1.5?.10:uViewMode>3.5?.08:uViewMode>2.5?.78:.82;
        c*=mix(1.,sh,shStr);
      }
      if((uViewMode<.5||uViewMode>1.5&&uViewMode<2.5)&&kd1!=11&&kd1!=13){
        float f=1.-smoothstep(.03,.1,s);c=mix(c,vec3(.72,.67,.56),f*.55);
      }
    }
  }

  /* Contour lines (Topographic mode or user-enabled contours) */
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
}

void main(){
  vec2 cs=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y)/uScale,p=(cs-uView.xy)/uView.z;
  float pc=1./(uView.z*uScale);
  if(uGeo.x>.5){
    vec2 f=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y)/uRes;
    p=geoToCell(vec2(mix(uGeoBox.x,uGeoBox.y,f.x),latOf(mix(uGeoBox.z,uGeoBox.w,f.y))));
    pc=uGeo.z;
  }
  float s=landS(p,pc,uStyle.z),aa=pc;
  vec3 sea=vec3(0),ld=vec3(0);
  if(s<aa)sea=ocean(p,max(0.,-s),pc);
  if(s>-aa)ld=landCol(p,pc,max(s,0.));
  float m=smoothstep(-aa,aa,s);
  o=vec4(mix(sea,ld,m),1.);
  if(uGeo.x>.5)o.a=max(m,(1.-smoothstep(0.,9.,-s))*.85)*geoMask(p);
}
`;

    const VS_FULL = `#version 300 es
void main(){vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);gl_Position=vec4(p,0.,1.);}`;

    const VS_RIVER = `#version 300 es
in vec2 aPos;in vec2 aUV;in float aHw;uniform vec2 uRes;uniform vec3 uView;uniform float uScale;out vec2 vP;out vec2 vUV;out float vHw;
${GEO_GLSL}
void main(){vec2 d=(aPos*uView.z+uView.xy)*uScale,n=d/uRes;
  if(uGeo.x>.5){vec2 ll=cellToGeo(aPos);n=vec2((ll.x-uGeoBox.x)/(uGeoBox.y-uGeoBox.x),(mercY(ll.y)-uGeoBox.z)/(uGeoBox.w-uGeoBox.z));}
  gl_Position=vec4(n.x*2.-1.,1.-n.y*2.,0.,1.);vP=aPos;vUV=aUV;vHw=aHw;}`;

    const FS_RIVER = GLSL_COMMON + `
in vec2 vP;in vec2 vUV;in float vHw;uniform float uSeed,uViewMode,uCoastRough;out vec4 o;
void main(){
  float pc=uGeo.x>.5?uGeo.z:1./(uView.z*uScale),s=landS(vP,pc,uCoastRough);
  if(s<-pc||uGeo.x>.5&&geoMask(vP)<.5)discard;
  float along=vUV.x,ac=vUV.y,est=1.-smoothstep(0.,2.5,s),hw=vHw*(1.+1.3*est),hv=max(hw,.6*pc),vis=clamp(hw/(.6*pc),.55,1.);
  float mo=(fbm(vec2(along/(5.*hv+.6),uSeed),0.,4)-.5)*hv*1.6,d=abs(ac-mo),e=hv*(1.+.18*(vn(vec2(along*1.7,uSeed*3.))-.5)),aa=max(fwidth(d),1e-4);
  float water=1.-smoothstep(e-aa,e+aa,d);
  float cf=smoothstep(-pc,pc,s);
  if(uViewMode>.5&&uViewMode<1.5||uViewMode>2.5){
    float edge=(1.-smoothstep(e,e+pc*1.2,d))*(1.-water);
    vec3 wc=vec3(.53,.77,.92),ec=vec3(.38,.62,.78);
    float aW=water*vis,aE=edge*.55;
    vec3 rgb=wc*aW+ec*aE*(1.-aW);float a=aW+aE*(1.-aW);
    o=vec4(rgb*cf,a*cf);
    return;
  }
  float bank=(1.-smoothstep(e,e+hv*1.6+pc*1.5,d))*(1.-water);
  vec3 wc=mix(vec3(.16,.25,.29),vec3(.27,.31,.25),vn(vec2(along*.4,uSeed))*.6);wc=mix(wc,mix(SHELF,MIDW,.45),est*.75);
  float bar=smoothstep(.72,.88,vn(vec2(along*1.1+uSeed,ac/hv*1.5)))*smoothstep(.55,.95,d/e)*water*(1.-est)*smoothstep(5.,9.,hv/pc);
  vec3 col=mix(wc,vec3(.62,.56,.45),bar*.7);float aW=water*vis,aB=bank*.32*(1.-est);
  vec3 rgb=col*aW+vec3(.08,.13,.07)*aB*(1.-aW);float a=aW+aB*(1.-aW);
  o=vec4(rgb*cf,a*cf);
}`;

    const VS_ROAD = `#version 300 es
in vec2 aCenter;in vec2 aNormal;in float aSide;in float aAlong;in vec4 aMeta;
uniform vec2 uRes;uniform vec3 uView;uniform float uScale;uniform float uViewMode;uniform float uPass;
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
    vec2 d=(pos*uView.z+uView.xy)*uScale;
    n=d/uRes;
  }
  gl_Position=vec4(n.x*2.-1.,1.-n.y*2.,0.,1.);
  vP=pos;vSide=aSide;vAlong=aAlong;vMeta=aMeta;vHw=hw;
}`;

    const FS_ROAD = GLSL_COMMON + `
in vec2 vP;in float vSide;in float vAlong;in vec4 vMeta;in float vHw;
uniform float uViewMode,uPass,uCoastRough;
out vec4 o;
void main(){
  float pc=uGeo.x>.5?uGeo.z:1./(uView.z*uScale);
  if(uGeo.x>.5&&geoMask(vP)<.5)discard;
  int cls=int(vMeta.z+.5)&7;
  float bridge=floor(vMeta.z/8.+.1);
  float s=landS(vP,pc,uCoastRough);
  if(bridge<.5&&s<-pc*.5)discard;
  /* zoom-adaptive LOD fade per road class */
  float lod=1.;
  if(cls==1)lod=1.-smoothstep(1.2,2.4,pc);
  else if(cls==2)lod=1.-smoothstep(.35,.65,pc);
  else if(cls==3)lod=1.-smoothstep(.10,.20,pc);
  else if(cls==4)lod=1.-smoothstep(.9,1.8,pc);
  if(lod<.02)discard;

  float u=abs(vSide);
  float aa=max(fwidth(u),.015);
  float edge=1.-smoothstep(1.-aa,1.,u);
  float alongM=vAlong*713.;

  /* Cartographic Map / Hybrid / Topo / Political views */
  if(uViewMode>.5){
    vec3 casing,fill;
    if(cls==0){casing=vec3(.78,.42,.16);fill=vec3(.96,.62,.34);}
    else if(cls==1){casing=vec3(.78,.60,.23);fill=vec3(1.,.85,.49);}
    else if(cls==2){casing=vec3(.71,.68,.64);fill=vec3(1.,1.,1.);}
    else if(cls==3){casing=vec3(.78,.76,.72);fill=vec3(.99,.98,.97);}
    else{casing=vec3(.36,.40,.45);fill=vec3(.96,.96,.96);}

    if(uPass<.5){
      float a=edge*lod*(uViewMode>1.5&&uViewMode<2.5?.85:1.);
      o=vec4(casing*a,a);
      return;
    }
    if(cls==4){
      float dash=step(.5,fract(alongM/18.));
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

  /* Satellite view: realistic asphalt, sidewalks, lane markings, medians & rail ballast */
  float grain=(vn(vP*420.)-.5)*.06;
  vec3 asph=vec3(.24,.25,.26)+grain;
  vec3 swCol=vec3(.62,.61,.58);
  vec3 col=asph;
  if(cls==4){
    vec3 ballast=vec3(.44,.41,.37)+grain;
    float tie=step(.58,fract(alongM/.85))*(1.-smoothstep(.45,.75,u));
    float rail=(1.-smoothstep(.03,.08,abs(u-.32)))*(1.-smoothstep(.12,.35,pc));
    col=mix(ballast,vec3(.24,.20,.16),tie*.65);
    col=mix(col,vec3(.68,.70,.72),rail);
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
}`;

    const VS_POLY = `#version 300 es
in vec2 aPos;in vec4 aCol;in float aKind;
uniform vec2 uRes;uniform vec3 uView;uniform float uScale;
${GEO_GLSL}
out vec4 vCol;out float vKind;
void main(){
  vec2 n;
  if(uGeo.x>.5){
    vec2 ll=cellToGeo(aPos);
    n=vec2((ll.x-uGeoBox.x)/(uGeoBox.y-uGeoBox.x),(mercY(ll.y)-uGeoBox.z)/(uGeoBox.w-uGeoBox.z));
  }else{
    vec2 d=(aPos*uView.z+uView.xy)*uScale;
    n=d/uRes;
  }
  gl_Position=vec4(n.x*2.-1.,1.-n.y*2.,0.,1.);
  vCol=aCol;vKind=aKind;
}`;

    const FS_POLY = `#version 300 es
precision highp float;
in vec4 vCol;in float vKind;
uniform vec3 uView;uniform float uScale,uViewMode;uniform vec4 uGeo;
out vec4 o;
void main(){
  float pc=uGeo.x>.5?uGeo.z:1./(uView.z*uScale);
  if(vKind<.5){
    /* park polygon */
    float lod=1.-smoothstep(.6,1.5,pc);
    vec3 col=uViewMode>.5?vec3(.77,.89,.70):vec3(.24,.36,.19);
    float a=vCol.a*lod*(uViewMode>.5?.92:.78);
    o=vec4(col*a,a);
    return;
  }
  if(vKind>2.5&&vKind<3.5){
    /* harbor pier / quay */
    float lod=1.-smoothstep(.7,1.6,pc);
    if(lod<.02)discard;
    vec3 col=uViewMode>.5?vec3(.86,.85,.81):vec3(.68,.67,.64);
    float a=vCol.a*lod;
    o=vec4(col*a,a);
    return;
  }
  if(vKind>=3.5){
    /* airport runway / tarmac */
    float lod=1.-smoothstep(1.2,2.4,pc);
    if(lod<.02)discard;
    vec3 col=uViewMode>.5?vec3(.81,.79,.75):vec3(.18,.20,.22);
    float a=vCol.a*lod;
    o=vec4(col*a,a);
    return;
  }
  /* building shadow (1) or building footprint/roof (2) */
  float lod=1.-smoothstep(.08,.24,pc);
  if(lod<.02)discard;
  if(vKind<1.5){
    if(uViewMode>.5&&uViewMode<1.5||uViewMode>2.5)discard;
    float a=vCol.a*lod*.42;
    o=vec4(0.,0.,0.,a);
    return;
  }
  vec3 col=uViewMode>.5?vec3(.85,.83,.79):vCol.rgb;
  float a=vCol.a*lod;
  o=vec4(col*a,a);
}`;

    return { GEO_GLSL, GLSL_COMMON, VS_FULL, FS_TERRAIN, VS_RIVER, FS_RIVER, VS_ROAD, FS_ROAD, VS_POLY, FS_POLY };
  }

  global.VMShaders = { build, ...build(121, 679) };
})(window);
