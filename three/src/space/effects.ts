import * as THREE from 'three';
import { MOON_RADIUS } from './SpaceView';

const add = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending } as const;
/** One engine bell in the ship's own frame (forward +X, up +Y): throat place, length, radius at the lip and at the throat. */
export interface Bell { p: readonly [number, number, number]; L: number; re: number; rt: number }

/** A main engine in vacuum: a white-hot throat, a lit bell, and a wide plume that is gone almost at once. */
export class Burner {
  readonly root = new THREE.Group();
  private readonly mats: THREE.ShaderMaterial[] = [];
  private readonly lamp = new THREE.PointLight(0xffe9cf, 0, 34, 2);
  constructor(bells: readonly Bell[], lit = true) {
    const plume = new THREE.ShaderMaterial({ ...add, side: THREE.BackSide, depthTest: false, uniforms: { uOn: { value: 0 }, uTime: { value: 0 }, uShare: { value: 1.2 / (bells.length + 0.2) } },
      vertexShader: 'varying vec3 vP, vE; void main(){ vP = position; vE = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      // lengths in lip radii; x runs down the exhaust from the lip
      fragmentShader: `precision highp float; varying vec3 vP, vE; uniform float uOn, uTime, uShare;
void main() { vec3 d = normalize(vP - vE), i = 1.0 / d, a = (vec3(0.0, -11.0, -11.0) - vE) * i, b = (vec3(24.0, 11.0, 11.0) - vE) * i; vec3 lo = min(a, b), hi = max(a, b);
  float t0 = max(max(lo.x, max(lo.y, lo.z)), 0.0), t1 = min(hi.x, min(hi.y, hi.z)); if (t1 <= t0) discard; float ds = (t1 - t0) / 28.0, s = 0.0, h = 0.0; float j = fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(0.0671, 0.00584))));
  for (int k = 0; k < 28; k++) { vec3 p = vE + d * (t0 + ds * (float(k) + j)); float r = length(p.yz), w = 0.86 + p.x * 0.62; float n = exp(-2.4 * r * r / (w * w)) / (w * w) * smoothstep(24.0, 9.0, p.x) * smoothstep(11.0, 5.0, r); s += n; h += n * exp(-p.x * 1.6); }
  gl_FragColor = vec4((vec3(0.50, 0.62, 0.86) * s * uShare * 0.075 + vec3(1.0, 0.86, 0.68) * h * 0.30) * ds * uOn * (1.0 + 0.03 * sin(uTime * 71.0)), 1.0); }` });
    const skin = new THREE.ShaderMaterial({ ...add, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, uniforms: { uOn: { value: 0 } },
      vertexShader: 'varying float vK; void main(){ vK = uv.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying float vK; uniform float uOn; void main(){ float k = 1.0 - vK; gl_FragColor = vec4((vec3(1.0, 0.52, 0.24) * 0.035 * k + vec3(1.0, 0.80, 0.56) * 1.3 * pow(k, 6.0) + vec3(1.0, 0.93, 0.84) * 26.0 * smoothstep(0.86, 1.0, k)) * uOn, 1.0); }' });
    this.mats.push(plume, skin);
    const c = new THREE.Vector3(); let far = 0;
    for (const b of bells) {
      const pts = Array.from({ length: 13 }, (_, i) => { const k = i / 12; return new THREE.Vector2(Math.max(0.001, (b.rt + (b.re - b.rt) * k ** 0.62) * 0.96 - 0.02) * (i === 0 ? 0 : 1), b.L * Math.max(k, 0.015)); });
      const bell = new THREE.Mesh(new THREE.LatheGeometry(pts, 32), skin); bell.rotation.z = Math.PI / 2; bell.position.set(...b.p);
      const jet = new THREE.Mesh(new THREE.BoxGeometry(24, 22, 22).translate(12, 0, 0), plume); jet.scale.setScalar(b.re); jet.rotation.y = Math.PI; jet.position.set(b.p[0] - b.L, b.p[1], b.p[2]); jet.renderOrder = 5; jet.frustumCulled = false;
      this.root.add(bell, jet); c.add(new THREE.Vector3(b.p[0] - b.L * 0.35, b.p[1], b.p[2])); far = Math.max(far, b.re);
    }
    this.lamp.position.copy(c.multiplyScalar(1 / bells.length)); this.lamp.distance = far * 11; if (lit) this.root.add(this.lamp); this.set(0, 0);
  }
  set(on: number, time: number): void { this.root.visible = on > 0.001; for (const m of this.mats) { m.uniforms.uOn!.value = on; if (m.uniforms.uTime) m.uniforms.uTime.value = time; } this.lamp.intensity = on * 30; }
  dispose(): void { this.root.removeFromParent(); this.root.traverse((o) => { if (o instanceof THREE.Mesh) (o.geometry as THREE.BufferGeometry).dispose(); }); for (const m of this.mats) m.dispose(); this.lamp.dispose(); }
}

/** She hits: one small white flash on the dark ground, then a thin curtain of dust that climbs out of the shadow into the sunlight. */
export class Impact {
  readonly mesh: THREE.Mesh; private readonly u: Record<string, THREE.IUniform>;
  constructor() {
    const size = 0.30;
    this.u = { uAt: { value: new THREE.Vector3() }, uR: { value: new THREE.Vector3() }, uU: { value: new THREE.Vector3() }, uT: { value: -1 }, uDark: { value: 0.03 }, uSize: { value: size }, uSunSide: { value: 0 } };
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 1.2).translate(0, 0.5, 0), new THREE.ShaderMaterial({ ...add, depthTest: false, side: THREE.DoubleSide, uniforms: this.u,
      vertexShader: 'uniform vec3 uAt, uR, uU; uniform float uSize; varying vec2 vP; void main(){ vP = position.xy * uSize; gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * (uAt + uR * vP.x + uU * vP.y), 1.0); gl_Position.z = 0.0; }',
      fragmentShader: `precision highp float; varying vec2 vP; uniform float uT, uDark, uSunSide;
float h1(float x) { return fract(sin(x * 127.1) * 43758.5453); }
float n1(float x) { float i = floor(x), f = x - i; f = f * f * (3.0 - 2.0 * f); return mix(h1(i), h1(i + 1.0), f); }
void main() {
  if (uT < 0.0) discard; float r = length(vP); vec3 c = vec3(0.0);
  float fl = smoothstep(0.0, 0.03, uT) * exp(-max(uT - 0.05, 0.0) * 7.5); // flash: a point with a short warm after-glow
  c += vec3(1.0, 0.97, 0.93) * fl * (5.0 * exp(-r * r / 0.0000028) + 0.05 * exp(-r / 0.0035)); c += vec3(1.0, 0.55, 0.25) * 0.5 * exp(-r * r / 0.0000022) * exp(-uT * 1.5) * step(0.05, uT);
  if (vP.y > 0.0 && uT > 0.05) {
    float a = atan(vP.x, vP.y), aa = abs(a + 0.05 * (n1(r * 60.0) - 0.5)); float front = 0.16 * (1.0 - exp(-uT * 0.16)); // the fast grains lead
    float rays = 0.75 + 0.35 * n1(a * 13.0 + 3.0) + 0.3 * n1(a * 37.0 + r * 9.0) * n1(a * 71.0);
    float edge = (aa - 0.62) / (aa > 0.62 ? 0.05 : 0.16); float wall = exp(-edge * edge) * (a > 0.0 ? 1.0 : 0.62) + 0.13 * smoothstep(0.70, 0.45, aa); // a cone seen from the side: dense at both edges
    float q = r / front + 0.22 * (n1(a * 19.0) - 0.5) + 0.07 * (n1(a * 53.0) - 0.5); float body = smoothstep(1.05, 0.45, q) * (0.35 + 0.65 * smoothstep(0.0, 0.7, q)) * pow(0.05 / (0.02 + front), 0.8);
    float sun = smoothstep(uDark * 0.35, uDark * 1.6, vP.y + vP.x * uSunSide);
    c += vec3(1.0, 0.95, 0.88) * wall * rays * body * sun * 0.13;
  }
  gl_FragColor = vec4(c, 1.0); }` }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 30; this.mesh.visible = false;
  }
  /** `at` = place on the ground, `moon` = centre of the Moon, both seen from the eye (metres). `dark` = height of the Moon's shadow there, in radii. */
  place(at: THREE.Vector3, moon: THREE.Vector3, dark: number, sun: THREE.Vector3): void {
    const up = at.clone().sub(moon).normalize(), view = at.clone().normalize(), right = view.clone().cross(up).normalize();
    (this.u.uAt!.value as THREE.Vector3).copy(at).divideScalar(MOON_RADIUS); (this.u.uU!.value as THREE.Vector3).copy(up); (this.u.uR!.value as THREE.Vector3).copy(right); this.u.uDark!.value = dark; this.u.uSunSide!.value = right.dot(sun) * 0.35;
  }
  set(t: number): void { this.mesh.visible = t >= 0; this.u.uT!.value = t; }
  dispose(): void { this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); }
}
