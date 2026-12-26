import * as THREE from 'three';

const VERT = `
attribute vec3 a; attribute vec3 b; attribute vec4 tint; attribute vec3 style;
uniform vec2 res; varying vec4 vTint; varying float vAlong; varying vec3 vStyle; varying float vAcross;
void main() {
  vec4 pa = projectionMatrix * viewMatrix * vec4(a, 1.0), pb = projectionMatrix * viewMatrix * vec4(b, 1.0);
  float n = 0.05;
  if (pa.w < n && pb.w < n) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  if (pa.w < n) pa = mix(pa, pb, (n - pa.w) / (pb.w - pa.w));
  if (pb.w < n) pb = mix(pb, pa, (n - pb.w) / (pa.w - pb.w));
  vec2 sa = pa.xy / pa.w * res, sb = pb.xy / pb.w * res, d = sb - sa;
  float len = max(length(d), 0.0001); d /= len; vec2 s = vec2(-d.y, d.x);
  float w = style.x + 4.5; // room for the dark edge that keeps a line readable on a pale floor
  vec4 p = position.x < 0.5 ? pa : pb;
  p.xy += s * position.y * w / res * p.w;
  vTint = tint; vStyle = style; vAcross = position.y * w;
  vAlong = position.x * length(b - a) + style.z;
  gl_Position = p;
}`;
const FRAG = `
varying vec4 vTint; varying float vAlong; varying vec3 vStyle; varying float vAcross;
uniform sampler2D depth; uniform float hasDepth; uniform vec2 res; uniform float near; uniform float far; uniform float fade;
float eye(float z) { return near * far / (far - z * (far - near)); }
void main() {
  float off = abs(vAcross) * 0.5, core = clamp(vStyle.x * 0.5 + 0.5 - off, 0.0, 1.0), edge = (1.0 - smoothstep(vStyle.x * 0.5, vStyle.x * 0.5 + 1.9, off)) * 0.55;
  float al = vTint.a * fade * max(core, edge);
  if (vStyle.y > 0.0 && fract(vAlong / vStyle.y) > 0.55) discard;
  if (hasDepth > 0.5) {
    float s = eye(texture2D(depth, gl_FragCoord.xy / res).x), m = eye(gl_FragCoord.z);
    if (m > s + 0.07) al *= 0.16;
  }
  gl_FragColor = vec4(vTint.rgb * core / max(core, edge + 0.0001), al);
}`;

export interface LineEnv { res: { value: THREE.Vector2 }; depth: { value: THREE.Texture | null }; hasDepth: { value: number }; near: { value: number }; far: { value: number } }
export const lineEnv = (): LineEnv => ({ res: { value: new THREE.Vector2(1, 1) }, depth: { value: null }, hasDepth: { value: 0 }, near: { value: 0.1 }, far: { value: 100 } });

export interface Ink { color: number; alpha: number; px?: number; dash?: number }

/** Lines of a fixed width in pixels, drawn over the finished picture; one draw call a batch. */
export class LineBatch {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private n = 0;
  private a: Float32Array; private b: Float32Array; private tint: Float32Array; private style: Float32Array;
  readonly fade = { value: 1 };
  private readonly c = new THREE.Color();

  constructor(env: LineEnv, private max = 256) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.a = new Float32Array(max * 3); this.b = new Float32Array(max * 3); this.tint = new Float32Array(max * 4); this.style = new Float32Array(max * 3);
    const m = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, uniforms: { ...env, fade: this.fade }, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
    this.mesh = new THREE.Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.attach();
  }
  private attach(): void {
    const g = this.mesh.geometry;
    g.setAttribute('a', new THREE.InstancedBufferAttribute(this.a, 3));
    g.setAttribute('b', new THREE.InstancedBufferAttribute(this.b, 3));
    g.setAttribute('tint', new THREE.InstancedBufferAttribute(this.tint, 4));
    g.setAttribute('style', new THREE.InstancedBufferAttribute(this.style, 3));
    g.instanceCount = this.n;
  }
  private grow(): void {
    this.max *= 2;
    const up = (o: Float32Array, k: number): Float32Array => { const q = new Float32Array(this.max * k); q.set(o); return q; };
    this.a = up(this.a, 3); this.b = up(this.b, 3); this.tint = up(this.tint, 4); this.style = up(this.style, 3);
    this.mesh.geometry.dispose();
    this.attach();
  }
  clear(): this { this.n = 0; return this; }
  line(p: THREE.Vector3 | readonly [number, number, number], q: THREE.Vector3 | readonly [number, number, number], ink: Ink, from = 0): this {
    if (this.n >= this.max) this.grow();
    const i = this.n++, P = p instanceof THREE.Vector3 ? p.toArray() : p, Q = q instanceof THREE.Vector3 ? q.toArray() : q;
    this.a.set(P, i * 3); this.b.set(Q, i * 3);
    this.c.set(ink.color).convertLinearToSRGB();
    this.tint.set([this.c.r, this.c.g, this.c.b, ink.alpha], i * 4);
    this.style.set([ink.px ?? 1, ink.dash ?? 0, from], i * 3);
    return this;
  }
  poly(pts: THREE.Vector3[], ink: Ink): this {
    let s = 0;
    for (let i = 1; i < pts.length; i++) { this.line(pts[i - 1]!, pts[i]!, ink, s); s += pts[i - 1]!.distanceTo(pts[i]!); }
    return this;
  }
  done(): void {
    const g = this.mesh.geometry;
    for (const k of ['a', 'b', 'tint', 'style']) (g.getAttribute(k) as THREE.InstancedBufferAttribute).needsUpdate = true;
    g.instanceCount = this.n;
    this.mesh.visible = this.n > 0;
  }
  dispose(): void { this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}
