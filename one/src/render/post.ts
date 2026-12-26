import * as THREE from 'three';
import { FULLSCREEN_VERTEX } from './shaders/noise';
import { fullscreenTriangle } from './shaders/planetSurface';

// The scene is drawn in linear light into a multisampled float target. Whatever is brighter than white blooms; the last
// pass bends, grades and tone-maps it. Emissive things must therefore be coloured above 1 to glow.

const DOWN = /* glsl */ `
in vec2 vUv; out vec4 outColor;
uniform sampler2D uMap; uniform vec2 uTexel; uniform bool uFirst;
vec3 take(vec2 o) {
  vec3 c = min(texture(uMap, vUv + o * uTexel).rgb, vec3(24.0));
  if (!uFirst) return c;
  float peak = max(c.r, max(c.g, c.b));
  float knee = clamp(peak - 0.95, 0.0, 0.5);
  c *= max(peak - 1.2, knee * knee) / max(peak, 1e-4);
  return c / (1.0 + max(c.r, max(c.g, c.b)) * 0.12);                 // single hot pixels must not flicker
}
void main() {
  vec3 c = take(vec2(0.0)) * 4.0 + take(vec2(-1.0)) + take(vec2(1.0)) + take(vec2(1.0, -1.0)) + take(vec2(-1.0, 1.0));
  outColor = vec4(c / 8.0, 1.0);
}`;

const UP = /* glsl */ `
in vec2 vUv; out vec4 outColor;
uniform sampler2D uMap; uniform sampler2D uAdd; uniform vec2 uTexel;
vec3 take(vec2 o) { return texture(uMap, vUv + o * uTexel).rgb; }
void main() {
  vec3 c = take(vec2(-2.0, 0.0)) + take(vec2(2.0, 0.0)) + take(vec2(0.0, 2.0)) + take(vec2(0.0, -2.0));
  c += 2.0 * (take(vec2(-1.0, 1.0)) + take(vec2(1.0)) + take(vec2(1.0, -1.0)) + take(vec2(-1.0)));
  outColor = vec4(c / 12.0 * 0.85 + texture(uAdd, vUv).rgb, 1.0);
}`;

const FINAL = /* glsl */ `
in vec2 vUv; out vec4 outColor;
uniform sampler2D uMap; uniform sampler2D uGlow;
uniform float uBloom, uFlow, uPunch, uKick, uTear, uRush, uTime, uAspect, uHaze, uEmber, uVignette, uExposure;
uniform vec4 uFlash;                       // colour and amount
uniform vec4 uCover;                       // what the picture ends in (warp, death), and how far

float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }

float valueNoise(vec2 p) {
  vec2 i = floor(p), f = p - i, u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), u.x), u.y);
}

/** Khronos neutral tone map: colours below 0.8 come out exactly as painted, so the colour law survives it. */
vec3 neutral(vec3 c) {
  const float start = 0.76, desat = 0.15;
  float low = min(c.r, min(c.g, c.b));
  c -= low < 0.08 ? low - 6.25 * low * low : 0.04;
  float peak = max(c.r, max(c.g, c.b));
  if (peak < start) return c;
  float d = 1.0 - start, squeezed = 1.0 - d * d / (peak + d - start);
  c *= squeezed / peak;
  return mix(c, vec3(squeezed), 1.0 - 1.0 / (desat * (peak - squeezed) + 1.0));
}
vec3 encode(vec3 c) { return mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0031308)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }

void main() {
  vec2 uv = vUv, mid = vUv - 0.5;
  float r2 = dot(mid * vec2(uAspect, 1.0), mid * vec2(uAspect, 1.0));

  if (uTear > 0.0) {
    // The picture comes apart in bands, like a file that stops halfway through a copy.
    float beat = floor(uTime * 18.0);
    float band = floor(vUv.y * mix(10.0, 46.0, hash(vec2(beat, 3.0)))) ;
    float slip = hash(vec2(band, beat)) - 0.5;
    uv.x += slip * step(1.0 - uTear * 0.85, hash(vec2(band, beat + 7.0))) * uTear * 0.38;
    uv.y += (hash(vec2(beat, 1.0)) - 0.5) * uTear * uTear * 0.05;
  }
  if (uHaze > 0.0) {
    float low = smoothstep(0.75, 0.0, vUv.y);
    uv += vec2(sin(vUv.y * 90.0 - uTime * 5.0 + sin(vUv.x * 30.0)), cos(vUv.x * 70.0 + uTime * 4.0)) * low * uHaze * 0.0009;
  }

  vec3 col;
  float split = (uKick * 0.010 + uTear * 0.012) * (0.25 + r2);
  if (uRush > 0.001) {
    col = vec3(0.0);
    float jitter = hash(gl_FragCoord.xy) / 10.0;
    for (int i = 0; i < 10; i++) col += texture(uMap, uv - mid * uRush * 0.28 * (float(i) / 10.0 + jitter)).rgb;
    col /= 10.0;
  } else if (split > 0.0003) {
    vec2 o = mid * split * 2.0;
    col = vec3(texture(uMap, uv + o).r, texture(uMap, uv).g, texture(uMap, uv - o).b);
  } else col = texture(uMap, uv).rgb;
  col += texture(uGlow, uv).rgb * uBloom;

  // A dimmed picture (behind a screen) loses its light but not its lamps: suns, beams and blasts still burn out to white.
  float hot = smoothstep(1.8, 5.0, max(col.r, max(col.g, col.b)));
  // Time stopped: the scene goes a little cool and quiet, but stays bright: this is where the player thinks. Time running: full colour, with a kick as it slams open.
  col *= mix(uExposure, 1.0, hot) * mix(0.95, 1.0, uFlow) * (1.0 + uPunch * 0.10);
  float grey = dot(col, vec3(0.25, 0.62, 0.13));
  col = mix(vec3(grey), col, mix(0.87, 1.06, uFlow) + uPunch * 0.22);
  col *= mix(vec3(0.93, 0.995, 1.08), vec3(1.02, 1.0, 0.985), uFlow);
  col = max(col, 0.0);
  col *= 1.0 - uVignette * smoothstep(0.18, 0.95, r2);
  if (uEmber > 0.0) {
    // Re-entry: fire licks in from the frame's edges, hottest on the leading side, and hides what is behind it.
    vec2 grain = vec2(vUv.x * 2.2 + uTime * 3.0, vUv.y * 34.0 + vUv.x * 5.0);
    float lick = valueNoise(grain) * 0.45 + valueNoise(grain * vec2(1.7, 2.6) + 7.0) * 0.35 + valueNoise(grain * vec2(3.1, 6.3) + 3.0) * 0.2;
    float reach = 0.07 + 0.22 * uEmber;
    vec2 far = vec2(1.0 - vUv.x, min(vUv.y, (1.0 - vUv.y) * 1.5));
    float border = max(1.0 - far.x / (reach * 1.5), 1.0 - far.y / reach);
    float fire = smoothstep(0.0, 1.1, border + (lick - 0.5) * 1.5) * smoothstep(0.0, 0.35, border + lick * 0.5) * uEmber;
    vec3 flame = mix(vec3(0.55, 0.02, 0.0), vec3(1.0, 0.26, 0.01), smoothstep(0.0, 0.6, fire));
    flame = mix(flame, vec3(1.6, 0.95, 0.35), smoothstep(0.55, 1.0, fire) * smoothstep(0.45, 0.8, lick));
    col = mix(col, flame, min(fire, 0.85));
  }
  col += uFlash.rgb * uFlash.a;
  col = mix(neutral(col), uCover.rgb, uCover.a);
  col = encode(clamp(col, 0.0, 1.0));
  col += (hash(gl_FragCoord.xy + fract(uTime) * 61.0) - 0.5) / 255.0 * 1.5;     // no banding in the big soft gradients
  outColor = vec4(col, 1.0);
}`;

export class Post {
  bloom = 0.55;
  flow = 0;
  punch = 0;
  kick = 0;
  tear = 0;
  rush = 0;
  haze = 0;
  ember = 0;
  exposure = 1;
  vignette = 0.42;
  readonly flash = new THREE.Vector4(1, 1, 1, 0);
  readonly cover = new THREE.Vector4(1, 1, 1, 0);
  private target: THREE.WebGLRenderTarget | null = null;
  private readonly downs: THREE.WebGLRenderTarget[] = [];
  private readonly ups: THREE.WebGLRenderTarget[] = [];
  private readonly mesh: THREE.Mesh;
  private readonly scene = new THREE.Scene();
  private readonly eye = new THREE.Camera();
  private readonly down;
  private readonly up;
  private readonly final;

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    const pass = <U extends Record<string, THREE.IUniform>>(fragmentShader: string, uniforms: U): { material: THREE.ShaderMaterial; u: U } => ({
      material: new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: FULLSCREEN_VERTEX, fragmentShader, uniforms, depthTest: false, depthWrite: false }), u: uniforms,
    });
    const map = (): { value: THREE.Texture | null } => ({ value: null });
    this.down = pass(DOWN, { uMap: map(), uTexel: { value: new THREE.Vector2() }, uFirst: { value: false } });
    this.up = pass(UP, { uMap: map(), uAdd: map(), uTexel: { value: new THREE.Vector2() } });
    this.final = pass(FINAL, {
      uMap: map(), uGlow: map(), uBloom: { value: 0 }, uFlow: { value: 0 }, uPunch: { value: 0 }, uKick: { value: 0 }, uTear: { value: 0 }, uRush: { value: 0 },
      uTime: { value: 0 }, uAspect: { value: 1 }, uHaze: { value: 0 }, uEmber: { value: 0 }, uVignette: { value: 0 }, uExposure: { value: 1 }, uFlash: { value: this.flash }, uCover: { value: this.cover },
    });
    this.mesh = new THREE.Mesh(fullscreenTriangle(), this.final.material);
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
  }

  /** Drawing-buffer size in real pixels. Fewer `levels` of bloom: a smaller glow, and fewer passes. */
  resize(width: number, height: number, samples: number, levels = 6): void {
    this.freeTargets();
    const type = THREE.HalfFloatType;
    this.target = new THREE.WebGLRenderTarget(width, height, { type, samples, resolveDepthBuffer: false });
    let w = width, h = height;
    for (let i = 0; i < levels; i++) {
      w = Math.max(2, w >> 1); h = Math.max(2, h >> 1);
      this.downs.push(new THREE.WebGLRenderTarget(w, h, { type, depthBuffer: false }));
      if (i < levels - 1) this.ups.push(new THREE.WebGLRenderTarget(w, h, { type, depthBuffer: false }));
    }
  }

  /** Get every shader of `scene` and `more` ready for this target without drawing, in the background where the browser can. */
  compile(scene: THREE.Scene, camera: THREE.Camera, more: THREE.Object3D): void {
    this.renderer.setRenderTarget(this.target);
    void this.renderer.compileAsync(scene, camera);
    void this.renderer.compileAsync(more, camera, scene);
    this.renderer.setRenderTarget(null);
  }

  render(scene: THREE.Scene, camera: THREE.Camera, time: number): void {
    const target = this.target;
    if (!target) return;
    const { renderer, down, up, final } = this;
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    let from: THREE.WebGLRenderTarget = target;
    this.downs.forEach((to, i) => {
      down.u.uMap.value = from.texture;
      down.u.uTexel.value.set(1 / from.width, 1 / from.height);
      down.u.uFirst.value = i === 0;
      this.pass(down.material, to);
      from = to;
    });
    for (let i = this.ups.length - 1; i >= 0; i--) {
      const to = this.ups[i]!;
      up.u.uMap.value = from.texture;
      up.u.uAdd.value = this.downs[i]!.texture;
      up.u.uTexel.value.set(0.5 / from.width, 0.5 / from.height);
      this.pass(up.material, to);
      from = to;
    }
    const u = final.u;
    u.uMap.value = target.texture;
    u.uGlow.value = from.texture;
    u.uBloom.value = this.bloom; u.uFlow.value = this.flow; u.uPunch.value = this.punch; u.uKick.value = this.kick; u.uTear.value = this.tear;
    u.uRush.value = this.rush; u.uHaze.value = this.haze; u.uEmber.value = this.ember; u.uVignette.value = this.vignette; u.uExposure.value = this.exposure;
    u.uTime.value = time % 1000;
    u.uAspect.value = target.width / target.height;
    this.pass(final.material, null);
  }

  private pass(material: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null): void {
    this.mesh.material = material;
    this.renderer.setRenderTarget(to);
    this.renderer.render(this.scene, this.eye);
  }

  private freeTargets(): void {
    this.target?.dispose();
    for (const t of [...this.downs, ...this.ups]) t.dispose();
    this.downs.length = this.ups.length = 0;
  }

  dispose(): void {
    this.freeTargets();
    for (const p of [this.down, this.up, this.final]) p.material.dispose();
    this.mesh.geometry.dispose();
  }
}
