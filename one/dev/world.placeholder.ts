import * as THREE from 'three';
import { HULLS } from '../src/sim/files';
import type { State } from '../src/sim/types';
import type { FxLayer, HullLayer, RenderCtx } from '../src/render/types';

// Stand-ins for the hull and effect layers, so the world can be looked at on its own (?ships=blocks).

export function placeholderHulls(ctx: RenderCtx): HullLayer {
  const group = new THREE.Group(), meshes = new Map<number, THREE.Mesh>();
  const material = (c: string): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color: c, flatShading: true, roughness: 0.6 });
  const paint = { you: material('#d8ccb4'), white: material('#f4f8ff'), dull: material('#5a5f68') };
  const sync = (state: State): void => {
    for (const [id, m] of meshes) if (!state.bodies.some((b) => b.id === id)) { group.remove(m); meshes.delete(id); }
    for (const b of state.bodies) {
      let m = meshes.get(b.id);
      const r = HULLS[b.hull].r;
      if (!m) {
        const g = b.hull === 'rock' || b.hull === 'moon' ? new THREE.IcosahedronGeometry(r, 1) : new THREE.ConeGeometry(r * 0.42, r * 2, 6).rotateZ(-Math.PI / 2);
        m = new THREE.Mesh(g, paint.dull);
        meshes.set(b.id, m);
        group.add(m);
      }
      m.material = b.id === state.youBody ? paint.you : b.files.some((f) => f.kind === 'update') ? paint.white : paint.dull;
      m.position.set(b.x, 0, b.z);
      m.rotation.y = b.files.some((f) => f.kind === 'update') ? Math.PI : 0;
    }
  };
  ctx.scene.add(group);
  return {
    group, open: sync, events: (_list, state) => sync(state), frame: (f) => sync(f.state), dispose: () => group.clear(),
    partAt: () => null,
    bodyAt(id, out) { const m = meshes.get(id); return m ? out.copy(m.position) : null; },
    noseOf: () => null,
    pick(ray) {
      const hit = ray.intersectObjects(group.children, false)[0];
      for (const [id, m] of meshes) if (m === hit?.object) return { body: id, file: null };
      return null;
    },
    partModel: () => new THREE.Object3D(),
    warm: () => true,
  };
}

export const placeholderFx = (): FxLayer => ({
  group: new THREE.Group(), open: () => undefined, events: () => undefined, frame: () => undefined, dispose: () => undefined, arrowTip: () => null,
});
