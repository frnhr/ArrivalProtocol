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
  /** Called each frame with 0..1; may move `pos`, `look`. */
  drive?: (k: number, s: Shot) => void;
  hide?: string;
}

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
  private readonly p = new THREE.Vector3(); private readonly l = new THREE.Vector3();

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
  /** Moves only when the point is outside the calm middle of the picture. */
  follow(p: THREE.Vector3, others: THREE.Vector3[] = []): void {
    let to = p, near = 9;
    for (const o of others) { const d = o.distanceTo(p); if (d < near) { near = d; to = new THREE.Vector3().lerpVectors(p, o, 0.42); } }
    this.keep(p, to);
  }
  private keep(p: THREE.Vector3, to: THREE.Vector3): void {
    const v = this.p.copy(p).setY(1).project(this.tactical());
    if (Math.abs(v.x) > 0.42 || v.y > 0.45 || v.y < -0.38 || v.z > 1) this.focus(to);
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
    this.done?.();
    this.shot = s;
    this.t = 0;
    return new Promise((r) => { this.done = r; });
  }
  cut(): void { this.shot = null; const d = this.done; this.done = null; d?.(); }

  private place(c: THREE.PerspectiveCamera): void {
    const pitch = THREE.MathUtils.degToRad(THREE.MathUtils.mapLinear(THREE.MathUtils.clamp(this.dist, NEAR, 40), NEAR, 40, 42, 54));
    const h = Math.sin(pitch) * this.dist, b = Math.cos(pitch) * this.dist;
    c.position.set(this.at.x + Math.sin(this.yaw) * b, h + 0.5, this.at.z + Math.cos(this.yaw) * b);
    c.up.set(0, 1, 0);
    c.lookAt(this.at.x, 0.5, this.at.z);
    c.fov = 36;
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
    this.p.copy(s.pos); this.l.copy(s.look);
    if (s.pos2) this.p.lerp(s.pos2, ease(k));
    if (s.look2) this.l.lerp(s.look2, ease(k));
    const c = this.cam;
    c.position.copy(this.p);
    c.position.y += Math.sin(this.sway * 1.3) * 0.004;
    c.position.x += Math.sin(this.sway * 0.9 + 1) * 0.004;
    c.up.set(0, 1, 0);
    c.lookAt(this.l);
    c.fov = s.fov;
    c.updateProjectionMatrix();
    c.updateMatrixWorld();
    if (k >= 1) this.cut();
  }
}
