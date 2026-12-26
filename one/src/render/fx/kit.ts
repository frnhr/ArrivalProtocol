import * as THREE from 'three';
import { HULLS } from '../../sim/files';
import type { Body, FileKind, State } from '../../sim/types';
import type { HullLayer, RenderCtx } from '../types';
import { Decals } from './decals';
import { makeNoise } from './noise';
import { Puffs, Shards, Sparks } from './particles';
import { Ribbons } from './ribbons';
import { Rings, Streaks, keepsMoving, type RingSpec, type StreakKind } from './timed';

/** Frozen time still creeps: smoke, embers and shock rings hang in the air like a held breath. */
const HELD = 0.06;
/** After something happens the effects clock runs on for a moment, so a bang is seen in full before it freezes. */
const FOLLOW_THROUGH = 0.36;

/** What every part of the effects layer shares: the pools, the clocks and where things are. */
export class Kit {
  readonly ribbons: Ribbons;
  readonly decals: Decals;
  readonly sparks: Sparks;
  readonly puffs: Puffs;
  readonly shards: Shards;
  private readonly noise: THREE.DataTexture;
  private readonly ringPool: Rings;
  private readonly streakPool: Streaks;
  private readonly parts = new Map<number, THREE.Vector3>();
  private readonly bodies = new Map<number, THREE.Vector3>();
  private follow = 0;

  /** Seconds on the effects clock: slows to a creep while time is stopped. */
  clock = 0;
  /** Effects-clock seconds since the last frame. */
  step = 0;
  /** Seconds that never stop, for flicker. */
  live = 0;

  constructor(readonly ctx: RenderCtx, readonly hulls: HullLayer, readonly group: THREE.Group) {
    this.noise = makeNoise();
    this.puffs = new Puffs(this.noise, ctx.sun, 420);
    this.shards = new Shards(ctx.sun, 220);
    this.sparks = new Sparks(1800);
    this.ribbons = new Ribbons(this.noise, 320);
    this.decals = new Decals(this.noise, 320);
    this.ringPool = new Rings(this.decals);
    this.streakPool = new Streaks(this.ribbons, this.decals, this.sparks, this.puffs);
    [this.shards, this.puffs, this.decals, this.ribbons, this.sparks].forEach((pool, i) => {
      pool.mesh.renderOrder = 20 + i;
      group.add(pool.mesh);
    });
  }

  /** Fewer particles on weak machines and for people who asked for calm. */
  count(n: number): number {
    return Math.max(1, Math.round(n * (this.ctx.quality === 'low' ? 0.55 : 1) * (this.ctx.reducedMotion ? 0.5 : 1)));
  }

  advance(dt: number, flow: number): void {
    // The picture's quality can change in the middle of a battle.
    const share = this.ctx.quality === 'low' ? 0.42 : 1;
    this.sparks.share = this.puffs.share = this.shards.share = share;
    this.follow = Math.max(0, this.follow - dt);
    const pace = Math.max(HELD + (1 - HELD) * flow, Math.min(1, this.follow / 0.1));
    this.step = dt * pace;
    this.clock += this.step;
    this.live += dt;
    this.sparks.tick(this.clock);
    this.puffs.tick(this.clock);
    this.shards.tick(this.clock);
    this.ribbons.time = this.live;
    this.decals.time = this.live;
    this.sparks.mesh.material.uniforms['uTime']!.value = this.live;
  }

  /** Something just happened: let it play out a little even if time stops now. */
  keepGoing(): void { this.follow = FOLLOW_THROUGH; }

  begin(): void { this.ribbons.begin(); this.decals.begin(); }

  end(): void {
    this.streakPool.draw(this.clock, this.live);
    this.ringPool.draw(this.clock);
    this.ribbons.end();
    this.decals.end();
  }

  ring(r: RingSpec): void { this.ringPool.add(this.clock, r); }

  streak(kind: StreakKind, a: THREE.Vector3, b: THREE.Vector3, life: number, color: THREE.Color, width: number, arch = 0, delay = 0): void {
    this.streakPool.add(keepsMoving(kind) ? this.live : this.clock, kind, a, b, life, color, width, arch, delay);
  }

  // Bodies and files are often gone by the time their event arrives, so remember where each was last drawn.
  remember(s: State): void {
    for (const b of s.bodies) {
      let p = this.bodies.get(b.id);
      if (!p) this.bodies.set(b.id, p = new THREE.Vector3(b.x, 0, b.z));
      if (!this.hulls.bodyAt(b.id, p)) p.set(b.x, 0, b.z);
      for (const f of b.files) {
        let q = this.parts.get(f.id);
        // One that has just changed hands is on no hull yet: until it is, it stays where it was taken from.
        if (!q) this.parts.set(f.id, q = p.clone());
        this.hulls.partAt(f.id, q);
      }
    }
  }

  bodyAt(id: number, out: THREE.Vector3): THREE.Vector3 | null {
    const p = this.bodies.get(id);
    return p ? out.copy(p) : null;
  }

  partAt(file: number, out: THREE.Vector3): THREE.Vector3 | null {
    const p = this.parts.get(file);
    return p ? out.copy(p) : null;
  }

  /** Where slot `index` sits on a hull: files run along the spine, top file at the nose. */
  slotAt(b: Body, index: number, out: THREE.Vector3): THREE.Vector3 {
    this.bodyAt(b.id, out) ?? out.set(b.x, 0, b.z);
    const nose = this.hulls.noseOf(b.id, slotNose);
    if (nose) out.addScaledVector(nose, HULLS[b.hull].r * (0.75 - (1.5 * index) / Math.max(1, b.files.length)));
    out.y += 0.35;
    return out;
  }

  clear(): void {
    this.sparks.clear(); this.puffs.clear(); this.shards.clear();
    this.ringPool.clear(); this.streakPool.clear();
    this.parts.clear(); this.bodies.clear();
    this.clock = 0; this.follow = 0;
  }

  dispose(): void {
    for (const pool of [this.sparks, this.puffs, this.shards, this.ribbons, this.decals]) pool.dispose();
    this.noise.dispose();
  }
}

const slotNose = new THREE.Vector3();

/** One model of each kind, reused: the beam and the hand each keep their own shelf. */
export class PartShelf {
  private readonly models = new Map<FileKind, THREE.Object3D>();
  private shown: THREE.Object3D | null = null;

  constructor(private readonly hulls: HullLayer, private readonly group: THREE.Group) {}

  show(kind: FileKind): THREE.Object3D {
    let model = this.models.get(kind);
    if (!model) {
      // A holder, so the model's own offset or scale survives being tumbled and resized here.
      model = new THREE.Group().add(this.hulls.partModel(kind));
      this.models.set(kind, model);
    }
    if (model !== this.shown) {
      this.hide();
      this.group.add(model);
      this.shown = model;
    }
    return model;
  }

  hide(): void {
    if (this.shown) this.group.remove(this.shown);
    this.shown = null;
  }
}
