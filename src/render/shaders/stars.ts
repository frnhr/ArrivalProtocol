import * as THREE from 'three';
import type { Planet } from './planet';

// Stars are real points at three depths, so the pointer's parallax slides them against each other. In a warp each one
// stretches away from the middle of the frame.

const VERTEX = /* glsl */ `
attribute vec4 aStar;        // direction (camera axes) and distance
attribute vec4 aLook;        // size, brightness, tint, twinkle phase
uniform mat3 uRest;
uniform vec3 uOrigin;
uniform vec3 uFrom;
uniform float uTime, uStretch, uFade;
uniform vec2 uPixel;
varying vec2 vAt;
varying vec3 vColor;
void main() {
  vec3 dir = uRest * aStar.xyz;
  vec3 world = uOrigin + dir * aStar.w;
  vec4 clip = projectionMatrix * viewMatrix * vec4(world, 1.0);
  vec2 ndc = clip.xy / clip.w;
  // Hidden by the planet: tested per star, so the sky needs no depth buffer.
  float b = dot(uFrom, dir), miss = sqrt(max(dot(uFrom, uFrom) - b * b, 0.0));
  float seen = b < 0.0 ? smoothstep(1.004, 1.05, miss) : 1.0;
  float size = aLook.x * (1.0 + uStretch * 0.6);
  vec2 out2 = normalize(ndc / uPixel + 1e-4);
  float along = position.y * (size + uStretch * length(ndc) * 420.0 * (0.4 + aLook.w));
  vec2 offset = (vec2(-out2.y, out2.x) * position.x * size + out2 * along) * uPixel;
  gl_Position = vec4(ndc + offset, 0.5, 1.0);
  if (clip.w <= 0.0) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  vAt = position.xy;
  float twinkle = 0.75 + 0.25 * sin(uTime * (1.0 + aLook.w * 3.0) + aLook.w * 40.0);
  vColor = mix(vec3(1.0, 0.80, 0.58), vec3(0.66, 0.82, 1.0), aLook.z) * aLook.y * twinkle * seen * uFade;
}
`;
const FRAGMENT = /* glsl */ `
varying vec2 vAt;
varying vec3 vColor;
void main() {
  float d = length(vAt);
  float core = exp(-d * d * 14.0) * 1.6 + pow(max(1.0 - d, 0.0), 3.0) * 0.35;
  gl_FragColor = vec4(vColor * core, 1.0);
}
`;

export class Stars {
  readonly mesh: THREE.Mesh;
  private readonly material: THREE.ShaderMaterial;
  private readonly geometry: THREE.InstancedBufferGeometry;

  constructor(count: number, random: () => number) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const star = new Float32Array(count * 4), look = new Float32Array(count * 4), v = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      v.set((random() - 0.5) * 2.2, (random() - 0.5) * 1.5, -1).normalize();
      const layer = i % 3;
      star.set([v.x, v.y, v.z, [90, 190, 480][layer]!], i * 4);
      const bright = random() ** 5;
      look.set([1.7 + bright * 5.5, 0.9 + bright * 3, random(), random()], i * 4);
    }
    g.setAttribute('aStar', new THREE.InstancedBufferAttribute(star, 4));
    g.setAttribute('aLook', new THREE.InstancedBufferAttribute(look, 4));
    g.instanceCount = count;
    this.geometry = g;
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false,
      uniforms: {
        uRest: { value: new THREE.Matrix3() }, uOrigin: { value: new THREE.Vector3() }, uFrom: { value: new THREE.Vector3() },
        uTime: { value: 0 }, uStretch: { value: 0 }, uFade: { value: 1 }, uPixel: { value: new THREE.Vector2() },
      },
    });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -95;
  }

  rest(origin: THREE.Vector3, axes: THREE.Matrix3): void {
    (this.material.uniforms['uOrigin']!.value as THREE.Vector3).copy(origin);
    (this.material.uniforms['uRest']!.value as THREE.Matrix3).copy(axes);
  }

  frame(planet: Planet, time: number, stretch: number, fade: number, width: number, height: number): void {
    const u = this.material.uniforms;
    (u['uFrom']!.value as THREE.Vector3).copy(planet.u.uFrom.value);
    u['uTime']!.value = time;
    u['uStretch']!.value = stretch;
    u['uFade']!.value = fade;
    (u['uPixel']!.value as THREE.Vector2).set(2 / width, 2 / height);
    this.mesh.visible = fade > 0.01;
  }

  dispose(): void { this.geometry.dispose(); this.material.dispose(); }
}
