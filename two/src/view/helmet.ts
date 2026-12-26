import * as THREE from 'three';
import { Quad } from './adapt/post';

const W = 320, H = 200;
const FRAG = `
varying vec2 vUv; uniform sampler2D t; uniform float time; uniform float bad;
float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + time) * 43758.5453); }
vec3 aces(vec3 x) { return clamp(x * (2.51 * x + 0.03) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
void main() {
  vec2 q = vec2(vUv.x, 1.0 - vUv.y) - 0.5; float r = dot(q, q);
  vec2 uv = q * (1.0 + r * 0.35 - 0.06) + 0.5;
  float roll = h(vec2(floor(vUv.y * 40.0), 3.0)); uv.x += bad * (roll - 0.5) * 0.06 * step(0.8, roll);
  vec3 c = texture2D(t, uv).rgb * 1.6;
  vec2 px = vec2(1.0 / ${W}.0, 0.0);
  c = mix(c, (texture2D(t, uv + px).rgb + texture2D(t, uv - px).rgb) * 0.8, 0.3);
  c = aces(c * (1.0 - r * 1.4)); float g = dot(c, vec3(0.3, 0.59, 0.11)); c = mix(vec3(g), c, 0.45) * vec3(0.97, 1.0, 0.96);
  c = pow(c, vec3(1.0 / 2.2));
  c += (h(floor(gl_FragCoord.xy)) - 0.5) * (0.13 + bad * 0.3) + 0.012;
  c *= 0.93 + 0.07 * sin(vUv.y * ${H}.0 * 3.14159);
  gl_FragColor = vec4(c, 1.0);
}`;

/** The small picture from the selected person's helmet: 12 frames a second, grainy, late by a frame. */
export class Helmet {
  readonly canvas = document.createElement('canvas');
  readonly cam = new THREE.PerspectiveCamera(62, W / H, 0.05, 15);
  private readonly g: CanvasRenderingContext2D;
  private readonly rt = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType });
  private readonly out = new THREE.WebGLRenderTarget(W, H, { depthBuffer: false });
  private readonly quad: Quad;
  private readonly buf = new Uint8Array(W * H * 4);
  private readonly img: ImageData;
  private t = 0; private hold = 0; private seizeT = 0; private reading = false; private on = false;
  constructor(private readonly r: THREE.WebGLRenderer) {
    this.canvas.width = W; this.canvas.height = H;
    this.g = this.canvas.getContext('2d')!;
    this.img = this.g.createImageData(W, H);
    this.quad = new Quad(FRAG, { t: { value: this.rt.texture }, time: { value: 0 }, bad: { value: 0 } });
    this.blank();
  }
  blank(): void { this.on = false; this.g.fillStyle = '#050606'; this.g.fillRect(0, 0, W, H); }

  /** Hands are on this person: the picture comes late, sticks and drops out until they let go. */
  seize(secs: number): void { this.seizeT = Math.max(this.seizeT, secs); this.hold = 0.12; }
  get seized(): boolean { return this.seizeT > 0; }
  private noise(): void {
    const g = this.g, y = Math.floor(Math.random() * H);
    g.fillStyle = '#070808'; g.fillRect(0, 0, W, H);
    for (let i = 0; i < 26; i++) { const k = Math.floor(18 + Math.random() * 46); g.fillStyle = `rgba(${k},${k + 3},${k},${0.25 + Math.random() * 0.5})`; g.fillRect(Math.random() * W, (y + Math.random() * 40) % H, 20 + Math.random() * 180, 1 + Math.random() * 2); }
  }

  /** `place` puts the camera; returns false when there is no picture. */
  update(dt: number, scene: THREE.Scene, place: ((c: THREE.PerspectiveCamera) => void) | null, bad: number): void {
    if (!place) { if (this.on) this.blank(); return; }
    this.t += dt;
    if (this.seizeT > 0) {
      this.seizeT -= dt;
      if ((this.hold -= dt) > 0) return;
      const r = Math.random();
      if (r < 0.1) { this.noise(); this.hold = 0.06 + Math.random() * 0.16; return; }
      if (r < 0.2) { this.hold = 0.1 + Math.random() * 0.3; return; }
    }
    if (this.t < 1 / 12 || this.reading) return;
    this.t = 0; this.on = true;
    place(this.cam);
    this.cam.updateMatrixWorld();
    const r = this.r, sh = r.shadowMap.autoUpdate;
    r.shadowMap.autoUpdate = false;
    r.setRenderTarget(this.rt); r.setClearColor(0, 1); r.clear(); r.render(scene, this.cam);
    r.shadowMap.autoUpdate = sh;
    const u = this.quad.mat.uniforms;
    u.time!.value = (u.time!.value + 0.37) % 9; u.bad!.value = bad;
    this.quad.draw(r, this.out);
    r.setRenderTarget(null);
    this.reading = true;
    r.readRenderTargetPixelsAsync(this.out, 0, 0, W, H, this.buf).then(() => {
      this.reading = false;
      if (!this.on) return;
      this.img.data.set(this.buf);
      this.g.putImageData(this.img, 0, 0);
    }, () => { this.reading = false; });
  }
  dispose(): void { this.rt.dispose(); this.out.dispose(); this.quad.dispose(); }
}
