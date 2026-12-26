import * as THREE from 'three';
import type { State } from '../sim/types';
import type { Shot } from './camera';
import { Grid } from './grid';
import type { UnitView } from './units';

const V = (): THREE.Vector3 => new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

/** Can a lens at `a` see `b`? Walls, shut doors and tall things are in the way. */
export function open(s: State, g: Grid, a: THREE.Vector3, b: THREE.Vector3): boolean {
  const n = Math.max(2, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.15));
  let [px, py] = g.at(a.x, a.z);
  if (!g.inside(px, py)) return false;
  const tall = (x: number, y: number): boolean => s.deck.props.some((p) => p.blocks !== 'none' && (p.blocks === 'all' || a.y < 1.1) && x >= p.at[0] && y >= p.at[1] && x < p.at[0] + (p.size?.[0] ?? 1) && y < p.at[1] + (p.size?.[1] ?? 1));
  if (tall(px, py)) return false;
  for (let i = 1; i <= n; i++) {
    const [x, y] = g.at(a.x + (b.x - a.x) * i / n, a.z + (b.z - a.z) * i / n);
    if (x === px && y === py) continue;
    if (!g.inside(x, y)) return false;
    if (g.wallBetween(px, py, x, y)) {
      const d = g.doorBetween(px, py, x, y);
      if (!d || !s.doors.find((q) => q.id === d)?.open) return false;
    }
    if (tall(x, y) && i < n) return false;
    px = x; py = y;
  }
  return true;
}
const pick = (s: State, g: Grid, look: THREE.Vector3, tries: THREE.Vector3[]): THREE.Vector3 | null => tries.find((p) => open(s, g, p, look)) ?? null;
const flat = (a: THREE.Vector3, b: THREE.Vector3): THREE.Vector3 => V().subVectors(b, a).setY(0).normalize();

/** From inside the helmet of whoever saw it. */
export function sightShot(by: UnitView, who: UnitView): Shot {
  const eye = V().copy(by.pos).setY(1.72), head = V().copy(who.pos).setY(1.62), d = flat(by.pos, who.pos), far = by.pos.distanceTo(who.pos);
  eye.addScaledVector(d, 0.3);
  const side = V().crossVectors(d, UP);
  return { kind: 'see', pos: eye, pos2: eye.clone().addScaledVector(d, Math.min(0.5, far * 0.08)), look: head.clone().addScaledVector(side, 0.5).setY(1.2), look2: head.clone().setY(1.5), fov: THREE.MathUtils.clamp(150 / far, 18, 42), time: 2.3, hide: by.u.id };
}
/** Over the shoulder of whoever fires. */
export function gunShot(s: State, g: Grid, by: UnitView, at: UnitView): Shot | null {
  const d = flat(by.pos, at.pos), side = V().crossVectors(d, UP), look = V().copy(at.pos).setY(1.25);
  const p = pick(s, g, look, [0.55, -0.55].map((k) => V().copy(by.pos).addScaledVector(d, -1.05).addScaledVector(side, k).setY(1.86)))
    ?? pick(s, g, look, [0.42, -0.42].map((k) => V().copy(by.pos).addScaledVector(d, -0.35).addScaledVector(side, k).setY(1.8)));
  if (!p) return null;
  return { kind: 'shot', pos: p, pos2: p.clone().addScaledVector(d, 0.22), look, fov: 34, time: 2.2 };
}
/** Two suits face to face, a hand between them. */
export function handShot(s: State, g: Grid, by: UnitView, at: UnitView): Shot | null {
  const d = flat(by.pos, at.pos), side = V().crossVectors(d, UP), mid = V().lerpVectors(by.pos, at.pos, 0.62).setY(1.3);
  const p = pick(s, g, mid, [[1, 0.35], [-1, 0.35], [1, 0], [-1, 0], [0.8, -0.6], [-0.8, -0.6]].map(([k, b]) => V().copy(mid).addScaledVector(side, k! * 1.95).addScaledVector(d, -b! * 1.3).setY(1.5)));
  if (!p) return null;
  return { kind: 'take', pos: p, pos2: p.clone().lerp(mid, 0.12), look: mid, fov: 38, time: 2.1 };
}
export function ventShot(s: State, g: Grid, room: string, exit: THREE.Vector3): Shot | null {
  const t = g.roomTiles(room).map((q) => g.pos(q)).sort((a, b) => b.distanceTo(exit) - a.distanceTo(exit));
  const look = exit.clone().setY(0.9).lerp(g.roomCentre(room, 0.9), 0.45);
  const p = pick(s, g, look, t.slice(0, 12).map((q) => q.clone().setY(2.25)));
  if (!p) return null;
  return { kind: 'vent', pos: p, pos2: p.clone().lerp(look, 0.06), look, fov: 58, time: 2.4 };
}
/** Low, in front of someone who gets up. */
export function riseShot(s: State, g: Grid, who: UnitView): Shot | null {
  const look = V().copy(who.pos).setY(0.8), n = 10;
  const p = pick(s, g, look, Array.from({ length: n }, (_, i) => { const a = who.yaw + 0.5 + (i % 2 ? -1 : 1) * i * 0.33; return V().copy(who.pos).add(V().set(Math.sin(a) * 2.5, 0.75, Math.cos(a) * 2.5)); }));
  if (!p) return null;
  return { kind: 'stand', pos: p, look, look2: V().copy(who.pos).setY(1.3), fov: 44, time: 2.5 };
}
