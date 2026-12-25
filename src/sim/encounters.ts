import { BEAT, HULLS } from './files';
import { greedy, idle, play, worth } from './bots';
import { makeRng, type Rng } from './rng';
import { newState } from './step';
import type { BodySeed, FileKind, HullKind, PatchId, State, Wave } from './types';

// Every enemy is a row: a hull and the files in it. None has a script; it does what its files do.

export type NodeKind = 'fight' | 'swarm' | 'low' | 'flare' | 'derelict' | 'boss' | 'entry';
export type BossId = 'carrier' | 'foundry' | 'server';

interface FoeRow { hull: HullKind; name?: string; files: FileKind[]; cost: number; from: number; to?: number; crew: number }

// `cost` is spent from the level's budget; `from`/`to` bound the levels (1-9) a row appears on.
const FOES: FoeRow[] = [
  { hull: 'lancer', files: ['gun', 'plate', 'update'], cost: 2, from: 1, to: 4, crew: 90 },
  { hull: 'lancer', files: ['plate', 'gun', 'plate', 'update'], cost: 3, from: 1, to: 7, crew: 120 },
  { hull: 'barge', files: ['launcher', 'plate', 'update'], cost: 3, from: 1, to: 6, crew: 160 },
  { hull: 'needle', name: 'MAGPIE', files: ['hook', 'plate', 'update'], cost: 3, from: 2, crew: 60 },
  { hull: 'liner', files: ['plate', 'plate', 'plate', 'plate', 'update'], cost: 2, from: 2, crew: 420 },
  { hull: 'warden', files: ['shield', 'gun', 'plate', 'plate', 'update'], cost: 4, from: 3, crew: 180 },
  { hull: 'barge', files: ['plate', 'plate', 'launcher', 'bomb', 'update'], cost: 4, from: 3, crew: 200 },
  { hull: 'lancer', name: 'RAILER', files: ['plate', 'rail', 'plate', 'update'], cost: 5, from: 4, crew: 120 },
  { hull: 'needle', name: 'RAMMER', files: ['plate', 'engine', 'update'], cost: 2, from: 2, crew: 40 },
  { hull: 'warden', name: 'PRINTER', files: ['plate', 'forge', 'gun', 'update'], cost: 5, from: 4, crew: 150 },
  { hull: 'warden', name: 'VAULT', files: ['lock', 'gun', 'plate', 'lock', 'update'], cost: 5, from: 5, crew: 260 },
  { hull: 'barge', name: 'HASTY', files: ['plate', 'clock', 'launcher', 'plate', 'update'], cost: 6, from: 5, crew: 200 },
  { hull: 'warden', name: 'VOODOO', files: ['link', 'plate', 'gun', 'plate', 'update'], cost: 5, from: 5, crew: 180 },
  { hull: 'lancer', name: 'GATLING', files: ['clock', 'gun', 'plate', 'update'], cost: 6, from: 6, crew: 120 },
  { hull: 'warden', name: 'HYDRA', files: ['shield', 'fan', 'gun', 'plate', 'update'], cost: 7, from: 7, crew: 220 },
  { hull: 'liner', name: 'ARSENAL', files: ['plate', 'gun', 'plate', 'gun', 'plate', 'update'], cost: 8, from: 7, crew: 600 },
];

const BOSSES: Record<BossId, { files: FileKind[]; crew: number; guards: BodySeed[]; waves: { at: number; bodies: BodySeed[] }[] }> = {
  carrier: {
    files: ['plate', 'launcher', 'plate', 'launcher', 'plate', 'plate', 'update'], crew: 900,
    guards: [{ hull: 'drone', files: ['engine'], x: 5, z: -6 }, { hull: 'drone', files: ['engine'], x: 5, z: 6 }],
    waves: [{ at: 12, bodies: [{ hull: 'drone', files: ['engine'], x: 16, z: -6 }, { hull: 'drone', files: ['engine'], x: 16, z: 0 }, { hull: 'drone', files: ['engine'], x: 16, z: 6 }] }],
  },
  foundry: {
    files: ['shield', 'plate', 'clock', 'forge', 'rail', 'plate', 'update'], crew: 1200,
    guards: [{ hull: 'warden', files: ['link', 'plate', 'gun', 'plate', 'update'], x: 12, z: -6, crew: 180 }],
    waves: [{ at: 14, bodies: [{ hull: 'lancer', files: ['gun', 'plate', 'update'], x: 15, z: 7, crew: 90 }] }],
  },
  server: {
    files: ['shield', 'clock', 'gun', 'lock', 'update', 'launcher', 'plate', 'lock', 'update', 'plate'], crew: 2000,
    guards: [
      { hull: 'needle', name: 'MAGPIE', files: ['hook', 'plate', 'update'], x: 5, z: -7, crew: 60 },
      { hull: 'warden', name: 'PRINTER', files: ['plate', 'forge', 'gun', 'update'], x: 6, z: 7, crew: 150 },
    ],
    waves: [{ at: 16, bodies: [{ hull: 'drone', files: ['plate', 'engine'], x: 16, z: -5 }, { hull: 'drone', files: ['plate', 'engine'], x: 16, z: 5 }] }],
  },
};

export interface Ship { hull: HullKind; name: string; files: FileKind[]; crew: number }

export interface NodeSpec { kind: NodeKind; boss?: BossId; level: number; seed: number; overrun?: boolean }

const LOOT: FileKind[] = ['clock', 'copy', 'zip', 'fan', 'link', 'proxy', 'rm', 'sleep', 'undo', 'shield', 'forge', 'engine', 'rail'];

/** Places for hostile ships, far enough apart to read and to give clear firing lines. */
const FOE_SPOTS: [number, number][] = [[4, -6], [11, 0.5], [4, 6], [14, -6.5], [13.5, 7]];
const ROCK_SPOTS: [number, number][] = [[-3, -3], [-2, 3], [7.5, -3], [8, 4], [-5, 7.5], [0, 0], [-6, -7]];

function budget(level: number): number { return 2 + level * 1.7; }

function build(spec: NodeSpec, fleet: Ship[], patches: PatchId[], loot: readonly FileKind[], rng: Rng): State {
  const you = fleet[0];
  if (!you) throw new Error('a run always has your ship');
  const mine: BodySeed[] = fleet.slice(1).map((c, i) => ({
    hull: c.hull, name: c.name, files: c.files, crew: c.crew, freed: true, x: -14.5, z: i === 0 ? -6 : 6.5,
  }));
  const others: BodySeed[] = [...mine];
  const waves: Wave[] = [];
  let gate = 18 + Math.min(6, spec.level);
  let flare: State['flare'] = null;
  let entry: State['entry'] = null;
  const rocks = rng.shuffle(ROCK_SPOTS);
  const rock = (files: FileKind[]): void => {
    const at = rocks.pop();
    if (at) others.push({ hull: 'rock', files, x: at[0], z: at[1] });
  };

  if (spec.kind === 'entry') {
    entry = { next: 6 * BEAT, period: 40, min: 14 };
    gate = 26;
    for (const [x, z, f] of [[0, -6, 'plate'], [5, 1, 'plate'], [1, 6, 'plate'], [9, -4, 'plate'], [10, 6, 'plate'], [-4, 0, 'plate']] as [number, number, FileKind][]) {
      others.push({ hull: 'rock', files: [f, 'plate'], x, z });
    }
  } else if (spec.kind === 'derelict') {
    gate = 15;
    const goods = rng.shuffle(loot).slice(0, 3);
    others.push({ hull: 'station', name: 'DERELICT', files: ['plate', goods[0]!, 'plate', goods[1]!, 'plate', goods[2]!], x: 3, z: 0, ttl: 14 });
    rock(['plate', 'plate']); rock(['bomb']);
    if (spec.level > 3) waves.push({ at: 7 * BEAT, bodies: [{ hull: 'needle', name: 'MAGPIE', files: ['hook', 'plate', 'update'], x: 13, z: -5, crew: 60 }] });
  } else if (spec.kind === 'boss') {
    const row = BOSSES[spec.boss!];
    others.push({ hull: spec.boss!, files: row.files, crew: row.crew, x: 11, z: 0 }, ...row.guards);
    waves.push(...row.waves.map((w) => ({ at: w.at * BEAT, bodies: w.bodies })));
    rock(['plate', 'plate']); rock(['bomb']); rock(['bomb', 'plate']);
    gate = 30;
  } else {
    let left = budget(spec.level);
    const spots = FOE_SPOTS.slice(0, 3).concat(rng.shuffle(FOE_SPOTS.slice(3)));
    const place = rng.shuffle(spots.slice(0, 4));
    const pool = FOES.filter((f) => f.from <= spec.level && (f.to ?? 9) >= spec.level);
    const most = spec.kind === 'swarm' ? 2 : Math.min(4, 1 + Math.ceil(spec.level / 2));
    const used = new Set<FoeRow>();
    for (let i = 0; i < most; i++) {
      const can = pool.filter((f) => f.cost <= left && !used.has(f));
      if (!can.length) break;
      // The dearer half first, so a level spends its budget on something worth stealing from.
      can.sort((a, b) => b.cost - a.cost);
      const f = i === 0 && spec.level > 1 ? rng.pick(can.slice(0, Math.max(1, Math.ceil(can.length / 2)))) : rng.pick(can);
      used.add(f);
      left -= f.cost;
      const at = place[i]!;
      others.push({ hull: f.hull, ...(f.name ? { name: f.name } : {}), files: f.files, crew: f.crew, x: at[0], z: at[1] + rng.int(-1, 1) * 0.5 });
    }
    if (spec.kind === 'swarm') {
      const n = Math.min(7, 2 + Math.floor(spec.level * 0.7));
      for (let i = 0; i < n; i++) {
        others.push({ hull: 'drone', files: spec.level > 5 && i % 2 ? ['plate', 'engine'] : ['engine'], x: 8 + (i % 3) * 3.4, z: -7 + (i * 14) / Math.max(1, n - 1) });
      }
    }
    if (spec.kind === 'flare') {
      // The sun sits up-left or up-right; its shadows fall across the plane toward the camera.
      const side = rng.next() < 0.5 ? -1 : 1;
      const len = Math.hypot(0.45, 0.9);
      flare = { period: 8 * BEAT, next: 7 * BEAT, dx: (side * 0.45) / len, dz: -0.9 / len };
      others.push({ hull: 'moon', files: ['plate', 'plate', 'mass'], x: -6, z: -2.5 });
    } else if (rng.next() < 0.45) {
      others.push({ hull: 'moon', files: ['plate', 'plate', 'mass'], x: -1, z: rng.next() < 0.5 ? -5 : 5 });
    }
    const near = (x: number, z: number): boolean => others.some((o) => Math.hypot(o.x - x, o.z - z) < HULLS[o.hull].r + 1.8);
    for (const files of [['plate', 'plate'], ['bomb'], rng.next() < 0.5 ? ['bomb', 'plate'] : ['plate']] as FileKind[][]) {
      while (rocks.length && near(...rocks[rocks.length - 1]!)) rocks.pop();
      rock(files);
    }
    // One dead hull with a program in it: the thing you came for, and a body to jump into.
    if (rng.next() < (spec.kind === 'fight' ? 0.75 : 0.5)) {
      const at = rng.shuffle([[-9, -6.5], [-8, 7], [0, -8]] as [number, number][]).find(([x, z]) => !near(x, z));
      if (at) others.push({ hull: 'tug', name: 'WRECK', files: [rng.pick(['plate', 'bomb'] as const), rng.pick(loot)], x: at[0], z: at[1] });
    }
    if (spec.level >= 3) waves.push({ at: (gate + 4) * BEAT, bodies: [{ hull: 'lancer', files: ['plate', 'gun', 'plate', 'update'], x: 16, z: 0, crew: 120 }] });
  }
  if (spec.overrun) others.push({ hull: 'drone', files: ['plate', 'engine'], x: 14, z: -2 }, { hull: 'drone', files: ['plate', 'engine'], x: 14, z: 3 });
  if (patches.includes('cases')) {
    for (const o of others) {
      const at = o.files.findIndex((k) => k === 'gun' || k === 'rail' || k === 'launcher');
      if (o.files.includes('update') && at >= 0 && o.files.length < HULLS[o.hull].slots) o.files = [...o.files.slice(0, at), 'plate', ...o.files.slice(at)];
    }
  }
  if (patches.includes('gravity')) for (const o of others) if (o.hull === 'moon') o.files = ['plate', 'plate', 'lock', 'mass'];
  return newState({
    you: { hull: you.hull, name: you.name, files: you.files, crew: you.crew, x: -10.5, z: 0.5 },
    others, gate, waves, flare, entry, mods: { patches, lowOrbit: spec.kind === 'low' },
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
 * The director. It deals several boards from the node's seed, plays each with the idle and the greedy bot, and sends the
 * cruellest one that a plain player can still get out of: no dead boards, no free ones.
 */
export function encounter(spec: NodeSpec, fleet: Ship[], patches: PatchId[], unlocked: readonly FileKind[] = LOOT, deals = 8): State {
  const loot = unlocked.filter((k) => LOOT.includes(k));
  if (spec.kind === 'boss' || spec.kind === 'entry' || spec.kind === 'derelict') return build(spec, fleet, patches, loot, makeRng(spec.seed));
  let best: State | null = null, bestScore = -Infinity;
  const bot = greedy(() => true, 4);
  for (let i = 0; i < deals; i++) {
    const s = build(spec, fleet, patches, loot, makeRng(spec.seed + i * 7919));
    const rest = play(s, idle, 24);
    const smart = play(s, bot, 30);
    if (smart.over === 'dead') { if (!best) best = s; continue; }
    const cruel = (rest.over === 'dead' ? 10 : 4 - rest.files) - worth(smart.end) * 0.2;
    if (cruel > bestScore) { bestScore = cruel; best = s; }
  }
  return best!;
}

export { LOOT };
