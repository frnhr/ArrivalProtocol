import * as THREE from 'three';
import { FULLSCREEN_VERTEX, NOISE } from './noise';

// The planet's skin is painted once per system into two textures, with as many octaves as it likes; the per-frame shader
// then only looks things up. `paint` is the albedo (stored as its square root) and how wet the ground is; `mask` is
// night lights or lava, relief height, and two cloud layers.

const PAINT = /* glsl */ `
layout(location = 0) out vec4 outPaint;
layout(location = 1) out vec4 outMask;
in vec2 vUv;
uniform float uSpan;
uniform float uFreq;
uniform vec3 uSeed;
uniform vec3 uInk[6];         // the world's colours, see Ground
uniform float uLevel;
uniform vec2 uEyes[3];
${NOISE}

/** Winds space around a storm's eye: any noise read through it turns into a spiral. */
vec3 swirl(vec3 p, vec3 eye, float radius, float turns) {
  float d = length(p - eye) / radius;
  float a = turns * exp(-d * d * 1.4);
  float s = sin(a), c = cos(a);
  return p * c + cross(eye, p) * s + eye * dot(eye, p) * (1.0 - c);
}
vec3 dirAt(vec2 lonLat) { return vec3(sin(lonLat.x) * cos(lonLat.y), sin(lonLat.y), cos(lonLat.x) * cos(lonLat.y)); }

/** Towns as separate points of light, denser where \`people\` is high. */
float towns(vec3 p, float people) {
  float sum = 0.0;
  for (int k = 0; k < 3; k++) {
    float f = k == 0 ? 30.0 : k == 1 ? 70.0 : 130.0;
    vec3 q = p * f, i = floor(q);
    float best = 0.0;
    for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
      vec3 cell = i + vec3(x, y, z), h = hash33(cell);
      float d = length(q - cell - h);
      best = max(best, step(1.0 - people, h.x * 0.6 + h.y * 0.4) * smoothstep(k == 0 ? 0.17 : k == 1 ? 0.27 : 0.36, 0.0, d) * (0.5 + h.z));
    }
    sum += best * (k == 0 ? 0.9 : k == 1 ? 0.8 : 0.6);
  }
  return sum;
}

void main() {
  vec2 lonLat = (vUv - 0.5) * uSpan;
  vec3 n = dirAt(lonLat);
  vec3 p = n * uFreq + uSeed;
  vec3 warp = vec3(fbm(p + 3.1, 4), fbm(p + 11.7, 4), fbm(p + 23.3, 4));
  vec3 colour; float wet = 0.0, lights = 0.0, height = 0.0, cloud = 0.0, wisp = 0.0;

  vec3 eyeA = dirAt(uEyes[0] * uSpan), eyeB = dirAt(uEyes[1] * uSpan), eyeC = dirAt(uEyes[2] * uSpan);
  float size = uSpan * 0.11;

#if TERRAIN == 0 || TERRAIN == 3
  float h = fbm(p * 0.9 + warp * 1.1, 8) + 0.35 * fbm(p * 0.33 + 5.0, 3);
  float ridge = ridged(p * 1.7 + warp, 6);
  float sea = uLevel;
  vec3 abyss = uInk[0], deep = uInk[1], shallow = uInk[2], beach = uInk[3], low = uInk[4], high = uInk[5];
  float land = smoothstep(-1.0, 1.0, (h - sea) / max(fwidth(h) * 1.3, 1e-4));   // one soft texel: no stairs when seen up close
  vec3 water = mix(abyss, deep, smoothstep(sea - 0.42, sea - 0.12, h + 0.12 * warp.x));
  water = mix(water, shallow, smoothstep(sea - 0.10, sea + 0.005, h));
  float up = h - sea;
  vec3 ground = mix(beach, low * (0.8 + 0.7 * fbm(p * 7.0, 4) + 0.25), smoothstep(0.006, 0.03, up));
  ground = mix(ground, high, smoothstep(0.07, 0.24, up + ridge * 0.06));
  ground = mix(ground, vec3(0.92, 0.95, 1.0), smoothstep(0.24, 0.34, up + ridge * 0.09));
  colour = mix(water, ground, land);
  wet = 1.0 - land;
  height = land * clamp(up * 1.4 + ridge * 0.35, 0.0, 1.0);
  #if TERRAIN == 0
    // Tide cities: thick on the coasts, thinner inland, a few platforms out at sea.
    float coast = smoothstep(0.14, 0.0, abs(up));
    lights = towns(n * uFreq * 0.5, clamp(coast * 0.42 + land * 0.14 + 0.03, 0.0, 0.6));
  #else
    // The people you brought home settle like people do: round town squares, along the shore, and along the roads between.
    // Only how many live where: lamps are smaller than this texture's pixels, so the planet's own shader lights them.
    vec3 q = n * uFreq * 5.2 + 31.0, block = floor(q);
    float crowd = 0.0;
    for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
      vec3 cell = block + vec3(x, y, z), at = hash33(cell);
      float size = fract(at.x * 7.0 + at.y * 13.0); size = 0.10 + 0.34 * size * size;
      float d = length(q + 0.35 * warp - cell - at) / size;
      crowd += (0.45 + size) * exp(-d * 1.6) * step(0.2, at.z);
    }
    float plain = land * smoothstep(0.44, 0.22, up), shore = smoothstep(0.05, 0.0, up);
    float road = smoothstep(0.035, 0.0, abs(noise(n * uFreq * 3.1 + warp * 0.6 + 5.0)));
    lights = plain * clamp(crowd * (0.75 + 0.9 * fbm(n * uFreq * 22.0, 3)) + shore * 0.16 + road * 0.22 + 0.012, 0.0, 1.0);
  #endif

  vec3 c = n;
  #if TERRAIN == 0
    c = swirl(c, eyeA, size * 1.5, 5.2);
    // Each later eye has already been moved by the storm before it, so wind around where it went.
    vec3 movedB = swirl(eyeB, eyeA, size * 1.5, 5.2);
    c = swirl(c, movedB, size * 0.9, -4.2);
    c = swirl(c, swirl(swirl(eyeC, eyeA, size * 1.5, 5.2), movedB, size * 0.9, -4.2), size * 0.7, 3.6);
  #endif
  vec3 cp = c * uFreq * 1.1 + uSeed.zxy;
  vec3 cw = vec3(fbm(cp + 1.0, 3), fbm(cp + 7.0, 3), fbm(cp + 13.0, 3));
  float body = fbm(cp * vec3(0.8, 1.5, 0.8) + cw * 1.5, 8);
  float streets = ridged(cp * vec3(1.3, 3.0, 1.3) + cw * 1.2, 5);
  #if TERRAIN == 0
    cloud = smoothstep(-0.06, 0.34, body + (streets - 0.5) * 0.30);
    for (int k = 0; k < 3; k++) {
      vec3 eye = k == 0 ? eyeA : k == 1 ? eyeB : eyeC;
      float r = length(n - eye) / (size * (k == 0 ? 1.0 : k == 1 ? 0.6 : 0.45));
      float disc = smoothstep(1.5, 0.35, r + body * 0.7) * smoothstep(0.05, 0.13, r);
      cloud = clamp(max(cloud * smoothstep(0.0, 0.14, r), disc * (0.62 + streets * 0.6)), 0.0, 1.0);
    }
  #else
    // Fair weather: separate soft heaps rather than fronts.
    float heaps = fbm(cp * 2.4 + cw * 0.6, 7), fronts = fbm(cp * 0.7 + cw * 0.5, 4);
    cloud = smoothstep(0.02, 0.34, heaps * 0.9 + fronts * 0.9 + 0.02);
  #endif
  // High thin cloud drifts on its own, so it must not carry the storms' print.
  wisp = smoothstep(-0.1, 0.6, fbm(p * vec3(1.1, 3.5, 1.1) + warp * 2.5, 6));
#elif TERRAIN == 1
  float h = fbm(p * 0.8 + warp * 1.2, 8);
  float ridge = ridged(p * 1.5 + warp * 0.7, 7);
  float dunes = fbm(p * vec3(3.0, 11.0, 3.0) + warp * 6.0, 5);
  vec3 sand = mix(uInk[0], uInk[1], smoothstep(-0.3, 0.35, dunes + h));
  vec3 rock = mix(uInk[2], uInk[3], ridge);
  float basalt = smoothstep(0.02, -0.16, h + ridge * 0.08);
  colour = mix(sand, rock, smoothstep(0.5, 0.8, ridge + h * 0.5));
  colour = mix(colour, uInk[4] * (0.8 + dunes), basalt);
  height = clamp(ridge * 0.75 + h * 0.6 + 0.1, 0.0, 1.0);
  // Craters: a rim, a floor, and a splash of paler dust.
  for (int k = 0; k < 2; k++) {
    float f = k == 0 ? 2.2 : 6.0;
    vec3 q = n * uFreq * f * 0.5 + uSeed, i = floor(q);
    for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
      vec3 cell = i + vec3(x, y, z), g = hash33(cell);
      if (g.x > 0.22) continue;
      float r = 0.08 + g.y * g.y * 0.30, d = length(q - cell - 0.25 - g.zxy * 0.5) / r + warp.x * 0.18;
      float rim = smoothstep(0.75, 1.0, d) * smoothstep(1.35, 1.0, d);
      height = clamp(height + rim * 0.4 - smoothstep(0.95, 0.6, d) * 0.3, 0.0, 1.0);
      colour = mix(colour, colour * 0.55, smoothstep(0.95, 0.7, d) * 0.7);
      colour = mix(colour, uInk[5], rim * 0.35);
    }
  }
  // Lava runs in the seams of the basalt plains. On an ice world the same seams are old cracks, healed pale.
  float seam = 1.0 - smoothstep(0.0, 0.055, abs(noise(p * 2.6 + warp * 2.2)));
  float seam2 = 1.0 - smoothstep(0.0, 0.05, abs(noise(p * 6.5 + warp * 4.0)));
  lights = clamp((seam + seam2 * 0.55) * (0.25 + basalt), 0.0, 1.0) * (0.45 + 0.55 * smoothstep(-0.1, 0.3, fbm(p * 2.0, 3)));
  colour = mix(colour, uInk[5], clamp(seam * 0.5 + seam2 * 0.35, 0.0, 1.0) * uLevel * 0.6);
  vec3 cp = swirl(swirl(n, eyeA, size * 1.2, 3.0), eyeB, size, -3.0) * uFreq + uSeed.yzx;
  cloud = smoothstep(0.08, 0.62, fbm(cp * vec3(0.9, 3.2, 0.9) + warp * 1.6, 7) + 0.10) * 0.9;
  wisp = smoothstep(-0.1, 0.5, fbm(cp * vec3(1.4, 6.0, 1.4) + warp * 2.0, 6));
#else
  // An ice giant: jets of different speed shear each other into festoons; ovals sit between them.
  vec3 q = swirl(swirl(n, eyeA, size * 0.8, 4.5), eyeB, size * 0.5, -4.0);
  float curl = fbm(q * uFreq * vec3(1.2, 3.0, 1.2) + warp * 0.8, 7);
  float fine = fbm(q * uFreq * vec3(2.2, 14.0, 2.2) + warp * 2.0, 6);
  float lat = asin(clamp(q.y, -1.0, 1.0)) * uFreq * uLevel + curl * 0.42 + uSeed.y;
  float band = 0.5 + 0.5 * sin(lat * 5.0 + 1.5 * sin(lat * 2.1));
  float band2 = 0.5 + 0.5 * sin(lat * 13.0 + 2.0 * sin(lat * 3.0) + fine * 2.0);
  colour = mix(uInk[0], uInk[1], smoothstep(0.1, 0.9, band));
  colour = mix(colour, uInk[2], smoothstep(0.55, 1.0, 0.5 + 0.5 * sin(lat * 5.3 + 2.0)) * 0.7);
  colour = mix(colour, uInk[3], smoothstep(0.5, 1.0, band2 * band + fine * 0.6) * 0.65);
  colour *= 0.86 + fine * 0.55;
  for (int k = 0; k < 2; k++) {
    float r = length((n - (k == 0 ? eyeA : eyeB)) * vec3(0.75, 1.35, 1.0)) / (size * (k == 0 ? 0.5 : 0.3)) + curl * 0.35;
    colour = mix(colour, mix(uInk[4], uInk[5], smoothstep(0.35, 0.9, r)), smoothstep(1.15, 0.85, r) * 0.85);
  }
  height = band * 0.35 + fine * 0.4 + 0.3;
  cloud = smoothstep(0.1, 0.8, fine + band2 * 0.35) * 0.45;
  wisp = smoothstep(-0.2, 0.5, fine);
#endif
  outPaint = vec4(sqrt(clamp(colour, 0.0, 1.0)), wet);
  outMask = vec4(clamp(lights, 0.0, 1.0), height, cloud, wisp);
}
`;

/** What there is to paint. The numbers are the shader's. */
export const TERRAIN = { sea: 0, rock: 1, gas: 2, home: 3 } as const;
type Terrain = (typeof TERRAIN)[keyof typeof TERRAIN];

/** One planet's surface, as told to the painter. */
export interface Ground {
  readonly key: string;            // two grounds with the same key look the same
  readonly terrain: Terrain;
  /**
   * sea, home: abyss, deep, shallow, beach, lowland, highland.
   * rock: dust dark and bright, rock dark and bright, basalt, crater rims and healed cracks.
   * gas: bands dark and bright, a second dark band, bright streaks, a storm's middle and its edge.
   */
  readonly ink: readonly THREE.Color[];
  /** sea, home: the water's height. rock: how pale the cracks are. gas: how many bands. */
  readonly level: number;
  seed: THREE.Vector3;
  /** Storms, in shares of the skin from its middle. */
  eyes: readonly [number, number][];
}

/** One painted skin. `span` is how many radians of longitude and latitude the square texture covers. */
export interface Surface { readonly ground: Ground; readonly span: number; readonly freq: number; readonly size: number; readonly target: THREE.WebGLRenderTarget; rows: number }

/**
 * Paints skins, all at once or a few rows a frame. A whole one costs a weak chip a quarter of a second, so it is done
 * while something else is on show: the flight to the next system, or a player who is thinking.
 */
export class SurfacePainter {
  private readonly triangle = fullscreenTriangle();
  private readonly scene = new THREE.Scene();
  private readonly eye = new THREE.Camera();
  private readonly mesh = new THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>(this.triangle);
  private readonly materials = new Map<Terrain, THREE.ShaderMaterial>();
  private readonly linked = new Set<Terrain>();        // shaders that are ready, so that painting does not wait for one

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
  }

  /** An empty skin. */
  begin(ground: Ground, span: number, freq: number, size: number): Surface {
    const target = new THREE.WebGLRenderTarget(size, size, {
      count: 2, depthBuffer: false, generateMipmaps: false, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
      wrapS: THREE.MirroredRepeatWrapping, wrapT: THREE.MirroredRepeatWrapping, anisotropy: 4,
    });
    target.scissorTest = true;
    return { ground, span, freq, size, target, rows: 0 };
  }

  /** Get the shader of every terrain ready in the background, where the browser can. */
  link(): void {
    const probe = new THREE.WebGLRenderTarget(1, 1, { count: 2, depthBuffer: false }), before = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(probe);
    for (const terrain of Object.values(TERRAIN)) {
      if (this.linked.has(terrain)) continue;
      this.mesh.material = this.material(terrain);
      void this.renderer.compileAsync(this.scene, this.eye).then(() => this.linked.add(terrain));
    }
    this.renderer.setRenderTarget(before);
    probe.dispose();
  }

  ready(s: Surface): boolean { return this.linked.has(s.ground.terrain); }

  /** Paint the next rows. */
  paint(s: Surface, rows: number): void {
    if (s.rows >= s.size) return;
    const { renderer } = this, { terrain, ink, level, seed, eyes } = s.ground, material = this.mesh.material = this.material(terrain), u = material.uniforms;
    u['uSpan']!.value = s.span; u['uFreq']!.value = s.freq; u['uInk']!.value = ink; u['uLevel']!.value = level; u['uSeed']!.value = seed;
    u['uEyes']!.value = eyes.map(([x, y]) => new THREE.Vector2(x, y));
    s.target.scissor.set(0, s.rows, s.size, rows);
    s.rows += rows;
    // The smaller copies are made once, when there is a whole picture to shrink.
    for (const t of s.target.textures) t.generateMipmaps = s.rows >= s.size;
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(s.target);
    renderer.render(this.scene, this.eye);
    renderer.setRenderTarget(before);
  }

  private material(terrain: Terrain): THREE.ShaderMaterial {
    let m = this.materials.get(terrain);
    if (!m) {
      m = new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3, vertexShader: FULLSCREEN_VERTEX, fragmentShader: PAINT, defines: { TERRAIN: terrain }, depthTest: false, depthWrite: false,
        uniforms: { uSpan: { value: 1 }, uFreq: { value: 1 }, uSeed: { value: null }, uInk: { value: null }, uLevel: { value: 0 }, uEyes: { value: null } },
      });
      this.materials.set(terrain, m);
    }
    return m;
  }

  dispose(): void {
    for (const m of this.materials.values()) m.dispose();
    this.triangle.dispose();
  }
}

export function fullscreenTriangle(): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
  return g;
}
