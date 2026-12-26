import * as THREE from 'three';
import { look, latLon, EARTH_RADIUS as RE, MOON_RADIUS as RM, SpaceView, dock, type CraftName, type SpaceObject } from '../space';
import type { Id, Machine, World } from '../sim/types';
import { place } from '../sim/place';
import { DEG, Hull, KIND, PLAIN, smooth, Yard } from './hull';

/**
 * Every shot is composed in the camera's own frame (x right, y up, -z ahead, metres, the camera at zero): the ship, the Moon, the Sun and the
 * Earth are put where the picture needs them, at their true sizes.
 */
export type V3 = readonly [number, number, number];
/** A planet. Low: its horizon stands `hz` degrees above the middle of the picture, leaning by `tilt`. Far: a disc at x, y (-1..1). `half`: half the angle it fills. */
export type Ball = { half: number; hz: number; tilt: number; lat: number; lon: number; roll?: number; run?: number } | { half: number; x: number; y: number; lat: number; lon: number; roll?: number; run?: number };
export interface Comp { fov: number; /** middle of the hull, -1..1, and how much of half the height she fills */ x: number; y: number; fill: number; bow: V3; roll: number }
export interface Sky { sun: V3; moon?: Ball; earth?: Ball; exposure: number; /** light from the ground side, 1 = as usual; less = a night side for the lamps */ fill?: number; /** strength of her work lamps */ wash?: number }

export const pose = (bow: V3 | THREE.Vector3, roll: number): THREE.Quaternion => { const x = (bow instanceof THREE.Vector3 ? bow.clone() : new THREE.Vector3(...bow)).normalize(), z = x.clone().cross(new THREE.Vector3(0, 1, 0)).normalize(), y = z.clone().cross(x); return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), roll * DEG)); };
export const SIDE = 1.6;
export const ahead = (x: number, y: number, fov: number): THREE.Vector3 => { const t = Math.tan((fov * DEG) / 2); return new THREE.Vector3(x * t * SIDE, y * t, -1).normalize(); };

/** What is played: steps every frame, puts things where they belong. */
export interface Stage { fov: number; exposure: number; hulls: Hull[]; /** seconds, for scenes */ end?: number; /** slipping bands, 0..1 */ tear?: number; off?(): void; step(t: number, dt: number): void }

// ------------------------------------------------------------------ hand-made pictures

const S = 30; // a long lens
/** How each hull is best seen: [bow, roll, fill, x, y]. The side with the light on it, never flat from the side. */
const POSES: Record<CraftName, Comp[]> = {
  hauler: [{ fov: S, x: -0.02, y: 0.06, fill: 1.94, bow: [0.80, 0.16, 0.50], roll: 14 }, { fov: S, x: 0.05, y: 0.05, fill: 2.05, bow: [-0.74, 0.20, 0.58], roll: -150 }],
  tanker: [{ fov: S, x: 0.02, y: 0.08, fill: 1.80, bow: [-0.78, 0.06, 0.58], roll: 24 }, { fov: S, x: 0, y: 0.06, fill: 1.86, bow: [0.74, 0.20, 0.52], roll: -30 }],
  longhaul: [{ fov: S, x: -0.03, y: 0.08, fill: 1.86, bow: [0.78, 0.20, 0.52], roll: 30 }, { fov: S, x: 0.02, y: 0.05, fill: 1.91, bow: [-0.72, 0.24, 0.56], roll: 18 }],
  tug: [{ fov: S, x: 0.02, y: 0.02, fill: 1.84, bow: [-0.62, -0.08, 0.72], roll: 22 }, { fov: S, x: -0.04, y: 0.05, fill: 1.91, bow: [0.70, 0.18, 0.60], roll: -24 }],
  shuttle: [{ fov: S, x: 0.02, y: 0.04, fill: 1.64, bow: [-0.70, 0.10, 0.62], roll: 18 }, { fov: S, x: -0.02, y: 0.04, fill: 1.64, bow: [0.72, 0.05, 0.60], roll: -14 }],
  station: [{ fov: S, x: 0.02, y: 0.02, fill: 1.45, bow: [0.72, -0.10, 0.66], roll: 32 }, { fov: S, x: -0.06, y: 0.04, fill: 1.40, bow: [0.70, 0.05, 0.70], roll: 38 }],
  gateway: [{ fov: S, x: -0.02, y: 0.02, fill: 1.94, bow: [0.52, 0.04, 0.80], roll: 22 }, { fov: S, x: 0.04, y: 0.04, fill: 1.94, bow: [-0.60, 0.10, 0.74], roll: -20 }],
  relay: [{ fov: S, x: 0.02, y: 0.03, fill: 1.88, bow: [-0.55, 0.06, 0.78], roll: -24 }, { fov: S, x: -0.03, y: 0.02, fill: 1.88, bow: [0.60, -0.05, 0.74], roll: 26 }],
  weather: [{ fov: S, x: -0.02, y: 0.05, fill: 1.86, bow: [0.66, -0.06, 0.70], roll: 24 }, { fov: S, x: 0.03, y: 0.04, fill: 1.86, bow: [-0.70, 0.08, 0.62], roll: -26 }],
  depot: [{ fov: S, x: 0.0, y: 0.05, fill: 1.86, bow: [0.74, 0.12, 0.58], roll: 26 }, { fov: S, x: 0.02, y: 0.05, fill: 1.86, bow: [-0.76, 0.10, 0.56], roll: -24 }],
  dish: [{ fov: 34, x: 0.06, y: 0.02, fill: 1.00, bow: [0.62, 0, 0.78], roll: 0 }],
  bay: [],
};
type Zone = 'lowMoon' | 'highMoon' | 'lowEarth' | 'highEarth' | 'between' | 'ground' | 'snow';
const SKIES: Record<Zone, Sky[]> = {
  lowMoon: [
    { sun: [-0.62, 0.44, 0.66], moon: { half: 62, hz: -4.5, tilt: 9, lat: -24, lon: 18, run: 0.05 }, exposure: 2.39 },
    { sun: [0.66, 0.36, 0.66], moon: { half: 60, hz: -3, tilt: -11, lat: 32, lon: -40, run: 0.05 }, earth: { half: 1.05, x: -0.62, y: 0.66, lat: 10, lon: 20 }, exposure: 2.51 },
    { sun: [-0.76, 0.28, 0.58], moon: { half: 58, hz: -1.5, tilt: 16, lat: -52, lon: 100, run: 0.05 }, exposure: 2.62 },
  ],
  highMoon: [
    { sun: [-0.84, 0.42, 0.30], moon: { half: 14, x: 0.42, y: 0.10, lat: -12, lon: 18, roll: -15 }, exposure: 2.51, fill: 0.7 },
    { sun: [0.80, 0.38, 0.40], moon: { half: 17, x: -0.52, y: -0.34, lat: 14, lon: -28, roll: 24 }, earth: { half: 1.1, x: 0.72, y: 0.62, lat: 0, lon: -60 }, exposure: 2.51, fill: 0.6 },
    { sun: [-0.88, 0.30, -0.20], moon: { half: 11, x: 0.56, y: -0.42, lat: 30, lon: 70, roll: -10 }, exposure: 2.6, fill: 0.35 },
    { sun: [0.86, 0.26, -0.34], moon: { half: 26, x: -0.60, y: 0.40, lat: -30, lon: -70, roll: 12 }, exposure: 2.6, fill: 0.3 },
  ],
  lowEarth: [
    { sun: [-0.58, 0.50, 0.64], earth: { half: 68, hz: -3.5, tilt: 8, lat: 18, lon: -62, run: 0.06 }, exposure: 2.17 },
    { sun: [0.70, 0.34, 0.62], earth: { half: 66, hz: -2, tilt: -12, lat: 30, lon: 30, run: 0.06 }, exposure: 2.28 },
    { sun: [-0.80, 0.22, 0.52], earth: { half: 64, hz: -1, tilt: 14, lat: -10, lon: 128, run: 0.06 }, exposure: 2.39 },
  ],
  highEarth: [
    { sun: [-0.62, 0.42, 0.66], earth: { half: 16, x: 0.36, y: -0.06, lat: 22, lon: -20, roll: 18, run: 0.02 }, exposure: 2.22 },
    { sun: [0.68, 0.36, 0.64], earth: { half: 20, x: -0.44, y: -0.46, lat: 8, lon: 100, roll: -20, run: 0.02 }, exposure: 2.28 },
  ],
  between: [
    { sun: [-0.62, 0.42, 0.66], moon: { half: 6.5, x: 0.60, y: 0.40, lat: 4, lon: 24, roll: 12 }, exposure: 2.51 },
    { sun: [0.66, 0.38, 0.66], earth: { half: 5.5, x: -0.60, y: 0.42, lat: 14, lon: -80, roll: 16 }, exposure: 2.39 },
  ],
  /** Far north on Earth, before the sun is up: air over the horizon, no Earth in the sky. */
  snow: [{ sun: [-0.80, 0.10, -0.52], exposure: 2.5, fill: 1.5, wash: 1 }],
  ground: [{ sun: [-0.72, 0.30, 0.52], earth: { half: 2.4, x: -0.58, y: 0.56, lat: 10, lon: 10 }, exposure: 2.28 }],
};
/** Pictures made by hand for the ones the story sends you to. Most have the Sun behind or beside them, so that their own lamps count. */
const SHOTS: Record<string, { comp?: Partial<Comp>; sky?: Sky }> = {
  gateway: { sky: { sun: [-0.86, 0.36, 0.34], moon: { half: 60, hz: -5.5, tilt: 9, lat: -24, lon: 18, run: 0.05 }, earth: { half: 1.05, x: 0.66, y: 0.60, lat: 10, lon: 20 }, exposure: 2.45, fill: 0.6 } },
  test3: { comp: { x: 0.03, y: 0.05, fill: 2.0, bow: [0.56, 0.02, 0.80], roll: 24 }, sky: { sun: [0.82, 0.38, -0.44], moon: { half: 19, x: -0.56, y: -0.30, lat: 14, lon: -28, roll: 24 }, earth: { half: 1.1, x: 0.74, y: 0.64, lat: 0, lon: -60 }, exposure: 2.9, fill: 0.2 } },
  halcyon: { comp: { x: -0.02, y: 0.10, fill: 1.90, bow: [0.60, -0.10, 0.74], roll: 24 }, sky: { sun: [0.90, 0.34, 0.24], moon: { half: 50, hz: -6, tilt: -12, lat: 32, lon: -40, run: 0.05 }, exposure: 2.5, fill: 0.35 } },
  marlene: { comp: { x: -0.02, y: -0.10, fill: 1.84, bow: [0.80, 0.16, 0.50], roll: 14 }, sky: { sun: [-0.84, 0.40, 0.30], moon: { half: 24, x: 0.52, y: -0.62, lat: -12, lon: 18, roll: -15 }, exposure: 2.5, fill: 0.5 } },
  odessa: { sky: { sun: [0.90, 0.30, -0.12], moon: { half: 21, x: -0.50, y: 0.10, lat: -40, lon: 60, roll: 10 }, exposure: 2.55, fill: 0.3 } },
  olga: { sky: { sun: [-0.62, 0.42, 0.64], moon: { half: 8, x: 0.62, y: 0.42, lat: -12, lon: 18, roll: -15 }, exposure: 2.5 } },
  lark: { comp: { x: -0.02, y: 0.03, fill: 1.72, bow: [0.76, 0.02, 0.56], roll: 6 }, sky: { sun: [0.78, 0.36, -0.52], earth: { half: 21, x: -0.40, y: -0.36, lat: 24, lon: 10, roll: -20, run: 0.02 }, exposure: 2.5, fill: 0.22, wash: 0.42 } },
  threshold: { sky: { sun: [0.88, 0.34, 0.34], moon: { half: 17, x: -0.52, y: -0.34, lat: 14, lon: -28, roll: 24 }, exposure: 2.5, fill: 0.45 } },
  settlement: { sky: { sun: [-0.80, 0.30, -0.42], earth: { half: 24, x: 0.52, y: -0.50, lat: 34, lon: 20, roll: 18, run: 0.02 }, exposure: 2.5, fill: 0.4 } },
  tallow: { sky: { sun: [-0.88, 0.26, -0.16], moon: { half: 5, x: 0.60, y: 0.44, lat: 4, lon: 24, roll: 12 }, exposure: 2.6, fill: 0.4 } },
  kite1: { comp: { bow: [0.60, 0.06, 0.76], roll: 20 }, sky: { sun: [0.90, 0.24, 0.06], moon: { half: 4, x: -0.60, y: 0.46, lat: 4, lon: 24 }, exposure: 2.7, fill: 0.3 } },
  dispatch: { sky: { sun: [-0.84, 0.26, -0.44], earth: { half: 3.2, x: 0.62, y: 0.46, lat: 14, lon: -80 }, exposure: 2.6, fill: 0.2 } },
};
const HUNT: Sky = { sun: [-0.82, 0.36, -0.44], moon: { half: 56, hz: -7, tilt: -12, lat: 22, lon: 60, run: 0.05 }, exposure: 2.6, fill: 0.3 };
/** For the tuning page. */
export const TABLE = { POSES, SKIES, SHOTS };

export const hash = (s: string): number => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return (h ^ (h >>> 13)) >>> 0; };
const zone = (w: World, id: Id, deep = 0): Zone => {
  const n = w.nodes.find((x) => x.id === id), p = n?.path; if (!p) return 'highMoon'; if (n.kind === 'ground' || p.t === 'ground') return p.t === 'ground' && p.body === 'earth' ? 'snow' : 'ground';
  if (p.t === 'orbit') { const b = w.bodies.find((x) => x.id === p.round); if (!b) return deep < 3 ? zone(w, p.round, deep + 1) : 'highMoon'; return b.id === 'moon' ? (p.r < b.r * 1.75 ? 'lowMoon' : 'highMoon') : p.r < b.r * 1.6 ? 'lowEarth' : 'highEarth'; }
  const at = place(w, id); for (const b of w.bodies) { const d = Math.hypot(at[0] - b.at[0], at[1] - b.at[1]) / b.r; if (d < 1.75) return b.id === 'moon' ? 'lowMoon' : 'lowEarth'; if (d < 3) return b.id === 'moon' ? 'highMoon' : 'highEarth'; }
  return 'between';
};

// ------------------------------------------------------------------ putting it together

export function clear(v: SpaceView, hulls: readonly Hull[]): void {
  for (const h of hulls) h.leave(); for (const o of [...v.objects]) v.remove(o); v.shadowFocus = null; v.bodies.moon.visible = v.bodies.earth.visible = false; if (haze) haze.visible = false; v.eye.set(0, 0, 0); v.camera.quaternion.identity();
  Object.assign(v.look, { grain: 0.013, vignette: 0.3, bloom: 0.045, glare: 1, contrast: 1.34, saturation: 0.9, telescope: 0, stars: 0.24, milkyWay: 0.004, cityLights: 0.16 });
}
/** Metal in space is black where nothing is reflected. A film crew would hang a sheet: a weak light from the ground side, a cold edge from behind. */
const sheet = new THREE.DirectionalLight(0xe6dccf, 0.55), edge = new THREE.DirectionalLight(0xbfd2ea, 1.1);
function lamps(v: SpaceView, s: Sky): void { v.sunLight.intensity = Math.PI * 1.65; sheet.intensity = 0.55 * (s.fill ?? 1); edge.intensity = 1.1 * Math.min(1, 0.45 + 0.55 * (s.fill ?? 1)); sheet.position.set(-s.sun[0] * 0.5, -0.45, 0.9); edge.position.set(-s.sun[0], 0.35, -0.75); v.scene.add(sheet, edge); }
export function setSky(v: SpaceView, s: Sky, fov: number): (t: number, ship?: THREE.Vector3) => void {
  v.sun.set(...s.sun).normalize(); lamps(v, s); const turns: ((t: number) => void)[] = [];
  for (const [name, b, R] of [['moon', s.moon, RM], ['earth', s.earth, RE]] as const) {
    const o = v.bodies[name]; o.visible = !!b; if (!b) continue; let d: THREE.Vector3;
    if ('hz' in b) { const a = (b.half - b.hz) * DEG, k = b.tilt * DEG; d = new THREE.Vector3(Math.sin(a) * Math.sin(k), -Math.sin(a) * Math.cos(k), -Math.cos(a)); } else d = ahead(b.x, b.y, fov);
    o.position.copy(d).multiplyScalar(R / Math.sin(b.half * DEG)); const n = latLon(b.lat, b.lon), a = look(n.clone().negate(), new THREE.Vector3(0, 1, 0)), r = (b.roll ?? 0) * DEG;
    // the wanted place on the ground faces us, north up, then rolled
    const base = look(d, Math.abs(d.y) > 0.9 ? new THREE.Vector3(Math.sin(r), 0, -Math.cos(r)) : new THREE.Vector3(Math.sin(r), Math.cos(r), 0)).multiply(a.invert()), axis = d.clone().negate().cross(new THREE.Vector3(0.55, 0, -0.84)).normalize(), run = b.run ?? 0.004;
    turns.push((t) => o.rotation.setFromAxisAngle(axis, -t * run * DEG).multiply(base));
  }
  const f = (t: number): void => { for (const g of turns) g(t); }; f(0); return f;
}

/** The boat of the Port Authority: she shows us her nose. */
const COMING: Comp = { fov: S, x: 0.0, y: 0.06, fill: 1.9, bow: [0.58, 0.10, 0.80], roll: 38 };
/** Where the lens stands: 0 = far off, 1 = her own camera. */
export interface Lens { zoom: number }
export async function live(w: World, yard: Yard, m: Machine, node: Id, now: () => World, lens: Lens): Promise<Stage> {
  const v = yard.view, b = m.body, kind = KIND[b.model], seed = hash(node), where = zone(w, node), z: Zone = b.model === 'dish' ? where === 'snow' ? 'snow' : 'ground' : where, stands = z === 'ground' || z === 'snow', poses = POSES[kind.craft], c: Comp = { ...poses[seed % poses.length]!, ...SHOTS[node]?.comp, ...(w.nodes.find((x) => x.id === node)?.kind === 'interceptor' ? COMING : null) }, skies = SKIES[stands && b.model !== 'dish' ? 'lowMoon' : z], shot = SHOTS[node], hunter = w.nodes.find((x) => x.id === node)?.kind === 'interceptor', sky = hunter ? HUNT : shot?.sky ?? skies[(seed >>> 4) % skies.length]!;
  const other = w.machines.find((x) => x.id === (b.dockedTo ?? b.beside) || x.node === (b.dockedTo ?? b.beside)), side: CraftName | null = b.beside || (b.dockedTo && !other) ? 'tug' : other && b.dockedTo ? KIND[other.body.model].craft : null, twin = side === kind.craft ? '2' : '';
  const [craft, bay, mate] = await Promise.all([yard.get(kind.craft, kind.age), kind.craft === 'hauler' ? yard.get('bay', 0.25) : null, side ? yard.get(side, 0.4, twin) : null, v.load([...(sky.moon || b.model === 'dish' && z !== 'snow' ? ['moon' as const] : []), ...(sky.earth ? ['earth' as const] : [])])]);
  return { fov: c.fov, exposure: sky.exposure, ...build() };

  function build(): Pick<Stage, 'step' | 'hulls'> {
    // built when it is this stage's turn: `step` at time 0 puts everything in
    const hulls: Hull[] = []; let h: Hull | null = null, g: Hull | null = null, o: SpaceObject, o2: SpaceObject | null = null, turn: (t: number) => void, first = true;
    const base = pose(c.bow, c.roll), face = (Math.atan2(c.bow[2], c.bow[0]) * 2 - Math.PI), at = new THREE.Vector3(), q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0);
    const gap = new THREE.Vector3(), rel = new THREE.Quaternion(); let floor: SpaceObject | null = null, close = 0;
    return { hulls, step(t, dt) {
      const world = now(), mm = world.machines.find((x) => x.id === m.id) ?? m, body = mm.body;
      if (!h) {
        h = new Hull(craft, kind, bay); hulls.push(h); o = v.add(craft.root, at); v.shadowFocus = o; turn = setSky(v, sky, c.fov); h.q.copy(base); h.light(v, new THREE.Vector3(0, 0, 1).applyQuaternion(base.clone().invert()), sky.wash ?? ((sky.fill ?? 1) < 0.7 ? 1 : 0.7)); if (hunter) h.search(v);
        if (mate && side) {
          g = new Hull(mate, KIND[side === 'tug' ? 'tug' : (Object.keys(KIND) as (keyof typeof KIND)[]).find((k) => KIND[k].craft === side)!]); hulls.push(g);
          if (b.dockedTo && craft.nodes.has('dock_main') && mate.nodes.has('dock_main')) { craft.root.quaternion.identity(); craft.root.position.set(0, 0, 0); gap.copy(dock(mate, craft, new THREE.Vector3(), 0, 0.6)); rel.copy(mate.root.quaternion); }
          else { if (bay) { gap.set(47, 17, 25); rel.setFromEuler(new THREE.Euler(0.5, Math.PI + 0.35, 0.28)); } else { gap.set(8, 4, h.reach() * 0.3 + 18); rel.setFromEuler(new THREE.Euler(0.35, Math.PI - 0.3, 0)); } }
          o2 = v.add(mate.root, at);
        }
        if (stands) floor = v.add(ground(z === 'snow'), at, 0.2); if (z === 'snow') air(v).visible = true;
      }
      const isGw = kind.craft === 'gateway'; if (hunter) h.noticed = true; if (isGw) h.fit(node === world.gateway.node ? world.gateway : null);
      h.aim = new THREE.Vector3(0.12, 0.05, 1); const fresh = first; h.step(body, dt, v.sun, first); first = false;
      const sway = stands ? 0 : 1, yaw = h.swing(body.heading === undefined || !sway ? 0 : face + ((body.heading % 40) - 20) * 0.012, dt, fresh), a = q.setFromAxisAngle(Y, yaw + (Math.sin(t / 19 + seed) * 4.2 + Math.sin(t / 7.3) * 0.5) * DEG * sway).multiply(base);
      close += ((bay && body.bay === 'open' && h.cargo < 60 ? 1 : 0) - close) * (1 - Math.exp(-dt * 0.7)); const hunt = hunter && world.hunt ? 0.16 + 0.84 * Math.min(1, Math.max(0, (world.now - world.hunt.start) / Math.max(1, world.hunt.arrival - world.hunt.start))) ** 1.6 : 1, push = (1 + 0.035 * Math.sin(t / 23)) * (1 + 1.5 * close) * hunt, d = h.reach() / (c.fill * lens.zoom * push * Math.tan((c.fov * DEG) / 2)), k = smooth(0.2, 0.9, lens.zoom);
      at.copy(ahead(c.x * k + 0.02 * Math.sin(t / 11), c.y * k + 0.015 * Math.sin(t / 8.3 + 1), c.fov)).multiplyScalar(d);
      h.turn(a); craft.root.quaternion.copy(h.q); o.position.copy(h.craft.centre).lerp(new THREE.Vector3(22, 5, 12), close).applyQuaternion(h.q).negate().add(at);
      if (h.drift > 0) o.position.addScaledVector(new THREE.Vector3(1, 0, 0).applyQuaternion(h.q), h.reach() * 0.62 * (1 - Math.exp(-((h.drift / 11) ** 2)))); // she pulls away, the lens follows
      if (g && o2) {
        g.step({ ...PLAIN, lights: true }, dt, v.sun, t === 0); const docked = !!b.dockedTo; mate!.root.quaternion.copy(h.q).multiply(rel); if (!docked) mate!.root.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(Y, Math.sin(t / 13) * 0.05));
        o2.position.copy(gap); if (!docked) o2.position.y += Math.sin(t / 9) * 0.8; o2.position.applyQuaternion(h.q).add(o.position);
      }
      if (floor) { floor.object.quaternion.copy(craft.root.quaternion); floor.position.copy(o.position); }
      turn(t + h.drift * h.drift * 0.05);
    } };
  }
}

/** Air: what a sky has on Earth. Light over the horizon that is strongest where the sun will come up, and nothing overhead. */
let haze: THREE.Mesh | null = null;
function air(v: SpaceView): THREE.Mesh {
  if (haze) return haze; haze = new THREE.Mesh(new THREE.SphereGeometry(9, 48, 24), new THREE.ShaderMaterial({ side: THREE.BackSide, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uSun: { value: v.sun } },
    vertexShader: 'varying vec3 vD; void main(){ vD=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: 'uniform vec3 uSun; varying vec3 vD; void main(){ vec3 d=normalize(vD); float h=max(d.y+0.02,0.0), s=0.5+0.5*dot(normalize(d.xz+1e-4),normalize(uSun.xz)); vec3 c=vec3(0.010,0.024,0.056)*exp(-h*2.2)+vec3(0.028,0.050,0.080)*exp(-h*7.0)*(0.35+s)+vec3(0.20,0.085,0.030)*exp(-h*16.0)*s*s*s; gl_FragColor=vec4(c,1.0); }' }));
  haze.frustumCulled = false; haze.renderOrder = 30; v.far.add(haze); return haze;
}
/** Snow in place of dust, and the wind has filled the craters. */
let snow: THREE.Mesh | null = null;
function field(): THREE.Mesh {
  if (snow) return snow; const geo = new THREE.PlaneGeometry(2, 2, 200, 200).rotateX(-Math.PI / 2), p = geo.attributes.position as THREE.BufferAttribute, R = 2600;
  for (let i = 0; i < p.count; i++) { const u = p.getX(i), k = p.getZ(i), x = Math.sign(u) * Math.abs(u) ** 2.4 * R, z = Math.sign(k) * Math.abs(k) ** 2.4 * R, l = Math.hypot(x, z), hill = Math.max(0, Math.sin(x * 0.0031 + 1.3) * Math.cos(z * 0.0027 + 0.4) + 0.22 * Math.sin(x * 0.006 - z * 0.005 + 2)) * 90 * smooth(320, 1500, l); p.setXYZ(i, x, hill + (Math.sin(x * 0.06 + z * 0.021) * 0.30 + Math.sin(x * 0.19 - z * 0.13 + Math.sin(z * 0.05)) * 0.07) * smooth(9, 40, l) - 0.1, z); }
  geo.computeVertexNormals(); snow = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xaebccb, roughness: 0.92, metalness: 0 })); snow.receiveShadow = true; snow.castShadow = false; return snow;
}

/** A patch of the Moon for the ground dish to stand on: low swells, craters, boulders. */
let plain: THREE.Mesh | null = null;
export function ground(white = false): THREE.Mesh {
  if (white) return field(); if (plain) return plain; const N = 220, R = 900, geo = new THREE.PlaneGeometry(2, 2, N, N).rotateX(-Math.PI / 2), p = geo.attributes.position as THREE.BufferAttribute; let s = 9; const rnd = (): number => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  const holes = Array.from({ length: 260 }, () => { const r = 2.5 + 60 * rnd() ** 5, a = rnd() * 6.283, d = 20 + r * 1.6 + 700 * rnd() ** 1.6; return [Math.cos(a) * d, Math.sin(a) * d, r] as const; });
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i), k = p.getZ(i), x = Math.sign(u) * Math.abs(u) ** 2.2 * R, zz = Math.sign(k) * Math.abs(k) ** 2.2 * R, l = Math.hypot(x, zz); let y = (Math.sin(x * 0.011 + 1) * Math.cos(zz * 0.013) * 7 + Math.sin(x * 0.047 + zz * 0.031) * 1.1 + Math.sin(x * 0.17 - zz * 0.13) * 0.16) * smooth(14, 90, l) - 0.1 - l * l * 0.00003;
    for (const [cx, cz, r] of holes) { const d = Math.hypot(x - cx, zz - cz) / r; if (d < 2) y += r * 0.2 * (d < 1 ? d * d * 1.25 - 1 : 0.25 * (2 - d) ** 2); } p.setXYZ(i, x, y, zz);
  }
  geo.computeVertexNormals(); plain = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0x6d6963, roughness: 1, metalness: 0 })); plain.receiveShadow = true; plain.castShadow = true;
  const t = new THREE.TextureLoader().load('./assets/space/moon_detail.webp', (x) => { x.wrapS = x.wrapT = THREE.RepeatWrapping; x.repeat.set(60, 60); x.anisotropy = 8; }); (plain.material as THREE.MeshStandardMaterial).bumpMap = t; (plain.material as THREE.MeshStandardMaterial).bumpScale = 1.1; return plain;
}
