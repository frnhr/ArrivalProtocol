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

  // Storm eyes sit where the camera sees them best: one big, one mid, one small.
  vec3 eyeA = dirAt(vec2(-0.24, 0.07) * uSpan), eyeB = dirAt(vec2(0.20, 0.13) * uSpan), eyeC = dirAt(vec2(0.07, -0.14) * uSpan);
  float size = uSpan * 0.11;

#if REGION == 0 || REGION == 3
  float h = fbm(p * 0.9 + warp * 1.1, 8) + 0.35 * fbm(p * 0.33 + 5.0, 3);
  float ridge = ridged(p * 1.7 + warp, 6);
  #if REGION == 0
    float sea = 0.15;
    vec3 abyss = vec3(0.004, 0.075, 0.13), deep = vec3(0.008, 0.20, 0.27), shallow = vec3(0.09, 0.66, 0.60);
    vec3 beach = vec3(0.80, 0.66, 0.42), low = vec3(0.075, 0.24, 0.10), high = vec3(0.30, 0.24, 0.13);
  #else
    float sea = 0.07;
    vec3 abyss = vec3(0.008, 0.075, 0.24), deep = vec3(0.012, 0.19, 0.46), shallow = vec3(0.10, 0.58, 0.72);
    vec3 beach = vec3(0.88, 0.80, 0.55), low = vec3(0.075, 0.30, 0.085), high = vec3(0.24, 0.32, 0.12);
  #endif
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
  #if REGION == 0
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
  #if REGION == 0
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
  #if REGION == 0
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
#elif REGION == 1
  float h = fbm(p * 0.8 + warp * 1.2, 8);
  float ridge = ridged(p * 1.5 + warp * 0.7, 7);
  float dunes = fbm(p * vec3(3.0, 11.0, 3.0) + warp * 6.0, 5);
  vec3 sand = mix(vec3(0.27, 0.075, 0.045), vec3(0.62, 0.30, 0.135), smoothstep(-0.3, 0.35, dunes + h));
  vec3 rock = mix(vec3(0.10, 0.03, 0.03), vec3(0.30, 0.09, 0.05), ridge);
  float basalt = smoothstep(0.02, -0.16, h + ridge * 0.08);
  colour = mix(sand, rock, smoothstep(0.5, 0.8, ridge + h * 0.5));
  colour = mix(colour, vec3(0.040, 0.022, 0.032) * (0.8 + dunes), basalt);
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
      colour = mix(colour, vec3(0.80, 0.42, 0.20), rim * 0.35);
    }
  }
  // Lava runs in the seams of the basalt plains.
  float seam = 1.0 - smoothstep(0.0, 0.055, abs(noise(p * 2.6 + warp * 2.2)));
  float seam2 = 1.0 - smoothstep(0.0, 0.05, abs(noise(p * 6.5 + warp * 4.0)));
  lights = clamp((seam + seam2 * 0.55) * (0.25 + basalt), 0.0, 1.0) * (0.45 + 0.55 * smoothstep(-0.1, 0.3, fbm(p * 2.0, 3)));
  vec3 cp = swirl(swirl(n, eyeA, size * 1.2, 3.0), eyeB, size, -3.0) * uFreq + uSeed.yzx;
  cloud = smoothstep(0.08, 0.62, fbm(cp * vec3(0.9, 3.2, 0.9) + warp * 1.6, 7) + 0.10) * 0.9;
  wisp = smoothstep(-0.1, 0.5, fbm(cp * vec3(1.4, 6.0, 1.4) + warp * 2.0, 6));
#else
  // An ice giant: jets of different speed shear each other into festoons; ovals sit between them.
  vec3 q = swirl(swirl(n, eyeA, size * 0.8, 4.5), eyeB, size * 0.5, -4.0);
  float curl = fbm(q * uFreq * vec3(1.2, 3.0, 1.2) + warp * 0.8, 7);
  float fine = fbm(q * uFreq * vec3(2.2, 14.0, 2.2) + warp * 2.0, 6);
  float lat = asin(clamp(q.y, -1.0, 1.0)) * uFreq + curl * 0.42;
  float band = 0.5 + 0.5 * sin(lat * 5.0 + 1.5 * sin(lat * 2.1));
  float band2 = 0.5 + 0.5 * sin(lat * 13.0 + 2.0 * sin(lat * 3.0) + fine * 2.0);
  colour = mix(vec3(0.13, 0.11, 0.46), vec3(0.52, 0.46, 0.90), smoothstep(0.1, 0.9, band));
  colour = mix(colour, vec3(0.16, 0.44, 0.80), smoothstep(0.55, 1.0, 0.5 + 0.5 * sin(lat * 5.3 + 2.0)) * 0.7);
  colour = mix(colour, vec3(0.97, 0.90, 0.98), smoothstep(0.5, 1.0, band2 * band + fine * 0.6) * 0.65);
  colour *= 0.86 + fine * 0.55;
  for (int k = 0; k < 2; k++) {
    float r = length((n - (k == 0 ? eyeA : eyeB)) * vec3(0.75, 1.35, 1.0)) / (size * (k == 0 ? 0.5 : 0.3)) + curl * 0.35;
    colour = mix(colour, mix(vec3(0.98, 0.90, 1.0), vec3(0.45, 0.36, 0.86), smoothstep(0.35, 0.9, r)), smoothstep(1.15, 0.85, r) * 0.85);
  }
  height = band * 0.35 + fine * 0.4 + 0.3;
  cloud = smoothstep(0.1, 0.8, fine + band2 * 0.35) * 0.45;
  wisp = smoothstep(-0.2, 0.5, fine);
#endif
  outPaint = vec4(sqrt(clamp(colour, 0.0, 1.0)), wet);
  outMask = vec4(clamp(lights, 0.0, 1.0), height, cloud, wisp);
}
`;

const SEEDS = [new THREE.Vector3(3.7, 1.3, 8.2), new THREE.Vector3(12.4, 5.1, 2.8), new THREE.Vector3(0.6, 0, 4.4), new THREE.Vector3(21.3, 6.6, 13.4)];

/** One region's skin. `span` is how many radians of longitude and latitude the square texture covers. */
export interface Surface { readonly region: number; readonly span: number; readonly freq: number; readonly size: number; readonly target: THREE.WebGLRenderTarget; rows: number }

/**
 * Paints skins, all at once or a few rows a frame. A whole one costs a weak chip a quarter of a second, so the next one
 * is painted while a menu is up or the player is thinking, and a battle opens without a hitch.
 */
export class SurfacePainter {
  private readonly triangle = fullscreenTriangle();
  private readonly scene = new THREE.Scene();
  private readonly eye = new THREE.Camera();
  private readonly mesh = new THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>(this.triangle);
  private readonly materials = new Map<number, THREE.ShaderMaterial>();
  private readonly linked = new Set<number>();          // regions whose shader is ready, so that painting does not wait for it

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
  }

  /** An empty skin, and its shader on its way. */
  begin(region: number, span: number, freq: number, size: number): Surface {
    const target = new THREE.WebGLRenderTarget(size, size, {
      count: 2, depthBuffer: false, generateMipmaps: false, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
      wrapS: THREE.MirroredRepeatWrapping, wrapT: THREE.MirroredRepeatWrapping, anisotropy: 4,
    });
    target.scissorTest = true;
    if (!this.linked.has(region)) {
      this.mesh.material = this.material(region);
      const before = this.renderer.getRenderTarget();
      this.renderer.setRenderTarget(target);
      void this.renderer.compileAsync(this.scene, this.eye).then(() => this.linked.add(region));
      this.renderer.setRenderTarget(before);
    }
    return { region, span, freq, size, target, rows: 0 };
  }

  ready(s: Surface): boolean { return this.linked.has(s.region); }

  /** Paint the next rows. True when the skin is complete. */
  paint(s: Surface, rows: number): boolean {
    if (s.rows >= s.size) return true;
    const { renderer } = this, material = this.mesh.material = this.material(s.region), u = material.uniforms;
    u['uSpan']!.value = s.span; u['uFreq']!.value = s.freq;
    s.target.scissor.set(0, s.rows, s.size, rows);
    s.rows += rows;
    const done = s.rows >= s.size;
    // The smaller copies are made once, when there is a whole picture to shrink.
    for (const t of s.target.textures) t.generateMipmaps = done;
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(s.target);
    renderer.render(this.scene, this.eye);
    renderer.setRenderTarget(before);
    return done;
  }

  private material(region: number): THREE.ShaderMaterial {
    let m = this.materials.get(region);
    if (!m) {
      m = new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3, vertexShader: FULLSCREEN_VERTEX, fragmentShader: PAINT, defines: { REGION: region },
        uniforms: { uSpan: { value: 1 }, uFreq: { value: 1 }, uSeed: { value: SEEDS[region] } }, depthTest: false, depthWrite: false,
      });
      this.materials.set(region, m);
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
