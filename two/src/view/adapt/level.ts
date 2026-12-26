import * as THREE from 'three';
import type { State } from '../../sim/types';
import type { HazeSource } from '../../gfx/post';
import type { LampPose } from '../lamps';
import { Grid, STEP, TILE, WALL_H } from '../grid';

/** What the deck needs from the ship interior. */
export interface LevelView {
  readonly root: THREE.Object3D;
  /** The art brings its own pre-traced room light; otherwise the mask adds a plain one. */
  readonly ownLight: boolean;
  /** 0 shut .. 1 open. */
  door(id: string, k: number): void;
  /** Room lights, frost and so on. */
  apply(s: State, snap: boolean): void;
  /** The sun swings between turns; `k` 0..1 lit. */
  sun(k: number, sweep: number): void;
  /** `eye`: the camera is among the walls, nothing may be cut away. */
  view(cam: THREE.Camera, quarter: number, eye: boolean): void;
  update(dt: number): void;
  readonly cookie?: THREE.Texture | null;
  readonly haze?: HazeSource;
  /** Tells the haze where the lamps are. */
  beams?(l: LampPose[]): void;
  /** The helmet picture is drawn from inside: put the cut walls back while it is on. */
  eyes?(on: boolean): void;
  /** Suits and loose things take the same light. */
  dress(root: THREE.Object3D): void;
  dispose(): void;
}

/** Grey stand-in built straight from the deck. */
export function greyLevel(g: Grid): LevelView {
  const root = new THREE.Group(), geo: THREE.BufferGeometry[] = [], mats: THREE.Material[] = [];
  const M = (c: number, r: number, m = 0): THREE.MeshStandardMaterial => { const q = new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m }); q.shadowSide = THREE.DoubleSide; mats.push(q); return q; };
  const floorM = M(0x6f7170, 0.75, 0.2), wallM = M(0x8d9089, 0.8), curbM = M(0x3a3c3e, 0.9), doorM = M(0x7d6a48, 0.6, 0.3), propM = M(0x7b7d78, 0.7), helmM = M(0x54646a, 0.5);
  const G = <T extends THREE.BufferGeometry>(q: T): T => { geo.push(q); return q; };
  const floor: THREE.Matrix4[] = [], face: THREE.Matrix4[] = [], curb: THREE.Matrix4[] = [];
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
    if (!g.inside(x, y)) continue;
    const c = g.pos([x, y]);
    floor.push(new THREE.Matrix4().makeTranslation(c.x, -0.05, c.z));
    STEP.forEach(([dx, dy], s) => {
      if (!g.wallBetween(x, y, x + dx, y + dy) || g.doorBetween(x, y, x + dx, y + dy)) return;
      if (g.deck.windows.some((w) => w.at[0] === x && w.at[1] === y && w.side === s)) return;
      const m = new THREE.Matrix4().makeRotationY(Math.atan2(-dx, -dy));
      m.setPosition(c.x + dx * (TILE / 2 - 0.06), WALL_H / 2, c.z + dy * (TILE / 2 - 0.06));
      face.push(m);
      curb.push(new THREE.Matrix4().makeRotationY(Math.atan2(-dx, -dy)).setPosition(c.x + dx * TILE / 2, 0.12, c.z + dy * TILE / 2));
    });
  }
  const inst = (geom: THREE.BufferGeometry, m: THREE.Material, list: THREE.Matrix4[]): void => {
    if (!list.length) return;
    const q = new THREE.InstancedMesh(geom, m, list.length); list.forEach((t, i) => q.setMatrixAt(i, t)); q.castShadow = q.receiveShadow = true; q.frustumCulled = false; root.add(q);
  };
  inst(G(new THREE.BoxGeometry(TILE - 0.02, 0.1, TILE - 0.02)), floorM, floor);
  inst(G(new THREE.PlaneGeometry(TILE, WALL_H)), wallM, face);
  inst(G(new THREE.BoxGeometry(TILE + 0.1, 0.24, 0.12)), curbM, curb);
  const leaves = new Map<string, [THREE.Mesh, THREE.Mesh, boolean]>(), leaf = G(new THREE.BoxGeometry(TILE / 2, 2.2, 0.08));
  for (const d of g.deck.doors) {
    const along = d.a[0] !== d.b[0], p = g.doorPos(d.id, 1.1)!;
    const [a, b] = [new THREE.Mesh(leaf, doorM), new THREE.Mesh(leaf, doorM)];
    for (const q of [a, b]) { q.position.copy(p); q.rotation.y = along ? Math.PI / 2 : 0; q.castShadow = q.receiveShadow = true; root.add(q); }
    leaves.set(d.id, [a, b, along]);
  }
  for (const p of g.deck.props) {
    const [w, h] = p.size ?? [1, 1], y = p.blocks === 'all' ? 2 : p.blocks === 'walk' ? 0.9 : 0.12;
    const m = new THREE.Mesh(G(new THREE.BoxGeometry(w * TILE - 0.3, y, h * TILE - 0.3)), propM);
    m.position.set((p.at[0] + w / 2) * TILE, y / 2, (p.at[1] + h / 2) * TILE); m.castShadow = m.receiveShadow = true; root.add(m);
  }
  const helm = new THREE.Mesh(G(new THREE.BoxGeometry(0.7, 1.1, 1.2)), helmM); helm.position.copy(g.pos(g.deck.helm, 0.55)); helm.castShadow = helm.receiveShadow = true; root.add(helm);
  return {
    root, ownLight: false,
    door(id, k) {
      const l = leaves.get(id), p = g.doorPos(id, 1.1);
      if (!l || !p) return;
      const o = TILE / 4 + k * 0.68;
      l[0].position.set(p.x + (l[2] ? 0 : o), p.y, p.z + (l[2] ? o : 0)); l[1].position.set(p.x - (l[2] ? 0 : o), p.y, p.z - (l[2] ? o : 0));
    },
    apply() { /* the mask carries the room light */ }, sun() { /* the stand-in has no sky */ }, view() { /* one-sided walls need no cutting */ }, update() { /* static */ }, dress() { /* the mask is enough */ },
    dispose() { for (const q of geo) q.dispose(); for (const m of mats) m.dispose(); },
  };
}
