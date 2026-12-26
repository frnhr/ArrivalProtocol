import * as THREE from 'three';
import type { Deck, FolderRef, Side, State, Tile, Unit } from '../sim/types';

export const TILE = 1.5;
export const WALL_H = 2.7;
export const STEP: readonly Tile[] = [[1, 0], [0, 1], [-1, 0], [0, -1]];

/** Geometry of a deck: tile (x, y) covers x*1.5 .. (x+1)*1.5 on world X and the same with y on world Z. */
export class Grid {
  readonly w: number;
  readonly h: number;
  private readonly keys: string;
  private readonly doorOnEdge = new Map<string, string>();
  constructor(readonly deck: Deck) {
    this.w = Math.max(...deck.map.map((r) => r.length));
    this.h = deck.map.length;
    this.keys = deck.map.map((r) => r.padEnd(this.w, ' ')).join('');
    for (const d of deck.doors) {
      this.doorOnEdge.set(`${d.a[0]},${d.a[1]}|${d.b[0]},${d.b[1]}`, d.id);
      this.doorOnEdge.set(`${d.b[0]},${d.b[1]}|${d.a[0]},${d.a[1]}`, d.id);
    }
  }
  key(x: number, y: number): string { return x < 0 || y < 0 || x >= this.w || y >= this.h ? ' ' : this.keys[y * this.w + x]!; }
  index(t: Tile): number { return t[1] * this.w + t[0]; }
  tile(i: number): Tile { return [i % this.w, Math.floor(i / this.w)]; }
  inside(x: number, y: number): boolean { return this.key(x, y) !== ' '; }
  roomId(t: Tile): string | null { const k = this.key(t[0], t[1]); return this.deck.rooms.find((r) => r.key === k)?.id ?? null; }
  doorBetween(ax: number, ay: number, bx: number, by: number): string | undefined { return this.doorOnEdge.get(`${ax},${ay}|${bx},${by}`); }
  wallBetween(ax: number, ay: number, bx: number, by: number): boolean { return this.key(ax, ay) !== this.key(bx, by); }
  pos(t: Tile, y = 0, out = new THREE.Vector3()): THREE.Vector3 { return out.set((t[0] + 0.5) * TILE, y, (t[1] + 0.5) * TILE); }
  at(x: number, z: number): Tile { return [Math.floor(x / TILE), Math.floor(z / TILE)]; }
  doorPos(id: string, y = 0, out = new THREE.Vector3()): THREE.Vector3 | null {
    const d = this.deck.doors.find((q) => q.id === id);
    if (!d) return null;
    return out.set((d.a[0] + d.b[0] + 1) * TILE / 2, y, (d.a[1] + d.b[1] + 1) * TILE / 2);
  }
  roomTiles(id: string): Tile[] {
    const key = this.deck.rooms.find((r) => r.id === id)?.key, out: Tile[] = [];
    if (key) for (let i = 0; i < this.keys.length; i++) if (this.keys[i] === key) out.push(this.tile(i));
    return out;
  }
  roomCentre(id: string, y = 0): THREE.Vector3 {
    const t = this.roomTiles(id), v = new THREE.Vector3();
    for (const q of t) v.add(this.pos(q));
    return v.divideScalar(Math.max(1, t.length)).setY(y);
  }
  /** Where a room's folder is touched: the panel by its door nearest to `near`. */
  panel(id: string, near: THREE.Vector3): THREE.Vector3 {
    let best: THREE.Vector3 | null = null, d0 = Infinity;
    for (const d of this.deck.doors) {
      if (this.roomId(d.a) !== id && this.roomId(d.b) !== id) continue;
      const along = d.a[0] !== d.b[0], p = this.doorPos(d.id, 1.25)!;
      if (along) p.z += 0.9; else p.x += 0.9;
      const q = p.distanceToSquared(near);
      if (q < d0) { d0 = q; best = p; }
    }
    return best ?? this.roomCentre(id, 1.2);
  }
  /** Straight walls merged into runs: [x0, y0, x1, y1] in tile corners. */
  wallRuns(keep: (ax: number, ay: number, bx: number, by: number) => boolean): [number, number, number, number][] {
    const out: [number, number, number, number][] = [];
    for (let x = 0; x <= this.w; x++) for (let y = 0, s = -1; y <= this.h; y++) {
      const on = y < this.h && this.wallBetween(x - 1, y, x, y) && !this.doorBetween(x - 1, y, x, y) && keep(x - 1, y, x, y);
      if (on && s < 0) s = y; else if (!on && s >= 0) { out.push([x, s, x, y]); s = -1; }
    }
    for (let y = 0; y <= this.h; y++) for (let x = 0, s = -1; x <= this.w; x++) {
      const on = x < this.w && this.wallBetween(x, y - 1, x, y) && !this.doorBetween(x, y - 1, x, y) && keep(x, y - 1, x, y);
      if (on && s < 0) s = x; else if (!on && s >= 0) { out.push([s, y, x, y]); s = -1; }
    }
    return out;
  }
}

/** Yaw that points a model whose front is +Z towards a side. */
export const sideYaw = (s: Side): number => Math.atan2(STEP[s]![0], STEP[s]![1]);
export const yawTo = (a: THREE.Vector3, b: THREE.Vector3): number => Math.atan2(b.x - a.x, b.z - a.z);
export const turnTo = (from: number, to: number, k: number): number => {
  const d = ((to - from + Math.PI) % (2 * Math.PI) + 2 * Math.PI) % (2 * Math.PI) - Math.PI;
  return from + d * k;
};

export const hasFile = (u: { files: { kind: string }[] }, kind: string): boolean => u.files.some((f) => f.kind === kind);
export const lampLit = (u: Unit): boolean => u.lamp && hasFile(u, 'light');
export const roomAir = (s: State, id: string | null): boolean => {
  const r = id ? s.rooms.find((q) => q.id === id) : undefined;
  return !!r && r.filling === 0 && hasFile(r, 'air');
};
/**
 * A unit as the desk has it: what is out of sight stays as it was last seen, so a body that got up in the dark still lies
 * there in the picture until somebody looks again. Null: not in the picture at all.
 */
export const asKnown = (s: State, g: Grid, u: Unit): Unit | null => {
  if (u.kind === 'crew' || u.inSight) return structuredClone(u);
  if (u.last !== 'DEAD' || !u.lastAt || !s.explored[g.index(u.lastAt)]) return null;
  return { ...structuredClone(u), kind: 'body', at: u.lastAt, lamp: false };
};
export const refKey = (r: FolderRef): string => 'unit' in r ? `u:${r.unit}` : 'room' in r ? `r:${r.room}` : 'cage';
