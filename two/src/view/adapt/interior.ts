import * as THREE from 'three';
import type { State } from '../../sim/types';
import { loadKit, type Kit } from '../../interior/kit';
import { TILE, hasFile, type Grid } from '../grid';
import type { LampPose } from '../lamps';
import { buildDeck } from './deckLevel';
import type { LevelView } from './level';
import { windowSky, type WindowSky } from '../../space/windowSky';

let kit: Promise<Kit> | null = null;
/** The kit is loaded once for the whole campaign. */
const kitOnce = (): Promise<Kit> => (kit ??= loadKit().catch((e: unknown) => { kit = null; throw e; }));
/** The sky is loaded once, after the deck is up: until then the windows are black. */
let skies: Promise<WindowSky> | null = null;
const skyOnce = (r: THREE.WebGLRenderer): Promise<WindowSky> => (skies ??= windowSky(r).catch((e: unknown) => { skies = null; throw e; }));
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
  const dir = new THREE.Vector3(), P = new THREE.Vector3(), folk = new Set<THREE.Object3D>(), faded = new Map<string, number>();
  // -- the sky, painted once a turn
  let sky: WindowSky | null = null, cube: THREE.CubeCamera | null = null, skyFor = NaN, gone = false;
  if (g.deck.windows.length) skyOnce(r).then((q) => {
    if (gone) return;
    sky = q; sky.toward.set(0.92, -0.35, -0.17);
    const rt = new THREE.WebGLCubeRenderTarget(768, { type: THREE.HalfFloatType, generateMipmaps: false });
    cube = new THREE.CubeCamera(0.01, 100, rt);
  }, (e: unknown) => { console.warn('deck: no sky', e); });
  const heaven = new THREE.Scene();
  const paintSky = (): void => {
    if (!sky || !cube || skyFor === now.clock) return;
    skyFor = now.clock;
    // The same picture serves every deck: borrow it, paint, give it back.
    sky.gain.moon = 1.8; sky.gain.stars = 0.25;
    sky.set(now.clock, P.set(-0.42, 0.42, 0.8));
    heaven.add(sky.mesh);
    const rt = r.getRenderTarget(), auto = r.autoClear; r.autoClear = true; r.setClearColor(0, 1);
    cube.update(r, heaven);
    r.autoClear = auto; r.setRenderTarget(rt); heaven.remove(sky.mesh);
    const { radius } = sky.moonAt(now.clock);
    level.setSky(cube.renderTarget.texture, Math.min(1, Math.sin(radius) ** 2 * 1.15));
  };
  // -- ice: where there is no air, around vents and windows, and a little everywhere in a ship this cold
  const vents = new Set<number>();
  for (const w of g.deck.windows) vents.add(g.index(w.at));
  for (const q of g.deck.props) if (q.kind === 'cryo' || q.kind === 'tank' || q.kind === 'tank_h') vents.add(g.index(q.at));
  const fine = (): 'full' | 'near' | 'mid' => (haze.coarse ? (eye ? 'near' : 'mid') : eye ? 'full' : 'near');
  const climate = (st: State): void => {
    for (let i = 0; i < g.w * g.h; i++) {
      const id = g.roomId(g.tile(i)), m = id ? st.rooms.find((q) => q.id === id) : undefined;
      if (!m) continue;
      const air = hasFile(m, 'air') ? (m.filling ? 0.35 : 1) : 0;
      level.climate(i, air ? (vents.has(i) ? 0.62 : hasFile(m, 'light') ? 0.12 : 0.3) : 0.95, air);
    }
  };
  /** Whatever tall thing stands between the eye and somebody just behind it goes thin. */
  const thin = (dt: number): void => {
    const sx = Math.sin(quarter * Math.PI / 2), sz = Math.cos(quarter * Math.PI / 2);
    for (const q of level.tall) {
      let to = 0;
      const cx = (q.x + q.w / 2) * TILE, cz = (q.y + q.h / 2) * TILE, hw = (sx ? q.h : q.w) * TILE / 2, hd = (sx ? q.w : q.h) * TILE / 2;
      if (!eye) for (const o of folk) {
        if (!o.visible) continue;
        const dx = cx - o.position.x, dz = cz - o.position.z, near = dx * sx + dz * sz - hd, side = Math.abs(dx * sz - dz * sx);
        if (near > -0.4 && near < 1.7 && side < hw + 0.25) { to = 0.66; break; }
      }
      const key = `${q.x},${q.y}`, was = faded.get(key) ?? 0;
      if (was === to) continue;
      const v = Math.abs(to - was) < 0.02 ? to : was + (to - was) * Math.min(1, dt * 7);
      faded.set(key, v); level.fade(q.x, q.y, v);
    }
  };
  const sealed = (id: string): boolean => {
    const d = g.deck.doors.find((q) => q.id === id)!;
    return [d.a, d.b].some((t) => { const m = now.rooms.find((q) => q.id === g.roomId(t)); return !!m && hasFile(m, 'lock'); });
  };
  const paint = (id: string, snap: boolean): void => level.door(id, doors.get(id)!.open, sealed(id), snap);
  const known = (x: number, y: number): boolean => g.inside(x, y) && !!now.explored[g.index([x, y])];
  const cut = (snap: boolean): void => level.cut(eye ? null : [-Math.round(Math.sin(quarter * Math.PI / 2)), -Math.round(Math.cos(quarter * Math.PI / 2))], known, snap);
  const locks = (x: State): string => x.rooms.filter((m) => hasFile(m, 'lock')).map((m) => m.id).join();
  return {
    root: level.group, ownLight: true, haze,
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
      climate(st);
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
      if (on) level.detail('mid', true); else level.detail(fine());
    },
    beams(l: LampPose[]) {
      // Among the beams a little goes a long way.
      haze.sunColor.copy(sunColor).multiplyScalar(Math.max(0, sunAt) * (eye ? 0.32 : 1));
      haze.lamps = l.slice(0, 4).map((p) => ({ pos: p.pos, dir: p.dir, color: COLD, cos: Math.cos((p.cone ?? 0.52) - 0.02), range: p.spot ? 9 : Math.min(9, level.reach(p.pos, p.dir) + 0.3), power: (eye ? 4.5 : 9) * p.power * p.air, shadow: p.spot?.shadow.map?.depthTexture ? { map: p.spot.shadow.map.depthTexture, m: p.spot.shadow.matrix } : null }));
    },
    update(dt) { level.update(dt); level.ceiling.visible = eye; level.detail(fine()); level.flat(eye ? 0 : 1); paintSky(); thin(dt); },
    dress(o) {
      folk.add(o);
      for (const q of folk) if (q !== o && !q.parent) folk.delete(q);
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
    dispose() { gone = true; cube?.renderTarget.dispose(); folk.clear(); level.dispose(); },
  };
}
