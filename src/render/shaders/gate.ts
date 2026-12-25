import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { NOISE } from './noise';

// The way out: a ring of twenty lamps that fill as the gate charges. When the last one lights, the iris opens on a
// tunnel, rings of light run out over the plane, and chevrons march toward it.

export const LAMPS = 20;
export const GATE_RADIUS = 2.85;
const GREEN = new THREE.Color('#5dffa0');        // the one free signal colour: an exit sign

const paint = (g: THREE.BufferGeometry, hex: string): THREE.BufferGeometry => {
  const c = new THREE.Color(hex), n = g.getAttribute('position').count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  g.deleteAttribute('uv');
  return g.index ? g.toNonIndexed() : g;
};

/** A block with chamfered long edges, standing at radius `r` and turned to `angle`. */
function block(w: number, h: number, d: number, r: number, angle: number, hex: string): THREE.BufferGeometry {
  const c = Math.min(h, d) * 0.22, x = d / 2, y = h / 2;
  const shape = new THREE.Shape([[-x + c, -y], [x - c, -y], [x, -y + c], [x, y - c], [x - c, y], [-x + c, y], [-x, y - c], [-x, -y + c]]
    .map(([a, b]) => new THREE.Vector2(a, b)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: w, bevelEnabled: false });
  return paint(g.translate(0, 0, -w / 2).rotateY(Math.PI / 2).translate(0, r, 0).rotateZ(angle), hex);
}

function frameGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const step = (Math.PI * 2) / LAMPS, chord = 2 * GATE_RADIUS * Math.tan(step / 2);
  for (let i = 0; i < LAMPS; i++) {
    const a = i * step;
    parts.push(block(chord * 1.16, 0.62, 0.85, GATE_RADIUS + 0.28, a, i % 5 === 0 ? '#e0d4bc' : '#6d7886'));
    parts.push(block(chord * 0.9, 0.2, 1.15, GATE_RADIUS + 0.62, a, i % 2 ? '#454f5c' : '#b0562c'));
    parts.push(block(0.16, 0.34, 1.0, GATE_RADIUS + 0.30, a + step / 2, '#2a313b'));
  }
  // Four braces carry the coils: they give the ring a silhouette that is not just a circle.
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    parts.push(block(1.5, 0.7, 1.7, GATE_RADIUS + 0.85, a, '#e0d4bc'), block(0.9, 1.0, 1.1, GATE_RADIUS + 1.45, a, '#59636f'),
      block(1.25, 0.16, 1.25, GATE_RADIUS + 1.62, a, '#b0562c'), block(0.34, 0.9, 0.34, GATE_RADIUS + 2.2, a, '#e0d4bc'));
  }
  return mergeGeometries(parts);
}

const IRIS_VERTEX = /* glsl */ `
varying vec2 vAt;
void main() { vAt = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
const IRIS_FRAGMENT = /* glsl */ `
varying vec2 vAt;
uniform float uOpen, uTime, uHover, uSwallow;
uniform vec3 uGreen;
${NOISE}
void main() {
  float r = length(vAt) / ${GATE_RADIUS.toFixed(2)};
  float a = atan(vAt.y, vAt.x);
  float edge = uOpen * 1.02 + 0.03 * noise(vec3(cos(a) * 3.0, sin(a) * 3.0, uTime * 1.6)) * step(uOpen, 0.99);
  if (r > edge) discard;
  // A tunnel: depth is 1/r, so rings rush out of the middle.
  float depth = 0.55 / (r + 0.10);
  float spin = a + depth * 0.9 - uTime * 0.35;
  vec3 q = vec3(cos(spin) * 1.6, sin(spin) * 1.6, depth * 1.5 + uTime * (1.3 + uSwallow * 3.0));
  float n = fbm(q, 4) + 0.5;
  float arms = pow(0.5 + 0.5 * sin(spin * 5.0 + n * 4.0), 3.0);
  float rings = pow(0.5 + 0.5 * sin(depth * 9.0 + uTime * 5.0), 8.0);
  vec3 deep = vec3(0.01, 0.10, 0.16), mid = vec3(0.03, 0.55, 0.42);
  vec3 col = mix(deep, mid, smoothstep(0.25, 0.9, n)) + uGreen * (arms * n * 0.55 + rings * 0.16);
  col += (uGreen * 0.6 + 0.4) * exp(-r * r * 16.0) * 1.7;                       // daylight at the far end
  col += uGreen * smoothstep(0.80, 1.0, r / max(edge, 0.05)) * 1.3;           // the rim boils
  col *= 1.0 + uHover * 0.5 + uSwallow * 0.8;
  gl_FragColor = vec4(col, 1.0);
}
`;

const HALO_FRAGMENT = /* glsl */ `
varying vec2 vAt;
uniform float uOpen, uTime, uHover;
uniform vec3 uGreen;
void main() {
  float r = length(vAt) / ${GATE_RADIUS.toFixed(2)};
  float glow = exp(-abs(r - 1.05) * 5.0) * 0.55;
  float t = fract(uTime * 0.55);
  float ping = exp(-pow((r - 1.1 - t * 1.0) * 14.0, 2.0)) * (1.0 - t);
  float fade = smoothstep(2.3, 1.5, r);
  gl_FragColor = vec4(uGreen * (glow * (0.6 + 0.6 * uHover) + ping * 0.9) * fade * uOpen, 1.0);
}
`;

const CHEVRON_VERTEX = /* glsl */ `
attribute float aIndex;
uniform float uTime;
varying float vGlow;
void main() {
  float t = fract(uTime * 0.7 - aIndex * 0.22);
  vGlow = pow(1.0 - t, 2.5);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;
const CHEVRON_FRAGMENT = /* glsl */ `
varying float vGlow;
uniform float uOpen, uHover;
uniform vec3 uGreen;
void main() { gl_FragColor = vec4(uGreen * (0.18 + vGlow * (1.0 + uHover)) * uOpen, 1.0); }
`;

/** Four flat arrows on the plane, in gate space, marching to its mouth. */
function chevronGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) {
    const s = 0.62, w = 0.26;
    const shape = new THREE.Shape([[-s, -s], [0, 0], [s, -s], [s, -s - w], [0, -w], [-s, -s - w]].map(([a, b]) => new THREE.Vector2(a, b)));
    const g = new THREE.ShapeGeometry(shape).rotateX(-Math.PI / 2).translate(0, 0, i * 0.95).toNonIndexed();
    g.setAttribute('aIndex', new THREE.Float32BufferAttribute(new Array(g.getAttribute('position').count).fill(3 - i), 1));
    parts.push(g);
  }
  return mergeGeometries(parts);
}

export class Gate {
  readonly group = new THREE.Group();
  readonly position = new THREE.Vector3();
  readonly facing = new THREE.Vector3(0, 0, 1);
  private readonly ring = new THREE.Group();
  private readonly lamps: THREE.InstancedMesh;
  private readonly chevrons: THREE.Mesh;
  private readonly iris: THREE.Mesh;
  private readonly halo: THREE.Mesh;
  private readonly u = {
    uOpen: { value: 0 }, uTime: { value: 0 }, uHover: { value: 0 }, uSwallow: { value: 0 }, uGreen: { value: GREEN.clone() },
  };
  private filled = 0;                    // lamps as drawn: runs after the true count so they still pop one by one
  private open = 0;
  private readonly flare = new Float32Array(LAMPS);
  private readonly color = new THREE.Color();

  constructor() {
    const metal = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, metalness: 0.35, roughness: 0.55 });
    const frame = new THREE.Mesh(frameGeometry(), metal);
    this.lamps = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.25, 0.30, 0.2, 10).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial(), LAMPS);
    const at = new THREE.Matrix4();
    for (let i = 0; i < LAMPS; i++) {
      // The first lamp is at twelve o'clock and they fill clockwise, like a clock hand.
      const a = Math.PI / 2 - (i / LAMPS) * Math.PI * 2;
      this.lamps.setMatrixAt(i, at.makeTranslation(Math.cos(a) * (GATE_RADIUS + 0.28), Math.sin(a) * (GATE_RADIUS + 0.28), 0.46));
      this.lamps.setColorAt(i, this.color.setScalar(0));
    }
    const plain = { depthWrite: false, transparent: true, uniforms: this.u } as const;
    this.iris = new THREE.Mesh(new THREE.CircleGeometry(GATE_RADIUS, 64), new THREE.ShaderMaterial({ ...plain, vertexShader: IRIS_VERTEX, fragmentShader: IRIS_FRAGMENT, side: THREE.DoubleSide }));
    this.halo = new THREE.Mesh(new THREE.PlaneGeometry(GATE_RADIUS * 4.6, GATE_RADIUS * 4.6), new THREE.ShaderMaterial({ ...plain, vertexShader: IRIS_VERTEX, fragmentShader: HALO_FRAGMENT, blending: THREE.AdditiveBlending }));
    this.halo.position.z = 0.1;
    this.chevrons = new THREE.Mesh(chevronGeometry(), new THREE.ShaderMaterial({ ...plain, vertexShader: CHEVRON_VERTEX, fragmentShader: CHEVRON_FRAGMENT, blending: THREE.AdditiveBlending, depthTest: false }));
    this.chevrons.renderOrder = -1;
    this.ring.add(frame, this.lamps, this.iris, this.halo);
    this.group.add(this.ring, this.chevrons);
  }

  /** Stand the ring at `position`, looking along `facing`. */
  place(position: THREE.Vector3, facing: THREE.Vector3): void {
    this.position.copy(position);
    this.facing.copy(facing).normalize();
    this.ring.position.copy(position);
    this.ring.lookAt(this.facing.clone().add(position));
    const flat = new THREE.Vector3(this.facing.x, 0, this.facing.z).normalize();
    this.chevrons.position.copy(position).addScaledVector(flat, GATE_RADIUS * 0.75).setY(0);
    this.chevrons.rotation.y = Math.atan2(flat.x, flat.z);
  }

  /** A new battle: dark again. */
  reset(): void {
    this.filled = this.open = 0;
    this.flare.fill(0);
    this.u.uSwallow.value = 0;
  }

  /** `charge` is 0..1; at 1 the gate is lit. */
  frame(dt: number, time: number, charge: number, hover: boolean, swallow: number): void {
    const lit = charge >= 1, target = lit ? LAMPS : Math.min(LAMPS - 1, charge * LAMPS);
    const before = Math.floor(this.filled);
    this.filled = target < this.filled ? target : Math.min(target, this.filled + dt * (lit ? 26 : 8));
    for (let i = before; i < Math.floor(this.filled); i++) this.flare[i] = 1;
    if (this.filled >= LAMPS) this.open = Math.min(1, this.open + dt * 1.6);
    const s = this.open, back = 1.4;
    this.u.uOpen.value = s <= 0 ? 0 : 1 + (back + 1) * (s - 1) ** 3 + back * (s - 1) ** 2;
    this.u.uTime.value = time;
    this.u.uHover.value += ((hover && lit ? 1 : 0) - this.u.uHover.value) * Math.min(1, dt * 12);
    this.u.uSwallow.value = swallow;
    for (let i = 0; i < LAMPS; i++) {
      this.flare[i] = Math.max(0, this.flare[i]! - dt * 2.2);
      const on = i < Math.floor(this.filled), next = i === Math.floor(this.filled);
      // The lamp being filled blinks: you can see that the gate is alive and what it is waiting for.
      const chase = lit ? 0.35 * Math.max(0, Math.sin(time * 5 - (i / LAMPS) * Math.PI * 4)) : 0;
      const glow = on ? 1.15 + this.flare[i]! * 3 + chase * 2 : next ? 0.12 + 0.5 * Math.max(0, Math.sin(time * 6)) : 0;
      this.lamps.setColorAt(i, this.color.copy(GREEN).multiplyScalar(glow).addScalar(on ? this.flare[i]! * 0.8 : 0.03));
    }
    this.lamps.instanceColor!.needsUpdate = true;
    this.iris.visible = this.halo.visible = this.chevrons.visible = this.open > 0;
  }

  dispose(): void {
    this.group.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      (o.geometry as THREE.BufferGeometry).dispose();
      (o.material as THREE.Material).dispose();
    });
    this.lamps.dispose();
  }
}
