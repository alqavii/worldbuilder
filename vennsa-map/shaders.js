/* WebGL2 shaders for the Vennsa Map Editor.
   Terrain: one small program. The painted terrain types are first turned into material textures (colour, second
   colour, tree cover, features, relief) at map resolution (FS_MATERIAL); the terrain shader samples those with a smooth
   B-spline, so neighbouring types blend into each other whatever they are, and shapes the ground from the elevation
   layer with ridges and erosion gullies whose slopes are worked out exactly instead of by differencing noise.
   City: ground, roads, flat details, buildings and trees are plain geometry built in fabric.js, each with a short shader.
   Rules that keep Direct3D compile times down: loops bounded by LOOP0 (not unrolled), one call site for anything big. */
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
precision highp float;precision highp int;precision highp usampler2D;precision highp sampler2D;precision highp sampler2DArray;
uniform vec2 uRes,uOrigin;uniform vec3 uView;uniform float uScale;uniform vec2 uMap;uniform sampler2D uSdf;
/* LOOP0 is 0 at run time but opaque to the compiler: loops stay loops instead of being unrolled at every call site (keeps D3D/ANGLE compile times sane) */
#define LOOP0 min(0,int(uMap.x))
${GEO_GLSL}
float geoMask(vec2 p){if(p.x<0.||p.y<0.||p.x>uMap.x||p.y>uMap.y)return 0.;bool h=p.x<${HX}.&&p.y>=${HY}.;return (uGeo.y>.5)==h?1.:0.;}
uint hsh(uvec2 q){q*=uvec2(1597334673u,3812015801u);uint n=(q.x^q.y)*1597334673u;return n^(n>>16u);}
float h21(ivec2 i){return float(hsh(uvec2(i)))*2.3283064e-10;}
float vn(vec2 p){vec2 i=floor(p),f=p-i,u=f*f*(3.-2.*f);ivec2 I=ivec2(i);return mix(mix(h21(I),h21(I+ivec2(1,0)),u.x),mix(h21(I+ivec2(0,1)),h21(I+ivec2(1,1)),u.x),u.y);}
float fbm(vec2 p,float px,int oc){float a=.5,s=0.,t=0.,f=1.;int nO=oc+LOOP0;for(int i=0;i<nO;i++){float w=1.-smoothstep(.45,1.,px*f);s+=a*(w>0.?mix(.5,vn(p*f+vec2(float(i)*17.31,float(i)*-9.17)),w):.5);t+=a;a*=.5;f*=2.03;}return s/t;}
float sdfAt(vec2 p){return texture(uSdf,p/uMap).r;}
/* land height above the waterline in cells (> 0 = land). The ragged edge comes from noise; more than a cell or so away
   from the shore it cannot change which side a point is on, so it is left out there (kept in step with VMPlan.coastNoise) */
float landS(vec2 p,float pc,float rough){float d=sdfAt(p),k=1.-smoothstep(.5*rough+.4,.5*rough+1.4,abs(d));return k>0.?d+(fbm(p*1.4,pc*1.4,8)-.5)*rough*k:d;}
const vec3 SHELF=vec3(38,116,122)/255.,MIDW=vec3(19,66,94)/255.,DEEPA=vec3(13,24,48)/255.,DEEPB=vec3(20,34,60)/255.,SURF=vec3(150,182,180)/255.;
`;
    /* map position → clip space, flat map or the world map's Mercator export */
    const VS_MAP = `#version 300 es
precision highp float;precision highp int;
uniform vec2 uRes,uOrigin;uniform vec3 uView;uniform float uScale;
${GEO_GLSL}
float cellPx(){return uGeo.x>.5?uGeo.z:1./(uView.z*uScale);}
vec4 clip(vec2 p,float z){vec2 n;if(uGeo.x>.5){vec2 ll=cellToGeo(p);n=vec2((ll.x-uGeoBox.x)/(uGeoBox.y-uGeoBox.x),(mercY(ll.y)-uGeoBox.z)/(uGeoBox.w-uGeoBox.z));}else n=(p-uOrigin)*(uView.z*uScale)/uRes;return vec4(n.x*2.-1.,1.-n.y*2.,z,1.);}
`;

    /* ---------- terrain types → material textures, one cell per texel (drawn once per layer, only where painted) ---------- */
    const FS_MATERIAL = `#version 300 es
precision highp float;precision highp int;precision highp usampler2D;
uniform usampler2D uTerr;uniform sampler2D uPal,uSdf;uniform int uRow;uniform vec2 uMap;out vec4 o;
void main(){ivec2 c=ivec2(gl_FragCoord.xy);int t=int(texelFetch(uTerr,c,0).r);
  /* open sea carries no material at all, so it never bleeds into the land beside it */
  if(t==0&&texture(uSdf,(vec2(c)+.5)/uMap).r<-1.){o=vec4(0.);return;}
  o=texelFetch(uPal,ivec2(t,uRow),0);
}`;

    const FS_TERRAIN = GLSL_COMMON + `
uniform usampler2D uProv;uniform sampler2D uPal,uBlend,uEnv,uEnv2,uVol,uN,uTown;uniform sampler2DArray uMat;
uniform vec4 uFlags,uSun,uStyle;uniform ivec2 uMapI;uniform float uBorderPx,uShowBlend,uViewMode;
out vec4 o;
float gPc,gShade=1.; /* cells per pixel; how shaded the ground is, handed on to the city drawn over it */
const mat2 R1=mat2(.8,-.6,.6,.8),R2=mat2(.28,.96,-.96,.28);
/* the shared noise picture (see makeNoise): r, b = two smooth fields with evenly spread values, g = tree crowns, a = grain.
   Its mipmaps do the filtering, so detail smaller than a pixel averages out instead of speckling */
/* (the last few of those have only a handful of pixels and would show as a weave, so they are skipped quickly) */
vec4 nz(vec2 q,float sc){float l=log2(max(gPc*sc*256.,1e-6));return textureLod(uN,q*sc,mix(l,8.,smoothstep(2.4,4.3,l)));}
/* cubic B-spline from four bilinear taps */
void bsw(vec2 q,out vec2 i,out vec2 s0,out vec2 a,out vec2 b){i=floor(q);vec2 f=q-i,g=1.-f;vec2 w0=g*g*g/6.,w1=(4.-6.*f*f+3.*f*f*f)/6.,w3=f*f*f/6.;s0=w0+w1;a=i-1.+w1/s0;b=i+1.+w3/(1.-s0);}
vec4 bsp(sampler2D T,vec2 uv){vec2 sz=vec2(textureSize(T,0)),i,s,a,b;bsw(uv*sz-.5,i,s,a,b);a=(a+.5)/sz;b=(b+.5)/sz;
  return mix(mix(textureLod(T,b,0.),textureLod(T,vec2(a.x,b.y),0.),s.x),mix(textureLod(T,vec2(b.x,a.y),0.),textureLod(T,a,0.),s.x),s.y);}
vec4 mat(int layer,vec2 uv,float lod){float l=floor(lod);vec4 r=vec4(0.);int n=2+LOOP0;
  for(int k=0;k<n;k++){float L=l+float(k),w=k==0?1.-(lod-l):lod-l;if(w<=0.)continue;vec2 sz=vec2(textureSize(uMat,int(L)).xy),i,s,a,b;bsw(uv*sz-.5,i,s,a,b);a=(a+.5)/sz;b=(b+.5)/sz;float z=float(layer);
    r+=w*mix(mix(textureLod(uMat,vec3(b,z),L),textureLod(uMat,vec3(a.x,b.y,z),L),s.x),mix(textureLod(uMat,vec3(b.x,a.y,z),L),textureLod(uMat,vec3(a,z),L),s.x),s.y);}
  return r;}
int tl(ivec2 i){return int(texelFetch(uProv,clamp(i,ivec2(0),uMapI-1),0).r);}
/* which province this is, by a bell-weighted vote of the 6 Ã— 6 cells around (so borders painted in square cells come out
   as smooth lines), and about how far away the border is, in cells */
int vote(vec2 p,out float away){
  vec2 q=p-.5;ivec2 i=ivec2(floor(q));away=9.;int a=tl(ivec2(floor(p))),b=-1,c=-1;
  if(tl(i+ivec2(-2,-2))==a&&tl(i+ivec2(3,-2))==a&&tl(i+ivec2(-2,3))==a&&tl(i+3)==a&&tl(i+ivec2(0,-2))==a&&tl(i+ivec2(0,3))==a&&tl(i+ivec2(-2,0))==a&&tl(i+ivec2(3,0))==a)return a;
  float A=0.,B=0.,C=0.,t=0.;int n=36+LOOP0;for(int k=0;k<n;k++){ivec2 j=i+ivec2(k%6-2,k/6-2);vec2 d=(vec2(j)-q)/3.,u=max(1.-d*d,0.);float w=u.x*u.x*u.y*u.y;int v=tl(j);t+=w;if(v==a)A+=w;else if(b<0||v==b){b=v;B+=w;}else if(c<0||v==c){c=v;C+=w;}}
  if(C>B){float s=B;B=C;C=s;int v=b;b=c;c=v;}away=abs(A-B)/t*1.7;return B>A?b:a;
}
vec2 g2(ivec2 i){float a=h21(i)*6.2831853;return vec2(cos(a),sin(a));}
/* gradient noise and its exact slope */
vec3 gnd(vec2 p){vec2 i=floor(p),f=p-i;ivec2 I=ivec2(i);vec2 u=f*f*f*(f*(f*6.-15.)+10.),du=30.*f*f*(f*(f-2.)+1.);
  vec2 ga=g2(I),gb=g2(I+ivec2(1,0)),gc=g2(I+ivec2(0,1)),gd=g2(I+ivec2(1,1));
  float va=dot(ga,f),vb=dot(gb,f-vec2(1.,0.)),vc=dot(gc,f-vec2(0.,1.)),vd=dot(gd,f-1.),k=va-vb-vc+vd;
  return vec3(va+u.x*(vb-va)+u.y*(vc-va)+u.x*u.y*k,ga+u.x*(gb-ga)+u.y*(gc-ga)+u.x*u.y*(ga-gb-gc+gd)+du*(u.yx*k+vec2(vb,vc)-va));}

/* the elevation layer: whole levels in r, 256ths of a level in a */
float evOf(vec4 e){return (e.r*255.+e.a*.99609-128.)/127.;}
/* ground height h, its slope g (per cell), how mountainous it is here (M), and gx: the slope to shade by */
float height(vec2 p,out vec2 g,out vec2 gx,out float M,out vec4 rel,out float cone,out float broad,out float lay){
  float pc=gPc,H[3],Q[3],E[3];rel=vec4(0.);cone=0.;broad=0.;
  int n=3+LOOP0;
  for(int k=0;k<n;k++){
    vec2 uv=(p+(k==1?vec2(1.,0.):k==2?vec2(0.,1.):vec2(0.)))/uMap;
    vec4 a=mat(5,uv,1.4);float wt=max(mat(0,uv,1.4).a,.02);a/=wt;
    float ev=evOf(bsp(uEnv,uv));vec2 v=bsp(uVol,uv).rg;
    float hv=2.+10.*v.y,vol=hv*v.x*sqrt(v.x+1e-4)-hv*.3*smoothstep(.8,.98,v.x);
    /* a terrain type brings its own height (a plateau stands up, a canyon lies low) only where no heights are given */
    E[k]=ev*2.6+max(ev,0.)*ev*1.6;H[k]=(a.b-.5)*4.6*(1.-.92*smoothstep(.015,.1,abs(ev)))+E[k]+vol;Q[k]=clamp(a.r*.95+max(0.,ev-.1)*1.25+v.x*v.y*.5,0.,1.7);
    if(k==0){rel=a;cone=v.x;broad=ev;}
  }
  float h=H[0];M=Q[0];g=vec2(H[1]-H[0],H[2]-H[0]);vec2 gM=vec2(Q[1]-Q[0],Q[2]-Q[0]),ge=vec2(E[1]-E[0],E[2]-E[0]);
  /* real slopes are far too gentle to see from this high up. Like a printed relief map, stretch them for the shading, the
     gentle ones a lot and the steep ones hardly, and more the further out the view is */
  float ex=mix(1.6,15.,smoothstep(-7.5,-.5,log2(pc)));vec2 gs=ge*(ex/(1.+length(ge)*ex*.95)-1.);
  lay=mix(1.,smoothstep(.012,.05,length(ge)),smoothstep(0.,.012,abs(broad))); /* 0 on plains whose heights are given: no contour lines round invented bumps */
  float own=mix(1.,.3,smoothstep(.06,.3,broad)); /* the big shapes are already in the elevation layer there */
  /* large shapes: rolling ground, hills, and rounded mountain ridges */
  float amp[6]=float[6](.16,1.15*rel.g,.42*rel.g,1.75,.85,.4),lam[6]=float[6](11.,6.6,2.9,15.,7.1,3.4);
  int nR=6+LOOP0;
  for(int i=0;i<nR;i++){
    float a=amp[i],l=lam[i],w=1.-smoothstep(.25,.6,pc/l);bool rd=i>=3;if(rd)a*=M*(i<5?own:1.);if(a*w<.004)continue;
    mat2 R=(i&1)==0?R1:R2;vec3 d=gnd(R*p/l+float(i)*7.7);d.yz=d.yz*R/l;a*=w;
    if(rd){float r=sqrt(4.*d.x*d.x+.035),v=1.-r;h+=a*v;g+=a*(-4.*d.x/r)*d.yz+gM*(a/max(M,.05))*v;}else{h+=a*d.x;g+=a*d.yz;}
  }
  /* erosion: gullies that run straight down the slope they are cut into, each size branching off the one before */
  float am=.125*(M+.35*rel.g),f=.3;
  if(am>.008){int nE=5+LOOP0;for(int e=0;e<nE;e++){
    float w=1.-smoothstep(.07,.34,pc*f);if(w<=0.)break;
    vec2 d=vec2(-g.y,g.x)+vec2(-ge.y,ge.x)*4.;d/=max(length(d),.3);vec2 q=p*f+float(e)*3.71,ip=floor(q),fp=q-ip;float vc=0.,vs=0.,wt=0.;int n9=9+LOOP0;
    for(int k=0;k<n9;k++){vec2 of=vec2(float(k%3-1),float(k/3-1));ivec2 c=ivec2(ip+of);vec2 pp=fp-of-vec2(h21(c),h21(c+ivec2(57,113)));float ww=exp(-2.4*dot(pp,pp)),ph=dot(pp,d)*6.2831853;vc+=cos(ph)*ww;vs+=sin(ph)*ww;wt+=ww;}
    float a=am*w/wt;h+=a*vc;g-=a*vs*f*6.2831853*d;am*=.4;f*=2.03;
  }}
  /* dunes: soft crests across the wind */
  if(rel.a>.01){float w=1.-smoothstep(.25,.7,pc);vec4 n1=nz(p,1./21.);float ph=(dot(p,vec2(.94,.34))/1.7+(n1.r+n1.b)*.9)*6.2831853,a=rel.a*.11*w;h+=a*sin(ph);g+=a*cos(ph)*3.7*vec2(.94,.34);}
  h*=uSun.w;gx=(g+gs)*uSun.w;g*=uSun.w;return h;
}

/* two smooth fields that never repeat, for differences over tens of kilometres (the noise picture would show its tiling) */
vec4 big(vec2 p){float a=fbm(p/64.,gPc/64.,3),b=fbm(R2*p/64.+17.3,gPc/64.,3);return clamp((vec4(a,0.,b,0.)-.5)*2.1+.5,0.,1.);}
vec3 topoRamp(float h){
  float t=clamp((h+1.5)/8.5,0.,1.);
  if(t<.22)return mix(vec3(.68,.82,.68),vec3(.85,.89,.72),t/.22);
  if(t<.48)return mix(vec3(.85,.89,.72),vec3(.92,.83,.63),(t-.22)/.26);
  if(t<.74)return mix(vec3(.92,.83,.63),vec3(.78,.63,.49),(t-.48)/.26);
  return mix(vec3(.78,.63,.49),vec3(.95,.95,.96),(t-.74)/.26);
}
vec3 ocean(vec2 p,float d){
  if(uViewMode>.5&&uViewMode<1.5||uViewMode>2.5){vec3 deepM=uViewMode>3.5?vec3(.74,.86,.93):vec3(.66,.83,.88);return mix(vec3(.77,.90,.94),deepM,smoothstep(0.,4.5,d));}
  vec4 a=big(p),b=nz(R1*p+a.rb*9.,1./47.),c=nz(R2*p+a.br*3.,1./9.);
  vec3 deep=mix(DEEPA,DEEPB,a.r*.7+b.b*.3);
  /* the shelf is wider here and narrower there; colour runs from pale surf through turquoise into the deep */
  float w=.5+1.5*a.b*b.r+.35*c.r,x=max(0.,d)/w;
  vec3 col=mix(mix(SHELF,MIDW,smoothstep(0.,1.5,x)),deep,smoothstep(.8,5.5,x));
  col=mix(col,SURF,.26*(1.-smoothstep(0.,.55,d)));
  return mix(col,vec3(.84,.90,.90),.55*(1.-smoothstep(0.,.07,d))*smoothstep(.35,.7,nz(p,1.1).r));
}

vec3 landCol(vec2 p,float pc,float s){
  bool sat=uViewMode<.5||uViewMode>1.5&&uViewMode<2.5,topo=uViewMode>2.5&&uViewMode<3.5;
  vec2 uv=p/uMap;float bl=texture(uBlend,uv).r;
  vec2 g,gx;float M,cone,broad,lay;vec4 rel;float h=height(p,g,gx,M,rel,cone,broad,lay);float sl=length(g);
  vec4 nA=big(p),nB=nz(R1*p+nA.rb*7.,1./8.3),nC=nz(R2*p+nB.rb*.5,1./1.9),nD=nz(R1*p,2.3);
  vec3 c=sat?vec3(.545,.555,.41):vec3(.95,.94,.91);float water=0.,urb=0.,can=0.;
  /* how built-up it is round here: fields and woods give way to town over the last kilometre */
  float town=sat?smoothstep(.02,.75,bsp(uTown,uv).r+(nC.r-.5)*.12):0.;
  vec3 env=(bsp(uEnv,uv).rgb*255.-128.)/127.;vec2 env2=bsp(uEnv2,uv).rg;float tempC=-25.+env2.r*65.,snow=env2.g;
  if(uFlags.x>.5||uViewMode>2.5){
    /* borders between terrain types wander at every scale and are as wide as the softness setting (or the blend brush) asks */
    vec2 wv=(nB.rb-.5)*1.5+(nC.rb-.5)*.75+(nD.rb-.5)*.2;vec2 pw=p+wv*(.75+bl*3.2);
    float lod=clamp(log2(max((.9+bl*12.)*uStyle.x,1.)),0.,5.);vec4 m[5];int n5=5+LOOP0;for(int i=0;i<n5;i++)m[i]=mat(i,pw/uMap,lod);
    float iw=1./max(m[0].a,.004);for(int i=0;i<n5;i++)m[i]*=iw;
    vec3 colA=m[0].rgb;water=m[4].r;float mid=water;urb=m[4].b;
    float wa=max(fwidth(water),.02);water=smoothstep(.5-wa,.5+wa,water+(nC.r-.5)*.16);
    if(!sat){c=topo?topoRamp(h):uViewMode>3.5?vec3(.95,.94,.91):colA;}
    else{
      float vf=clamp(m[1].a*(nA.r*.75+nB.b*.55-.18+env.b*.6-env.g*.2),0.,1.);
      c=mix(colA,m[1].rgb,vf);
      c*=.93+.09*nB.r+.05*nC.b;c*=vec3(1.)+(nA.b-.5)*vec3(.10,.03,-.09);
      if(env.g<-.08)c=mix(c,c*vec3(1.13,1.04,.84),clamp((-env.g-.08)*.8,0.,.55));
      if(env.g>.08)c=mix(c,c*vec3(.88,1.04,.86),clamp((env.g-.08)*.7,0.,.45));
      /* farmland: parcels of a few hundred metres, split into strips; at the edges whole parcels drop out */
      float farm=m[3].r*(1.-town);
      if(farm>.02){
        vec2 q=mat2(.94,-.34,.34,.94)*p*vec2(.86,1.15),id=floor(q),f=q-id;ivec2 I=ivec2(id);float r0=h21(I),r1=h21(I+ivec2(31,7));bool tr=r0>.5;float nS=1.+floor(r1*3.99),x=(tr?f.x:f.y)*nS,st=floor(x);x-=st;
        float r2=h21(I*5+ivec2(int(st),91)),lf=1.-smoothstep(.12,.55,pc),e=min(min(x,1.-x)/nS,min(tr?f.y:f.x,1.-(tr?f.y:f.x)));
        vec3 v=r2<.2?vec3(.80,.90,.74):r2<.42?vec3(1.):r2<.6?vec3(1.17,1.09,.94):r2<.78?vec3(1.09,.97,.86):vec3(.90,1.,.88);
        vec3 fc=c*mix(vec3(1.),v,lf)*(1.-.2*lf*(1.-smoothstep(.008,.02+pc,e)));fc*=1.+.05*lf*(1.-smoothstep(.01,.03,pc))*sin((tr?f.x:f.y)*380.);
        c=mix(c,fc,smoothstep(r1*.7+.02,r1*.7+.16,farm)*(1.-smoothstep(.35,.9,sl)));
      }
      /* wetland pools, bare rock on steep ground, dark lava, sand streaks */
      float wet=m[3].b;if(wet>.02){
        /* marsh: sodden stretches with pools gathered in them, reed beds between, each pool with a dark wet margin */
        float tr=smoothstep(.34,.66,nB.b*.62+nA.r*.38),f=nC.r*.46+nB.r*.24+nD.b*.3,th=mix(.74,.575,tr),wd=.035+min(.1,pc*.25);
        c=mix(c,c*mix(vec3(1.10,1.05,.86),vec3(.80,.91,.86),tr)*(.92+.16*nC.b),wet*.85);
        c=mix(c,c*vec3(.70,.80,.76),wet*smoothstep(th-.13,th,f)*.85);
        c=mix(c,vec3(.135,.205,.215),wet*smoothstep(th-wd,th+wd,f)*.72);
      }
      float rk=clamp(m[3].g*(smoothstep(.45,1.5,sl)+.55*smoothstep(.3,1.1,M))+smoothstep(1.,2.2,sl)*.5,0.,1.)*(.7+.45*nC.r);rk=clamp(rk,0.,1.);
      vec3 rock=mix(vec3(.46,.425,.375),c,.42)*(.88+.16*nD.r+.1*nC.b);c=mix(c,rock,rk);
      c=mix(c,vec3(.19,.17,.16)*(.85+.3*nC.r),m[4].a*(.55+.3*nB.r));c*=1.+m[4].g*(nB.r-.5)*.12;
      /* tree cover breaks up into groves and single clumps where it thins out */
      c=mix(c,mix(c,vec3(.405,.435,.285)*(.9+.14*nC.b+.08*nD.r),.62),town*(1.-rk)*(1.-m[4].g*.6));
      can=m[2].a*(1.-rk*.85)*(1.-.72*town);
      if(can>.01){
        /* closed forest has a few glades, lying close together; thinner cover opens up more and more */
        float dn=smoothstep(.55,.95,can);can*=mix(mix(.1,1.75,smoothstep(.36,.7,nB.r*.6+nA.b*.4)),1.,smoothstep(.3,.7,can)); /* scattered trees gather in some places and leave others open */
        float q=clamp((nB.b*.52+nC.r*.27+nD.b*.21-.5)*2.+.5,0.,1.),lf=smoothstep(.03,.6+1.5*dn,pc),e=can+.07*dn,wd=.13+min(.25,pc*2.),cm=mix(smoothstep(1.-e-wd,1.-e+wd+.08*dn,q),can,lf);cm*=smoothstep(0.,.08,can);
        vec3 cc=m[2].rgb/max(m[2].a,.01);float cr=nz(p,20.).g,lc=1.-smoothstep(.002,.012,pc),st=nz(R2*p+nB.br*.8,1./3.7).r;
        /* stands of different age and kind: lighter and yellower broadleaf, darker and bluer conifers */
        cc*=(.86+.13*nC.b+.13*nD.r)*mix(1.,.62+.62*cr,lc)*(vec3(1.)+(nB.r-.5)*vec3(.16,.05,-.08))*mix(vec3(.90,.94,.98),vec3(1.16,1.10,.98),smoothstep(.3,.7,st*.6+nB.r*.4));c=mix(mix(c,cc,.42*dn),cc,cm);can=cm;
      }
      if(m[3].a>.02)c=mix(c,vec3(.84,.89,.94)*(.94+.08*nC.r),m[3].a*(.6+.3*nB.b));
      /* painted town (no streets drawn yet): blocks of roofs on a gently winding grid */
      if(urb>.02){
        vec2 q=mat2(.95,-.31,.31,.95)*(p+(nA.rb-.5)*5.)*vec2(6.2,8.6),id=floor(q),f=q-id;ivec2 I=ivec2(id);float r0=h21(I),on=smoothstep(r0*.42,r0*.42+.1,urb*1.5);vec2 e=min(f,1.-f)/vec2(6.2,8.6);
        float lf=1.-smoothstep(.012,.05,pc),st=1.-smoothstep(.0085,.0085+pc+.002,min(e.x,e.y));vec2 u=f*vec2(4.,2.),ui=floor(u),uf=u-ui;float r1=h21(I*7+ivec2(ui)),roof=step(.13,uf.x)*step(uf.x,.9)*step(.2,uf.y)*step(uf.y,.88);
        vec3 yard=mix(vec3(.38,.42,.29),vec3(.52,.51,.48),smoothstep(.3,.8,urb)),rf=mix(vec3(.46,.40,.36),vec3(.68,.66,.63),r1)*mix(1.,.93,urb);vec3 avg=mix(yard,vec3(.55,.52,.48),.35+.3*urb)*(.92+.16*r0);
        vec3 near=mix(mix(yard,rf,roof*step(.12,fract(r1*7.3))),vec3(.42,.42,.43),st);c=mix(c,mix(avg,near,lf),on);can*=1.-on;urb=on;
      }
    }
    /* lakes: deep and even in the middle, paler over the shallows by the shore */
    vec3 wc=sat?mix(vec3(.19,.33,.36),mix(vec3(.125,.235,.285),vec3(.15,.265,.31),nA.r*.6+nB.r*.4),smoothstep(.55,.95,mid)):vec3(.67,.83,.91);if(sat&&tempC<-4.)wc=mix(wc,vec3(.78,.87,.93),smoothstep(-4.,-14.,tempC)*.7);c=mix(c,wc,water);
    /* snow lies thick on flat ground, thins on steep slopes and under trees */
    if(snow>.01){float k=clamp(smoothstep(.12,.7,snow+(nB.r-.5)*.26+(nC.b-.5)*.1-smoothstep(.7,2.4,sl)*.42),0.,1.)*(1.-water);if(sat)c=mix(c,vec3(.91,.935,.965)*(.97+.05*nC.r),k*(.93-.5*can-.3*urb));else if(uViewMode<3.5)c=mix(c,vec3(.94,.97,.99),k*.6);}
    /* sun from the set direction, blue-ish shade, and valleys a little darker than ridges */
    vec3 L=normalize(uSun.xyz),N=normalize(vec3(-gx*.62,1.));float lit=dot(N,L)/max(L.z,.3),str=uViewMode>.5&&uViewMode<1.5?.16:uViewMode>3.5?.1:topo?.75:.86;
    float sh=clamp(mix(1.,lit,str),.34,1.34);float ao=sat?clamp((broad-evOf(textureLod(uEnv,uv,3.)))*2.2,-.2,.12):0.;
    vec3 tint=sat?mix(vec3(.90,.96,1.10),vec3(1.03,1.,.95),smoothstep(.5,1.2,sh)):vec3(1.);
    gShade=mix(sh*(1.+ao),1.,water);c=mix(c*sh*tint*(1.+ao),c,water);if(sat)c=mix(c,.8+.2*(1.-exp((.8-c)*5.)),step(.8,c)); /* bright snow keeps its shading instead of clipping */
    if(sat){float b=(1.-smoothstep(.02,.09+.05*nC.r,s))*(1.-smoothstep(.8,1.8,sl))*(1.-urb*.8);c=mix(c,vec3(.76,.70,.57),b*.6*(1.-water));}
  }
  float contStr=(topo?.8:uStyle.y)*lay;
  if(contStr>.01){float stepH=.45,df=max(sl*pc,1e-4);vec2 q=vec2(h/stepH,h/(stepH*5.)),fr=fract(q),w=df/vec2(stepH,stepH*5.);vec2 ln=1.-smoothstep(vec2(0.),w*vec2(1.2,1.7),min(fr,1.-fr));ln*=1.-smoothstep(.2,.6,w);c=mix(c,vec3(.32,.26,.20),max(ln.x*.26,ln.y*.6)*contStr);}
  float away;int pv=vote(p,away);
  /* provinces: in the satellite view the land keeps its own light and dark and takes on the hue */
  if(uFlags.y>.5&&pv>0){vec3 q=texelFetch(uPal,ivec2(pv,6),0).rgb;const vec3 Y=vec3(.3,.59,.11);if(sat)q=mix(q*dot(c,Y)/max(dot(q,Y),.08),q,.22);c=mix(c,q,uFlags.z*(1.-.8*town));}
  if(uFlags.w>.5)c=mix(c,uViewMode>.5&&uViewMode<1.5||uViewMode>2.5?vec3(.25,.28,.32):vec3(1.),.68*(1.-smoothstep(uBorderPx*.5-.5,uBorderPx*.5+.6,away/pc)));
  /* sculpt / climate overlays */
  if(uStyle.w>.5){
    if(uStyle.w<1.5)c=mix(c,env.r<0.?mix(vec3(.2,.45,.8),vec3(.92,.92,.88),env.r+1.):mix(vec3(.92,.92,.88),vec3(.82,.28,.2),env.r),.48);
    else if(uStyle.w<2.5)c=mix(c,env.g<0.?mix(vec3(.82,.56,.24),vec3(.9,.9,.85),env.g+1.):mix(vec3(.9,.9,.85),vec3(.16,.58,.88),env.g),.52);
    else if(uStyle.w<3.5)c=mix(c,env.b<0.?mix(vec3(.32,.52,.82),vec3(.88),env.b+1.):mix(vec3(.88),vec3(.86,.42,.22),env.b),.48);
    else if(uStyle.w<4.5){
      vec3 tc=tempC<-12.?vec3(.16,.24,.68):tempC<0.?mix(vec3(.16,.24,.68),vec3(.28,.76,.95),(tempC+12.)/12.):tempC<12.?mix(vec3(.28,.76,.95),vec3(.34,.78,.46),tempC/12.):tempC<22.?mix(vec3(.34,.78,.46),vec3(.96,.85,.28),(tempC-12.)/10.):mix(vec3(.96,.85,.28),vec3(.88,.24,.16),clamp((tempC-22.)/14.,0.,1.));
      c=mix(c,mix(tc,vec3(1.),smoothstep(.65,.1,abs(tempC))*.75),.58);
    }else c=mix(c,mix(vec3(.42,.76,.96),vec3(.98,.99,1.),clamp(snow*1.25,0.,1.)),smoothstep(.02,.16,snow)*.72);
  }
  if(uShowBlend>.5&&bl>.01)c=mix(c,vec3(1.,.82,.3),bl*.45*step(.5,fract((gl_FragCoord.x+gl_FragCoord.y)/(9.*uScale))));
  return clamp(c,0.,1.);
}
void main(){
  float pc=1./(uView.z*uScale);vec2 fc=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y),p=uOrigin+fc*pc;
  if(uGeo.x>.5){vec2 f=fc/uRes;p=geoToCell(vec2(mix(uGeoBox.x,uGeoBox.y,f.x),latOf(mix(uGeoBox.z,uGeoBox.w,f.y))));pc=uGeo.z;}
  gPc=pc;float s=landS(p,pc,uStyle.z),aa=pc;vec3 sea=vec3(0.),ld=vec3(0.);
  if(s<aa)sea=ocean(p,max(0.,-s));
  if(s>-aa)ld=landCol(p,pc,max(s,0.));
  float m=smoothstep(-aa,aa,s);o=vec4(mix(sea,ld,m),uViewMode<.5||uViewMode>1.5&&uViewMode<2.5?clamp(mix(1.,gShade,m),.2,1.):1.);
  if(uGeo.x>.5)o.a=max(m,(1.-smoothstep(0.,9.,-s))*.85)*geoMask(p);
}`;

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

    /* Rivers as they look from orbit. Two ribbons per river, three passes (see riverMeshes in editor.js):
       uPart 0, the riparian corridor: bankside trees and floodplain vegetation, a darker, patchy green band that
       is often what gives a river away in satellite imagery;
       uPart 2, no colour, only which river owns each pixel, so a side river does not draw its outline across a big one;
       uPart 1, the water: dark and clear in deep mid-channel, lighter and silty over the shallows, sand and gravel
       point bars on the inside of bends, a thin wet margin, and estuaries that take on the colour of the sea.
       Anything narrower than a pixel is spread over a pixel at lower opacity (it keeps the same overall darkness),
       so at far zoom a river fades to a faint line as it does in real imagery instead of a thick outline.
       Map, Topo and Political views keep the cartographic blue line. */
    const FS_RIVER = GLSL_COMMON + `
in vec2 vP;in vec2 vUV;in float vHw;in float vK;uniform float uSeed,uViewMode,uCoastRough,uPart;out vec4 o;
void main(){
  float pc=uGeo.x>.5?uGeo.z:1./(uView.z*uScale),s=landS(vP,pc,uCoastRough);
  /* the water runs on a little way past the coast and fades into the sea, over the surf line that would close the mouth */
  float sea=clamp(-s/.9,0.,1.);
  if(s<(uPart<.5?-pc:-.9)||uGeo.x>.5&&geoMask(vP)<.5)discard;
  gl_FragDepth=.5;
  bool carto=uViewMode>.5&&uViewMode<1.5||uViewMode>2.5;
  /* along: distance down the river, counted in channel half-widths */
  float along=vUV.x,ac=vUV.y,d=abs(ac),est=1.-smoothstep(0.,1.6,s),cf=smoothstep(-pc,pc,s);
  float hw=vHw;
  /* real banks are never parallel: a slow swell in width plus small scallops */
  float e=hw*(1.+.32*(vn(vec2(along*.1,uSeed))-.5)+.12*(vn(vec2(along*.6,uSeed*1.7))-.5));
  float aa=max(fwidth(ac),pc*.3);
  if(uPart<.5){
    if(carto)discard;
    /* riparian corridor: patchy trees and floodplain greenery fading away from the banks */
    float cw=clamp(hw*1.5,.09,.3),cwE=max(cw,.8*pc),lod=cw/cwE;
    float band=1.-smoothstep(0.,cwE,max(d-e*.9,0.));band*=band;
    /* tree crowns and gaps: soft clumps, denser right at the bank */
    float clump=smoothstep(.3,.68,fbm(vP*11.+uSeed,pc*11.,5)+.25*(1.-smoothstep(0.,cwE*.5,max(d-e,0.))));
    float a=band*mix(.12,1.,clump)*.55*lod*(1.-est*.85);
    vec3 veg=mix(vec3(.21,.28,.135),vec3(.30,.35,.19),fbm(vP*5.+uSeed*3.,pc*5.,3));
    o=vec4(veg*a*cf,a*cf);return;
  }
  cf=(1.-sea)*(1.-sea)*mix(1.,1.-smoothstep(.45,1.,d/max(e,1e-4)),min(1.,sea*2.5));
  float he=max(e,.55*pc),cov=e/he;
  float water=(1.-smoothstep(he-aa*.5,he+aa*.5,d))*cov;
  /* where rivers meet, each pixel goes to the one that covers it most, then to the one whose bank is furthest away */
  /* (the colour pass sits a hair nearer: drivers may round the two passes differently) */
  gl_FragDepth=.95-.88*(water+.02*clamp(e-d,-1.,1.))-(uPart>1.5?0.:4e-6);
  if(uPart>1.5){o=vec4(0.);return;}
  if(carto){
    float hc=max(e,.6*pc),wa=1.-smoothstep(hc-aa*.5,hc+aa*.5,d),edge=(1.-smoothstep(hc,hc+pc*1.1,d))*(1.-wa);
    vec3 wc=vec3(.53,.77,.92),ec=vec3(.38,.62,.78);
    float A=wa*clamp(e/(.6*pc),.6,1.),B=edge*.5;
    o=vec4((wc*A+ec*B*(1.-A))*cf,(A+B*(1.-A))*cf);return;
  }
  float q=clamp(1.-d/max(e,1e-5),0.,1.);
  float sed=vn(vP*.05+3.7); /* by place, not by river, so two rivers match where they join */
  vec3 deep=mix(vec3(.115,.245,.30),vec3(.165,.28,.285),sed),shoal=mix(vec3(.25,.365,.355),vec3(.32,.385,.335),sed);
  /* shallow water only along the banks, and currents that streak and swirl instead of an even gradient */
  float sw=fbm(vP*3.1,pc*3.1,4),depth=smoothstep(0.,.32,q+(sw-.5)*.3)*clamp(hw/.3,.55,.92);
  vec3 wc=mix(shoal,deep,depth)*(.92+.17*fbm(vP*vec2(1.3,1.7),pc*1.7,4));
  wc=mix(wc,mix(SHELF,MIDW,.45),est*.7);
  /* point bars: sand and gravel on the inside of bends, wider where the bend is tighter */
  float inner=step(0.,ac*vK),barW=clamp(abs(vK)*2.4,0.,.5)*(1.-est);
  float bn=vn(vec2(along*.4+uSeed,ac/(hw+1e-4)*1.2));
  float bar=inner*smoothstep(1.-barW,1.-barW*.45,d/max(e,1e-5))*smoothstep(.3,.6,bn)*smoothstep(2.,6.,e/pc);
  vec3 col=mix(wc,mix(vec3(.62,.57,.47),vec3(.55,.52,.45),bn),bar*.9);
  /* thin wet margin of mud and shadow just outside the water */
  float mW=max(min(hw*.2,.022),.6*pc),bank=(1.-smoothstep(he,he+mW,d))*step(he-aa*.5,d)*min(1.,e/pc)*.4*(1.-est)*step(0.,s);
  float A=water,B=bank*(1.-A);
  o=vec4((col*A+vec3(.36,.35,.27)*B)*cf,(A+B)*cf);
}`;

    /* ---------- the city ---------- */
    /* surface colours shared by the ground and the roads, so a street and the block corner beside it are one surface */
    const CITY = `
in vec2 vP;uniform float uViewMode,uCoastRough,uFade;uniform sampler2D uN;
#define SAT (uViewMode<.5||uViewMode>1.5&&uViewMode<2.5)
#define CARTO (uViewMode>.5&&uViewMode<1.5)
vec4 nz(vec2 q,float sc,float pc){float l=log2(max(pc*sc*256.,1e-6));return textureLod(uN,q*sc,l+2.5*smoothstep(3.5,5.5,l));}
float cellPx(){return uGeo.x>.5?uGeo.z:1./(uView.z*uScale);}
vec3 asphalt(vec2 p,float pc,float tone){return vec3(tone,tone*1.005,tone*1.02)*(.93+.10*nz(p,.9,pc).r+.05*nz(p,23.,pc).a);}
float line(float d,float hw,float pc){float w=max(hw,pc*.5);return (1.-smoothstep(w-pc*.5,w+pc*.5,abs(d)))*hw/w;}
`;

    const VS_GROUND = VS_MAP + `in vec2 aP;in uvec4 aA;in uvec4 aB;out vec2 vP;flat out ivec3 vU;flat out vec2 vI;flat out float vAng;
void main(){gl_Position=clip(aP,0.);vP=aP;vU=ivec3(aA.xyz);vI=vec2(float(aA.z),float(aA.w))/255.;vAng=float(aB.x)/256.*3.14159265;}`;
    /* use codes: fabric.js USE */
    const FS_GROUND = GLSL_COMMON + CITY + `
flat in ivec3 vU;flat in vec2 vI;flat in float vAng;out vec4 o;
/* open ground of each use, and how it averages out (roofs, yards and trees together) from further away */
const vec3 GC[21]=vec3[21](vec3(.40,.402,.408),vec3(.41,.445,.30),vec3(.50,.49,.43),vec3(.56,.55,.525),vec3(.585,.58,.565),vec3(.42,.46,.315),vec3(.44,.44,.445),vec3(.55,.535,.505),vec3(.40,.45,.29),vec3(.59,.585,.57),vec3(.41,.435,.29),vec3(.40,.465,.275),vec3(.285,.36,.195),vec3(.40,.465,.28),vec3(.375,.465,.26),vec3(.635,.615,.565),vec3(.45,.475,.325),vec3(.66,.61,.51),vec3(.20,.34,.38),vec3(.62,.61,.59),vec3(.42,.455,.28));
const vec3 GA[21]=vec3[21](vec3(.445,.445,.445),vec3(.45,.468,.345),vec3(.515,.49,.425),vec3(.555,.535,.495),vec3(.57,.56,.54),vec3(.475,.485,.385),vec3(.515,.51,.505),vec3(.585,.58,.57),vec3(.45,.47,.35),vec3(.58,.575,.56),vec3(.41,.435,.29),vec3(.375,.445,.255),vec3(.255,.33,.18),vec3(.375,.445,.26),vec3(.36,.45,.25),vec3(.62,.60,.55),vec3(.45,.465,.32),vec3(.62,.58,.48),vec3(.20,.34,.38),vec3(.60,.59,.57),vec3(.41,.445,.275));
void main(){
  float pc=cellPx();if(uGeo.x>.5&&geoMask(vP)<.5)discard;
  int lay=vU.x,use=vU.y;float I=vI.x,sd=vI.y,s=landS(vP,pc,uCoastRough),cov=smoothstep(-pc,pc,s);if(cov<=0.)discard;
  bool green=use==1||use==5||use==8||use>=10&&use<=14||use==16||use==20;
  if(!SAT){
    /* map view: pale blocks, green parks, white streets */
    vec3 c=use==0?vec3(.985):use==19?vec3(.93,.92,.90):use==10?vec3(.90,.92,.85):use==11||use==13||use==14||use==20?vec3(.78,.89,.71):use==12?vec3(.70,.84,.65):use==15?vec3(.93,.91,.85):use==16?vec3(.86,.92,.78):use==17?vec3(.96,.94,.88):use==18?vec3(.64,.82,.91):use==7?vec3(.905,.895,.90):use==6?vec3(.955,.925,.885):use==8||use==9?vec3(.93,.915,.875):vec3(.935,.925,.905)-vec3(.02,.022,.025)*I;
    float a=(uViewMode>2.5?.55:1.)*cov;if(uViewMode>2.5&&use==0)a*=.5;o=vec4(c*a,a);return;
  }
  vec4 n1=nz(vP,1./2.3,pc),n2=nz(vP,1.9,pc),n3=nz(vP,17.,pc);vec3 c=GC[use];
  if(use==0)c=mix(asphalt(vP,pc,.40),vec3(.56,.55,.525),.9*smoothstep(.0035,.02,pc));
  else if(use==18){c=mix(vec3(.17,.29,.33),vec3(.24,.40,.42),n2.r);}
  else if(green){c*=.90+.12*n1.r+.10*n2.b+.05*n3.a;c*=vec3(1.)+(n1.b-.5)*vec3(.14,.02,-.10);if(use==11||use==14)c*=1.+.035*sin(dot(vP,vec2(cos(vAng),sin(vAng)))*300.)*(1.-smoothstep(.002,.008,pc));}
  else{
    c*=.93+.08*n1.b+.07*n2.r+.05*n3.a;
    if(use==2||use==3)c=mix(c,vec3(.40,.43,.30)*(.9+.2*n3.r),smoothstep(.55,.72,n2.b*.6+n3.r*.4)*(use==2?.75:.35)*(1.-I*.7));
    if(use==7)c=mix(c,vec3(.43,.42,.41),smoothstep(.55,.8,n2.r)*.55);
    if(use==15||use==19||use==9){vec2 q=mat2(cos(vAng),-sin(vAng),sin(vAng),cos(vAng))*vP*(use==19?330.:150.);vec2 e=abs(fract(q)-.5);c*=1.-.10*smoothstep(.43,.5,max(e.x,e.y))*(1.-smoothstep(.0006,.0022,pc));}
  }
  /* from far off a block shows its average: roofs, yards and trees, with a slight tone of its own */
  vec3 avg=GA[use]*(.96+.08*sd)*(.95+.10*n1.r);if(use>0&&use<10)avg=mix(avg,vec3(.585,.565,.53),.4*I);
  if(lay==1||use==10)c=mix(avg,c,uFade);
  /* yards, verges and lawns let the land they lie on show through, more so toward the edge of town */
  float a=use==1?mix(.62,.92,smoothstep(.05,.4,I)):use==2?mix(.8,.97,I):use==10?.6:use==16?.7:use==20?.8:use==12?.85:green?.86:1.;
  if(use==16){c=mix(c,vec3(.72,.67,.54),1.-smoothstep(.02,.12,s));a*=smoothstep(0.,.03,s);}
  a*=cov;o=vec4(c*a,a);
}`;

    /* roads: aA = side (−1..1), distance along, half width, class (+16 subway; decks 48+; markings +32/+64 and length×128) */
    const VS_ROAD = VS_MAP + `in vec2 aP;in vec2 aN;in vec4 aA;uniform float uViewMode,uPart;uniform vec2 uShift;
out vec2 vP;out float vSide;out float vAlong;flat out vec3 vR;flat out float vEnd;flat out vec2 vFl;
/* least width on screen (px) in map view; satellite roads only ever get one pixel, and pale with it */
const float MP[10]=float[10](.55,.95,1.7,2.7,1.1,1.5,1.7,1.5,1.3,1.4);
void main(){
  float pc=cellPx(),raw=aA.w,k=uPart>3.5?mod(raw,128.):raw;vEnd=uPart>3.5?floor(raw/128.)/4096.:0.;int c=int(mod(k,16.)+.5);vFl=vec2(mod(floor(k/32.),2.),mod(floor(k/64.),2.));
  float hw=aA.z,mn=(uViewMode>.5?MP[min(c,9)]*.5:c==9?.6:.5)*pc,h=max(hw,mn);float sub=uPart<2.5?mod(floor(k/16.),2.):0.;
  if(uPart<.5)h=hw+.0045;else if(uPart<1.5)h+=max(pc*.9,min(hw*.35,.003));
  vec2 p=aP+aN*h+uShift;gl_Position=clip(p,0.);vP=p;vSide=aA.x;vAlong=aA.y;vR=vec3(float(c),hw/h,h);if(sub>.5)vR.x+=16.;
}`;
    /* uPart: 0 dusty shoulder under country roads, 1 map-view casing, 2 surface, 3 bridge deck, 4 lane markings */
    const FS_ROAD = GLSL_COMMON + CITY + `
in float vSide;in float vAlong;flat in vec3 vR;flat in float vEnd;flat in vec2 vFl;uniform float uPart;out vec4 o;
void main(){
  float pc=cellPx(),u=abs(vSide),hw=vR.z,d=u*hw;if(uGeo.x>.5&&geoMask(vP)<.5)discard;
  bool sub=vR.x>15.5;int c=int(sub?vR.x-15.5:vR.x+.5);vec3 col;float a=1.;
  if(uPart>2.5&&uPart<3.5){if(uCoastRough<-1.){o=vec4(0.,0.,0.,.34);return;}col=SAT?vec3(.60,.595,.575)*(.95+.08*nz(vP,3.,pc).r):vec3(.70,.69,.67);o=vec4(col,1.);return;}
  if(uPart>3.5){
    if(!SAT)discard;
    /* paint: centre lines, lane lines, stop lines and crossings, all fading in with real width */
    float x=vAlong,y=vSide*hw,m=0.,e=vEnd-x;vec3 W=vec3(.86,.86,.84),Y=vec3(.80,.66,.32);col=W;float dash=step(fract(x/.017),.42);
    if(c==0)m=line(y,.00028,pc)*step(fract(x/.014),.4)*.55;
    else if(c==1){m=line(y,.00032,pc)*step(fract(x/.02),.72);col=Y;}
    else if(c==2){float yy=line(abs(y)-.00055,.0003,pc);m=max(yy,line(abs(y)-.0048,.00028,pc)*dash);col=yy>.1?Y:W;}
    else if(c==3||c==4){float hh=hw;m=max(line(abs(y)-hh*.93,.0003,pc),max(line(abs(y)-hh*.36,.0003,pc),line(abs(y)-hh*.64,.0003,pc))*dash);}
    if(c<3){float t=min(vFl.x>.5?x:9.,vFl.y>.5?e:9.);if(t<.0052){float z=step(.5,fract(y/.0019))*step(.0012,t)*step(t,.0046)*step(u,.9);m=z*(1.-smoothstep(.0004,.0013,pc))*.9;col=W;}else if(t<.0068){float right=(vFl.x>.5&&x<e)?step(0.,y):step(y,0.);m=max(m*.0,right*step(u,.88)*.8);col=W;}}
    a=m*.78*(1.-smoothstep(.0022,.0045,pc));if(a<.01)discard;o=vec4(col*a,a);return;
  }
  if(c==9){if(landS(vP,pc,uCoastRough)>pc)discard;float per=max(.04,pc*16.);if(fract(vAlong/per)<.45)discard;col=SAT?vec3(.70,.88,.94):vec3(.20,.50,.70);a=.7;o=vec4(col*a,a);return;}
  if(!SAT){
    /* map view colours; railways are the usual striped line, metro a coloured one, subways dashed */
    vec3 cs=c==3?vec3(.85,.60,.27):c==4?vec3(.87,.66,.36):c==2?vec3(.83,.74,.50):c==5?vec3(.38,.40,.43):c==6?vec3(.10,.42,.70):c==7?vec3(.76,.24,.36):c==8?vec3(.50,.70,.82):vec3(.80,.785,.755);
    vec3 fl=c==3?vec3(.985,.80,.47):c==4?vec3(.99,.85,.58):c==2?vec3(1.,.935,.70):c==5||c==6?vec3(.97):c==7?vec3(.80,.30,.42):c==8?vec3(.66,.84,.93):vec3(1.);
    if(sub&&fract(vAlong/max(.03,pc*9.))<.42)discard;
    if(c==5||c==6)col=fract(vAlong/max(.035,pc*11.))<.5&&u<.62?fl:cs;else col=uPart<1.5?cs:fl;
    float far=c==0?1.-smoothstep(.05,.11,pc):c==1?1.-smoothstep(.16,.36,pc):c==2?1.-smoothstep(.7,1.3,pc):c==7?1.-smoothstep(.5,1.1,pc):1.;
    a=far*(uViewMode>2.5?.9:1.);if(uPart<1.5&&c<2)a*=.8*(1.-smoothstep(.016,.034,pc));if(a<.01)discard;o=vec4(col*a,a);return;
  }
  if(sub)discard;
  if(uPart<.5){a=.5*(1.-smoothstep(.62,1.,u));vec4 n=nz(vP,2.1,pc);a*=.6+.8*n.r;col=vec3(.60,.545,.43);o=vec4(col*a,a);return;}
  a=vR.y;
  if(c==5||c==6){
    float t=fract(vAlong/.0021),lf=1.-smoothstep(.0007,.0018,pc);col=vec3(.445,.41,.37)*(.9+.2*nz(vP,9.,pc).r);col=mix(col,vec3(.32,.28,.25),step(t,.42)*step(u,.72)*lf*.8);col=mix(col,vec3(.72,.72,.72),line(d-hw*.42,.00016,pc)*lf);if(c==6)col=mix(col,vec3(.66,.66,.65),smoothstep(.74,.8,u));a=max(a,.55);
  }else if(c==7){col=mix(vec3(.63,.62,.60),vec3(.44,.42,.40),step(u,.55)*(1.-smoothstep(.001,.003,pc)));a=max(a,.35);}
  else if(c==8){col=mix(vec3(.17,.30,.34),vec3(.24,.37,.38),nz(vP,3.,pc).r);col=mix(col,vec3(.60,.58,.54),smoothstep(.86,.92,u));}
  else{
    col=asphalt(vP,pc,c==3?.465:c==4?.45:c==2?.385:c==1?.395:.40);
    /* from far off, pavements, verges and traffic mix in and streets look paler than the tarmac itself */
    col=mix(col,c==3?vec3(.61,.59,.55):vec3(.575,.555,.515),.9*smoothstep(.0035,.02,pc));
    if(c==3){float md=1.-smoothstep(.0011,.0011+pc,d);col=mix(col,vec3(.60,.59,.565),md*.8*(1.-smoothstep(.01,.03,pc)));col*=1.-.07*smoothstep(.86,.97,u);}
    /* darker tracks where the wheels run */
    if(c<3)col*=1.-.05*(1.-smoothstep(.0002,.0012,abs(d-hw*.45)))*(1.-smoothstep(.001,.003,pc));
    a=mix(max(a,c==3?.6:c==2?.42:0.),1.,smoothstep(.75,1.,a));if(c<2)a*=.92;
  }
  if(c!=8)a*=1.;o=vec4(col*a,a);
}`;

    /* flat details on the ground: driveways, pitches, parking rows, pools */
    const VS_FLAT = VS_MAP + `in vec4 aI;in vec4 aJ;out vec2 vP;out vec2 vL;flat out vec4 vF;
void main(){int i=gl_VertexID;vec2 q=vec2(i==1||i==2||i==4?1.:-1.,i==2||i==4||i==5?1.:-1.);float hl=length(aI.zw);vec2 u=aI.zw/hl;vec2 p=aI.xy+aI.zw*q.x+vec2(-u.y,u.x)*aJ.x*q.y;gl_Position=clip(p,0.);vP=p;vL=q*vec2(hl,aJ.x);vF=vec4(hl,aJ.x,aJ.z,aJ.w);}`;
    const FS_FLAT = GLSL_COMMON + CITY + `
in vec2 vL;flat in vec4 vF;out vec4 o;
void main(){
  float pc=cellPx();int t=int(vF.z+.5);float sd=vF.w,a=uFade;vec2 h=vF.xy,q=vL,e=h-abs(q);vec3 c;
  if(!SAT){if(t==21)c=vec3(.70,.85,.62);else if(t==24)c=vec3(.62,.83,.93);else if(t==22)c=vec3(.90,.89,.875);else discard;o=vec4(c*a,a);return;}
  if(t==20)c=vec3(.56,.55,.53)*(.92+.14*sd);
  else if(t==21){
    float g=smoothstep(.45,.55,fract(q.x/h.x*3.5));c=mix(vec3(.31,.44,.21),vec3(.35,.49,.24),g)*(.94+.1*nz(vP,7.,pc).r);
    vec2 m=h*.9;float ln=max(line(abs(q.x)-m.x,.0003,pc)*step(abs(q.y),m.y),line(abs(q.y)-m.y,.0003,pc)*step(abs(q.x),m.x));ln=max(ln,max(line(q.x,.0003,pc)*step(abs(q.y),m.y),line(length(q)-h.y*.26,.0003,pc)));c=mix(c,vec3(.86,.89,.83),ln*.8*(1.-smoothstep(.002,.006,pc)));
  }else if(t==22){
    /* two rows of stalls with a lane between them; most stalls taken */
    c=asphalt(vP,pc,.43);float w=.0036,x=(q.x+h.x)/w,id=floor(x),fx=(fract(x)-.5)*w,rw=q.y>0.?1.:0.,yy=abs(q.y)-h.y*.66;float r=h21(ivec2(int(id)+int(sd*4096.),int(rw)+int(sd*911.))),lf=1.-smoothstep(.0011,.0032,pc);
    float st=line(abs(fx)-w*.5,.00016,pc)*step(abs(yy),h.y*.34);float car=step(abs(fx),.00125)*step(abs(yy+(r-.5)*.0008),.0029)*step(.28,r);float gl2=step(abs(fx),.001)*step(abs(abs(yy)-.0009),.0005)*car;
    float k=fract(r*13.7);vec3 cc=k<.32?vec3(.84):k<.52?vec3(.60,.61,.63):k<.74?vec3(.19,.20,.22):k<.84?vec3(.50,.16,.14):k<.94?vec3(.20,.30,.46):vec3(.62,.58,.50);
    vec3 near=mix(mix(c,vec3(.84),st*.6),mix(cc,vec3(.14,.16,.18),gl2*.7),car);c=mix(mix(c,vec3(.475),.55*step(h.y*.32,abs(q.y))),near,lf);
  }else if(t==23){c=sd<.45?vec3(.26,.42,.52):sd<.75?vec3(.30,.44,.33):vec3(.58,.38,.28);vec2 m=h*vec2(.8,.72);float ln=max(line(abs(q.x)-m.x,.00025,pc)*step(abs(q.y),m.y),line(abs(q.y)-m.y,.00025,pc)*step(abs(q.x),m.x));c=mix(c,vec3(.9),max(ln,line(q.x,.00025,pc)*step(abs(q.y),m.y))*.8);}
  else if(t==24){vec2 k=abs(q)-h*.74+.0008;float r=length(max(k,0.))-.0008,wt=1.-smoothstep(-pc,pc,r);c=mix(vec3(.70,.67,.62),vec3(.35,.66,.74)*(.95+.1*sd),wt);}
  else c=vec3(.52,.51,.48);
  a*=smoothstep(0.,pc,min(e.x,e.y)+pc*.5);o=vec4(c*a,a);
}`;

    /* ---------- buildings: each instance is a box; only the roof and the two walls that face the viewer are drawn ----------
       The view leans a little from the south, as aerial photographs do: roofs shift up the screen by LEAN × height and the
       south-facing walls show. The same box, flattened along the sun's direction, is its shadow. */
    const VS_SOLID = VS_MAP + `in vec4 aI;in vec4 aJ;uniform float uShadow,uViewMode;out vec2 vP;out vec3 vL;flat out vec4 vF;flat out vec4 vS;flat out vec2 vW;
const float LEAN=.30;const vec2 SUN=vec2(.62,.50);
void main(){
  int i=gl_VertexID%6,f=gl_VertexID/6;vec2 q=vec2(i==1||i==2||i==4?1.:-1.,i==2||i==4||i==5?1.:-1.);
  float hl=length(aI.zw),h=aJ.y;vec2 u=aI.zw,v=vec2(-u.y,u.x)/hl*aJ.x,dir=uShadow>.5?SUN:vec2(0.,1.);vec2 p;float z;vec2 n=vec2(0.);
  if(f==0){p=u*q.x+v*q.y;z=h;vL=vec3(q*vec2(hl,aJ.x),h);}
  else if(f==1){float s=dot(u,dir)>0.?1.:-1.;p=u*s+v*q.x;z=q.y>0.?h:0.;n=u/hl*s;vL=vec3(q.x*aJ.x,z,aJ.x);}
  else{float s=dot(v,dir)>0.?1.:-1.;p=v*s+u*q.x;z=q.y>0.?h:0.;n=v/aJ.x*s;vL=vec3(q.x*hl,z,hl);}
  bool flat2=uViewMode>.5&&uViewMode<1.5||uViewMode>2.5;
  vec2 w=aI.xy+p+(uShadow>.5?SUN*z:flat2?vec2(0.):vec2(0.,-LEAN*z));gl_Position=clip(w,uShadow>.5?0.:1.-2.*clamp(z/.7+.0005,0.,1.));
  vP=aI.xy+p;vF=vec4(float(f),aJ.z,aJ.w,h);vS=vec4(hl,aJ.x,u/hl);vW=n;
}`;
    const FS_SOLID = GLSL_COMMON + CITY + `
in vec3 vL;flat in vec4 vF;flat in vec4 vS;flat in vec2 vW;uniform float uShadow;out vec4 o;
/* one muted palette for the whole city: flat roofs in greys and tans, pitched roofs in browns, slates and a little clay */
const vec3 RF[8]=vec3[8](vec3(.64,.63,.61),vec3(.56,.555,.55),vec3(.70,.69,.665),vec3(.585,.55,.505),vec3(.50,.50,.505),vec3(.665,.635,.585),vec3(.76,.755,.74),vec3(.535,.50,.47));
const vec3 RP[8]=vec3[8](vec3(.45,.395,.355),vec3(.50,.43,.375),vec3(.41,.40,.40),vec3(.54,.425,.355),vec3(.375,.36,.355),vec3(.47,.45,.425),vec3(.565,.465,.385),vec3(.43,.42,.43));
const vec3 WL[6]=vec3[6](vec3(.68,.62,.54),vec3(.62,.50,.42),vec3(.74,.71,.66),vec3(.56,.54,.52),vec3(.66,.58,.48),vec3(.71,.69,.67));
void main(){
  if(uShadow>.5){o=vec4(.03,.045,.08,1.)*(.40*uFade);return;}
  float pc=cellPx(),f=vF.x,sd=vF.z,h=vF.w,a=uFade;int t=int(vF.y+.5);
  if(!SAT){if(f>.5)discard;vec2 e=vS.xy-abs(vL.xy);float b=1.-smoothstep(pc*.7,pc*1.3,min(e.x,e.y));vec3 c=mix(vec3(.875,.86,.835),vec3(.79,.77,.74),b*.8);a*=(uViewMode>2.5?.5:1.);o=vec4(c*a,a);return;}
  int k8=int(sd*7.99),k6=int(fract(sd*5.3)*5.99);float tn=.93+.14*fract(sd*17.3);vec3 c;
  if(f>.5){
    /* walls: brighter toward the sun, floors and windows when they are big enough to see */
    float x=vL.x,z=vL.y,fl=.0046;vec3 w=t==4?mix(vec3(.38,.46,.53),vec3(.50,.56,.60),fract(sd*3.1)):t==3||t==7?vec3(.70,.70,.69):t==8?vec3(.76,.76,.75):t==10?vec3(.62,.74,.72):WL[k6];
    float lit=.80-.24*vW.x-.10*vW.y;c=w*tn;float px=fl*.30/pc;
    if(t!=3&&t!=8){float wd=t==4?.0030:.0042,b=smoothstep(1.2,3.,px),win=step(.30,fract(z/fl))*step(fract(z/fl),.82)*step(.2,fract(x/wd))*step(fract(x/wd),.8);vec3 g=mix(vec3(.23,.28,.33),vec3(.42,.50,.56),h21(ivec2(int(floor(x/wd)),int(floor(z/fl))+int(sd*999.))));float cv=t==4?.62:.32;c=mix(c,mix(w*tn,g,cv*.62),1.-b);c=mix(c,mix(w*tn,g,win*.85),b);}
    c*=lit*(.80+.2*smoothstep(0.,.012,z));o=vec4(c*a,a);return;
  }
  vec2 q=vL.xy,s=vS.xy,ax=vS.zw,e=s-abs(q);float ed=min(e.x,e.y),nr=nz(vP,5.,pc).r,gr=nz(vP,41.,pc).a;
  if(t==1||t==2){
    /* pitched roofs: each slope lit by which way it faces */
    vec2 nrm=vec2(-ax.y,ax.x)*sign(q.y);if(t==2&&s.x-abs(q.x)<s.y-abs(q.y))nrm=ax*sign(q.x);c=RP[k8]*tn*(1.-.20*dot(nrm,normalize(vec2(.62,.5))));
    float rd=t==1?abs(q.y):max(abs(q.y)-0.,abs(s.x-abs(q.x)-(s.y-abs(q.y))));c*=1.+.07*(1.-smoothstep(0.,pc*1.5,t==1?rd:min(rd,max(abs(q.y),abs(q.x)-(s.x-s.y)))))*(1.-smoothstep(.0006,.002,pc));c*=.95+.09*gr;
  }else if(t==3||t==7||t==0&&s.x>.03){
    /* sheds and big retail: pale sheet roofs with ribs and skylights */
    c=(t==3?mix(vec3(.69,.70,.70),vec3(.60,.625,.645),step(.55,sd)):vec3(.74,.735,.72))*tn;float lf=1.-smoothstep(.0006,.0018,pc);c*=1.-.06*step(.8,fract(q.x/.0035))*lf;
    float sk=step(.42,fract(q.x/.016))*step(fract(q.x/.016),.58)*step(abs(abs(q.y)-s.y*.45),s.y*.2);if(t==3)c=mix(c,vec3(.80,.84,.86),sk*.7);else{ivec2 u=ivec2(floor(q/vec2(.017,.014)));vec2 r=fract(q/vec2(.017,.014))-.5;float un=step(.62,h21(u+ivec2(int(sd*977.),3)))*step(abs(r.x),.16)*step(abs(r.y),.16)*step(.006,ed);c=mix(c,vec3(.56,.57,.58),un*.8);}
    c*=.95+.08*nr;
  }else if(t==8){float r=length(q)/s.y;if(r>1.)discard;c=vec3(.77,.77,.76)*tn*(1.-.14*dot(q/s.y,vec2(.62,.5)))*(1.-.12*smoothstep(.88,.95,r));}
  else if(t==10){c=mix(vec3(.66,.76,.74),vec3(.80,.86,.85),step(.12,fract(q.x/.004)));c*=1.-.1*sign(q.y);}
  else if(t==6){c=vec3(.60,.595,.585)*tn;float l=step(.88,fract(q.x/.0036))*step(.35,abs(q.y)/s.y);c=mix(c,vec3(.80),l*.5*(1.-smoothstep(.0008,.002,pc)));}
  else if(t==9){vec2 nrm=vec2(-ax.y,ax.x)*sign(q.y);c=vec3(.42,.44,.45)*(1.-.22*dot(nrm,normalize(vec2(.62,.5))));}
  else{
    /* flat roofs: parapet, plant and stair heads, sometimes a planted terrace */
    c=(t==4?mix(vec3(.50,.52,.54),RF[k8],.45):t==11?vec3(.70,.665,.60):RF[k8])*tn*(.94+.09*nr+.05*gr);
    vec2 u1=(vec2(fract(sd*31.7),fract(sd*57.1))-.5)*s*.9,u2=(vec2(fract(sd*71.3),fract(sd*13.9))-.5)*s*1.1;vec2 r1=abs(q-u1)-min(s*.26,vec2(.0042,.0034)),r2=abs(q-u2)-min(s*.16,vec2(.0024,.0020));float d1=max(r1.x,r1.y),d2=max(r2.x,r2.y),lf=1.-smoothstep(.0009,.0026,pc);
    float sh=max(1.-smoothstep(-pc,pc,max(abs(q.x-u1.x-.0009)-min(s.x*.26,.0042),abs(q.y-u1.y-.0008)-min(s.y*.26,.0034))),0.);c*=1.-.20*sh*lf;c=mix(c,c*1.10+.02,(1.-smoothstep(-pc,pc,d1))*lf);c=mix(c,vec3(.48,.49,.50),(1.-smoothstep(-pc,pc,d2))*lf*.75);
    if(fract(sd*91.7)>.90)c=mix(c,vec3(.37,.43,.27),step(.0016,ed)*.7);
  }
  if(t!=8){float pr=1.-smoothstep(.0007,.0007+pc,ed);c=mix(c,t==1||t==2?c*.90:c*1.09+.015,pr*(1.-smoothstep(.0006,.0022,pc)));}
  o=vec4(c*a,a);
}`;

    /* trees: a soft lumpy crown, and its shadow in a pass of its own */
    const VS_TREE = VS_MAP + `in vec4 aI;uniform float uShadow;out vec2 vP;out vec2 vL;flat out vec2 vF;
void main(){int i=gl_VertexID;vec2 q=vec2(i==1||i==2||i==4?1.:-1.,i==2||i==4||i==5?1.:-1.);float r=aI.z;vec2 p=aI.xy+q*r*1.12+(uShadow>.5?vec2(.62,.5)*r*1.1:vec2(0.,-.12*r));gl_Position=clip(p,uShadow>.5?0.:-.02-r*8.);vP=aI.xy;vL=q*1.12;vF=vec2(aI.w,r);}`;
    const FS_TREE = GLSL_COMMON + CITY + `
in vec2 vL;flat in vec2 vF;uniform float uShadow;out vec4 o;
void main(){
  float pc=cellPx(),px=pc/vF.y,sd=vF.x,r=length(vL);vec2 q=vL*1.6+sd*vec2(37.,91.);float lf=1.-smoothstep(.12,.5,px),lm=mix(.5,vn(q*1.7)*.6+vn(q*3.9)*.4,lf),ed=.80+.30*lm,a=(1.-smoothstep(ed-max(px,.06),ed+max(px,.06)*.4,r))*uFade;if(a<.02)discard;
  if(uShadow>.5){a*=.34;o=vec4(vec3(.03,.045,.06)*a,a);return;}
  float g=nz(vP,1./3.7,pc).r;vec3 c=mix(vec3(.225,.295,.145),vec3(.335,.385,.195),clamp(fract(sd*7.7)*.7+g*.4,0.,1.));if(fract(sd*41.3)>.93)c=mix(c,vec3(.42,.37,.20),.6);
  c*=1.02-.26*dot(vL,vec2(.62,.5))+(lm-.5)*.55;o=vec4(c*a,a);
}`;

    /* ---------- landmarks: aerodrome surfaces, quays, ships, cranes and other things with a drawing of their own ---------- */
    const VS_POLY = VS_MAP + `in vec2 aPos;in vec4 aCol;in float aKind;in vec2 aUV;out vec4 vCol;flat out float vKind;out vec2 vUV;out vec2 vP;
void main(){gl_Position=clip(aPos,0.);vP=aPos;vCol=aCol;vKind=aKind;vUV=aUV;}`;
    const FS_POLY = GLSL_COMMON + `
in vec4 vCol;flat in float vKind;in vec2 vP;in vec2 vUV;uniform float uViewMode;out vec4 o;
float bx(vec2 p,vec2 c,vec2 h,float aa){vec2 d=abs(p-c)-h;return 1.-smoothstep(-aa,aa,max(d.x,d.y));}
float disc(vec2 p,vec2 c,float r,float aa){return 1.-smoothstep(r-aa,r+aa,length(p-c));}
/* hull outline in uv (x along the ship 0=stern..1=bow, y across): pointed bow, rounded stern */
float hullMask(vec2 uv,float bowStart,float aa){
  float x=uv.x,y=abs(uv.y-.5);float hw=.5;
  if(x>bowStart){float t=(x-bowStart)/(1.-bowStart);hw*=sqrt(max(0.,1.-t*t));}
  if(x<.06){float t=(.06-x)/.06;hw*=sqrt(max(0.,1.-t*t*.6));}
  return (1.-smoothstep(hw-aa*2.,hw,y))*step(0.,x)*step(x,1.);
}
const vec3 BOX_C[6]=vec3[6](vec3(.62,.27,.23),vec3(.26,.39,.55),vec3(.25,.45,.44),vec3(.68,.46,.25),vec3(.33,.45,.30),vec3(.62,.62,.64));
void main(){
  float pc=uGeo.x>.5?uGeo.z:1./(uView.z*uScale);
  int k=int(vKind+.5);
  bool sat=uViewMode<.5||(uViewMode>1.5&&uViewMode<2.5);
  vec2 aa2=fwidth(vUV);float aa=max(max(aa2.x,aa2.y),1e-4);
  float pSeed=fract(dot(vCol.rgb,vec3(12.9898,78.233,37.719))*43.5453);
  float pS2=fract(pSeed*7.13+.37);
  vec2 pOff=vec2(pSeed*17.3,pS2*23.9);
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
    vec3 col=uViewMode>.5?vec3(.76,.75,.72):vec3(.50,.49,.46)*(.72+.28*fbm(vP*70.,pc*70.,4)+.24*mix(.5,vn(vP*420.),1.-smoothstep(.0008,.003,pc)));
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
  float lod=1.-smoothstep(.5,1.2,pc);if(lod<.02)discard;
  vec3 col=(sat?vCol.rgb*(.94+.10*vn(vUV*10.+pOff)):vec3(.86,.845,.81));o=vec4(col*lod,lod);
}`;

    return { GEO_GLSL, GLSL_COMMON, VS_FULL, FS_MATERIAL, FS_TERRAIN, VS_RIVER, FS_RIVER, VS_GROUND, FS_GROUND, VS_ROAD, FS_ROAD, VS_FLAT, FS_FLAT, VS_SOLID, FS_SOLID, VS_TREE, FS_TREE, VS_POLY, FS_POLY };
  }

  /* The shared noise picture, 256 × 256, repeating: r and b are two smooth fractal fields whose values are evenly
     spread between 0 and 1 (so "noise above 0.7" covers 30% of the ground), g is a field of round tree crowns, a is
     fine grain. */
  function makeNoise() {
    const N = 256, out = new Uint8Array(N * N * 4), hash = (x, y, s) => { let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 2147483647 - 58); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
    const field = (seed, per0, oct, gain) => {
      const f = new Float32Array(N * N); let amp = 1;
      for (let o = 0, per = per0; o < oct; o++, per *= 2, amp *= gain) {
        const gx = new Float32Array(per * per), gy = new Float32Array(per * per); for (let i = 0; i < per * per; i++) { const a = hash(i % per, (i / per) | 0, seed + o * 17) * 6.283185; gx[i] = Math.cos(a); gy[i] = Math.sin(a); }
        for (let y = 0; y < N; y++) { const v = (y + 0.5) / N * per, iy = v | 0, fy = v - iy, sy = fy * fy * fy * (fy * (fy * 6 - 15) + 10), y0 = iy * per, y1 = ((iy + 1) % per) * per;
          for (let x = 0; x < N; x++) { const u = (x + 0.5) / N * per, ix = u | 0, fx = u - ix, sx = fx * fx * fx * (fx * (fx * 6 - 15) + 10), x1 = (ix + 1) % per; const a = gx[y0 + ix] * fx + gy[y0 + ix] * fy, b = gx[y0 + x1] * (fx - 1) + gy[y0 + x1] * fy, c = gx[y1 + ix] * fx + gy[y1 + ix] * (fy - 1), d = gx[y1 + x1] * (fx - 1) + gy[y1 + x1] * (fy - 1); f[y * N + x] += amp * (a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy); } }
      }
      return f;
    };
    const even = (f, ch) => { const idx = Float32Array.from(f).sort(), n = idx.length, K = 512, q = new Float32Array(K + 1); for (let i = 0; i <= K; i++) q[i] = idx[Math.min(n - 1, Math.floor(i / K * n))]; for (let i = 0; i < n; i++) { let a = 0, b = K; while (b - a > 1) { const m = (a + b) >> 1; if (q[m] <= f[i]) a = m; else b = m; } out[i * 4 + ch] = Math.round((a + (f[i] - q[a]) / ((q[b] - q[a]) || 1)) / K * 255); } };
    even(field(11, 4, 6, 0.52), 0); even(field(67, 4, 6, 0.52), 2);
    const C = 32, S = N / C; for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const cx = Math.floor(x / S), cy = Math.floor(y / S); let m = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const a = (cx + i + C) % C, b = (cy + j + C) % C, px = (cx + i + 0.15 + 0.7 * hash(a, b, 5)) * S, py = (cy + j + 0.15 + 0.7 * hash(a, b, 6)) * S, r = S * (0.42 + 0.34 * hash(a, b, 7)), d = Math.hypot(x + 0.5 - px, y + 0.5 - py) / r; if (d < 1) m = Math.max(m, Math.sqrt(1 - d * d) * (0.72 + 0.28 * hash(a, b, 8)) * (1 - 0.35 * ((x - px) * 0.62 + (y - py) * 0.5) / r)); } out[(y * N + x) * 4 + 1] = Math.min(255, Math.round(m * 235)); out[(y * N + x) * 4 + 3] = Math.floor(hash(x, y, 9) * 256); }
    return { size: N, data: out };
  }

  global.VMShaders = { build, makeNoise, ...build(121, 679) };
})(window);
