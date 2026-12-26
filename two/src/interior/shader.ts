import * as THREE from 'three';
import { MATS, type Kit } from './kit';
export const MAX_ROOMS = 24;
export type Uniforms = Record<string, THREE.IUniform>;
const N = Object.keys(MATS).length;
export function makeUniforms(kit: Kit): Uniforms {
  const m1: THREE.Vector4[] = [], m2: THREE.Vector4[] = [];
  for (const [l, , , r, me, n, d, w, k, s] of Object.values(MATS)) { m1.push(new THREE.Vector4(l, r, me, n)); m2.push(new THREE.Vector4(s, k, d, w)); }
  return { uTexA: { value: kit.texA }, uTexB: { value: kit.texB }, uGrunge: { value: kit.grunge }, uScreens: { value: kit.screens }, uDecals: { value: kit.decals }, uMat: { value: m1 }, uMat2: { value: m2 },
    uIrr: { value: null }, uDir: { value: null }, uVis: { value: null }, uCut: { value: null }, uWorld: { value: new THREE.Vector4() }, uTile: { value: 1.5 },
    uRoom: { value: Array.from({ length: MAX_ROOMS }, () => new THREE.Vector4()) }, uFill: { value: new THREE.Color(0.060, 0.078, 0.099) }, uTime: { value: 0 }, uCutOn: { value: 1 } };
}
const COMMON = /* glsl */`
uniform sampler2D uIrr,uDir,uVis; uniform vec4 uWorld; uniform float uTile,uTime; uniform vec3 uFill;
varying vec3 kW;
vec3 kInv(vec3 v){ return normalize((vec4(v,0.)*viewMatrix).xyz); }
struct KL { vec3 e; vec3 d; float occ; float vis; };
KL kLight(vec3 p, vec3 n, vec4 cell, bool wall){
  KL o; vec2 q=p.xz; if(wall){ vec2 c=(cell.xy+.5)*uTile; q=clamp(q+n.xz*.12,c-uTile*.44,c+uTile*.44); } else q+=n.xz*.2;
  vec2 uv=q*uWorld.xy; vec4 a=texture2D(uIrr,uv), b=texture2D(uDir,uv); o.e=a.rgb*mix(1.,.3,smoothstep(2.3,2.62,p.y)*step(n.y,.3)); o.d=b.xyz;
  o.occ=mix(1.,a.a, (1.-smoothstep(b.w+.05,b.w+.9,p.y))*.85);
  vec2 v=texture2D(uVis, wall?(cell.xy+.5)*uTile*uWorld.xy : p.xz*uWorld.xy).rg; o.vis=v.r; return o;
}
/* mean-direction diffuse: wraps as the light gets less directional */
vec3 kDiffuse(KL l, vec3 n, float ao){ float k=length(l.d); vec3 d=l.d/max(k,1e-3); float w=1.-k*.75; float lam=max(0.,(dot(n,d)+w)/(1.+w)); lam*=mix(1.,1.25,k);
  float seen=smoothstep(.55,1.,l.vis); vec3 e=l.e*lam*ao; float g=dot(e,vec3(.3,.59,.11)); e=mix(mix(vec3(g),e,.35)*.4,e,seen);
  vec3 f=uFill*(.78+.22*n.y+.10*n.x)*(.35+.65*ao)*mix(.55,1.,seen); return e+f; }
`;
const FRAG_PARS = /* glsl */`
#define KM ${N}
uniform highp sampler2DArray uTexA; uniform highp sampler2DArray uTexB; uniform sampler2D uGrunge,uScreens,uDecals; uniform highp sampler2D uCut; uniform vec4 uMat[KM]; uniform vec4 uMat2[KM]; uniform vec4 uRoom[${MAX_ROOMS}]; uniform float uCutOn;
varying vec2 kUv; varying vec2 kA; flat in vec4 kB; flat in vec4 kC; flat in vec2 kR;
${COMMON}
/* Long splinters: distance to the borders of a stretched, turned cell pattern. xy: where, z: 0 in the middle of a cell, 1 on a border. */
vec3 kIce(vec2 p){ vec2 i=floor(p), f=fract(p); float a=9., b=9.; vec2 at=vec2(0.); for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++){ vec2 c=vec2(x,y), h=fract(sin(vec2(dot(i+c,vec2(127.1,311.7)),dot(i+c,vec2(269.5,183.3))))*43758.5); float t=h.x*6.283; vec2 d=c+.15+.7*h-f; d=vec2(cos(t)*d.x+sin(t)*d.y,(cos(t)*d.y-sin(t)*d.x)*2.6); float q=dot(d,d); if(q<a){ b=a; a=q; at=h; } else if(q<b) b=q; } return vec3(at,1.-smoothstep(0.,.55,sqrt(b)-sqrt(a))); }
/* What a saw shows of a wall: skin, cable runs between ribs, blanket, the pressure hull, a gap and the outer shield. x along, y across (metres, + into the room). */
vec3 kSection(vec2 p, float kind, float dirt){
  float w=max(fwidth(p.y),.0016), lx=abs(fract(p.x*2.+.5)-.5)*.5; 
  #define BAND(a,b) (smoothstep(-w,w,p.y-(a))*smoothstep(-w,w,(b)-p.y))
  vec3 c=vec3(.035,.038,.042)*(.6+.8*dirt); vec3 st=vec3(.62,.64,.65)*(.65+.6*dirt);
  float end=smoothstep(.735,.75,abs(p.x));
  if(kind>.6&&kind<.9) return mix(c*3.,st*.8,BAND(.02,.06)+BAND(-.06,-.02));
  float rib=1.-smoothstep(.010,.010+w,lx);
  bool hull=kind>.9; float back=hull?-.03:0.;
  c=mix(c,vec3(.20,.21,.21),rib*BAND(back,.14));
  /* three runs of cable and a pipe, darker where a rib crosses over them */
  float over=1.-rib*.75;
  float y1=p.y-.112, y2=p.y-.082, y3=p.y-.042; float r1=.011,r2=.009,r3=.017;
  c=mix(c,vec3(.34,.22,.13)*(1.-.55*abs(y1)/r1),over*(1.-smoothstep(r1-w,r1+w,abs(y1))));
  c=mix(c,vec3(.13,.14,.15)*(1.6-.9*abs(y2)/r2),over*(1.-smoothstep(r2-w,r2+w,abs(y2))));
  c=mix(c,vec3(.40,.42,.42)*(1.-.6*abs(y3)/r3),over*(1.-smoothstep(r3-w,r3+w,abs(y3))));
  c=mix(c,st,BAND(.136,.154));
  if(kind>.4&&!hull){ c=mix(c,st*(.42+.12*step(.5,fract(p.x*9.))),BAND(.156,.38)); c=mix(c,st*.8,max(BAND(.262,.276),BAND(-.01,.02))); return mix(c,st*.8,1.-smoothstep(.0,.004+w,abs(abs(p.x)-.556)-.004)); }
  if(!hull) c=mix(c,st*.75,BAND(-.01,.012));
  else {
    c=mix(c,st*.55,BAND(-.045,-.028));
    float puff=.5+.5*cos(p.x*25.13); c=mix(c,vec3(.33,.27,.17)*(.45+.55*puff)*(.6+.8*dirt),BAND(-.205,-.048));
    c=mix(c,st*1.05,BAND(-.262,-.212)); c=mix(c,st*.45,rib*BAND(-.34,-.26)); c=mix(c,st*.8,BAND(-.36,-.342));
  }
  return mix(c,st*.42,end); }
float kHash(vec3 p){ p=fract(p*.3183+.1); p*=17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
vec3 kPerturb(vec3 N, vec2 nxy, vec2 uv){ vec3 q0=dFdx(-vViewPosition),q1=dFdy(-vViewPosition); vec2 s0=dFdx(uv),s1=dFdy(uv); vec3 a=cross(q1,N),b=cross(N,q0); vec3 T=a*s0.x+b*s1.x,B=a*s0.y+b*s1.y; float d=max(dot(T,T),dot(B,B)); float s=d==0.?0.:inversesqrt(d); return normalize(T*(nxy.x*s)+B*(nxy.y*s)+N*sqrt(max(.05,1.-dot(nxy,nxy)))); }
`;
/** The one material every kit piece uses. */
export function kitMaterial(u: Uniforms, env: THREE.Texture | null, decal = false): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ side: decal ? THREE.FrontSide : THREE.DoubleSide, envMap: env, transparent: decal, depthWrite: !decal, polygonOffset: decal, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  m.shadowSide = THREE.DoubleSide;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>
attribute vec4 aA,aB,aC; attribute vec2 aUv; varying vec2 kUv; varying vec2 kA; flat out vec4 kB; flat out vec4 kC; flat out vec2 kR; varying vec3 kW; uniform highp sampler2D uCut; uniform vec4 uWorld; uniform float uTile,uCutOn; uniform sampler2D uVis;
/* the most that is known of the two tiles an edge lies between */
float kDoorSeen(vec2 e){ ivec2 c=ivec2(e), a, b; int h=int(uWorld.w+.5), r=c.y-h; if((c.x&1)==0){ b=ivec2(c.x/2,r); a=b-ivec2(1,0); } else { b=ivec2(c.x/2,r); a=b-ivec2(0,1); } return max(a.x<0||a.y<0?0.:texelFetch(uVis,a,0).r,texelFetch(uVis,b,0).r); }`)
      .replace('#include <begin_vertex>', `vec3 transformed=position; kUv=aUv; kA=aA.xy/255.; kB=aB; kC=aC; kR=aA.zw;
#ifdef USE_INSTANCING
 vec2 it=floor(instanceMatrix[3].xz/uTile); kC=vec4(it,it);
#endif
 if(kR.y==6.&&kDoorSeen(kC.zw)<.01) transformed=vec3(0.,-60.,0.);
 /* 2: the cut along the top of a wall. 7: the same over a doorway, gone when the wall is lowered. */
 if(kR.y==2.||kR.y==7.){ transformed.y=mix(2.7,texelFetch(uCut,ivec2(kC.zw),0).r,uCutOn); if(kR.y==7.&&transformed.y<2.4) transformed.y=-.2;
#ifdef USE_INSTANCING
  transformed.y=min(transformed.y,2.1);
#endif
  transformed.y+=.004; }
`).replace('#include <project_vertex>', `#include <project_vertex>
 vec4 kw=vec4(transformed,1.);
#ifdef USE_INSTANCING
 kw=instanceMatrix*kw;
#endif
 kW=(modelMatrix*kw).xyz;`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + FRAG_PARS)
      .replace('#include <map_fragment>', /* glsl */`
 int id=int(kB.a*255.+.5); vec4 M=uMat[id],M2=uMat2[id]; bool isWall=kR.y==1.||kR.y==4.||kR.y==5.||kR.y==6., isCap=kR.y==2.||kR.y==7.;
 if(isWall&&uCutOn>.01){ float cut=mix(2.75,texelFetch(uCut,ivec2(kC.zw),0).r,uCutOn); if(kW.y>cut) discard; }
 if(kR.y==5.&&kW.y>2.702) discard;
 vec4 cell4=kC;
 if(kR.y==0.&&uCutOn>.01&&kW.y>.13){ float fd=texelFetch(uVis,ivec2(kC.xy),0).b*uCutOn; if(fd>.01){ ivec2 bp=ivec2(gl_FragCoord.xy)&3; int bx=bp.x^bp.y; if((float(((bx&1)<<3)|((bp.y&1)<<2)|(bx&2)|((bp.y&2)>>1))+.5)/16.<fd) discard; } }
 vec4 tA=texture(uTexA,vec3(kUv,M.x)), tB=texture(uTexB,vec3(kUv,M.x));
 vec3 Nw=kInv(vNormal); vec2 gu=abs(Nw.y)>.6?kW.xz:(abs(Nw.x)>.6?kW.zy:kW.xy);
 vec3 g=texture2D(uGrunge,gu*.31).rgb, g2=texture2D(uGrunge,gu*.083+.37).rgb;
 float kAo=kA.x, kMetal=tA.a*M.z, kRough=clamp(tB.b*M.y,.06,1.); vec3 kAlb=tA.rgb*mix(kB.rgb,vec3(1.),M2.w*step(.5,tA.a));
 ${decal ? 'vec4 dc=texture2D(uDecals,kUv); kAlb=dc.rgb*dc.rgb*.0+dc.rgb*.85; kMetal=0.; kRough=.6; diffuseColor.a=dc.a*smoothstep(.0,.35,1.-g.r*.75);' : ''}
 float wear=kA.y*M2.w*smoothstep(.34,.62,g.r*.55+g2.r*.35+g.g*.5); float scr=M2.w*smoothstep(.72,.95,g.g+g2.g*.25)*.5;
 kAlb=mix(kAlb,vec3(.42,.41,.39),max(wear,scr)); kMetal=mix(kMetal,.95,max(wear,scr)); kRough=mix(kRough,.36,wear);
 float up=smoothstep(.5,.95,Nw.y), low=1.-smoothstep(.0,.9,kW.y);
 float dirt=clamp((1.-kAo)*1.15*(.45+g.r)+ (1.-abs(Nw.y))*smoothstep(.35,.9,g.b*.7+g2.b*.6)*.5 + low*.30*g2.r + up*smoothstep(.3,.8,g2.r)*.45,0.,1.)*M2.z;
 dirt=min(dirt,1.); kAlb*=mix(vec3(1.),vec3(.30,.265,.225),dirt*.82); kMetal*=1.-dirt*.6; kRough=mix(kRough,.86,dirt*.7);
 kRough=clamp(kRough+(g.r-.35)*.22*M2.z,.08,1.);
 if(kR.y==6.) cell4.xy=floor((kW.xz+Nw.xz*.35)/uTile);
 vec2 frv=(isWall?(cell4.xy+.5)*uTile:kW.xz)*uWorld.xy; float fr=isCap||kR.y==5.?0.:texture2D(uVis,frv).g; float iceN=0.; if(fr>.01){ 
  /* Ice grows out of seams, corners and the foot of the walls, in needles with a bright rim and thin clear plates between them. */
  float foot=1.-texture2D(uIrr,frv).a; float base=g2.r*.55+g.r*.2+mix((1.-kAo)*.6+low*.5+kA.y*.2,foot*1.7+(1.-kAo)*.12-.1,up); float reach=base-mix(1.55,.46,fr);
  float needle=0., rimI=0.; if(reach>-.3){ vec3 K=kIce(gu*3.1), K2=kIce(gu*8.7+K.xy); needle=K.z*.6+K2.z*.4; float w=reach+(needle-.35)*.3*smoothstep(-.3,.1,reach); float f=smoothstep(-.02,.10,w); rimI=f*(1.-smoothstep(.06,.16,w))*needle; float body=smoothstep(.05,.6,w);
   kAlb=mix(kAlb,mix(kAlb*.55+vec3(.10,.125,.145),vec3(.60,.67,.73),clamp(body*.75+needle*body*.5,0.,1.)),f*.92); kAlb=mix(kAlb,vec3(.80,.87,.93),rimI*.55); kRough=mix(kRough,mix(.16,.5,needle),f); kMetal*=1.-f; iceN=f*(.35+.65*needle); }
 }
 bool back=!gl_FrontFacing; if(back){ kAlb=vec3(.012); kMetal=0.; kRough=1.; }
 diffuseColor.rgb=kAlb;
`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=kRough;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=kMetal;')
      .replace('#include <normal_fragment_maps>', `vec2 nxy=(tB.rg*2.-1.)*M.w; ${decal ? '' : 'if(!back) normal=kPerturb(normal,nxy+iceN*.35*(fract(vec2(iceN*7.3,iceN*11.9))-.5),kUv);'}`)
      .replace('#include <emissivemap_fragment>', /* glsl */`
 int kind=int(M2.y+.5); vec4 rm=uRoom[int(kR.x+.5)]; float h=kHash(floor(kW*41.)+kC.xyx);
 if(kind>0){ float e=0.; vec3 ec=kB.rgb;
  if(kind==1) e=kA.y>.75?rm.w:kA.y>.25?0.:rm.x; else if(kind==2) e=rm.y; else if(kind==3){ float pw=rm.z; float bl=h>.8?step(.5,fract(uTime*(.4+h)+h*9.)):1.; e=(h<.30+.7*pw?1.:0.)*bl*(h>.12?1.:0.); }
  else if(kind==4){ vec3 sc=${decal ? 'vec3(0.)' : 'texture2D(uScreens,kUv).rgb'}; float cellh=kHash(floor(vec3(kUv*4.,1.))+kC.xyy); float on=step(cellh,.12+.88*rm.z); ec=sc; e=on*(.9+.1*sin(uTime*37.+cellh*40.)); kRough=.25; }
  else if(kind==5) e=.6+.4*sin(uTime*.7+kW.x); else if(kind==6) e=1.;
  diffuseColor.rgb*=kind==4?.08:.5; totalEmissiveRadiance=ec*e*M2.x; }
 if(kind==7){ totalEmissiveRadiance=kB.rgb*M2.x; }
#ifdef USE_COLOR
 if(kind==7) totalEmissiveRadiance=vColor.rgb*M2.x;
#endif
`)
      .replace('#include <lights_fragment_maps>', '')
      .replace('#include <lights_fragment_end>', LIGHT_END.replace('KAO', 'kAo').replace('KCELL', 'cell4').replace('KWALL', 'isWall||isCap'))
      .replace('#include <opaque_fragment>', `outgoingLight*=smoothstep(0.,.5,kl.vis); if(isCap){ outgoingLight=kSection(kUv,kA.y,g.r)*(uFill*1.05+kl.e*.045)*mix(.62,1.,smoothstep(.55,1.,kl.vis))*smoothstep(0.,.5,kl.vis); } if(kR.y==5.){ outgoingLight=kAlb*vec3(.030,.034,.040)*(.4+.6*smoothstep(-.3,1.,kW.y))*smoothstep(0.,.5,kl.vis); } if(back) outgoingLight=vec3(.0016,.0018,.002)*smoothstep(0.,.5,kl.vis);\n#include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'kit' + (decal ? 'D' : '');
  return m;
}
const LIGHT_END = /* glsl */`
 vec3 kn=kInv(normal); KL kl=kLight(kW,kn,KCELL,KWALL); float kao=KAO; kao=mix(kao*kao,kao,.5)*kl.occ;
 vec3 kE=kDiffuse(kl,kn,kao);
 reflectedLight.directDiffuse*=mix(.55,1.,kao); reflectedLight.directSpecular*=mix(.4,1.,kao);
 reflectedLight.indirectDiffuse=kE*material.diffuseContribution;
 { /* highlight from the mean light direction */ float k=length(kl.d); vec3 L=normalize((viewMatrix*vec4(kl.d/max(k,1e-3),0.)).xyz); vec3 H=normalize(L+geometryViewDir); float a=max(material.roughness,.16); a*=a; float nh=saturate(dot(normal,H)),nl=saturate(dot(normal,L)),q=nh*nh*(a*a-1.)+1.; vec3 F=material.specularColorBlended+(1.-material.specularColorBlended)*pow(1.-saturate(dot(H,geometryViewDir)),5.);
   reflectedLight.directSpecular+=kl.e*smoothstep(.55,1.,kl.vis)*F*min(a*a/(3.14159*q*q)*.25/max(.1,nl+.1),6.)*nl*k*kao;
#ifdef ENVMAP_TYPE_CUBE_UV
   vec3 R=getIBLRadiance(geometryViewDir,normal,material.roughness); vec3 e2=(kl.e*mix(.3,1.,smoothstep(.55,1.,kl.vis))+uFill*1.6); float fr2=pow(1.-saturate(dot(normal,geometryViewDir)),5.)*(1.-material.roughness); reflectedLight.indirectSpecular=R*e2*(material.specularColorBlended+fr2*.5)*kao;
#endif
 }
`;
/** Lets any other MeshStandardMaterial (crew, creatures, loose items) take the same pre-traced room light and visibility. */
export function patchForLevel(m: THREE.MeshStandardMaterial, u: Uniforms, env: THREE.Texture | null): void {
  m.envMap = env; const prev = m.onBeforeCompile;
  m.onBeforeCompile = (s, r) => {
    prev?.call(m, s, r); for (const k of ['uIrr', 'uDir', 'uVis', 'uWorld', 'uTile', 'uTime', 'uFill']) s.uniforms[k] = u[k]!;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 kW;').replace('#include <project_vertex>', '#include <project_vertex>\n{ vec4 kw=vec4(transformed,1.);\n#ifdef USE_INSTANCING\n kw=instanceMatrix*kw;\n#endif\n kW=(modelMatrix*kw).xyz; }');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + COMMON).replace('#include <lights_fragment_maps>', '').replace('#include <lights_fragment_end>', LIGHT_END.replace('KAO', '1.').replace('KCELL', 'vec4(0.)').replace('KWALL', 'false'))
      .replace('#include <opaque_fragment>', 'outgoingLight*=smoothstep(0.,.5,kl.vis);\n#include <opaque_fragment>');
  };
  m.customProgramCacheKey = () => 'actor'; m.needsUpdate = true;
}
