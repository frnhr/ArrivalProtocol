import * as THREE from 'three';

// Paint, light and forms for every ship and machine. All of them share ONE shader and are drawn instanced: a vertex
// knows its role (paint, window, gauge, ...), an instance knows its state (charge, heat, faction, burst, ...). So a
// battle is one draw call per kind of thing on screen, and an explosion is the same geometry with its chunks let go.

// ---------------------------------------------------------------- vocabulary

export const ROLE = {
  plain: 0,      // the vertex colour, lit
  paint: 1,      // livery: bleached sterile white while the update owns the ship
  tint: 2,       // light strip in the faction's colour
  window: 3,     // a cabin window; value = seed
  charge: 4,     // dark until the last beat before the machine acts
  glow: 5,       // always emits its vertex colour
  gauge: 6,      // timer pip; lit once progress passes value
  core: 7,       // you.ai: glass with two eyes that always face the player
  void: 8,       // mass.sys: black, with a thin bright rim
  glass: 9,
  hot: 10,       // red-hot, breathing; `charge` blinks it: a lit fuse
  rock: 11,      // stone; cracks glow while `charge` is up
  blink: 12,     // status lights of the big machines
} as const;
export type Role = (typeof ROLE)[keyof typeof ROLE];

export const ANIM = { none: 0, recoil: 1, spinY: 2, spinX: 3, spinZ: 4, pulse: 5, load: 6, press: 7, jawL: 8, jawR: 9, spinLean: 10 } as const;
type Anim = (typeof ANIM)[keyof typeof ANIM];

/** Whose colour a thing carries. `threat` is a missile or drone that is coming for you. */
export const FACTION = { neutral: 0, you: 1, freed: 2, white: 3, threat: 4 } as const;
export type Faction = (typeof FACTION)[keyof typeof FACTION];

export const INK = {
  graphite: 0x46505e, coal: 0x262d37, rubber: 0x15181d, steel: 0x8e9aa8, bone: 0xe6d8b8, sand: 0xbfa87f, rust: 0xb0452a,
  brick: 0x7c3219, bronze: 0xa98148, mint: 0x5fe09a, moss: 0x2f7d5c, lilac: 0xa49dff, plum: 0x4d4696, pink: 0xf08fb0,
  violet: 0xb46cff, molten: 0xffdf86, lacquer: 0xf1f5fb, frost: 0xbecbdc, red: 0xff3b4e, cyan: 0x3fe0ff, white: 0xf4f8ff,
  amber: 0xffb347, stone: 0xa89880, slate: 0x5d6470,
} as const;

// ---------------------------------------------------------------- light, shared by every material here

const makeLight = () => ({
  uTime: { value: 0 },
  uSun: { value: new THREE.Vector3(-0.4, 0.62, -0.67).normalize() },
  uSunColor: { value: new THREE.Color() },
  uSky: { value: new THREE.Color() },
  uBounce: { value: new THREE.Color() },
  uLook: { value: new THREE.Vector2() },   // where you.ai looks, -1..1 on screen
  uMood: { value: 0 },                     // 0 calm, 1 afraid
  // Explosions near by: place and reach (0 = out), and colour times strength. fx/firelight.ts feeds them.
  uFireAt: { value: [new THREE.Vector4(), new THREE.Vector4()] },
  uFireColor: { value: [new THREE.Color(0), new THREE.Color(0)] },
});
export type Light = ReturnType<typeof makeLight>;
/** The light of the battle, shared by everything in it. */
export const light = makeLight();
/** Light of its own for a picture taken elsewhere, so the battle never sees it change. */
export function studioLight(region: number): Light {
  const own = makeLight();
  lightHulls(region, own);
  return own;
}

const REGION_LIGHT: readonly { sun: number; power: number; sky: number; bounce: number }[] = [
  { sun: 0xffe2b8, power: 3.9, sky: 0x7f97b8, bounce: 0x2fa3b8 },
  { sun: 0xffc79a, power: 3.8, sky: 0x9a8a92, bounce: 0xb85a35 },
  { sun: 0xdfe9ff, power: 3.6, sky: 0x8f93c4, bounce: 0x9a86d6 },
  { sun: 0xfff1d6, power: 3.8, sky: 0x86a6c4, bounce: 0x4fae8c },
];

/** Match the ships to the planet below them: sun, sky fill and the bounce off its clouds. */
export function lightHulls(region: number, into: Light = light): void {
  const r = REGION_LIGHT[region];
  if (!r) throw new Error(`no region ${region}`);
  into.uSunColor.value.set(r.sun).multiplyScalar(r.power);
  into.uSky.value.set(r.sky).multiplyScalar(1.25);
  into.uBounce.value.set(r.bounce).multiplyScalar(1.5);
}
lightHulls(0);

const FACTION_GLSL = /* glsl */ `
  vec3 factionColor(float f) {
    if (f < 0.5) return vec3(0.34, 0.36, 0.38);      // nobody: a dull lamp
    if (f < 1.5) return vec3(0.05, 0.74, 1.0);       // #3fe0ff, linear
    if (f < 2.5) return vec3(1.0, 0.45, 0.063);      // #ffb347
    if (f < 3.5) return vec3(0.9, 0.94, 1.0);        // #f4f8ff
    return vec3(1.0, 0.044, 0.077);                  // #ff3b4e
  }`;

const NOISE_GLSL = /* glsl */ `
  float hash1(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
  float noise3(vec3 p) {
    vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash1(i), hash1(i + vec3(1,0,0)), f.x), mix(hash1(i + vec3(0,1,0)), hash1(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(hash1(i + vec3(0,0,1)), hash1(i + vec3(1,0,1)), f.x), mix(hash1(i + vec3(0,1,1)), hash1(i + vec3(1,1,1)), f.x), f.y), f.z);
  }`;

// Instance state, four vec4s:
//   iAct  = charge 0..1, spin (radians), recoil 0..1, progress 0..1
//   iFx   = white flash, heat, hover, frost
//   iWipe = wipe front (local x), faction ahead of it, faction behind it, share of windows lit
//   iMore = seconds since it burst (0 = whole), char 0..1, seed, free spin (radians per second; glow of the torn rims once burst)
const MACHINE_VERTEX = /* glsl */ `
  attribute vec3 aColor; attribute vec4 aInfo; attribute vec4 aAnim; attribute vec4 aChunk;
  attribute vec4 iAct; attribute vec4 iFx; attribute vec4 iWipe; attribute vec4 iMore;
  uniform float uTime;
  varying vec3 vColor; varying vec3 vBary; varying vec3 vLocal; varying vec3 vWorld; varying vec3 vNormal2; varying float vAo;
  flat varying vec3 vInfo; flat varying vec4 vAct; flat varying vec4 vFx; flat varying vec4 vWipe; flat varying vec4 vMore;

  mat2 turn(float a) { float c = cos(a), s = sin(a); return mat2(c, s, -s, c); }
  vec3 spinAbout(vec3 v, vec3 axis, float a) { return v * cos(a) + cross(axis, v) * sin(a) + axis * dot(axis, v) * (1.0 - cos(a)); }

  void main() {
    vec3 p = position, n = normal, pivot = aAnim.yzw;
    int kind = iMore.x > 0.0 ? 0 : int(aAnim.x + 0.5);
    float spin = iAct.y + (iMore.x > 0.0 ? 0.0 : uTime * iMore.w);
    if (kind == 1) p.x -= iAct.z * 0.3;
    else if (kind == 2) { p.xz = turn(spin) * (p.xz - pivot.xz) + pivot.xz; n.xz = turn(spin) * n.xz; }
    else if (kind == 3) { p.yz = turn(spin) * (p.yz - pivot.yz) + pivot.yz; n.yz = turn(spin) * n.yz; }
    else if (kind == 4) { p.xy = turn(spin) * (p.xy - pivot.xy) + pivot.xy; n.xy = turn(spin) * n.xy; }
    else if (kind == 5) p = pivot + (p - pivot) * (1.0 + 0.05 * sin(uTime * 3.4 + iMore.z * 9.0) + 0.14 * iAct.x);
    else if (kind == 6) p.x += (iAct.w - 1.0) * 0.5;                    // the next missile slides up its tube
    else if (kind == 10) { vec3 axis = vec3(0.6, 0.8, 0.0); p = pivot + spinAbout(p - pivot, axis, spin); n = spinAbout(n, axis, spin); }
    else if (kind == 7) p.y -= smoothstep(0.75, 1.0, iAct.w) * 0.2;     // the press comes down as the plate is done
    else if (kind == 8 || kind == 9) {
      float a = (0.10 * sin(uTime * 1.7 + iMore.z * 5.0) + 0.45 * iAct.x - 0.5 * iAct.z) * (kind == 8 ? 1.0 : -1.0);
      p.xz = turn(a) * (p.xz - pivot.xz) + pivot.xz; n.xz = turn(a) * n.xz;
    }

    float burst = iMore.x;
    vec3 fling = vec3(0.0);
    if (burst > 0.0) {
      float r1 = fract(aChunk.w * 7.31), r2 = fract(aChunk.w * 13.7 + 0.3), r3 = fract(aChunk.w * 29.1 + 0.7);
      vec3 axis = normalize(vec3(r1, r2, r3) - 0.45);
      float a = burst * (1.0 + 3.0 * r2) * (r1 > 0.5 ? 1.0 : -1.0);
      float shrink = 1.0 - smoothstep(0.55, 1.0, burst / (iAct.w * (0.75 + 0.25 * r3)));   // here progress = lifetime, s
      p = aChunk.xyz + spinAbout(p - aChunk.xyz, axis, a) * shrink;
      n = spinAbout(n, axis, a);
      vec3 away = normalize(aChunk.xyz + vec3(r1 - 0.5, 0.35 * r2, r3 - 0.5) * 0.7 + 1e-4);
      fling = away * (1.0 - exp(-burst * 1.6)) * iAct.z * (0.6 + 0.8 * r3);                // here recoil = throw, units
    }
    vec4 world = instanceMatrix * vec4(p, 1.0);
    vec3 thrown = mat3(instanceMatrix) * fling;
    world.xyz += burst > 0.0 ? thrown : vec3(0.0);
    world.y -= burst * burst * 0.10 * (0.5 + aChunk.w) + burst * 0.12;
    world = modelMatrix * world;
    vWorld = world.xyz; vLocal = position; vColor = aColor; vInfo = aInfo.xyz; vAo = aInfo.w;
    vNormal2 = mat3(modelMatrix) * (mat3(instanceMatrix) * n);
    vAct = iAct; vFx = iFx; vWipe = iWipe; vMore = iMore;
    int corner = gl_VertexID % 3;                                      // geometry is never indexed, so this is safe
    vBary = vec3(corner == 0, corner == 1, corner == 2);
    gl_Position = projectionMatrix * viewMatrix * world;
  }`;

const MACHINE_FRAGMENT = /* glsl */ `
  uniform float uTime; uniform vec3 uSun; uniform vec3 uSunColor; uniform vec3 uSky; uniform vec3 uBounce;
  uniform vec2 uLook; uniform float uMood; uniform vec4 uFireAt[2]; uniform vec3 uFireColor[2];
  varying vec3 vColor; varying vec3 vBary; varying vec3 vLocal; varying vec3 vWorld; varying vec3 vNormal2; varying float vAo;
  flat varying vec3 vInfo; flat varying vec4 vAct; flat varying vec4 vFx; flat varying vec4 vWipe; flat varying vec4 vMore;
  ${FACTION_GLSL}
  ${NOISE_GLSL}

  float pill(vec2 p, float h, float r) { p.y -= clamp(p.y, -h, h); return length(p) - r; }

  void main() {
    int role = int(vInfo.x + 0.5);
    float value = vInfo.y;
    vec3 V = normalize(cameraPosition - vWorld), N = normalize(vNormal2);
    bool inside = !gl_FrontFacing;                                      // shards show their insides
    if (inside) N = -N;
    float facing = max(dot(N, V), 0.0), fresnel = pow(1.0 - facing, 3.0);
    float pixel = length(fwidth(vLocal)) * 0.7;                        // size of a pixel in model units

    // The wipe: a new owner's colours run along the hull behind a bright front.
    float behind = step(vWipe.x, vLocal.x);
    float faction = mix(vWipe.y, vWipe.z, behind);
    float front = vWipe.y == vWipe.z ? 0.0 : exp(-abs(vLocal.x - vWipe.x) * 7.0);
    vec3 tint = factionColor(faction);
    float bleached = faction > 2.5 ? 1.0 : 0.0, homely = faction > 1.5 && faction < 2.5 ? 1.0 : 0.0;
    float turning = fwidth(facing);                                    // how much of a bend one pixel has to swallow

    // Hard edges of the model, found from the triangle's own corners: worn bright metal, one or two pixels wide.
    int hard = int(vInfo.z + 0.5);
    vec3 away = vBary / max(fwidth(vBary), vec3(1e-5));
    float edge = 1e3;
    if ((hard & 1) != 0) edge = min(edge, away.x);
    if ((hard & 2) != 0) edge = min(edge, away.y);
    if ((hard & 4) != 0) edge = min(edge, away.z);
    float wear = 0.022 / pixel, edgeWidth = clamp(wear, 0.8, 5.0);
    float rim = (1.0 - smoothstep(edgeWidth * 0.5, edgeWidth * 1.5, edge)) * mix(0.4, 1.0, smoothstep(0.55, 1.5, wear));   // thinner than a pixel it would only sparkle

    vec3 base = vColor * (role == 0 ? 0.86 + 0.28 * vMore.z : 1.0), glow = vec3(0.0);   // no two plates quite alike
    float gloss = 0.25, ao = vAo;

    if (role == 1) {
      float lum = dot(base, vec3(0.3, 0.6, 0.1));
      base = mix(base, mix(vec3(0.30, 0.34, 0.40), vec3(0.93, 0.94, 0.95), smoothstep(0.02, 0.28, lum)), bleached);
      if (faction < 0.5) base = mix(base, vec3(lum), 0.62) * vec3(0.60, 0.64, 0.70);     // nobody aboard: the paint has gone dull
      gloss = mix(0.25, 0.7, bleached);
    } else if (role == 0) {
      // The machines on a white ship are drained too, or its rust-red plates would be the warmest thing in the picture.
      base = mix(base, dot(base, vec3(0.42, 0.50, 0.08)) * vec3(1.60, 1.64, 1.72) + 0.008, 0.70 * bleached);
    }
    if (role <= 1) {
      float grain = noise3(vLocal * 9.0 + vMore.z * 17.0);
      // Panel seams and rubbed paint, on the two axes the surface runs along.
      vec3 an = abs(normalize(cross(dFdx(vLocal), dFdy(vLocal))));
      vec2 uv = an.y > 0.6 ? vLocal.xz : an.z > 0.6 ? vLocal.xy : vLocal.zy;
      vec2 cell = uv / vec2(0.98, 0.56) + 0.21; cell.x += floor(cell.y) * 0.37;
      vec2 seam = min(fract(cell), 1.0 - fract(cell)) * vec2(0.98, 0.56);
      float line = 1.0 - smoothstep(0.35, 1.1, min(seam.x, seam.y) / max(pixel, 0.012));
      float tone = hash1(vec3(floor(cell), 3.0));
      base *= 1.0 + (tone - 0.5) * 0.16;
      base *= 1.0 - 0.20 * line;
      float worn = smoothstep(0.45, 0.7, grain);
      vec3 metal = mix(base * 1.5 + 0.05, vec3(0.62, 0.62, 0.60), 0.45 * worn);
      base = mix(base, metal, rim * (0.45 + 0.4 * worn) * (1.0 - 0.6 * bleached));
      base *= 0.90 + 0.2 * grain;
    } else if (role == 2) {
      base = tint * 0.35; glow = tint * (faction < 0.5 ? 0.12 : 0.95 + 0.75 * homely);
    } else if (role == 3) {
      float shown = step(value, vWipe.w);
      float shimmer = 0.82 + 0.18 * sin(uTime * (0.6 + value * 2.0) + value * 80.0);
      // Under the update they are cold and even. In a wreck they are people again: what goes out there is always amber.
      vec3 lamp = bleached > 0.5 && vMore.x == 0.0 ? vec3(0.85, 0.93, 1.0) * 1.1
        : vec3(1.0, 0.36, 0.035) * mix(1.25, 1.95, homely) * shimmer * (0.7 + 0.5 * fract(value * 17.0));
      base = vec3(0.025, 0.03, 0.04); gloss = 0.9;
      glow = lamp * shown * step(0.5, faction);
    } else if (role == 4) {
      vec3 hot = faction > 2.5 ? factionColor(4.0) : tint;
      float c = vAct.x;
      base = vec3(0.05, 0.055, 0.065);
      glow = hot * c * c * (2.6 + 0.7 * sin(uTime * 38.0)) + hot * 0.10 * step(0.5, faction) + vec3(1.0) * c * c * c * 0.18;
    } else if (role == 5) {
      glow = vColor * (0.72 + 0.10 * sin(uTime * 2.3 + value * 40.0));
      base = vColor * 0.35;
    } else if (role == 6) {
      float on = step(value, vAct.w);
      vec3 lamp = mix(vec3(0.75, 0.80, 0.86), faction > 2.5 ? factionColor(4.0) : tint, vAct.x);
      base = vec3(0.03); glow = lamp * on * (1.1 + 1.6 * vAct.x);
    } else if (role == 7) {
      // you.ai. The eyes live in view space, so it meets the player's eye wherever its ship is heading.
      vec3 vn = normalize((viewMatrix * vec4(N, 0.0)).xyz);
      float pulse = 0.5 + 0.5 * sin(uTime * 2.6);
      vec3 cyan = factionColor(1.0);
      base = vec3(0.004, 0.05, 0.085); gloss = 1.4;
      float deep = smoothstep(1.0, 0.35, facing);
      glow = cyan * (0.10 + 0.07 * pulse) + cyan * deep * (0.50 + 0.25 * pulse) + cyan * 0.18 * max(-vn.y, 0.0);
      float phase = fract(uTime / 4.3), blink = max(smoothstep(0.03, 0.0, abs(phase - 0.5)), smoothstep(0.025, 0.0, abs(phase - 0.58)));
      vec2 eye = vn.xy - uLook * 0.17 - vec2(0.0, 0.04); eye.x = abs(eye.x) - 0.27;
      float open = mix(mix(0.15, 0.10, uMood), 0.0, blink);
      float lid = pill(eye, open, mix(0.115, 0.145, uMood) * (1.0 - 0.55 * blink));
      float soft = max(fwidth(vn.x), 0.02);
      float iris = vMore.x > 0.0 ? 0.0 : 1.0 - smoothstep(-soft, soft, lid);
      glow = mix(glow, vec3(0.62, 1.0, 1.0) * 2.3, iris);
      base *= 1.0 - iris;
      ao = 1.0;
    } else if (role == 8) {
      base = vec3(0.0); gloss = 0.0;
      glow = vec3(0.55, 0.25, 1.0) * pow(1.0 - facing, 5.0) * 2.5;
    } else if (role == 9) {
      base = vColor * 0.55; gloss = 1.2;
      glow = vColor * (0.22 + 0.9 * fresnel);
    } else if (role == 10) {
      float beat = 0.5 + 0.5 * sin(uTime * 4.2 + vMore.z * 20.0);
      float crust = smoothstep(0.35, 0.75, noise3(vLocal * 6.0 + vec3(0.0, uTime * 0.25, 0.0)));
      base = vec3(0.10, 0.012, 0.01);
      glow = mix(vec3(0.75, 0.012, 0.03), vec3(1.0, 0.13, 0.07), crust) * (0.55 + 0.45 * beat + 0.55 * crust);
      glow = mix(glow, vec3(3.2, 0.34, 0.26), vAct.x);
    } else if (role == 11) {
      float vein = abs(noise3(vLocal * 1.9 + vMore.z * 31.0) - 0.5) + 0.35 * abs(noise3(vLocal * 4.6 + 9.0) - 0.5);
      base *= 0.82 + 0.36 * noise3(vLocal * 3.0 + vMore.z * 9.0);
      base = mix(base, base * 1.55 + 0.03, rim * 0.55);
      float crack = 1.0 - smoothstep(0.015, 0.075, vein);
      float beat = 0.7 + 0.3 * sin(uTime * 3.0 + vMore.z * 20.0);
      base *= 1.0 - 0.85 * crack * vAct.x;
      glow = vec3(1.0, 0.05, 0.05) * (crack * 3.0 + exp(-vein * 14.0) * 0.45) * vAct.x * beat;
      gloss = 0.08;
    } else if (role == 12) {
      float on = step(0.45, fract(sin(floor(uTime * (1.2 + value * 3.0) + value * 37.0) * 12.9898 + value * 78.2) * 43758.5));
      base = vec3(0.04); glow = mix(vec3(0.45, 0.5, 0.56), tint, 0.7) * (0.12 + 1.3 * on);
    }

    // Asleep: rime over everything, lamps out.
    float ice = 0.0;
    if (vFx.w > 0.002) {
      // Thickest where snow would lie, with fern-like edges creeping down the sides.
      float fern = noise3(vLocal * 5.0) * 0.65 + noise3(vLocal * 14.0) * 0.35;
      ice = vFx.w * smoothstep(0.30, 0.52, fern + 0.22 * N.y);
      base = mix(base, vec3(0.37, 0.49, 0.60) * (0.8 + 0.5 * fern), 0.30 * vFx.w + 0.58 * ice);
      glow *= 1.0 - 0.85 * vFx.w;
      gloss = mix(gloss, 1.1, ice);
    }

    // Burnt: soot in patches, black insides, and a torn rim that glows until it cools.
    float soot = vMore.y, torn = 0.0;
    if (vMore.x > 0.0) {
      float tear = 1e3;
      if ((hard & 8) != 0) tear = min(tear, away.x);
      if ((hard & 16) != 0) tear = min(tear, away.y);
      if ((hard & 32) != 0) tear = min(tear, away.z);
      torn = 1.0 - smoothstep(0.0, clamp(0.055 / pixel, 1.2, 9.0), tear);
      if (inside) { base = vec3(0.03, 0.026, 0.026); gloss = 0.05; }
    }
    if (soot > 0.0) {
      base = mix(base, vec3(0.022, 0.018, 0.017), soot * (0.35 + 0.6 * smoothstep(0.35, 0.65, noise3(vLocal * 1.7 + 5.0))));
      if (role != 3) glow *= 1.0 - soot;                                // windows go out one by one instead: see iWipe.w
    }

    // A facet seen edge-on is a sliver thinner than a pixel. The sun stands behind the arena, so those just over the
    // horizon of a shape are its brightest: fully lit they are a string of sparks along every dark silhouette.
    float open = vMore.x > 0.0 ? 1.0 : smoothstep(0.02, 0.24, facing);
    float sun = max(dot(N, uSun), 0.0) * open;
    vec3 H = normalize(uSun + V);
    float spec = pow(max(dot(N, H), 0.0), mix(18.0, 90.0, clamp(gloss, 0.0, 1.0))) * gloss * step(0.0, dot(N, uSun)) * open;
    float up = N.y * 0.5 + 0.5;
    // The colour law outranks the weather: a white ship stands in clean cold light and a freed one in warm light, under
    // every sun. Without this both turn peach over the ember world and lilac over the ice giant.
    float level = dot(uSunColor, vec3(0.333));
    vec3 sunC = mix(mix(uSunColor, vec3(1.10, 1.06, 1.00) * level, 0.90 * bleached), vec3(1.16, 0.96, 0.72) * level, 0.40 * homely);
    vec3 skyC = mix(mix(uSky, vec3(0.52, 0.62, 0.78), 0.75 * bleached), vec3(0.74, 0.56, 0.42), 0.35 * homely);
    vec3 bounceC = mix(mix(uBounce, vec3(0.34, 0.45, 0.66), 0.75 * bleached), vec3(0.80, 0.42, 0.20), 0.35 * homely);
    vec3 ambient = mix(bounceC, skyC, smoothstep(0.15, 0.95, up)) * ao * ao;
    vec3 lit = base * (sunC * sun * mix(0.35, 1.0, ao) * 0.48 + ambient * 0.85);
    lit += sunC * spec * 0.35 * ao;
    lit += (skyC * 0.30 + bounceC * 0.28) * fresnel * (0.35 + 0.65 * ao) * (0.25 + gloss * 0.6);
    lit += sunC * rim * sun * 0.05;
    // The sun stands behind the arena: every silhouette catches a thin line of it, which lifts ships off the planet. It
    // stops short of the last grazing pixel, where multisampling cannot help and the line would break into crawling dots.
    float brink = 1.0 - max(facing, 0.3);
    lit += sunC * brink * brink * (1.0 - smoothstep(0.25, 0.8, turning)) * smoothstep(-0.35, 0.5, dot(N, uSun)) * 0.22 * ao * step(vMore.x, 0.0);
    // Fire near by.
    for (int i = 0; i < 2; i++) {
      if (uFireAt[i].w <= 0.0) continue;
      vec3 way = uFireAt[i].xyz - vWorld;
      float gone = dot(way, way) / (uFireAt[i].w * uFireAt[i].w);
      if (gone >= 1.0) continue;
      float wrap = max(dot(N, normalize(way)) * 0.75 + 0.25, 0.0);
      lit += (base + 0.03) * uFireColor[i] * wrap * (1.0 - gone) * (1.0 - gone) * mix(0.4, 1.0, ao);
    }

    vec3 color = lit + glow;
    color += tint * front * 2.6;
    // Heat is a promise of fire: red first, then orange, crawling over the plates.
    if (vFx.y > 0.002) {
      float crawl = noise3(vLocal * 4.0 - vec3(0.0, uTime * 1.6, 0.0));
      vec3 fire = mix(vec3(1.0, 0.035, 0.05), vec3(1.0, 0.33, 0.10), smoothstep(0.5, 1.6, vFx.y + crawl * 0.5));
      color = mix(color, color * vec3(1.0, 0.45, 0.4), min(1.0, vFx.y * 0.8));
      color += fire * vFx.y * (0.10 + 1.1 * smoothstep(0.35, 0.8, crawl) + 1.2 * fresnel + 0.9 * rim);
    }
    color += mix(vec3(1.0, 0.10, 0.03), vec3(1.0, 0.45, 0.12), torn) * torn * vMore.w * 1.7;
    color += factionColor(1.0) * vFx.z * (0.10 + 1.6 * pow(1.0 - facing, 2.0) + 1.1 * rim);
    color = mix(color, vec3(2.4), clamp(vFx.x, 0.0, 1.0));

    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

/**
 * Have the driver build a group's shaders now instead of at their first appearance, which would drop a frame. A program
 * depends on what it draws into, so this stands in for the stage's own target: linear light, no tone map.
 */
export function precompile(renderer: THREE.WebGLRenderer, group: THREE.Object3D, camera: THREE.Camera, scene: THREE.Scene): void {
  const before = renderer.getRenderTarget(), like = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
  renderer.setRenderTarget(like);
  renderer.compile(group, camera, scene);
  renderer.setRenderTarget(before);
  like.dispose();
}

export function machineMaterial(side: THREE.Side = THREE.FrontSide, by: Light = light): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({ vertexShader: MACHINE_VERTEX, fragmentShader: MACHINE_FRAGMENT, uniforms: by, side });
}

/** The same models as light alone: edges and rims in the owner's colour, for a ship that is not here yet. iFx.x = how clearly. */
export function ghostMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: MACHINE_VERTEX, uniforms: light, transparent: true, depthWrite: false, premultipliedAlpha: true, side: THREE.FrontSide,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vBary; varying vec3 vLocal; varying vec3 vWorld; varying vec3 vNormal2;
      flat varying vec3 vInfo; flat varying vec4 vFx; flat varying vec4 vWipe;
      ${FACTION_GLSL}
      void main() {
        float facing = abs(dot(normalize(vNormal2), normalize(cameraPosition - vWorld)));
        int hard = int(vInfo.z + 0.5);
        vec3 away = vBary / max(fwidth(vBary), vec3(1e-5));
        float edge = 1e3;
        if ((hard & 1) != 0) edge = min(edge, away.x);
        if ((hard & 2) != 0) edge = min(edge, away.y);
        if ((hard & 4) != 0) edge = min(edge, away.z);
        float line = 1.0 - smoothstep(0.5, 1.5, edge);
        float sweep = 0.75 + 0.25 * sin(vLocal.x * 5.0 - uTime * 4.0);
        float a = vFx.x * sweep * (0.10 + 0.62 * line + 0.45 * (1.0 - facing) * (1.0 - facing));
        gl_FragColor = vec4(factionColor(vWipe.z) * a, a * 0.7);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

// ---------------------------------------------------------------- flames and bubbles

/** Instance attribute iFlame = faction (BURNING = plain fire), power, seed, asleep. The cone runs from x = 0 (nozzle) to x = -1 (tip). */
export const BURNING = 5;
export function flameMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: light, transparent: true, depthWrite: false, premultipliedAlpha: true, side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      attribute vec4 iFlame; uniform float uTime;
      varying float vAlong; varying vec3 vN; varying vec3 vW; flat varying vec4 vFlame;
      void main() {
        vec3 p = position; float along = -p.x;
        float flick = 0.86 + 0.14 * sin(uTime * 31.0 + iFlame.z * 40.0) * sin(uTime * 17.0 + iFlame.z * 9.0);
        p.x *= flick * (0.35 + 0.65 * iFlame.y);
        p.yz *= 0.8 + 0.2 * iFlame.y;
        p.yz += along * along * 0.05 * vec2(sin(uTime * 23.0 + iFlame.z * 7.0), cos(uTime * 19.0 + iFlame.z * 5.0));
        vec4 w = modelMatrix * instanceMatrix * vec4(p, 1.0);
        vAlong = along; vFlame = iFlame; vW = w.xyz; vN = mat3(modelMatrix) * mat3(instanceMatrix) * normal;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying float vAlong; varying vec3 vN; varying vec3 vW; flat varying vec4 vFlame;
      ${FACTION_GLSL}
      ${NOISE_GLSL}
      void main() {
        float facing = abs(dot(normalize(vN), normalize(cameraPosition - vW)));
        vec3 tint = vFlame.x < 0.5 ? vec3(0.9, 0.5, 0.25) : factionColor(vFlame.x);
        float body = smoothstep(0.0, 0.85, facing) * pow(1.0 - vAlong, 1.35);
        if (vFlame.x > 4.5) {                                          // re-entry: ragged fire, white-hot at the hull
          float lick = noise3(vec3(vAlong * 5.0 - uTime * 7.0, vN.y * 3.0, vN.z * 3.0 + vFlame.z * 9.0));
          body *= smoothstep(vAlong * 0.8, vAlong * 0.8 + 0.35, lick + 0.18);
          tint = mix(vec3(1.0, 0.42, 0.10), vec3(1.0, 0.05, 0.03), smoothstep(0.05, 0.6, vAlong)) * 1.6;
        }
        float heart = pow(facing, 3.0) * smoothstep(0.75, 0.0, vAlong);
        vec3 color = (tint * body * 1.1 + mix(tint, vec3(1.0), vFlame.x > 3.5 ? 0.22 : 0.6) * heart * 1.25) * (1.0 - vFlame.w);
        gl_FragColor = vec4(color, clamp(body * 0.75 + heart * 0.5, 0.0, 0.9) * (1.0 - vFlame.w));   // premultiplied: mostly paint, a little light
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

/** A soft patch of shade on the haze below a ship: it says how high the ship flies. Instance attribute iShade.x = depth. */
export function shadeMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    vertexShader: /* glsl */ `
      attribute vec4 iShade; varying vec2 vAt; flat varying float vDeep;
      void main() { vAt = position.xz; vDeep = iShade.x; gl_Position = projectionMatrix * viewMatrix * modelMatrix * instanceMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      varying vec2 vAt; flat varying float vDeep;
      void main() { gl_FragColor = vec4(0.0, 0.01, 0.03, vDeep * (1.0 - smoothstep(0.2, 1.0, length(vAt)))); }`,
  });
}

/** Instance attribute iBubble = faction, how much of it has formed 0..1, pop 0..1 (0 = none), hover. */
export function bubbleMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: light, transparent: true, depthWrite: false, side: THREE.FrontSide,
    vertexShader: /* glsl */ `
      attribute vec4 iBubble; attribute vec3 aBary; attribute vec3 aCells;
      uniform float uTime;
      varying vec3 vBary; flat varying vec3 vCells; varying vec3 vN; varying vec3 vW; varying float vHeight; flat varying vec4 vBubble;
      void main() {
        float own = (aCells.x + aCells.y + aCells.z) / 3.0;
        vec3 p = position * (1.0 + iBubble.z * (0.18 + 0.7 * own));
        vec4 w = modelMatrix * instanceMatrix * vec4(p, 1.0);
        vBary = aBary; vCells = aCells; vHeight = position.y; vBubble = iBubble; vW = w.xyz;
        vN = mat3(modelMatrix) * mat3(instanceMatrix) * normal;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform vec3 uSun; uniform vec3 uSunColor;
      varying vec3 vBary; flat varying vec3 vCells; varying vec3 vN; varying vec3 vW; varying float vHeight; flat varying vec4 vBubble;
      ${FACTION_GLSL}
      void main() {
        // Each corner of the geodesic mesh owns a hexagon: the nearest corner is the cell, a tie is a seam.
        float top = max(vBary.x, max(vBary.y, vBary.z)), low = min(vBary.x, min(vBary.y, vBary.z)), mid = 1.0 - top - low;
        float cell = vBary.x == top ? vCells.x : vBary.y == top ? vCells.y : vCells.z;
        float seam = 1.0 - smoothstep(0.0, 1.6, (top - mid) / max(fwidth(top - mid), 1e-4));
        vec3 N = normalize(vN), V = normalize(cameraPosition - vW);
        float facing = clamp(dot(N, V), 0.0, 1.0), fresnel = pow(1.0 - facing, 3.2);
        vec3 tint = factionColor(vBubble.x);
        float sweep = exp(-pow((vHeight - (fract(uTime * 0.22) * 3.2 - 1.6)) * 5.0, 2.0));
        float twinkle = 0.5 + 0.5 * sin(uTime * 1.6 + cell * 40.0);
        float alpha = 0.035 + fresnel * 0.72 + seam * (0.13 + 0.45 * sweep + 0.25 * fresnel) + 0.07 * twinkle * step(0.7, cell) + 0.10 * sweep;
        float glint = pow(max(dot(N, normalize(uSun + V)), 0.0), 120.0);
        // Re-forming climbs from the keel, cell by cell; popping loses cells at random.
        float formed = step(vHeight * 0.5 + 0.5 + (cell - 0.5) * 0.25, vBubble.y * 1.3 - 0.13);
        float edgeCell = 1.0 - smoothstep(0.0, 0.12, vBubble.y * 1.3 - 0.13 - (vHeight * 0.5 + 0.5 + (cell - 0.5) * 0.25));
        alpha = alpha * formed * (vBubble.y < 1.0 ? 0.45 : 1.0) + formed * edgeCell * step(vBubble.y, 0.999) * 0.35;
        float pop = vBubble.z;
        if (pop > 0.0) alpha = step(pop, 0.25 + 0.75 * cell) * (0.75 * (1.0 - pop) + seam * 0.5);
        if (alpha < 0.01) discard;
        vec3 color = tint * (0.80 + 0.35 * fresnel + pop * 1.2) + uSunColor * glint * 0.5;
        gl_FragColor = vec4(color, min(alpha + glint * 0.6 * formed, 0.95));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

export function flameGeometry(): THREE.BufferGeometry {
  const profile = [[0.15, 0], [0.2, 0.1], [0.19, 0.28], [0.12, 0.6], [0.0, 1]].map(([r, y]) => new THREE.Vector2(r!, y!));
  return new THREE.LatheGeometry(profile, 10).rotateZ(Math.PI / 2);
}

export function bubbleGeometry(): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(1, 5);        // already non-indexed
  const at = g.getAttribute('position');
  const bary = new Float32Array(at.count * 3), cells = new Float32Array(at.count * 3);
  const idOf = (i: number): number => {
    // Rounded, so the triangles that share a corner agree about its cell.
    const [x, y, z] = [at.getX(i), at.getY(i), at.getZ(i)].map((v) => Math.round(v * 1000) / 1000) as [number, number, number];
    const h = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
    return h - Math.floor(h);
  };
  for (let i = 0; i < at.count; i += 3) {
    const own = [idOf(i), idOf(i + 1), idOf(i + 2)] as const;
    for (let c = 0; c < 3; c++) { bary[(i + c) * 3 + c] = 1; cells.set(own, (i + c) * 3); }
  }
  g.setAttribute('aBary', new THREE.BufferAttribute(bary, 3));
  g.setAttribute('aCells', new THREE.BufferAttribute(cells, 3));
  return g;
}

// ---------------------------------------------------------------- instanced drawing

export const STATE_NAMES = ['iAct', 'iFx', 'iWipe', 'iMore'] as const;

/** All copies of one model. Refill it every frame: begin(), push() per copy, end(). */
export class Pool {
  readonly mesh: THREE.InstancedMesh;
  private readonly attrs: THREE.InstancedBufferAttribute[];
  private n = 0;

  constructor(model: THREE.BufferGeometry, material: THREE.Material, private readonly capacity: number, names: readonly string[] = STATE_NAMES) {
    const g = new THREE.BufferGeometry();
    for (const [name, attr] of Object.entries(model.attributes)) g.setAttribute(name, attr);
    this.attrs = names.map((name) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, a);
      return a;
    });
    if (model.index) g.setIndex(model.index);
    this.mesh = new THREE.InstancedMesh(g, material, capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }
  begin(): void { this.n = 0; }
  push(matrix: THREE.Matrix4, ...state: readonly THREE.Vector4[]): void {
    if (this.n >= this.capacity) throw new Error(`more than ${this.capacity} copies of one model`);
    this.mesh.setMatrixAt(this.n, matrix);
    for (let i = 0; i < this.attrs.length; i++) { const v = state[i]!; this.attrs[i]!.setXYZW(this.n, v.x, v.y, v.z, v.w); }
    this.n++;
  }
  end(): void {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    if (this.n === 0) return;
    this.upload(this.mesh.instanceMatrix, this.n * 16);
    for (const a of this.attrs) this.upload(a, this.n * 4);
  }
  /** Only the part in use goes to the GPU. */
  private upload(a: THREE.InstancedBufferAttribute, length: number): void { a.clearUpdateRanges(); a.addUpdateRange(0, length); a.needsUpdate = true; }
  dispose(): void {
    // The model's own buffers stay: somebody else may still be drawing it.
    const g = this.mesh.geometry, own = new Set<unknown>(this.attrs);
    for (const [name, attr] of Object.entries(g.attributes)) if (!own.has(attr)) g.deleteAttribute(name);
    g.dispose(); this.mesh.dispose();
  }
}

// ---------------------------------------------------------------- the model kit

/** Work that can be put down between any two steps. */
export type Work<T> = Generator<void, T, void>;
/** Do all of it now. */
export function finish<T>(work: Work<T>): T {
  for (;;) {
    const step = work.next();
    if (step.done) return step.value;
  }
}
/** Triangles handled between two breaks, where each costs a microsecond or so. */
const SLICE = 400;

type V3 = [number, number, number];
interface Tri { p: V3[]; n: V3[]; c: THREE.Color; role: Role; value: number; anim: [Anim, number, number, number] }
export type P2 = [number, number];
export type Coat = readonly [color: number, role?: Role];
/** One rib of a hull: half widths and heights of its eight-sided cross-section at `x`. */
export interface Rib { x: number; deck: number; wide: number; top: number; drop?: number; low?: number; keel: number; lift?: number }

const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: V3): V3 => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const midpoint = (a: V3, b: V3): V3 => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];

/** Builds one merged, flat-shaded model out of simple forms. The nose is +x, up is +y. */
export class Kit {
  private readonly tris: Tri[] = [];
  private readonly m = new THREE.Matrix4();
  private readonly nm = new THREE.Matrix3();
  private color = new THREE.Color(1, 1, 1);
  private role: Role = ROLE.plain;
  private value = 0;
  private anim: Tri['anim'] = [ANIM.none, 0, 0, 0];

  coat(color: number, role: Role = ROLE.plain, value = 0): this {
    this.color = new THREE.Color(color); this.role = role; this.value = value;
    return this;
  }
  /** Everything added until the next call moves this way, about this point of the model. */
  moving(kind: Anim, x = 0, y = 0, z = 0): this { this.anim = [kind, x, y, z]; return this; }
  at(x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): this {
    this.m.makeRotationFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')).setPosition(x, y, z);
    this.nm.setFromMatrix4(this.m);
    return this;
  }

  private tri(a: V3, b: V3, c: V3, na: V3, nb = na, nc = na): void {
    const v = new THREE.Vector3();
    const place = (p: V3): V3 => { v.set(...p).applyMatrix4(this.m); return [v.x, v.y, v.z]; };
    const turn = (p: V3): V3 => { v.set(...p).applyMatrix3(this.nm).normalize(); return [v.x, v.y, v.z]; };
    const p: V3[] = [place(a), place(b), place(c)], n: V3[] = [turn(na), turn(nb), turn(nc)];
    // Wound to agree with its normals, whatever order the shape came in: a whole ship is drawn from outside only.
    const way = cross(sub(p[1]!, p[0]!), sub(p[2]!, p[0]!));
    if (dot(way, n[0]!) + dot(way, n[1]!) + dot(way, n[2]!) < 0) { p.reverse(); n.reverse(); }
    this.tris.push({ p, n, c: this.color, role: this.role, value: this.value, anim: this.anim });
  }
  /** A flat polygon (convex, in order), facing away from `inside`. */
  private face(points: V3[], inside: V3): void {
    const a = points[0]!;
    let n: V3 = [0, 0, 0];
    for (let i = 1; i + 1 < points.length; i++) {
      const c = cross(sub(points[i]!, a), sub(points[i + 1]!, a));
      n = [n[0] + c[0], n[1] + c[1], n[2] + c[2]];
    }
    n = unit(n);
    if (dot(n, sub(a, inside)) < 0) n = [-n[0], -n[1], -n[2]];
    for (let i = 1; i + 1 < points.length; i++) this.tri(a, points[i]!, points[i + 1]!, n);
  }

  /** A box centred on the current place, with chamfered edges. */
  box(w: number, h: number, d: number, chamfer = Math.min(w, h, d) * 0.16): this {
    const [x, y, z] = [w / 2, h / 2, d / 2], c = chamfer, o: V3 = [0, 0, 0];
    for (const s of [1, -1]) {
      this.face([[s * x, y - c, z - c], [s * x, -y + c, z - c], [s * x, -y + c, -z + c], [s * x, y - c, -z + c]], o);
      this.face([[x - c, s * y, z - c], [-x + c, s * y, z - c], [-x + c, s * y, -z + c], [x - c, s * y, -z + c]], o);
      this.face([[x - c, y - c, s * z], [-x + c, y - c, s * z], [-x + c, -y + c, s * z], [x - c, -y + c, s * z]], o);
      if (c <= 0) continue;
      for (const t of [1, -1]) {
        this.face([[s * x, t * (y - c), z - c], [s * (x - c), t * y, z - c], [s * (x - c), t * y, -z + c], [s * x, t * (y - c), -z + c]], o);
        this.face([[s * x, y - c, t * (z - c)], [s * (x - c), y - c, t * z], [s * (x - c), -y + c, t * z], [s * x, -y + c, t * (z - c)]], o);
        this.face([[x - c, s * y, t * (z - c)], [x - c, s * (y - c), t * z], [-x + c, s * (y - c), t * z], [-x + c, s * y, t * (z - c)]], o);
        for (const u of [1, -1]) this.face([[s * x, t * (y - c), u * (z - c)], [s * (x - c), t * y, u * (z - c)], [s * (x - c), t * (y - c), u * z]], o);
      }
    }
    return this;
  }

  /** An outline in the x/y plane (counter-clockwise, may be concave) pulled `depth` along z, centred. */
  slab(outline: P2[], depth: number): this {
    const z = depth / 2;
    const contour = outline.map(([x, y]) => new THREE.Vector2(x, y));
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(contour, []) as [number, number, number][]) {
      const [p, q, r] = [outline[a]!, outline[b]!, outline[c]!];
      this.tri([...p, z], [...q, z], [...r, z], [0, 0, 1]);
      this.tri([...p, -z], [...q, -z], [...r, -z], [0, 0, -1]);
    }
    outline.forEach((p, i) => {
      const q = outline[(i + 1) % outline.length]!;
      const n = unit([q[1] - p[1], p[0] - q[0], 0]);
      this.tri([...p, z], [...q, z], [...q, -z], n);
      this.tri([...p, z], [...q, -z], [...p, -z], n);
    });
    return this;
  }

  /** Turn a profile of [radius, y] about y. Listed upward the skin faces out; downward it faces in. */
  lathe(profile: P2[], sides = 14, arc = Math.PI * 2, start = 0): this {
    const smooth = sides >= 12;
    for (let i = 0; i + 1 < profile.length; i++) {
      const [r0, y0] = profile[i]!, [r1, y1] = profile[i + 1]!;
      const [nr, ny] = [y1 - y0, r0 - r1];
      for (let s = 0; s < sides; s++) {
        const a = start + (s / sides) * arc, b = start + ((s + 1) / sides) * arc;
        const on = (t: number, r: number, y: number): V3 => [Math.cos(t) * r, y, Math.sin(t) * r];
        const n = (t: number): V3 => unit([Math.cos(smooth ? t : (a + b) / 2) * nr, ny, Math.sin(smooth ? t : (a + b) / 2) * nr]);
        if (r1 > 0) this.tri(on(a, r0, y0), on(b, r1, y1), on(a, r1, y1), n(a), n(b), n(a));
        if (r0 > 0) this.tri(on(a, r0, y0), on(b, r0, y0), on(b, r1, y1), n(a), n(b), n(b));
      }
    }
    return this;
  }
  /** An upright cylinder (or cone) standing on the current place, with a chamfered top. */
  drum(r: number, h: number, sides = 14, top = r, chamfer = 0.04): this {
    return this.lathe([[0, 0], [r, 0], [top, h - chamfer], [Math.max(0, top - chamfer), h], [0, h]], sides);
  }
  ball(r: number, sides = 16, squash = 1): this {
    const rings = Math.max(4, Math.round(sides / 2));
    const on = (i: number, j: number): V3 => {
      const v = (i / rings) * Math.PI, u = (j / sides) * Math.PI * 2;
      return [Math.sin(v) * Math.cos(u), -Math.cos(v), Math.sin(v) * Math.sin(u)];
    };
    const p = (n: V3): V3 => [n[0] * r, n[1] * r * squash, n[2] * r];
    for (let i = 0; i < rings; i++) for (let j = 0; j < sides; j++) {
      const [a, b, c, d] = [on(i, j), on(i, j + 1), on(i + 1, j + 1), on(i + 1, j)];
      if (i > 0) this.tri(p(a), p(b), p(c), a, b, c);
      if (i < rings - 1) this.tri(p(a), p(c), p(d), a, c, d);
    }
    return this;
  }
  /** A tube through points. Closed loops join up. */
  pipe(points: V3[], r: number, sides = 8, closed = false, squash = 1): this {
    const n = points.length;
    const rings = points.map((p, i) => {
      const a = points[closed ? (i + n - 1) % n : Math.max(0, i - 1)]!, b = points[closed ? (i + 1) % n : Math.min(n - 1, i + 1)]!;
      const t = unit(sub(b, a));
      const side = unit(cross(t, Math.abs(t[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0])), up = cross(side, t);
      return Array.from({ length: sides }, (_, s) => {
        const w = (s / sides) * Math.PI * 2, c = Math.cos(w), d = Math.sin(w) * squash;
        const normal = unit([side[0] * c + up[0] * d, side[1] * c + up[1] * d, side[2] * c + up[2] * d]);
        return { normal, p: [p[0] + (side[0] * c + up[0] * d) * r, p[1] + (side[1] * c + up[1] * d) * r, p[2] + (side[2] * c + up[2] * d) * r] as V3 };
      });
    });
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const A = rings[i]!, B = rings[(i + 1) % n]!;
      for (let s = 0; s < sides; s++) {
        const [a, b, c, d] = [A[s]!, A[(s + 1) % sides]!, B[(s + 1) % sides]!, B[s]!];
        this.tri(a.p, b.p, c.p, a.normal, b.normal, c.normal);
        this.tri(a.p, c.p, d.p, a.normal, c.normal, d.normal);
      }
    }
    if (!closed) for (const [ring, inner] of [[rings[0]!, points[1]!], [rings[n - 1]!, points[n - 2]!]] as const) this.face(ring.map((v) => v.p), inner);
    return this;
  }
  /** A flat-lying ring (axis y), or part of one. */
  ring(R: number, r: number, around = 20, sides = 8, arc = Math.PI * 2, start = 0, squash = 1): this {
    const full = arc >= Math.PI * 2 - 1e-6;
    const points = Array.from({ length: full ? around : around + 1 }, (_, i): V3 => {
      const a = start + (i / around) * arc;
      return [Math.cos(a) * R, 0, Math.sin(a) * R];
    });
    return this.pipe(points, r, sides, full, squash);
  }

  /** A ship's body: ribs from stern to nose. Coats go deck, shoulder, side, belly, keel; `coatAt` can break the pattern up. */
  loft(ribs: Rib[], coats: readonly [Coat, Coat, Coat, Coat, Coat]): this {
    const section = (r: Rib): V3[] => {
      const y = r.lift ?? 0, shoulder = r.top - (r.drop ?? 0.28), low = r.low ?? -0.12;
      const half: P2[] = [[r.deck, r.top], [r.wide, shoulder], [r.wide, low], [r.wide * 0.55, r.keel]];
      return [...half.map(([z, h]): V3 => [r.x, h + y, z]), ...half.reverse().map(([z, h]): V3 => [r.x, h + y, -z])];
    };
    const order = [1, 2, 3, 4, 3, 2, 1, 0];            // which coat each of the eight strips wears
    for (let i = 0; i + 1 < ribs.length; i++) {
      const A = section(ribs[i]!), B = section(ribs[i + 1]!);
      const heart: V3 = [(ribs[i]!.x + ribs[i + 1]!.x) / 2, (ribs[i]!.lift ?? 0) - 0.05, 0];
      for (let s = 0; s < 8; s++) {
        this.coat(...(coats[order[s]!]! as [number, Role?]));
        this.face([A[s]!, A[(s + 1) % 8]!, B[(s + 1) % 8]!, B[s]!], heart);
      }
    }
    this.coat(...(coats[2] as [number, Role?]));
    const first = ribs[0]!, last = ribs[ribs.length - 1]!;
    this.face(section(first), [first.x + 1, 0, 0]);
    this.face(section(last), [last.x - 1, 0, 0]);
    return this;
  }

  /** Any closed set of flat triangles around the origin: rocks and moons. */
  stone(triangles: THREE.BufferGeometry, shape: (p: THREE.Vector3) => THREE.Vector3): this {
    const at = triangles.getAttribute('position'), v = new THREE.Vector3();
    const get = (i: number): V3 => { shape(v.fromBufferAttribute(at, i)); return [v.x, v.y, v.z]; };
    for (let i = 0; i < at.count; i += 3) this.face([get(i), get(i + 1), get(i + 2)], [0, 0, 0]);
    triangles.dispose();
    return this;
  }

  /**
   * Weld it all into one geometry: small enough triangles, baked ambient occlusion, hard edges and explosion chunks.
   * A big ship takes a tenth of a second, so the work comes in slices of about a millisecond: see hulls.ts, Models.
   */
  *build(opts: { chunks: number; reach: number; floor?: boolean; maxEdge?: number }): Work<THREE.BufferGeometry> {
    yield;                                                 // putting the shapes together was the first piece
    const tris = yield* subdivide(this.tris, opts.maxEdge ?? 0.75);
    const count = tris.length * 3;
    const position = new Float32Array(count * 3), normal = new Float32Array(count * 3), color = new Float32Array(count * 3);
    const info = new Float32Array(count * 4), anim = new Float32Array(count * 4), chunk = new Float32Array(count * 4);
    const occlusion = yield* bakeOcclusion(tris, opts.reach, opts.floor ?? false);
    const chunks = yield* shardOf(tris, opts.chunks);
    const hard = yield* hardEdges(tris, chunks);
    for (let i = 0; i < tris.length; i++) {
      const t = tris[i]!;
      if (i % SLICE === 0) yield;
      for (let c = 0; c < 3; c++) {
        const at = i * 3 + c;
        position.set(t.p[c]!, at * 3);
        normal.set(t.n[c]!, at * 3);
        color.set([t.c.r, t.c.g, t.c.b], at * 3);
        info.set([t.role, t.value, hard[i]!, occlusion[at]!], at * 4);
        anim.set(t.anim, at * 4);
        chunk.set(chunks[i]!, at * 4);
      }
    }
    const g = new THREE.BufferGeometry();
    const put = (name: string, data: Float32Array, size: number): void => { g.setAttribute(name, new THREE.BufferAttribute(data, size)); };
    put('position', position, 3); put('normal', normal, 3); put('aColor', color, 3);
    put('aInfo', info, 4); put('aAnim', anim, 4); put('aChunk', chunk, 4);
    g.computeBoundingBox();
    return g;
  }
}

/** Split long edges at their middle. Neighbours split a shared edge the same way, so no cracks open. */
function* subdivide(source: Tri[], maxEdge: number): Work<Tri[]> {
  let tris = source;
  for (let pass = 0; pass < 4; pass++) {
    const out: Tri[] = [];
    let split = false;
    for (let i = 0; i < tris.length; i++) {
      if (i % SLICE === SLICE - 1) yield;
      const t = tris[i]!, [a, b, c] = t.p as [V3, V3, V3], [na, nb, nc] = t.n as [V3, V3, V3];
      const long = [[a, b], [b, c], [c, a]].map(([p, q]) => Math.hypot(...sub(p!, q!)) > maxEdge) as [boolean, boolean, boolean];
      if (!long[0] && !long[1] && !long[2]) { out.push(t); continue; }
      split = true;
      const m = [midpoint(a, b), midpoint(b, c), midpoint(c, a)] as const;
      const mn = [unit(midpoint(na, nb)), unit(midpoint(nb, nc)), unit(midpoint(nc, na))] as const;
      // Walk the outline with its new points, then cut the ears off it.
      const ring: [V3, V3, boolean][] = [[a, na, false]];
      if (long[0]) ring.push([m[0], mn[0], true]);
      ring.push([b, nb, false]);
      if (long[1]) ring.push([m[1], mn[1], true]);
      ring.push([c, nc, false]);
      if (long[2]) ring.push([m[2], mn[2], true]);
      const add = (p: [V3, V3, boolean], q: [V3, V3, boolean], r: [V3, V3, boolean]): void => { out.push({ ...t, p: [p[0], q[0], r[0]], n: [p[1], q[1], r[1]] }); };
      const first = ring.findIndex((r) => r[2]), n = ring.length;
      const R = (i: number): [V3, V3, boolean] => ring[(first + i) % n]!;
      if (n === 6) { add(R(0), R(1), R(2)); add(R(2), R(3), R(4)); add(R(4), R(5), R(0)); add(R(0), R(2), R(4)); }
      else for (let i = 1; i + 1 < n; i++) add(R(0), R(i), R(i + 1));
    }
    tris = out;
    if (!split) break;
  }
  return tris;
}

/** Per triangle, one bit for each edge (the one facing corner i) where the surface turns sharply or stops, and three
 *  more for the edges along which an explosion will tear it. */
function* hardEdges(tris: Tri[], chunks: [number, number, number, number][]): Work<number[]> {
  const key = (p: V3): string => `${Math.round(p[0] * 500)},${Math.round(p[1] * 500)},${Math.round(p[2] * 500)}`;
  const flat = tris.map((t) => unit(cross(sub(t.p[1]!, t.p[0]!), sub(t.p[2]!, t.p[0]!))));
  const users = new Map<string, number[]>();
  const names: string[][] = [], out: number[] = [];
  for (let i = 0; i < tris.length; i++) {
    if (i % SLICE === 0) yield;
    const k = tris[i]!.p.map(key) as [string, string, string];
    names.push(([[1, 2], [2, 0], [0, 1]] as const).map(([a, b]) => {
      const name = k[a] < k[b] ? `${k[a]}|${k[b]}` : `${k[b]}|${k[a]}`;
      const list = users.get(name);
      if (list) list.push(i); else users.set(name, [i]);
      return name;
    }));
  }
  for (let i = 0; i < tris.length; i++) {
    if (i % SLICE === 0) yield;
    out.push(names[i]!.reduce((bits, name, e) => {
      const list = users.get(name)!;
      const sharp = list.length === 1 || list.some((o) => Math.abs(dot(flat[o]!, flat[i]!)) < 0.84);
      const torn = list.some((o) => chunks[o]![3] !== chunks[i]![3]);
      return bits | (sharp ? 1 << e : 0) | (torn ? 8 << e : 0);
    }, 0));
  }
  return out;
}

/** Break the model into chunks round random triangles: [chunk centre, seed] per triangle. */
function* shardOf(tris: Tri[], count: number): Work<[number, number, number, number][]> {
  const mid = tris.map((t): V3 => [0, 1, 2].map((k) => (t.p[0]![k]! + t.p[1]![k]! + t.p[2]![k]!) / 3) as V3);
  const seeds = Array.from({ length: count }, (_, i) => mid[Math.floor((((i + 1) * 0.6180339) % 1) * mid.length)]!);
  const own: number[] = [];
  for (const p of mid) {
    if (own.length % SLICE === 0) yield;
    let best = 0, bestD = Infinity;
    for (let i = 0; i < seeds.length; i++) {
      const q = seeds[i]!, d = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2;
      if (d < bestD) { bestD = d; best = i; }
    }
    own.push(best);
  }
  const sum = seeds.map(() => [0, 0, 0, 0]);
  own.forEach((s, i) => { const a = sum[s]!, p = mid[i]!; a[0]! += p[0]; a[1]! += p[1]; a[2]! += p[2]; a[3]!++; });
  return own.map((s) => { const a = sum[s]!; return [a[0]! / a[3]!, a[1]! / a[3]!, a[2]! / a[3]!, ((s + 1) * 0.7548777) % 1]; });
}

const RAYS: V3[] = Array.from({ length: 40 }, (_, i) => {
  const y = 1 - ((i + 0.5) / 40) * 2, r = Math.sqrt(1 - y * y), a = i * 2.3999632;
  return [Math.cos(a) * r, y, Math.sin(a) * r];
});

/** Ambient occlusion per corner: rasterise the model into a coarse voxel grid once, then march short rays through it. */
function* bakeOcclusion(tris: Tri[], reach: number, floor: boolean): Work<Float32Array> {
  const lo: V3 = [Infinity, Infinity, Infinity], hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (const t of tris) for (const p of t.p) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k]!, p[k]!); hi[k] = Math.max(hi[k]!, p[k]!); }
  const cell = Math.max(0.035, Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) / 80);
  const size = [0, 1, 2].map((k) => Math.ceil((hi[k]! - lo[k]!) / cell) + 1) as V3;
  const solid = new Uint8Array(size[0] * size[1] * size[2]);
  const at = (x: number, y: number, z: number): number => {
    const i = Math.floor((x - lo[0]) / cell), j = Math.floor((y - lo[1]) / cell), k = Math.floor((z - lo[2]) / cell);
    return i < 0 || j < 0 || k < 0 || i >= size[0] || j >= size[1] || k >= size[2] ? -1 : i + size[0] * (j + size[1] * k);
  };
  for (let n = 0; n < tris.length; n++) {
    if (n % SLICE === 0) yield;
    const [a, b, c] = tris[n]!.p as [V3, V3, V3], e = sub(b, a), f = sub(c, a);
    const steps = Math.ceil(Math.max(Math.hypot(...e), Math.hypot(...f), Math.hypot(...sub(c, b))) / (cell * 0.8)) + 1;
    for (let i = 0; i <= steps; i++) for (let j = 0; j <= steps - i; j++) {
      const u = i / steps, v = j / steps;
      const g = at(a[0] + e[0] * u + f[0] * v, a[1] + e[1] * u + f[1] * v, a[2] + e[2] * u + f[2] * v);
      if (g >= 0) solid[g] = 1;
    }
  }
  const out = new Float32Array(tris.length * 3), known = new Map<string, number>();
  for (let i = 0; i < tris.length; i++) {
    const t = tris[i]!;
    for (let c = 0; c < 3; c++) {
      const p = t.p[c]!, n = t.n[c]!;
      const key = `${Math.round(p[0] * 100)},${Math.round(p[1] * 100)},${Math.round(p[2] * 100)},${Math.round(n[0] * 4)},${Math.round(n[1] * 4)},${Math.round(n[2] * 4)}`;
      let ao = known.get(key);
      if (ao === undefined) {
        let blocked = 0, total = 0;
        for (const d of RAYS) {
          const lean = dot(d, n);
          if (lean < 0.15) continue;
          total += lean;
          for (let s = cell * 1.9; s < reach; s += cell) {
            const x = p[0] + n[0] * cell + d[0] * s, y = p[1] + n[1] * cell + d[1] * s, z = p[2] + n[2] * cell + d[2] * s;
            const g = at(x, y, z);
            if ((floor && y < 0) || (g >= 0 && solid[g])) { blocked += lean * (1 - (s / reach) * 0.7); break; }
          }
        }
        ao = 1 - 0.95 * (blocked / total);
        known.set(key, ao);
        if (known.size % 60 === 0) yield;                  // a corner marches some twenty rays: these are the slow ones
      }
      out[i * 3 + c] = ao;
    }
  }
  return out;
}
