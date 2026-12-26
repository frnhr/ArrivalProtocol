import * as THREE from 'three';
import type { State } from '../sim/types';
import type { Shot } from './camera';
import { Grid, TILE } from './grid';
import type { UnitView } from './units';

// Where the camera stands for the few seconds that are acted like a film. Every shot has several places to stand and takes the
// first with a clear view: never in a wall or a prop, never with a stranger's back in the way. None clear: no shot.

const V = (): THREE.Vector3 => new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0), COLD = 0x9db3c6;
const clamp = THREE.MathUtils.clamp, deg = THREE.MathUtils.radToDeg;
const ramp = (k: number, a: number, b: number): number => { const t = clamp((k - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/** Can a lens at `a` see `b`? Walls, shut doors and tall things are in the way. */
export function open(s: State, g: Grid, a: THREE.Vector3, b: THREE.Vector3): boolean {
  const n = Math.max(2, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.12));
  let [px, py] = g.at(a.x, a.z);
  if (!g.inside(px, py)) return false;
  // Low things only matter where the line passes below their top.
  const solid = (x: number, y: number, h: number): boolean => s.deck.props.some((p) => p.blocks !== 'none' && (p.blocks === 'all' || h < 1.15) && x >= p.at[0] && y >= p.at[1] && x < p.at[0] + (p.size?.[0] ?? 1) && y < p.at[1] + (p.size?.[1] ?? 1));
  if (solid(px, py, a.y)) return false;
  for (let i = 1; i <= n; i++) {
    const k = i / n, wx = a.x + (b.x - a.x) * k, wz = a.z + (b.z - a.z) * k, [x, y] = g.at(wx, wz);
    if (x === px && y === py) continue;
    if (!g.inside(x, y)) return false;
    if (g.wallBetween(px, py, x, y)) {
      // A step over a corner counts as both walls.
      if (x !== px && y !== py) return false;
      const d = g.doorBetween(px, py, x, y);
      if (!d || !s.doors.find((q) => q.id === d)?.open) return false;
      const c = g.doorPos(d)!;
      if (Math.abs(x !== px ? wz - c.z : wx - c.x) > 0.46) return false;
    }
    if (solid(x, y, a.y + (b.y - a.y) * k) && i < n) return false;
    px = x; py = y;
  }
  return true;
}
/** Room for a camera: not in the lining of a wall, not inside anything. */
function stands(s: State, g: Grid, p: THREE.Vector3, room = 0.32): boolean {
  if (p.y > 2.4 || p.y < 0.15) return false;
  for (const [x, z] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
    const q = V().set(p.x + x * room, p.y, p.z + z * room);
    if (!open(s, g, q, p)) return false;
  }
  return true;
}

export interface Set { s: State; g: Grid; units: UnitView[]; aspect: number }
/** Nobody but the people of the scene between the lens and what it looks at, or against the glass. */
function free(c: Set, a: THREE.Vector3, b: THREE.Vector3, cast: UnitView[]): boolean {
  const ab = V().subVectors(b, a).setY(0), l = ab.lengthSq();
  // Cables and nets hang where a lens would be: they stop nobody, but they cut a picture in strips.
  for (const p of c.s.deck.props) {
    if (!/hang|net/.test(p.kind)) continue;
    const q = c.g.pos(p.at), k = l > 0 ? clamp(V().subVectors(q, a).setY(0).dot(ab) / l, 0, 1) : 0;
    if (Math.hypot(a.x + ab.x * k - q.x, a.z + ab.z * k - q.z) < 0.5 && k * Math.sqrt(l) < 3) return false;
  }
  return c.units.every((v) => {
    if (cast.includes(v) || !(v.shown || v.forced) || v.hidden) return true;
    const k = l > 0 ? clamp(V().subVectors(v.pos, a).setY(0).dot(ab) / l, 0, 1) : 0, low = v.u.kind === 'body';
    if (low && a.y + (b.y - a.y) * k > 1.1) return true;
    return Math.hypot(a.x + ab.x * k - v.pos.x, a.z + ab.z * k - v.pos.z) > (low ? 0.7 : 0.5);
  });
}
const pick = (c: Set, look: THREE.Vector3, tries: THREE.Vector3[], cast: UnitView[], more: THREE.Vector3[] = []): THREE.Vector3 | null =>
  tries.find((p) => stands(c.s, c.g, p) && open(c.s, c.g, p, look) && more.every((m) => open(c.s, c.g, p, m)) && free(c, p, look, cast)) ?? null;
const flat = (a: THREE.Vector3, b: THREE.Vector3): THREE.Vector3 => V().subVectors(b, a).setY(0).normalize();
/** The lens that shows `h` metres at this distance. */
const lens = (h: number, dist: number): number => clamp(deg(2 * Math.atan(h / 2 / Math.max(0.3, dist))), 7, 62);
const at = (p: THREE.Vector3, d: THREE.Vector3, ahead: number, side: THREE.Vector3, right: number, y: number): THREE.Vector3 => V().copy(p).addScaledVector(d, ahead).addScaledVector(side, right).setY(y);

/** How long the first one lasts, and the later ones. */
export const SIGHT = 3.4, SIGHT_AGAIN = 1.3;
/**
 * Behind the shoulder of whoever saw it, a long lens, one frame held: their light comes along the floor, finds a pair of boots,
 * goes up the suit. Then only the head moves.
 */
export function sightShot(c: Set, by: UnitView, who: UnitView, first: boolean): Shot | null {
  const d = flat(by.pos, who.pos), side = V().crossVectors(d, UP), far = by.pos.distanceTo(who.pos);
  if (far < 1.2) return null;
  const chest = V().copy(who.pos).setY(1.3), wide = first ? 2.55 : 2.0, tight = first ? 1.25 : 1.35;
  const back = 0.95, tan = wide / 2 / (far + back), edge = 0.36 + tan * c.aspect * back * 0.62;
  const over = pick(c, chest, [1, -1].map((k) => at(by.pos, d, -back, side, k * edge, 1.66)), [by, who]);
  const pos = over ?? pick(c, chest, [0.3, -0.3, 0].map((k) => at(by.pos, d, 0.22, side, k, 1.58)), [by, who]);
  if (!pos) return null;
  // The one who looks fills an edge of the picture; the one who is looked at stands a little to the other side.
  const lean = over ? Math.sign(V().subVectors(pos, by.pos).dot(side)) : 0, dist = pos.distanceTo(chest);
  const away = flat(pos, who.pos), right = V().crossVectors(away, UP), off = -lean * wide * c.aspect * 0.1;
  const eye = V().copy(pos).setY(1.62), floor = V(), lit = V(), turn = (first ? 1 : 0);
  const start = Math.min(far * 0.5, 2.6);
  return {
    kind: 'see', time: first ? SIGHT : SIGHT_AGAIN,
    pos, pos2: V().copy(pos).addScaledVector(d, Math.min(0.35, far * 0.06)),
    look: at(who.pos, d, 0, right, off, first ? 0.98 : 1.2), look2: at(who.pos, d, 0, right, off * 0.25, 1.5),
    fov: lens(wide, dist), fov2: lens(tight, dist), curve: (k) => (first ? ramp(k, 0.42, 1) : ramp(k, 0, 1)),
    air: 0.1, hand: 1, ...(over ? {} : { hide: by.u.id }),
    rim: { at: at(who.pos, d, 1.25, side, lean >= 0 ? -1.05 : 1.05, 2.25), power: 1.5, color: COLD },
    lead: { who: by.u.id, rest: 0.08, cone: 0.5, gain: 1.5 },
    drive(k, q) {
      const go = turn ? ramp(k, 0.02, 0.26) : 1, up = turn ? ramp(k, 0.36, 0.58) : 1;
      floor.copy(by.pos).addScaledVector(d, start + (far - start) * go).setY(0.02);
      lit.copy(who.pos).setY(1.45);
      by.beamAt = floor.lerp(lit, up);
      const l = q.lead!, span = turn ? 0.17 + 0.05 * up + 0.14 * ramp(k, 0.6, 1) : 0.4;
      l.cone = span; l.gain = (3 - 0.9 * up) * clamp((far / 6) ** 1.25, 0.6, 3.6); l.rest = turn ? 0.04 + 0.3 * ramp(k, 0.7, 1) : 0.3;
      q.fill = turn ? 0.05 + 0.3 * up : 0.35; q.rim!.power = 0.5 + 0.9 * up;
      who.twist = who.reach(eye) * (turn ? ramp(k, 0.6, 0.86) : ramp(k, 0.25, 0.75));
    },
    end() { by.beamAt = null; who.twist = 0; },
  };
}

/** Over the shoulder of whoever fires. `falls`: stay with the one who goes down. */
export function gunShot(c: Set, by: UnitView, who: UnitView, falls: boolean): Shot | null {
  const d = flat(by.pos, who.pos), side = V().crossVectors(d, UP), far = by.pos.distanceTo(who.pos), look = V().copy(who.pos).setY(1.3);
  const h = clamp(1.5 + far * 0.18, 1.9, 2.7);
  // Wide enough for the pistol beside the edge of the pack.
  const least = deg(2 * Math.atan(0.42 / c.aspect));
  const pos = pick(c, look, [[-0.8, 0.54], [-0.8, -0.54], [-0.45, 0.5], [-0.45, -0.5], [0.1, 0.5], [0.1, -0.5]].map(([a, r]) => at(by.pos, d, a!, side, r!, 1.72)), [by, who]);
  if (!pos) return null;
  const lean = Math.sign(V().subVectors(pos, by.pos).dot(side)), right = V().crossVectors(flat(pos, who.pos), UP), dist = pos.distanceTo(look), off = lean * 0.12;
  return {
    kind: 'shot', pos, pos2: V().copy(pos).addScaledVector(d, 0.18), look: at(who.pos, d, 0, right, off, 1.18), look2: at(who.pos, d, 0, right, off, falls ? 0.86 : 1.18),
    fov: Math.max(least, lens(h, dist)), fov2: Math.max(least, lens(h, dist)) * 0.88, time: falls ? 3.3 : 2.1, air: 0.22, hand: 1.5,
    rim: { at: at(who.pos, d, 1.2, side, lean >= 0 ? -1 : 1, 2.2), power: 1.3, color: COLD },
  };
}

/** The chest pack, a glove that comes into the picture, and the face above it. `ours`: we are the ones who take. */
export function handShot(c: Set, by: UnitView, from: UnitView, ours: boolean): Shot | null {
  const d = flat(by.pos, from.pos), side = V().crossVectors(d, UP), pack = V().copy(from.pos).addScaledVector(d, -0.3).setY(1.4);
  const low = [1, -1].map((k) => at(from.pos, d, -0.82, side, k * 0.95, 1.2)), over = [-1, 1].map((k) => at(from.pos, d, -1.42, side, k * 0.44, 1.76)), wide = [1, -1].map((k) => at(from.pos, d, -0.8, side, k * 1.5, 1.45));
  const pos = pick(c, pack, ours ? [...wide, ...low, ...over] : [...low, ...over, ...wide], [by, from]);
  if (!pos) return null;
  const dist = pos.distanceTo(pack), away = V().subVectors(from.pos, pos).setY(0).normalize();
  return {
    kind: ours ? 'steal' : 'take', pos, pos2: V().copy(pos).lerp(pack, 0.07), look: V().copy(pack).setY(1.5), look2: V().copy(pack).setY(1.44),
    fov: lens(ours ? 1.05 : 0.94, dist), time: ours ? 1.45 : 2.5, air: 0.08, hand: 1.4,
    rim: { at: V().copy(from.pos).addScaledVector(away, 0.95).addScaledVector(d, 0.35).setY(2.15), power: 1.5, color: COLD },
  };
}

/** From the far end of the room, low, towards the way the air goes. */
export function ventShot(c: Set, room: string, exit: THREE.Vector3): Shot | null {
  const tiles = c.g.roomTiles(room).map((q) => c.g.pos(q)), look = V().copy(exit).setY(1.05), n = V();
  const tries = tiles.map((q) => ({ q, d: Math.hypot(q.x - exit.x, q.z - exit.z) })).filter((e) => e.d > 1.8).map((e) => {
    // Somebody holding on in the picture tells how hard it pulls.
    const n = flat(e.q, exit), seen = c.units.filter((v) => { const f = v.pos.distanceTo(e.q); return (v.shown || v.forced) && v.u.kind !== 'body' && f > 1.6 && f < e.d - 0.5 && Math.abs(flat(e.q, v.pos).dot(n) - 0.95) < 0.045; }).length;
    return { ...e, w: Math.abs(e.d - 6) - 2.5 * Math.min(2, seen) };
  }).sort((a, b) => a.w - b.w)
    .flatMap((e) => { n.copy(flat(e.q, exit)); const s = V().crossVectors(n, UP); return [V().copy(e.q).addScaledVector(s, 0.25).setY(1.25), V().copy(e.q).setY(1.9)]; });
  const pos = pick(c, V().copy(look).lerp(c.g.roomCentre(room, 1.05), 0.12), tries.slice(0, 40), []);
  if (!pos) return null;
  const d = flat(pos, exit);
  return {
    kind: 'vent', pos, pos2: V().copy(pos).addScaledVector(d, 0.3), look, look2: V().copy(look).setY(1.1), fov: clamp(lens(3.4, pos.distanceTo(look)), 32, 52), time: 2.9, air: 0.5, hand: 2.2,
    rim: { at: V().copy(exit).addScaledVector(d, -0.5).setY(2.2), power: 2.2, color: COLD },
  };
}

/** It gets up in the dark behind somebody who does not see it; with nobody near, from the floor in front of it. */
export function riseShot(c: Set, who: UnitView, by: UnitView | undefined): Shot | null {
  const cast = by ? [who, by] : [who], rim = (d: THREE.Vector3, k: number): Shot['rim'] => ({ at: V().copy(who.pos).addScaledVector(d, 1.2).addScaledVector(V().crossVectors(d, UP), k * 0.9).setY(2.1), power: 2.4, color: COLD });
  const chest = V().copy(who.pos).setY(1.05);
  for (const v of c.units.filter((q) => q !== who && q.u.kind === 'crew').sort((a, b) => a.pos.distanceTo(who.pos) - b.pos.distanceTo(who.pos))) {
    const far = v.pos.distanceTo(who.pos);
    if (far < 1.4 || far > 9) continue;
    const d = flat(v.pos, who.pos), side = V().crossVectors(d, UP);
    const h = 2.6, front = far > 3 ? 2 : 1.5, half = h / 2 / (far + front) * front * c.aspect, edge = (0.12 + half * 0.5) * (far + front) / far;
    const pos = pick(c, chest, [1, -1].map((k) => at(v.pos, d, -front, side, k * edge, 1.6)).concat([1, -1].map((k) => at(v.pos, d, -1.2, side, k * edge * 0.85, 1.6))), [...cast, v]);
    if (!pos) continue;
    const lean = Math.sign(V().subVectors(pos, v.pos).dot(side)), dist = pos.distanceTo(chest);
    return { kind: 'stand', pos, pos2: V().copy(pos).addScaledVector(d, 0.12), look: at(who.pos, d, 0, side, 0, 1.08), look2: at(who.pos, d, 0, side, 0, 1.2), fov: lens(h, dist), fov2: lens(h * 0.86, dist), time: 3, air: 0.1, hand: 0.8, rim: rim(d, -lean) };
  }
  const pos = pick(c, chest, Array.from({ length: 12 }, (_, i) => { const a = who.yaw + 0.45 + (i % 2 ? -1 : 1) * Math.ceil(i / 2) * 0.5; return V().set(who.pos.x + Math.sin(a) * 2.3, 0.62, who.pos.z + Math.cos(a) * 2.3); }), cast);
  if (!pos) return null;
  const d = flat(pos, who.pos);
  return { kind: 'stand', pos, look: V().copy(who.pos).setY(0.75), look2: V().copy(who.pos).setY(1.35), fov: 50, fov2: 44, time: 3, air: 0.1, hand: 0.8, rim: rim(d, 1) };
}

/** A living person, and what is done to them: close, from beside, the face in the light. */
export function grabShot(c: Set, who: UnitView, by: UnitView | undefined): Shot | null {
  const d = by ? flat(by.pos, who.pos) : V().set(Math.sin(who.yaw), 0, Math.cos(who.yaw)).negate(), side = V().crossVectors(d, UP), face = V().copy(who.pos).setY(1.55);
  const pos = pick(c, face, [at(who.pos, d, -0.85, side, 1.35, 1.32), at(who.pos, d, -0.85, side, -1.35, 1.32), at(who.pos, d, -1.5, side, 0.55, 1.75), at(who.pos, d, -1.5, side, -0.55, 1.75), at(who.pos, d, 0.4, side, 1.6, 1.4), at(who.pos, d, 0.4, side, -1.6, 1.4)], by ? [who, by] : [who]);
  if (!pos) return null;
  const away = flat(pos, who.pos), dist = pos.distanceTo(face);
  return { kind: 'grab', pos, pos2: V().copy(pos).lerp(face, 0.1), look: V().copy(who.pos).setY(1.4), look2: V().copy(who.pos).setY(1.62), fov: lens(1.6, dist), fov2: lens(1.0, dist), time: 3, air: 0.08, hand: 1.8, rim: { at: V().copy(who.pos).addScaledVector(away, 1).addScaledVector(d, 0.4).setY(2.2), power: 1.8, color: COLD } };
}

/** Somebody we knew walks away. The camera stays where it is. */
export function awayShot(c: Set, who: UnitView, to: THREE.Vector3, time: number): Shot | null {
  const d = flat(who.pos, to), side = V().crossVectors(d, UP), far = who.pos.distanceTo(to);
  if (far < TILE * 1.4) return null;
  const end = V().copy(to).setY(1.2), begin = V().copy(who.pos).setY(1.2);
  const pos = pick(c, end, [[-1.9, 0.35], [-1.9, -0.35], [-1.3, 0.55], [-1.3, -0.55], [-0.7, 0.7], [-0.7, -0.7]].map(([a, r]) => at(who.pos, d, a!, side, r!, 0.95)), [who], [begin]);
  if (!pos) return null;
  return { kind: 'away', pos, look: V().copy(who.pos).lerp(to, 0.6).setY(1.12), look2: V().copy(to).setY(1.05), fov: 40, fov2: 27, time, air: 0.12, hand: 0.8, rim: { at: V().copy(to).addScaledVector(d, 0.8).setY(2.2), power: 2, color: COLD } };
}
