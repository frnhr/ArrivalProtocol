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
export const PLAIN: Omit<BodyState, 'model'> = { lights: true, panels: 'open', tumble: 0, bay: 'shut', engine: 0, dish: false, damage: 0, cargo: 0, dockedTo: null, beside: null };

/** One machine in the picture. It follows a BodyState the way metal does: motors turn, doors swing, a tumble dies down. */
export class Hull {
  readonly q = new THREE.Quaternion(); burner: Burner | null = null;
  lamps = 0; fold = 0; doors = 0; burn = 0; drift = 0; cargo = 0; spin = 0; phase = 0; alarm = 0; noticed = false; aim: THREE.Vector3 | null = null;
  private az = 0; private el = 0.4; private track = 0; private t = 0; private readonly wings: { n: THREE.Object3D; i: number; s: number; y: number }[] = []; private container: THREE.Object3D | null; private readonly home = new THREE.Vector3(); private readonly last: number;
  constructor(readonly craft: Craft, readonly kind: HullKind, readonly bay: Craft | null = null, light = true) {
    if (kind.bells.length) { this.burner = new Burner(kind.bells, light); craft.root.add(this.burner.root); }
    if (bay) { bay.root.position.set(15.3, 0, 5.95); bay.root.quaternion.setFromAxisAngle(X, Math.PI / 2); craft.root.add(bay.root); }
    for (const [k, n] of craft.nodes) { const m = /^(?:wing|up_panels)_([LR])(\d)$/.exec(k); if (m) this.wings.push({ n, i: Number(m[2]), s: m[1] === 'L' ? 1 : -1, y: n.userData.y0 ??= n.position.y }); }
    this.last = Math.max(1, ...this.wings.map((w) => w.i)); this.container = bay?.nodes.get('container') ?? null; if (this.container) this.home.copy(this.container.userData.home ??= this.container.position.clone());
  }
  /** What was bought is bolted on. */
  fit(g: Gateway | null): void {
    const u = g?.upgrades.join(' ') ?? '', on: Record<string, boolean> = { up_dish: /dish/.test(u) || (g?.dish ?? 1) > 1, up_tank: (g?.propellant ?? 0) > 1 || /propel/.test(u), up_bank: /bank/.test(u) || (g?.blocks ?? 20) > 20, up_radar: !!g?.radar, up_cpu: /cpu/.test(u) || (g?.cpu ?? 1) > 1, up_panels: /panel|cpu/.test(u) || (g?.cpu ?? 1) > 1 };
    for (const [k, n] of this.craft.nodes) if (k.startsWith('up_')) n.visible = on[/^up_[a-z]+/.exec(k)![0]] ?? false; else if (k.startsWith('dish_')) n.visible = !on.up_dish;
  }
  step(b: Omit<BodyState, 'model'>, dt: number, sun: THREE.Vector3, snap = false): void {
    const k = snap ? 1e6 : dt, c = this.craft; this.t += dt;
    this.lamps = toward(this.lamps, b.lights ? 1 : 0, k / 3.2); this.fold = toward(this.fold, b.panels === 'open' ? 1 : 0, k / 16); this.doors = toward(this.doors, b.bay === 'open' ? 1 : 0, k / 9);
    this.burn = toward(this.burn, b.engine, k * (b.engine ? 3 : 5)); if (snap && b.bay === 'open') this.cargo = 1e3; if (b.bay === 'shut' && this.doors === 0) this.cargo = 0; if (this.doors > 0.55) this.cargo += dt;
    this.alarm = toward(this.alarm, this.noticed ? 1 : 0, k / 1.1);
    // a tumble: about one tilted axis, and it always ends where it began
    const full = b.tumble * 0.62; if (b.tumble > 0.01) this.spin = snap ? full : this.spin + (full - this.spin) * (1 - Math.exp(-dt / 4)); else { this.spin = Math.max(this.spin * Math.exp(-dt / 6), 0.2); const left = (2 * Math.PI - (this.phase % (2 * Math.PI))) % (2 * Math.PI); this.spin = snap ? 0 : Math.min(this.spin, left * 0.45); if (snap || left < 0.004) { this.phase = 0; this.spin = 0; } }
    if (snap && b.tumble > 0.01 && !this.phase) this.phase = 1.1; this.phase += this.spin * dt;
    const flick = this.alarm < 1 ? (Math.sin(this.alarm * 47) > 0.2 ? this.alarm : 0) : 1;
    c.lights = this.lamps; c.floods = (0.28 * this.lamps + 0.9 * flick) * (b.damage > 0.7 ? 0.3 : 1); c.windows = (0.7 + 1.5 * flick) * (b.damage > 0.4 && Math.sin(this.t * 31) * Math.sin(this.t * 7.3) > 0.55 ? 0.15 : 1); c.age = Math.min(1, this.kind.age + b.damage * 0.6);
    this.burner?.set(this.burn * (this.burn < 1 && b.engine ? 1.4 : 1), this.t); this.drift = b.engine ? this.drift + dt : Math.max(0, this.drift - dt * 0.4);
    if (snap && b.engine) this.drift = 20;
    if (this.bay) {
      const o = smooth(0, 1, this.doors) * 2.9; this.bay.nodes.get('door_a')?.rotation.set(-o, 0, 0); this.bay.nodes.get('door_b')?.rotation.set(o, 0, 0); this.bay.lights = 1; this.bay.windows = 2.2 * clamp01(this.doors * 6); this.bay.floods = 0.8 * clamp01(this.doors * 5); this.bay.update(this.t);
      if (this.container) { const g = this.cargo, s = 0.42 * g * smooth(0, 5, g); this.container.visible = s < 90; this.container.position.copy(this.home).add(new THREE.Vector3(s * 0.12, s, s * -0.05)); const r = smooth(4, 14, g) * (g - 4); this.container.rotation.set(r * 0.025, r * 0.05, r * 0.034); }
    }
    // leaves: the arm first, then one after another
    for (const w of this.wings) { const at = w.i / (this.last + 1.6), p = smooth(at, at + 1.6 / (this.last + 1.6), this.fold); w.n.rotation.x = w.s * (1 - p) * (w.i ? Math.PI * (w.i % 2 ? -1 : 1) : Math.PI / 2); if (w.i) w.n.position.y = w.y + (1 - p) * 0.075 * (w.i % 2 ? -1 : 1); }
    const inv = this.q.clone().invert(), s = sun.clone().add(new THREE.Vector3(0.1, 0, 1.15)).applyQuaternion(inv), want = this.fold > 0.98 ? Math.atan2(-s.x, s.y) + 0.1 : 0; /* between the Sun and us: they glint */ this.track = snap ? want : toward(this.track, want, dt * 0.12);
    for (const d of ['track_L', 'track_R']) { const n = c.nodes.get(d); if (n) n.rotation.z = this.track; }
    const d = (this.aim && (b.dish || b.lights) ? this.aim.clone().applyQuaternion(inv) : new THREE.Vector3(0.5, 0.45, 0.7)).normalize(), az = Math.atan2(-d.z, d.x), el = Math.max(-0.35, Math.asin(d.y)), turn = Math.atan2(Math.sin(az - this.az), Math.cos(az - this.az));
    this.az += snap ? turn : Math.sign(turn) * Math.min(Math.abs(turn), dt * 0.3); this.el = toward(this.el, el, k * 0.2);
    for (const p of ['dish', 'up_dish']) { const a = c.nodes.get(`${p}_az`), e = c.nodes.get(`${p}_el`); if (a && e) { a.rotation.y = this.az; e.rotation.z = this.el; } }
    const r = c.nodes.get('spin'); if (r && b.lights) r.rotation.y += dt * 1.3;
    c.update(this.t);
  }
  /** Attitude: `base`, plus the tumble. */
  turn(base: THREE.Quaternion): THREE.Quaternion {
    const L = new THREE.Vector3(0.55, 0.76, 0.35).normalize().applyQuaternion(base); return this.q.setFromAxisAngle(L, this.phase).multiply(base).multiply(new THREE.Quaternion().setFromAxisAngle(X, this.phase));
  }
  reach(): number { return Math.max(1, this.craft.radius - this.craft.centre.length()); }
  leave(): void { this.burner?.dispose(); this.bay?.root.removeFromParent(); this.craft.root.removeFromParent(); this.craft.lights = 1; this.craft.floods = 0; }
}
