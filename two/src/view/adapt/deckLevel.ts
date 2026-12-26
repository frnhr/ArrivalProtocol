import * as THREE from 'three';
import type { HazeSource } from '../../gfx/post';
import type { Kit, Prim } from '../../interior/kit';
import { MATS, MAT_IDS, makeEnv } from '../../interior/kit';
import { LightGrid } from '../../interior/light';
import { PROPS } from '../../interior/map';
import { kitMaterial, makeUniforms, patchForLevel, type Uniforms } from '../../interior/shader';
import type { RoomKind, Tile } from '../../sim/types';
import { STEP, TILE, WALL_H, type Grid } from '../grid';

export type Mode = 'on' | 'failing' | 'off';
/** The interior kit put together on a deck with thin walls: a wall stands on the edge between two tiles, a little inside each. */
export interface DeckLevel {
  group: THREE.Group; uniforms: Uniforms; haze: HazeSource; sun: THREE.DirectionalLight | null; ceiling: THREE.Group;
  light(room: string, m: Mode): void;
  door(id: string, open: boolean, sealed: boolean, snap: boolean): void;
  see(i: number, v: 0 | 1 | 2): void;
  /** Lowers the walls that stand between this view and a deck we know; `dir` null puts them all back. */
  cut(dir: readonly [number, number] | null, known: (x: number, y: number) => boolean, snap: boolean): void;
  setSun(dir: THREE.Vector3): void;
  /** How far a lamp reaches before something stops it. */
  reach(p: THREE.Vector3, d: THREE.Vector3): number;
  dress(m: THREE.MeshStandardMaterial): void;
  update(dt: number): void;
  dispose(): void;
}

const IN = 0.17, T = TILE / 2, SUB = 6;
const WALLS: Record<RoomKind, string[]> = {
  corridor: ['wall_panel', 'wall_pipes', 'wall_panel2', 'wall_pad', 'wall_breaker', 'wall_panel', 'wall_pipes', 'wall_vent'],
  bridge: ['wall_console', 'wall_panel2', 'wall_pad', 'wall_console', 'wall_panel', 'wall_rack'],
  hold: ['wall_panel', 'wall_vent', 'wall_pipes', 'wall_panel2', 'wall_panel', 'wall_lockers'],
  engine: ['wall_pipes', 'wall_breaker', 'wall_pipes', 'wall_vent', 'wall_console', 'wall_pipes'],
  ward: ['wall_pad', 'wall_lockers', 'wall_panel', 'wall_pad', 'wall_console', 'wall_panel2'],
  cabins: ['wall_pad', 'wall_lockers', 'wall_pad', 'wall_panel2', 'wall_panel'],
  galley: ['wall_panel2', 'wall_lockers', 'wall_panel', 'wall_vent', 'wall_pad', 'wall_lockers'],
  airlock: ['wall_lockers', 'wall_panel2', 'wall_pipes', 'wall_lockers'],
  office: ['wall_rack', 'wall_panel2', 'wall_console', 'wall_panel', 'wall_rack', 'wall_vent'],
};
const FLOORS: Record<RoomKind, [string, string, number]> = {
  corridor: ['floor_walk', 'floor_plate', 0.15], bridge: ['floor_deck', 'floor_walk', 0.12], hold: ['floor_plate', 'floor_plate', 0], engine: ['floor_walk', 'floor_plate', 0.3],
  ward: ['floor_deck', 'floor_deck', 0], cabins: ['floor_deck', 'floor_deck', 0], galley: ['floor_deck', 'floor_plate', 0.12], airlock: ['floor_plate', 'floor_walk', 0.3], office: ['floor_deck', 'floor_deck', 0],
};
const TINT: Record<RoomKind, [number, number]> = {
  corridor: [0xa9a594, 0x5d6a64], bridge: [0x8f938e, 0x4a5253], hold: [0x8b8f7c, 0x6b6550], engine: [0x99927c, 0x55625c], ward: [0xbdbcb2, 0x77858a],
  cabins: [0xb3a68e, 0x7a6a58], galley: [0xaaa793, 0x6d6f5e], airlock: [0xa8a598, 0x8a5a30], office: [0x9a9b98, 0x4b5052],
};
const CHAR: Record<string, string> = {
  crates: 'c', pallet: 'p', console: 'k', machine: 'm', bed: 'b', cryo: 'y', tank_h: 'T', table: 'q', generator: 'g', compressor: 'o', cart: 'x', barrier: '|', barrel: 'B',
  crates_tall: 'C', tank: 't', server: 's', net: 'n', cabinet: 'u', cabinet_wide: 'U', rack: 'w', reactor: 'R', engine: 'E', seat: 'h', debris_a: 'a', debris_b: ',', hang: 'H',
};
const STATUS = { open: 0x4f9a62, closed: 0xd88a2a, sealed: 0xd8301c };
const UP = new THREE.Vector3(0, 1, 0);

interface Bit { prims: Prim[]; m: THREE.Matrix4; room: number; flag: number; cell: [number, number]; cut: [number, number]; tint?: [number, number]; par?: number; shade?: number }
const at = (p: THREE.Vector3, yaw: number, s = 1, deep = s): THREE.Matrix4 => new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromAxisAngle(UP, yaw), new THREE.Vector3(s, s, deep));
const quad = (mat: string, p: number[][], n: number[]): Prim => ({ mat, pos: Float32Array.from(p.flat()), nrm: Float32Array.from([...n, ...n, ...n, ...n]), uv: Float32Array.from(p.flatMap((a) => (Math.abs(n[1]!) > 0.5 ? [a[0]!, a[2]!] : [a[0]! + a[2]!, a[1]!]))), col: Float32Array.from([1, 0, 1, 0, 1, 0, 1, 0]), idx: Uint32Array.from([0, 1, 2, 0, 2, 3]) });

function merge(list: Bit[], want: (mat: string) => boolean): THREE.BufferGeometry | null {
  let nv = 0, ni = 0;
  for (const i of list) for (const p of i.prims) if (want(p.mat)) { nv += p.pos.length / 3; ni += p.idx.length; }
  if (!nv) return null;
  const P = new Float32Array(nv * 3), N = new Int8Array(nv * 4), U = new Float32Array(nv * 2), A = new Uint8Array(nv * 4), B = new Uint8Array(nv * 4), C = new Uint8Array(nv * 4), I = new Uint32Array(ni);
  const c = new THREE.Color(), pos = new THREE.Vector3(), nor = new THREE.Vector3(), nm = new THREE.Matrix3();
  let v = 0, k = 0;
  for (const it of list) {
    nm.getNormalMatrix(it.m);
    const e = it.m.elements, shade = it.shade ?? 1;
    for (const p of it.prims) {
      if (!want(p.mat)) continue;
      const M = MATS[p.mat];
      if (!M) throw new Error(`material ${p.mat}`);
      const s = M[1] ? 1 / M[1] : 1, n = p.pos.length / 3, id = MAT_IDS[p.mat]!, slide = M[1] ? (e[12]! * 0.37 + e[14]! * 0.21) % 1 : 0;
      c.setHex(it.tint && p.mat === 'paintA' ? it.tint[0] : it.tint && p.mat === 'paintB' ? it.tint[1] : M[2]);
      for (let i = 0; i < n; i++) {
        const q = v + i;
        pos.fromArray(p.pos, i * 3).applyMatrix4(it.m).toArray(P, q * 3);
        nor.fromArray(p.nrm, i * 3).applyMatrix3(nm).normalize();
        N[q * 4] = nor.x * 127; N[q * 4 + 1] = nor.y * 127; N[q * 4 + 2] = nor.z * 127;
        U[q * 2] = p.uv[i * 2]! * s + slide; U[q * 2 + 1] = p.uv[i * 2 + 1]! * s + slide;
        A[q * 4] = p.col[i * 2]! * 255; A[q * 4 + 1] = (it.par ?? p.col[i * 2 + 1]!) * 255; A[q * 4 + 2] = it.room; A[q * 4 + 3] = it.flag;
        B[q * 4] = Math.min(255, c.r * 255 * shade); B[q * 4 + 1] = Math.min(255, c.g * 255 * shade); B[q * 4 + 2] = Math.min(255, c.b * 255 * shade); B[q * 4 + 3] = id;
        C[q * 4] = it.cell[0]; C[q * 4 + 1] = it.cell[1]; C[q * 4 + 2] = it.cut[0]; C[q * 4 + 3] = it.cut[1];
      }
      for (let i = 0; i < p.idx.length; i++) I[k++] = p.idx[i]! + v;
      v += n;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 4, true)); g.setAttribute('aUv', new THREE.BufferAttribute(U, 2));
  g.setAttribute('aA', new THREE.BufferAttribute(A, 4)); g.setAttribute('aB', new THREE.BufferAttribute(B, 4, true)); g.setAttribute('aC', new THREE.BufferAttribute(C, 4));
  g.setIndex(new THREE.BufferAttribute(I, 1)); g.computeBoundingSphere();
  return g;
}

export function buildDeck(g: Grid, kit: Kit, renderer: THREE.WebGLRenderer, seed0: number): DeckLevel {
  const { w, h, deck } = g, group = new THREE.Group();
  group.name = deck.ship;
  kit.env ??= makeEnv(renderer);
  let seed = seed0 * 9301 + 7;
  const rnd = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const piece = (n: string): Prim[] => { const p = kit.pieces.get(n); if (!p) throw new Error(`kit piece ${n}`); return p; };
  const u = makeUniforms(kit), grid = new LightGrid(w, h, TILE);
  u['uWorld']!.value.set(1 / (w * TILE), 1 / (h * TILE), w, h); u['uIrr']!.value = grid.irr; u['uDir']!.value = grid.dir;
  const visD = new Uint8Array(w * h * 4), visT = new THREE.DataTexture(visD, w, h, THREE.RGBAFormat);
  visT.minFilter = visT.magFilter = THREE.LinearFilter; u['uVis']!.value = visT; visT.needsUpdate = true;
  // Heights at which walls are cut: rows 0..h-1 by tile (door leaves), below them one entry for each tile edge.
  const cw = 2 * w + 2, ch = 2 * h + 2, FULL = WALL_H + 0.3, cutD = new Float32Array(cw * ch).fill(FULL), cutTo = new Float32Array(cw * ch).fill(FULL), cutT = new THREE.DataTexture(cutD, cw, ch, THREE.RedFormat, THREE.FloatType);
  u['uCut']!.value = cutT; cutT.needsUpdate = true;
  /** The edge on side `s` of a tile, the same entry from both sides. */
  const edge = (x: number, y: number, s: number): [number, number] => s === 0 ? [(x + 1) * 2, y + h] : s === 2 ? [x * 2, y + h] : s === 1 ? [x * 2 + 1, y + 1 + h] : [x * 2 + 1, y + h];

  const CH = 8, chunks = new Map<number, Bit[]>(), ceils = new Map<number, Bit[]>(), floors = new Map<number, Bit[]>();
  const put = (m: Map<number, Bit[]>, x: number, y: number, i: Bit): void => { const k = Math.floor(x / CH) + 100 * Math.floor(y / CH), a = m.get(k); if (a) a.push(i); else m.set(k, [i]); };
  const R = deck.rooms.map((r) => ({ def: r, tiles: g.roomTiles(r.id), mode: 'off' as Mode, a: grid.addGroup(0xe6f0ea, 0), b: grid.addGroup(0xe6f0ea, 0), em: grid.addGroup(0xff9258, 0), scr: grid.addGroup(0xb9d2c6, 0), core: grid.addGroup(0x9cc4ff, 1), flick: 1, next: 0, t: rnd() * 10 }));
  const roomOf = new Map(R.map((r, i) => [r.def.id, i]));
  const screen = (room: number, p: THREE.Vector3, n: THREE.Vector3, power: number): void => grid.addFixture({ group: R[room]!.scr, pts: [p], power, radius: 3.4, down: false, dir: n });
  const windows: HazeSource['windows'] = [], fill = (x: number, y: number, s: number, i0: number, i1: number, v: number): void => {
    for (let i = i0; i < i1; i++) {
      const tx = s === 0 ? SUB - 1 : s === 2 ? 0 : i, ty = s === 1 ? SUB - 1 : s === 3 ? 0 : i, X = x * SUB + tx, Y = y * SUB + ty;
      if (X >= 0 && Y >= 0 && X < grid.w && Y < grid.h) grid.height[Y * grid.w + X] = v;
    }
  };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (!g.inside(x, y)) grid.fillTile(x, y, WALL_H);

  // -- shell
  const turn = R.map(() => Math.floor(rnd() * 5));
  const blocked = new Set<string>();
  for (const p of deck.props) if (p.blocks !== 'none') for (let y = 0; y < (p.size?.[1] ?? 1); y++) for (let x = 0; x < (p.size?.[0] ?? 1); x++) blocked.add(`${p.at[0] + x},${p.at[1] + y}`);
  R.forEach((room, ri) => {
    const kind = room.def.kind, tint = TINT[kind], xs = room.tiles.map((t) => t[0]), ys = room.tiles.map((t) => t[1]), x0 = Math.min(...xs), y0 = Math.min(...ys), wx = Math.max(...xs) - x0 + 1, wy = Math.max(...ys) - y0 + 1, along = wx >= wy;
    for (const [x, y] of room.tiles) {
      const c = g.pos([x, y]), cell: [number, number] = [x, y];
      const F = FLOORS[kind], fy = along ? Math.PI / 2 : 0;
      put(floors, x, y, { prims: piece(rnd() < F[2] ? F[1] : F[0]), m: at(c, fy), room: ri, flag: 0, cell, cut: cell, tint, shade: 0.8 + rnd() * 0.28 });
      const rx = x - x0, ry = y - y0, sx = along ? 3 : 2, sy = along ? 2 : 3, ox = Math.min(1, (wx - 1) >> 1), oy = Math.min(1, (wy - 1) >> 1);
      const tube = rx % sx === ox % sx && ry % (wy <= 2 && along ? 9 : sy + 1) === oy, par = room.tiles.length > 14 && rnd() < 0.2 ? 0.5 : (Math.floor(rx / sx) + Math.floor(ry / sy)) & 1;
      put(ceils, x, y, { prims: piece(tube ? 'ceil_light' : (along ? ry : rx) % 3 === 1 ? 'ceil_duct' : 'ceil_pipes'), m: at(c.clone().setY(WALL_H), along ? 0 : Math.PI / 2), room: ri, flag: 0, cell, cut: cell, tint, ...(tube ? { par } : {}) });
      if (tube && par !== 0.5) grid.addFixture({ group: par ? room.b : room.a, pts: [-1, 0, 1].map((s) => new THREE.Vector3(c.x + (along ? 0.5 * s : 0), 2.6, c.z + (along ? 0 : 0.5 * s))), power: 13, radius: 7.5, down: true });
      STEP.forEach(([dx, dy], s) => {
        if (!g.wallBetween(x, y, x + dx, y + dy)) return;
        const n = new THREE.Vector3(-dx, 0, -dy), yaw = Math.atan2(n.x, n.z), face = c.clone().add(new THREE.Vector3(dx * (T - IN), 0, dy * (T - IN))), e = edge(x, y, s);
        const door = g.doorBetween(x, y, x + dx, y + dy);
        if (door) {
          // One dim red battery lamp beside each door, on both sides; it is all there is when the lights are gone.
          const p = face.clone().add(new THREE.Vector3(dy * 0.0, 2.36, 0));
          put(chunks, x, y, { prims: piece('beacon'), m: at(p.addScaledVector(n, 0.24), yaw, 0.7), room: ri, flag: 1, cell, cut: e });
          grid.addFixture({ group: room.em, pts: [p.clone().addScaledVector(n, 0.2)], power: 1.5, radius: 5, down: false });
          return;
        }
        fill(x, y, s, 0, SUB, WALL_H);
        const win = deck.windows.some((q) => q.at[0] === x && q.at[1] === y && q.side === s), list = WALLS[kind], i = turn[ri]!++;
        const tall = blocked.has(`${x},${y}`), name = win ? 'wall_window' : list[(i + (rnd() < 0.25 ? 1 : 0)) % list.length]!;
        const base: Bit = { prims: piece(name), m: at(face, yaw), room: ri, flag: 1, cell, cut: e, tint, shade: 0.88 + rnd() * 0.2 };
        put(chunks, x, y, base);
        if (name === 'wall_console') screen(ri, face.clone().addScaledVector(n, 0.1).setY(1.5), n, 0.42);
        if (name === 'wall_rack') screen(ri, face.clone().addScaledVector(n, 0.1).setY(1.2), n, 0.1);
        if (!win && !tall && i % 7 === 3) put(chunks, x, y, { ...base, prims: piece('ph_korean_fire_extinguisher_01'), m: at(face.clone().addScaledVector(n, 0.17).add(new THREE.Vector3(dy * 0.55, 0, -dx * 0.55)), yaw) });
        if (win) {
          const q = (a: number, b: number, lo: number, hi: number): Prim => quad('cap', [[a, lo, -0.36], [b, lo, -0.36], [b, hi, -0.36], [a, hi, -0.36]], [0, 0, 1]);
          put(chunks, x, y, { ...base, prims: [q(-T, T, -0.05, 0.97), q(-T, T, 1.87, WALL_H), q(-T, -0.51, 0.9, 1.9), q(0.51, T, 0.9, 1.9)] });
          windows.push({ pos: face.clone().setY(1.42).addScaledVector(n, -0.34), n });
        }
        // The black section along the top of the wall, at whatever height it is cut.
        const outer = !g.inside(x + dx, y + dy);
        if (outer || s < 2) put(chunks, x, y, { prims: [quad('cap', [[-T - IN, 0, IN * 0.9], [T + IN, 0, IN * 0.9], [T + IN, 0, outer ? -0.36 : -IN * 0.9], [-T - IN, 0, outer ? -0.36 : -IN * 0.9]], [0, 1, 0])], m: at(c.clone().add(new THREE.Vector3(dx * T, 0, dy * T)), yaw), room: ri, flag: 2, cell, cut: e });
      });
    }
  });
  // -- doors
  const doorAt = deck.doors.map((d) => { const along = d.a[0] !== d.b[0]; return { d, along, yaw: along ? Math.PI / 2 : 0, pos: g.doorPos(d.id)!, side: along ? (d.b[0] > d.a[0] ? 0 : 2) : d.b[1] > d.a[1] ? 1 : 3, cell: [Math.max(d.a[0], d.b[0]), Math.max(d.a[1], d.b[1])] as [number, number], k: 0, to: 0, state: 'closed' as keyof typeof STATUS }; });
  for (const q of doorAt) for (const [t, k] of [[q.d.a, 1], [q.d.b, 0]] as const) {
    const ri = roomOf.get(g.roomId(t) ?? '') ?? 0, half = piece('door_frame');
    if (k) put(chunks, t[0], t[1], { prims: half, m: at(q.pos, q.yaw, 1, 0.3), room: ri, flag: 1, cell: [t[0], t[1]], cut: edge(q.d.a[0], q.d.a[1], q.side), tint: TINT[deck.rooms[ri]!.kind] });
    put(chunks, t[0], t[1], { prims: [quad('cap', [[-T - IN, 0, 0.3], [T + IN, 0, 0.3], [T + IN, 0, 0], [-T - IN, 0, 0]], [0, 1, 0])], m: at(q.pos, q.yaw + (k === (q.side === 0 || q.side === 1 ? 1 : 0) ? Math.PI : 0)), room: ri, flag: 2, cell: [t[0], t[1]], cut: edge(q.d.a[0], q.d.a[1], q.side) });
  }
  const doorHeights = (q: (typeof doorAt)[number], open: boolean): void => {
    for (const [t, s] of [[q.d.a, q.side], [q.d.b, (q.side + 2) % 4]] as const) { fill(t[0], t[1], s, 0, SUB, WALL_H); fill(t[0], t[1], s, 1, SUB - 1, open ? 0 : 2.2); }
  };
  // -- furniture
  for (const p of deck.props) {
    const char = CHAR[p.kind], pd = char ? PROPS[char] : undefined, ri = roomOf.get(g.roomId(p.at) ?? '');
    if (!pd || ri === undefined) continue;
    const [sx, sy] = p.size ?? [1, 1], cell: [number, number] = [p.at[0], p.at[1]], tint = TINT[deck.rooms[ri]!.kind], big = sx * sy > 1;
    const c = new THREE.Vector3((p.at[0] + sx / 2) * TILE, pd.y ?? 0, (p.at[1] + sy / 2) * TILE), [dx, dy] = STEP[p.turn]!;
    const yaw = big ? 0 : Math.atan2(dx, dy) + ((rnd() - 0.5) * 2 * (pd.jitter ?? 0) * Math.PI) / 180, fwd = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
    // Room for the thickness of the wall behind it.
    if (!big) STEP.forEach(([ex, ey]) => { if (g.wallBetween(p.at[0], p.at[1], p.at[0] + ex, p.at[1] + ey)) { c.x -= ex * 0.1; c.z -= ey * 0.1; } });
    const bit: Bit = { prims: piece(pd.piece), m: at(c, yaw + ((pd.turn ?? 0) * Math.PI) / 180, (pd.scale ?? 1) * (big ? 1 : 0.94)), room: ri, flag: 0, cell, cut: cell, tint };
    put(chunks, cell[0], cell[1], bit);
    for (const x of pd.extra ?? []) put(chunks, cell[0], cell[1], { ...bit, prims: piece(x.piece), m: at(c, yaw).multiply(at(new THREE.Vector3(...x.at), ((x.turn ?? 0) * Math.PI) / 180, x.scale ?? 1)) });
    const lit = { console: [1.2, 0.6], cryo: [0.95, 0.22], bed: [1.4, 0.2], server: [1.2, 0.13] }[pd.piece];
    if (lit) screen(ri, c.clone().addScaledVector(fwd, pd.piece === 'server' ? 0.6 : 0).setY(lit[0]!), fwd, lit[1]!);
    if (char === 'R') for (let a = 0; a < 6; a++) grid.addFixture({ group: R[ri]!.core, pts: [new THREE.Vector3(c.x + Math.cos(a * 1.047) * 1.75, 1.5, c.z + Math.sin(a * 1.047) * 1.75)], power: 0.22, radius: 4.5, down: false });
  }
  // -- everything that stands on the deck shades the traced light
  const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] as const;
  for (const L of chunks.values()) for (const i of L) {
    if (i.flag !== 0) continue;
    for (const p of i.prims) {
      if (p.mat === 'decal' || p.mat === 'strap') continue;
      for (let k = 0; k < p.idx.length; k += 3) {
        v.forEach((q, j) => q.fromArray(p.pos, p.idx[k + j]! * 3).applyMatrix4(i.m));
        if (Math.max(v[0].y, v[1].y, v[2].y) < 0.12) continue;
        const n = Math.min(6, Math.ceil(Math.max(v[0].distanceTo(v[1]), v[0].distanceTo(v[2])) / 0.2));
        for (let a = 0; a <= n; a++) for (let b = 0; b <= n - a; b++) {
          const s = a / n, t = b / n, o = 1 - s - t, y = v[0].y * o + v[1].y * s + v[2].y * t;
          if (y < 2.35) grid.splat(v[0].x * o + v[1].x * s + v[2].x * t, v[0].z * o + v[1].z * s + v[2].z * t, y);
        }
      }
    }
  }
  for (const q of doorAt) doorHeights(q, false);
  // -- sun
  const sunDir = new THREE.Vector3(0, -1, 0);
  let sun: THREE.DirectionalLight | null = null;
  if (windows.length) {
    sun = new THREE.DirectionalLight(0xfff1e0, 15);
    sun.castShadow = true;
    const s = sun.shadow, r = Math.hypot(w, h) * TILE / 2 + 1;
    s.mapSize.set(2048, 2048); s.camera.left = s.camera.bottom = -r; s.camera.right = s.camera.top = r; s.camera.near = 1; s.camera.far = 90;
    s.bias = -0.0006; s.normalBias = 0.03; s.radius = 2; s.autoUpdate = false; s.needsUpdate = true;
    sun.target.position.set(w * TILE / 2, 0, h * TILE / 2);
    group.add(sun, sun.target);
    const roof = new THREE.Mesh(new THREE.PlaneGeometry(w * TILE + 4, h * TILE + 4).rotateX(-Math.PI / 2).translate(w * TILE / 2, WALL_H + 0.12, h * TILE / 2), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide }));
    roof.castShadow = true; roof.renderOrder = -5; group.add(roof);
  }
  grid.bakeContact(); grid.bake();

  // -- meshes
  const solid = (m: string): boolean => m !== 'decal' && m !== 'glass', mat = kitMaterial(u, kit.env), dec = kitMaterial(u, kit.env, true), ceiling = new THREE.Group(), geos: THREE.BufferGeometry[] = [];
  ceiling.visible = false; group.add(ceiling);
  for (const [src, dst, cast] of [[chunks, group, true], [floors, group, false], [ceils, ceiling, false]] as const) for (const L of src.values()) {
    const a = merge(L, solid);
    if (a) { const m = new THREE.Mesh(a, mat); m.castShadow = cast; m.receiveShadow = true; m.matrixAutoUpdate = false; dst.add(m); geos.push(a); }
    const d = src === ceils ? null : merge(L, (m) => m === 'decal');
    if (d) { const m = new THREE.Mesh(d, dec); m.receiveShadow = true; m.renderOrder = 1; dst.add(m); geos.push(d); }
  }
  const many = (prims: Prim[], n: number, flag: number, cast: boolean): THREE.InstancedMesh => {
    const a = merge([{ prims, m: new THREE.Matrix4(), room: 0, flag, cell: [0, 0], cut: [0, 0] }], solid)!, m = new THREE.InstancedMesh(a, mat, n);
    m.castShadow = cast; m.receiveShadow = true; m.frustumCulled = false; geos.push(a); group.add(m);
    return m;
  };
  const nd = Math.max(1, doorAt.length), leaves = many(piece('door_leaf'), nd * 2, 4, true), box = new THREE.BoxGeometry(0.09, 0.028, 0.02);
  const status = many([{ mat: 'status', pos: box.getAttribute('position').array as Float32Array, nrm: box.getAttribute('normal').array as Float32Array, uv: box.getAttribute('uv').array as Float32Array, col: new Float32Array(48).fill(1), idx: Uint32Array.from(box.index!.array) }], nd * 2, 4, false);
  box.dispose();
  const col = new THREE.Color();
  const writeDoor = (i: number): void => {
    const q = doorAt[i]!, e = q.k * q.k * (3 - 2 * q.k) * 0.5, p = q.pos.clone().add(new THREE.Vector3(0.01, 0, 0.01));
    for (const k of [0, 1]) {
      leaves.setMatrixAt(i * 2 + k, at(p, q.yaw).multiply(at(new THREE.Vector3(k ? e : -e, 0, 0), k ? Math.PI : 0)));
      status.setMatrixAt(i * 2 + k, at(p, q.yaw + k * Math.PI).multiply(at(new THREE.Vector3(0.66, 1.41, 0.285), 0)));
      status.setColorAt(i * 2 + k, col.setHex(STATUS[q.state]));
    }
    leaves.instanceMatrix.needsUpdate = status.instanceMatrix.needsUpdate = true;
    if (status.instanceColor) status.instanceColor.needsUpdate = true;
  };
  doorAt.forEach((_, i) => writeDoor(i));
  const all = R.flatMap((r) => r.tiles);
  const drift = ['float_a', 'float_b', 'float_c'].map((n) => ({ m: many(piece(n), 9, 0, true), s: Array.from({ length: 9 }, () => { const t: Tile = all[Math.floor(rnd() * all.length)]!; return { p: g.pos(t).add(new THREE.Vector3((rnd() - 0.5) * 0.9, 0.5 + rnd() * 1.6, (rnd() - 0.5) * 0.9)), a: new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize(), w: 0.05 + rnd() * 0.2, f: rnd() * 6 }; }) }));

  const visNow = new Float32Array(w * h), visTo = new Float32Array(w * h);
  let time = 0, visMoves = false, cutMoves = false, cutOn = 0, cutGoal = 0;
  const haze: HazeSource = { lamps: [], windows, sunDir, sunColor: new THREE.Color(0xfff1e0).multiplyScalar(9), irr: grid.irr, vis: visT, size: new THREE.Vector4(1 / (w * TILE), 1 / (h * TILE), WALL_H, 0), density: 0.02 };
  const q0 = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), m4 = new THREE.Matrix4(), p0 = new THREE.Vector3();
  const lvl: DeckLevel = {
    group, uniforms: u, haze, sun, ceiling,
    light(id, m) { const r = R[roomOf.get(id) ?? -1]; if (r) r.mode = m; },
    door(id, open, sealed, snap) {
      const i = doorAt.findIndex((q) => q.d.id === id), q = doorAt[i];
      if (!q) return;
      q.state = open ? 'open' : sealed ? 'sealed' : 'closed';
      const was = q.to;
      q.to = open ? 1 : 0;
      if (snap) q.k = q.to;
      if (was !== q.to) { doorHeights(q, open); grid.rebake((f) => f.pts[0]!.distanceTo(q.pos) < f.radius); }
      writeDoor(i);
    },
    see(i, val) { const t = val === 2 ? 1 : val === 1 ? 0.55 : 0; if (visTo[i] !== t) { visTo[i] = t; visMoves = true; } },
    cut(dir, known, snap) {
      cutGoal = dir ? 1 : 0;
      if (dir) {
        cutTo.fill(FULL);
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) STEP.forEach(([dx, dy], s) => {
          // A wall hides what lies beyond it when we look across it from this tile's side.
          if (dx * dir[0] + dy * dir[1] < 0.5) return;
          const nx = x + dx, ny = y + dy;
          if (!g.wallBetween(x, y, nx, ny) || !known(nx, ny)) return;
          const near = g.inside(x, y) && known(x, y), e = edge(x, y, s), top = near ? 1.02 : 0.34;
          cutTo[e[1] * cw + e[0]] = top;
          const door = g.doorBetween(x, y, nx, ny), q = door ? doorAt.find((o) => o.d.id === door) : undefined;
          if (q) cutTo[q.cell[1] * cw + q.cell[0]] = top;
        });
        // Walls on the near rim of the picture, which no tile of the map stands in front of.
        for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) STEP.forEach(([dx, dy], s) => { if (dx * dir[0] + dy * dir[1] < -0.5 && g.inside(x, y) && known(x, y) && !g.inside(x + dx, y + dy)) { const e = edge(x, y, s); cutTo[e[1] * cw + e[0]] = 0.34; } });
      }
      cutMoves = true;
      if (snap) { cutD.set(cutTo); cutOn = cutGoal; u['uCutOn']!.value = cutOn; cutT.needsUpdate = true; }
    },
    setSun(d) { sunDir.copy(d).normalize(); if (sun) { sun.position.copy(sun.target.position).addScaledVector(sunDir, -45); sun.shadow.needsUpdate = true; } },
    reach(p, d) {
      for (let t = 0.2; t < 12; t += 0.12) {
        const x = p.x + d.x * t, y = p.y + d.y * t, z = p.z + d.z * t, i = Math.floor(x / TILE * SUB), j = Math.floor(z / TILE * SUB);
        if (y < 0.02 || y > WALL_H || i < 0 || j < 0 || i >= grid.w || j >= grid.h || grid.height[j * grid.w + i]! > y) return t;
      }
      return 12;
    },
    dress(m) { patchForLevel(m, u, kit.env); },
    update(dt) {
      time += dt; u['uTime']!.value = time;
      R.forEach((r, i) => {
        if ((r.next -= dt) < 0) { r.flick = r.flick > 0.5 && Math.random() < 0.6 ? 0.04 + Math.random() * 0.2 : 0.75 + Math.random() * 0.25; r.next = r.flick < 0.5 ? 0.04 + Math.random() * 0.12 : Math.random() < 0.3 ? 1 + Math.random() * 3 : 0.05 + Math.random() * 0.25; }
        const on = r.mode === 'on' ? 1 : 0, a = on || (r.mode === 'failing' ? r.flick * 0.8 : 0), em = on ? 0 : 0.85 + 0.1 * Math.sin(time * 1.3 + r.t), pw = on ? 1 : 0.32;
        grid.setGain(r.a, a); grid.setGain(r.b, on); grid.setGain(r.em, em); grid.setGain(r.scr, on ? 1 : 0.4);
        (u['uRoom']!.value as THREE.Vector4[])[i]!.set(a, em * 0.5, pw, on);
      });
      grid.update();
      doorAt.forEach((q, i) => { if (q.k !== q.to) { q.k = q.to > q.k ? Math.min(q.to, q.k + dt / 0.7) : Math.max(q.to, q.k - dt / 0.6); writeDoor(i); } });
      if (visMoves) { visMoves = false; for (let i = 0; i < visNow.length; i++) { const d = visTo[i]! - visNow[i]!; if (Math.abs(d) > 0.004) { visNow[i]! += d * Math.min(1, dt * 6); visMoves = true; } else visNow[i] = visTo[i]!; visD[i * 4] = visNow[i]! * 255; } visT.needsUpdate = true; }
      if (cutMoves) {
        cutMoves = false;
        cutOn += (cutGoal - cutOn) * Math.min(1, dt * 7); if (Math.abs(cutGoal - cutOn) < 0.01) cutOn = cutGoal; else cutMoves = true;
        u['uCutOn']!.value = cutOn;
        for (let i = 0; i < cutD.length; i++) { const d = cutTo[i]! - cutD[i]!; if (Math.abs(d) > 0.005) { cutD[i]! += d * Math.min(1, dt * 7); cutMoves = true; } else cutD[i] = cutTo[i]!; }
        cutT.needsUpdate = true;
      }
      for (const f of drift) { f.s.forEach((s, i) => { p0.copy(s.p); p0.y += Math.sin(time * 0.11 + s.f) * 0.12; p0.x += Math.sin(time * 0.07 + s.f * 2) * 0.1; q0.setFromAxisAngle(s.a, time * s.w + s.f); f.m.setMatrixAt(i, m4.compose(p0, q0, one)); }); f.m.instanceMatrix.needsUpdate = true; }
    },
    dispose() { for (const o of geos) o.dispose(); mat.dispose(); dec.dispose(); grid.dispose(); visT.dispose(); cutT.dispose(); sun?.dispose(); group.removeFromParent(); },
  };
  return lvl;
}
