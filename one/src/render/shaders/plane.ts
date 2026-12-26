import * as THREE from 'three';
import { NOISE } from './noise';

// The battle plane: a sparse field of dots and crosses that gives distances a scale, the shadows bodies throw in a
// flare, and the light that washes over it. One draw. The rolling wall of the flare itself is a curtain standing on it.

export const MAX_BLOCKERS = 20;
const HALF_X = 25, HALF_Z = 16;

const PLANE_VERTEX = /* glsl */ `
varying vec2 vXz;
void main() { vXz = position.xz; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }
`;
const PLANE_FRAGMENT = /* glsl */ `
varying vec2 vXz;
uniform vec3 uTint, uSunColor;
uniform float uGrid, uWarn, uWash, uFront, uTime;
uniform vec2 uSun;                         // direction toward the sun on the plane
uniform vec3 uBlock[${MAX_BLOCKERS}];      // x, z, half width
uniform int uBlocks;
${NOISE}
float cross2(vec2 p, float cell, float arm, float px) {
  vec2 q = abs(mod(p + cell * 0.5, cell) - cell * 0.5);
  float across = min(q.x, q.y), far = max(q.x, q.y);
  return smoothstep(px * 1.1, px * 0.2, across) * smoothstep(arm + px, arm, far);
}
float dots(vec2 p, float cell, float r, float px) {
  return smoothstep(r + px, r - px * 0.3, length(mod(p + cell * 0.5, cell) - cell * 0.5));
}
void main() {
  float px = length(fwidth(vXz)) * 0.7;
  vec2 rim = smoothstep(vec2(24.0, 15.0), vec2(12.0, 5.5), abs(vXz));
  float edge = rim.x * rim.y;
  float marks = cross2(vXz, 5.0, 0.26, px) * 0.85 + dots(vXz, 1.25, 0.028, px) * 0.32;
  vec3 light = uTint * marks * edge * uGrid;
  float dark = 0.0;

  if (uWarn > 0.0) {
    // The same test the rules use: a body's shadow is a strip as wide as the body, running straight away from the sun.
    float edgeOf = 9.0, fade = 0.0;
    for (int i = 0; i < uBlocks; i++) {
      vec2 d = uBlock[i].xy - vXz;
      float along = dot(d, uSun), across = abs(d.x * uSun.y - d.y * uSun.x), r = uBlock[i].z;
      float strip = max(across - r, -along - r * 0.25);
      edgeOf = min(edgeOf, strip);                                   // one outline around all shadows together
      if (strip < 0.2) fade = max(fade, smoothstep(17.0, 3.0, along));
    }
    float shade = smoothstep(0.14, -0.14, edgeOf) * fade;
    float line = smoothstep(0.05 + px, 0.0, abs(edgeOf)) * fade * fade;
    float s = -dot(vXz, uSun);              // how far the light has travelled when it gets here
    float hatch = smoothstep(0.35, 0.5, abs(fract(s * 0.55 + uTime * 0.12) - 0.5));
    float area = smoothstep(25.0, 17.0, abs(vXz.x)) * smoothstep(16.0, 10.0, abs(vXz.y));
    dark = shade * area * mix(0.40, 0.72, uWarn);
    light += (vec3(0.45, 0.62, 1.0) * (line * (0.10 + 0.5 * uWarn) + shade * (0.02 + hatch * 0.05 * uWarn))) * area * (0.4 + 0.6 * uWarn);
    // Open ground heats up as the hit comes, then the wall passes and leaves it glowing.
    float open = 1.0 - shade;
    float ripple = 0.75 + 0.35 * noise(vec3(vXz * 0.35 + uSun * uTime * 2.0, uTime * 0.6));
    light += uSunColor * open * area * ripple * uWarn * uWarn * 0.16;
    float behind = uFront - s;
    float wake = behind > 0.0 ? exp(-behind * 0.10) : exp(behind * 1.4);
    light += uSunColor * open * area * wake * uWash * (0.8 + 0.5 * ripple);
  }
  gl_FragColor = vec4(light, dark);
}
`;

const CURTAIN_VERTEX = /* glsl */ `
varying vec2 vAt;
uniform vec2 uSun;
uniform float uFront;
void main() {
  vAt = uv;
  vec2 side = vec2(-uSun.y, uSun.x), base = -uSun * uFront + side * position.x;
  // It leans forward at the crest, like a breaking wave.
  base -= uSun * uv.y * uv.y * 3.0;
  gl_Position = projectionMatrix * viewMatrix * vec4(base.x, position.y, base.y, 1.0);
}
`;
const CURTAIN_FRAGMENT = /* glsl */ `
varying vec2 vAt;
uniform vec3 uSunColor;
uniform float uTime, uPower;
${NOISE}
void main() {
  vec2 q = vec2(vAt.x * 22.0, vAt.y * 2.2 - uTime * 3.0);
  float flame = fbm(vec3(q, uTime * 1.3), 4) + 0.5;
  float body = smoothstep(vAt.y * 1.25, vAt.y * 1.25 + 0.45, flame + 0.35 * (1.0 - vAt.y));
  float hot = exp(-vAt.y * 5.0);
  float ends = smoothstep(0.0, 0.12, vAt.x) * smoothstep(1.0, 0.88, vAt.x);
  gl_FragColor = vec4((uSunColor * (body * 0.55 + hot * 1.3) + vec3(1.0) * hot * hot * 0.8) * ends * uPower, 1.0);
}
`;

export class BattlePlane {
  readonly group = new THREE.Group();
  private readonly ground: THREE.Mesh;
  private readonly curtain: THREE.Mesh;
  private readonly u;

  constructor() {
    const sun = { value: new THREE.Vector2(0, -1) }, front = { value: -40 }, sunColor = { value: new THREE.Color() }, time = { value: 0 };
    this.u = {
      uTint: { value: new THREE.Color() }, uSunColor: sunColor, uGrid: { value: 1 }, uWarn: { value: 0 }, uWash: { value: 0 },
      uFront: front, uTime: time, uSun: sun, uBlock: { value: Array.from({ length: MAX_BLOCKERS }, () => new THREE.Vector3()) }, uBlocks: { value: 0 },
      uPower: { value: 0 },
    };
    const flat = new THREE.PlaneGeometry(HALF_X * 2, HALF_Z * 2).rotateX(-Math.PI / 2);
    this.ground = new THREE.Mesh(flat, new THREE.ShaderMaterial({
      vertexShader: PLANE_VERTEX, fragmentShader: PLANE_FRAGMENT, uniforms: this.u, depthTest: false, depthWrite: false,
      // Adds light and takes light away in one draw. Kept in the opaque list (transparent: false) so it is under every ship.
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    }));
    this.ground.renderOrder = -90;
    this.curtain = new THREE.Mesh(new THREE.PlaneGeometry(60, 8, 1, 8).translate(0, 4, 0), new THREE.ShaderMaterial({
      vertexShader: CURTAIN_VERTEX, fragmentShader: CURTAIN_FRAGMENT, uniforms: this.u, transparent: true, blending: THREE.AdditiveBlending,
      depthWrite: false, side: THREE.DoubleSide,
    }));
    this.curtain.renderOrder = 40;
    this.ground.frustumCulled = this.curtain.frustumCulled = false;
    this.group.add(this.ground, this.curtain);
  }

  get uniforms(): typeof this.u { return this.u; }
  showCurtain(power: number): void { this.u.uPower.value = power; this.curtain.visible = power > 0.01; }

  dispose(): void {
    for (const m of [this.ground, this.curtain]) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); }
  }
}
