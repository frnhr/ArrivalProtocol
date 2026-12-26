import * as THREE from 'three';
import { BEAT, FILES, HULLS, TUNE, WEAPONS } from '../../sim/files';
import { alongLine, arrowIndex, bodyById, rams } from '../../sim/step';
import type { Body, State } from '../../sim/types';
import type { Hand } from '../../game/contracts';
import { FINISH } from './batch';
import { MARK } from './decals';
import type { Kit } from './kit';
import { AMBER, CYAN, RED } from './palette';
import { RIBBON } from './ribbons';

const REACH = 1.4;                 // units from the nose to the arrowhead, when nothing is in the way
const NOSE = 1.6;                  // noses stick out past the radius the rules use
const ASIDE = 0.2;                 // every arrow keeps to its right, so two ships aiming at each other show two lines
const HEAD_ROOM = 1.35;            // two arrowheads closer than this would be hard to grab apart
const LIFT = 0.35;                 // height over the plane: above the dust, below the machines
const MAX = 40;

interface Arrow {
  body: number;
  target: number;
  seenTick: number;                // when the line of fire below was last worked out
  stop: number;                    // the first body in the way, where the line ends
  last: number;                    // the last body a rail would reach
  tip: THREE.Vector3;
  end: THREE.Vector3;              // eased, so a re-aimed arrow swings over
  dist: number;                    // eased hull-to-tip distance
  heat: number;
  fresh: boolean;
}

const hull = new THREE.Vector3(), aim = new THREE.Vector3(), ray = new THREE.Vector3(), start = new THREE.Vector3(), beyond = new THREE.Vector3();
const tone = new THREE.Color();
const HOT = new THREE.Color('#ff7a5c');
const matrix = new THREE.Matrix4(), turn = new THREE.Quaternion(), scale = new THREE.Vector3();
const Y = new THREE.Vector3(0, 1, 0);

/** Ticks until this body's next shot, as a share of the last stretch of its countdown: 0 = far off, 1 = now. */
export function urgency(s: State, b: Body, alpha: number): number {
  if (b.asleep > 0) return 0;
  let near = 0;
  b.files.forEach((f, i) => {
    if (!WEAPONS.has(f.kind)) return;
    const ticks = (f.t - alpha) / (b.files[i - 1]?.kind === 'clock' ? 2 : 1);
    near = Math.max(near, 1 - ticks / ((FILES[f.kind].period ?? 1) * BEAT));
  });
  const t = bodyById(s, b.target);
  if (t && rams(s, b)) {
    const gap = Math.hypot(t.x - b.x, t.z - b.z) - HULLS[t.hull].r - HULLS[b.hull].r;
    near = Math.max(near, 1 - gap / (TUNE.missileSpeed * 6));
  }
  return Math.min(1, Math.max(0, near));
}

export class Arrows {
  private readonly arrows = new Map<number, Arrow>();
  private readonly heads: THREE.InstancedMesh<THREE.ExtrudeGeometry, THREE.ShaderMaterial>;
  private readonly glow: THREE.InstancedBufferAttribute;
  private shown = 0;

  constructor(private readonly kit: Kit, group: THREE.Group) {
    // A fat head and one loose bar behind it: reads as an arrow, and as something with a handle.
    const head = new THREE.Shape([[0.78, 0], [-0.10, 0.62], [-0.32, 0.62], [-0.08, 0], [-0.32, -0.62], [-0.10, -0.62]].map(([x, y]) => new THREE.Vector2(x, y)));
    const bar = new THREE.Shape([[-0.24, 0], [-0.50, 0.52], [-0.72, 0.52], [-0.48, 0], [-0.72, -0.52], [-0.50, -0.52]].map(([x, y]) => new THREE.Vector2(x, y)));
    const g = new THREE.ExtrudeGeometry([head, bar], { depth: 0.16, bevelEnabled: true, bevelSize: 0.05, bevelThickness: 0.05, bevelSegments: 1 });
    g.rotateX(-Math.PI / 2);
    this.glow = new THREE.InstancedBufferAttribute(new Float32Array(MAX), 1);
    g.setAttribute('aGlow', this.glow);
    this.heads = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({
      vertexShader: /* glsl */`
        attribute float aGlow;
        varying vec3 vNormal, vTint;
        varying float vGlow;
        void main() {
          vNormal = normalize(mat3(instanceMatrix) * normal);
          vTint = instanceColor;
          vGlow = aGlow;
          vec4 P = instanceMatrix * vec4(position, 1.0);
          vec3 toCam = cameraPosition - P.xyz;
          P.xyz += toCam * (2.2 / length(toCam));       // a hull never hides the handle
          gl_Position = projectionMatrix * viewMatrix * P;
        }`,
      fragmentShader: /* glsl */`
        varying vec3 vNormal, vTint;
        varying float vGlow;
        void main() {
          vec3 n = normalize(vNormal);
          float top = smoothstep(0.55, 0.95, n.y);
          float bevel = smoothstep(0.1, 0.5, n.y) * (1.0 - top);
          vec3 col = vTint * (0.30 + 0.75 * top) + (vTint * 0.7 + 0.3) * bevel * 0.8;
          col += (vTint * 0.9 + 0.08) * vGlow * (0.35 + 0.65 * top);
          gl_FragColor = vec4(col, 1.0);
          ${FINISH}
        }`,
    }), MAX);
    this.heads.setColorAt(0, RED);                       // creates the colour attribute before the first compile
    this.heads.frustumCulled = false;
    this.heads.renderOrder = 23;
    this.heads.count = 0;
    group.add(this.heads);
  }

  clear(): void { this.arrows.clear(); this.heads.count = 0; }

  tip(body: number, out: THREE.Vector3): THREE.Vector3 | null {
    const a = this.arrows.get(body);
    return a ? out.copy(a.tip) : null;
  }

  /** The colour of a shot, by the colour law: yours cyan, your convoy's amber, everyone else's red. */
  static toneOf(s: State, b: Body, out: THREE.Color): THREE.Color {
    return out.copy(b.id === s.youBody || (b.turned && !b.freed) ? CYAN : b.freed ? AMBER : RED);
  }

  frame(s: State, alpha: number, hand: Hand, plane: { x: number; z: number }, dt: number, quiet: number): void {
    this.shown = 0;
    for (const id of this.arrows.keys()) if (!s.bodies.some((b) => b.id === id && b.target !== null)) this.arrows.delete(id);
    // Hostile ones first, so they get the good places and the friendly heads step aside.
    for (const b of s.bodies) if (!b.freed && b.id !== s.youBody) this.one(s, b, alpha, hand, plane, dt, quiet);
    for (const b of s.bodies) if (b.freed || b.id === s.youBody) this.one(s, b, alpha, hand, plane, dt, quiet);
    this.heads.count = this.shown;
    if (this.shown > 0) {
      this.heads.instanceMatrix.needsUpdate = true;
      this.heads.instanceColor!.needsUpdate = true;
      this.glow.needsUpdate = true;
    }
  }

  private one(s: State, b: Body, alpha: number, hand: Hand, plane: { x: number; z: number }, dt: number, quiet: number): void {
    const target = bodyById(s, b.target);
    if (!target || arrowIndex(b) < 0 || this.shown >= MAX || !this.kit.bodyAt(b.id, hull)) { this.arrows.delete(b.id); return; }
    let a = this.arrows.get(b.id);
    if (!a) {
      this.arrows.set(b.id, a = { body: b.id, target: target.id, seenTick: -1, stop: 0, last: 0, tip: new THREE.Vector3(), end: new THREE.Vector3(), dist: 0, heat: 0, fresh: true });
    }
    if (a.seenTick !== s.tick || a.target !== target.id) {
      const line = alongLine(s, b, target.x, target.z, 80);
      a.stop = (line[0] ?? target).id;
      a.last = (line[line.length - 1] ?? target).id;
      a.seenTick = s.tick;
      a.target = target.id;
    }
    const held = hand.kind === 'arrow' && hand.body === b.id;
    const stop = bodyById(s, a.stop) ?? target;
    if (!this.kit.bodyAt(stop.id, aim)) aim.set(stop.x, 0, stop.z);
    // The line keeps the arrow's own heading and ends at the skin of whatever it meets.
    const r = HULLS[b.hull].r;
    this.kit.bodyAt(target.id, ray) ?? ray.set(target.x, 0, target.z);
    ray.sub(hull).setY(0).normalize();
    const reach = Math.max(r + 0.4, (aim.x - hull.x) * ray.x + (aim.z - hull.z) * ray.z - HULLS[stop.hull].r * 0.85);
    aim.set(hull.x + ray.x * reach - ray.z * ASIDE, LIFT, hull.z + ray.z * reach + ray.x * ASIDE);
    const ease = a.fresh ? 1 : 1 - Math.exp(-dt * 14);
    a.end.lerp(aim, ease);
    if (held) a.end.set(plane.x, LIFT, plane.z);
    else { hull.x -= ray.z * ASIDE; hull.z += ray.x * ASIDE; }

    const mine = b.id === s.youBody || b.freed;
    const onYou = target.id === s.youBody && !mine;
    const covered = onYou && stop.id !== target.id;
    const near = urgency(s, b, alpha);
    a.heat += (near - a.heat) * (a.fresh ? 1 : 1 - Math.exp(-dt * 10));
    Arrows.toneOf(s, b, tone);
    if (onYou) tone.lerp(HOT, a.heat ** 3 * 0.6);

    ray.subVectors(a.end, hull).setY(0);
    const span = ray.length();
    ray.divideScalar(Math.max(0.001, span));
    const want = held ? span : this.freeSpot(b.id, hull, ray, r, span);
    a.dist += (want - a.dist) * (a.fresh || held ? 1 : 1 - Math.exp(-dt * 12));
    a.dist = Math.min(a.dist, Math.max(r + 0.2, span));
    a.fresh = false;
    a.tip.set(hull.x + ray.x * a.dist, LIFT, hull.z + ray.z * a.dist);

    const last = Math.max(0, (a.heat - 0.72) / 0.28);        // the final beat or so
    const throb = onYou && !covered ? last * (0.5 + 0.5 * Math.sin(this.kit.live * 17)) : 0;
    const asleep = b.asleep > 0 ? 0.35 : 1;
    const strength = (held ? 1 : quiet) * asleep;
    const alphaLine = strength * (onYou ? (covered ? 0.45 : 0.7 + a.heat * 0.5) : mine ? 0.6 : 0.65);
    const width = onYou && !covered ? 0.13 + a.heat * 0.19 + throb * 0.09 : mine ? 0.085 : 0.11;
    start.set(hull.x + ray.x * r * 0.85, LIFT, hull.z + ray.z * r * 0.85);
    const small = b.hull === 'missile' || b.hull === 'drone';
    this.kit.ribbons.line(RIBBON.threat, start, a.end, small ? width * 0.75 : width, tone, alphaLine, onYou ? a.heat : a.heat * 0.45);
    if (!held && a.last !== a.stop && b.files.some((f) => f.kind === 'rail')) {
      // A rail does not stop: show who stands behind.
      const far = bodyById(s, a.last);
      if (far) this.kit.ribbons.line(RIBBON.dash, a.end, beyond.set(far.x, LIFT, far.z), 0.07, tone, alphaLine * 0.7, 1.1);
    }
    if (onYou && !covered && a.heat > 0.35) {
      this.kit.decals.add(MARK.glow, a.end.x, a.end.y, a.end.z, 0.6 + a.heat * 1.1 + throb * 0.5, tone, (a.heat - 0.3) * 1.3 * strength, false, 0, 0, 0, 1);
    }

    const under = Math.hypot(plane.x - a.tip.x, plane.z - a.tip.z) < 1 && hand.kind === 'none';
    const size = (small ? 0.62 : mine ? 0.72 : 0.86) * (1 + a.heat * 0.22 * (onYou ? 1 : 0) + throb * 0.14 + (held || under ? 0.28 : 0));
    turn.setFromAxisAngle(Y, Math.atan2(-ray.z, ray.x));
    matrix.compose(a.tip, turn, scale.setScalar(size));
    this.heads.setMatrixAt(this.shown, matrix);
    this.heads.setColorAt(this.shown, tone);
    this.glow.setX(this.shown, (held || under ? 0.9 : 0.12 + (onYou ? a.heat * 0.5 + throb * 0.8 : 0)) * asleep);
    this.shown++;
    if (held || under) this.kit.decals.add(MARK.ring, a.tip.x, a.tip.y, a.tip.z, 1.25 * size, tone, 0.9, true, 0.05, 0, 0, 2);
  }

  /** The nearest place along the line where this head does not sit on another one. */
  private freeSpot(body: number, from: THREE.Vector3, d: THREE.Vector3, r: number, span: number): number {
    const first = Math.min(r * NOSE + REACH, r + (span - r) * 0.6), end = span - 0.9;
    for (let at = first; at <= end; at += 0.45) if (this.clearAt(body, from.x + d.x * at, from.z + d.z * at)) return at;
    for (let at = first; at > r + 0.7; at -= 0.45) if (this.clearAt(body, from.x + d.x * at, from.z + d.z * at)) return at;
    return first;
  }

  private clearAt(body: number, x: number, z: number): boolean {
    for (const o of this.arrows.values()) {
      // Only heads already placed this frame, or earlier in the same order, hold their ground.
      if (o.body === body) break;
      if (Math.hypot(o.tip.x - x, o.tip.z - z) < HEAD_ROOM) return false;
    }
    return true;
  }

  dispose(): void {
    this.heads.geometry.dispose();
    this.heads.material.dispose();
    this.heads.dispose();
  }
}
