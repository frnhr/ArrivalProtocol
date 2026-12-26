import * as THREE from 'three';

// Everything that drifts or streams past the camera: dust, warp lines and re-entry plasma are the same instanced strips
// in a wrapping box, with a different direction, speed, length and colour.

const VERTEX = /* glsl */ `
attribute vec4 aSeed;
uniform vec3 uBox, uCentre, uAlong;
uniform float uTravel, uLength, uWidth, uAlpha, uTime, uWander;
varying vec2 vAt;
varying float vShade;
varying float vTint;
void main() {
  vec3 p = aSeed.xyz * uBox + uAlong * uTravel * (0.6 + aSeed.w * 0.8);
  p += uWander * vec3(sin(uTime * 0.21 + aSeed.w * 40.0), sin(uTime * 0.17 + aSeed.x * 30.0), cos(uTime * 0.19 + aSeed.y * 30.0));
  vec3 inBox = mod(p, uBox) / uBox;
  p = (inBox - 0.5) * uBox + uCentre;
  vec3 view = normalize(cameraPosition - p);
  vec3 side = normalize(cross(uAlong, view));
  float w = uWidth * (0.35 + aSeed.w * aSeed.w * 1.9), len = uLength * (0.5 + aSeed.x);
  // A dot is a strip as long as it is wide; its long axis must then lie across the view, not along the travel.
  vec3 axis = uLength > 0.0 ? uAlong * len : normalize(cross(view, side)) * w;
  vec3 at = p + side * position.x * w + axis * position.y;
  gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
  vAt = position.xy;
  vec3 edge = smoothstep(0.0, 0.12, inBox) * smoothstep(1.0, 0.88, inBox);
  vShade = edge.x * edge.y * edge.z * (0.35 + 0.65 * aSeed.y) * uAlpha;
  vTint = aSeed.z;
}
`;
const FRAGMENT = /* glsl */ `
uniform vec3 uHot, uCool;
uniform float uCover;
varying vec2 vAt;
varying float vShade;
varying float vTint;
void main() {
  #ifdef DOT
    float body = smoothstep(1.0, 0.25, length(vAt));
  #else
    // A streak has a bright head and a long tail.
    float t = vAt.y * 0.5 + 0.5;
    float body = pow(max(1.0 - abs(vAt.x), 0.0), 1.6) * t * t * smoothstep(1.0, 0.93, t);
  #endif
  float on = body * vShade;
  gl_FragColor = vec4(mix(uCool, uHot, vTint) * on, min(on, 1.0) * uCover);
}
`;

export interface StreakLook { count: number; box: [number, number, number]; width: number; length: number; hot: THREE.ColorRepresentation; cool: THREE.ColorRepresentation; wander?: number;
  /** How much it hides what is behind it: 0 is pure light, right for dark skies; fire over a bright sky needs body. */
  cover?: number }

export class Streaks {
  readonly mesh: THREE.Mesh;
  readonly along = new THREE.Vector3(1, 0, 0);
  readonly centre = new THREE.Vector3();
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly material: THREE.ShaderMaterial;

  constructor(look: StreakLook, random: () => number) {
    const g = this.geometry;
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(Float32Array.from({ length: look.count * 4 }, random), 4));
    g.instanceCount = look.count;
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      defines: look.length > 0 ? {} : { DOT: '' },
      uniforms: {
        uBox: { value: new THREE.Vector3(...look.box) }, uCentre: { value: this.centre }, uAlong: { value: this.along }, uTravel: { value: 0 },
        uLength: { value: look.length }, uWidth: { value: look.width }, uAlpha: { value: 1 }, uTime: { value: 0 }, uWander: { value: look.wander ?? 0 }, uCover: { value: look.cover ?? 0 },
        uHot: { value: new THREE.Color(look.hot) }, uCool: { value: new THREE.Color(look.cool) },
      },
    });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.frustumCulled = false;
  }

  tint(hot: THREE.Color, cool: THREE.Color): void {
    (this.material.uniforms['uHot']!.value as THREE.Color).copy(hot);
    (this.material.uniforms['uCool']!.value as THREE.Color).copy(cool);
  }

  frame(travel: number, alpha: number, time: number, length?: number): void {
    const u = this.material.uniforms;
    u['uTravel']!.value = travel;
    u['uAlpha']!.value = alpha;
    u['uTime']!.value = time;
    if (length !== undefined) u['uLength']!.value = length;
    this.mesh.visible = alpha > 0.004;
  }

  dispose(): void { this.geometry.dispose(); this.material.dispose(); }
}
