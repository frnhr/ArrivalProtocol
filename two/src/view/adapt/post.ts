import * as THREE from 'three';
import type { Quality } from '../../app/types';
import type { HazeSource } from '../../gfx/post';

/** What the deck needs from the finishing chain: draw the scene, expose, grain, put it on the screen; leave the depth for the marks. */
export interface PostView {
  render(scene: THREE.Scene, cam: THREE.PerspectiveCamera, dt: number): void;
  readonly depth: THREE.Texture | null;
  size(w: number, h: number): void;
  quality(q: Quality): void;
  /** 0 normal .. 1 white-out (a vent). */
  haze(k: number): void;
  /** What hangs in the air of this deck, if the art knows it. */
  air?(h: HazeSource | null): void;
  dispose(): void;
}

const FRAG = `
varying vec2 vUv; uniform sampler2D t; uniform float time; uniform float expo;
vec3 aces(vec3 x) { return clamp(x * (2.51 * x + 0.03) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + time) * 43758.5453); }
void main() {
  vec3 c = texture2D(t, vUv).rgb * expo; vec2 q = vUv - 0.5;
  c *= 1.0 - dot(q, q) * 0.8; c = aces(c);
  c = mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  c += (h(gl_FragCoord.xy) - 0.5) * 0.035;
  gl_FragColor = vec4(c, 1.0);
}`;
const VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

export class Quad {
  readonly mat: THREE.ShaderMaterial;
  private readonly scene = new THREE.Scene(); private readonly cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); private readonly mesh: THREE.Mesh;
  constructor(frag: string, uniforms: Record<string, THREE.IUniform>) {
    this.mat = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, toneMapped: false });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mat); this.mesh.frustumCulled = false; this.scene.add(this.mesh);
  }
  draw(r: THREE.WebGLRenderer, to: THREE.WebGLRenderTarget | null): void { r.setRenderTarget(to); r.render(this.scene, this.cam); }
  dispose(): void { this.mesh.geometry.dispose(); this.mat.dispose(); }
}

export function plainPost(r: THREE.WebGLRenderer): PostView {
  const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthTexture: new THREE.DepthTexture(4, 4, THREE.UnsignedIntType) });
  const q = new Quad(FRAG, { t: { value: rt.texture }, time: { value: 0 }, expo: { value: 1 } });
  return {
    render(scene, cam, dt) { r.setRenderTarget(rt); r.setClearColor(0, 1); r.clear(); r.render(scene, cam); q.mat.uniforms.time!.value = (q.mat.uniforms.time!.value + dt) % 7; q.draw(r, null); },
    get depth() { return rt.depthTexture; },
    size(w, h) { rt.setSize(w, h); }, quality() { /* one level */ }, haze(k) { q.mat.uniforms.expo!.value = 1 + k; },
    dispose() { rt.depthTexture?.dispose(); rt.dispose(); q.dispose(); },
  };
}
