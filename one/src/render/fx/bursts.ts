import * as THREE from 'three';
import type { FileKind, HullKind } from '../../sim/types';
import { HULLS } from '../../sim/files';
import { MARK } from './decals';
import type { Kit } from './kit';
import { AMBER, BONE, CYAN, FIRE, GLASS, GRAPHITE, RED, RIME, RUST, SMOKE, SPARK, WHITE } from './palette';
import { SPARK_SHAPE } from './particles';

// Recipes: what each thing that happens throws into the air.

const { streak, square, mote } = SPARK_SHAPE;
const at = new THREE.Vector3();
const rand = (a: number, b: number): number => a + Math.random() * (b - a);
const HOT_WHITE = new THREE.Color('#fff3dc');
const DARK_SMOKE = new THREE.Color('#6b6470');
const DUST = new THREE.Color('#b59a7c');

/** A direction on the upper half of a ball, flattened so bursts spread over the battle plane. */
const dir = new THREE.Vector3();
function outward(flat: number): THREE.Vector3 {
  const a = Math.random() * Math.PI * 2, y = Math.random() * 1.1 - 0.1;
  const r = Math.sqrt(Math.max(0, 1 - y * y));
  return dir.set(Math.cos(a) * r, y * flat, Math.sin(a) * r);
}

export function sprayOut(kit: Kit, p: THREE.Vector3, n: number, color: THREE.Color, speed: number, size: number, life: number,
  shape: number = streak, delay = 0, gravity = 1.5): void {
  for (let i = kit.count(n); i > 0; i--) {
    const v = outward(0.9).multiplyScalar(speed * rand(0.25, 1));
    kit.sparks.emit(delay, life * rand(0.5, 1), p.x, p.y, p.z, v.x, v.y, v.z, color, shape, size * rand(0.6, 1.2), 2.6, gravity);
  }
}

/** Sparks in a cone: off a struck plate, out of a muzzle. */
export function sprayAlong(kit: Kit, p: THREE.Vector3, d: THREE.Vector3, n: number, color: THREE.Color, speed: number, size: number,
  life: number, spread = 0.5, delay = 0): void {
  for (let i = kit.count(n); i > 0; i--) {
    const v = outward(1).multiplyScalar(spread).add(d).multiplyScalar(speed * rand(0.3, 1));
    kit.sparks.emit(delay, life * rand(0.5, 1), p.x, p.y, p.z, v.x, v.y, v.z, color, streak, size * rand(0.6, 1.2), 3, 1.5);
  }
}

export function statics(kit: Kit, p: THREE.Vector3, n: number, reach: number, life: number, delay = 0): void {
  for (let i = kit.count(n); i > 0; i--) {
    const v = outward(0.7);
    const r = reach * Math.sqrt(Math.random());
    kit.sparks.emit(delay + Math.random() * 0.15, life * rand(0.4, 1), p.x + v.x * r, p.y + Math.abs(v.y) * r * 0.7, p.z + v.z * r,
      v.x * 0.8, rand(0.2, 1.4), v.z * 0.8, WHITE, square, rand(0.04, 0.15), 1.5, 0);
  }
}

/** The hero. Flash, a ring that tears across the plane, a fireball that rolls and cools, embers, and smoke in the sun. */
export function boom(kit: Kit, x: number, z: number, r: number, delay: number): void {
  at.set(x, 0.4, z);
  kit.ring({ style: MARK.star, at, from: r * 2.6, to: r * 1.4, life: 0.17, color: HOT_WHITE, alpha: kit.ctx.reducedMotion ? 0.7 : 2, flat: false, delay, pull: 3, turn: rand(0, 1) });
  kit.ring({ style: MARK.glow, at, from: r * 2.4, to: r * 1.6, life: 0.7, color: FIRE, alpha: 0.8, flat: false, delay, pull: 2 });
  at.y = 0.05;
  kit.ring({ style: MARK.shock, at, from: 0.4, to: r * 1.9, life: 0.85, color: FIRE, alpha: 1.15, delay, ages: true });
  kit.ring({ style: MARK.ring, at, from: 0.3, to: r * 2.7, life: 0.95, color: HOT_WHITE, alpha: 0.55, delay: delay + 0.05, p: 0.035 });
  at.y = 0.4;
  // Core first and hottest; then lobes thrown outward, so the ball has a bumpy silhouette instead of a round one.
  for (let i = 0; i < 5; i++) {
    kit.puffs.emit(delay, rand(0.75, 1.0), x + rand(-0.3, 0.3), 0.4, z + rand(-0.3, 0.3), rand(-0.6, 0.6), rand(0.4, 1), rand(-0.6, 0.6),
      SMOKE, 1.35, r * 0.4, r * 0.88, 1, 2.5, 0.3);
  }
  for (let i = kit.count(17); i > 0; i--) {
    const v = outward(0.8), speed = rand(3.4, 8.2), size = r * rand(0.23, 0.42);
    kit.puffs.emit(delay + rand(0, 0.06), rand(0.8, 1.6), x + v.x * 0.4, 0.4 + v.y * 0.3, z + v.z * 0.4, v.x * speed, v.y * speed, v.z * speed,
      DARK_SMOKE, rand(0.95, 1.3), size * 0.55, size * 1.7, 1, 3.2, rand(0.2, 0.6));
  }
  // Fingers of fire shot far out, each drawn by a string of shrinking puffs.
  for (let f = kit.count(7); f > 0; f--) {
    const v = outward(0.55), vx = v.x, vy = Math.abs(v.y) + 0.1, vz = v.z, speed = rand(9, 16);
    for (let i = 0; i < 6; i++) {
      const s = speed * (0.35 + i * 0.13);
      kit.puffs.emit(delay + i * 0.012, rand(0.6, 0.95) + (5 - i) * 0.07, x, 0.4, z, vx * s, vy * s, vz * s, DARK_SMOKE, 1.15, 0.30 - i * 0.025, 0.66 - i * 0.06, 1, 3, 0.1);
    }
  }
  for (let i = kit.count(9); i > 0; i--) {
    const v = outward(0.6), s = rand(0.8, 2.4);
    kit.puffs.emit(delay + rand(0.12, 0.4), rand(2.6, 4.6), x + v.x * r * 0.35, 0.3 + v.y, z + v.z * r * 0.35, v.x * s, v.y * s, v.z * s,
      SMOKE, 0.22, r * 0.25, r * rand(0.5, 0.8), 0.72, 1.4, rand(0.15, 0.45));
  }
  sprayOut(kit, at, 60, SPARK, 17, 0.085, 1.1, streak, delay, 2.5);
  for (let i = kit.count(34); i > 0; i--) {
    const v = outward(0.9), s = rand(2, 8);
    kit.sparks.emit(delay, rand(1.4, 3.4), x, 0.4, z, v.x * s, v.y * s, v.z * s, FIRE, mote, rand(0.07, 0.15), 1.9, 0.25, 1.4);
  }
  shards(kit, at, 12, GRAPHITE, 11, 0.5, 1, delay);
  shards(kit, at, 12, BONE, 13, 0.42, 0.6, delay);
}

export function shards(kit: Kit, p: THREE.Vector3, n: number, color: THREE.Color, speed: number, size: number, heat: number, delay = 0): void {
  for (let i = kit.count(n); i > 0; i--) {
    const v = outward(0.8), s = speed * rand(0.2, 1);
    kit.shards.emit(delay, rand(1.6, 3.6), p.x + v.x * 0.3, p.y + 0.1, p.z + v.z * 0.3, v.x * s, v.y * s * 0.8, v.z * s, color,
      heat * rand(0.3, 1), size * rand(0.35, 1.2), 1.1, 0.8);
  }
}

/** A body breaks up. Ships burn, rocks crumble to dust, a loose file just pops. */
export function shatter(kit: Kit, hull: HullKind, p: THREE.Vector3, delay: number): void {
  const r = HULLS[hull].r;
  if (hull === 'loose') { sprayOut(kit, p, 14, SPARK, 5, 0.06, 0.6, streak, delay); shards(kit, p, 4, GRAPHITE, 4, 0.2, 0.5, delay); return; }
  const stone = hull === 'rock' || hull === 'moon';
  const color = stone ? DUST : RUST;
  shards(kit, p, 9 + r * 13, stone ? DUST : BONE, 3 + r * 3.6, 0.22 + r * 0.22, stone ? 0.05 : 0.7, delay);
  shards(kit, p, 5 + r * 5, stone ? RUST : GRAPHITE, 2 + r * 2, 0.24 + r * 0.24, stone ? 0 : 0.9, delay);
  for (let i = kit.count(7 + r * 6); i > 0; i--) {
    const v = outward(0.7), s = rand(1, 2.6 + r * 2), size = r * rand(0.26, 0.5);
    kit.puffs.emit(delay + rand(0, 0.12), rand(1.1, 2.9), p.x + v.x * r * 0.4, p.y + v.y * r * 0.25, p.z + v.z * r * 0.4, v.x * s, v.y * s, v.z * s,
      stone ? color : DARK_SMOKE, stone ? 0 : rand(0.5, 1.15), size * 0.6, size * 1.7, 0.92, 2.2, 0.2);
  }
  sprayOut(kit, p, 16 + r * 12, stone ? DUST : SPARK, 5 + r * 3, 0.07, 0.9, streak, delay);
  p.y = 0.05;
  kit.ring({ style: MARK.shock, at: p, from: r * 0.3, to: r * 2.1, life: 0.6, color, alpha: 0.9, delay, ages: true });
}

/** The top file burned: a bite out of the hull, right where that machine stood. */
export function burn(kit: Kit, p: THREE.Vector3, kind: FileKind, delay: number): void {
  if (kind === 'update') { statics(kit, p, 46, 1.2, 1.3, delay); }
  const color = kind === 'you' ? CYAN : SPARK;
  kit.ring({ style: MARK.star, at: p, from: 0.5, to: 1.7, life: 0.2, color, alpha: 1.3, flat: false, delay, pull: 1.5, turn: rand(0, 2) });
  sprayOut(kit, p, 20, color, 7.5, 0.06, 0.75, streak, delay);
  for (let i = kit.count(6); i > 0; i--) {
    const v = outward(0.9);
    kit.puffs.emit(delay + rand(0, 0.08), rand(0.7, 1.7), p.x, p.y, p.z, v.x * 1.7, Math.abs(v.y) * 1.6, v.z * 1.7, DARK_SMOKE,
      rand(0.7, 1.15), 0.24, rand(0.45, 0.8), 0.9, 2.6, 0.35);
  }
  shards(kit, p, 6, kind === 'plate' ? BONE : GRAPHITE, 6.5, 0.3, 0.9, delay);
}

export function impact(kit: Kit, p: THREE.Vector3, from: THREE.Vector3, color: THREE.Color, delay: number): void {
  dir2.subVectors(from, p).setY(0.35).normalize();
  kit.ring({ style: MARK.star, at: p, from: 1.5, to: 0.5, life: 0.16, color, alpha: 1.6, flat: false, delay, pull: 1.5, turn: rand(0, 2) });
  sprayAlong(kit, p, dir2, 18, SPARK, 9, 0.06, 0.55, 0.75, delay);
}
const dir2 = new THREE.Vector3();

export function muzzle(kit: Kit, p: THREE.Vector3, toward: THREE.Vector3, color: THREE.Color, size: number): void {
  dir2.subVectors(toward, p).normalize();
  const nose = at.copy(p).addScaledVector(dir2, 0.5 * size);
  kit.ring({ style: MARK.star, at: nose, from: 1.3 * size, to: 0.4, life: 0.14, color, alpha: 1.8, flat: false, pull: 1.5, turn: rand(0, 2) });
  sprayAlong(kit, nose, dir2, 9 * size, color, 8, 0.05, 0.3, 0.35);
  for (let i = 0; i < 3; i++) {
    kit.puffs.emit(0, rand(0.4, 0.8), nose.x, nose.y, nose.z, dir2.x * (1 + i), 0.3, dir2.z * (1 + i), BONE, 0.3, 0.14 * size, 0.42 * size, 0.5, 3, 0.2);
  }
}

/** A bubble bursts. The hull layer tears its film; this is the snap and the droplets. */
export function pop(kit: Kit, p: THREE.Vector3, r: number): void {
  p.y = 0.4;
  kit.ring({ style: MARK.ring, at: p, from: r * 1.2, to: r * 1.9, life: 0.4, color: GLASS, alpha: 1, flat: false, p: 0.05, pull: r });
  for (let i = kit.count(60); i > 0; i--) {
    const a = Math.random() * 6.283, e = rand(-0.5, 1), c = Math.cos(e);
    kit.sparks.emit(0, rand(0.5, 1.2), p.x + Math.cos(a) * c * r * 1.25, p.y + Math.sin(e) * r, p.z + Math.sin(a) * c * r * 1.25,
      Math.cos(a) * 2.4, rand(0, 1.5), Math.sin(a) * 2.4, GLASS, mote, rand(0.05, 0.12), 1.8, 1.4);
  }
}

/** The payoff of a theft: warm light sweeps out and lifts off the hull like lanterns. */
export function freed(kit: Kit, p: THREE.Vector3, r: number, crew: number, delay: number): void {
  p.y = 0.1;
  kit.ring({ style: MARK.shock, at: p, from: r * 0.6, to: r * 2.7, life: 1.1, color: AMBER, alpha: 1.1, delay, ages: true });
  for (let i = 0; i < 3; i++) {
    kit.ring({ style: MARK.ring, at: p, from: r * 1.25, to: r * (1.45 - i * 0.12), life: 1.5 + i * 0.25, color: AMBER, alpha: 1.1 - i * 0.25, delay: delay + i * 0.16, rise: 1.6 + i * 0.7, p: 0.06 });
  }
  kit.ring({ style: MARK.glow, at: p, from: r * 1.2, to: r * 2.2, life: 1.3, color: AMBER, alpha: 0.9, delay, flat: false, pull: 1 });
  const lanterns = 40 + Math.min(50, crew / 10);
  for (let i = kit.count(lanterns); i > 0; i--) {
    const a = Math.random() * 6.283, d = r * Math.sqrt(Math.random()) * 1.15;
    kit.sparks.emit(delay + rand(0, 0.5), rand(1.8, 4), p.x + Math.cos(a) * d, rand(0.2, 0.8), p.z + Math.sin(a) * d,
      rand(-0.25, 0.25), rand(1.2, 3), rand(-0.25, 0.25), AMBER, mote, rand(0.07, 0.17), 0.7, 0, 1.3);
  }
}

/**
 * A ship goes down with people aboard. No bang of its own: once the fire has thinned, a few lights leave the wreck, drift
 * apart and go out, one after another.
 */
export function lost(kit: Kit, p: THREE.Vector3, r: number, crew: number): void {
  const lights = Math.min(16, 5 + Math.round(crew / 40));
  for (let i = 0; i < lights; i++) {
    const a = Math.random() * 6.283, d = r * Math.sqrt(Math.random()) * 0.9, s = rand(0.15, 0.5);
    kit.sparks.emit(0.15 + i * 0.1, rand(2.6, 5.2), p.x + Math.cos(a) * d, rand(0.3, 0.9), p.z + Math.sin(a) * d,
      Math.cos(a) * s, rand(0.1, 0.45), Math.sin(a) * s, AMBER, mote, rand(0.2, 0.32), 0.35, 0, 1.3);
  }
}

/** Cold settles on a ship: rime drifts down and stays. */
export function sleep(kit: Kit, p: THREE.Vector3, r: number): void {
  p.y = 0.1;
  kit.ring({ style: MARK.ring, at: p, from: r * 1.9, to: r * 1.1, life: 0.9, color: RIME, alpha: 0.8, p: 0.05 });
  for (let i = kit.count(46); i > 0; i--) {
    const a = Math.random() * 6.283, d = r * Math.sqrt(Math.random()) * 1.2;
    kit.sparks.emit(rand(0, 0.5), rand(0.9, 2), p.x + Math.cos(a) * d, rand(1.2, 2.8), p.z + Math.sin(a) * d, rand(-0.2, 0.2), rand(-1.4, -0.6), rand(-0.2, 0.2),
      RIME, mote, rand(0.05, 0.11), 0.6, 0);
  }
  for (let i = kit.count(5); i > 0; i--) {
    kit.puffs.emit(rand(0, 0.3), rand(1.4, 2.4), p.x + rand(-r, r) * 0.7, 0.8, p.z + rand(-r, r) * 0.4, rand(-0.4, 0.4), -0.1, rand(-0.4, 0.4), RIME, 0, r * 0.2, r * 0.5, 0.28, 1.5);
  }
}

/** Your ship has it as it brushes past. */
export function scooped(kit: Kit, p: THREE.Vector3): void {
  sprayOut(kit, p, 14, CYAN, 4.5, 0.05, 0.5);
  kit.ring({ style: MARK.ring, at: p, from: 1.7, to: 0.5, life: 0.28, color: CYAN, alpha: 1.1, flat: false, p: 0.06, pull: 1.5 });
}

/** You planted it, and it caught. */
export function lit(kit: Kit, p: THREE.Vector3): void {
  sprayOut(kit, p, 26, SPARK, 6, 0.06, 0.7, streak, 0, 4);
  kit.ring({ style: MARK.star, at: p, from: 2, to: 0.7, life: 0.3, color: RED, alpha: 1.4, flat: false, pull: 2 });
  kit.ring({ style: MARK.ring, at: p, from: 0.5, to: 1.9, life: 0.5, color: RED, alpha: 1, flat: false, p: 0.05, pull: 1.5 });
}

/** The update takes a ship: white squares crawl over the hull. */
export function infected(kit: Kit, p: THREE.Vector3, r: number): void {
  p.y = 0.3;
  statics(kit, p, 230, r * 1.25, 2.2);
  statics(kit, p, 90, r * 1.6, 1.4, 0.3);
  kit.ring({ style: MARK.ring, at: p, from: r * 1.9, to: r * 1.05, life: 0.55, color: WHITE, alpha: 1.1, p: 0.07 });
  kit.ring({ style: MARK.glow, at: p, from: r * 2, to: r, life: 0.4, color: WHITE, alpha: 0.9, flat: false, pull: 2 });
}

/** Deleted from inside: the machine turns to squares that are pulled into the update. */
export function eaten(kit: Kit, p: THREE.Vector3): void {
  for (let i = kit.count(34); i > 0; i--) {
    const v = outward(1), far = rand(0.7, 1.7), life = rand(0.45, 0.9);
    kit.sparks.emit(0, life, p.x + v.x * far, p.y + v.y * far, p.z + v.z * far, (-v.x * far) / life, (-v.y * far) / life, (-v.z * far) / life,
      WHITE, square, rand(0.05, 0.14), 0.05, 0);
  }
  kit.ring({ style: MARK.ring, at: p, from: 1.6, to: 0.2, life: 0.5, color: WHITE, alpha: 1, flat: false, p: 0.05, pull: 1 });
}

export function forged(kit: Kit, p: THREE.Vector3): void {
  kit.ring({ style: MARK.star, at: p, from: 1.1, to: 0.6, life: 0.5, color: SPARK, alpha: 1.1, flat: false, pull: 1 });
  for (let burst = 0; burst < 4; burst++) sprayOut(kit, p, 7, SPARK, 5, 0.05, 0.7, streak, burst * 0.11, 5);
}

/** `you` lands in a new hull. */
export function hop(kit: Kit, p: THREE.Vector3, r: number): void {
  p.y = 0.05;
  kit.ring({ style: MARK.shock, at: p, from: r * 0.4, to: r * 2.4, life: 0.7, color: CYAN, alpha: 1.3, ages: true });
  kit.ring({ style: MARK.ring, at: p, from: r * 2.2, to: r * 1.2, life: 0.5, color: CYAN, alpha: 1, p: 0.07 });
  for (let i = kit.count(40); i > 0; i--) {
    const a = Math.random() * 6.283;
    kit.sparks.emit(0, rand(0.5, 1.4), p.x + Math.cos(a) * r * 0.5, 0.4, p.z + Math.sin(a) * r * 0.5, Math.cos(a) * rand(2, 6), rand(0.5, 3), Math.sin(a) * rand(2, 6),
      CYAN, i % 2 ? streak : mote, rand(0.05, 0.12), 2.2, 0.5, 1.2);
  }
}

export function refused(kit: Kit, p: THREE.Vector3): void {
  sprayOut(kit, p, 16, GLASS, 4, 0.05, 0.5);
  kit.ring({ style: MARK.cross, at: p, from: 0.4, to: 0.9, life: 0.6, color: BONE, alpha: 1, flat: false, p: 0.08, pull: 2 });
}

/** Entry heat: a bow wave of fire breaks over the nose and tears back along the hull. */
export function scorch(kit: Kit, p: THREE.Vector3, nose: THREE.Vector3, r: number): void {
  const across = r * 0.75, bow = r * 1.45;
  for (let i = kit.count(90); i > 0; i--) {
    const off = rand(-1, 1), lead = bow * (1 - off * off * 0.45), s = rand(9, 19);
    kit.sparks.emit(rand(0, 0.4), rand(0.4, 0.9), p.x + nose.x * lead - nose.z * off * across, rand(0.3, 1.6), p.z + nose.z * lead + nose.x * off * across,
      -nose.x * s - nose.z * off * 4, rand(0, 2), -nose.z * s + nose.x * off * 4, i % 3 ? FIRE : SPARK, streak, rand(0.08, 0.19), 1.1, 0, 1.4);
  }
  for (let i = kit.count(26); i > 0; i--) {
    const off = rand(-1, 1), lead = bow * (1 - off * off * 0.4), s = rand(6, 15);
    kit.puffs.emit(rand(0, 0.35), rand(0.6, 1.3), p.x + nose.x * lead - nose.z * off * across, 0.9, p.z + nose.z * lead + nose.x * off * across,
      -nose.x * s - nose.z * off * 5, rand(0.4, 1.6), -nose.z * s + nose.x * off * 5, DARK_SMOKE, rand(0.75, 1.0), 0.2, r * rand(0.22, 0.42), 0.85, 1.6, 0.4);
  }
}

/** A sunlit plume and a white ring where something arrives. */
export function arrive(kit: Kit, p: THREE.Vector3, r: number): void {
  p.y = 0.1;
  kit.ring({ style: MARK.shock, at: p, from: r * 0.5, to: r * 2.1, life: 0.6, color: BONE, alpha: 0.7, ages: true });
  kit.ring({ style: MARK.star, at: p, from: r * 1.7, to: r * 0.6, life: 0.28, color: WHITE, alpha: 1.1, flat: false, pull: r + 1 });
  sprayOut(kit, p, 26, BONE, 6, 0.055, 0.7);
}

/** Your own hull took it. */
export function wounded(kit: Kit, p: THREE.Vector3, r: number, delay: number): void {
  p.y = 0.08;
  kit.ring({ style: MARK.ring, at: p, from: r * 1.1, to: r * 2, life: 0.55, color: RED, alpha: 1.2, delay, p: 0.09 });
}

/** One bolt shears off while the beam strains. */
export function boltPops(kit: Kit, p: THREE.Vector3): void {
  sprayOut(kit, p, 12, SPARK, 6, 0.05, 0.55, streak, 0, 4);
  shards(kit, p, 2, BONE, 7, 0.16, 0.4);
  kit.ring({ style: MARK.star, at: p, from: 0.9, to: 0.3, life: 0.16, color: SPARK, alpha: 1.2, flat: false, pull: 1.5, turn: rand(0, 2) });
}
