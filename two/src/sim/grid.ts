// The deck as numbers: rooms, walls, doors, lines and paths. Built once for each deck and kept.
import type { Deck, State, Tile } from './types';

const WALL = -1;
const OPEN = 0;
export const DX = [1, 0, -1, 0] as const;
export const DY = [0, 1, 0, -1] as const;

export interface Grid {
  w: number;
  h: number;
  /** Room index for each tile, -1 outside the hull. */
  room: Int16Array;
  tiles: number[];
  roomTiles: number[][];
  low: Uint8Array;
  tall: Uint8Array;
  /** Four a tile: -1 wall, 0 open, n + 1 = door n. */
  edge: Int16Array;
  doorTiles: { a: number; b: number; roomA: number; roomB: number }[];
  roomIndex: Map<string, number>;
  airlock: number;
  bridge: number;
  helm: number;
  sun: Map<string, Uint8Array>;
  /** Clear lines from a tile, by tile and open doors. */
  views: Map<string, Uint8Array>;
}

const grids = new WeakMap<Deck, Grid>();

export function gridOf(deck: Deck): Grid {
  const old = grids.get(deck);
  if (old) return old;
  const h = deck.map.length;
  const w = Math.max(...deck.map.map((r) => r.length));
  const n = w * h;
  const roomOfKey = new Map(deck.rooms.map((r, i) => [r.key, i]));
  const room = new Int16Array(n).fill(-1);
  const tiles: number[] = [];
  const roomTiles: number[][] = deck.rooms.map(() => []);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const key = deck.map[y]![x] ?? ' ';
    if (key === ' ') continue;
    const r = roomOfKey.get(key);
    if (r === undefined) throw new Error(`${deck.id}: no room for the letter "${key}"`);
    room[y * w + x] = r;
    tiles.push(y * w + x);
    roomTiles[r]!.push(y * w + x);
  }
  const low = new Uint8Array(n), tall = new Uint8Array(n);
  for (const p of deck.props) {
    if (p.blocks === 'none') continue;
    const [sx, sy] = p.size ?? [1, 1];
    for (let y = p.at[1]; y < p.at[1] + sy; y++) for (let x = p.at[0]; x < p.at[0] + sx; x++) {
      if (x < 0 || y < 0 || x >= w || y >= h) continue;
      low[y * w + x] = 1;
      if (p.blocks === 'all') tall[y * w + x] = 1;
    }
  }
  const edge = new Int16Array(n * 4).fill(WALL);
  for (const t of tiles) for (let d = 0; d < 4; d++) {
    const x = (t % w) + DX[d]!, y = ((t / w) | 0) + DY[d]!;
    if (x >= 0 && y >= 0 && x < w && y < h && room[y * w + x] === room[t]) edge[t * 4 + d] = OPEN;
  }
  const doorTiles = deck.doors.map((door, i) => {
    const a = door.a[1] * w + door.a[0], b = door.b[1] * w + door.b[0];
    for (let d = 0; d < 4; d++) {
      if (door.a[0] + DX[d]! === door.b[0] && door.a[1] + DY[d]! === door.b[1]) {
        edge[a * 4 + d] = i + 1;
        edge[b * 4 + ((d + 2) % 4)] = i + 1;
      }
    }
    return { a, b, roomA: room[a]!, roomB: room[b]! };
  });
  const helm = deck.helm[1] * w + deck.helm[0];
  const g: Grid = {
    w, h, room, tiles, roomTiles, low, tall, edge, doorTiles,
    roomIndex: new Map(deck.rooms.map((r, i) => [r.id, i])),
    airlock: deck.rooms.findIndex((r) => r.kind === 'airlock'),
    bridge: room[helm] ?? -1, helm, sun: new Map(), views: new Map(),
  };
  grids.set(deck, g);
  return g;
}

export const idx = (g: Grid, t: Tile): number => t[1] * g.w + t[0];
export const tileOf = (g: Grid, i: number): Tile => [i % g.w, (i / g.w) | 0];
export const dist = (a: Tile, b: Tile): number => Math.round(Math.hypot(a[0] - b[0], a[1] - b[1]));
export const inside = (g: Grid, t: Tile): boolean => t[0] >= 0 && t[1] >= 0 && t[0] < g.w && t[1] < g.h && g.room[idx(g, t)]! >= 0;

export function locked(s: State, door: number): boolean {
  const d = gridOf(s.deck).doorTiles[door]!;
  return hasLock(s, d.roomA) || hasLock(s, d.roomB);
}
const hasLock = (s: State, room: number): boolean => room >= 0 && s.rooms[room]!.files.some((f) => f.kind === 'lock');

/** A straight line from the middle of one tile to the middle of another. Through a corner it needs one free side. */
export function line(s: State, from: number, to: number): boolean {
  const g = gridOf(s.deck);
  if (from === to) return true;
  const w = g.w;
  const x = from % w, y = (from / w) | 0;
  const x1 = to % w, y1 = (to / w) | 0;
  const nx = Math.abs(x1 - x), ny = Math.abs(y1 - y);
  const dx = x1 > x ? 0 : 2, dy = y1 > y ? 1 : 3;
  const sx = x1 > x ? 1 : -1, sy = y1 > y ? w : -w;
  const clear = (t: number, d: number): boolean => {
    const e = g.edge[t * 4 + d]!;
    return e === OPEN || (e > 0 && s.doors[e - 1]!.open);
  };
  let at = from, ix = 0, iy = 0;
  while (at !== to) {
    const c = (1 + 2 * ix) * ny - (1 + 2 * iy) * nx;
    if (c < 0) { if (!clear(at, dx)) return false; at += sx; ix++; }
    else if (c > 0) { if (!clear(at, dy)) return false; at += sy; iy++; }
    else {
      const a = at + sx, b = at + sy;
      const viaA = clear(at, dx) && !g.tall[a] && clear(a, dy);
      if (!viaA && !(clear(at, dy) && !g.tall[b] && clear(b, dx))) return false;
      at = b + sx; ix++; iy++;
    }
    if (at !== to && g.tall[at]) return false;
  }
  return true;
}

/** Every tile with a clear line from this one. The same few places are asked for again and again while a turn is planned. */
export function view(s: State, from: number): Uint8Array {
  const g = gridOf(s.deck);
  let key = `${from}/`;
  for (const d of s.doors) key += d.open ? '1' : '0';
  const old = g.views.get(key);
  if (old) return old;
  if (g.views.size > 3000) g.views.clear();
  const out = new Uint8Array(g.w * g.h);
  for (const t of g.tiles) if (line(s, from, t)) out[t] = 1;
  g.views.set(key, out);
  return out;
}

/** Next to each other with nothing between. */
export const touching = (s: State, a: number, b: number): boolean => {
  const w = gridOf(s.deck).w;
  return a !== b && Math.abs((a % w) - (b % w)) <= 1 && Math.abs(((a / w) | 0) - ((b / w) | 0)) <= 1 && line(s, a, b);
};

/** Costs are kept in half tiles, so that a step aft during a burn is 1, any other 2, and a step forward 4. */
export interface Paths { cost: Int32Array; from: Int32Array }
export const HALF = 2;

export function paths(s: State, from: number | readonly number[], blocked: Uint8Array, max: number, lockedDoors?: boolean[]): Paths {
  const g = gridOf(s.deck);
  const { w, edge, low, tall } = g;
  const burn = s.order === 'burn';
  const cost = new Int32Array(w * g.h).fill(-1);
  const best = new Int32Array(w * g.h).fill(0x7fffffff);
  const prev = new Int32Array(w * g.h).fill(-1);
  const shut = lockedDoors ?? s.doors.map((_, i) => locked(s, i));
  // Buckets by cost; inside a bucket fewer diagonals win, so that paths look straight.
  const starts = typeof from === 'number' ? [from] : from;
  const buckets: number[][] = [[...starts]];
  for (const t of starts) best[t] = 0;
  const free = (t: number, d: number): boolean => { const e = edge[t * 4 + d]!; return e === OPEN || (e > 0 && !shut[e - 1]); };
  const open = (t: number, d: number): boolean => edge[t * 4 + d] === OPEN;
  for (let c = 0; c < buckets.length && c <= max; c++) {
    const bucket = buckets[c];
    if (!bucket) continue;
    bucket.sort((a, b) => best[a]! - best[b]! || a - b);
    for (const t of bucket) {
      if (cost[t] !== -1) continue;
      cost[t] = c;
      const turns = best[t]! & 1023;
      const tryStep = (to: number, stepX: number, diagonal: number): void => {
        if (low[to] || tall[to] || blocked[to] || cost[to] !== -1) return;
        const step = !burn || stepX === 0 ? 2 : stepX < 0 ? 1 : 4;
        const v = (c + step) * 1024 + turns + diagonal;
        if (v >= best[to]!) return;
        best[to] = v;
        prev[to] = t;
        (buckets[c + step] ??= []).push(to);
      };
      for (let d = 0; d < 4; d++) if (free(t, d)) tryStep(t + DX[d]! + DY[d]! * w, DX[d]!, 0);
      for (const dx of [0, 2]) for (const dy of [1, 3]) {
        if (!open(t, dx) || !open(t, dy)) continue;
        const a = t + DX[dx]!, b = t + DY[dy]! * w;
        if (low[a] || low[b] || !open(a, dy) || !open(b, dx)) continue;
        tryStep(b + DX[dx]!, DX[dx]!, 1);
      }
    }
  }
  return { cost, from: prev };
}

export const stepCost = (s: State, w: number, a: number, b: number): number => {
  const dx = (b % w) - (a % w);
  return s.order !== 'burn' || dx === 0 ? 2 : dx < 0 ? 1 : 4;
};

export function trace(p: Paths, to: number): number[] {
  const out = [to];
  for (let t = p.from[to]!; t !== -1; t = p.from[t]!) out.push(t);
  return out.reverse();
}

/** The door on the edge between two neighbouring tiles, or -1. */
export function doorBetween(g: Grid, a: number, b: number): number {
  for (let d = 0; d < 4; d++) if (a + DX[d]! + DY[d]! * g.w === b) return g.edge[a * 4 + d]! - 1;
  return -1;
}
