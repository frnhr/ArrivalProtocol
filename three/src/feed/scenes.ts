import * as THREE from 'three';
import type { Feed } from '../app/types';
import type { BodyState, Model, World } from '../sim/types';
import { Impact, look, MOON_RADIUS as RM, type CraftName, type SpaceObject } from '../space';
import { DEG, Hull, KIND, PLAIN, smooth, Yard } from './hull';
import { ahead, pose, setSky, type Sky, type Stage, type V3 } from './stage';

export type SceneName = Parameters<Feed['scene']>[0];
type Make = (w: World, y: Yard) => Promise<Stage>;
const along = (h: Hull): THREE.Vector3 => new THREE.Vector3(1, 0, 0).applyQuaternion(h.craft.root.quaternion);
/** Work lamps on the side that the lens sees, for a hull that stands at `q`. */
const rig = (y: Yard, h: Hull, q: THREE.Quaternion, wash = 1, most = 9): void => h.light(y.view, new THREE.Vector3(0, 0, 1).applyQuaternion(q.clone().invert()), wash, most);
const put = (o: SpaceObject, h: Hull, at: THREE.Vector3): void => { o.position.copy(h.craft.centre).applyQuaternion(h.craft.root.quaternion).negate().add(at); };
let impact: Impact | null = null;

/** The gateway in sunlight over the Moon. Her panels open, her lamps come on. */
const boot: Make = async (w, y) => {
  const v = y.view, fov = 28, [c] = await Promise.all([y.get('gateway', 0.35), v.load(['earth', 'moon'])]); let h: Hull | null = null, o: SpaceObject, turn: (t: number) => void; const hulls: Hull[] = [], at = new THREE.Vector3();
  return { fov, exposure: 2.15, hulls, end: 13, step(t, dt) {
    if (!h) { h = new Hull(c, KIND['gateway-sat']); h.fit(w.gateway); rig(y, h, pose([0.50, 0.06, 0.80], 52)); hulls.push(h); o = v.add(c.root, at); v.shadowFocus = o; turn = setSky(v, { sun: [0.84, 0.36, 0.40], moon: { half: 61, hz: -3.4, tilt: -9, lat: -30, lon: 12, run: 0.09 }, earth: { half: 1.9, x: 0.60, y: 0.60, lat: 12, lon: -30 }, exposure: 2 }, fov); h.step({ ...PLAIN, lights: false, panels: 'folded' }, 0, v.sun, true); h.fold = 0.12; }
    h.aim = new THREE.Vector3(0.5, 0.5, -0.4); h.step({ ...PLAIN, lights: t > 5, dish: t > 6 }, dt * (t < 9 ? 1.5 : 1), v.sun); c.root.quaternion.copy(pose([0.50 + 0.012 * t, 0.06, 0.80], 52 - t * 0.5));
    at.copy(ahead(-0.10 + t * 0.006, 0.04, fov)).multiplyScalar(h.reach() / ((1.25 + 0.03 * t) * Math.tan((fov * DEG) / 2))); put(o, h, at); turn(t);
  } };
};
const modelOf = (w: World, name: RegExp, or: Model): Model => w.machines.find((m) => name.test(m.id) || name.test(m.name))?.body.model ?? or;

/** The long burn, low over the craters where the night begins. */
const burnLow: Make = async (w, y) => {
  const v = y.view, fov = 30, kind = KIND[modelOf(w, /odessa/i, 'hauler')], [c, bay] = await Promise.all([y.get(kind.craft, kind.age), kind.craft === 'hauler' ? y.get('bay', 0.25) : null, v.load(['earth', 'moon'])]); let h: Hull | null = null, o: SpaceObject, turn: (t: number) => void; const hulls: Hull[] = [], bow = new THREE.Vector3(-0.66, 0.16, -0.73).normalize(), at = new THREE.Vector3();
  return { fov, exposure: 2.35, hulls, end: 13, step(t, dt) {
    if (!h) { h = new Hull(c, kind, bay); hulls.push(h); c.root.quaternion.copy(pose(bow, 20)); o = v.add(c.root, at); v.shadowFocus = o; rig(y, h, c.root.quaternion, 0.8); turn = setSky(v, { sun: [0.93, 0.15, 0.02], moon: { half: 66, hz: -1.5, tilt: -10, lat: -44, lon: 40, run: 0.12 }, earth: { half: 1.3, x: -0.66, y: 0.68, lat: 0, lon: 60 }, exposure: 2 }, fov); h.step({ ...PLAIN }, 0, v.sun, true); }
    h.step({ ...PLAIN, engine: t > 1.6 && t < 11.6 ? 1 : 0 }, dt, v.sun); const a = Math.max(0, t - 1.9), k = kind.bells[0], back = h.reach() * 1.75 + (k ? k.L : 0);
    at.copy(ahead(-0.10, 0.02, fov)).multiplyScalar(back * 1.42).addScaledVector(bow, 0.42 * a * a); put(o, h, at); const s = h.burn * 0.00035; v.camera.quaternion.setFromEuler(new THREE.Euler(Math.sin(t * 31) * s, Math.sin(t * 27 + 1) * s, 0)); turn(t);
  } };
};
/** Seen from far off, without a sound. */
const lost: Make = async (_w, y) => {
  const v = y.view, fov = 38; await v.load(['earth', 'moon']); let on = false, turn: (t: number) => void; const hulls: Hull[] = [];
  return { fov, exposure: 3.2, hulls, end: 11, off() { impact?.set(-1); }, step(t) {
    if (!on) {
      on = true; turn = setSky(v, { sun: [0.80, 0.30, -0.66], moon: { half: 38, x: 0.05, y: -1.72, lat: -5, lon: 178, roll: 15, run: 0.01 }, exposure: 3 }, fov); v.bodies.earth.visible = true; v.bodies.earth.position.set(-1.2e8, 1.5e8, 3.3e8); v.look.stars = 0.3; v.look.milkyWay = 0.006;
      if (!impact) { impact = new Impact(); v.far.add(impact.mesh); } const m = v.bodies.moon.position, d = ahead(-0.10, -0.14, fov), b = d.dot(m), g = d.clone().multiplyScalar(b - Math.sqrt(Math.max(0, b * b - m.lengthSq() + RM * RM))), down = g.clone().sub(m).normalize().dot(v.sun); impact.place(g, m, down < 0 ? 1 / Math.sqrt(1 - down * down) - 1 : 0, v.sun);
    }
    impact!.set(t < 10.95 ? t - 3.2 : -1); turn(t);
  } };
};
/** Port Authority. The last thing this camera sees. */
const arrived: Make = async (_w, y) => {
  const v = y.view, fov = 40, [c] = await Promise.all([y.get('tug', 0.5), v.load(['moon'])]); let h: Hull | null = null, o: SpaceObject, turn: (t: number) => void; const hulls: Hull[] = [];
  return { fov, exposure: 2.3, hulls, end: 11, step(t, dt) {
    if (!h) { h = new Hull(c, KIND.tug); hulls.push(h); o = v.add(c.root, new THREE.Vector3()); v.shadowFocus = o; turn = setSky(v, { sun: [-0.86, 0.34, 0.16], moon: { half: 58, hz: -7, tilt: 13, lat: 20, lon: 60, run: 0.05 }, exposure: 2 }, fov); h.step({ ...PLAIN }, 0, v.sun, true); h.noticed = true; h.search(v); }
    h.step({ ...PLAIN }, dt, v.sun); const s = smooth(0, 9.2, t), gap = 58 * (1 - s) ** 1.35, hit = Math.max(0, t - 8.7), sh = hit > 0 ? Math.exp(-hit * 4) * Math.sin(hit * 40) : 0;
    c.root.quaternion.copy(pose([0.10 * (1 - s) + 0.02, 0.05 * (1 - s), 1], 16 - 16 * s)); // her port and her two arms come to us
    const nose = (c.nodes.get('dock_main')?.position.x ?? 9.7) + 4.2; o.position.copy(ahead(0.10 * (1 - s), 0.06 + 0.05 * (1 - s), fov)).multiplyScalar(gap + 1.1).addScaledVector(along(h), -nose); v.camera.quaternion.setFromEuler(new THREE.Euler(sh * 0.012, sh * 0.02, sh * 0.01)); turn(t); v.look.dim = 1 - smooth(9.6, 10.6, t);
  } };
};
/** Another body, another address: her lamps come on. */
const moved: Make = async (w, y) => {
  const v = y.view, fov = 30, m = w.machines.find((x) => x.node === w.gateway.node || x.id === w.gateway.node), kind = KIND[m?.body.model ?? 'gateway-sat'], [c] = await Promise.all([y.get(kind.craft, kind.age), v.load(['moon'])]); let h: Hull | null = null, o: SpaceObject, turn: (t: number) => void; const hulls: Hull[] = [], at = new THREE.Vector3();
  return { fov, exposure: 2.2, hulls, end: 8, step(t, dt) {
    if (!h) { h = new Hull(c, kind); h.fit(w.gateway); rig(y, h, pose([-0.56, 0.08, 0.76], -18)); hulls.push(h); o = v.add(c.root, at); v.shadowFocus = o; turn = setSky(v, { sun: [-0.90, 0.30, -0.36], moon: { half: 15, x: 0.46, y: 0.12, lat: -12, lon: 60, roll: -15 }, exposure: 2, fill: 0.25 }, fov); h.step({ ...PLAIN, lights: false }, 0, v.sun, true); }
    h.aim = new THREE.Vector3(0.1, 0, 1); h.step({ ...PLAIN, lights: t > 1.8, dish: t > 2.4 }, dt, v.sun); h.noticed = t > 4; c.root.quaternion.copy(pose([-0.56 + t * 0.01, 0.08, 0.76], -18)); at.copy(ahead(-0.04, 0.02, fov)).multiplyScalar(h.reach() / ((1.4 + t * 0.03) * Math.tan((fov * DEG) / 2))); put(o, h, at); turn(t);
  } };
};

/** [craft, x, y, distance in metres, bow] */
const FLEET: readonly (readonly [Model, number, number, number, V3])[] = [
  ['tanker', -0.30, -0.27, 126, [0.70, 0.12, -0.60]], ['hauler', 0.44, 0.16, 250, [0.72, 0.14, -0.58]], ['longhaul', -0.24, 0.42, 400, [0.70, 0.12, -0.60]], ['tug', 0.60, -0.46, 105, [0.72, 0.10, -0.58]], ['shuttle', 0.10, -0.12, 78, [0.70, 0.14, -0.60]],
  ['tanker', 0.12, 0.56, 640, [0.70, 0.12, -0.60]], ['hauler', -0.72, 0.18, 720, [0.72, 0.12, -0.58]], ['tug', -0.10, 0.20, 420, [0.70, 0.12, -0.60]], ['hauler', 0.76, 0.58, 1100, [0.72, 0.12, -0.58]],
];
const fleet = (sky: Sky, end: number, state: (i: number, t: number) => Omit<BodyState, 'model'>): Make => async (_w, y) => {
  const v = y.view, fov = 32, seen = new Map<string, number>(), names = FLEET.map(([m]) => { const n = seen.get(m) ?? 0; seen.set(m, n + 1); return [KIND[m].craft, n ? String(n + 1) : ''] as const; }), crafts = await Promise.all([...names.map(([n, k], i) => y.get(n as CraftName, KIND[FLEET[i]![0]].age, k)), v.load(['moon', 'earth']).then(() => null)]);
  let on = false, turn: (t: number) => void; const hulls: Hull[] = [], os: SpaceObject[] = [], at = new THREE.Vector3();
  return { fov, exposure: sky.exposure, hulls, end, step(t, dt) {
    if (!on) { on = true; turn = setSky(v, sky, fov); FLEET.forEach(([m], i) => { const c = crafts[i]!, h = new Hull(c, KIND[m], null, i < 2); hulls.push(h); if (i < 4 && (sky.fill ?? 1) < 0.6) rig(y, h, pose(FLEET[i]![4], 20 + i * 17), 1.15, 2); os.push(v.add(c.root, at)); h.step(state(i, 0), 0, v.sun, true); }); v.shadowFocus = os[0]!; v.look.milkyWay = 0.006; }
    FLEET.forEach(([, x, yy, d, bow], i) => { const h = hulls[i]!, b = state(i, t); h.step(b, dt, v.sun); h.craft.root.quaternion.copy(pose(bow, 20 + i * 17)); at.copy(ahead(x, yy, fov)).multiplyScalar(d); put(os[i]!, h, at); os[i]!.position.addScaledVector(along(h), 0.5 * h.drift ** 2 * (0.7 + (i % 3) * 0.2) - t * 0.15); });
    v.camera.quaternion.setFromEuler(new THREE.Euler(0, t * -0.0018, 0)); turn(t);
  } };
};
const ORDER = [4, 0, 3, 1, 7, 2, 6, 5, 8];
const send = fleet({ sun: [0.86, 0.34, 0.20], earth: { half: 66, hz: -4, tilt: -9, lat: 24, lon: 8, run: 0.05 }, exposure: 2.0 }, 17, (i, t) => ({ ...PLAIN, engine: t > 2 + ORDER.indexOf(i) * 1.15 ? 1 : 0 }));
const erase = fleet({ sun: [-0.94, 0.16, -0.30], moon: { half: 60, hz: -5, tilt: 8, lat: 10, lon: -70, run: 0.04 }, earth: { half: 1.6, x: 0.46, y: 0.70, lat: 0, lon: 90 }, exposure: 2.7, fill: 0.22 }, 18, (i, t) => ({ ...PLAIN, lights: t < 2.5 + ORDER.indexOf(i) * 1.3 }));

/** Aft camera of the long hauler: her own spine, the engine behind it, and home getting smaller. */
const leave: Make = async (_w, y) => {
  const v = y.view, fov = 46, END = 24, kind = KIND.longhaul, [c] = await Promise.all([y.get('longhaul', kind.age), v.load(['earth', 'moon'])]); let h: Hull | null = null, o: SpaceObject, turn: (t: number) => void; const hulls: Hull[] = [], cam = new THREE.Vector3(47, 13.5, 8), aim = new THREE.Vector3(-1, -0.17, -0.02).normalize();
  const me: Stage = { fov, exposure: 2.2, hulls, end: END, step(t, dt) {
    if (!h) { h = new Hull(c, kind); hulls.push(h); c.root.quaternion.copy(look(aim, new THREE.Vector3(0, 1, 0)).invert()); o = v.add(c.root, new THREE.Vector3()); o.position.copy(cam).negate().applyQuaternion(c.root.quaternion); v.shadowFocus = o; turn = setSky(v, { sun: [-0.80, 0.50, 0.26], earth: { half: 9, x: -0.34, y: 0.42, lat: 16, lon: -40, roll: 14 }, moon: { half: 3.4, x: 0.46, y: 0.62, lat: 0, lon: 0 }, exposure: 2 }, fov); h.step({ ...PLAIN, engine: 1 }, 0, v.sun, true); v.look.milkyWay = 0.008; v.look.stars = 0.3; }
    h.step({ ...PLAIN, engine: t < END * 0.8 ? 1 : 0 }, dt, v.sun); const k = Math.exp(-3.1 * smooth(-4, END, t) + 0.25); for (const [n, half, R] of [['earth', 9, 6371000], ['moon', 3.4, RM]] as const) { const b = v.bodies[n]; b.position.setLength(R / Math.sin(half * k * DEG)); }
    const s = h.burn * 0.0003; v.camera.quaternion.setFromEuler(new THREE.Euler(Math.sin(t * 29) * s, Math.sin(t * 23 + 1) * s, 0)); turn(t); me.tear = smooth(END - 2.4, END - 0.3, t) * 0.9;
  } }; return me;
};
export const SCENES: Record<SceneName, Make> = { boot, 'odessa-burn': burnLow, 'odessa-lost': lost, arrived, moved, send, erase, leave };
