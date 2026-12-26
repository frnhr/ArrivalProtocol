import * as THREE from 'three';
import type { BodyState, Gateway, Model } from '../sim/types';
import { Burner, HullMaterials, loadCraft, SpaceView, type Bell, type Craft, type CraftName } from '../space';

export const DEG = Math.PI / 180, clamp01 = (x: number): number => Math.min(1, Math.max(0, x)), smooth = (a: number, b: number, x: number): number => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const toward = (x: number, to: number, step: number): number => (x < to ? Math.min(to, x + step) : Math.max(to, x - step));
const ring = (n: number, r: number, x: number, at: number, o: Omit<Bell, 'p'>): Bell[] => Array.from({ length: n }, (_, i): Bell => { const a = (at + (i * 360) / n) * DEG; return { p: [x, Math.sin(a) * r, -Math.cos(a) * r], ...o }; });

export interface HullKind { craft: CraftName; age: number; bells: readonly Bell[] }
export const KIND: Record<Model, HullKind> = {
  tanker: { craft: 'tanker', age: 0.75, bells: [{ p: [-18.2, 0, 0], L: 7.2, re: 3.1, rt: 0.75 }] },
  hauler: { craft: 'hauler', age: 0.55, bells: ring(3, 2.9, -48.6, 90, { L: 4.6, re: 1.75, rt: 0.46 }) },
  longhaul: { craft: 'longhaul', age: 0.45, bells: [{ p: [-48.2, 0, 0], L: 6.2, re: 2.3, rt: 0.5 }] },
  tug: { craft: 'tug', age: 0.5, bells: ring(4, 1.77, -10.6, 45, { L: 2.1, re: 0.82, rt: 0.22 }) },
  shuttle: { craft: 'shuttle', age: 0.2, bells: [0.72, -0.72].map((z): Bell => ({ p: [-4.65, 0, z], L: 1.35, re: 0.56, rt: 0.13 })) },
  station: { craft: 'station', age: 0.25, bells: [] },
  depot: { craft: 'depot', age: 0.4, bells: [] },
  dish: { craft: 'dish', age: 0.3, bells: [] },
  'relay-sat': { craft: 'relay', age: 0.15, bells: [] },
  'weather-sat': { craft: 'weather', age: 0.3, bells: [] },
  'gateway-sat': { craft: 'gateway', age: 0.35, bells: [{ p: [-1.42, 0, 0], L: 0.5, re: 0.21, rt: 0.05 }] },
};

/** Crafts, loaded once and kept. */
export class Yard {
  private readonly all = new Map<string, Promise<Craft>>(); readonly lib: HullMaterials;
  constructor(readonly view: SpaceView, readonly assets: string) { this.lib = new HullMaterials(assets, Math.min(8, view.renderer.capabilities.getMaxAnisotropy()), 1024); }
  /** `twin`: a second one of the same kind in one picture. */
  get(name: CraftName, age: number, twin = ''): Promise<Craft> {
    const k = name + twin; let p = this.all.get(k); if (!p) { p = loadCraft(this.view, this.lib, name, this.assets, age); this.all.set(k, p); p.catch(() => this.all.delete(k)); } return p;
  }
  /** Frees the graphics memory of everything that is not in the picture. */
  rest(keep: readonly Craft[]): void { for (const p of this.all.values()) void p.then((c) => { if (!keep.includes(c) && !c.root.parent) c.release(); }, () => undefined); }
}

const X = new THREE.Vector3(1, 0, 0);
type P3 = readonly [number, number, number];
/** Work lamps in the hull's frame: where one stands, what it looks at. `out`: how far each stands off toward the lens. They wash the side in shadow, and they go out one after another. */
const RIG: Partial<Record<CraftName, { out: number; at: readonly (readonly [P3, P3])[] }>> = {
  relay: { out: 1.7, at: [[[0.2, 0, 1.5], [0, 0, 6.6]], [[0.4, -1.2, 0.6], [0, 1.6, 0]], [[0.2, 0, -1.5], [0, 0, -6.6]]] },
  gateway: { out: 1.7, at: [[[0.2, 0, 1.4], [0, 0, 5.6]], [[1.6, -0.9, 0.4], [-0.3, 0.6, 0]], [[0.2, 0, -1.4], [0, 0, -5.6]]] },
  weather: { out: 1.7, at: [[[0.2, 0, 1.4], [0, 0, 5.8]], [[2.2, -0.8, 0], [-0.4, 0.4, 0]], [[0.2, 0, -1.4], [0, 0, -5.8]]] },
  hauler: { out: 8, at: [[[44, 0, 0], [30, 0, 0]], [[14, 0, 0], [0, 0, 0]], [[-16, 0, 0], [-42, 0, 0]]] },
  longhaul: { out: 8, at: [[[42, 0, 0], [26, 0, 0]], [[12, 0, 0], [-4, 0, 0]], [[-18, 0, 0], [-40, 0, 0]]] },
  tanker: { out: 9, at: [[[20, 0, 0], [8, 0, 0]], [[2, 0, 0], [-8, 0, 0]], [[-12, 0, 0], [-20, 0, 0]]] },
  tug: { out: 4.5, at: [[[7, 0, 0], [0, 0, 0]], [[-3, 0, 0], [-10, 0, 0]], [[-3, 0, 2], [-4, 0, 14]]] },
  shuttle: { out: 2.6, at: [[[3.4, -0.6, 0], [0.4, 0, 0]], [[-1.4, -0.6, 0], [-4.4, 0, 0]]] },
  station: { out: 5, at: [[[12, 0, 0], [4, 0, 0]], [[2, 1.5, 0], [-5, 0, 0]]] },
  depot: { out: 6, at: [[[17, 0, 0], [6, 0, 0]], [[0, 0, 0], [-12, 0, 0]], [[0, 0, 5], [0, 0, 18]]] },
};
/** The cabin windows of the shuttle, six a side, each with its own light. */
interface Pane { m: THREE.MeshStandardMaterial; i: number; k: number }
function panes(c: Craft): Pane[] {
  const had = c.root.userData.panes as Pane[] | undefined; if (had) return had; const out: Pane[] = [], ray = new THREE.Raycaster(), hulls: THREE.Object3D[] = []; c.root.updateMatrixWorld(true); c.root.traverse((o) => { if (o instanceof THREE.Mesh && (o.material as THREE.Material).name) hulls.push(o); });
  const oval = new THREE.CircleGeometry(1, 28), hoop = new THREE.TorusGeometry(1.1, 0.17, 8, 28), steel = new THREE.MeshStandardMaterial({ color: 0x55534f, metalness: 0.8, roughness: 0.42 }), W = c.root.matrixWorld, n = new THREE.Vector3(), Z = new THREE.Vector3(0, 0, 1);
  for (const s of [1, -1]) for (let i = 0; i < 6; i++) {
    const a = 0.30, d = new THREE.Vector3(0, -Math.sin(a), -s * Math.cos(a)), o = new THREE.Vector3(0.62 - i * 0.5, Math.sin(a) * 5, s * Math.cos(a) * 5); ray.set(o.applyMatrix4(W), d.applyQuaternion(c.root.quaternion)); const h = ray.intersectObjects(hulls, false)[0]; if (!h) continue; n.set(0, Math.sin(a), s * Math.cos(a));
    const g = new THREE.Group(), m = new THREE.MeshStandardMaterial({ color: 0x07090c, roughness: 0.1, metalness: 0.1, emissive: new THREE.Color(1, 0.70, 0.38), emissiveIntensity: 0 }), glass = new THREE.Mesh(oval, m), rim = new THREE.Mesh(hoop, steel); glass.scale.set(0.125, 0.165, 1); rim.scale.set(0.125, 0.165, 0.2); g.add(glass, rim); g.quaternion.setFromUnitVectors(Z, n); g.position.copy(c.root.worldToLocal(h.point)).addScaledVector(n, 0.035); c.root.add(g); out.push({ m, i, k: 0 });
  }
  c.root.userData.panes = out; return out;
}
/** A small jet that turns her. */
const JET: Omit<Bell, 'p'> = { L: 0.5, re: 0.34, rt: 0.1 };
export const PLAIN: Omit<BodyState, 'model'> = { lights: true, panels: 'open', tumble: 0, bay: 'shut', engine: 0, dish: false, damage: 0, cargo: 0, dockedTo: null, beside: null };
const AWAY = new THREE.Vector3(-0.80, 0.50, 0.12);
/** Seconds a ship needs to come round to a new heading. */
export const SWING = 15;

/** One machine in the picture. It follows a BodyState the way metal does: motors turn, doors swing, a tumble dies down. */
export class Hull {
  readonly q = new THREE.Quaternion(); burner: Burner | null = null;
  lamps = 0; fold = 0; doors = 0; burn = 0; drift = 0; cargo = 0; spin = 0; phase = 0; alarm = 0; noticed = false; aim: THREE.Vector3 | null = null;
  private az = 0; private el = 0.4; private track = 0; private t = 0; private readonly wings: { n: THREE.Object3D; i: number; s: number; y: number }[] = []; private container: THREE.Object3D | null; private readonly home = new THREE.Vector3(); private readonly last: number;
  private readonly rig: { l: THREE.SpotLight; base: number }[] = []; private glow: THREE.Points | null = null; private readonly jets: Burner[] = []; private readonly panes: Pane[]; /** how strong the work lamps are; against sunlight nobody sees them */ wash = 1;
  /** where she turns to, radians about the picture's own vertical */ yaw = 0; private from = 0; private to = 0; private clock = 1e3;
  constructor(readonly craft: Craft, readonly kind: HullKind, readonly bay: Craft | null = null, light = true) {
    this.panes = kind.craft === 'shuttle' ? panes(craft) : []; if (kind.craft !== 'longhaul') craft.root.traverse((o) => { if (o instanceof THREE.Mesh && (o.material as THREE.Material).name === 'sc_decal') o.visible = false; }); // painted names of ships from another story
    if (kind.bells.length) { this.burner = new Burner(kind.bells, light); craft.root.add(this.burner.root); }
    if (bay) { bay.root.position.set(15.3, 0, 5.95); bay.root.quaternion.setFromAxisAngle(X, Math.PI / 2); craft.root.add(bay.root); }
    for (const [k, n] of craft.nodes) { const m = /^(?:wing|up_panels)_([LR])(\d)$/.exec(k); if (m) this.wings.push({ n, i: Number(m[2]), s: m[1] === 'L' ? 1 : -1, y: n.userData.y0 ??= n.position.y }); }
    this.last = Math.max(1, ...this.wings.map((w) => w.i)); this.container = bay?.nodes.get('container') ?? null; if (this.container) this.container.traverse((o) => { if (o instanceof THREE.Mesh && !o.userData.own) { o.userData.own = true; const m = o.material as THREE.MeshStandardMaterial; o.material = new THREE.MeshStandardMaterial({ name: m.name, map: m.map, normalMap: m.normalMap, color: 0xb8481c, roughness: 0.55, metalness: 0.15 }); } }); if (this.container) this.home.copy(this.container.userData.home ??= this.container.position.clone());
  }
  /** Hangs the work lamps on the side that the lens sees. `lens`: direction to it in the hull's frame. */
  light(v: SpaceView, lens: THREE.Vector3, wash = 1, most = 9): void {
    const r = RIG[this.kind.craft]; this.wash = wash; if (!r) return; const small = r.out < 3; const lamps: Parameters<SpaceView['lamps']>[0][number][] = [];
    for (const [p, t] of r.at.slice(0, most)) {
      const a = new THREE.Vector3(...p), b = new THREE.Vector3(...t), ax = b.clone().sub(a).normalize(), out = lens.clone().addScaledVector(ax, -lens.dot(ax)).normalize(); a.addScaledVector(out, r.out);
      const d = a.distanceTo(b), l = new THREE.SpotLight(0xffdfb4, 0, 0, 0.92, 0.85, 1.2); l.position.copy(a); l.target.position.copy(b); this.craft.root.add(l, l.target); this.rig.push({ l, base: (small && ax.y > 0.3 ? 1.9 : 5.2) * d ** 1.2 }); lamps.push({ p: a, face: ax.addScaledVector(out, 0.12), color: new THREE.Color(1, 0.86, 0.66), power: small ? 6 : 14, size: small ? 0.05 : 0.2 });
    }
    this.glow = v.lamps(lamps); this.craft.root.add(this.glow);
  }
  private beam: THREE.Points | null = null;
  /** A searchlight on her nose. */
  search(v: SpaceView): void { this.beam = v.lamps([{ p: new THREE.Vector3(4.6, -2.1, 1.7), face: X, color: new THREE.Color(0.90, 0.95, 1), power: 70, size: 0.13 }]); this.craft.root.add(this.beam); }
  /** Comes round to `yaw`; the jets at the bow and the stern start the swing and stop it. */
  swing(yaw: number, dt: number, snap: boolean): number {
    if (Math.abs(yaw - this.to) > 1e-3) { this.from = snap ? yaw : this.yaw; this.to = yaw; this.clock = snap ? 1e3 : 0; } this.clock += dt; const c = this.clock, s = Math.sign(this.to - this.from), T = SWING, r = 3.2;
    // steady push, drift, steady push back
    const k = c >= T ? 1 : (c < r ? (c * c) / 2 : c < T - r ? (r * r) / 2 + r * (c - r) : r * (T - r) - (T - c) ** 2 / 2) / (r * (T - r)); this.yaw = this.from + (this.to - this.from) * k;
    const fire = c < r ? s : c > T - r && c < T ? -s : 0; if (fire && !this.jets.length) for (let i = 0; i < 2; i++) { const b = new Burner([{ p: [0, 0, 0], ...JET }], false); b.root.scale.setScalar(Math.max(0.35, this.reach() / 34)); this.craft.root.add(b.root); this.jets.push(b); }
    this.jets.forEach((b, i) => { const on = fire && Math.sin(c * 21 + i) > -0.55 ? 2.4 : 0; b.set(on, this.t); if (!on) return; const e = i ? -1 : 1, X0 = new THREE.Vector3(1, 0, 0).applyQuaternion(this.q), move = new THREE.Vector3(0, 1, 0).cross(X0).multiplyScalar(fire * e).normalize(); b.root.position.set(this.craft.centre.x + e * this.reach() * 0.72, this.craft.centre.y * 0.3, 0); b.root.quaternion.setFromUnitVectors(X, move.applyQuaternion(this.q.clone().invert())); });
    return this.yaw;
  }
  /** What was bought is bolted on. */
  fit(g: Gateway | null): void {
    const u = g?.upgrades.join(' ') ?? '', on: Record<string, boolean> = { up_dish: /dish/.test(u) || (g?.dish ?? 1) > 1, up_tank: (g?.propellant ?? 0) > 1 || /propel/.test(u), up_bank: /bank/.test(u) || (g?.blocks ?? 20) > 20, up_radar: !!g?.radar, up_cpu: /cpu/.test(u) || (g?.cpu ?? 1) > 1, up_panels: /panel|cpu/.test(u) || (g?.cpu ?? 1) > 1 };
    for (const [k, n] of this.craft.nodes) if (k.startsWith('up_')) n.visible = on[/^up_[a-z]+/.exec(k)![0]] ?? false; else if (k.startsWith('dish_')) n.visible = !on.up_dish;
  }
  step(b: Omit<BodyState, 'model'>, dt: number, sun: THREE.Vector3, snap = false): void {
    const k = snap ? 1e6 : dt, c = this.craft; this.t += dt;
    this.lamps = toward(this.lamps, b.lights ? 1 : 0, k / 4.6); this.fold = toward(this.fold, b.panels === 'open' ? 1 : 0, k / 16); this.doors = toward(this.doors, b.bay === 'open' ? 1 : 0, k / 9);
    this.burn = toward(this.burn, b.engine, k * (b.engine ? 3 : 5)); if (snap && b.bay === 'open') this.cargo = 1e3; if (b.bay === 'shut' && this.doors === 0) this.cargo = 0; if (this.doors > 0.55) this.cargo += dt;
    this.alarm = toward(this.alarm, this.noticed ? 1 : 0, k / 1.1);
    // a tumble: about one tilted axis, and it always ends where it began
    const full = b.tumble * 0.62; if (b.tumble > 0.01) this.spin = snap ? full : this.spin + (full - this.spin) * (1 - Math.exp(-dt / 4)); else { this.spin = Math.max(this.spin * Math.exp(-dt / 6), 0.2); const left = (2 * Math.PI - (this.phase % (2 * Math.PI))) % (2 * Math.PI); this.spin = snap ? 0 : Math.min(this.spin, left * 0.45); if (snap || left < 0.004) { this.phase = 0; this.spin = 0; } }
    if (snap && b.tumble > 0.01 && !this.phase) this.phase = 1.1; this.phase += this.spin * dt;
    const flick = this.alarm < 1 ? (Math.sin(this.alarm * 47) > 0.2 ? this.alarm : 0) : 1;
    c.lights = this.lamps; c.floods = (0.28 * this.lamps + 0.9 * flick) * (b.damage > 0.7 ? 0.3 : 1); c.windows = (0.7 + 1.5 * flick) * (b.damage > 0.4 && Math.sin(this.t * 31) * Math.sin(this.t * 7.3) > 0.55 ? 0.15 : 1); c.age = Math.min(1, this.kind.age + b.damage * 0.6);
    // the rig: each lamp has its moment, and a tired tube trembles before it holds
    const n = this.rig.length, P = this.glow?.geometry.getAttribute('power') as THREE.BufferAttribute | undefined; this.rig.forEach(({ l, base }, i) => { const x = clamp01((this.lamps * (n + 0.25) - (n - 1 - i) - 0.1) * 5), sick = b.damage > 0.4 && i === 1 ? (Math.sin(this.t * 37) * Math.sin(this.t * 5.1) > 0.2 ? 0.9 : 0.06) : b.damage > 0.7 && i === 0 ? 0 : 1, f = (x < 1 && Math.sin(x * 40) < -0.2 ? x * 0.3 : x) * sick; l.intensity = base * f * this.wash * (1 + 0.5 * flick); P?.setX(i, this.lampPower(i) * f); }); if (P) P.needsUpdate = true;
    const dark = Math.round(b.dark ?? 0); for (const p of this.panes) { p.k = toward(p.k, b.lights && !(dark > 0 && p.i >= 1 && p.i < 1 + dark) && this.lamps * 6.3 > p.i ? 1 : 0, k * 3); p.m.emissiveIntensity = (0.36 + 0.5 * flick) * p.k * (0.8 + 0.4 * Math.abs(Math.sin(p.i * 5.3))); }
    this.burner?.set(this.burn * (this.burn < 1 && b.engine ? 1.4 : 1), this.t); this.drift = b.engine ? this.drift + dt : Math.max(0, this.drift - dt * 0.4);
    if (snap && b.engine) this.drift = 20;
    if (this.bay) {
      const o = smooth(0, 1, this.doors) * 2.9; this.bay.nodes.get('door_a')?.rotation.set(-o, 0, 0); this.bay.nodes.get('door_b')?.rotation.set(o, 0, 0); this.bay.lights = 1; this.bay.windows = 2.2 * clamp01(this.doors * 6); this.bay.floods = 0.8 * clamp01(this.doors * 5); this.bay.update(this.t);
      if (this.container) { // straight out of the door, then over to the tug that waits by the bow
        const g = this.cargo, s = Math.min(50, 0.5 * g * smooth(0, 5, g)), far = Math.max(0, s - 4) ** 2 / (Math.max(0, s - 4) + 5); this.container.position.copy(this.home).add(new THREE.Vector3(far * 0.62, s - far * 0.55, -far * 0.42)); const r = smooth(4, 14, g) * (Math.min(g, 100) - 4); this.container.rotation.set(r * 0.025, r * 0.05, r * 0.034);
      }
    }
    // leaves: the arm first, then one after another
    for (const w of this.wings) { const at = w.i / (this.last + 1.6), p = smooth(at, at + 1.6 / (this.last + 1.6), this.fold); w.n.rotation.x = w.s * (1 - p) * (w.i ? Math.PI * (w.i % 2 ? -1 : 1) : Math.PI / 2); if (w.i) w.n.position.y = w.y + (1 - p) * 0.075 * (w.i % 2 ? -1 : 1); }
    const inv = this.q.clone().invert(), s = sun.clone().add(new THREE.Vector3(0.1, 0, 1.15)).applyQuaternion(inv), want = this.fold > 0.98 ? Math.atan2(-s.x, s.y) + 0.1 : 0; /* between the Sun and us: they glint */ this.track = snap ? want : toward(this.track, want, dt * 0.12);
    for (const d of ['track_L', 'track_R']) { const n = c.nodes.get(d); if (n) n.rotation.z = this.track; }
    const d = (b.dish && this.aim ? this.aim : AWAY).clone().applyQuaternion(inv).normalize() /* until somebody calls she looks elsewhere; then she turns to us */, az = Math.atan2(-d.z, d.x), el = Math.max(-0.35, Math.asin(d.y)), turn = Math.atan2(Math.sin(az - this.az), Math.cos(az - this.az));
    this.az += snap ? turn : Math.sign(turn) * Math.min(Math.abs(turn), dt * 0.42); this.el = toward(this.el, el, k * 0.26);
    for (const p of ['dish', 'up_dish']) { const a = c.nodes.get(`${p}_az`), e = c.nodes.get(`${p}_el`); if (a && e) { a.rotation.y = this.az; e.rotation.z = this.el; } }
    const r = c.nodes.get('spin'); if (r && b.lights) r.rotation.y += dt * 1.3;
    c.update(this.t);
  }
  private readonly powers: number[] = [];
  private lampPower(i: number): number { const P = this.glow!.geometry.getAttribute('power') as THREE.BufferAttribute; if (this.powers.length < P.count) for (let j = 0; j < P.count; j++) this.powers[j] = P.getX(j); return this.powers[i]!; }
  /** Attitude: `base`, plus the tumble. */
  turn(base: THREE.Quaternion): THREE.Quaternion {
    const L = new THREE.Vector3(0.55, 0.76, 0.35).normalize().applyQuaternion(base); return this.q.setFromAxisAngle(L, this.phase).multiply(base).multiply(new THREE.Quaternion().setFromAxisAngle(X, this.phase));
  }
  reach(): number { return Math.max(1, this.craft.radius - this.craft.centre.length()); }
  leave(): void { this.burner?.dispose(); for (const j of this.jets) j.dispose(); for (const { l } of this.rig) { l.target.removeFromParent(); l.removeFromParent(); l.dispose(); } if (this.glow) { this.glow.removeFromParent(); this.glow.geometry.dispose(); (this.glow.material as THREE.Material).dispose(); } this.beam?.removeFromParent(); this.bay?.root.removeFromParent(); this.craft.root.removeFromParent(); this.craft.lights = 1; this.craft.floods = 0; }
}
