import { BEAT, FILES, HULLS } from './files';
import { encounter, LOOT, type BossId, type NodeKind, type NodeSpec, type Ship } from './encounters';
import { hashSeed, makeRng } from './rng';
import { has, isShip } from './step';
import type { ComboId, FileKind, HullKind, PatchId, State } from './types';

export interface MapNode {
  id: number;
  col: number;                     // 0..12
  row: number;                     // 0..rows-1 within its column
  rows: number;
  spec: NodeSpec;
  next: number[];
  name: string;                    // the system's name
}

export interface Run {
  seed: number;
  version: string;                 // "1.3": the third backup
  nodes: MapNode[];
  at: number | null;               // the node you are at; null before the first jump
  visited: number[];
  fleet: Ship[];                   // [0] is the ship you are in; at most two follow
  safe: number;                    // people sent ahead to Arrival
  install: number;                 // 0..100, the rival's progress and the run's clock
  patches: PatchId[];
  combos: Partial<Record<ComboId, number>>;
  unlocked: FileKind[];
  beats: number;
  battles: number;
  beta: number;                    // difficulty steps above the normal game
  done: null | 'dead' | 'home';
  lost: number;                    // people who died on the way
  seconds: number;                 // real play time
  daily: string | null;            // the date of a daily run, "2026-12-25"
  fresh: FileKind | null;          // the file just unlocked: the first battle puts it on the field
  scouted: Ship[];                 // the fleet as it left the last battle: what the director judges the next boards by
}

export interface RunOpts { unlocked?: FileKind[]; start?: string; beta?: number; daily?: string | null; fresh?: FileKind | null }

export const COLS = 13;
export const REGION_OF = (col: number): number => (col >= 12 ? 3 : Math.floor(col / 4));
export const REGIONS = ['TIDEWATER', 'CINDER REACH', 'THE LONG COLD', 'ARRIVAL'] as const;

const BOSS_AT: Record<number, BossId> = { 3: 'carrier', 7: 'foundry', 11: 'server' };
const LEVEL_AT = [1, 1, 2, 3, 4, 5, 5, 6, 6, 7, 7, 9, 9];   // the second fight is still a beginner's
/** Back from backup you know the ropes: the first region climbs at once, and the step into the second is flatter. */
const LEVEL_AGAIN = [1, 2, 3, 4, 4, 5, 5, 6, 6, 7, 7, 9, 9];
const NAMES = ['Orrin', 'Vesper', 'Kestrel', 'Halcyon', 'Ares', 'Lumen', 'Tarn', 'Marrow', 'Ilex', 'Cobalt', 'Sable', 'Juno', 'Petrel',
  'Anvil', 'Quill', 'Mistral', 'Onyx', 'Bracken', 'Calder', 'Dune', 'Ember', 'Fathom', 'Gale', 'Hollow', 'Iris', 'Jetty', 'Kiln', 'Lark', 'Moss', 'Nadir', 'Opal'];

export const STARTS: { id: string; name: string; hull: HullKind; files: FileKind[] }[] = [
  { id: 'tug', name: 'TUG', hull: 'tug', files: ['plate', 'plate', 'engine', 'you'] },
  { id: 'dart', name: 'DART', hull: 'needle', files: ['gun', 'engine', 'you'] },
  { id: 'mule', name: 'MULE', hull: 'barge', files: ['plate', 'launcher', 'you'] },
  { id: 'ambulance', name: 'AMBULANCE', hull: 'liner', files: ['plate', 'plate', 'plate', 'engine', 'you'] },
];
export const BASE_UNLOCKED: FileKind[] = ['clock', 'rm', 'zip', 'engine', 'shield', 'sleep', 'undo'];
export const UNLOCKABLE: FileKind[] = LOOT.filter((k) => !BASE_UNLOCKED.includes(k));

/** What you are called before you ever came back from backup. */
const FIRST_VERSION = '1.0';

/** Levels added to a column: the middle region at the first step, everything from the second. */
const harder = (beta: number, col: number): number => (beta > 1 || (beta === 1 && col >= 4 && col <= 7) ? 1 : 0);

export function newRun(seedText: string, version: string, opts: RunOpts = {}): Run {
  const { unlocked = BASE_UNLOCKED, start = 'tug', beta = 0, daily = null, fresh = null } = opts;
  const seed = hashSeed(seedText);
  // A daily is the same map for everybody, whoever plays it first.
  const levels = version === FIRST_VERSION && daily === null ? LEVEL_AT : LEVEL_AGAIN;
  const rng = makeRng(seed);
  const names = rng.shuffle(NAMES);
  const nodes: MapNode[] = [];
  const cols: MapNode[][] = [];
  for (let col = 0; col < COLS; col++) {
    const boss = BOSS_AT[col];
    const rows = col === 12 || boss || col === 0 ? 1 : rng.int(2, 3);
    // A derelict is a rest stop, and nobody dies there. One to a region is a landmark to route for; one among the hard fights
    // of the last region would be the answer to every fork.
    const region = REGION_OF(col), rested = region > 1 || nodes.some((n) => n.spec.kind === 'derelict' && REGION_OF(n.col) === region);
    const special = rng.shuffle<NodeKind>(['swarm', 'low', 'flare', rested ? 'fight' : 'derelict', 'fight', 'fight']);
    const list: MapNode[] = [];
    for (let row = 0; row < rows; row++) {
      const kind: NodeKind = col === 12 ? 'entry' : boss ? 'boss' : col === 0 ? 'fight' : col === 1 && special[row] === 'flare' ? 'fight' : special[row]!;
      list.push({
        id: nodes.length + list.length, col, row, rows, next: [], name: col === 12 ? 'Arrival' : names.pop() ?? `KX-${col}${row}`,
        spec: { kind, level: Math.min(9, levels[col]! + harder(beta, col)), seed: hashSeed(`${seedText}/${col}/${row}`), ...(boss ? { boss } : {}) },
      });
    }
    nodes.push(...list);
    cols.push(list);
  }
  for (let col = 0; col < COLS - 1; col++) {
    const here = cols[col]!, there = cols[col + 1]!;
    for (const n of here) {
      const at = here.length === 1 ? (there.length - 1) / 2 : (n.row / (here.length - 1)) * (there.length - 1);
      for (const t of there) if (here.length === 1 || there.length === 1 || Math.abs(t.row - at) <= 1) n.next.push(t.id);
    }
    for (const t of there) if (!here.some((n) => n.next.includes(t.id))) here[Math.min(here.length - 1, t.row)]!.next.push(t.id);
  }
  const s = STARTS.find((q) => q.id === start) ?? STARTS[0]!;
  const ship = (): Ship => ({ hull: s.hull, name: s.name, files: s.files.slice(), crew: 0 });
  return {
    seed, version, nodes, at: null, visited: [], fleet: [ship()], scouted: [ship()], safe: 0, install: 1, lost: 0, seconds: 0, daily, fresh,
    patches: beta > 0 ? ['returns'] : [], combos: {}, unlocked: unlocked.slice(), beats: 0, battles: 0, beta, done: null,
  };
}

export const nodeById = (run: Run, id: number): MapNode => {
  const n = run.nodes[id];
  if (!n) throw new Error(`no map node ${id}`);
  return n;
};
export const choices = (run: Run): MapNode[] =>
  run.at === null ? run.nodes.filter((n) => n.col === 0) : nodeById(run, run.at).next.map((id) => nodeById(run, id));

/** Beats of battle for one percent of the bar. An ordinary battle takes about 18 beats and there are 13, so a clean run ends just short of 100. */
const BEATS_PER_CENT = 2.5;
/** What the bar will say if you jump at this tick of the battle you are in. Any battle, at any time: it never waits. */
export const installAfter = (run: Run, tick: number): number =>
  Math.min(100, run.install + Math.round((tick / BEAT / BEATS_PER_CENT) * (run.beta >= 3 ? 1.25 : 1)));

/** The white front on the map: columns it has reached. A clean run stays about one ahead of it; a system behind it has extra company. */
export const frontCol = (run: Run): number => (run.install / 100) * 14 - 1;
/** At 100% it is everywhere, Arrival included. */
export const overrun = (run: Run, n: MapNode): boolean => run.install >= 100 || (n.col <= frontCol(run) && n.spec.kind !== 'entry');

/** The newest of the files you unlocked, as long as there is more to unlock: wrecks and derelicts favour it. */
const favourite = (run: Run): FileKind | undefined =>
  run.unlocked.length < LOOT.length ? run.unlocked.filter((k) => UNLOCKABLE.includes(k)).at(-1) : undefined;
const ordinary = (n: MapNode): boolean => !['boss', 'entry', 'derelict'].includes(n.spec.kind);

export function openNode(run: Run, n: MapNode): State {
  const favour = favourite(run);
  const spec: NodeSpec = {
    ...n.spec, overrun: overrun(run, n), everywhere: run.install >= 100,
    ...(run.fresh && ordinary(n) ? { fresh: run.fresh } : {}), ...(favour ? { favour } : {}),
  };
  return encounter(spec, run.fleet, run.patches, run.unlocked, undefined, run.scouted);
}

export const people = (run: Run): number => run.safe + run.fleet.reduce((sum, f) => sum + f.crew, 0);

export interface Outcome {
  freed: { name: string; hull: HullKind; crew: number; follows: boolean }[];
  people: number;                  // everybody aboard or ahead after this battle
  gained: number;                  // new people this battle
  beats: number;
  combos: ComboId[];
  patches: PatchId[];              // the rival just answered your favourite tricks
  lost: number;                    // people who died in this battle
  gift: { ship: string; files: FileKind[] } | null;   // what the crew of a rescued boss built in
  install: number;
}

/** Which patch answers which trick; the outcome shows that trick's stamp being struck. */
export const PATCH_FOR: Partial<Record<ComboId, PatchId>> = {
  return: 'returns', lastsecond: 'cases', pickpocket: 'cases', hijack: 'cabin', crossfire: 'aimassist', ghostship: 'dampers',
  trojan: 'dampers', chain: 'dampers', demolition: 'dampers', eviction: 'fasttrace', blackhole: 'gravity', tablecloth: 'cases', defused: 'returns',
};
export const PATCH_NOTES: Record<PatchId, string> = {
  returns: 'Fixed an issue where missiles could be returned to sender.',
  cases: 'Weapons now ship in a protective case.',
  cabin: 'Improved cabin: unwanted passengers are removed sooner.',
  aimassist: 'Improved aim: arrows are now harder to move.',
  dampers: 'Reduced the volume of explosions.',
  fasttrace: 'Support now responds to uninstall requests sooner.',
  gravity: 'Fixed an issue where gravity was portable.',
};
export const PATCH_EFFECT: Record<PatchId, string> = {
  returns: 'missile arrows cost +2 beats', cases: 'a plate over every white weapon', cabin: 'an update aboard eats faster',
  aimassist: 'white arrows cost +1 beat', dampers: 'bombs hit white ships once', fasttrace: 'the trace is 2 beats shorter',
  gravity: 'mass.sys is locked',
};

/** The rival reads your habits: at 25, 45 and 65% it patches the combo you lean on most. The last one still has a region to bite in. */
export function nextPatch(run: Run): PatchId | null {
  const due = [25, 45, 65].filter((p) => run.install >= p).length + (run.beta > 0 ? 1 : 0);
  if (run.patches.length >= due) return null;
  const count = new Map<PatchId, number>();
  for (const [id, n] of Object.entries(run.combos) as [ComboId, number][]) {
    const p = PATCH_FOR[id];
    if (p && !run.patches.includes(p)) count.set(p, (count.get(p) ?? 0) + n);
  }
  const top = [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  return top?.[0] ?? (Object.keys(PATCH_NOTES) as PatchId[]).find((p) => !run.patches.includes(p)) ?? null;
}

/** What each step above the normal game does, on top of the steps below it. */
export const BETA_NOTES: readonly { note: string; effect: string }[] = [
  { note: 'Missiles are now fixed before you break them.', effect: '2.0 starts one patch ahead, and region 2 is one level higher' },
  { note: 'Improved onboarding: the difficult part starts sooner.', effect: 'every system is one level higher' },
  { note: 'Installs faster on older ships.', effect: 'the bar fills a quarter faster' },
];

/** What the crew of a rescued boss builds into it for you: a pair that works together, the machine last. */
const GIFTS: Record<BossId, FileKind[]> = { carrier: ['clock', 'launcher'], foundry: ['clock', 'forge'], server: ['clock', 'engine'] };

/** Bank a won battle: the ship you are in, the freed ships that follow, everybody else sent ahead. */
export function settle(run: Run, node: MapNode, s: State): Outcome {
  const before = people(run);
  const me = s.bodies.find((b) => b.id === s.youBody);
  if (!me || s.over !== 'jumped') throw new Error('settle needs a battle you jumped out of');
  const others = s.bodies.filter((b) => b.id !== me.id && b.freed && isShip(b) && !has(b, 'update'));
  const rank = (files: FileKind[], slots: number): number => files.reduce((n, k) => n + FILES[k].size, 0) + slots * 0.5;
  // A boss you saved always follows: you fought for it, and its crew has something for you.
  const { boss } = node.spec;
  const prize = boss ? [me, ...others].find((b) => b.hull === boss && b.freed && !has(b, 'update')) : undefined;
  const given = prize && boss ? GIFTS[boss].slice(-Math.max(1, prize.slots - prize.files.length)) : [];
  const gift = prize && given.length && prize.files.length < prize.slots ? { ship: prize.name, files: given } : null;
  others.sort((a, b) => Number(b === prize) - Number(a === prize) || rank(b.files.map((f) => f.kind), b.slots) - rank(a.files.map((f) => f.kind), a.slots) || a.id - b.id);
  const ship = (b: typeof me): Ship => ({
    hull: b.hull, name: b.name, files: [...(gift && b === prize ? gift.files : []), ...b.files.map((f) => f.kind)], crew: b.crew,
  });
  run.fleet = [ship(me), ...others.slice(0, 2).map(ship)];
  run.scouted = run.fleet.map((f) => ({ ...f, files: f.files.slice() }));
  for (const b of others.slice(2)) run.safe += b.crew;
  run.at = node.id;
  run.visited.push(node.id);
  run.beats += Math.round(s.tick / BEAT);
  run.battles++;
  for (const c of s.combos) run.combos[c] = (run.combos[c] ?? 0) + 1;
  run.lost += s.lost;
  if (ordinary(node)) run.fresh = null;                  // it was here, taken or not
  run.install = installAfter(run, s.tick);
  // On the way down there is nothing left to patch against. A long battle may cross two marks at once.
  const patches: PatchId[] = [];
  if (node.spec.kind !== 'entry') for (let p = nextPatch(run); p; p = nextPatch(run)) { run.patches.push(p); patches.push(p); }
  if (node.spec.kind === 'entry') { run.done = 'home'; run.safe = people(run); run.fleet = run.fleet.map((f) => ({ ...f, crew: 0 })); }
  return {
    freed: others.map((b, i) => ({ name: b.name, hull: b.hull, crew: b.crew, follows: i < 2 })),
    people: people(run), gained: people(run) - before, beats: Math.round(s.tick / BEAT), combos: s.combos.slice(), patches, lost: s.lost, gift, install: run.install,
  };
}

/** Between battles files move freely inside your fleet: no clock is running. An update aboard stays where it is. */
export function rearrange(run: Run, from: { ship: number; index: number }, to: { ship: number; index: number }): boolean {
  const a = run.fleet[from.ship], b = run.fleet[to.ship];
  const kind = a?.files[from.index];
  if (!a || !b || !kind) return false;
  if (a !== b && b.files.length >= HULLS[b.hull].slots) return false;
  if (a !== b && kind === 'update') return false;        // nobody in the convoy will take it: throw it out in a battle
  a.files.splice(from.index, 1);
  b.files.splice(Math.max(0, Math.min(b.files.length, to.index)), 0, kind);
  if (kind === 'you' && a !== b) run.fleet = [b, ...run.fleet.filter((f) => f !== b)];
  return true;
}

/** Can a follower go ahead from here? Not before the way down: there is no ahead left, and who comes home is what it is about. */
export const canSendAhead = (run: Run): boolean => !choices(run).some((n) => n.spec.kind === 'entry');

/** Send a follower ahead: its people are safe, its files are gone. */
export function sendAhead(run: Run, ship: number): boolean {
  const f = run.fleet[ship];
  if (!f || ship === 0 || !canSendAhead(run)) return false;
  run.safe += f.crew;
  run.fleet = run.fleet.filter((q) => q !== f);
  return true;
}

export { LOOT, type Ship };
