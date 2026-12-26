import * as THREE from 'three';
import { BEAT, HULLS } from '../../sim/files';
import { bodyById, flareVictims, isShip } from '../../sim/step';
import type { State } from '../../sim/types';
import { MARK } from './decals';
import { GLYPH } from './glyphs';
import type { Kit } from './kit';
import { CYAN, RED, SPARK, WHITE } from './palette';
import { SPARK_SHAPE } from './particles';
import { RIBBON } from './ribbons';
import { HERALD } from './timing';

const FLARE_WARNING = 3 * BEAT;
const COLUMN = 15;                 // how high the light stands where a ship is about to drop
const a = new THREE.Vector3(), b = new THREE.Vector3();

/** What is coming whether you do anything or not, shown before it is here: waves, flares, and fuses that burn. */
export class Omens {
  private spit = 0;

  constructor(private readonly kit: Kit) {}

  frame(s: State, alpha: number): void {
    if (s.over) return;
    const running = s.act ? alpha : 0;
    this.waves(s, running);
    this.flare(s, running);
    this.fuses(s);
  }

  /** The hull layer draws the ships themselves as white light; here is where they land, and when. */
  private waves(s: State, running: number): void {
    const { kit } = this;
    for (const wave of s.waves) {
      const ticks = wave.at - s.tick, left = Math.max(0, ticks - running);
      if (ticks > HERALD) continue;
      const near = 1 - left / HERALD, beats = Math.max(1, Math.ceil(ticks / BEAT));
      for (const seed of wave.bodies) {
        const r = HULLS[seed.hull].r, x = seed.x, z = seed.z;
        kit.decals.add(MARK.dashes, x, 0.05, z, (r * 1.25) / 0.9, WHITE, 0.45 + 0.55 * near, true, 0.06, Math.round(8 + r * 6));
        // It closes in on the spot as the beat comes.
        kit.decals.add(MARK.ring, x, 0.05, z, (r * (1.3 + (left % BEAT) / BEAT)) / 0.9, WHITE, 0.5 * (1 - (left % BEAT) / BEAT), true, 0.035);
        kit.decals.add(MARK.glyph, x, 0.5, z + r * 1.25 + 0.7, 0.72, WHITE, 1, false, beats, 0, 0, 3);
        if (left < BEAT) {
          const u = 1 - left / BEAT;
          a.set(x, 0, z); b.set(x, COLUMN, z);
          kit.ribbons.line(RIBBON.tracer, b, a, 0.3 + 0.7 * u, WHITE, 0.25 + 0.75 * u, 0, 0, 1, 0, 0.5);
          kit.decals.add(MARK.glow, x, 0.05, z, r * 1.7, WHITE, 0.5 * u, true);
        }
      }
    }
  }

  /** The sun's next blow: a red edge on the side it will strike, and a cyan one where you stand in somebody's shade. */
  private flare(s: State, running: number): void {
    const { kit } = this, { flare } = s;
    if (!flare) return;
    const ticks = flare.next - s.tick;
    if (ticks > FLARE_WARNING) return;
    const near = 1 - Math.max(0, ticks - running) / FLARE_WARNING, beats = Math.max(1, Math.ceil(ticks / BEAT));
    const toSun = Math.atan2(-flare.dz, flare.dx), lit = flareVictims(s);
    const beat = 0.85 + 0.15 * Math.sin(kit.live * (3 + 5 * near));
    const edge = (id: number, color: THREE.Color, glyph: number, alpha: number): void => {
      const body = bodyById(s, id);
      if (!body || !kit.bodyAt(id, a)) return;
      const r = HULLS[body.hull].r * 1.22;
      kit.decals.add(MARK.arc, a.x, 0.15, a.z, r / 0.9, color, alpha, true, 0.075, 0, toSun, 1);
      if (!isShip(body)) return;
      const x = a.x + flare.dx * (r + 0.75), z = a.z + flare.dz * (r + 0.75);
      kit.decals.add(MARK.glyph, x - 0.42, 0.4, z, 0.55, color, alpha, false, glyph, 0, 0, 3);
      kit.decals.add(MARK.glyph, x + 0.42, 0.4, z, 0.55, color, alpha, false, beats, 0, 0, 3);
    };
    for (const v of lit) edge(v.id, RED, GLYPH.sun, (0.85 + 0.25 * near) * beat);
    if (!lit.some((v) => v.id === s.youBody)) edge(s.youBody, CYAN, GLYPH.noSun, 0.9);
  }

  /** A lit bomb spits, harder as its time runs out. Time that stands still lets it only smoulder. */
  private fuses(s: State): void {
    const { kit } = this;
    let burning = false;
    for (const body of s.bodies) for (const f of body.files) {
      if (f.kind !== 'bomb' || f.t <= 0 || !kit.partAt(f.id, a)) continue;
      burning = true;
      const near = 1 / (1 + f.t / BEAT), pulse = 0.7 + 0.3 * Math.sin(kit.live * (6 + 14 * near));
      kit.decals.add(MARK.glow, a.x, a.y + 0.35, a.z, 1.2 + near, RED, (0.6 + 0.5 * near) * pulse, false, 0, 0, 0, 1);
      for (let n = Math.floor(this.spit); n > 0; n--) {
        const turn = Math.random() * 6.283, v = 1 + Math.random() * (2 + 4 * near);
        kit.sparks.emit(0, 0.3 + Math.random() * 0.45, a.x, a.y + 0.4, a.z, Math.cos(turn) * v * 0.7, 1.5 + Math.random() * v, Math.sin(turn) * v * 0.7,
          Math.random() < 0.35 ? RED : SPARK, SPARK_SHAPE.streak, 0.05, 2.5, 6);
      }
    }
    this.spit = burning ? (this.spit % 1) + kit.step * 46 : 0;
  }
}
