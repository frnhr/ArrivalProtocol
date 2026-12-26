import * as THREE from 'three';
import type { FileKind } from '../sim/types';
import type { Know } from './know';
import type { LampPose } from './lamps';

const LAMPS = 6, DUST = 2600, BOX = 15;
const V = new THREE.Vector3(), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3();
const rand = (a: number, b: number): number => a + Math.random() * (b - a);

interface Bit { p: THREE.Vector3; v: THREE.Vector3; r: THREE.Euler; w: THREE.Vector3; size: number; life: number; age: number; drag: number }

/** Small solid things adrift, lit by the real lamps. */
class Swarm {
  readonly mesh: THREE.InstancedMesh;
  private bits: Bit[] = [];
  constructor(geo: THREE.BufferGeometry, mat: THREE.Material, private readonly max: number) {
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.receiveShadow = true;
  }
  add(b: Omit<Bit, 'age' | 'r'>): void {
    if (this.bits.length >= this.max) this.bits.shift();
    this.bits.push({ ...b, age: 0, r: new THREE.Euler(rand(0, 6), rand(0, 6), rand(0, 6)) });
  }
  clear(): void { this.bits.length = 0; }
  get live(): number { return this.bits.length; }
  update(dt: number): void {
    let n = 0;
    this.bits = this.bits.filter((b) => (b.age += dt) < b.life);
    for (const b of this.bits) {
      b.v.multiplyScalar(Math.exp(-b.drag * dt));
      b.p.addScaledVector(b.v, dt);
      if (b.p.y < b.size) { b.p.y = b.size; b.v.y = Math.abs(b.v.y) * 0.3; }
      if (b.p.y > 2.6) b.v.y = -Math.abs(b.v.y) * 0.3;
      b.r.x += b.w.x * dt; b.r.y += b.w.y * dt; b.r.z += b.w.z * dt;
      const k = Math.min(1, b.age * 12) * Math.min(1, (b.life - b.age) / 2);
      M.compose(b.p, Q.setFromEuler(b.r), S.setScalar(b.size * k));
      this.mesh.setMatrixAt(n++, M);
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

const DUST_VERT = `
attribute vec4 seed; uniform float time; uniform vec3 middle; uniform float px; uniform float cap;
uniform vec4 lampP[${LAMPS}]; uniform vec4 lampD[${LAMPS}];
uniform sampler2D kMask; uniform vec2 kSize; varying float vA;
void main() {
  vec3 p = seed.xyz * vec3(${BOX}.0, 2.5, ${BOX}.0);
  p += vec3(sin(time * 0.11 + seed.w * 40.0), 0.5 * sin(time * 0.07 + seed.w * 71.0), cos(time * 0.09 + seed.w * 23.0)) * 0.35;
  p.xz = middle.xz + mod(p.xz - middle.xz, ${BOX}.0) - ${BOX}.0 * 0.5;
  p.y = 0.08 + mod(p.y, 2.5);
  vec4 k = texture2D(kMask, p.xz / kSize);
  float a = 0.0;
  for (int i = 0; i < ${LAMPS}; i++) {
    if (lampP[i].w <= 0.0) continue;
    vec3 d = p - lampP[i].xyz; float q = length(d);
    float c = dot(d / max(q, 0.01), lampD[i].xyz);
    a += lampP[i].w * smoothstep(0.86, 0.95, c) * smoothstep(8.0, 0.6, q) / (0.5 + q * q * 0.16);
  }
  a = a * k.a * k.r + 0.05 * k.b * k.a * k.r;
  vA = a * (0.35 + 0.65 * fract(seed.w * 97.0));
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = vA < 0.004 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;
  // A mote right in front of a long lens would be a snowball.
  float s = px * 0.012 / -mv.z; gl_PointSize = clamp(s, 1.0, cap); vA *= clamp(cap * 1.6 / s, 0.25, 1.0);
}`;
const DUST_FRAG = `varying float vA; void main() { float r = length(gl_PointCoord - 0.5); gl_FragColor = vec4(vec3(1.0, 0.95, 0.87) * vA * smoothstep(0.5, 0.2, r) * 0.5, 1.0); }`;

const BEAM_VERT = `varying vec3 vP; varying vec3 vN; varying float vL; void main() { vL = uv.y; vec4 w = modelMatrix * vec4(position, 1.0); vP = w.xyz; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * w; }`;
const BEAM_FRAG = `
varying vec3 vP; varying vec3 vN; varying float vL; uniform float power; uniform sampler2D kMask; uniform vec2 kSize;
void main() {
  vec3 v = normalize(cameraPosition - vP); vec4 k = texture2D(kMask, vP.xz / kSize);
  float e = pow(abs(dot(v, normalize(vN))), 2.4), d = vL;
  float a = e * power * k.r * k.a * (1.0 - smoothstep(0.35, 1.0, d)) * smoothstep(0.0, 0.05, d) / (0.4 + d * 6.0);
  gl_FragColor = vec4(vec3(1.0, 0.95, 0.86) * a, 1.0);
}`;

const FOG_VERT = `
attribute vec4 seed; attribute vec3 from; attribute vec3 vel; uniform float t; uniform float px; varying float vA; varying float vR;
void main() {
  float k = 1.0 - exp(-t * 2.4);
  vec3 p = from + vel * k + vec3(0.0, 0.25 * k, 0.0);
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = min(900.0, px * (0.35 + 1.7 * k) * (0.6 + seed.w * 0.8) / -mv.z);
  vA = smoothstep(0.0, 0.12, t) * (1.0 - smoothstep(0.42 + seed.x * 0.2, 0.62 + seed.x * 0.4, t));
  vR = seed.y * 6.28;
}`;
const FOG_FRAG = `
varying float vA; varying float vR; uniform float gain;
float h(vec2 p) { return fract(sin(dot(p, vec2(12.99, 78.23))) * 43758.5); }
float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y); }
void main() {
  vec2 q = gl_PointCoord - 0.5; float r = length(q);
  q = mat2(cos(vR), -sin(vR), sin(vR), cos(vR)) * q;
  float c = n(q * 5.0 + vR) * 0.6 + n(q * 11.0) * 0.4;
  float a = vA * smoothstep(0.5, 0.08, r) * (0.35 + 0.9 * c);
  if (a < 0.004) discard;
  gl_FragColor = vec4(vec3(0.62, 0.66, 0.7) * gain, a * 0.3);
}`;

const TAG: Record<FileKind, number> = { light: 0xd8cfa8, air: 0x9fb4bd, motor: 0xa07f55, eye: 0x8c9a86, lock: 0x8a8a8a, guest: 0x3a3a3c };

export class Fx {
  readonly group = new THREE.Group();
  private readonly globs: Swarm; private readonly chips: Swarm; private readonly sheets: Swarm;
  private readonly dust: THREE.Points; private readonly dustU: Record<string, THREE.IUniform>;
  private readonly beams: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>[] = [];
  private readonly flash = new THREE.PointLight(0xffd9a8, 0, 9, 1.8);
  private readonly star: THREE.Sprite;
  private fogs: { p: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>; t: number }[] = [];
  /** A faint light behind the subject of a shot. The muzzle flash borrows the same lamp for its moment. */
  rim: { at: THREE.Vector3; power: number; color: number } | null = null;
  private readonly burst = new THREE.Vector3(); private fresh = false;
  private flashT = 1; private time = 0; private readonly cards: THREE.Group[] = [];
  private readonly cardGeo = new THREE.BoxGeometry(0.075, 0.022, 0.11); private readonly edgeGeo = new THREE.BoxGeometry(0.077, 0.012, 0.03);

  constructor(private readonly know: Know) {
    const wet = new THREE.MeshStandardMaterial({ color: 0x240705, roughness: 0.14, metalness: 0 }), hard = new THREE.MeshStandardMaterial({ color: 0x8b8d8c, roughness: 0.42, metalness: 0.7 });
    know.patch(wet); know.patch(hard);
    this.globs = new Swarm(new THREE.IcosahedronGeometry(1, 2), wet, 160);
    const chip = new THREE.TetrahedronGeometry(1, 0); chip.scale(1, 0.35, 0.7);
    this.chips = new Swarm(chip, hard, 200);
    // Checklist pages, wrappers, a glove liner: what lies about on a ship.
    const page = new THREE.PlaneGeometry(1, 1.4, 3, 4), pp = page.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pp.count; i++) pp.setZ(i, 0.16 * Math.sin(pp.getX(i) * 2.6 + pp.getY(i) * 1.7));
    page.computeVertexNormals();
    const paper = new THREE.MeshStandardMaterial({ color: 0x9a978c, roughness: 0.92, metalness: 0, side: THREE.DoubleSide });
    know.patch(paper);
    this.sheets = new Swarm(page, paper, 90);
    const seed = new Float32Array(DUST * 4); for (let i = 0; i < seed.length; i++) seed[i] = Math.random();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(DUST * 3), 3));
    g.setAttribute('seed', new THREE.BufferAttribute(seed, 4));
    this.dustU = { time: { value: 0 }, middle: { value: new THREE.Vector3() }, px: { value: 900 }, cap: { value: 2 }, lampP: { value: Array.from({ length: LAMPS }, () => new THREE.Vector4()) }, lampD: { value: Array.from({ length: LAMPS }, () => new THREE.Vector4(0, -1, 0, 0)) }, kMask: know.uniforms.kMask, kSize: know.uniforms.kSize };
    this.dust = new THREE.Points(g, new THREE.ShaderMaterial({ vertexShader: DUST_VERT, fragmentShader: DUST_FRAG, uniforms: this.dustU, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }));
    this.dust.frustumCulled = false;
    const cone = new THREE.ConeGeometry(Math.tan(0.4) * 6.5, 6.5, 40, 1, true);
    cone.translate(0, -3.25, 0); cone.rotateX(-Math.PI / 2);
    const uv = cone.getAttribute('uv') as THREE.BufferAttribute; for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
    for (let i = 0; i < LAMPS; i++) {
      const b = new THREE.Mesh(cone, new THREE.ShaderMaterial({ vertexShader: BEAM_VERT, fragmentShader: BEAM_FRAG, uniforms: { power: { value: 0 }, kMask: know.uniforms.kMask, kSize: know.uniforms.kSize }, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
      b.visible = false; b.frustumCulled = false; this.beams.push(b); this.group.add(b);
    }
    this.star = new THREE.Sprite(new THREE.SpriteMaterial({ map: starMap(), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, color: new THREE.Color(6, 4.8, 3.2) }));
    this.star.visible = false;
    this.group.add(this.globs.mesh, this.chips.mesh, this.sheets.mesh, this.dust, this.flash, this.star);
  }

  /** Sizes are in pixels of the picture being drawn: call with its height over the tangent of half its view. */
  lens(px: number, tall = 200): void { this.dustU.px!.value = px; this.dustU.cap!.value = Math.max(1.5, Math.min(px * 0.0018, tall * 0.0042)); }
  get busy(): boolean { return this.globs.live + this.chips.live + this.sheets.live > 0 || this.fogs.length > 0; }

  shot(from: THREE.Vector3, dir: THREE.Vector3): void {
    this.burst.copy(from).addScaledVector(dir, 0.25); this.fresh = true; this.star.position.copy(from).addScaledVector(dir, 0.12);
    this.flashT = 0;
    for (let i = 0; i < 5; i++) this.chips.add({ p: from.clone(), v: V.copy(dir).multiplyScalar(rand(0.2, 0.8)).add(new THREE.Vector3(rand(-0.4, 0.4), rand(0, 0.5), rand(-0.4, 0.4))).clone(), w: new THREE.Vector3(rand(-6, 6), rand(-6, 6), rand(-6, 6)), size: rand(0.006, 0.012), life: 14, drag: 0.5 });
  }
  /** `wet`: a person or a body behind the hole. */
  hit(at: THREE.Vector3, dir: THREE.Vector3, wet: boolean, air: boolean): void {
    const drag = air ? 1.7 : 0.35;
    for (let i = 0; i < 34; i++) this.chips.add({ p: at.clone(), v: V.copy(dir).multiplyScalar(rand(-1.3, 1.1) * (i % 2 ? 1 : 0.35)).add(new THREE.Vector3(rand(-1, 1), rand(-0.6, 1), rand(-1, 1))).clone(), w: new THREE.Vector3(rand(-9, 9), rand(-9, 9), rand(-9, 9)), size: rand(0.007, 0.03), life: rand(9, 20), drag });
    if (wet) for (let i = 0; i < 30; i++) this.globs.add({ p: at.clone(), v: V.copy(dir).multiplyScalar(rand(-0.45, 0.6)).add(new THREE.Vector3(rand(-0.4, 0.4), rand(-0.15, 0.4), rand(-0.4, 0.4))).clone(), w: new THREE.Vector3(), size: rand(0.008, 0.02) * (i % 5 ? 1 : 2.1), life: rand(10, 22), drag: drag * 1.2 });
  }
  spark(at: THREE.Vector3, dir: THREE.Vector3): void {
    for (let i = 0; i < 12; i++) this.chips.add({ p: at.clone(), v: new THREE.Vector3(-dir.x + rand(-1, 1), rand(-0.3, 1), -dir.z + rand(-1, 1)).multiplyScalar(rand(0.3, 1.2)), w: new THREE.Vector3(rand(-9, 9), 0, rand(-9, 9)), size: rand(0.005, 0.014), life: 9, drag: 0.8 });
  }
  /** The air leaves: moisture turns white for a second, everything loose goes with it. */
  vent(tiles: THREE.Vector3[], out: THREE.Vector3): void {
    const n = Math.min(150, 24 + tiles.length * 5), seed = new Float32Array(n * 4), from = new Float32Array(n * 3), vel = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const t = tiles[Math.floor(Math.random() * tiles.length)]!, p = new THREE.Vector3(t.x + rand(-0.7, 0.7), rand(0.1, 2.1), t.z + rand(-0.7, 0.7));
      const v = V.copy(out).setY(1).sub(p); const d = v.length(); v.normalize().multiplyScalar(Math.min(d * 0.8, rand(2.5, 7)));
      p.toArray(from, i * 3); v.toArray(vel, i * 3); for (let k = 0; k < 4; k++) seed[i * 4 + k] = Math.random();
    }
    // Loose things start where they lie and are at the door within a second; a few are left turning in nothing.
    for (let i = 0; i < 210; i++) {
      const t = tiles[Math.floor(Math.random() * tiles.length)]!, p = new THREE.Vector3(t.x + rand(-0.7, 0.7), rand(0.05, i % 3 ? 1.1 : 2), t.z + rand(-0.7, 0.7));
      const v = new THREE.Vector3(out.x + rand(-0.35, 0.35), rand(0.5, 1.5), out.z + rand(-0.35, 0.35)).sub(p), stay = i % 6 === 0, page = i % 5 < 2;
      const secs = rand(0.55, 1.05), life = stay ? rand(8, 16) : secs + rand(0.05, 0.3);
      v.multiplyScalar(stay ? rand(0.12, 0.35) : 1 / secs);
      const bit = { p, v, w: new THREE.Vector3(rand(-9, 9), rand(-9, 9), rand(-9, 9)).multiplyScalar(stay ? 0.3 : 1), life: life + (stay ? 0 : 0.5), drag: stay ? 0.25 : 0.05 };
      if (page) this.sheets.add({ ...bit, size: rand(0.035, 0.1) }); else this.chips.add({ ...bit, size: rand(0.008, 0.032) });
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(from, 3)); g.setAttribute('from', new THREE.BufferAttribute(from, 3)); g.setAttribute('vel', new THREE.BufferAttribute(vel, 3)); g.setAttribute('seed', new THREE.BufferAttribute(seed, 4));
    const p = new THREE.Points(g, new THREE.ShaderMaterial({ vertexShader: FOG_VERT, fragmentShader: FOG_FRAG, uniforms: { t: { value: 0 }, px: this.dustU.px!, gain: { value: 0.2 } }, transparent: true, depthWrite: false }));
    p.frustumCulled = false;
    this.group.add(p); this.fogs.push({ p, t: 0 });
  }
  /** A file in the hand: a small dark cartridge with a painted edge. */
  card(kind: FileKind): THREE.Group {
    const g = new THREE.Group(), body = new THREE.MeshStandardMaterial({ color: 0x6d6f70, roughness: 0.5, metalness: 0.2, emissive: 0x15171a }), edge = new THREE.MeshStandardMaterial({ color: TAG[kind], roughness: 0.6, emissive: TAG[kind], emissiveIntensity: 0.35 });
    g.add(new THREE.Mesh(this.cardGeo, body), new THREE.Mesh(this.edgeGeo, edge), new THREE.Mesh(this.edgeGeo, edge));
    g.children[1]!.position.z = 0.042; g.children[2]!.position.z = -0.042; g.scale.setScalar(1.5);
    this.group.add(g); this.cards.push(g);
    return g;
  }
  dropCard(g: THREE.Group): void {
    const i = this.cards.indexOf(g); if (i >= 0) this.cards.splice(i, 1);
    this.group.remove(g); for (const c of g.children) ((c as THREE.Mesh).material as THREE.Material).dispose();
  }
  calm(): void {
    for (const c of [...this.cards]) this.dropCard(c);
    for (const f of this.fogs) this.dropFog(f.p);
    this.fogs = []; this.flashT = 1;
  }
  clear(): void { this.calm(); this.globs.clear(); this.chips.clear(); this.sheets.clear(); }
  private dropFog(p: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>): void { this.group.remove(p); p.geometry.dispose(); p.material.dispose(); }

  /** `px`: picture height in pixels over the tangent of half the view, for sizes. */
  update(dt: number, middle: THREE.Vector3, lamps: LampPose[], px: number, dust: boolean, beams: boolean): void {
    this.time += dt;
    this.dustU.time!.value = this.time; (this.dustU.middle!.value as THREE.Vector3).copy(middle); this.dustU.px!.value = px;
    this.dust.visible = dust;
    for (let i = 0; i < LAMPS; i++) {
      const l = lamps[i], b = this.beams[i]!;
      (this.dustU.lampP!.value as THREE.Vector4[])[i]!.set(l?.pos.x ?? 0, l?.pos.y ?? 0, l?.pos.z ?? 0, l?.power ?? 0);
      b.visible = beams && !!l && l.air > 0.02;
      if (!l) continue;
      (this.dustU.lampD!.value as THREE.Vector4[])[i]!.set(l.dir.x, l.dir.y, l.dir.z, 0);
      b.position.copy(l.pos); b.lookAt(V.copy(l.pos).add(l.dir)); b.material.uniforms.power!.value = 0.16 * l.power * l.air;
    }
    // One whole picture of it, however slow the machine is.
    if (this.fresh) this.fresh = false; else this.flashT += dt;
    if (this.flashT < 0.07) { this.flash.position.copy(this.burst); this.flash.color.setHex(0xffd9a8); this.flash.intensity = 70 * (1 - this.flashT / 0.07); }
    else if (this.rim) { this.flash.position.copy(this.rim.at); this.flash.color.setHex(this.rim.color); this.flash.intensity = this.rim.power; }
    else this.flash.intensity = 0;
    this.star.visible = this.flashT < 0.05; this.star.scale.setScalar(0.42); this.star.material.rotation = 0.4;
    this.fogs = this.fogs.filter((f) => { f.t += dt; f.p.material.uniforms.t!.value = f.t; if (f.t < 1.7) return true; this.dropFog(f.p); return false; });
    this.globs.update(dt); this.chips.update(dt); this.sheets.update(dt);
  }
  dispose(): void {
    this.clear();
    this.group.traverse((o) => { const m = o as THREE.Mesh; m.geometry?.dispose(); (m.material as THREE.Material | undefined)?.dispose(); });
    this.know.dispose();
  }
}

function starMap(): THREE.Texture {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d')!, r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, '#fff'); r.addColorStop(0.12, '#ffe9c8'); r.addColorStop(0.35, 'rgba(255,170,80,.25)'); r.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 26; i++) { const a = i * 2.4, d = 6 + (i * 7) % 22, k = 5 + (i * 5) % 11, q = g.createRadialGradient(64 + Math.cos(a) * d, 64 + Math.sin(a) * d * 0.7, 0, 64 + Math.cos(a) * d, 64 + Math.sin(a) * d * 0.7, k); q.addColorStop(0, 'rgba(255,196,130,.16)'); q.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = q; g.fillRect(0, 0, 128, 128); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
