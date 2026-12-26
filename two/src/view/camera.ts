import * as THREE from 'three';
import { Grid, TILE } from './grid';

const smooth = (k: number, dt: number): number => 1 - Math.exp(-k * dt);
const ease = (t: number): number => t * t * (3 - 2 * t);
export const NEAR = 9, FAR = 58;

/** A camera set-up for a moment of action: it cuts in, drifts a little, and cuts away. */
export interface Shot {
  kind: string;
  pos: THREE.Vector3; look: THREE.Vector3;
  /** Where it ends; the same place when left out. */
  pos2?: THREE.Vector3; look2?: THREE.Vector3;
  fov: number; time: number;
  /** The lens at the end, and how the way from start to end is spread over the time. */
  fov2?: number;
  curve?: (k: number) => number;
  /** Called each frame with 0..1; may move `pos`, `look`. */
  drive?: (k: number, s: Shot) => void;
  /** Called once when it is over or cut short. */
  end?: () => void;
  hide?: string;
  /** How much of the lamp haze stays in the picture, 0..1. */
  air?: number;
  /** The one lamp that matters: the others of ours are turned down to `rest`, this one is narrowed to `cone` (half angle) and `gain` brighter. */
  lead?: { who: string; rest: number; cone: number; gain: number };
  /** How much of the light that lamps throw back from the walls is left, 0..1. */
  fill?: number;
  /** A faint light from behind the subject. */
  rim?: { at: THREE.Vector3; power: number; color: number } | undefined;
  /** How restless the hand that holds the camera is; 1 = barely. */
  hand?: number;
}
/** What the windows cover, in CSS pixels. */
export interface Insets { left: number; right: number; top: number; bottom: number }

/** The tactical camera: a long lens looking down at about 48 degrees. */
export class Rig {
  readonly cam = new THREE.PerspectiveCamera(36, 1.6, 0.1, 140);
  readonly at = new THREE.Vector3();
  private readonly to = new THREE.Vector3();
  quarter = 0;
  private yaw = 0;
  private yawTo = 0;
  private dist = 19;
  private distTo = 19;
  private shot: Shot | null = null;
  private t = 0;
  private done: (() => void) | null = null;
  private bounds = new THREE.Box2();
  private sway = 0;
  private readonly p = new THREE.Vector3(); private readonly l = new THREE.Vector3(); private readonly q = new THREE.Vector3();

  /** The tactical picture is centred in what the windows leave free. */
  insets: Insets = { left: 276, right: 276, top: 36, bottom: 130 };
  private css = { w: 1280, h: 800 };
  /** The size of the picture in CSS pixels. */
  screen(w: number, h: number): void { if (w > 0 && h > 0) this.css = { w, h }; }
  /** A small picture (a test page, a phone) has no windows around it worth making room for. */
  private get room(): Insets { const i = this.insets, { w, h } = this.css; return w - i.left - i.right < 240 || h - i.top - i.bottom < 160 ? { left: 0, right: 0, top: 0, bottom: 0 } : i; }
  private shock = 0;
  /** A blow: the camera is thrown back and settles. */
  kick(k: number): void { this.shock = k; }

  load(g: Grid): void {
    this.bounds.set(new THREE.Vector2(0, 0), new THREE.Vector2(g.w * TILE, g.h * TILE));
    this.whole = Math.max(g.w * TILE / (1.25 * this.cam.aspect * 0.65), g.h * TILE * 1.15) + 6;
  }
  private whole = 50;
  get zoomed(): number { return this.dist; }
  /** World direction of screen right and screen up on the floor. */
  axes(): { right: THREE.Vector3; up: THREE.Vector3 } {
    return { right: new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw)), up: new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)) };
  }
  focus(p: THREE.Vector3, snap = false): void {
    this.to.set(p.x, 0, p.z);
    this.clamp();
    if (snap) { this.at.copy(this.to); this.dist = this.distTo; this.yaw = this.yawTo; }
  }
  /** Moves only when the point is outside the calm middle of the picture. True when it has some way to go. */
  follow(p: THREE.Vector3, others: THREE.Vector3[] = []): boolean {
    let to = p, near = 9, other: THREE.Vector3 | null = null;
    for (const o of others) { const d = o.distanceTo(p); if (d < near) { near = d; other = o; to = new THREE.Vector3().lerpVectors(p, o, 0.45); } }
    return this.keep(p, to, other);
  }
  private keep(p: THREE.Vector3, to: THREE.Vector3, other: THREE.Vector3 | null): boolean {
    // The other one may stand nearer the edge, but not under a window.
    if (this.calm(p, 0.55) && (!other || this.calm(other, 0.9))) return false;
    this.focus(to);
    return this.at.distanceTo(this.to) > 1.2;
  }
  private calm(p: THREE.Vector3, k: number): boolean {
    const v = this.p.copy(p).setY(1).project(this.tactical()), i = this.room, { w, h } = this.css;
    // -1..1 across the free part of the picture.
    const x = ((v.x + 1) / 2 * w - i.left) / (w - i.left - i.right) * 2 - 1, y = 1 - ((1 - v.y) / 2 * h - i.top) / (h - i.top - i.bottom) * 2;
    return Math.abs(x) <= k && Math.abs(y) <= k * 0.9 && v.z <= 1;
  }
  private readonly spare = new THREE.PerspectiveCamera();
  private tactical(): THREE.PerspectiveCamera { this.spare.copy(this.cam); this.place(this.spare); return this.spare; }
  turn(q: 1 | -1): void { this.quarter = (this.quarter + q + 4) % 4; this.yawTo += q * Math.PI / 2; }
  zoom(d: number): void { this.distTo = THREE.MathUtils.clamp(this.distTo * Math.exp(d), NEAR, Math.min(FAR, Math.max(24, this.whole))); }
  setZoom(d: number, snap = false): void { this.distTo = THREE.MathUtils.clamp(d, NEAR, FAR); if (snap) this.dist = this.distTo; }
  /** Pixels dragged. */
  pan(dx: number, dy: number, height: number): void {
    const k = 2 * this.dist * Math.tan(THREE.MathUtils.degToRad(this.cam.fov / 2)) / height, { right, up } = this.axes();
    this.to.addScaledVector(right, -dx * k).addScaledVector(up, dy * k / 0.74);
    this.at.addScaledVector(right, -dx * k).addScaledVector(up, dy * k / 0.74);
    this.clamp();
  }
  private clamp(): void {
    this.to.x = THREE.MathUtils.clamp(this.to.x, this.bounds.min.x, this.bounds.max.x);
    this.to.z = THREE.MathUtils.clamp(this.to.z, this.bounds.min.y, this.bounds.max.y);
  }
  resize(aspect: number): void { this.cam.aspect = aspect; this.cam.updateProjectionMatrix(); }

  get acting(): Shot | null { return this.shot; }
  act(s: Shot): Promise<void> {
    this.cut();
    this.shot = s;
    this.t = 0;
    return new Promise((r) => { this.done = r; });
  }
  cut(): void { const s = this.shot; this.shot = null; s?.end?.(); const d = this.done; this.done = null; d?.(); }

  private place(c: THREE.PerspectiveCamera): void {
    const pitch = THREE.MathUtils.degToRad(THREE.MathUtils.mapLinear(THREE.MathUtils.clamp(this.dist, NEAR, 40), NEAR, 40, 42, 54));
    const h = Math.sin(pitch) * this.dist, b = Math.cos(pitch) * this.dist;
    c.position.set(this.at.x + Math.sin(this.yaw) * b, h + 0.5, this.at.z + Math.cos(this.yaw) * b);
    c.up.set(0, 1, 0);
    c.lookAt(this.at.x, 0.5, this.at.z);
    c.fov = 36;
    const i = this.room, f = this.css;
    c.setViewOffset(f.w, f.h, (i.right - i.left) / 2, (i.bottom - i.top) / 2, f.w, f.h);
    c.updateProjectionMatrix();
    c.updateMatrixWorld();
  }

  update(dt: number): void {
    this.sway += dt;
    this.at.lerp(this.to, smooth(5, dt));
    this.dist += (this.distTo - this.dist) * smooth(7, dt);
    this.yaw += (this.yawTo - this.yaw) * smooth(6, dt);
    const s = this.shot;
    if (!s) { this.place(this.cam); return; }
    this.t += dt;
    const k = Math.min(1, this.t / s.time);
    s.drive?.(k, s);
    const e = s.curve ? s.curve(k) : ease(k), fov = s.fov + ((s.fov2 ?? s.fov) - s.fov) * e;
    this.p.copy(s.pos); this.l.copy(s.look);
    if (s.pos2) this.p.lerp(s.pos2, ease(k));
    if (s.look2) this.l.lerp(s.look2, e);
    const c = this.cam, t = this.sway, hand = (s.hand ?? 1) * 0.011;
    this.shock *= Math.exp(-dt * 7);
    // The hand is never quite still: slow weight, a quicker breath, both measured in the picture and not in the room.
    const reach = this.p.distanceTo(this.l) * Math.tan(THREE.MathUtils.degToRad(fov / 2));
    const dx = (Math.sin(t * 0.83 + 1) + 0.5 * Math.sin(t * 1.97) + 0.22 * Math.sin(t * 4.3 + 2)) * hand, dy = (Math.sin(t * 1.07) + 0.45 * Math.sin(t * 2.31 + 1) + 0.2 * Math.sin(t * 5.1)) * hand + this.shock * Math.cos(this.shock * 9);
    c.position.copy(this.p);
    c.up.set(0, 1, 0);
    c.lookAt(this.l);
    c.fov = fov;
    if (c.view) c.clearViewOffset();
    this.l.addScaledVector(this.q.setFromMatrixColumn(c.matrix.compose(c.position, c.quaternion, c.scale), 0), dx * reach);
    this.l.y += dy * reach;
    c.lookAt(this.l);
    c.updateProjectionMatrix();
    c.updateMatrixWorld();
    // The very next picture is the tactical one again, not the old place without its light.
    if (k >= 1) { this.cut(); this.place(this.cam); }
  }
}
