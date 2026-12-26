import * as THREE from 'three';
import { MATS, MAT_IDS, makeEnv, type Kit, type Prim } from './kit';
import { LightGrid } from './light';
import { PROPS, parseMap, type DoorState, type Facing, type LevelMap, type LightMode, type ParsedMap, type RoomKind, type Tile, type Visibility } from './map';
import { kitMaterial, makeUniforms, patchForLevel, type Uniforms } from './shader';
import type { HazeSource } from '../gfx/post';

export const TILE = 1.5, WALL_H = 2.7;
export interface HelmetLamp { light: THREE.SpotLight; setPose(pos: THREE.Vector3, dir: THREE.Vector3): void; setOn(on: boolean): void; dispose(): void }
export interface Level {
  group: THREE.Group; map: ParsedMap; uniforms: Uniforms; haze: HazeSource; stats: { triangles: number; meshes: number };
  tileToWorld(x: number, y: number, out?: THREE.Vector3): THREE.Vector3; worldToTile(p: THREE.Vector3): Tile | null; pick(ray: THREE.Ray): Tile | null;
  setRoomLight(room: string, mode: LightMode): void; setDoor(id: number, state: DoorState, animate?: boolean): void; doorAt(x: number, y: number): number;
  setVisibility(tile: { x: number; y: number } | 'all', v: Visibility): void;
  /** 'tactical' lowers walls that hide deck from this view direction and removes ceilings; 'close' restores the full interior */
  setCamera(mode: 'tactical' | 'close', viewDir: THREE.Vector3, snap?: boolean): void;
  addLamp(): HelmetLamp; setSun(dir: THREE.Vector3): void; patchMaterial(m: THREE.MeshStandardMaterial): void; lightAt(p: THREE.Vector3): number;
  update(dt: number): void; dispose(): void;
}
export interface LevelOptions { shadowSize?: number; maxLamps?: number }

const WALLS: Record<RoomKind, string[]> = {
  corridor: ['wall_panel', 'wall_pipes', 'wall_panel2', 'wall_pad', 'wall_breaker', 'wall_panel', 'wall_pipes', 'wall_vent'], bridge: ['wall_console', 'wall_panel2', 'wall_pad', 'wall_console', 'wall_panel', 'wall_rack'],
  hold: ['wall_panel', 'wall_vent', 'wall_pipes', 'wall_panel2', 'wall_panel', 'wall_lockers'], engine: ['wall_pipes', 'wall_breaker', 'wall_pipes', 'wall_vent', 'wall_console', 'wall_pipes'],
  med: ['wall_pad', 'wall_lockers', 'wall_panel', 'wall_pad', 'wall_console', 'wall_panel2'], computer: ['wall_rack', 'wall_rack', 'wall_breaker', 'wall_vent', 'wall_rack', 'wall_panel2'],
  quarters: ['wall_pad', 'wall_lockers', 'wall_pad', 'wall_panel2', 'wall_panel'], workshop: ['wall_panel2', 'wall_lockers', 'wall_breaker', 'wall_pipes', 'wall_vent', 'wall_panel'], airlock: ['wall_lockers', 'wall_panel2', 'wall_pipes', 'wall_lockers'],
};
const FLOORS: Record<RoomKind, [string, string, number]> = { corridor: ['floor_walk', 'floor_plate', 0.15], bridge: ['floor_deck', 'floor_walk', 0.12], hold: ['floor_plate', 'floor_plate', 0], engine: ['floor_walk', 'floor_plate', 0.3], med: ['floor_deck', 'floor_deck', 0], computer: ['floor_walk', 'floor_walk', 0], quarters: ['floor_deck', 'floor_deck', 0], workshop: ['floor_plate', 'floor_deck', 0.2], airlock: ['floor_plate', 'floor_walk', 0.3] };
/** paint per room: [A, B] multiplies the neutral paint of the kit */
const TINT: Record<RoomKind, [number, number]> = { corridor: [0xa9a594, 0x5d6a64], bridge: [0x8f938e, 0x4a5253], hold: [0x8b8f7c, 0x6b6550], engine: [0x99927c, 0x55625c], med: [0xbdbcb2, 0x77858a], computer: [0x9a9b98, 0x4b5052], quarters: [0xb3a68e, 0x7a6a58], workshop: [0x8a8f80, 0x6a5f49], airlock: [0xa8a598, 0x8a5a30] };
const STATUS: Record<DoorState, number> = { open: 0x4f9a62, closed: 0xd88a2a, sealed: 0xd8301c };
interface Inst { prims: Prim[]; m: THREE.Matrix4; room: number; flag: number; vis: [number, number]; cut: [number, number]; shade?: number; tint?: [number, number] | undefined; par?: number }
const YUP = new THREE.Vector3(0, 1, 0);

function merge(list: Inst[], want: (mat: string) => boolean): THREE.BufferGeometry | null {
  let nv = 0, ni = 0; for (const i of list) for (const p of i.prims) if (want(p.mat)) { nv += p.pos.length / 3; ni += p.idx.length; } if (!nv) return null;
  const P = new Float32Array(nv * 3), N = new Int8Array(nv * 4), U = new Float32Array(nv * 2), A = new Uint8Array(nv * 4), B = new Uint8Array(nv * 4), C = new Uint8Array(nv * 4), I = new Uint32Array(ni); let v = 0, k = 0; const c = new THREE.Color(), c2 = new THREE.Color();
  for (const it of list) {
    const e = it.m.elements, sc = 1 / Math.hypot(e[0]!, e[1]!, e[2]!);
    for (const p of it.prims) {
      if (!want(p.mat)) continue; const M = MATS[p.mat]; if (!M) throw new Error('material ' + p.mat); const s = M[1] ? 1 / M[1] : 1, n = p.pos.length / 3, id = MAT_IDS[p.mat]!;
      c.setHex(M[2]); if (it.tint && p.mat === 'paintA') c.setHex(it.tint[0]); if (it.tint && p.mat === 'paintB') c.setHex(it.tint[1]); c2.copy(c).multiplyScalar(it.shade ?? 1); const uo = M[1] ? (it.m.elements[12]! * 0.37 + it.m.elements[14]! * 0.21) % 1 : 0;
      for (let i = 0; i < n; i++) {
        const x = p.pos[i * 3]!, y = p.pos[i * 3 + 1]!, z = p.pos[i * 3 + 2]!, a = p.nrm[i * 3]!, b = p.nrm[i * 3 + 1]!, d = p.nrm[i * 3 + 2]!, q = v + i;
        P[q * 3] = e[0]! * x + e[4]! * y + e[8]! * z + e[12]!; P[q * 3 + 1] = e[1]! * x + e[5]! * y + e[9]! * z + e[13]!; P[q * 3 + 2] = e[2]! * x + e[6]! * y + e[10]! * z + e[14]!;
        N[q * 4] = (e[0]! * a + e[4]! * b + e[8]! * d) * sc * 127; N[q * 4 + 1] = (e[1]! * a + e[5]! * b + e[9]! * d) * sc * 127; N[q * 4 + 2] = (e[2]! * a + e[6]! * b + e[10]! * d) * sc * 127;
        U[q * 2] = p.uv[i * 2]! * s + uo; U[q * 2 + 1] = p.uv[i * 2 + 1]! * s + uo; A[q * 4] = p.col[i * 2]! * 255; A[q * 4 + 1] = (it.par !== undefined ? it.par : p.col[i * 2 + 1]!) * 255; A[q * 4 + 2] = it.room; A[q * 4 + 3] = it.flag;
        B[q * 4] = c2.r * 255; B[q * 4 + 1] = c2.g * 255; B[q * 4 + 2] = c2.b * 255; B[q * 4 + 3] = id; C[q * 4] = it.vis[0]; C[q * 4 + 1] = it.vis[1]; C[q * 4 + 2] = it.cut[0]; C[q * 4 + 3] = it.cut[1];
      }
      for (let i = 0; i < p.idx.length; i++) I[k++] = p.idx[i]! + v; v += n;
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 4, true)); g.setAttribute('aUv', new THREE.BufferAttribute(U, 2));
  g.setAttribute('aA', new THREE.BufferAttribute(A, 4)); g.setAttribute('aB', new THREE.BufferAttribute(B, 4, true)); g.setAttribute('aC', new THREE.BufferAttribute(C, 4)); g.setIndex(new THREE.BufferAttribute(I, 1)); g.computeBoundingSphere(); return g;
}
const quad = (mat: string, p: number[][], n: number[]): Prim => ({ mat, pos: Float32Array.from(p.flat()), nrm: Float32Array.from([...n, ...n, ...n, ...n]), uv: Float32Array.from(p.flatMap((a) => (Math.abs(n[1]!) > 0.5 ? [a[0]!, a[2]!] : [a[0]! + a[2]!, a[1]!]))), col: Float32Array.from([1, 0, 1, 0, 1, 0, 1, 0]), idx: Uint32Array.from([0, 1, 2, 0, 2, 3]) });

export function buildLevel(def: LevelMap, kit: Kit, renderer: THREE.WebGLRenderer, opt: LevelOptions = {}): Level {
  const map = parseMap(def), { w, h } = map, group = new THREE.Group(); group.name = def.name; kit.env ??= makeEnv(renderer);
  let seed = (def.seed ?? 1) * 9301 + 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const u = makeUniforms(kit), grid = new LightGrid(w, h, TILE); u.uWorld!.value.set(1 / (w * TILE), 1 / (h * TILE), w, h); u.uIrr!.value = grid.irr; u.uDir!.value = grid.dir;
  const visD = new Uint8Array(w * h * 4), visT = new THREE.DataTexture(visD, w, h, THREE.RGBAFormat); visT.minFilter = visT.magFilter = THREE.LinearFilter; const visNow = new Float32Array(w * h), visGoal = new Float32Array(w * h).fill(1); u.uVis!.value = visT;
  const cutD = new Float32Array(w * h).fill(WALL_H + 0.05), cutGoal = new Float32Array(w * h).fill(WALL_H + 0.05), cutT = new THREE.DataTexture(cutD, w, h, THREE.RedFormat, THREE.FloatType); u.uCut!.value = cutT;
  const piece = (n: string) => { const p = kit.pieces.get(n); if (!p) throw new Error('kit piece ' + n); return p; };
  const world = (x: number, y: number, o = new THREE.Vector3()) => o.set((x + 0.5) * TILE, 0, (y + 0.5) * TILE);
  const DIRS = [[0, 1], [1, 0], [0, -1], [-1, 0]] as const, FACE: Record<Facing, number> = { s: 0, e: 1, n: 2, w: 3 };
  const CH = 8, chunks = new Map<number, Inst[]>(), ceils = new Map<number, Inst[]>(), decks = new Map<number, Inst[]>(); const put = (m: Map<number, Inst[]>, x: number, y: number, i: Inst) => { const k = Math.floor(x / CH) + 100 * Math.floor(y / CH); const a = m.get(k); if (a) a.push(i); else m.set(k, [i]); };
  const mat4 = (p: THREE.Vector3, yaw: number, s = 1) => new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromAxisAngle(YUP, yaw), new THREE.Vector3(s, s, s));

  // -- light groups per room: two tube circuits, beacons, screens, reactor
  const R = map.rooms.map((r) => ({ def: r, mode: (r.light ?? 'off') as LightMode, a: grid.addGroup(0xe6f0ea, 0), b: grid.addGroup(0xe6f0ea, 0), em: grid.addGroup(0xff9560, 0), scr: grid.addGroup(0xb9d2c6, 0), core: grid.addGroup(0x9cc4ff, 1), v: new THREE.Vector4(), t: rnd() * 10, flick: 1, next: 0 }));
  const screenLight = (x: number, y: number, px: THREE.Vector3, n: THREE.Vector3, pw: number) => { const t = map.at(x, y); if (t && t.room >= 0) grid.addFixture({ group: R[t.room]!.scr, pts: [px], power: pw, radius: 3.4, down: false, dir: n }); };
  for (const t of map.tiles) if (t.wall) grid.fillTile(t.x, t.y, WALL_H);

  // -- shell
  const wallCount: number[] = []; const windows: HazeSource['windows'] = []; let beaconN = 0;
  for (const t of map.tiles) {
    const c = world(t.x, t.y), near: Tile | undefined = [0, 1, 2, 3].map((i) => map.at(t.x + DIRS[i]![0], t.y + DIRS[i]![1])).find((n) => n && n.room >= 0), cell: [number, number] = [t.x, t.y];
    if (t.wall) {
      if (t.ch === ' ') continue;
      const T = TILE / 2; put(chunks, t.x, t.y, { prims: [quad('cap', [[-T, 0, T], [T, 0, T], [T, 0, -T], [-T, 0, -T]], [0, 1, 0])], m: mat4(c, 0), room: near?.room ?? 0, flag: 2, vis: cell, cut: cell });
      DIRS.forEach(([dx, dy], di) => {
        const n = map.at(t.x + dx, t.y + dy), yaw = Math.atan2(dx, dy), p = c.clone().add(new THREE.Vector3(dx * T, 0, dy * T));
        if (n && n.room >= 0) {
          const room = R[n.room]!, L = WALLS[room.def.kind], i = (wallCount[n.room] = (wallCount[n.room] ?? Math.floor(rnd() * 5)) + 1); const win = t.ch === 'W';
          const name = win ? 'wall_window' : L[(i + (rnd() < 0.25 ? 1 : 0)) % L.length]!; const base: Inst = { shade: 0.88 + rnd() * 0.2, prims: piece(name), m: mat4(p, yaw), room: n.room, flag: 1, vis: [n.x, n.y], cut: cell, tint: TINT[room.def.kind] };
          put(chunks, t.x, t.y, base); const nn = new THREE.Vector3(dx, 0, dy);
          if (name === 'wall_console') screenLight(n.x, n.y, p.clone().addScaledVector(nn, 0.1).setY(1.5), nn, 0.42);
          if (name === 'wall_rack') screenLight(n.x, n.y, p.clone().addScaledVector(nn, 0.1).setY(1.2), nn, 0.1);
          if (win) { const q = (x0: number, x1: number, y0: number, y1: number) => quad('cap', [[x0, y0, -0.36], [x1, y0, -0.36], [x1, y1, -0.36], [x0, y1, -0.36]], [0, 0, 1]); put(chunks, t.x, t.y, { ...base, prims: [q(-T, T, -0.05, 0.97), q(-T, T, 1.87, WALL_H + 0.24), q(-T, -0.51, 0.9, 1.9), q(0.51, T, 0.9, 1.9)] }); }
          if (win && def.sun) { const s = new THREE.Vector3(...def.sun.dir).normalize(); if (s.dot(nn) > 0.12) windows.push({ pos: p.clone().setY(1.42).addScaledVector(nn, -0.34), n: nn }); }
          if (!win && !room.def.tiles.some((q) => q === n && 'CnstRwuUz'.includes(q.ch)) && beaconN++ % 5 === 1) { const bp = p.clone().addScaledVector(nn, 0.10).setY(2.12); put(chunks, t.x, t.y, { ...base, prims: piece('beacon'), m: mat4(bp, yaw) }); grid.addFixture({ group: room.em, pts: [bp.clone().addScaledVector(nn, 0.12)], power: 3.1, radius: 8, down: false }); }
          if (di % 2 === 0 && i % 9 === 4 && !win) put(chunks, t.x, t.y, { ...base, prims: piece('ph_security_camera_01'), m: mat4(p.clone().addScaledVector(nn, 0.42).setY(2.0), yaw, 0.8) });
          if (i % 7 === 3 && !win && !n.blocked) put(chunks, t.x, t.y, { ...base, prims: piece('ph_korean_fire_extinguisher_01'), m: mat4(p.clone().addScaledVector(nn, 0.17).add(new THREE.Vector3(dy * 0.55, 0.0, -dx * 0.55)), yaw) });
          // convex corners
          const s1 = map.at(t.x + dy, t.y - dx), d1 = map.at(t.x + dx + dy, t.y + dy - dx); if (s1 && s1.room >= 0 && d1 && !d1.wall) { const cp = c.clone().add(new THREE.Vector3((dx + dy) * T, 0, (dy - dx) * T)); put(chunks, t.x, t.y, { ...base, prims: piece('wall_post'), m: mat4(cp, yaw + Math.PI) }); }
        } else if (!n || n.ch === ' ') { if (t.ch !== 'W') put(chunks, t.x, t.y, { prims: [quad('cap', [[-T, 0, 0], [T, 0, 0], [T, WALL_H + 0.24, 0], [-T, WALL_H + 0.24, 0]], [0, 0, 1])], m: mat4(p, yaw), room: 0, flag: 1, vis: cell, cut: cell }); }
      });
    } else if (t.door >= 0) {
      const d = map.doors[t.door]!; const yaw = d.alongX ? Math.PI / 2 : 0, rm = near?.room ?? 0;
      put(chunks, t.x, t.y, { prims: piece('door_frame'), m: mat4(c, yaw), room: rm, flag: 4, vis: cell, cut: cell, tint: TINT[R[rm]!.def.kind] }); put(decks, t.x, t.y, { prims: piece('floor_plate'), m: mat4(c.clone().setY(-0.004), yaw), room: rm, flag: 0, vis: cell, cut: cell });
      put(ceils, t.x, t.y, { prims: piece('ceil_pipes'), m: mat4(c.clone().setY(WALL_H + 0.1), yaw), room: rm, flag: 0, vis: cell, cut: cell });
    } else {
      const room = R[t.room]!, k = room.def.kind, F = FLOORS[k], big = 're'.includes(t.ch); const xs = room.def.tiles.map((q) => q.x), ys = room.def.tiles.map((q) => q.y), along = Math.max(...xs) - Math.min(...xs) >= Math.max(...ys) - Math.min(...ys);
      const fy = t.ch === '~' ? (map.at(t.x + 1, t.y)?.ch === '~' || map.at(t.x - 1, t.y)?.ch === '~' ? Math.PI / 2 : 0) : along ? Math.PI / 2 : 0, tint = TINT[k];
      put(decks, t.x, t.y, { shade: 0.78 + rnd() * 0.3, prims: piece(t.ch === '~' ? 'floor_trench' : rnd() < F[2] ? F[1] : F[0]), m: mat4(c, fy), room: t.room, flag: 0, vis: cell, cut: cell, tint });
      const mark = (cell_: number, p: THREE.Vector3, yaw: number, ww: number, hh: number) => { const cu = (cell_ % 4) / 4, cv = 1 - ((cell_ >> 2) + 1) / 8, a = ww / 2, b = hh / 2, q = quad('decal', [[-a, 0, b], [a, 0, b], [a, 0, -b], [-a, 0, -b]], [0, 1, 0]); q.uv = Float32Array.from([cu, cv, cu + 0.25, cv, cu + 0.25, cv + 0.125, cu, cv + 0.125]); put(decks, t.x, t.y, { prims: [q], m: mat4(p.clone().setY(0.007 + rnd() * 0.002), yaw), room: t.room, flag: 0, vis: cell, cut: cell }); };
      if (t.ch !== '~' && !big) { for (const [i, [dx, dy]] of DIRS.entries()) if ((map.at(t.x + dx, t.y + dy)?.door ?? -1) >= 0) { mark(20, c.clone().add(new THREE.Vector3(dx * 0.56, 0, dy * 0.56)), i * Math.PI / 2, 1.2, 0.26); if (rnd() < 0.6) mark(rnd() < 0.5 ? 22 : 23, c.clone().add(new THREE.Vector3(dx * 0.05, 0, dy * 0.05)), i * Math.PI / 2 + Math.PI, 0.62, 0.3); } if (rnd() < 0.34) mark(24 + Math.floor(rnd() * 8), c.clone().add(new THREE.Vector3(rnd() - 0.5, 0, rnd() - 0.5)), rnd() * 6.28, 1.1 + rnd() * 1.5, 0.7 + rnd() * 0.8); if (k === 'hold' && !t.blocked) for (const [i, [dx, dy]] of DIRS.entries()) if (map.at(t.x + dx, t.y + dy)?.ch === '#') mark(21, c.clone().add(new THREE.Vector3(dx * 0.42, 0, dy * 0.42)), i * Math.PI / 2, 1.5, 0.42); }
      const rx = t.x - Math.min(...xs), ry = t.y - Math.min(...ys), sx = along ? 3 : 2, sy = along ? 2 : 3, wideX = Math.max(...xs) - Math.min(...xs) + 1, wideY = Math.max(...ys) - Math.min(...ys) + 1;
      const ox = Math.min(1, (wideX - 1) >> 1), oy = Math.min(1, (wideY - 1) >> 1), light = rx % sx === ox % sx && ry % (wideY <= 2 && along ? 9 : sy + 1) === oy; const yaw = along ? 0 : Math.PI / 2; const par = room.def.tiles.length > 14 && rnd() < 0.2 ? 0.5 : (((rx / sx) | 0) + ((ry / sy) | 0)) & 1;
      put(ceils, t.x, t.y, { prims: piece(light ? 'ceil_light' : (along ? ry : rx) % 3 === 1 ? 'ceil_duct' : 'ceil_pipes'), m: mat4(c.clone().setY(WALL_H), yaw), room: t.room, flag: 0, vis: cell, cut: cell, tint, ...(light ? { par } : {}) });
      if (light && par !== 0.5) { const ax = along ? 0.5 : 0, az = along ? 0 : 0.5; grid.addFixture({ group: par ? room.b : room.a, pts: [-1, 0, 1].map((s) => new THREE.Vector3(c.x + ax * s, 2.6, c.z + az * s)), power: 13, radius: 7.5, down: true }); }
      const pd = PROPS[t.ch]; if (!pd || big) continue;
      const ov = def.facing?.[`${t.x},${t.y}`]; let f = ov ? FACE[ov] : -1; if (f < 0) f = [2, 3, 1, 0].find((i) => map.at(t.x - DIRS[i]![0], t.y - DIRS[i]![1])?.wall) ?? (rnd() < 0.5 ? 0 : 1);
      if (t.ch === 'E') f = 0; const J = ((rnd() - 0.5) * 2 * (pd.jitter ?? 0) * Math.PI) / 180, yawP = f * Math.PI / 2 + J, off = t.ch === 'E' ? new THREE.Vector3(T2, 0, 0) : new THREE.Vector3();
      const m = mat4(c.clone().add(off).setY(pd.y ?? 0), yawP + ((pd.turn ?? 0) * Math.PI) / 180, pd.scale ?? 1), inst: Inst = { prims: piece(pd.piece), m, room: t.room, flag: 0, vis: cell, cut: cell, tint }; put(chunks, t.x, t.y, inst);
      for (const x of pd.extra ?? []) put(chunks, t.x, t.y, { ...inst, prims: piece(x.piece), m: mat4(c, yawP).multiply(mat4(new THREE.Vector3(...x.at), ((x.turn ?? 0) * Math.PI) / 180, x.scale ?? 1)) });
      const fwd = new THREE.Vector3(Math.sin(yawP), 0, Math.cos(yawP));
      if (pd.piece === 'console') screenLight(t.x, t.y, c.clone().addScaledVector(fwd, -0.0).setY(1.2), fwd, 0.6); if (pd.piece === 'cryo') screenLight(t.x, t.y, c.clone().setY(0.95), fwd, 0.22); if (pd.piece === 'bed') screenLight(t.x, t.y, c.clone().setY(1.4), fwd, 0.2); if (pd.piece === 'server') screenLight(t.x, t.y, c.clone().addScaledVector(fwd, 0.6).setY(1.2), fwd, 0.13);
      if (t.ch === 'R') for (let a = 0; a < 6; a++) grid.addFixture({ group: room.core, pts: [new THREE.Vector3(c.x + Math.cos(a * 1.047 + 0.5) * 2.0, 1.4, c.z + Math.sin(a * 1.047 + 0.5) * 2.0)], power: 0.55, radius: 5.5, down: false });
    }
  }
  // -- props into the light height field
  const v = new THREE.Vector3(), v2 = new THREE.Vector3(), v3 = new THREE.Vector3();
  for (const L of chunks.values()) for (const i of L) { if (i.flag !== 0) continue; for (const p of i.prims) { if (p.mat === 'decal' || p.mat === 'strap') continue; for (let k = 0; k < p.idx.length; k += 3) { const g = (o: THREE.Vector3, j: number) => o.fromArray(p.pos, p.idx[k + j]! * 3).applyMatrix4(i.m); g(v, 0); g(v2, 1); g(v3, 2); if (Math.max(v.y, v2.y, v3.y) < 0.12) continue; const n = Math.min(6, Math.ceil(Math.max(v.distanceTo(v2), v.distanceTo(v3)) / 0.2)); for (let a = 0; a <= n; a++) for (let b = 0; b <= n - a; b++) { const s = a / n, t = b / n, r = 1 - s - t; const y = v.y * r + v2.y * s + v3.y * t; if (y < 2.35) grid.splat(v.x * r + v2.x * s + v3.x * t, v.z * r + v2.z * s + v3.z * t, y); } } } }
  const doorHeights = (id: number, open: boolean) => { const d = map.doors[id]!; for (let j = 0; j < 6; j++) for (let i = 0; i < 6; i++) { const a = d.alongX ? j : i, b = d.alongX ? i : j; grid.height[(d.y * 6 + j) * grid.w + d.x * 6 + i] = a === 0 || a === 5 ? WALL_H : !open && (b === 2 || b === 3) ? 2.2 : 0; } };
  for (const d of map.doors) doorHeights(d.id, d.state === 'open');
  // -- sun
  const geos: THREE.BufferGeometry[] = [];
  const sunGroup = grid.addGroup(0xfff0dc, 1); let sun: THREE.DirectionalLight | null = null; const sunDir = new THREE.Vector3(0, -1, 0);
  if (def.sun) {
    sunDir.set(...def.sun.dir).normalize(); const I = def.sun.intensity ?? 9; sun = new THREE.DirectionalLight(0xfff1e0, I); sun.castShadow = true; const s = sun.shadow, r = Math.hypot(w, h) * TILE / 2 + 1; s.mapSize.set(2048, 2048); s.camera.left = s.camera.bottom = -r; s.camera.right = s.camera.top = r; s.camera.near = 1; s.camera.far = 90; s.bias = -0.0006; s.normalBias = 0.03; s.radius = 2; group.add(sun, sun.target); sun.target.position.set(w * TILE / 2, 0, h * TILE / 2);
    for (const q of windows) { const t = 1.42 / -sunDir.y; grid.addFixture({ group: sunGroup, pts: [q.pos.clone().addScaledVector(sunDir, t).setY(0.3)], power: I * 0.05 * Math.max(0, sunDir.dot(q.n)), radius: 6, down: false }); }
    const rp: number[] = [], ry = WALL_H + 0.2; // no roof over window bays, or it would shade the glass
    for (const t of map.tiles) { if (t.ch === 'W' || t.ch === ' ') continue; const a = t.x * TILE, b = t.y * TILE, c = a + TILE, e = b + TILE; rp.push(a, ry, b, a, ry, e, c, ry, e, a, ry, b, c, ry, e, c, ry, b); }
    const rg = new THREE.BufferGeometry(); rg.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3)); geos.push(rg);
    const roof = new THREE.Mesh(rg, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide })); roof.castShadow = true; roof.renderOrder = -5; roof.name = 'roof-shadow'; group.add(roof);
  }
  const placeSun = () => { if (sun) sun.position.copy(sun.target.position).addScaledVector(sunDir, -45); }; placeSun();
  grid.bakeContact(); grid.bake();

  // -- meshes
  const mat = kitMaterial(u, kit.env), dec = kitMaterial(u, kit.env, true), ceilGroup = new THREE.Group(); let tris = 0; ceilGroup.visible = false; group.add(ceilGroup);
  const solid = (m: string) => m !== 'decal' && m !== 'glass';
  for (const [src, dst] of [[chunks, group], [decks, group], [ceils, ceilGroup]] as const) for (const L of src.values()) {
    const g = merge(L, solid); if (g) { const m = new THREE.Mesh(g, mat); m.castShadow = src === chunks; m.receiveShadow = true; m.matrixAutoUpdate = false; dst.add(m); geos.push(g); tris += g.index!.count / 3; }
    const d = src !== ceils ? merge(L, (m) => m === 'decal') : null; if (d) { const m = new THREE.Mesh(d, dec); m.receiveShadow = true; m.renderOrder = 1; dst.add(m); geos.push(d); }
  }
  const instanced = (prims: Prim[], n: number, flag: number, cast = true) => { const g = merge([{ prims, m: new THREE.Matrix4(), room: 0, flag, vis: [0, 0], cut: [0, 0] }], solid)!; const m = new THREE.InstancedMesh(g, mat, n); m.castShadow = cast; m.receiveShadow = true; m.frustumCulled = false; geos.push(g); group.add(m); tris += g.index!.count / 3 * n; return m; };
  const nd = Math.max(1, map.doors.length), leaves = instanced(piece('door_leaf'), nd * 2, 4);
  const lampBox: Prim[] = [new THREE.BoxGeometry(0.09, 0.028, 0.02)].map((b) => ({ mat: 'status', pos: b.getAttribute('position').array as Float32Array, nrm: b.getAttribute('normal').array as Float32Array, uv: b.getAttribute('uv').array as Float32Array, col: new Float32Array(48).fill(1), idx: Uint32Array.from(b.index!.array) }));
  const status = instanced(lampBox, nd * 2, 4, false); const D = map.doors.map((d) => ({ pos: d.state === 'open' ? 1 : 0, goal: d.state === 'open' ? 1 : 0 })); const m4 = new THREE.Matrix4(), col = new THREE.Color();
  const writeDoor = (id: number) => {
    const d = map.doors[id]!, c = world(d.x, d.y), yaw = d.alongX ? Math.PI / 2 : 0, s = D[id]!.pos, e = s * s * (3 - 2 * s) * 0.5;
    for (const k of [0, 1]) { m4.copy(mat4(c, yaw)).multiply(mat4(v.set(k ? e : -e, 0, 0), k ? Math.PI : 0)); leaves.setMatrixAt(id * 2 + k, m4); m4.copy(mat4(c, yaw + k * Math.PI)).multiply(mat4(v.set(0.68, 1.41, 0.885), 0)); status.setMatrixAt(id * 2 + k, m4); status.setColorAt(id * 2 + k, col.setHex(STATUS[d.state])); }
    leaves.instanceMatrix.needsUpdate = status.instanceMatrix.needsUpdate = true; if (status.instanceColor) status.instanceColor.needsUpdate = true;
  };
  map.doors.forEach((d) => writeDoor(d.id));
  // -- weightless litter
  const floats = ['float_a', 'float_b', 'float_c'].map((n) => { const k = 9, m = instanced(piece(n), k, 0); const s = Array.from({ length: k }, () => { const r = map.rooms[Math.floor(rnd() * map.rooms.length)]!, t = r.tiles[Math.floor(rnd() * r.tiles.length)]!; return { p: world(t.x, t.y).add(new THREE.Vector3((rnd() - 0.5) * 1.1, 0.5 + rnd() * 1.6, (rnd() - 0.5) * 1.1)), a: new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize(), w: 0.05 + rnd() * 0.2, f: rnd() * 6 }; }); return { m, s }; });
  // -- light modes
  const applyModes = (t: number, dt: number) => R.forEach((r, i) => {
    if ((r.next -= dt) < 0) { r.flick = r.flick > 0.5 && Math.random() < 0.6 ? 0.04 + Math.random() * 0.2 : 0.75 + Math.random() * 0.25; r.next = r.flick < 0.5 ? 0.04 + Math.random() * 0.12 : Math.random() < 0.3 ? 1 + Math.random() * 3 : 0.05 + Math.random() * 0.25; }
    const m = r.mode, a = m === 'on' ? 1 : m === 'failing' ? r.flick * 0.8 : 0, b = m === 'on' ? 1 : 0, em = m === 'emergency' ? 0.9 + 0.1 * Math.sin(t * 1.7 + r.t) : m === 'failing' ? 0.25 : 0, pw = m === 'on' ? 1 : m === 'failing' ? 0.6 : m === 'emergency' ? 0.42 : 0.05;
    grid.setGain(r.a, a); grid.setGain(r.b, b); grid.setGain(r.em, em); grid.setGain(r.scr, pw < 0.1 ? 0.12 : pw); u.uRoom!.value[i].set(a, em, pw, b);
  });
  // -- visibility and frost
  const isWall = map.tiles.map((t) => t.wall || t.door >= 0);
  const spreadVis = () => { for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (!isWall[i]) continue; let m = 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const t = map.at(x + a, y + b); if (t && t.room >= 0) m = Math.max(m, visGoal[y * w + x + b * w + a]!); } visGoal[i] = m; } }; 
  spreadVis(); visNow.set(visGoal); map.tiles.forEach((t, i) => { let f = t.room >= 0 ? map.rooms[t.room]!.frost ?? 0 : 0; if (t.room < 0) for (const [a, b] of DIRS) { const n = map.at(t.x + a, t.y + b); if (n && n.room >= 0) f = Math.max(f, map.rooms[n.room]!.frost ?? 0); } visD[i * 4 + 1] = f * 255; });
  const writeVis = () => { for (let i = 0; i < visNow.length; i++) visD[i * 4] = visNow[i]! * 255; visT.needsUpdate = true; }; writeVis(); cutT.needsUpdate = true;
  let tick = 0, visMoving = false, cutMoving = false, cutOn = 0, camMode: 'tactical' | 'close' = 'close', time = 0; const lastDir = new THREE.Vector2(9, 9);
  // -- lamps
  const lamps: { l: THREE.SpotLight; b: THREE.PointLight; range: number; dir: THREE.Vector3; on: boolean }[] = [];
  const haze: HazeSource = { lamps: [], windows, sunDir, sunColor: new THREE.Color(0xfff1e0).multiplyScalar((def.sun?.intensity ?? 0) * 0.45), irr: grid.irr, vis: visT, size: new THREE.Vector4(1 / (w * TILE), 1 / (h * TILE), WALL_H, 0), density: 0.0042 };
  const march = (p: THREE.Vector3, d: THREE.Vector3): number => { for (let t = 0.2; t < 14; t += 0.12) { const x = p.x + d.x * t, y = p.y + d.y * t, z = p.z + d.z * t; if (y < 0.02 || y > WALL_H) return t; const i = Math.floor(x / TILE * 6), j = Math.floor(z / TILE * 6); if (i < 0 || j < 0 || i >= grid.w || j >= grid.h || grid.height[j * grid.w + i]! > y) return t; } return 14; };

  const level: Level = {
    group, map, uniforms: u, haze, stats: { get triangles() { return Math.round(tris); }, get meshes() { let n = 0; group.traverseVisible((o) => { if ((o as THREE.Mesh).isMesh) n++; }); return n; } },
    tileToWorld: (x, y, o) => world(x, y, o), worldToTile: (p) => map.at(Math.floor(p.x / TILE), Math.floor(p.z / TILE)) ?? null,
    pick(ray) { const t = -ray.origin.y / ray.direction.y; return t > 0 ? level.worldToTile(ray.at(t, new THREE.Vector3())) : null; },
    setRoomLight(id, mode) { const r = R.find((q) => q.def.id === id); if (!r) throw new Error('no room ' + id); r.mode = mode; },
    setDoor(id, state, animate = true) { const d = map.doors[id], q = D[id]; if (!d || !q) return; d.state = state; q.goal = state === 'open' ? 1 : 0; if (!animate) q.pos = q.goal; doorHeights(id, state === 'open'); const c = world(d.x, d.y); grid.rebake((f) => f.pts[0]!.distanceTo(c) < f.radius); writeDoor(id); },
    doorAt: (x, y) => map.at(x, y)?.door ?? -1,
    setVisibility(t, val) { const q = val === 'visible' ? 1 : val === 'seen' ? 0.55 : 0; if (t === 'all') visGoal.fill(q); else visGoal[t.y * w + t.x] = q; spreadVis(); visMoving = true; },
    setCamera(mode, dir, snap = false) {
      camMode = mode; ceilGroup.visible = mode === 'close'; cutMoving = true; const L = Math.hypot(dir.x, dir.z) || 1, dx = dir.x / L, dz = dir.z / L; lastDir.set(dx, dz);
      for (const t of map.tiles) { let g = WALL_H + 0.05; if (mode === 'tactical' && (t.wall || t.door >= 0)) { let hides = 9; for (const s of [1, 1.5, 2]) { const x = Math.round(t.x + dx * s), y = Math.round(t.y + dz * s), q = map.at(x, y); if (q && (q.room >= 0 || q.door >= 0) && q !== t && visGoal[y * w + x]! > 0.1) hides = Math.min(hides, s); } if (hides < 9) { const f = map.at(Math.round(t.x - dx), Math.round(t.y - dz)); g = !f || f.wall ? 0.34 : 1.02; } } cutGoal[t.y * w + t.x] = g; }
      if (snap) { cutD.set(cutGoal); cutT.needsUpdate = true; cutOn = mode === 'tactical' ? 1 : 0; u.uCutOn!.value = cutOn; }
    },
    addLamp() {
      if (lamps.length >= (opt.maxLamps ?? 4)) throw new Error('lamp budget is ' + (opt.maxLamps ?? 4));
      const l = new THREE.SpotLight(0xfff4e2, 270, 22, 0.40, 0.55, 2); l.map = kit.cookie; l.castShadow = true; l.shadow.mapSize.setScalar(opt.shadowSize ?? 1024); l.shadow.camera.near = 0.25; l.shadow.bias = -0.0012; l.shadow.normalBias = 0.02; l.shadow.radius = 2.5;
      const b = new THREE.PointLight(0xffe9cf, 0, 5.5, 1.6); group.add(l, l.target, b); const q = { l, b, range: 8, dir: new THREE.Vector3(0, 0, 1), on: true }; lamps.push(q); const hz = { pos: l.position, dir: q.dir, color: new THREE.Color(0xfff4e2), cos: Math.cos(0.40), range: 8, power: 105 }; haze.lamps.push(hz);
      return { light: l, setPose(p, d) { l.position.copy(p); q.dir.copy(d).normalize(); l.target.position.copy(p).add(q.dir); q.range = march(p, q.dir); hz.range = q.range + 2.5; const s = Math.max(0.3, q.range - 0.35); b.position.copy(p).addScaledVector(q.dir, s); b.position.y = Math.max(b.position.y, 0.3); b.intensity = q.on ? 1.5 / (1 + s * 0.12) : 0; },
        setOn(on) { q.on = on; l.visible = b.visible = on; hz.power = on ? 105 : 0; }, dispose() { group.remove(l, l.target, b); l.dispose(); b.dispose(); lamps.splice(lamps.indexOf(q), 1); haze.lamps.splice(haze.lamps.indexOf(hz), 1); } };
    },
    setSun(d) { sunDir.copy(d).normalize(); placeSun(); }, patchMaterial: (m) => patchForLevel(m, u, kit.env), lightAt: (p) => grid.sample(p.x, p.z),
    update(dt) {
      time += dt; u.uTime!.value = time; if (sun) { sun.shadow.autoUpdate = false; if (tick++ % 3 === 0) sun.shadow.needsUpdate = true; } applyModes(time, dt); grid.update();
      D.forEach((q, i) => { if (q.pos !== q.goal) { q.pos = q.goal > q.pos ? Math.min(q.goal, q.pos + dt / 1.1) : Math.max(q.goal, q.pos - dt / 0.8); writeDoor(i); } });
      if (visMoving) { let on = false; for (let i = 0; i < visNow.length; i++) { const d = visGoal[i]! - visNow[i]!; if (Math.abs(d) > 0.004) { visNow[i]! += d * Math.min(1, dt * 5); on = true; } else visNow[i] = visGoal[i]!; } visMoving = on; writeVis(); }
      if (cutMoving) { let on = false; const g = camMode === 'tactical' ? 1 : 0; cutOn += (g - cutOn) * Math.min(1, dt * 6); if (Math.abs(g - cutOn) < 0.01) cutOn = g; else on = true; u.uCutOn!.value = cutOn; for (let i = 0; i < cutD.length; i++) { const d = cutGoal[i]! - cutD[i]!; if (Math.abs(d) > 0.005) { cutD[i]! += d * Math.min(1, dt * 7); on = true; } else cutD[i] = cutGoal[i]!; } cutT.needsUpdate = true; cutMoving = on; }
      const q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1); for (const f of floats) { f.s.forEach((s, i) => { v.copy(s.p); v.y += Math.sin(time * 0.11 + s.f) * 0.12; v.x += Math.sin(time * 0.07 + s.f * 2) * 0.1; q.setFromAxisAngle(s.a, time * s.w + s.f); f.m.setMatrixAt(i, m4.compose(v, q, one)); }); f.m.instanceMatrix.needsUpdate = true; }
    },
    dispose() { for (const g of geos) g.dispose(); mat.dispose(); dec.dispose(); grid.dispose(); visT.dispose(); cutT.dispose(); for (const l of lamps) l.l.dispose(); sun?.dispose(); group.removeFromParent(); },
  };
  applyModes(0, 0); level.update(0); return level;
}
const T2 = TILE / 2;
