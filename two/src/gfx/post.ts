import * as THREE from 'three';
/**
 * Shared film chain: HDR scene -> half-res AO + haze -> bloom pyramid -> grade (AgX), fringing, vignette, grain, camera feed.
 * Scene materials must output linear HDR: the chain renders into a half-float target, so leave renderer.toneMapping alone.
 */
export type Quality = 'low' | 'medium' | 'high';
export interface HazeSource {
  lamps: { pos: THREE.Vector3; dir: THREE.Vector3; color: THREE.Color; cos: number; range: number; power: number; /** Its shadow map (made for comparing) and the way from the world into it: beams stop at crates, walls and people. */ shadow?: { map: THREE.DepthTexture; m: THREE.Matrix4 } | null }[];
  windows: { pos: THREE.Vector3; n: THREE.Vector3 }[]; sunDir: THREE.Vector3; sunColor: THREE.Color;
  /** top-down light and visibility maps, one texel a tile: r seen, a air; size = (1/width, 1/depth, height, _) in metres */
  irr: THREE.Texture | null; vis: THREE.Texture | null; size: THREE.Vector4; density: number;
  /** The chain tells the deck here that it runs at its lowest quality. */
  coarse?: boolean;
}
export interface Look { exposure: number; bloom: number; ao: number; aoRadius: number; grain: number; vignette: number; fringe: number; saturation: number; contrast: number; /** shadow / highlight tint */ cool: number; feed: number }
export interface Post { look: Look; haze: HazeSource | null; setSize(w: number, h: number, dpr?: number): void; setQuality(q: Quality): void; render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, dt: number): void; dispose(): void }

const VS = 'varying vec2 v; void main(){ v=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }';
const DEPTH = `uniform highp sampler2D tDepth; uniform mat4 uInvP; vec3 viewPos(vec2 uv){ vec4 p=uInvP*vec4(vec3(uv,texture2D(tDepth,uv).r)*2.-1.,1.); return p.xyz/p.w; }`;
const AIR = /* glsl */`
varying vec2 v; ${DEPTH}
uniform mat4 uInvV; uniform vec2 uPx; uniform float uFrame,uRad,uAoK,uProj; uniform vec3 uCam;
uniform vec3 lP[4],lD[4],lC[4]; uniform vec2 lK[4]; uniform int nL,nW; uniform vec3 wP[8],wN[8]; uniform vec3 sD,sC; uniform sampler2D tIrr,tVis; uniform vec4 uSize; uniform float uDen;
uniform highp sampler2DShadow lS0,lS1,lS2,lS3; uniform mat4 lM[4]; uniform float lH[4];
float open(int i, vec3 p){ if(lH[i]<.5) return 1.; vec4 q=lM[i]*vec4(p,1.); vec3 c=q.xyz/q.w; c.z-=.0006; if(c.x<0.||c.y<0.||c.x>1.||c.y>1.) return 0.; return i==0?texture(lS0,c):i==1?texture(lS1,c):i==2?texture(lS2,c):texture(lS3,c); }
/* hard at the walls, which run between texels */
vec2 there(vec3 p){ ivec2 n=textureSize(tVis,0), q=ivec2(floor(p.xz*uSize.xy*vec2(n))); if(uSize.z<=0.) return vec2(1.); if(q.x<0||q.y<0||q.x>=n.x||q.y>=n.y||p.y>uSize.z) return vec2(0.); vec4 t=texelFetch(tVis,q,0); return vec2(smoothstep(.55,1.,t.r),t.a); }
float bayer(ivec2 p){ p&=3; int x=p.x^p.y; return (float(((x&1)<<3)|((p.y&1)<<2)|(x&2)|((p.y&2)>>1))+.5)/16.; }
float n3(vec3 p){ return .5+.25*sin(p.x*1.7+sin(p.z*1.3+uFrame*.02)*1.2)+.25*sin(p.z*2.3+p.y*2.9-uFrame*.013+sin(p.x*.9)*1.4); }
void main(){
  float j=bayer(ivec2(gl_FragCoord.xy)); vec3 P=viewPos(v); float far=length(P); vec3 dx=dFdx(P),dy=dFdy(P);
  vec2 px=uPx; vec3 l=P-viewPos(v-vec2(px.x,0.)),r=viewPos(v+vec2(px.x,0.))-P,d=P-viewPos(v-vec2(0.,px.y)),t=viewPos(v+vec2(0.,px.y))-P;
  vec3 N=normalize(cross(abs(l.z)<abs(r.z)?l:r,abs(d.z)<abs(t.z)?d:t));
  float ao=0.; float rp=min(uRad*uProj/-P.z,.16);
  for(int i=0;i<AO_N;i++){ float a=(float(i)+j)/float(AO_N), th=a*17.3+j*6.283; vec2 o=vec2(cos(th),sin(th)*ASPECT)*rp*a; vec3 q=viewPos(v+o)-P; float dd=dot(q,q); ao+=max(0.,dot(q,N)-.012-.002*-P.z)/(dd+.02)*step(dd,uRad*uRad*2.5); }
  ao=clamp(1.-ao*uAoK*uRad*2./float(AO_N),0.,1.); if(P.z<-400.) ao=1.;
  vec3 ro=uCam, rd=normalize((uInvV*vec4(P,0.)).xyz), sum=vec3(0.);
  for(int i=0;i<4;i++){ if(i>=nL) break; vec3 D=lD[i], w=ro-lP[i]; float c2=lK[i].x*lK[i].x, a=dot(rd,D), b=dot(w,D), A=a*a-c2, B=2.*(a*b-dot(rd,w)*c2), C=b*b-dot(w,w)*c2, disc=B*B-4.*A*C; if(disc<=0.) continue;
    float s=sqrt(disc), t0=(-B-s)/(2.*A), t1=(-B+s)/(2.*A); if(t0>t1){ float q=t0;t0=t1;t1=q; } bool f0=b+a*t0>0.; if(A<0.){ if(!f0) continue; } else { float tf=f0?t0:t1; if(a>0.){ t0=tf; t1=far; } else { t1=tf; t0=0.; } }
    t0=max(t0,0.); t1=min(t1,far); t1=min(t1,t0+lK[i].y*2.); if(t1<=t0) continue; float st=(t1-t0)/float(HZ_N); vec3 acc=vec3(0.);
    for(int k=0;k<HZ_N;k++){ vec3 p=ro+rd*(t0+st*(float(k)+j)), q=p-lP[i]; float dl=dot(q,D), d2=dot(q,q); float ca=dl/sqrt(d2+1e-5), e=clamp((ca-lK[i].x)/(1.-lK[i].x),0.,1.); if(e<=0.) continue; vec2 h=there(p); float k0=h.x*h.y; if(k0<=0.) continue; acc+=k0*open(i,p)*e*e*(.35+e)*n3(p*1.6)*1.7/(d2+2.6)*(1.-smoothstep(lK[i].y*.75,lK[i].y,dl)); }
    sum+=acc*st*lC[i]*uDen; }
  if(uSize.z>0.){ float ta=(uSize.z-ro.y)/rd.y, tb=(0.-ro.y)/rd.y; float t0=0.,t1=far; if(ro.y>uSize.z){ t0=max(ta,0.);} t1=min(t1,rd.y<0.?tb:ta>0.?ta:far); t1=min(t1,t0+26.); float st=max(0.,t1-t0)/float(HZ_N+4); vec3 acc=vec3(0.);
    for(int k=0;k<HZ_N+4;k++){ vec3 p=ro+rd*(t0+st*(float(k)+j)); vec2 uv=p.xz*uSize.xy; if(uv.x<0.||uv.y<0.||uv.x>1.||uv.y>1.) continue; vec2 h2=there(p); float vis=h2.x*h2.y; if(vis<=0.) continue; vec3 e=texture2D(tIrr,uv).rgb*.10;
      for(int i=0;i<8;i++){ if(i>=nW) break; vec3 q=p-wP[i]; float dn=dot(q,wN[i]), k2=dot(sD,wN[i]); if(dn<0.||dn>9.) continue; q-=sD*(dn/k2); vec2 h=vec2(abs(dot(q,vec3(wN[i].z,0.,-wN[i].x))),abs(q.y)); vec2 s=1.-smoothstep(vec2(.42,.33),vec2(.54,.45),h); e+=sC*s.x*s.y*(.6+.8*n3(p*2.)); }
      acc+=e*vis; }
    sum+=acc*st*uDen*1.6; }
  gl_FragColor=vec4(min(sum,vec3(40.)),ao);
}`;
const BLUR = /* glsl */`varying vec2 v; uniform sampler2D t; uniform vec2 uPx; ${DEPTH}
void main(){ float z=viewPos(v).z; vec4 s=vec4(0.); float w=0.; for(int y=0;y<4;y++) for(int x=0;x<4;x++){ vec2 o=(vec2(x,y)-1.5)*uPx; float k=1./(.02+abs(viewPos(v+o).z-z)/(.02*-z+.02)); s+=texture2D(t,v+o)*k; w+=k; } gl_FragColor=s/w; }`;
const DOWN = /* glsl */`varying vec2 v; uniform sampler2D t; uniform vec2 uPx; uniform float uT;
void main(){ vec4 c=vec4(0.); c+=texture2D(t,v)*.25; for(int i=0;i<4;i++){ vec2 o=vec2(i&1,i>>1)*2.-1.; vec4 a=texture2D(t,v+o*uPx); if(uT>0.) a/=1.+max(a.r,max(a.g,a.b))*.08; c+=a*.1875; } vec3 q=min(c.rgb,vec3(60.)); if(uT>0.){ float l=max(q.r,max(q.g,q.b)); q*=smoothstep(uT,uT*3.,l); } gl_FragColor=vec4(q,1.); }`;
const UP = /* glsl */`varying vec2 v; uniform sampler2D t; uniform vec2 uPx; uniform float uK;
void main(){ vec3 c=vec3(0.); for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++) c+=texture2D(t,v+vec2(x,y)*uPx).rgb*float((2-abs(x))*(2-abs(y)))/16.; gl_FragColor=vec4(c*uK,1.); }`;
const FINAL = /* glsl */`varying vec2 v; uniform sampler2D tS,tA,tB; uniform vec2 uRes; uniform float uTime,uExp,uBloom,uAo,uGrain,uVig,uFr,uSat,uCon,uCool,uFeed;
float h(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec3 agx(vec3 c){ const mat3 I=mat3(.842479062253094,.0423282422610123,.0423756549057051,.0784335999999992,.878468636469772,.0784336,.0792237451477643,.0791661274605434,.879142973793104);
 const mat3 O=mat3(1.19687900512017,-.0528968517574562,-.0529716355144438,-.0980208811401368,1.15190312990417,-.0980434501171241,-.0990297440797205,-.0989611768448433,1.15107367264116);
 c=I*max(c,1e-10); c=clamp((log2(c)+12.47393)/(4.026069+12.47393),0.,1.); vec3 x=c,x2=x*x,x4=x2*x2; c=15.5*x4*x2-40.14*x4*x+31.96*x4-6.868*x2*x+.4298*x2+.1191*x-.00232;
 float l=dot(c,vec3(.2126,.7152,.0722)); c=pow(max(c,0.),vec3(uCon)); l=dot(c,vec3(.2126,.7152,.0722)); c=l+(c-l)*uSat; return O*c; }
vec3 samp(vec2 uv){ vec4 a=texture2D(tA,uv); return texture2D(tS,uv).rgb*mix(1.,a.a,uAo)+a.rgb; }
void main(){
  vec2 uv=v; float fb=0.;
  if(uFeed>0.){ float ln=floor(v.y*300.), tt=floor(uTime*12.); float tear=step(.9965,h(vec2(floor(v.y*22.),tt)))*(h(vec2(tt,3.))-.5)*.06; uv.x+=(tear+(h(vec2(ln,tt))-.5)*.0011+ (mod(ln,2.)-.5)*.0007)*uFeed; vec2 blk=vec2(320.,300.)*vec2(uRes.x/uRes.y*.75,1.); uv=mix(uv,(floor(uv*blk)+.5)/blk,uFeed); vec2 mb=floor(uv*uRes/vec2(16.)); fb=(h(mb+tt)-.5); vec2 q=uv-.5; uv=.5+q*(1.+dot(q,q)*.10*uFeed); }
  vec2 d=uv-.5; float r2=dot(d,d); vec3 c; vec2 f=d*r2*uFr; c.r=samp(uv-f).r; c.g=samp(uv).g; c.b=samp(uv+f).b;
  c+=texture2D(tB,uv).rgb*uBloom; c*=uExp; c*=mix(1.,1./pow(1.+r2*1.5,2.),uVig);
  float l=dot(c,vec3(.2126,.7152,.0722)); c*=mix(vec3(1.),mix(vec3(.90,1.,1.13),vec3(1.035,1.,.95),smoothstep(.01,.6,l)),uCool);
  c=agx(c); vec2 g=gl_FragCoord.xy; float t=floor(uTime*24.); float n=(h(g+t*17.1)+h(g*.71+t*9.7)+h(floor(g*.5)+t*3.3)-1.5)*.67; float L=clamp(dot(c,vec3(.3,.59,.11)),0.,1.);
  if(uFeed>0.){ float m=min(1.,pow(L,.86)*1.35)+.022; m+=fb*.035*(.3+m)+n*.075; m*=.90+.10*step(.5,fract(v.y*150.)); m*=1.-r2*.9; m+=.02*smoothstep(.02,.0,abs(fract(v.y-uTime*.07)-.5)); vec3 fc=m*vec3(.93,1.,.965); c=mix(c,fc,uFeed); if(abs(uv.x-.5)>.5||abs(uv.y-.5)>.5) c=vec3(.004); }
  else c+=n*uGrain*(.35+1.1*sqrt(L)*(1.-L*.8));
  c+=(h(g+.5)-.5)/255.; gl_FragColor=vec4(clamp(c,0.,1.),1.);
}`;

export function createPost(renderer: THREE.WebGLRenderer, quality: Quality = 'high'): Post {
  let q = quality, W = 1, H = 1; const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
  const tri = new THREE.Mesh(geo); tri.frustumCulled = false; const sc = new THREE.Scene(); sc.add(tri);
  const V3 = (n: number) => Array.from({ length: n }, () => new THREE.Vector3());
  const mk = (fs: string, uniforms: Record<string, THREE.IUniform>, o: Partial<THREE.ShaderMaterialParameters> = {}) => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false, toneMapped: false, ...o });
  const black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); black.needsUpdate = true;
  const lit1 = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType); lit1.compareFunction = THREE.LessEqualCompare; lit1.needsUpdate = true;
  const air = mk(AIR, { tDepth: { value: null }, uInvP: { value: new THREE.Matrix4() }, uInvV: { value: new THREE.Matrix4() }, uPx: { value: new THREE.Vector2() }, uFrame: { value: 0 }, uRad: { value: 0.55 }, uAoK: { value: 1 }, uProj: { value: 1 }, uCam: { value: new THREE.Vector3() }, lP: { value: V3(4) }, lD: { value: V3(4) }, lC: { value: V3(4) }, lK: { value: Array.from({ length: 4 }, () => new THREE.Vector2()) }, nL: { value: 0 }, nW: { value: 0 }, wP: { value: V3(8) }, wN: { value: V3(8) }, sD: { value: new THREE.Vector3() }, sC: { value: new THREE.Vector3() }, tIrr: { value: black }, tVis: { value: black }, uSize: { value: new THREE.Vector4() }, uDen: { value: 0 }, lS0: { value: lit1 }, lS1: { value: lit1 }, lS2: { value: lit1 }, lS3: { value: lit1 }, lM: { value: Array.from({ length: 4 }, () => new THREE.Matrix4()) }, lH: { value: [0, 0, 0, 0] } }, { defines: { AO_N: 10, HZ_N: 8, ASPECT: '1.7778' } });
  const blur = mk(BLUR, { t: { value: null }, tDepth: { value: null }, uInvP: air.uniforms.uInvP!, uPx: { value: new THREE.Vector2() } }), down = mk(DOWN, { t: { value: null }, uPx: { value: new THREE.Vector2() }, uT: { value: 0 } }), up = mk(UP, { t: { value: null }, uPx: { value: new THREE.Vector2() }, uK: { value: 1 } }, { blending: THREE.AdditiveBlending, transparent: true });
  const fin = mk(FINAL, Object.fromEntries(['tS', 'tA', 'tB', 'uRes', 'uTime', 'uExp', 'uBloom', 'uAo', 'uGrain', 'uVig', 'uFr', 'uSat', 'uCon', 'uCool', 'uFeed'].map((k) => [k, { value: k === 'uRes' ? new THREE.Vector2() : 0 }])));
  let main!: THREE.WebGLRenderTarget, a0!: THREE.WebGLRenderTarget, a1!: THREE.WebGLRenderTarget, pyr: THREE.WebGLRenderTarget[] = [];
  const rt = (w: number, h: number, o: THREE.RenderTargetOptions = {}) => new THREE.WebGLRenderTarget(Math.max(1, w | 0), Math.max(1, h | 0), { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, ...o });
  const free = () => { for (const t of [main, a0, a1, ...pyr]) { t?.depthTexture?.dispose(); t?.dispose(); } };
  const alloc = () => { free(); const s = q === 'low' ? 0.75 : 1, w = W * s, h = H * s, half = q === 'high' ? 2 : 2.6; main = rt(w, h, { depthBuffer: true, samples: q === 'low' ? 0 : q === 'medium' ? 2 : 4, depthTexture: new THREE.DepthTexture(w | 0, h | 0, THREE.UnsignedIntType) }); a0 = rt(w / half, h / half); a1 = rt(w / half, h / half); pyr = [2, 4, 8, 16, 32, 64].slice(0, q === 'low' ? 4 : 6).map((k) => rt(w / k, h / k)); air.defines.AO_N = q === 'high' ? 12 : q === 'medium' ? 8 : 5; air.defines.HZ_N = q === 'high' ? 8 : q === 'medium' ? 6 : 4; air.defines.ASPECT = (W / H).toFixed(4); air.needsUpdate = true; };
  const pass = (m: THREE.Material, t: THREE.WebGLRenderTarget | null) => { tri.material = m; renderer.setRenderTarget(t); renderer.render(sc, cam); };
  let time = 0, frame = 0;
  const lost = (): void => { const u = air.uniforms; for (let k = 0; k < 4; k++) { u.lH!.value[k] = 0; u[`lS${k}`]!.value = lit1; } };
  const post: Post = {
    look: { exposure: 1, bloom: 0.09, ao: 0.85, aoRadius: 0.55, grain: 0.045, vignette: 0.55, fringe: 0.005, saturation: 0.92, contrast: 1.12, cool: 0.8, feed: 0 }, haze: null,
    setSize(w, h, dpr = 1) { W = Math.round(w * dpr); H = Math.round(h * dpr); alloc(); }, setQuality(n) { q = n; alloc(); },
    render(scene, camera, dt) {
      time += dt; frame++; const auto = renderer.autoClear, tm = renderer.toneMapping; renderer.toneMapping = THREE.NoToneMapping; renderer.autoClear = true; renderer.setRenderTarget(main); renderer.render(scene, camera); renderer.autoClear = false;
      const L = post.look, u = air.uniforms; const k = L.aoRadius; u.tDepth!.value = blur.uniforms.tDepth!.value = main.depthTexture; u.uInvP!.value.copy(camera.projectionMatrixInverse); u.uInvV!.value.copy(camera.matrixWorld); u.uCam!.value.setFromMatrixPosition(camera.matrixWorld); u.uPx!.value.set(1 / main.width, 1 / main.height); u.uFrame!.value = frame; u.uRad!.value = k; u.uProj!.value = camera.projectionMatrix.elements[0]! * 0.5; u.uAoK!.value = 1;
      const z = post.haze; if (!z) lost(); u.nL!.value = 0; u.nW!.value = 0; u.uSize!.value.set(0, 0, 0, 0);
      if (z) { u.uDen!.value = z.density; let n = 0; for (const l of z.lamps) { if (n > 3 || l.power <= 0) continue; u.lP!.value[n].copy(l.pos); u.lD!.value[n].copy(l.dir); u.lC!.value[n].set(l.color.r, l.color.g, l.color.b).multiplyScalar(l.power); u.lK!.value[n].set(l.cos, l.range); const sh = l.shadow; u.lH!.value[n] = sh ? 1 : 0; u[`lS${n}`]!.value = sh ? sh.map : lit1; if (sh) u.lM!.value[n].copy(sh.m); n++; } for (let k = n; k < 4; k++) { u.lH!.value[k] = 0; u[`lS${k}`]!.value = lit1; } u.nL!.value = n; z.windows.slice(0, 8).forEach((w, i) => { u.wP!.value[i].copy(w.pos); u.wN!.value[i].copy(w.n); }); u.nW!.value = Math.min(8, z.windows.length); u.sD!.value.copy(z.sunDir); u.sC!.value.set(z.sunColor.r, z.sunColor.g, z.sunColor.b); if (z.irr && z.vis) { u.tIrr!.value = z.irr; u.tVis!.value = z.vis; u.uSize!.value.copy(z.size); } }
      pass(air, a0); blur.uniforms.t!.value = a0.texture; blur.uniforms.uPx!.value.set(1 / a0.width, 1 / a0.height); pass(blur, a1);
      let src: THREE.WebGLRenderTarget = main; pyr.forEach((p, i) => { down.uniforms.t!.value = src.texture; down.uniforms.uPx!.value.set(1 / src.width, 1 / src.height); down.uniforms.uT!.value = i ? 0 : 1.1 / Math.max(L.exposure, 0.01); pass(down, p); src = p; });
      for (let i = pyr.length - 1; i > 0; i--) { up.uniforms.t!.value = pyr[i]!.texture; up.uniforms.uPx!.value.set(1 / pyr[i]!.width, 1 / pyr[i]!.height); up.uniforms.uK!.value = 0.8; pass(up, pyr[i - 1]!); }
      const f = fin.uniforms; f.tS!.value = main.texture; f.tA!.value = a1.texture; f.tB!.value = pyr[0]!.texture; f.uRes!.value.set(W, H); f.uTime!.value = time % 512; f.uExp!.value = L.exposure; f.uBloom!.value = L.bloom; f.uAo!.value = L.ao; f.uGrain!.value = L.grain; f.uVig!.value = L.vignette; f.uFr!.value = L.fringe; f.uSat!.value = L.saturation; f.uCon!.value = L.contrast; f.uCool!.value = L.cool; f.uFeed!.value = L.feed;
      pass(fin, null); renderer.autoClear = auto; renderer.toneMapping = tm;
    },
    dispose() { free(); for (const m of [air, blur, down, up, fin]) m.dispose(); geo.dispose(); black.dispose(); lit1.dispose(); },
  };
  return post;
}
