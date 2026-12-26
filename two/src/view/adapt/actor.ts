import * as THREE from 'three';
import type { SuitLook } from '../../sim/types';

export type Pose = 'idle' | 'dead_idle' | 'walk' | 'aim' | 'sit_dead' | 'dead_float' | 'down' | 'helm' | 'seated';
export type Act = 'turn_head' | 'fire' | 'take' | 'taken' | 'use' | 'fall' | 'stand_up' | 'grabbed';

/** What the deck needs from a suit. Front of the model is +Z, feet at the origin of `root`. */
export interface ActorView {
  readonly root: THREE.Object3D;
  pose(p: Pose): void;
  /** Plays a clip once, stretched to `secs` when given, then returns to the pose. */
  act(a: Act, secs?: number): void;
  look(at: THREE.Vector3 | null): void;
  /** Turns the helmet on its ring, radians, on top of the clip. */
  twist?(yaw: number): void;
  /** How fast the walk is played; 0 = as usual. */
  gait?(k: number): void;
  lamp(on: boolean): void;
  /** Where the lamp sits and points. */
  beam(pos: THREE.Vector3, dir: THREE.Vector3): void;
  eyes(pos: THREE.Vector3, dir: THREE.Vector3): void;
  chest(out: THREE.Vector3): THREE.Vector3;
  hand(out: THREE.Vector3): THREE.Vector3;
  muzzle(out: THREE.Vector3): THREE.Vector3;
  update(dt: number, cam: THREE.Camera): void;
  dispose(): void;
}
export interface ActorKit { make(look: SuitLook, seed: number, name: string): ActorView; dispose(): void }

const TINT: Record<SuitLook, number> = { team: 0xb9bab6, crew: 0x8a5a34, rigger: 0x5e5a42, lampless: 0x6d6a62, survivor: 0xa0672f };
const Y = new THREE.Vector3(0, 1, 0);

/** Grey stand-in, used only when the suit files cannot be loaded. */
export function greyKit(): ActorKit {
  const body = new THREE.CapsuleGeometry(0.3, 0.62, 6, 16), head = new THREE.SphereGeometry(0.23, 20, 14), box = new THREE.BoxGeometry(1, 1, 1), limb = new THREE.CapsuleGeometry(0.085, 0.5, 4, 10), leg = new THREE.CapsuleGeometry(0.12, 0.6, 4, 10);
  const mats = new Map<string, THREE.MeshStandardMaterial>();
  const mat = (c: number, r = 0.8): THREE.MeshStandardMaterial => { const k = `${c}/${r}`; let m = mats.get(k); if (!m) mats.set(k, m = new THREE.MeshStandardMaterial({ color: c, roughness: r })); return m; };
  return {
    make(look) {
      const root = new THREE.Group(), all = new THREE.Group(), neck = new THREE.Group(), arm = new THREE.Group();
      const add = (g: THREE.BufferGeometry, m: THREE.Material, p: [number, number, number], s: [number, number, number] = [1, 1, 1], to: THREE.Object3D = all): THREE.Mesh => { const q = new THREE.Mesh(g, m); q.position.set(...p); q.scale.set(...s); q.castShadow = q.receiveShadow = true; to.add(q); return q; };
      const cloth = mat(TINT[look]);
      add(body, cloth, [0, 1.12, 0]); add(box, mat(0x77777a), [0, 1.25, -0.32], [0.52, 0.72, 0.26]); add(box, mat(0x3c3d3e), [0, 1.25, 0.31], [0.3, 0.22, 0.12]);
      const L = add(leg, cloth, [0.15, 0.46, 0]), R = add(leg, cloth, [-0.15, 0.46, 0]);
      add(limb, cloth, [0.38, 1.12, 0.05]);
      arm.position.set(-0.38, 1.42, 0.05); add(limb, cloth, [0, -0.3, 0], [1, 1, 1], arm); all.add(arm);
      neck.position.set(0, 1.72, 0); add(head, cloth, [0, 0.02, 0], [1, 1, 1], neck); add(head, mat(0x141517, 0.12), [0, 0.02, 0.07], [0.86, 0.8, 0.82], neck); all.add(neck);
      root.add(all);
      let pose: Pose = 'idle', act: Act | null = null, t = 0, len = 1, clock = Math.random() * 9, sight: THREE.Vector3 | null = null;
      const v = new THREE.Vector3(), q = new THREE.Quaternion();
      const lie = (p: Pose): number => p === 'sit_dead' || p === 'seated' ? -0.35 : p === 'down' ? 0.75 : 0;
      return {
        root,
        pose(p) { pose = p; }, act(a, s = 0.8) { act = a; t = 0; len = s; }, look(a) { sight = a; }, lamp() { /* no glass to light on the stand-in */ },
        beam(p, d) { neck.getWorldQuaternion(q); neck.localToWorld(p.set(0.17, 0.16, 0.2)); d.set(0, -0.2, 1).normalize().applyQuaternion(q); },
        eyes(p, d) { neck.getWorldQuaternion(q); neck.localToWorld(p.set(0, 0.03, 0.24)); d.set(0, -0.08, 1).normalize().applyQuaternion(q); },
        chest: (o) => all.localToWorld(o.set(0, 1.25, 0.4)), hand: (o) => arm.localToWorld(o.set(0, -0.62, 0)), muzzle: (o) => arm.localToWorld(o.set(0, -0.85, 0)),
        update(dt) {
          clock += dt;
          if (act && (t += dt / len) >= 1) act = null;
          const reach = act === 'take' || act === 'use' || act === 'fire' ? Math.sin(Math.min(1, t) * Math.PI) : pose === 'aim' ? 1 : 0;
          arm.rotation.x = -1.5 * Math.min(1, reach * 1.4);
          const g = pose === 'walk' ? Math.sin(clock * 6) * 0.5 : 0; L.rotation.x = g; R.rotation.x = -g;
          const down = act === 'fall' ? t : act === 'stand_up' ? 1 - t : 1, want = act === 'fall' ? lie('down') : act === 'stand_up' ? lie('down') : lie(pose);
          all.rotation.x = want * down + (act === 'taken' ? Math.sin(t * Math.PI) * -0.15 : 0);
          all.position.y = pose === 'sit_dead' || pose === 'seated' ? -0.45 : 0;
          if (sight) { root.worldToLocal(v.copy(sight)); neck.rotation.y += (THREE.MathUtils.clamp(Math.atan2(v.x, v.z), -1.3, 1.3) - neck.rotation.y) * Math.min(1, dt * 5); } else neck.rotation.y *= Math.exp(-dt * 4);
          root.up.copy(Y);
        },
        dispose() { /* shared */ },
      };
    },
    dispose() { for (const g of [body, head, box, limb, leg]) g.dispose(); for (const m of mats.values()) m.dispose(); },
  };
}
