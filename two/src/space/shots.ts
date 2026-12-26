import * as THREE from 'three';
import type { Quality, SoundCue, SpaceShotName, SpaceShots } from '../app/types';
import { keepRenderer, look, latLon, MOON_RADIUS as RM, SpaceView, type SpaceObject } from './SpaceView';
import { dock as dockAt, HullMaterials, loadCraft, type Craft, type CraftName } from './spacecraft';
import { Burner, Impact, type Bell } from './effects';

/**
 * The full-screen shots. Every shot is composed in the camera's own frame (x right, y up, -z ahead, metres, the camera at zero):
 * the ship, the Moon, the Sun and the Earth are put where the picture needs them, at their true sizes.
 */
type V3 = readonly [number, number, number];
interface Moon { x: number; y: number; /** half of the angle it fills, degrees */ half: number; lat: number; lon: number; roll: number }
interface Comp {
  fov: number;
  /** where the middle of the hull is, -1..1, and how much of half the picture's height its bounding ball fills */
  x: number; y: number; fill: number;
  /** where the bow points, and the roll about that axis (degrees) */
  bow: V3; roll: number;
  /** coning of a dead ship: half angle, degrees a second of the cone and of the spin */
  cone: number; swing: number; spin: number;
  sun: V3; moon: Moon | null; earth: { x: number; y: number } | null; exposure: number;
}
interface Hull { craft: CraftName; age: number; bells: readonly Bell[] }
const HULLS: Record<string, Hull> = {
  kestrel: { craft: 'tanker', age: 1, bells: [{ p: [-18.2, 0, 0], L: 7.2, re: 3.1, rt: 0.75 }] },
  'anna-merrill': { craft: 'hauler', age: 0.9, bells: [90, 210, 330].map((a): Bell => ({ p: [-48.6, Math.sin(a * Math.PI / 180) * 2.9, -Math.cos(a * Math.PI / 180) * 2.9], L: 4.6, re: 1.75, rt: 0.46 })) },
  tallow: { craft: 'longhaul', age: 0.8, bells: [{ p: [-48.2, 0, 0], L: 6.2, re: 2.3, rt: 0.5 }] },
  threshold: { craft: 'station', age: 0.35, bells: [] },
};
const hullOf = (ship: string): Hull => HULLS[ship] ?? HULLS.kestrel!;

const TITLE: Comp = { fov: 30, x: 0.26, y: 0.10, fill: 1.2, bow: [-0.80, 0.24, 0.55], roll: -44, cone: 7, swing: 2.2, spin: 0.9, sun: [0.80, 0.42, 0.42], moon: { x: 0.62, y: 0.16, half: 13, lat: -18, lon: 24, roll: 20 }, earth: null, exposure: 2.3 };
const APPROACH: Record<string, Comp> = {
  kestrel: { fov: 30, x: 0.02, y: 0.06, fill: 1.3, bow: [-0.80, -0.10, 0.50], roll: -52, cone: 9, swing: 2.6, spin: 1.1, sun: [-0.50, 0.40, 0.80], moon: { x: 0.10, y: -2.35, half: 28, lat: -30, lon: -20, roll: 10 }, earth: { x: -0.72, y: 0.62 }, exposure: 2.2 },
  'anna-merrill': { fov: 32, x: -0.03, y: 0.02, fill: 1.3, bow: [0.86, 0.15, 0.42], roll: -20, cone: 5, swing: 1.6, spin: -0.8, sun: [-0.42, 0.52, 0.62], moon: { x: -0.80, y: 0.42, half: 12, lat: 8, lon: 70, roll: -30 }, earth: null, exposure: 2.2 },
  tallow: { fov: 30, x: -0.05, y: 0.09, fill: 1.24, bow: [0.78, 0.22, 0.52], roll: 30, cone: 6, swing: 1.9, spin: 0.7, sun: [-0.80, 0.30, 0.42], moon: { x: 0.35, y: -2.7, half: 32, lat: 40, lon: -60, roll: 0 }, earth: { x: -0.68, y: 0.60 }, exposure: 2.4 },
  threshold: { fov: 30, x: 0.02, y: 0.02, fill: 0.92, bow: [0.72, -0.10, 0.66], roll: 32, cone: 2.5, swing: 1.1, spin: 0.35, sun: [-0.72, 0.46, 0.40], moon: { x: 0.42, y: 0.10, half: 21, lat: -12, lon: 18, roll: -15 }, earth: null, exposure: 2.2 },
};
const STATION: Comp = { fov: 30, x: -0.10, y: 0.04, fill: 0.80, bow: [0.70, 0.05, 0.70], roll: 38, cone: 2, swing: 0.9, spin: 0.25, sun: [0.78, 0.36, 0.44], moon: { x: 0.18, y: -0.10, half: 24, lat: -4, lon: 30, roll: 10 }, earth: null, exposure: 2.4 };
/** For the tuning page. */
export const COMPS: Record<string, Comp> = { title: TITLE, station: STATION, ...APPROACH };
const TELE: Pick<Comp, 'fov' | 'x' | 'y' | 'fill' | 'moon' | 'earth' | 'exposure'> = { fov: 0.12, x: 0, y: 0, fill: 0.78, moon: null, earth: null, exposure: 2.6 };

const SIDE = 1.62; // half width the compositions were made for, in half heights
const DEG = Math.PI / 180, clamp01 = (x: number): number => Math.min(1, Math.max(0, x)), smooth = (a: number, b: number, x: number): number => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
/** Orientation with +X along `bow` and +Y as near to the top of the picture as it goes, then rolled. */
function pose(bow: V3, roll: number): THREE.Quaternion { const X = new THREE.Vector3(...bow).normalize(), Z = X.clone().cross(new THREE.Vector3(0, 1, 0)).normalize(), Y = Z.clone().cross(X); return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z)).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), roll * DEG)); }
const ahead = (x: number, y: number, fov: number, side = 16 / 9): THREE.Vector3 => { const t = Math.tan(fov * DEG / 2); return new THREE.Vector3(x * t * side, y * t, -1).normalize(); };

export interface Shots extends SpaceShots {
  onCue?: (c: SoundCue) => void;
  setQuality(q: Quality): void;
  /** For tests: the view behind the shots, once one was asked for. */
  view(): SpaceView | null;
  dispose(): void;
}
interface Running { fov: number; exposure: number; end: number; step(t: number): void }

export function createSpaceShots(renderer: THREE.WebGLRenderer, o: { assets?: string; quality?: Quality } = {}): Shots {
  const assets = o.assets ?? './assets/space/';
  let quality: Quality = o.quality ?? 'high', V: SpaceView | null = null, lib: HullMaterials | null = null, impact: Impact | null = null;
  const crafts = new Map<string, Promise<Craft>>(), here = new Set<Craft>(), burners = new Map<Craft, Burner>();
  let run: Running | null = null, t = 0, ticket = 0, loading: SpaceShotName | null = null, shown = false, cold = 0;
  let rect: { x: number; y: number; w: number; h: number } | null = null; const lens = { x: 0, y: 0, k: 1 };

  const tune = (): void => { if (!V) return; V.setSamples(quality === 'low' ? 0 : quality === 'medium' ? 2 : 4); V.setShadowSize(quality === 'low' ? 1024 : 2048); V.maxRows = quality === 'low' ? 720 : quality === 'medium' ? 1080 : 1300; };
  const view = (): SpaceView => {
    if (!V) keepRenderer(renderer, () => { V = new SpaceView(renderer, { assets, earth: '1k', milky: false }); lib = new HullMaterials(assets, Math.min(8, renderer.capabilities.getMaxAnisotropy()), 512); impact = new Impact(); V.far.add(impact.mesh); tune(); });
    return V!;
  };
  const craft = (name: CraftName, age: number): Promise<Craft> => { let p = crafts.get(name); if (!p) { p = loadCraft(view(), lib!, name, assets, age); crafts.set(name, p); p.catch(() => crafts.delete(name)); } return p; };

  /** The whole picture belongs in the free rectangle: turn the lens towards its middle and widen it until everything fits. */
  const aim = (snap: boolean, dt = 0): void => {
    const c = renderer.domElement, W = c.clientWidth || innerWidth, H = c.clientHeight || innerHeight, r = rect ?? { x: 0, y: 0, w: W, h: H }, e = snap ? 1 : 1 - Math.exp(-6 * dt);
    const x = (2 * r.x + r.w) / W - 1, y = 1 - (2 * r.y + r.h) / H, k = Math.max(H / Math.max(40, r.h), SIDE * H / Math.max(40, r.w));
    lens.x += (x - lens.x) * e; lens.y += (y - lens.y) * e; lens.k += (k - lens.k) * e;
  };
  const setLens = (fov: number): void => { V!.shift.set(lens.x, lens.y); V!.camera.fov = 2 * Math.atan(Math.tan(fov * DEG / 2) * lens.k) / DEG; };

  const clear = (v: SpaceView): void => { for (const s of [...v.objects]) v.remove(s); for (const c of here) { c.root.removeFromParent(); c.lights = c.windows = c.floods = 0; } here.clear(); for (const b of burners.values()) b.dispose(); burners.clear(); for (const l of extra.children) if (l instanceof THREE.SpotLight) l.dispose(); extra.clear(); extra.removeFromParent(); impact!.set(-1); v.shadowFocus = null; v.bodies.moon.visible = v.bodies.earth.visible = false; Object.assign(v.look, { grain: 0.016, vignette: 0.4, bloom: 0.035, glare: 1, contrast: 1.38, saturation: 0.95, telescope: 0, stars: 0.22, milkyWay: 0.004 }); v.camera.quaternion.identity(); v.eye.set(0, 0, 0); };
  const extra = new THREE.Group();
  const setMoon = (v: SpaceView, m: Moon | null, fov: number): void => {
    const b = v.bodies.moon; b.visible = !!m; if (!m) return; const d = ahead(m.x, m.y, fov); b.position.copy(d).multiplyScalar(RM / Math.sin(m.half * DEG));
    // turn the wanted place on the ground towards us, north up, then roll
    const n = latLon(m.lat, m.lon), a = look(n.clone().negate(), new THREE.Vector3(0, 1, 0)), c = look(d, new THREE.Vector3(Math.sin(m.roll * DEG), Math.cos(m.roll * DEG), 0)); b.rotation.copy(c).multiply(a.invert());
  };
  const setEarth = (v: SpaceView, e: { x: number; y: number } | null, fov: number): void => { const b = v.bodies.earth; b.visible = !!e; if (e) { b.position.copy(ahead(e.x, e.y, fov)).multiplyScalar(3.84e8); b.rotation.setFromEuler(new THREE.Euler(0.3, 1.1, 0.35)); } };
  const reach = (c: Craft): number => c.radius - c.centre.length();
  /** Clamps the small boat on `ship`'s port: it then moves as a part of her. */
  const attach = (boat: Craft, ship: Craft, port: string, roll: number): void => {
    const q = ship.root.quaternion.clone(), p = ship.root.position.clone(); ship.root.quaternion.identity(); ship.root.position.set(0, 0, 0); boat.root.position.set(0, 0, 0); boat.root.quaternion.identity(); ship.root.updateMatrixWorld(true);
    boat.root.position.copy(dockAt(boat, ship, new THREE.Vector3(), 0, roll, 'dock_main', port)); ship.root.add(boat.root); ship.root.quaternion.copy(q); ship.root.position.copy(p); here.add(boat); boat.lights = 1; boat.windows = 0.5; boat.floods = 0.5;
  };

  /** A dead ship, turning slowly for as long as anyone looks. */
  const still = (v: SpaceView, c: Craft, k: Comp): Running => {
    v.sun.set(...k.sun).normalize(); setMoon(v, k.moon, k.fov); setEarth(v, k.earth, k.fov); here.add(c);
    const d = reach(c) / (k.fill * Math.tan(k.fov * DEG / 2)), at = ahead(k.x, k.y, k.fov).multiplyScalar(d), base = pose(k.bow, k.roll), s = v.add(c.root, at), q = new THREE.Quaternion(), ax = new THREE.Vector3(1, 0, 0), L = new THREE.Vector3(Math.cos(k.cone * DEG), Math.sin(k.cone * DEG), 0).applyQuaternion(base); v.shadowFocus = s;
    return { fov: k.fov, exposure: k.exposure, end: 0, step(time) {
      c.root.quaternion.setFromAxisAngle(L, k.swing * DEG * time).multiply(base).multiply(q.setFromAxisAngle(ax, k.spin * DEG * time)); s.position.copy(c.centre).applyQuaternion(c.root.quaternion).negate().add(at);
    } };
  };

  /** Work lamps on the station: warm, hard, one of them throws shadows. */
  const lamp = (p: THREE.Vector3, to: THREE.Vector3, power: number, angle: number, shadow: boolean): THREE.SpotLight => {
    const l = new THREE.SpotLight(0xffe4c0, power, 120, angle, 0.55, 2); l.position.copy(p); l.target.position.copy(to); if (shadow) { l.castShadow = true; l.shadow.mapSize.setScalar(1024); l.shadow.camera.near = 1; l.shadow.bias = -0.0006; l.shadow.normalBias = 0.03; } extra.add(l, l.target); return l;
  };
  const docking = (v: SpaceView, st: Craft, ship: Craft): Running => {
    const fov = 34, HIT = 5, END = 7.2; here.add(st); here.add(ship); v.sun.set(-0.25, 0.52, -0.82).normalize(); setMoon(v, { x: -0.5, y: -2.6, half: 34, lat: 20, lon: 100, roll: 0 }, fov);
    st.root.quaternion.copy(pose([0.93, 0.02, 0.36], 28)); const port = new THREE.Vector3(-3.5, -0.6, -41), pl = st.nodes.get('dock_main')!; st.root.position.set(0, 0, 0); st.root.updateMatrixWorld(true);
    const pw = pl.getWorldPosition(new THREE.Vector3()), out = new THREE.Vector3(1, 0, 0).applyQuaternion(pl.getWorldQuaternion(new THREE.Quaternion())), at = port.clone().sub(pw), A = v.add(st.root, at), home = dockAt(ship, st, at, 0, -28 * DEG), B = v.add(ship.root, home); v.shadowFocus = B;
    // lamps: places relative to the port, in the camera's frame; the group moves with the world
    const P = (x: number, y: number, z: number): THREE.Vector3 => port.clone().add(new THREE.Vector3(x, y, z));
    const first = lamp(P(-4, 7.5, 7), port.clone().addScaledVector(out, 7), 0, 0.62, true), third = lamp(P(-1, 6, 12), port.clone().addScaledVector(out, -9), 0, 0.7, false), second = lamp(P(-3, -5, 9), port.clone().addScaledVector(out, 12), 0, 0.75, false); v.scene.add(extra);
    st.windows = 0.5; st.lights = 1; let hit = false; const aimAt = v.camera.quaternion;
    return { fov, exposure: 2.6, end: END, step(time) {
      const s = clamp01(time / HIT), gap = 11 * (1 - s) * (0.22 + 0.78 * (1 - s)), a = Math.max(0, time - HIT), ring = a > 0 ? Math.exp(-a * 5) * Math.sin(a * 24) : 0;
      if (a > 0 && !hit) { hit = true; self.onCue?.('clamp'); }
      B.position.copy(home).addScaledVector(out, gap + ring * 0.05); A.position.copy(at).addScaledVector(out, -ring * 0.025); aimAt.setFromEuler(new THREE.Euler(ring * 0.0011, -ring * 0.0016, 0));
      first.intensity = 1500; third.intensity = 330; second.intensity = 900 * (smooth(0.55, 0.6, a) * (a < 0.72 ? 0.4 : 1)); // the second bank strikes once, then holds
    } };
  };

  const burning = (v: SpaceView, ship: Craft, boat: Craft, bells: readonly Bell[]): Running => {
    const fovA = 30, LIT = 0.8, CUT = 4.7, FLASH = 8.2, END = 11.2; here.add(ship); const burner = new Burner(bells); burners.set(ship, burner); ship.root.add(burner.root);
    const bow = new THREE.Vector3(-0.60, 0.20, -0.78).normalize(), q0 = pose([bow.x, bow.y, bow.z], 20), tail = bells[0]!, back = new THREE.Vector3(tail.p[0] - tail.L, 0, 0).applyQuaternion(q0), at = ahead(0.34, -0.16, fovA).multiplyScalar(tail.L * 5 + 26).sub(back);
    let rear = false, lit = false, off = false; const S: { s: SpaceObject | null } = { s: null };
    const front = (): void => { v.sun.set(0.70, 0.62, 0.10).normalize(); setMoon(v, { x: -1.1, y: -1.55, half: 30, lat: -40, lon: 40, roll: 25 }, fovA); ship.root.quaternion.copy(q0); S.s = v.add(ship.root, at); v.shadowFocus = S.s; };
    // the boat's rear camera: the dark side below, the Sun behind the edge
    const fovB = 38, turn = (): void => {
      burner.set(0, 0); v.remove(S.s!); here.delete(ship); here.add(boat); v.shadowFocus = null; self.onCue?.('cutoff'); r.fov = fovB; r.exposure = 3.4;
      v.sun.set(0.80, 0.30, -0.66).normalize(); setMoon(v, { x: 0.05, y: -1.72, half: 38, lat: -5, lon: 178, roll: 15 }, fovB); v.bodies.earth.visible = true; v.bodies.earth.position.set(-1.2e8, 1.5e8, 3.3e8); v.look.stars = 0.30; v.look.milkyWay = 0.006;
      // the ground under a point of the picture
      const m = v.bodies.moon.position, d = ahead(-0.10, -0.12, fovB), b = d.dot(m), g = d.clone().multiplyScalar(b - Math.sqrt(Math.max(0, b * b - m.lengthSq() + RM * RM))), n = g.clone().sub(m).normalize(), down = n.dot(v.sun); impact!.place(g, m, down < 0 ? 1 / Math.sqrt(1 - down * down) - 1 : 0, v.sun);
      boat.root.quaternion.copy(pose([0.06, 0.04, 1], 4)); v.add(boat.root, new THREE.Vector3(0.25, -2.1, 1.35)); boat.lights = 0; boat.windows = 0; boat.floods = 0;
    };
    front();
    const r: Running = { fov: fovA, exposure: 2.3, end: END, step(time) {
      if (time < CUT) {
        const a = Math.max(0, time - LIT); if (a > 0 && !lit) { lit = true; self.onCue?.('burn'); }
        burner.set(a > 0 ? Math.min(1, a * 5) * (1 + 0.5 * Math.exp(-a * 6)) : 0, time); S.s!.position.copy(at).addScaledVector(bow, 1.6 * Math.max(0, a - 0.12) ** 2);
      } else { if (!rear) { rear = true; turn(); } if (!off) off = true; impact!.set(time - FLASH); }
    } };
    return r;
  };

  const warm = async (v: SpaceView): Promise<void> => {
    const list = [...v.textures(), ...[...here].flatMap((c) => c.textures())]; let n = 0;
    for (const x of list) { if (n++ % 3 === 2) await new Promise((r) => setTimeout(r, 0)); renderer.initTexture(x); }
    await Promise.race([v.compile().catch(() => undefined), new Promise((r) => setTimeout(r, 4000))]);
  };

  const self: Shots = {
    async shot(name, q) {
      const my = ++ticket; loading = name; clearTimeout(cold);
      try {
        const v = view(), ship = name === 'title' ? 'kestrel' : name === 'station' ? 'threshold' : q.ship, hull = hullOf(ship), boatToo = name === 'burn' || (!!q.clamped && name !== 'dock');
        const comp = name === 'title' ? TITLE : name === 'station' ? STATION : APPROACH[ship in HULLS ? ship : 'kestrel']!, needEarth = name === 'burn' || ((name === 'approach' || name === 'title' || name === 'station') && !!comp.earth);
        const [main, boat, st] = await Promise.all([craft(hull.craft, hull.age), boatToo ? craft('shuttle', 0.25) : null, name === 'dock' ? craft('station', HULLS.threshold!.age) : null, v.load(needEarth ? ['earth', 'moon'] : ['moon'])]);
        if (my !== ticket) return;
        run = null; clear(v); t = 0; aim(true); for (const c of [main, boat, st]) if (c) c.lights = c.windows = c.floods = 0; // silent: not one light aboard
        if (name === 'dock' && ship !== 'threshold') run = docking(v, st!, main);
        else if (name === 'burn' && hull.bells.length) run = burning(v, main, boat!, hull.bells);
        else if (name === 'telescope' || name === 'plot') { run = still(v, main, { ...comp, ...TELE, fill: comp.fill * TELE.fill }); Object.assign(v.look, { telescope: 2, stars: 0.8, milkyWay: 0, bloom: 0.10, vignette: 0.9 }); }
        else run = still(v, main, comp);
        if (boat && name !== 'burn') attach(boat, main, name === 'station' || ship === 'threshold' ? 'dock_2' : 'dock_main', 0.5);
        for (const p of crafts.values()) void p.then((c) => { if (my === ticket && !here.has(c) && c !== boat) c.release(); });
        run.step(0); await warm(v); if (my !== ticket) return;
        shown = true; t = 0;
      } finally { if (my === ticket) loading = null; }
    },
    playing: () => loading === 'dock' || loading === 'burn' || (shown && !!run && run.end > 0 && t < run.end),
    update(dt) {
      if (!V || !run || !shown || loading) return; t += dt; run.step(t); aim(false, dt); setLens(run.fov); V.time = t; V.look.exposure = run.exposure * smooth(-0.05, 0.7, t);
      for (const c of here) c.update(t);
    },
    render() {
      if (V && run && shown && !loading) { V.render(); return; }
      if (loading && V && shown && run) return; // the last picture stays until the next one is ready
      keepRenderer(renderer, () => { renderer.setRenderTarget(null); renderer.setClearColor(0, 1); renderer.clear(); });
    },
    hide() { ticket++; loading = null; shown = false; run = null; clearTimeout(cold); cold = window.setTimeout(() => { if (shown || loading || !V) return; clear(V); for (const p of crafts.values()) void p.then((c) => { if (!shown) c.release(); }); V.release(); }, 2500); },
    frame(r) { rect = r; if (!shown) aim(true); },
    setQuality(q) { quality = q; tune(); },
    view: () => V,
    dispose() { ticket++; clearTimeout(cold); shown = false; run = null; if (V) { clear(V); for (const p of crafts.values()) void p.then((c) => c.release()); V.release(); V.dispose(); impact!.dispose(); } crafts.clear(); V = null; },
  };
  return self;
}
