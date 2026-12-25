import * as THREE from 'three';
import { BEAT, HULLS } from '../../sim/files';
import type { Preview } from '../../sim/preview';
import { bodyById } from '../../sim/step';
import type { State } from '../../sim/types';
import { MARK } from './decals';
import type { Kit } from './kit';
import { RED, SPARK, WHITE } from './palette';
import { SPARK_SHAPE } from './particles';
import { along, RIBBON } from './ribbons';

const CORD = new THREE.Color('#8f98a6');
const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), spark = new THREE.Vector3(), notch = new THREE.Vector3();

/** The fuse: a white-hot spark crawls from the ship you touched, along a cable, to your hull. */
export class Trace {
  private from: number | null = null;
  private at = 0;                  // eased 0..1 along the cable
  private seen = 0;                // fades the whole thing in and out
  private spit = 0;

  constructor(private readonly kit: Kit) {}

  clear(): void { this.from = null; this.at = 0; this.seen = 0; }

  frame(s: State, dt: number, preview: Preview | null): void {
    const { kit } = this;
    const planned = preview?.ok ? preview.touching : null;
    const source = s.traceFrom ?? planned;
    if (source !== null) this.from = source;
    this.seen += ((source !== null ? 1 : 0) - this.seen) * (1 - Math.exp(-dt * 7));
    this.at += (s.trace / s.traceMax - this.at) * (1 - Math.exp(-dt * 12));
    const you = bodyById(s, s.youBody);
    if (this.from === null || this.seen < 0.02 || !you || !kit.bodyAt(this.from, a) || !kit.bodyAt(you.id, b)) return;
    a.y = b.y = 0.3;
    // Bowed toward the viewer, so it never lies on top of that ship's own red arrow.
    c.addVectors(a, b).multiplyScalar(0.5);
    c.z += 1.6 + a.distanceTo(b) * 0.16; c.y += 0.8;
    const reach = HULLS[you.hull].r * 0.9 / Math.max(1, a.distanceTo(b));
    const p = this.at * (1 - reach), end = 1 - reach, anger = Math.max(0, (this.at - 0.55) / 0.45);
    const lit = this.at > 0.004 ? 1 : 0;
    kit.ribbons.curve(RIBBON.cable, a, c, b, 0.13, CORD, 1 * this.seen, 0, p, end);
    // One notch per beat: how much more touching the fuse will stand.
    const beats = Math.round(s.traceMax / BEAT);
    for (let i = 1; i < beats; i++) {
      const u = (i / beats) * end;
      if (u < p) continue;
      along(a, c, b, u, notch);
      kit.decals.add(MARK.dot, notch.x, notch.y, notch.z, 0.13, WHITE, 0.9 * this.seen, false, 0, 0, 0, 0.3);
    }
    if (planned !== null && preview && preview.end.trace > s.trace) {
      // Where this very move would leave the spark.
      along(a, c, b, Math.min(1, preview.end.trace / preview.end.traceMax) * end, notch);
      kit.decals.add(MARK.ring, notch.x, notch.y, notch.z, 0.42, WHITE, 0.9, false, 0.05, 0, 0, 0.5);
    }
    if (!lit) return;
    const flick = 0.75 + 0.25 * Math.sin(kit.live * 43) * Math.sin(kit.live * 29);
    kit.ribbons.curve(RIBBON.fuse, a, c, b, 0.13 + anger * 0.12, WHITE, (0.7 + anger * 0.6) * this.seen, 0, 0, Math.max(0.002, p));
    along(a, c, b, p, spark);
    const size = 0.95 + anger * 1.1;
    kit.decals.add(MARK.glow, spark.x, spark.y, spark.z, size * 1.7 * flick, anger > 0.3 ? RED : SPARK, (0.8 + anger * 0.5) * this.seen, false, 0, 0, 0, 0.5);
    kit.decals.add(MARK.star, spark.x, spark.y, spark.z, size * flick, WHITE, 1.7 * this.seen, false, 0, 0, kit.live * 7, 1);
    // Hissing: it spits with the effects clock, so a frozen fuse only smoulders.
    this.spit += kit.step * (34 + anger * 90);
    while (this.spit > 1) {
      this.spit--;
      const turn = Math.random() * 6.283, v = 1.5 + Math.random() * (3 + anger * 4);
      kit.sparks.emit(0, 0.25 + Math.random() * 0.4, spark.x, spark.y, spark.z, Math.cos(turn) * v, Math.random() * v * 0.8, Math.sin(turn) * v,
        Math.random() < 0.3 ? WHITE : SPARK, SPARK_SHAPE.streak, 0.045 + anger * 0.02, 3, 5);
    }
    if (anger > 0) {
      const throb = 0.6 + 0.4 * Math.sin(kit.live * (8 + anger * 14));
      kit.decals.add(MARK.dashes, b.x, 0.05, b.z, HULLS[you.hull].r * (2 - anger * 0.5), RED, anger * throb * this.seen, true, 0.06 + anger * 0.05, 18, kit.live * 0.6);
    }
  }
}
