import * as THREE from 'three';
import { MARK, type Decals } from './decals';
import { along, RIBBON, type Ribbons } from './ribbons';
import type { Puffs, Sparks } from './particles';
import { SPARK_SHAPE } from './particles';
import { FIRE, SMOKE, SPARK } from './palette';
import { CLAW_OUT } from './timing';

// Things that happen once and are gone in a second or two: rings that grow, bolts that fly, cables that snap. They are
// CPU records on the effects clock, drawn into the frame batches, so they hang in the air when time stops.

const easeOut = (k: number): number => 1 - (1 - k) ** 3;

export interface RingSpec {
  style: number; at: THREE.Vector3; from: number; to: number; life: number; color: THREE.Color;
  alpha?: number; delay?: number; flat?: boolean; p?: number; q?: number; rise?: number; pull?: number; turn?: number;
  /** The mark's own shape changes with age: p is fed 0..1. */
  ages?: boolean;
}

interface Ring extends Required<RingSpec> { birth: number }

export class Rings {
  private readonly live: Ring[] = [];

  constructor(private readonly decals: Decals) {}

  add(clock: number, r: RingSpec): void {
    if (this.live.length >= 96) this.live.shift();
    this.live.push({
      alpha: 1, delay: 0, flat: true, p: 0.05, q: 0, rise: 0, pull: 0, turn: 0, ages: false, ...r,
      at: r.at.clone(), birth: clock + (r.delay ?? 0),
    });
  }

  draw(clock: number): void {
    for (let i = this.live.length - 1; i >= 0; i--) {
      const r = this.live[i]!, k = (clock - r.birth) / r.life;
      if (k >= 1) { this.live.splice(i, 1); continue; }
      if (k < 0) continue;
      const size = r.from + (r.to - r.from) * easeOut(k);
      this.decals.add(r.style, r.at.x, r.at.y + r.rise * easeOut(k), r.at.z, size, r.color, r.alpha * (1 - k * k),
        r.flat, r.ages ? k : r.p, r.q, r.turn, r.pull);
    }
  }

  clear(): void { this.live.length = 0; }
}

export type StreakKind = 'bolt' | 'lance' | 'claw' | 'jump' | 'whip' | 'fall' | 'comet';

interface Streak {
  kind: StreakKind; birth: number; life: number; a: THREE.Vector3; c: THREE.Vector3; b: THREE.Vector3;
  color: THREE.Color; width: number; seed: number; shed: number;
}

const p0 = new THREE.Vector3(), p1 = new THREE.Vector3(), p2 = new THREE.Vector3(), side = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const CLAW_STEEL = new THREE.Color('#f0c878'), CABLE = new THREE.Color('#b08a5a');

/** A ship that falls and a file on a hook finish their way while everything else holds its breath. */
export const keepsMoving = (kind: StreakKind): boolean => kind === 'fall' || kind === 'claw';

export class Streaks {
  private readonly live: Streak[] = [];

  constructor(private readonly ribbons: Ribbons, private readonly marks: Decals, private readonly sparks: Sparks, private readonly puffs: Puffs) {}

  add(clock: number, kind: StreakKind, a: THREE.Vector3, b: THREE.Vector3, life: number, color: THREE.Color, width: number,
    arch = 0, delay = 0): void {
    if (this.live.length >= 48) this.live.shift();
    const c = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
    c.y += arch;
    if (kind === 'fall') c.copy(a).y += arch;            // straight down at first, then away
    this.live.push({ kind, birth: clock + delay, life, a: a.clone(), b: b.clone(), c, color, width, seed: Math.random(), shed: 0 });
  }

  /** `now` never stops: see `keepsMoving`. */
  draw(clock: number, now: number): void {
    for (let i = this.live.length - 1; i >= 0; i--) {
      const s = this.live[i]!, k = ((keepsMoving(s.kind) ? now : clock) - s.birth) / s.life;
      if (k >= 1) { this.live.splice(i, 1); continue; }
      if (k >= 0) this[s.kind](s, k);
    }
  }

  clear(): void { this.live.length = 0; }

  /** The tail keeps the whole line readable for a moment after the head has struck. */
  private bolt(s: Streak, k: number): void {
    const head = Math.min(1, k / 0.32), tail = Math.max(0, (k - 0.14) / 0.6);
    this.ribbons.line(RIBBON.line, s.a, s.b, s.width * 0.55, s.color, (1 - k) * 0.55, 0, 0, head);
    if (tail < head) this.ribbons.line(RIBBON.tracer, s.a, s.b, s.width * 1.5, s.color, 1.5, 0, tail, head);
    along(s.a, s.c, s.b, head, p0);
    this.marks.add(MARK.glow, p0.x, p0.y, p0.z, s.width * 4.5, s.color, 1.2 * (1 - k), false, 0, 0, 0, 0.6);
  }

  private lance(s: Streak, k: number): void {
    const burn = Math.max(0, 1 - k * 4), glow = (1 - k) ** 2;
    this.ribbons.line(RIBBON.tracer, s.b, s.a, s.width * (0.5 + burn * 1.6), s.color, 0.5 + glow, 0, 0, 1, 0, 2);
    this.ribbons.line(RIBBON.line, s.a, s.b, s.width * (0.3 + burn * 0.7 + glow * 0.2), s.color, 0.35 + glow * 1.4, 0, 0, 1, 0, 2.2);
    if (burn > 0) this.ribbons.line(RIBBON.line, s.a, s.b, s.width * (0.12 + burn * 0.42), WHITE_HOT, burn * 2.2, 0, 0, 1, 0, 2.4);
    // The afterglow unravels into beads that drift off the line.
    this.ribbons.line(RIBBON.dots, s.a, s.b, s.width * (0.30 + k * 0.5), s.color, Math.min(1, k * 4) * glow * 0.8, 0.9);
  }

  private claw(s: Streak, k: number): void {
    const out = k < CLAW_OUT ? k / CLAW_OUT : 1 - ((k - CLAW_OUT) / (1 - CLAW_OUT)) ** 2;
    const reach = Math.max(0.02, out);
    this.ribbons.curve(RIBBON.cable, s.a, s.c, s.b, 0.13, CABLE, 1, 0, 0, reach, 0, 0.8);
    along(s.a, s.c, s.b, reach, p0);
    along(s.a, s.c, s.b, Math.max(0, reach - 0.03), p1);
    const ahead = p2.subVectors(p0, p1).normalize();
    side.crossVectors(ahead, UP).normalize();
    // Three bent fingers, shut once it has bitten.
    const open = k < CLAW_OUT ? 1.05 : 0.6;
    for (let f = -1; f <= 1; f++) {
      const elbow = fingerElbow.copy(p0).addScaledVector(side, f * open).addScaledVector(ahead, 0.55);
      if (f === 0) elbow.y += open;
      const tip = fingerTip.copy(p0).addScaledVector(side, f * open * 0.3).addScaledVector(ahead, 1.35);
      this.ribbons.curve(RIBBON.cable, p0, elbow, tip, 0.2, CLAW_STEEL, 1, 0, 0, 1, 0, 1);
    }
    this.marks.add(MARK.dot, p0.x, p0.y, p0.z, 0.34, CLAW_STEEL, 1, false, 0, 0, 0, 1.2);
  }

  private jump(s: Streak, k: number): void {
    const head = Math.min(1, k / 0.3), fade = 1 - k;
    this.ribbons.curve(RIBBON.lightning, s.a, s.c, s.b, s.width, s.color, fade * 1.4, 0, 0, head, 0, 0.5);
    this.ribbons.curve(RIBBON.tracer, s.a, s.c, s.b, s.width * 1.6, s.color, fade * 1.6, 0, Math.max(0, k * 1.5 - 0.35), head, 0, 0.5);
  }

  /** A cable torn off its mount: it lashes about its root and droops. */
  private whip(s: Streak, k: number): void {
    const lash = Math.sin(k * 15 + s.seed * 6) * (1 - k) * 1.5;
    p0.copy(s.b).sub(s.a);
    side.crossVectors(p0, UP).normalize();
    p1.copy(s.b).addScaledVector(side, lash); p1.y -= k * k * 1.6;
    p2.copy(s.c).addScaledVector(side, -lash * 0.9); p2.y += (1 - k) * 0.6;
    const alpha = Math.min(1, (1 - k) * 4);
    this.ribbons.curve(RIBBON.cable, s.a, p2, p1, s.width, s.color, alpha, 0, 0, 1, 0, 0.5);
    this.marks.add(MARK.glow, p1.x, p1.y, p1.z, 0.45, SPARK, (1 - k) * 1.3, false, 0, 0, 0, 0.8);
  }

  private comet(s: Streak, k: number): void {
    const head = easeOut(k);
    this.ribbons.curve(RIBBON.tracer, s.a, s.c, s.b, s.width * 2, s.color, 1.5, 0, Math.max(0, head - 0.55 * (1 - k)), head, 0, 0.6);
    along(s.a, s.c, s.b, head, p0);
    this.marks.add(MARK.star, p0.x, p0.y, p0.z, s.width * 6, s.color, 1 - k * 0.7, false, 0, 0, s.seed * 3, 0.8);
  }

  /** Down into the planet: a long burning scratch that sheds smoke and embers. */
  private fall(s: Streak, k: number): void {
    const head = k, tail = Math.max(0, head - 0.4);
    this.ribbons.curve(RIBBON.tracer, s.a, s.c, s.b, s.width * (1 - k * 0.6), FIRE, 1.5 * (1 - k), 0, tail, Math.max(0.002, head));
    along(s.a, s.c, s.b, head, p0);
    this.marks.add(MARK.glow, p0.x, p0.y, p0.z, s.width * 3 * (1 - k * 0.5), FIRE, 1.3 * (1 - k), false);
    while (s.shed < head) {
      s.shed += 0.03;
      along(s.a, s.c, s.b, s.shed, p1);
      const j = 0.25;
      this.puffs.emit(0, 1.3 + Math.random() * 0.7, p1.x, p1.y, p1.z, (Math.random() - 0.5) * j, 0.4, (Math.random() - 0.5) * j, SMOKE,
        0.75, s.width * 0.5, s.width * 1.5 * (1 - k * 0.5), 0.75, 2);
      this.sparks.emit(0, 0.9, p1.x, p1.y, p1.z, (Math.random() - 0.5) * 3, Math.random() * 2, (Math.random() - 0.5) * 3, SPARK, SPARK_SHAPE.streak, 0.05, 1.5, 2);
    }
  }
}

const WHITE_HOT = new THREE.Color(1.1, 1.08, 1);
const fingerElbow = new THREE.Vector3(), fingerTip = new THREE.Vector3();
