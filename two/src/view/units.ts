import * as THREE from 'three';
import type { State, Tile, Unit } from '../sim/types';
import type { ActorKit, ActorView, Pose } from './adapt/actor';
import { Grid, STEP, TILE, asKnown, lampLit, sideYaw, turnTo } from './grid';

/** One suit on the deck: where it is drawn now, which may lag behind the rules while a turn is acted out. */
export class UnitView {
  readonly pos = new THREE.Vector3();
  yaw = 0; yawTo = 0;
  /** How fast it turns. */
  slow = 9;
  walking = false; rest = 0;
  aiming = false;
  shown = false; forced = false; hidden = false;
  glow = 0;
  /** Where the lamp is made to point while a shot needs it. */
  beamAt: THREE.Vector3 | null = null;
  /** The helmet turned on its ring, in radians, on top of what the clip does. */
  twist = 0;
  /** Seconds a lamp still stutters after its file is gone. */
  private dying = 0;
  u: Unit;
  private posed: Pose | null = null;
  constructor(u: Unit, readonly actor: ActorView) { this.u = u; }

  pose(g: Grid): Pose {
    const u = this.u;
    if (this.walking || this.rest > 0) return 'walk';
    if (this.aiming || u.hold) return 'aim';
    if (u.still) return 'seated';
    if (u.kind === 'body') return u.wrecked ? 'down' : againstWall(g, u.at) ? 'sit_dead' : 'dead_float';
    return u.kind === 'standing' ? 'dead_idle' : 'idle';
  }
  settle(g: Grid, snap: boolean): void {
    this.shownPose(this.pose(g));
    this.yawTo = this.pose(g) === 'sit_dead' ? wallYaw(g, this.u.at) : sideYaw(this.u.face);
    if (!snap) return;
    g.pos(this.u.at, 0, this.pos);
    if (this.pose(g) === 'sit_dead') { const s = wallSide(g, this.u.at); if (s >= 0) { this.pos.x += STEP[s]![0] * 0.34; this.pos.z += STEP[s]![1] * 0.34; } }
    this.yaw = this.yawTo;
  }
  private shownPose(p: Pose): void { if (p !== this.posed) { this.posed = p; this.actor.pose(p); } }

  /** How far the head has to turn to look at `p`: as far as a neck ring goes, which is further than a neck does. */
  reach(p: THREE.Vector3): number {
    const want = Math.atan2(p.x - this.pos.x, p.z - this.pos.z) - this.yaw;
    return THREE.MathUtils.clamp(Math.atan2(Math.sin(want), Math.cos(want)), -1.8, 1.8);
  }
  /** The light is torn out: it stutters and dies. */
  blackout(): void { if (this.glow > 0.3) this.dying = 0.42; }

  update(dt: number, g: Grid, cam: THREE.Camera): void {
    if (this.rest > 0 && !this.walking) this.rest -= dt;
    this.shownPose(this.pose(g));
    this.yaw = turnTo(this.yaw, this.yawTo, 1 - Math.exp(-dt * this.slow));
    const r = this.actor.root;
    r.position.copy(this.pos);
    r.rotation.y = this.yaw;
    r.visible = (this.shown || this.forced) && !this.hidden;
    const want = lampLit(this.u) && this.u.kind !== 'body' && (this.shown || this.forced) ? 1 : 0;
    if (this.dying > 0) {
      this.dying -= dt;
      this.glow = this.dying <= 0 ? 0 : this.dying > 0.34 || (this.dying > 0.2 && this.dying < 0.27) || (this.dying > 0.06 && this.dying < 0.1) ? 0.75 : 0.05;
      this.actor.lamp(this.glow > 0.5);
    } else if (want !== this.glow) {
      this.glow = Math.abs(want - this.glow) < 0.03 ? want : this.glow + (want - this.glow) * (1 - Math.exp(-dt * (want ? 14 : 22)));
      this.actor.lamp(this.glow > 0.5);
    }
    this.actor.twist?.(this.twist);
    if (r.visible || this.glow > 0) this.actor.update(dt, cam);
    r.updateMatrixWorld(true);
  }
}

const wallSide = (g: Grid, t: Tile): number => {
  let best = -1;
  for (const s of [3, 2, 0, 1]) {
    const [dx, dy] = STEP[s]!;
    if (g.wallBetween(t[0], t[1], t[0] + dx, t[1] + dy) && !g.doorBetween(t[0], t[1], t[0] + dx, t[1] + dy) && best < 0) best = s;
  }
  return best;
};
const againstWall = (g: Grid, t: Tile): boolean => wallSide(g, t) >= 0;
const wallYaw = (g: Grid, t: Tile): number => { const s = wallSide(g, t); return s < 0 ? 0 : Math.atan2(-STEP[s]![0], -STEP[s]![1]); };

export class Units {
  readonly group = new THREE.Group();
  readonly map = new Map<string, UnitView>();
  constructor(private readonly kit: ActorKit, private readonly dress: (o: THREE.Object3D) => void) {}

  get(id: string | null | undefined): UnitView | undefined { return id ? this.map.get(id) : undefined; }
  all(): UnitView[] { return [...this.map.values()]; }

  /** Makes sure everyone in the state has a suit; `snap` puts them where the rules say. */
  sync(s: State, g: Grid, snap: boolean): void {
    const live = new Set(s.units.map((u) => u.id));
    for (const [id, v] of this.map) if (!live.has(id)) { this.group.remove(v.actor.root); v.actor.dispose(); this.map.delete(id); }
    s.units.forEach((u, i) => {
      let v = this.map.get(u.id);
      if (!v) {
        v = new UnitView(u, this.kit.make(u.look, i * 7 + 3, u.name));
        this.dress(v.actor.root);
        this.group.add(v.actor.root);
        this.map.set(u.id, v);
        snap = true;
      }
      if (!snap) return;
      const known = asKnown(s, g, u);
      v.u = known ?? structuredClone(u);
      v.walking = v.aiming = v.forced = v.hidden = false;
      v.rest = 0; v.slow = 9; v.beamAt = null; v.twist = 0;
      v.shown = known !== null;
      v.actor.look(null);
      v.settle(g, true);
    });
  }
  occupied(p: THREE.Vector3): boolean { return this.all().some((v) => v.pos.distanceTo(p) < TILE * 0.6); }
  update(dt: number, g: Grid, cam: THREE.Camera): void { for (const v of this.map.values()) v.update(dt, g, cam); }
  dispose(): void { for (const v of this.map.values()) v.actor.dispose(); this.map.clear(); this.kit.dispose(); }
}
