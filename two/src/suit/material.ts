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
}

export interface SuitTextures {
  color: THREE.Texture; normal: THREE.Texture; orm: THREE.Texture; mask: THREE.Texture; weave: THREE.Texture; noise: THREE.Texture;
}

const PARS = /* glsl */ `
varying vec3 vRest; varying vec3 vRestN;
uniform sampler2D uMask, uWeave, uNoise; uniform vec3 uIdent; uniform float uDirt, uFrost, uBurn, uTear, uSeed;
vec3 suitNoise(float k){
  vec2 o = vec2(uSeed*.37, uSeed*.71);
  vec3 a = texture2D(uNoise, vRest.zy*k+o).rgb, b = texture2D(uNoise, vRest.xy*k+o+.4).rgb;
  return mix(a, b, smoothstep(.35, .65, abs(vRestN.z)));
}
float gFrost, gRip, gBurn, gDirt, gCloth;
`;

export function suitMaterial(t: SuitTextures, look: SuitLook): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map: t.color, normalMap: t.normal, aoMap: t.orm, roughnessMap: t.orm, metalnessMap: t.orm, roughness: 1, metalness: 1, aoMapIntensity: 1, side: THREE.DoubleSide });
  const u = {
    uMask: { value: t.mask }, uWeave: { value: t.weave }, uNoise: { value: t.noise }, uIdent: { value: new THREE.Color(look.ident) },
    uDirt: { value: look.dirt }, uFrost: { value: look.frost }, uBurn: { value: look.burn }, uTear: { value: look.tear }, uSeed: { value: look.seed },
  };
  m.userData['u'] = u;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRest; varying vec3 vRestN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position; vRestN = normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + PARS)
      .replace('#include <map_fragment>', /* glsl */ `#include <map_fragment>
      vec3 mk = texture2D(uMask, vMapUv).rgb; gCloth = mk.b;
      vec3 nA = suitNoise(.62), nB = suitNoise(3.1);
      float lum = dot(diffuseColor.rgb, vec3(.33));
      diffuseColor.rgb = mix(diffuseColor.rgb, uIdent*(lum/.33)*.62, smoothstep(.3, .7, mk.r));
      // worn-in grime: starts in the mask, broken up by grain
      gDirt = clamp((mk.g*uDirt)*(.62+.75*nB.r)+max(0., uDirt-1.)*(nA.r-.35)*.9, 0., 1.);
      gDirt = smoothstep(.02, 1., gDirt);
      diffuseColor.rgb *= mix(vec3(1.), vec3(.085,.068,.052), pow(gDirt, .85));
      // scorch
      float side = dot(vRest-vec3(0., 1.05, .1), vec3(sin(uSeed*2.1), .25, cos(uSeed*2.1)*.6+.5));      // the flash came from one side
      float hot = nA.r*.30+nB.r*.20+.10*nB.g+clamp(.5+side*1.15, 0., 1.)*.42; gBurn = uBurn > 0. ? smoothstep(1.02-uBurn, 1.20-uBurn, hot) : 0.;
      float ring = uBurn > 0. ? smoothstep(.90-uBurn, 1.04-uBurn, hot)*(1.-gBurn) : 0.;
      diffuseColor.rgb = mix(diffuseColor.rgb*mix(vec3(1.), vec3(.42,.27,.15), ring), vec3(.011,.0105,.010)*(.6+nB.b), gBurn);
      // ripped cloth: film underneath
      float crack = nA.g*.8+nB.g*.2; gRip = uTear > 0. ? smoothstep(1.0-.10*uTear, 1.012-.10*uTear, crack)*smoothstep(.45, .62, nA.b*.4+nA.r*.6)*mk.b : 0.;
      float lip = uTear > 0. ? smoothstep(.955-.10*uTear, 1.0-.10*uTear, crack)*smoothstep(.40, .6, nA.b*.4+nA.r*.6)*mk.b*(1.-gRip) : 0.;
      diffuseColor.rgb = mix(diffuseColor.rgb*(1.-.55*lip), vec3(.34,.30,.23)*(.35+.9*nB.b), gRip);
      // hoar frost: settles on what faces up and creeps out of the shade
      gFrost = 0.;
      if (uFrost > 0.) {
        float up = vRestN.y*.5+.5; float f = nA.r*.42+nB.r*.30+nB.b*.18+up*.32;
        gFrost = smoothstep(1.12-uFrost, 1.42-uFrost, f)*(.55+.45*nB.b);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.58,.64,.70), gFrost*.88);
      }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = mix(roughnessFactor, .93, gBurn*.8+gDirt*.3); roughnessFactor = mix(roughnessFactor, .30, gRip); roughnessFactor = mix(roughnessFactor, .52, gFrost);`)
      .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>
      metalnessFactor *= (1.-gDirt*.6)*(1.-gFrost)*(1.-gBurn); metalnessFactor = mix(metalnessFactor, .95, gRip);`)
      .replace('#include <normal_fragment_maps>', /* glsl */ `
      { vec3 mapN = texture2D(normalMap, vNormalMapUv).xyz*2.-1.;
        vec2 w = (texture2D(uWeave, vNormalMapUv*30.).xy*2.-1.)*gCloth*.30*(1.-gRip);
        vec2 g = (suitNoise(9.).bg-.5)*(gFrost*.55+gRip*1.5);
        normal = normalize(tbn*vec3(mapN.xy*normalScale+w+g, mapN.z)); }`)
      .replace('#include <opaque_fragment>', `
      // cloth scatters light back at grazing angles
      { float fz = pow(1.-saturate(dot(normal, normalize(vViewPosition))), 3.); outgoingLight += reflectedLight.directDiffuse*fz*.35*gCloth*(1.-gBurn); }
      if (!gl_FrontFacing) outgoingLight *= .03;      // the inside of a cuff is dark, and no lit rim creeps round the outline
      #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => 'suit-2';
  return m;
}

export function applyLook(m: THREE.MeshStandardMaterial, look: SuitLook): void {
  const u = m.userData['u'] as Record<string, THREE.IUniform>;
  (u['uIdent']!.value as THREE.Color).set(look.ident);
  u['uDirt']!.value = look.dirt; u['uFrost']!.value = look.frost; u['uBurn']!.value = look.burn; u['uTear']!.value = look.tear; u['uSeed']!.value = look.seed;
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
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.50,.56,.61), ice); diffuseColor.a = mix(diffuseColor.a, .97, ice);`)
      .replace('#include <roughnessmap_fragment>', `float roughnessFactor = roughness;
      float smear = smoothstep(.45, .95, a.r)*.10+smoothstep(.90, .985, b.g)*.16; roughnessFactor = mix(roughnessFactor+smear, .6, ice);`)
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metalness*(1.-ice);');
  };
  m.customProgramCacheKey = () => 'visor-' + kind;
  return m;
}
