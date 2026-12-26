import * as THREE from 'three';

/** One shared program for every suit; what differs between figures is only uniforms. */
export interface SuitLook {
  /** identity colour of the sleeve bands, thigh bands and pack strap */
  ident: THREE.ColorRepresentation;
  /** 0 laundered .. 1 as worn .. 1.6 filthy */
  dirt: number;
  /** 0..1 */
  frost: number;
  burn: number;
  /** ripped outer cloth, aluminised film showing */
  tear: number;
  /** shifts all patterns so no two suits match */
  seed: number;
  /** dye of the outer cloth */
  cloth: THREE.ColorRepresentation;
  /** 0 the white cloth as made .. 1 dyed through */
  dye: number;
  /** how far sun and washing have taken the dye out again, 0..1 */
  fade: number;
  /** true: only the band on the left upper arm carries the identity colour */
  oneBand: boolean;
}

export interface SuitTextures {
  color: THREE.Texture; normal: THREE.Texture; orm: THREE.Texture; mask: THREE.Texture; noise: THREE.Texture;
}

const PARS = /* glsl */ `
varying vec3 vRest; varying vec3 vRestN;
uniform sampler2D uMask, uNoise; uniform vec3 uIdent, uCloth; uniform float uDirt, uFrost, uBurn, uTear, uSeed, uDye, uFade, uOne;
vec3 suitNoise(float k){
  vec2 o = vec2(uSeed*.37, uSeed*.71);
  vec3 a = texture2D(uNoise, vRest.zy*k+o).rgb, b = texture2D(uNoise, vRest.xy*k+o+.4).rgb;
  return mix(a, b, smoothstep(.35, .65, abs(vRestN.z)));
}
float gFrost, gRip, gBurn, gDirt, gCloth, gLip, gPull; vec2 gIce, gWeave; float gFar;
// details are laid on in metres of cloth, along the nearest of the three axes: one scale everywhere on the suit
vec3 gAx;
vec2 onCloth(vec3 p){ return gAx.z > .5 ? p.xy : gAx.x > .5 ? p.zy : p.xz; }
float hoar(float k, vec2 o){ return textureGrad(uNoise, onCloth(vRest)*k+o, onCloth(dFdx(vRest))*k, onCloth(dFdy(vRest))*k).a*1.111-.111; }
const float THREAD = 620.;      // threads to a metre: a pitch of 1.6 mm
// plain weave: each thread is a small ridge that passes over one and under the next
vec2 weave(vec2 p){ vec2 c = p*THREAD, f = fract(c)-.5; return mod(floor(c.x)+floor(c.y), 2.) > .5 ? vec2(f.x*2.1, -f.y*.7) : vec2(-f.x*.7, f.y*2.1); }
`;

export function suitMaterial(t: SuitTextures, look: SuitLook): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map: t.color, normalMap: t.normal, aoMap: t.orm, roughness: 1, metalness: 1, aoMapIntensity: 1, side: THREE.DoubleSide });
  const u = {
    uMask: { value: t.mask }, uNoise: { value: t.noise }, uIdent: { value: new THREE.Color(look.ident) }, uCloth: { value: new THREE.Color(look.cloth) },
    uDirt: { value: look.dirt }, uFrost: { value: look.frost }, uBurn: { value: look.burn }, uTear: { value: look.tear }, uSeed: { value: look.seed }, uDye: { value: look.dye }, uFade: { value: look.fade }, uOne: { value: look.oneBand ? 1 : 0 },
  };
  m.userData['u'] = u;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRest; varying vec3 vRestN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position; vRestN = normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + PARS)
      .replace('#include <map_fragment>', /* glsl */ `#include <map_fragment>
      vec3 mk = texture2D(uMask, vMapUv).rgb; gCloth = smoothstep(.15, .45, mk.b); float near = clamp(mk.b*2.-1., 0., 1.), cav; vec3 orm = texture2D(aoMap, vAoMapUv).rgb; cav = orm.r;
      vec3 nA = suitNoise(.62), nB = suitNoise(3.1);
      { vec3 an = abs(vRestN)+(nB.rgb-.5)*.12; gAx = an.z >= an.x && an.z >= an.y ? vec3(0., 0., 1.) : an.x >= an.y ? vec3(1., 0., 0.) : vec3(0., 1., 0.); }
      // threads thinner than a pixel are left out: this is what stops the cloth from shimmering
      gFar = smoothstep(.18, .55, THREAD*max(length(onCloth(dFdx(vRest))), length(onCloth(dFdy(vRest)))));
      gWeave = weave(onCloth(vRest))*(1.-gFar);
      // where a joint pulls the skin out like rubber, relief and seam frost would smear into streaks
      gPull = smoothstep(1.5, 2.8, max(length(dFdx(vViewPosition))/max(length(dFdx(vRest)), 1e-6), length(dFdy(vViewPosition))/max(length(dFdy(vRest)), 1e-6))); near *= 1.-gPull; cav = mix(cav, .8, gPull);
      float lum = dot(diffuseColor.rgb, vec3(.33)), band = smoothstep(.3, .7, mk.r), arm = mix(1., smoothstep(.20, .21, vRest.x)*step(1.2, vRest.y), uOne);
      if (uDye > 0.) {
        // dye goes where light and washing reach it least: folds and seams keep it, shoulders and ridges have lost it
        float sun = clamp(.16+.44*(vRestN.y*.5+.5)+.80*(nA.r-.5)+.30*(nB.r-.5)+.55*(cav-.78)-.25*near, 0., 1.)*uFade;
        vec3 deep = uCloth*vec3(.60, .50, .44), pale = mix(uCloth, vec3(.43, .385, .32), .72);
        vec3 dye = mix(mix(deep, uCloth, smoothstep(0., .34, sun)), pale, smoothstep(.26, .92, sun));
        dye = mix(dye, vec3(.50, .465, .41), smoothstep(.70, .98, nB.g*.45+nA.b*.2+cav*.35)*.42*uFade);      // rubbed through to the undyed core of the thread
        dye = mix(dye, vec3(dot(dye, vec3(.36, .5, .14))), .20*uFade);
        dye *= (.93+.14*nB.b)*mix(1., .86, step(vRest.y, 1.0)*uFade);                                        // trousers and jacket were not dyed in one vat
        diffuseColor.rgb = mix(diffuseColor.rgb, dye*(lum/.70), gCloth*uDye*(1.-band));
      }
      diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(.46, .455, .44)*mix(vec3(1.), uCloth*1.7, uDye*.5), uIdent, arm)*(lum/.33)*.62*(1.-.25*(1.-cav)), band);
      diffuseColor.rgb *= 1.+(gWeave.x+gWeave.y)*.10*gCloth;
      diffuseColor.rgb *= 1.-(1.-gCloth)*(1.-band)*min(uDirt, 1.3)*(.30+.25*nB.r)*smoothstep(.2, .45, lum);
      diffuseColor.rgb *= 1.-uDye*(1.-gCloth)*(1.-band)*.38*smoothstep(.2, .45, lum);      // handled metal and plastic go dull before cloth does
      // worn-in grime: starts in the mask, broken up by grain
      gDirt = clamp((mk.g*uDirt)*(.62+.75*nB.r)+max(0., uDirt-1.)*(nA.r-.35)*.9, 0., 1.);
      gDirt = smoothstep(.02, 1., gDirt);
      // old wet patches: a dull stain with a darker tide line where it dried
      { float w = nA.r*.8+nB.r*.2+(1.-smoothstep(.2, 1.2, vRest.y))*.10, wet = smoothstep(.700, .715, w), line = exp(-pow((w-.708)/.0085, 2.)); float k = clamp(uDirt-.45, 0., 1.)*gCloth;
        diffuseColor.rgb *= mix(vec3(1.), vec3(.70, .61, .50), wet*k*.62)*(1.-.40*line*k*(.5+nB.b)); }
      diffuseColor.rgb *= mix(vec3(1.), vec3(.085,.068,.052), pow(gDirt, .85));
      // scorch
      float side = dot(vRest-vec3(0., 1.05, .1), vec3(sin(uSeed*2.1), .25, cos(uSeed*2.1)*.6+.5));      // the flash came from one side
      float hot = nA.r*.30+nB.r*.20+.10*nB.g+clamp(.5+side*1.15, 0., 1.)*.42; gBurn = uBurn > 0. ? smoothstep(1.02-uBurn, 1.20-uBurn, hot) : 0.;
      float ring = uBurn > 0. ? smoothstep(.90-uBurn, 1.04-uBurn, hot)*(1.-gBurn) : 0.;
      diffuseColor.rgb = mix(diffuseColor.rgb*mix(vec3(1.), vec3(.42,.27,.15), ring), vec3(.011,.0105,.010)*(.6+nB.b), gBurn);
      // ripped cloth: long tears, an edge that has come apart into threads, dark film underneath
      gRip = 0.; gLip = 0.;
      if (uTear > 0.) {
        vec2 cp = onCloth(vRest), o = vec2(uSeed*.53, uSeed*.19);
vec3 t1 = texture2D(uNoise, cp*vec2(1.05, .46)+o).rgb, t2 = texture2D(uNoise, cp*5.+o).rgb;
        float warp = texture2D(uNoise, cp*vec2(24., 1.3)).b, weft = texture2D(uNoise, cp*vec2(1.5, 20.)).b, thread = mix(warp, weft, smoothstep(.4, .6, t2.r));
        // few and long: only where the slow noise allows it at all, and then wide open
        float open = smoothstep(.60, .74, t1.r*.55+nA.r*.45+uTear*.085)*gCloth, crack = t1.g+(t2.g-.5)*.05, at = mix(1.08, .952-.035*uTear, open);
        gRip = smoothstep(at-.003, at+.005, crack+(thread-.5)*.040*(1.-gFar*.7));
        gLip = smoothstep(at-.045, at-.002, crack)*(1.-gRip)*open;
        float hang = gRip*smoothstep(.66, .80, warp)*(1.-smoothstep(at+.004, at+.036, crack));       // single threads across the hole
        vec3 under = vec3(.115, .108, .092)*(.35+1.1*t2.b)*mix(.35, 1., smoothstep(at, at+.03, crack));
        diffuseColor.rgb = mix(diffuseColor.rgb*(1.-.34*gLip), under, gRip);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.46, .42, .36), hang*.8); gRip *= 1.-hang;
      }
      // hoar frost: needles that start at seams, hems and joints and grow out over the cloth
      gFrost = 0.; gIce = vec2(0.);
      if (uFrost > 0.) {
        float up = vRestN.y*.5+.5, root = max(near, (1.-cav)*1.1*(1.-gCloth*.4)+.25*(1.-gCloth));
        float cover = clamp(root*.50+up*up*.30+(nA.r-.5)*.62+(nB.r-.5)*.20+gLip*.35+uFrost*1.05-.90, 0., .97)*(1.-gRip*.6);
        vec2 so = vec2(uSeed*.29, uSeed*.83); float v1 = hoar(6.5, so), v2 = hoar(17., so.yx), v = max(v1, v2*.93), th = 1.-cover;
        float soft = mix(.16, .60, gFar), ice = smoothstep(th-soft*.3, th+soft*.7, v), core = smoothstep(.62, 1., cover);
        const float E = .0022; vec2 g1 = vec2(v1)-vec2(hoar(6.5, so+vec2(E, 0.)), hoar(6.5, so+vec2(0., E))), g2 = vec2(v2)-vec2(hoar(17., so.yx+vec2(E, 0.)), hoar(17., so.yx+vec2(0., E)));
        gFrost = ice*(.34+.50*smoothstep(0., .5, v-th))+core*.35*(1.-ice); gIce = clamp((g1+g2)*2.6, -1., 1.)*ice;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.47, .505, .53)*(.60+.50*v), gFrost*.92);
      }`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = roughness*orm.g;      // read once: a second and third sampler for the same picture would break the limit of 16
      roughnessFactor = mix(roughnessFactor, .93, gBurn*.8+gDirt*.3); roughnessFactor = mix(roughnessFactor, .48, gRip); roughnessFactor = mix(roughnessFactor, .42+.2*gFar, gFrost);`)
      .replace('#include <metalnessmap_fragment>', `float metalnessFactor = metalness*orm.b;
      metalnessFactor *= (1.-gDirt*.6)*(1.-gFrost)*(1.-gBurn); metalnessFactor = mix(metalnessFactor, .30, gRip);`)
      .replace('#include <normal_fragment_maps>', /* glsl */ `
      { vec3 mapN = texture2D(normalMap, vNormalMapUv).xyz*2.-1.;
        vec2 w = gWeave*gCloth*.42*(1.-gRip)*(1.-gFrost*.8);
        vec2 g = (suitNoise(9.).bg-.5)*(gRip*.8)+gIce*.9+gLip*(suitNoise(14.).rb-.5)*1.1;
        normal = normalize(tbn*vec3(mapN.xy*normalScale*(1.-.85*gPull)+w+g, mapN.z)); }`)
      .replace('#include <opaque_fragment>', `
      // cloth scatters light back at grazing angles
      { float fz = pow(1.-saturate(dot(normal, normalize(vViewPosition))), 3.); outgoingLight += reflectedLight.directDiffuse*fz*.35*gCloth*(1.-gBurn); }
      if (!gl_FrontFacing) outgoingLight *= .09;      // the inside of a cuff is dark, and no lit rim creeps round the outline
      #include <opaque_fragment>`);
  };
  m.defines = { ...m.defines, SUIT_CLOTH: 3 };      // keeps this program apart even where the level gives every figure one cache key
  m.customProgramCacheKey = () => 'suit-3';
  return m;
}

export function applyLook(m: THREE.MeshStandardMaterial, look: SuitLook): void {
  const u = m.userData['u'] as Record<string, THREE.IUniform>;
  (u['uIdent']!.value as THREE.Color).set(look.ident);
  u['uDirt']!.value = look.dirt; u['uFrost']!.value = look.frost; u['uBurn']!.value = look.burn; u['uTear']!.value = look.tear; u['uSeed']!.value = look.seed;
  (u['uCloth']!.value as THREE.Color).set(look.cloth); u['uDye']!.value = look.dye; u['uFade']!.value = look.fade; u['uOne']!.value = look.oneBand ? 1 : 0;
}

/** 'gold': the sun visor, opaque. 'clear': glass you can almost see into, iced from the rim. */
export function visorMaterial(t: SuitTextures, kind: 'gold' | 'clear', frost: number, seed: number): THREE.MeshStandardMaterial {
  const clear = kind === 'clear';
  const m = new THREE.MeshStandardMaterial({ color: clear ? 0x0b0d0e : 0x6b4a22, metalness: clear ? 0 : 1, roughness: clear ? .07 : .10, transparent: clear, opacity: clear ? .34 : 1, envMapIntensity: clear ? 1 : 1.15 });
  const u = { uNoise: { value: t.noise }, uFrost: { value: frost }, uSeed: { value: seed } };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRest;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vRest; uniform sampler2D uNoise; uniform float uFrost, uSeed; float ice;')
      .replace('#include <map_fragment>', /* glsl */ `
      vec3 a = texture2D(uNoise, vRest.xy*2.3+uSeed).rgb, b = texture2D(uNoise, vRest.xy*9.1+uSeed*.3).rgb;
      vec2 c = (vRest.xy-vec2(0.,1.705))/vec2(.182,.140); float rim = dot(c, c);
      ice = uFrost > 0. ? smoothstep(1.15-uFrost, 1.75-uFrost, rim*.75+a.r*.55+b.g*.32-c.y*.18)*(.72+.28*b.b) : 0.;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.27,.30,.325), ice); diffuseColor.a = mix(diffuseColor.a, .90, ice);`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = roughness;
      float smear = smoothstep(.45, .95, a.r)*.10+smoothstep(.90, .985, b.g)*.16; roughnessFactor = mix(roughnessFactor+smear, .74, ice);`)
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metalness*(1.-ice);');
  };
  m.defines = { ...m.defines, SUIT_VISOR: clear ? 2 : 1 };
  m.customProgramCacheKey = () => 'visor-' + kind;
  return m;
}

/** Painted metal with occlusion, roughness and metalness in one picture, read through one sampler. */
export function ormMaterial(map: THREE.Texture, normalMap: THREE.Texture, orm: THREE.Texture): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map, normalMap, aoMap: orm, metalness: 1, roughness: 1 });
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace('#include <roughnessmap_fragment>', 'vec3 orm = texture2D(aoMap, vAoMapUv).rgb; float roughnessFactor = roughness*orm.g;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metalness*orm.b;');
  };
  m.defines = { ...m.defines, SUIT_ORM: 1 }; m.customProgramCacheKey = () => 'orm'; return m;
}
