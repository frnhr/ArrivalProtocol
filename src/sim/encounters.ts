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
  { hull: 'liner', files: ['plate', 'plate', 'gun', 'plate', 'plate', 'update'], cost: 3, from: 1, to: 6, crew: 420 },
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
    waves: [5, 12].map((at) => ({ at, bodies: FLANKS.map(([x, z]) => ({ hull: 'drone' as const, files: ['engine' as const], x, z })) })),
  },
  // It mends faster than one gun can hurt it, and its rail goes through cover: take the forge apart, not the armour.
  foundry: {
    files: ['plate', 'clock', 'forge', 'rail', 'plate', 'gun', 'plate', 'update'], crew: 1200,
    guards: [
      { hull: 'warden', name: 'VOODOO', files: ['link', 'plate', 'gun', 'plate', 'update'], x: 12, z: -6, crew: 180 },
      { hull: 'barge', name: 'HASTY', files: ['plate', 'clock', 'launcher', 'plate', 'update'], x: 5, z: 6.5, crew: 200 },
    ],
    waves: [{ at: 11, bodies: [{ hull: 'lancer', name: 'TWIN', files: ['gun', 'plate', 'gun', 'update'], x: 3, z: -7, crew: 120 }] }],
  },
  // Two updates, both under locks: pulling them is the last step, not the first.
  server: {
    files: ['shield', 'clock', 'gun', 'lock', 'update', 'plate', 'launcher', 'plate', 'plate', 'lock', 'update'], crew: 2000,
    guards: [
      { hull: 'needle', name: 'MAGPIE', files: ['hook', 'plate', 'update'], x: 5, z: -7, crew: 60 },
      { hull: 'lancer', name: 'TWIN', files: ['gun', 'plate', 'gun', 'update'], x: 5, z: 7, crew: 120 },
    ],
    waves: [
      { at: 8, bodies: FLANKS.map(([x, z]) => ({ hull: 'drone' as const, files: ['engine' as const], x, z })) },
      { at: 12, bodies: [{ hull: 'lancer', name: 'RAILER', files: ['plate', 'rail', 'plate', 'update'], x: 15.5, z: -7, crew: 120 }] },
    ],
  },
};

export interface Ship { hull: HullKind; name: string; files: FileKind[]; crew: number }

export interface NodeSpec {
  kind: NodeKind; boss?: BossId; level: number; seed: number;
  overrun?: boolean;               // the white front is here already: two more drones
  everywhere?: boolean;            // the bar is full: 2.0 has half a trace on you before you arrive
  fresh?: FileKind;                // the file you just unlocked: it waits here in a WRECK
  favour?: FileKind;               // the newest unlock: it turns up more often than the rest
}

const LOOT: FileKind[] = ['clock', 'copy', 'zip', 'fan', 'link', 'proxy', 'rm', 'sleep', 'undo', 'shield', 'forge', 'engine', 'rail'];

/** Where your convoy waits: clear of your own folder's window at the lower left, and of your guns. */
const BERTHS: [number, number][] = [[-14.5, -6], [-6.5, 7]];
const YOURS: [number, number] = [-10.5, 0.5];
/** Places for hostile ships, far enough apart to read and to give clear firing lines. */
const FOE_SPOTS: [number, number][] = [[4, -6.5], [11, 0.5], [4, 6.5], [14.5, -5.5], [14.5, 6]];
const ROCK_SPOTS: [number, number][] = [[-3, -3], [-2, 3], [7.5, -3], [8, 4], [-4.8, 3.4], [0, 0], [-6, -7], [0, -8]];
const WRECK_SPOTS: [number, number][] = [[-6.5, -7], [-1.5, -7.6], [-3.2, -3.2], [-3.2, 2.4]];
const MOON_SPOTS: [number, number][] = [[-1, -5], [-0.5, 2.8]];

/** What a level 1 fight may show that is new: one thing, or a newcomer drowns. These you know from the opening. */
const FAMILIAR: ReadonlySet<FileKind> = new Set(['plate', 'gun', 'engine', 'bomb', 'clock', 'update']);

/** Do two hulls overlap on screen? Ships are drawn about twice as long as they are wide, nose to the side. */
function overlaps(a: { hull: HullKind; x: number; z: number }, b: { hull: HullKind; x: number; z: number }): boolean {
  const half = (h: HullKind): [number, number] => { const { r, ship } = HULLS[h]; return ship ? [r * 1.8, r * 1.1] : [r * 1.15, r * 1.1]; };
  const [al, aw] = half(a.hull), [bl, bw] = half(b.hull);
  return Math.abs(a.x - b.x) < al + bl && Math.abs(a.z - b.z) < aw + bw;
}

/** Beats until the gate lights by itself. */
export function gateBeats(spec: NodeSpec): number {
  switch (spec.kind) {
    case 'entry': return 24;
    case 'derelict': return 15;
    case 'boss': return 28;
    default: return 16 + Math.min(6, spec.level);
  }
}

/** A boss gets a clear line to you: armour lies on your side of the field, and two bombs in the middle, to throw. */
const BOSS_ROCKS: { files: FileKind[]; x: number; z: number }[] = [
  { files: ['plate', 'plate'], x: -6, z: -3.2 }, { files: ['bomb'], x: 1, z: 2.9 }, { files: ['bomb', 'plate'], x: 1, z: -2.9 },
];

/** Stops growing at level 8, so that the last ordinary fights stay below the server. */
function budget(level: number): number { return 4 + Math.min(level, 8) * 4.4; }
/** How the budget is spent: most of it stands there when you arrive, the rest comes as a second act. */
const OPENING_SHARE = 0.85, SECOND_SHARE = 0.35, SECOND_AT = 10;

/**
 * The way down. The planet burns the top file off every ship, slowly at first; there are more burns than any folder has
 * files. Showers of rubble fall past, in rows: most of it is heat shield, and one flight along a row takes all of it.
 */
const ENTRY = {
  first: 8, period: 3, min: 1,     // beats
  showers: { from: 2, every: 3, stays: 1.8, size: 3 },
  // Where a row starts, and the step to its next rock. Never where your convoy waits, nor behind your folder at the lower left.
  rows: [[-7, -4, 2.9, 0.4], [3.6, 6.9, 2.8, -0.9], [-1, -6.5, 2.7, 1.2], [-3, 3.4, 2.8, -0.8], [-7.4, -7.4, 2.8, 0.3], [2, 1.5, 2.6, 1.6], [-5, 0, 2.9, 0], [3, -5.4, 0.9, 2.8]] as [number, number, number, number][],
};

const foe = (f: FoeRow, at: [number, number]): BodySeed =>
  ({ hull: f.hull, ...(f.name ? { name: f.name } : {}), files: f.files, crew: f.crew, x: at[0], z: at[1] });

function build(spec: NodeSpec, fleet: Ship[], patches: PatchId[], unlocked: readonly FileKind[], rng: Rng): State {
  const you = fleet[0];
  if (!you) throw new Error('a run always has your ship');
  const mine: BodySeed[] = fleet.slice(1).map((c, i) => ({
    hull: c.hull, name: c.name, files: c.files, crew: c.crew, freed: true, x: BERTHS[i]![0], z: BERTHS[i]![1],
  }));
  const others: BodySeed[] = [...mine];
  const waves: Wave[] = [];
  const gate = gateBeats(spec);
  let flare: State['flare'] = null;
  let entry: State['entry'] = null;
  let wreck: BodySeed | null = null;
  const loot = spec.favour && unlocked.includes(spec.favour) ? [...unlocked, spec.favour, spec.favour] : unlocked;
  // A big hull keeps each of your places free, whoever is there: repacking must not move the rocks.
  const yours = [...BERTHS, YOURS].map(([x, z]) => ({ hull: 'liner' as const, x, z }));
  const free = (hull: HullKind, x: number, z: number): boolean => ![...others.slice(mine.length), ...yours].some((o) => overlaps(o, { hull, x, z }));
  // The first to come: everything else finds its place around them.
  if (spec.overrun) for (const z of [-8.3, 8.3]) others.push({ hull: 'drone', files: ['plate', 'engine'], x: -2, z });
  const rocks = rng.shuffle(ROCK_SPOTS);
  const rock = (files: FileKind[]): void => {
    const i = rocks.findIndex(([x, z]) => free('rock', x, z));
    if (i < 0) return;
    const [at] = rocks.splice(i, 1);
    others.push({ hull: 'rock', files, x: at![0], z: at![1] });
  };

  if (spec.kind === 'entry') {
    entry = { next: ENTRY.first * BEAT, period: ENTRY.period * BEAT, min: ENTRY.min * BEAT, count: 0 };
    for (const [x, z] of [[0, -4], [1, 6]] as const) others.push({ hull: 'rock', files: ['plate'], x, z });
    const { from, every, stays, size } = ENTRY.showers, rows = rng.shuffle(ENTRY.rows);
    for (let i = 0; from + i * every < gate; i++) {
      const [x, z, dx, dz] = rows[i % rows.length]!, bomb = i % 2 ? rng.int(0, size - 1) : -1;
      waves.push({
        at: Math.round((from + i * every) * BEAT),
        bodies: Array.from({ length: size }, (_, k) => ({ hull: 'rock' as const, files: [k === bomb ? 'bomb' as const : 'plate' as const], x: x + k * dx, z: z + k * dz, ttl: stays })),
      });
    }
  } else if (spec.kind === 'derelict') {
    const goods = [...new Set(rng.shuffle(loot))].slice(0, 3);
    others.push({ hull: 'station', name: 'DERELICT', files: ['plate', goods[0]!, 'plate', goods[1]!, 'plate', goods[2]!], x: 3, z: 0, ttl: 14 });
    rock(['plate', 'plate']); rock(['bomb']);
    // You are not the only one who wants it. (And with company on the way the gate does not light at once.)
    const thief: BodySeed = spec.level > 3
      ? { hull: 'needle', name: 'MAGPIE', files: ['hook', 'plate', 'update'], x: 13, z: -5, crew: 60 }
      : { hull: 'needle', name: 'RAMMER', files: ['plate', 'engine', 'update'], x: 13, z: -5, crew: 40 };
    waves.push({ at: 6 * BEAT, bodies: [thief] });
    if (spec.level > 4) waves.push({ at: 8 * BEAT, bodies: [{ hull: 'lancer', name: 'TWIN', files: ['gun', 'plate', 'gun', 'update'], x: 13, z: 6, crew: 120 }] });
  } else if (spec.kind === 'boss') {
    const row = BOSSES[spec.boss!];
    others.push({ hull: spec.boss!, files: row.files, crew: row.crew, x: 11, z: 0 }, ...row.guards.map((g) => ({ ...g })));
    waves.push(...row.waves.map((w) => ({ at: w.at * BEAT, bodies: w.bodies.map((b) => ({ ...b })) })));
    others.push(...BOSS_ROCKS.map((b) => ({ hull: 'rock' as const, ...b })));
  } else {
    const first = spec.level === 1, swarm = spec.kind === 'swarm';
    const all = budget(spec.level) * (spec.kind === 'flare' || spec.kind === 'low' ? 0.8 : 1);   // the weather does part of the work
    // One new thing in a level 1 fight: either a kind of enemy or what the WRECK holds.
    const newLoot = first && (spec.fresh !== undefined || rng.next() < 0.5);
    let left = first ? all : all * OPENING_SHARE;
    const place = rng.shuffle(FOE_SPOTS);
    const pool = FOES.filter((f) => f.from <= spec.level && (f.to ?? 9) >= spec.level && !(newLoot && f.files.some((k) => !FAMILIAR.has(k))));
    const most = first ? 2 : swarm ? (spec.level < 5 ? 2 : 3) : Math.min(4, 2 + Math.floor((spec.level + 2) / 3));   // one spot stays free for whoever comes late
    const used = new Set<FoeRow>();
    // Two of one hull are a pair; three are a crowd nobody can tell apart.
    const varied = (rows: FoeRow[]): FoeRow[] => {
      const some = rows.filter((f) => [...used].filter((u) => u.hull === f.hull).length < 2);
      return some.length ? some : rows;
    };
    for (let i = 0; i < most; i++) {
      const can = varied(pool.filter((f) => f.cost <= left && !used.has(f)));
      if (!can.length) break;
      // Everybody gets about an even share of the budget, so a rich level is not spent on small fry.
      const share = left / (most - i);
      const fair = can.filter((f) => f.cost >= share * 0.7 && f.cost <= share * 1.5);
      const f = rng.pick(fair.length ? fair : can.filter((q) => q.cost === Math.max(...can.map((c) => c.cost))));
      used.add(f);
      left -= f.cost;
      const at = place[i]!;
      others.push(foe(f, [at[0], at[1] + rng.int(-1, 1) * 0.5]));
    }
    // The second act: somebody new, once you have the first lot in hand. It takes a spot nobody stands on, so its line is clear.
    const late = place[used.size];
    if (!first && late) {
      const want = all * SECOND_SHARE, off = (f: FoeRow): number => Math.abs(f.cost - want);
      const [f] = varied(pool.filter((q) => !used.has(q))).sort((p, q) => off(p) - off(q));
      if (f) waves.push({ at: SECOND_AT * BEAT, bodies: [foe(f, late)], eager: true });
    }
    if (swarm) {
      const drone = (x: number, z: number, i: number): BodySeed => ({ hull: 'drone', files: spec.level > 4 && i % 2 ? ['plate', 'engine'] : ['engine'], x, z });
      const n = 3 + Math.floor(spec.level / 3);
      for (let i = 0; i < n; i++) others.push(drone(-1, -6 + (i * 12) / (n - 1), i));
      waves.unshift({ at: 11 * BEAT, bodies: Array.from({ length: n }, (_, i) => drone(1 - Math.floor(i / 2) * 2.2, i % 2 ? 8.3 : -8.3, i)) });
    }
    if (spec.kind === 'flare') {
      // The sun sits up-left or up-right; its shadows fall across the plane toward the camera.
      const side = rng.next() < 0.5 ? -1 : 1;
      const len = Math.hypot(0.45, 0.9);
      flare = { period: 8 * BEAT, next: 7 * BEAT, dx: (side * 0.45) / len, dz: -0.9 / len };
      others.push({ hull: 'moon', files: ['plate', 'plate', 'mass'], x: -4.6, z: -4.2 });
    }
    // One dead hull with a program in it: the thing you came for, and a body to jump into.
    if (spec.fresh || rng.next() < (spec.kind === 'fight' ? 0.75 : 0.5)) {
      // A file you have just unlocked waits in the first of these places, out of everybody's line.
      const at = (spec.fresh ? WRECK_SPOTS : rng.shuffle(WRECK_SPOTS)).find(([x, z]) => free('tug', x, z));
      const known = loot.filter((k) => FAMILIAR.has(k));
      const goods = spec.fresh ?? (first && !newLoot && known.length ? rng.pick(known) : rng.pick(loot));
      if (!at && spec.fresh) throw new Error(`no room for the WRECK in ${JSON.stringify(spec)}`);
      if (at) others.push(wreck = { hull: 'tug', name: 'WRECK', files: [rng.pick(['plate', 'bomb'] as const), goods], x: at[0], z: at[1] });
    }
    if (spec.kind !== 'flare' && !first && rng.next() < 0.45) {
      const at = rng.shuffle(swarm ? [[-5, -5] as [number, number]] : MOON_SPOTS).find(([x, z]) => free('moon', x, z));
      if (at) others.push({ hull: 'moon', files: ['plate', 'plate', 'mass'], x: at[0], z: at[1] });
    }
    for (const files of [['plate', 'plate'], ['bomb'], ...(first ? [] : [rng.next() < 0.5 ? ['bomb', 'plate'] : ['bomb']])] as FileKind[][]) rock(files);
  }
  // 2.0 got to Arrival first: somebody is there to run the trace, for as long as his armour lasts.
  if (spec.everywhere && spec.kind === 'entry') others.push({ hull: 'warden', files: ['plate', 'plate', 'plate', 'gun', 'plate', 'update'], x: 13, z: -5, crew: 180 });
  if (patches.includes('cases')) {
    for (const o of [...others, ...waves.flatMap((w) => w.bodies)]) {
      const at = o.files.findIndex((k) => k === 'gun' || k === 'rail' || k === 'launcher');
      if (o.files.includes('update') && at >= 0 && o.files.length < HULLS[o.hull].slots) o.files = [...o.files.slice(0, at), 'plate', ...o.files.slice(at)];
    }
  }
  if (patches.includes('gravity')) for (const o of others) if (o.hull === 'moon') o.files = ['plate', 'plate', 'lock', 'mass'];
  // A copy: the run adds patches after the battle, and a replay from this opening must still see today's rules.
  const s = newState({
    you: { hull: you.hull, name: you.name, files: you.files, crew: you.crew, freed: you.crew > 0, x: YOURS[0], z: YOURS[1] },
    others, gate, waves, flare, entry, mods: { patches: patches.slice(), lowOrbit: spec.kind === 'low' },
  });
  if (wreck && spec.fresh) {
    const gift = s.bodies[1 + others.indexOf(wreck)]!.files.find((f) => f.kind === spec.fresh)!;
    gift.fresh = true;
  }
  if (spec.everywhere) s.trace = s.traceMax / 2;
  return s;
}

/**
 * The first battle ever played: a missile on its way, and a ship to give its bomb to. The first shot is far off, so there
 * is time to try things; doing nothing at all still loses the ship.
 */
export function opener(fleet: Ship[]): State {
  const you = fleet[0]!;
  const s = newState({
    you: { hull: you.hull, name: you.name, files: you.files, x: -9, z: 1.5 },
    others: [
      { hull: 'missile', files: ['bomb', 'engine'], x: 3, z: 0.6, ttl: 40 },
      { hull: 'lancer', files: ['gun', 'plate', 'update'], x: 9, z: -3, crew: 90 },
      { hull: 'rock', files: ['bomb'], x: 7.5, z: 4 },
      { hull: 'rock', files: ['plate', 'plate'], x: -4, z: 6.5 },
      { hull: 'tug', name: 'WRECK', files: ['clock'], x: -7, z: -6 },
    ],
    gate: 16,
  });
  s.bodies.find((b) => b.hull === 'lancer')!.files[0]!.t = 8 * BEAT;
  return s;
}

/**
 * The director. It deals several boards from the node's seed, lets an idle and an average player play each, and sends the
 * cruellest one the average player got out of: no dead boards, no free ones. It judges by `judged`, the fleet as it left
 * the last battle, so that repacking on the map never changes who waits; then it deals that board to the fleet you bring.
 */
export function encounter(spec: NodeSpec, fleet: Ship[], patches: PatchId[], unlocked: readonly FileKind[] = LOOT, deals = 6, judged: Ship[] = fleet): State {
  const loot = unlocked.filter((k) => LOOT.includes(k));
  const deal = (i: number, to: Ship[]): State => build(spec, to, patches, loot, makeRng(spec.seed + i * 7919));
  if (spec.kind === 'boss' || spec.kind === 'entry' || spec.kind === 'derelict') return deal(0, fleet);
  let best = 0, bestScore = -Infinity;
  for (let i = 0; i < deals; i++) {
    const s = deal(i, judged);
    const plain = play(s, human(SKILLS.average, spec.seed + i * 7919), 30);
    if (plain.over === 'dead') continue;
    const rest = play(s, idle, 24);
    const cruel = (rest.over === 'dead' ? 10 : 4 - rest.files) - worth(plain.end) * 0.2;
    if (cruel > bestScore) { bestScore = cruel; best = i; }
  }
  return deal(best, fleet);
}

export { LOOT };
