import { BEAT, HULLS } from './files';
import { human, idle, play, SKILLS, worth } from './bots';
import { makeRng, type Rng } from './rng';
import { newState } from './step';
import type { BodySeed, FileKind, HullKind, PatchId, State, Wave } from './types';

// Every enemy is a row: a hull and the files in it. None has a script; it does what its files do.

export type NodeKind = 'fight' | 'swarm' | 'low' | 'flare' | 'derelict' | 'boss' | 'entry';
export type BossId = 'carrier' | 'foundry' | 'server';

interface FoeRow { hull: HullKind; name?: string; files: FileKind[]; cost: number; from: number; to?: number; crew: number }

// `cost` is spent from the level's budget; `from`/`to` bound the levels (1-9) a row appears on.
const FOES: FoeRow[] = [
  { hull: 'lancer', files: ['gun', 'plate', 'update'], cost: 2, from: 1, to: 3, crew: 90 },
  { hull: 'lancer', files: ['plate', 'gun', 'plate', 'update'], cost: 3, from: 1, to: 5, crew: 120 },
  { hull: 'barge', files: ['launcher', 'plate', 'update'], cost: 3, from: 1, to: 5, crew: 160 },
  { hull: 'needle', name: 'RAMMER', files: ['plate', 'engine', 'update'], cost: 2, from: 2, crew: 40 },
  { hull: 'needle', name: 'MAGPIE', files: ['hook', 'plate', 'update'], cost: 3, from: 2, crew: 60 },
  { hull: 'liner', files: ['plate', 'plate', 'gun', 'plate', 'plate', 'update'], cost: 3, from: 2, to: 6, crew: 420 },
  { hull: 'warden', files: ['shield', 'gun', 'plate', 'plate', 'update'], cost: 4, from: 3, crew: 180 },
  { hull: 'barge', files: ['plate', 'plate', 'launcher', 'bomb', 'update'], cost: 4, from: 3, crew: 200 },
  { hull: 'lancer', name: 'TWIN', files: ['gun', 'plate', 'gun', 'update'], cost: 5, from: 3, crew: 120 },
  { hull: 'lancer', name: 'RAILER', files: ['plate', 'rail', 'plate', 'update'], cost: 5, from: 4, crew: 120 },
  { hull: 'warden', name: 'PRINTER', files: ['plate', 'forge', 'gun', 'update'], cost: 5, from: 4, crew: 150 },
  { hull: 'warden', name: 'VAULT', files: ['lock', 'gun', 'plate', 'lock', 'update'], cost: 5, from: 5, crew: 260 },
  { hull: 'barge', name: 'HASTY', files: ['plate', 'clock', 'launcher', 'plate', 'update'], cost: 6, from: 5, crew: 200 },
  { hull: 'warden', name: 'VOODOO', files: ['link', 'plate', 'gun', 'plate', 'update'], cost: 5, from: 5, crew: 180 },
  { hull: 'lancer', name: 'GATLING', files: ['clock', 'gun', 'plate', 'update'], cost: 6, from: 5, crew: 120 },
  { hull: 'warden', name: 'HYDRA', files: ['shield', 'fan', 'gun', 'plate', 'update'], cost: 6, from: 6, crew: 220 },
  { hull: 'liner', name: 'ARSENAL', files: ['plate', 'gun', 'plate', 'gun', 'plate', 'gun', 'update'], cost: 8, from: 6, crew: 600 },
];

/** Where late drones come in: past everybody's firing lines, so they reach you and not their friends' backs. */
const FLANKS: [number, number][] = [[1, -8.3], [1, 8.3]];

const BOSSES: Record<BossId, { files: FileKind[]; crew: number; guards: BodySeed[]; waves: { at: number; bodies: BodySeed[] }[] }> = {
  // Two missile lines and a stream of drones: too much to dodge, so send it back or use it up on something else.
  carrier: {
    files: ['shield', 'clock', 'launcher', 'plate', 'fan', 'launcher', 'plate', 'plate', 'update'], crew: 900,
    guards: [
      { hull: 'lancer', name: 'TWIN', files: ['gun', 'plate', 'gun', 'update'], x: 5, z: -6, crew: 120 },
      { hull: 'needle', name: 'MAGPIE', files: ['hook', 'plate', 'update'], x: 5, z: 6, crew: 60 },
      { hull: 'lancer', files: ['plate', 'gun', 'update'], x: 14.5, z: 6, crew: 90 },
    ],
    waves: [6, 14].map((at) => ({ at, bodies: FLANKS.map(([x, z]) => ({ hull: 'drone' as const, files: ['engine' as const], x, z })) })),
  },
  // It mends faster than one gun can hurt it, and its rail goes through cover: take the forge apart, not the armour.
  foundry: {
    files: ['plate', 'clock', 'forge', 'rail', 'plate', 'gun', 'plate', 'update'], crew: 1200,
    guards: [
      { hull: 'warden', name: 'VOODOO', files: ['link', 'plate', 'gun', 'plate', 'update'], x: 12, z: -6, crew: 180 },
      { hull: 'barge', name: 'HASTY', files: ['plate', 'clock', 'launcher', 'plate', 'update'], x: 5, z: 6.5, crew: 200 },
    ],
    waves: [{ at: 8, bodies: [{ hull: 'lancer', name: 'TWIN', files: ['gun', 'plate', 'gun', 'update'], x: 3, z: -7, crew: 120 }] }],
  },
  // Two updates, both under locks: pulling them is the last step, not the first.
  server: {
    files: ['shield', 'clock', 'gun', 'lock', 'update', 'plate', 'launcher', 'plate', 'plate', 'lock', 'update'], crew: 2000,
    guards: [
      { hull: 'needle', name: 'MAGPIE', files: ['hook', 'plate', 'update'], x: 5, z: -7, crew: 60 },
      { hull: 'lancer', name: 'TWIN', files: ['gun', 'plate', 'gun', 'update'], x: 5, z: 7, crew: 120 },
    ],
    waves: [
      { at: 10, bodies: FLANKS.map(([x, z]) => ({ hull: 'drone' as const, files: ['engine' as const], x, z })) },
      { at: 14, bodies: [{ hull: 'lancer', name: 'TWIN', files: ['gun', 'plate', 'gun', 'update'], x: 15.5, z: -7, crew: 120 }] },
    ],
  },
};

export interface Ship { hull: HullKind; name: string; files: FileKind[]; crew: number }

export interface NodeSpec { kind: NodeKind; boss?: BossId; level: number; seed: number; overrun?: boolean }

const LOOT: FileKind[] = ['clock', 'copy', 'zip', 'fan', 'link', 'proxy', 'rm', 'sleep', 'undo', 'shield', 'forge', 'engine', 'rail'];

/** Places for hostile ships, far enough apart to read and to give clear firing lines. */
const FOE_SPOTS: [number, number][] = [[4, -6.5], [11, 0.5], [4, 6.5], [14.5, -4.8], [14.5, 5]];
const ROCK_SPOTS: [number, number][] = [[-3, -3], [-2, 3], [7.5, -3], [8, 4], [-5, 7.5], [0, 0], [-6, -7]];

/** Beats until the gate lights by itself. */
export function gateBeats(spec: NodeSpec): number {
  switch (spec.kind) {
    case 'entry': return 24;
    case 'derelict': return 15;
    case 'boss': return 30;
    default: return 18 + Math.min(6, spec.level);
  }
}

/** A boss gets a clear line to you: armour lies on your side of the field, and two bombs in the middle, to throw. */
const BOSS_ROCKS: { files: FileKind[]; x: number; z: number }[] = [
  { files: ['plate', 'plate'], x: -6, z: -6.5 }, { files: ['bomb'], x: 1, z: 2.9 }, { files: ['bomb', 'plate'], x: 1, z: -2.9 },
];

/** Stops growing at level 8, so that the last ordinary fights stay below the server. */
function budget(level: number): number { return 4 + Math.min(level, 8) * 3; }

function build(spec: NodeSpec, fleet: Ship[], patches: PatchId[], loot: readonly FileKind[], rng: Rng): State {
  const you = fleet[0];
  if (!you) throw new Error('a run always has your ship');
  const mine: BodySeed[] = fleet.slice(1).map((c, i) => ({
    hull: c.hull, name: c.name, files: c.files, crew: c.crew, freed: true, x: -14.5, z: i === 0 ? -6 : 6.5,
  }));
  const others: BodySeed[] = [...mine];
  const waves: Wave[] = [];
  const gate = gateBeats(spec);
  let flare: State['flare'] = null;
  let entry: State['entry'] = null;
  const rocks = rng.shuffle(ROCK_SPOTS);
  const rock = (files: FileKind[]): void => {
    const at = rocks.pop();
    if (at) others.push({ hull: 'rock', files, x: at[0], z: at[1] });
  };

  if (spec.kind === 'entry') {
    entry = { next: 8 * BEAT, period: 4 * BEAT, min: 2 * BEAT };
    for (const [x, z, plates] of [[0, -6, 1], [5, 1, 1], [1, 6, 1], [-4, 0, 1]] as const) {
      others.push({ hull: 'rock', files: Array.from({ length: plates }, () => 'plate' as const), x, z });
    }
  } else if (spec.kind === 'derelict') {
    const goods = rng.shuffle(loot).slice(0, 3);
    others.push({ hull: 'station', name: 'DERELICT', files: ['plate', goods[0]!, 'plate', goods[1]!, 'plate', goods[2]!], x: 3, z: 0, ttl: 14 });
    rock(['plate', 'plate']); rock(['bomb']);
    // You are not the only one who wants it. (And with company on the way the gate does not light at once.)
    const thief: BodySeed = spec.level > 3
      ? { hull: 'needle', name: 'MAGPIE', files: ['hook', 'plate', 'update'], x: 13, z: -5, crew: 60 }
      : { hull: 'needle', name: 'RAMMER', files: ['plate', 'engine', 'update'], x: 13, z: -5, crew: 40 };
    waves.push({ at: 6 * BEAT, bodies: [thief] });
    if (spec.level > 6) waves.push({ at: 8 * BEAT, bodies: [{ hull: 'lancer', name: 'TWIN', files: ['gun', 'plate', 'gun', 'update'], x: 13, z: 6, crew: 120 }] });
  } else if (spec.kind === 'boss') {
    const row = BOSSES[spec.boss!];
    others.push({ hull: spec.boss!, files: row.files, crew: row.crew, x: 11, z: 0 }, ...row.guards.map((g) => ({ ...g })));
    waves.push(...row.waves.map((w) => ({ at: w.at * BEAT, bodies: w.bodies.map((b) => ({ ...b })) })));
    others.push(...BOSS_ROCKS.map((b) => ({ hull: 'rock' as const, ...b })));
  } else {
    let left = budget(spec.level) * (spec.kind === 'flare' || spec.kind === 'low' ? 0.8 : 1);   // the weather does part of the work
    const place = rng.shuffle(FOE_SPOTS);
    const pool = FOES.filter((f) => f.from <= spec.level && (f.to ?? 9) >= spec.level);
    const most = spec.kind === 'swarm' ? (spec.level < 5 ? 2 : 3) : spec.level === 1 ? 2 : Math.min(5, 2 + Math.floor((spec.level + 2) / 3));
    const used = new Set<FoeRow>();
    for (let i = 0; i < most; i++) {
      const can = pool.filter((f) => f.cost <= left && !used.has(f));
      if (!can.length) break;
      // Everybody gets about an even share of the budget, so a rich level is not spent on small fry.
      const share = left / (most - i);
      const fair = can.filter((f) => f.cost >= share * 0.7 && f.cost <= share * 1.5);
      const f = rng.pick(fair.length ? fair : can.filter((q) => q.cost === Math.max(...can.map((c) => c.cost))));
      used.add(f);
      left -= f.cost;
      const at = place[i]!;
      others.push({ hull: f.hull, ...(f.name ? { name: f.name } : {}), files: f.files, crew: f.crew, x: at[0], z: at[1] + rng.int(-1, 1) * 0.5 });
    }
    if (spec.kind === 'swarm') {
      const drone = (x: number, z: number, i: number): BodySeed => ({ hull: 'drone', files: spec.level > 4 && i % 2 ? ['plate', 'engine'] : ['engine'], x, z });
      const n = 3 + Math.floor(spec.level / 3);
      for (let i = 0; i < n; i++) others.push(drone(0.5, -7 + (i * 14) / (n - 1), i));
      waves.push({ at: 11 * BEAT, bodies: Array.from({ length: n }, (_, i) => drone(1 - Math.floor(i / 2) * 2.2, i % 2 ? 8.3 : -8.3, i)) });
    }
    if (spec.kind === 'flare') {
      // The sun sits up-left or up-right; its shadows fall across the plane toward the camera.
      const side = rng.next() < 0.5 ? -1 : 1;
      const len = Math.hypot(0.45, 0.9);
      flare = { period: 8 * BEAT, next: 7 * BEAT, dx: (side * 0.45) / len, dz: -0.9 / len };
      others.push({ hull: 'moon', files: ['plate', 'plate', 'mass'], x: -6, z: -2.5 });
    } else if (rng.next() < 0.45) {
      others.push({ hull: 'moon', files: ['plate', 'plate', 'mass'], x: spec.kind === 'swarm' ? -5 : -1, z: rng.next() < 0.5 ? -5 : 5 });
    }
    const near = (x: number, z: number): boolean => others.some((o) => Math.hypot(o.x - x, o.z - z) < HULLS[o.hull].r + 1.8);
    for (const files of [['plate', 'plate'], ['bomb'], rng.next() < 0.5 ? ['bomb', 'plate'] : ['bomb']] as FileKind[][]) {
      while (rocks.length && near(...rocks[rocks.length - 1]!)) rocks.pop();
      rock(files);
    }
    // One dead hull with a program in it: the thing you came for, and a body to jump into.
    if (rng.next() < (spec.kind === 'fight' ? 0.75 : 0.5)) {
      const at = rng.shuffle([[-9, -6.5], [-8, 7], [0, -8]] as [number, number][]).find(([x, z]) => !near(x, z));
      if (at) others.push({ hull: 'tug', name: 'WRECK', files: [rng.pick(['plate', 'bomb'] as const), rng.pick(loot)], x: at[0], z: at[1] });
    }
    const late = place[used.size];                       // a spot nobody stands on, so the late one has a clear line too
    if (spec.level >= 3 && late) {
      waves.push({ at: 14 * BEAT, bodies: [{ hull: 'lancer', files: ['plate', 'gun', 'plate', 'update'], x: late[0], z: late[1], crew: 120 }] });
    }
  }
  if (spec.overrun) others.push({ hull: 'drone', files: ['plate', 'engine'], x: -2.9, z: -8.3 }, { hull: 'drone', files: ['plate', 'engine'], x: -2.9, z: 8.3 });
  if (patches.includes('cases')) {
    for (const o of [...others, ...waves.flatMap((w) => w.bodies)]) {
      const at = o.files.findIndex((k) => k === 'gun' || k === 'rail' || k === 'launcher');
      if (o.files.includes('update') && at >= 0 && o.files.length < HULLS[o.hull].slots) o.files = [...o.files.slice(0, at), 'plate', ...o.files.slice(at)];
    }
  }
  if (patches.includes('gravity')) for (const o of others) if (o.hull === 'moon') o.files = ['plate', 'plate', 'lock', 'mass'];
  // A copy: the run adds patches after the battle, and a replay from this opening must still see today's rules.
  return newState({
    you: { hull: you.hull, name: you.name, files: you.files, crew: you.crew, freed: you.crew > 0, x: -10.5, z: 0.5 },
    others, gate, waves, flare, entry, mods: { patches: patches.slice(), lowOrbit: spec.kind === 'low' },
  });
}

/** The first battle ever played: a missile an arm's length away, and three right answers to it. */
export function opener(fleet: Ship[]): State {
  const you = fleet[0]!;
  return newState({
    you: { hull: you.hull, name: you.name, files: you.files, x: -9, z: 1.5 },
    others: [
      { hull: 'missile', files: ['bomb', 'engine'], x: -3.2, z: 0.4, ttl: 40 },
      { hull: 'lancer', files: ['gun', 'plate', 'update'], x: 8, z: -2.5, crew: 90 },
      { hull: 'rock', files: ['bomb'], x: 7.5, z: 3.4 },
      { hull: 'rock', files: ['plate', 'plate'], x: -4, z: 6.5 },
      { hull: 'tug', name: 'WRECK', files: ['clock'], x: -7, z: -6 },
    ],
    gate: 16,
  });
}

/**
 * The director. It deals several boards from the node's seed, lets an idle and an average player play each, and sends the
 * cruellest one the average player got out of: no dead boards, no free ones.
 */
export function encounter(spec: NodeSpec, fleet: Ship[], patches: PatchId[], unlocked: readonly FileKind[] = LOOT, deals = 6): State {
  const loot = unlocked.filter((k) => LOOT.includes(k));
  if (spec.kind === 'boss' || spec.kind === 'entry' || spec.kind === 'derelict') return build(spec, fleet, patches, loot, makeRng(spec.seed));
  let best: State | null = null, bestScore = -Infinity;
  for (let i = 0; i < deals; i++) {
    const seed = spec.seed + i * 7919;
    const s = build(spec, fleet, patches, loot, makeRng(seed));
    const plain = play(s, human(SKILLS.average, seed), 30);
    if (plain.over === 'dead') { best ??= s; continue; }
    const rest = play(s, idle, 24);
    const cruel = (rest.over === 'dead' ? 10 : 4 - rest.files) - worth(plain.end) * 0.2;
    if (cruel > bestScore) { bestScore = cruel; best = s; }
  }
  return best!;
}

export { LOOT };
