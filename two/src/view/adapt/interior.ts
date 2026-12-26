import * as THREE from 'three';
import type { State } from '../../sim/types';
import { loadKit, type Kit } from '../../interior/kit';
import { hasFile, type Grid } from '../grid';
import type { LampPose } from '../lamps';
import { buildDeck } from './deckLevel';
import type { LevelView } from './level';

let kit: Promise<Kit> | null = null;
/** The kit is loaded once for the whole campaign. */
const kitOnce = (): Promise<Kit> => (kit ??= loadKit().catch((e: unknown) => { kit = null; throw e; }));
const COLD = new THREE.Color(0xfff1dc);

export async function realLevel(g: Grid, s: State, r: THREE.WebGLRenderer): Promise<LevelView> {
  const k = await kitOnce(), level = buildDeck(g, k, r, s.seed || 1), haze = level.haze;
  const full = level.sun?.intensity ?? 0, sunColor = haze.sunColor.clone();
  // The way most windows face decides where the Sun stands; it slides along the hull as the turns pass.
  const count = [0, 0, 0, 0];
  for (const w of g.deck.windows) count[w.side]!++;
  const side = count.indexOf(Math.max(...count));
  const doors = new Map(g.deck.doors.map((d) => [d.id, { k: -1, open: false }]));
  let quarter = -1, eye = false, seen = '', sweepAt = 99, sunAt = -1, now = s, cutBefore = 1;
  const dir = new THREE.Vector3();
  const sealed = (id: string): boolean => {
    const d = g.deck.doors.find((q) => q.id === id)!;
    return [d.a, d.b].some((t) => { const m = now.rooms.find((q) => q.id === g.roomId(t)); return !!m && hasFile(m, 'lock'); });
  };
  const paint = (id: string, snap: boolean): void => level.door(id, doors.get(id)!.open, sealed(id), snap);
  const known = (x: number, y: number): boolean => g.inside(x, y) && !!now.explored[g.index([x, y])];
  const cut = (snap: boolean): void => level.cut(eye ? null : [-Math.round(Math.sin(quarter * Math.PI / 2)), -Math.round(Math.cos(quarter * Math.PI / 2))], known, snap);
  const locks = (x: State): string => x.rooms.filter((m) => hasFile(m, 'lock')).map((m) => m.id).join();
  return {
    root: level.group, ownLight: true, cookie: k.cookie, haze,
    door(id, q) {
      const d = doors.get(id);
      if (!d || q === d.k) return;
      const open = d.k < 0 ? q > 0.5 : q > d.k, snap = d.k < 0 || Math.abs(q - d.k) > 0.9;
      d.k = q;
      if (open !== d.open || snap) { d.open = open; paint(id, snap); }
    },
    apply(st, snap) {
      const relock = snap || locks(st) !== locks(now);
      now = st;
      for (const m of st.rooms) level.light(m.id, hasFile(m, 'light') ? 'on' : 'off');
      if (relock) for (const [id, d] of doors) if (!d.open) paint(id, true);
      const key = st.visible.map((v, i) => (v ? 2 : st.explored[i] ? 1 : 0)).join('');
      if (key === seen) return;
      seen = key;
      for (let i = 0; i < st.visible.length; i++) level.see(i, st.visible[i] ? 2 : st.explored[i] ? 1 : 0);
      if (quarter >= 0) cut(snap);
    },
    sun(q, sweep) {
      if (!level.sun) return;
      if (Math.abs(q - sunAt) > 0.002) { sunAt = q; level.sun.intensity = full * q; haze.sunColor.copy(sunColor).multiplyScalar(q); }
      if (q < 0.01 || Math.abs(sweep - sweepAt) < 0.004) return;
      sweepAt = sweep;
      const c = now.sunCycle || 1, phase = ((sweep + now.sunPhase) % c + c) % c, slope = (phase - (now.sunOn - 1) / 2) * 0.5;
      const inX = side === 0 ? -1 : side === 2 ? 1 : 0, inZ = side === 1 ? -1 : side === 3 ? 1 : 0;
      level.setSun(dir.set(inX || slope, -0.52, inZ || slope));
    },
    view(_cam, turn, close) {
      if (turn === quarter && close === eye) return;
      const snap = close !== eye || quarter < 0;
      quarter = turn; eye = close;
      cut(snap);
    },
    eyes(on) {
      const u = level.uniforms['uCutOn']!;
      if (on) { cutBefore = u.value as number; u.value = 0; } else u.value = cutBefore;
      level.ceiling.visible = on || eye;
    },
    beams(l: LampPose[]) {
      haze.lamps = l.slice(0, 4).map((p) => ({ pos: p.pos, dir: p.dir, color: COLD, cos: Math.cos(0.5), range: Math.min(10, level.reach(p.pos, p.dir) + 0.3), power: (eye ? 5 : 11) * p.power * p.air }));
    },
    update(dt) { level.update(dt); level.ceiling.visible = eye; },
    dress(o) {
      o.traverse((q) => {
        const m = (q as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
        for (const one of m ? (Array.isArray(m) ? m : [m]) : []) {
          if (!(one instanceof THREE.MeshStandardMaterial) || one.userData.dressed === level) continue;
          one.userData.dressed = level;
          // Materials the kit shares between actors outlive a level: always start from their own hooks.
          const own = (one.userData.own ??= { hook: one.onBeforeCompile, key: one.customProgramCacheKey() }) as { hook: THREE.Material['onBeforeCompile']; key: string };
          one.onBeforeCompile = own.hook;
          delete one.userData.know;
          level.dress(one);
          one.customProgramCacheKey = () => `${own.key}|room`;
        }
      });
    },
    dispose() { level.dispose(); },
  };
}
