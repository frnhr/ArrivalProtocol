import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { finish, INK, Kit, machineMaterial, Pool, ROLE, type P2 } from '../materials';
import { NOISE } from './noise';

// The way out: a ring of twenty lamps that fill as the gate charges, while a film of light closes over the hole from the
// rim inward. When the last lamp lights, the iris opens on a tunnel, rings of light run out over the plane, and chevrons
// march toward it.

export const LAMPS = 20;
export const GATE_RADIUS = 2.85;
const GREEN = new THREE.Color('#5dffa0');        // the one free signal colour: an exit sign

const STEP = (Math.PI * 2) / LAMPS, CHORD = 2 * GATE_RADIUS * Math.tan(STEP / 2);
const LAMP_AT = GATE_RADIUS + 0.30, LAMP_Z = 0.5;

/**
 * A quarter of the ring, five lamps and one brace: the same quarter is drawn four times. It is built with the ships'
 * own kit and drawn with their shader, so it has their panels, wear and sunlight.
 */
function quarterGeometry(): THREE.BufferGeometry {
  const k = new Kit();
  /** Stand at radius `r` and depth `z`, turned so that x runs along the ring and y outward. */
  const on = (a: number, r: number, z = 0, dx = 0): Kit => k.at(-Math.sin(a) * r + Math.cos(a) * dx, Math.cos(a) * r + Math.sin(a) * dx, z, 0, 0, a);
  const paints = [INK.bone, INK.slate, INK.bone, INK.slate, INK.rust];
  for (let i = 0; i < 5; i++) {
    const a = (i - 2) * STEP;
    k.coat(INK.graphite, ROLE.paint); on(a, GATE_RADIUS + 0.30).box(CHORD * 1.13, 0.52, 0.9, 0.08);
    // A dark lining on the inside of the ring, where the light of the lamps lies.
    k.coat(INK.coal); on(a, GATE_RADIUS + 0.03).box(CHORD * 1.0, 0.10, 0.72, 0.02);
    // Armour outside, with a gap at every joint and a clamp over it.
    k.coat(paints[i]!, ROLE.paint); on(a, GATE_RADIUS + 0.66).box(CHORD * 0.9, 0.24, 1.18, 0.07);
    k.coat(INK.steel, ROLE.paint); on(a + STEP / 2, GATE_RADIUS + 0.44).box(0.15, 0.5, 1.06, 0.04);
    k.coat(INK.coal); on(a + STEP / 2, GATE_RADIUS + 0.74).box(0.09, 0.12, 0.8, 0.02);
    // The lamp's socket: a steel collar round a black well.
    const x = -Math.sin(a) * LAMP_AT, y = Math.cos(a) * LAMP_AT;
    k.coat(INK.steel, ROLE.paint).at(x, y, 0.40, Math.PI / 2, 0, 0).lathe([[0.31, 0.0], [0.33, 0.08], [0.27, 0.13], [0.25, 0.10]], 14);
    k.coat(0x0b0e12).at(x, y, 0.455, Math.PI / 2, 0, 0).lathe([[0.27, 0], [0, 0.01]], 14);
  }
  // A brace carries a coil: copper wound on a drum between two yokes, and a mast. Four of them give the ring a silhouette
  // that is not just a circle.
  k.coat(INK.bone, ROLE.paint); on(0, GATE_RADIUS + 0.95).box(1.5, 0.46, 1.5, 0.12);
  k.coat(INK.rust, ROLE.paint); on(0, GATE_RADIUS + 0.95, 0.78).box(1.1, 0.2, 0.08, 0.02);
  for (const s of [1, -1]) {
    k.coat(INK.slate, ROLE.paint); on(0, GATE_RADIUS + 1.42, 0, s * 0.62).box(0.2, 0.62, 1.05, 0.06);
    k.coat(INK.steel); on(0, GATE_RADIUS + 0.95, 0.5 * s, 0.80).box(0.14, 0.2, 0.3, 0.03);
  }
  k.coat(INK.bronze).at(-0.52, GATE_RADIUS + 1.46, 0, 0, 0, -Math.PI / 2);
  k.lathe(Array.from({ length: 13 }, (_, i): P2 => [i % 2 ? 0.36 : 0.30, (i / 12) * 1.04]), 14);
  k.coat(INK.rust, ROLE.paint); on(0, GATE_RADIUS + 1.86).box(1.36, 0.16, 0.9, 0.05);
  k.coat(INK.bone, ROLE.paint).at(0, GATE_RADIUS + 1.92, 0).drum(0.16, 0.62, 10, 0.09);
  k.coat(INK.white, ROLE.blink, 0.3).at(0, GATE_RADIUS + 2.58, 0).ball(0.09, 8);
  // Two cables run round the outside from brace to brace.
  for (const z of [0.34, -0.34]) {
    k.coat(INK.rubber).at(0, 0, 0).pipe(Array.from({ length: 7 }, (_, i): [number, number, number] => {
      const a = (i / 6 - 0.5) * (Math.PI / 2), r = GATE_RADIUS + 0.86;
      return [-Math.sin(a) * r, Math.cos(a) * r, z];
    }), 0.07, 6);
  }
  return finish(k.build({ chunks: 1, reach: 0.7, maxEdge: 0.9 }));
}

/** A lamp's glass and, on the lining beside it, the strip of light it throws into the ring. Centred on the ring. */
function lampGeometry(): THREE.BufferGeometry {
  const glass = new THREE.SphereGeometry(0.25, 14, 5, 0, Math.PI * 2, 0, Math.PI * 0.42).scale(1, 0.55, 1).rotateX(Math.PI / 2).translate(0, LAMP_AT, LAMP_Z - 0.09);
  const strip = new THREE.BoxGeometry(CHORD * 0.74, 0.05, 0.16).translate(0, GATE_RADIUS - 0.03, 0.12);
  return mergeGeometries([glass, strip]);
}

const IRIS_VERTEX = /* glsl */ `
varying vec2 vAt;
void main() { vAt = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
const IRIS_FRAGMENT = /* glsl */ `
varying vec2 vAt;
uniform float uOpen, uCharge, uTime, uHover, uSwallow;
uniform vec3 uGreen;
${NOISE}
void main() {
  float r = length(vAt) / ${GATE_RADIUS.toFixed(2)};
  float a = atan(vAt.y, vAt.x);
  float wobble = noise(vec3(cos(a) * 3.0, sin(a) * 3.0, uTime * 1.6));
  float edge = uOpen * 1.02 + 0.03 * wobble * step(uOpen, 0.99);
  if (r > edge) {
    // Charging: the film has grown this far in from the rim, one share per lamp, and shivers like something alive.
    float front = 1.0 - uCharge, within = r - front - 0.035 * wobble;
    if (within < -0.06) discard;
    float veil = noise(vec3(vAt * 1.3, uTime * 0.35)) + 0.5 * noise(vec3(vAt * 3.1, 4.0 - uTime * 0.5));
    float lip = exp(-abs(within) * 26.0), body = smoothstep(0.0, 0.05, within);
    float alpha = body * (0.10 + 0.16 * smoothstep(-0.2, 0.7, veil)) + body * 0.22 * smoothstep(0.80, 1.0, r) + lip * 0.34;
    gl_FragColor = vec4(uGreen * (0.75 + 0.35 * lip), alpha);
    return;
  }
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
  private readonly frameModel = quarterGeometry();
  private readonly metal = machineMaterial();
  private readonly quarters: Pool;
  private readonly lamps: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly chevrons: THREE.Mesh;
  private readonly iris: THREE.Mesh;
  private readonly halo: THREE.Mesh;
  private readonly u = {
    uOpen: { value: 0 }, uCharge: { value: 0 }, uTime: { value: 0 }, uHover: { value: 0 }, uSwallow: { value: 0 }, uGreen: { value: GREEN.clone() },
  };
  private filled = 0;                    // lamps as drawn: runs after the true count so they still pop one by one
  private open = 0;
  private readonly flare = new Float32Array(LAMPS);
  private readonly color = new THREE.Color();

  constructor() {
    // Nobody's colours, never burnt, never thrown: the state every quarter is drawn in.
    const act = new THREE.Vector4(), fx = new THREE.Vector4(), wipe = new THREE.Vector4(99, 0, 0, 0), more = new THREE.Vector4(), at = new THREE.Matrix4();
    this.quarters = new Pool(this.frameModel, this.metal, 4);
    for (let i = 0; i < 4; i++) this.quarters.push(at.makeRotationZ(Math.PI / 4 + (i * Math.PI) / 2), act, fx, wipe, more.setZ(i * 0.27));
    this.quarters.end();
    this.lamps = new THREE.InstancedMesh(lampGeometry(), new THREE.MeshBasicMaterial(), LAMPS);
    for (let i = 0; i < LAMPS; i++) {
      // The first lamp is at twelve o'clock and they fill clockwise, like a clock hand.
      this.lamps.setMatrixAt(i, at.makeRotationZ(-i * STEP));
      this.lamps.setColorAt(i, this.color.setScalar(0));
    }
    const plain = { depthWrite: false, transparent: true, uniforms: this.u } as const;
    this.iris = new THREE.Mesh(new THREE.CircleGeometry(GATE_RADIUS, 64), new THREE.ShaderMaterial({ ...plain, vertexShader: IRIS_VERTEX, fragmentShader: IRIS_FRAGMENT, side: THREE.DoubleSide }));
    this.halo = new THREE.Mesh(new THREE.PlaneGeometry(GATE_RADIUS * 4.6, GATE_RADIUS * 4.6), new THREE.ShaderMaterial({ ...plain, vertexShader: IRIS_VERTEX, fragmentShader: HALO_FRAGMENT, blending: THREE.AdditiveBlending }));
    this.halo.position.z = 0.1;
    this.chevrons = new THREE.Mesh(chevronGeometry(), new THREE.ShaderMaterial({ ...plain, vertexShader: CHEVRON_VERTEX, fragmentShader: CHEVRON_FRAGMENT, blending: THREE.AdditiveBlending, depthTest: false }));
    this.chevrons.renderOrder = -1;
    this.ring.add(this.quarters.mesh, this.lamps, this.iris, this.halo);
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
    this.filled = this.open = this.u.uCharge.value = 0;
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
    this.u.uCharge.value = this.filled / LAMPS;
    this.u.uTime.value = time;
    this.u.uHover.value += ((hover && lit ? 1 : 0) - this.u.uHover.value) * Math.min(1, dt * 12);
    this.u.uSwallow.value = swallow;
    for (let i = 0; i < LAMPS; i++) {
      this.flare[i] = Math.max(0, this.flare[i]! - dt * 2.2);
      const on = i < Math.floor(this.filled), next = i === Math.floor(this.filled);
      // The lamp being filled blinks: you can see that the gate is alive and what it is waiting for.
      const chase = lit ? 0.35 * Math.max(0, Math.sin(time * 5 - (i / LAMPS) * Math.PI * 4)) : 0;
      const glow = on ? 1.15 + this.flare[i]! * 3 + chase * 2 : 0.09 + (next ? 0.5 * Math.max(0, Math.sin(time * 6)) : 0);
      this.lamps.setColorAt(i, this.color.copy(GREEN).multiplyScalar(glow).addScalar(on ? this.flare[i]! * 0.8 : 0));
    }
    this.lamps.instanceColor!.needsUpdate = true;
    this.iris.visible = this.filled > 0;
    this.halo.visible = this.chevrons.visible = this.open > 0;
  }

  dispose(): void {
    this.quarters.dispose(); this.frameModel.dispose(); this.metal.dispose();
    this.lamps.geometry.dispose(); this.lamps.material.dispose(); this.lamps.dispose();
    for (const m of [this.iris, this.halo, this.chevrons]) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); }
  }
}
