import { BEAT, FILES, HULLS } from './files';
import { encounter, gateBeats, LOOT, type BossId, type NodeKind, type NodeSpec, type Ship } from './encounters';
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
const LEVEL_AT = [1, 2, 3, 3, 4, 5, 6, 6, 7, 8, 9, 9, 9];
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

export function newRun(seedText: string, version: string, opts: RunOpts = {}): Run {
  const { unlocked = BASE_UNLOCKED, start = 'tug', beta = 0, daily = null, fresh = null } = opts;
  const seed = hashSeed(seedText);
  const rng = makeRng(seed);
  const names = rng.shuffle(NAMES);
  const nodes: MapNode[] = [];
  const cols: MapNode[][] = [];
  for (let col = 0; col < COLS; col++) {
    const boss = BOSS_AT[col];
    const rows = col === 12 || boss || col === 0 ? 1 : rng.int(2, 3);
    const special = rng.shuffle<NodeKind>(['swarm', 'low', 'flare', 'derelict', 'fight', 'fight']);
    const list: MapNode[] = [];
    for (let row = 0; row < rows; row++) {
      const kind: NodeKind = col === 12 ? 'entry' : boss ? 'boss' : col === 0 ? 'fight' : col === 1 && special[row] === 'flare' ? 'fight' : special[row]!;
      list.push({
        id: nodes.length + list.length, col, row, rows, next: [], name: col === 12 ? 'Arrival' : names.pop() ?? `KX-${col}${row}`,
        spec: { kind, level: Math.min(9, LEVEL_AT[col]! + (beta > 1 ? 1 : 0)), seed: hashSeed(`${seedText}/${col}/${row}`), ...(boss ? { boss } : {}) },
      });
    }
    nodes.push(...list);
    cols.push(list);
  }
  for (let col = 0; col < COLS - 1; col++) {
    const here = cols[col]!, there = cols[col + 1]!;
    for (const n of here) {
      const at = here.length === 1 ? (there.length - 1) / 2 : (n.row / (here.length - 1)) * (there.length - 1);
      for (const t of there) if (here.length === 1 || there.length === 1 || Math.abs(t.row - at) <= 0.75) n.next.push(t.id);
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

/** The white front on the map: columns it has reached. A system behind it has extra company. */
export const frontCol = (run: Run): number => (run.install / 100) * COLS - 1.5;
export const overrun = (run: Run, n: MapNode): boolean => n.col <= frontCol(run) && n.spec.kind !== 'entry';

export const openNode = (run: Run, n: MapNode): State =>
  encounter({ ...n.spec, overrun: overrun(run, n) }, run.fleet, run.patches, run.unlocked);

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

const PATCH_FOR: Partial<Record<ComboId, PatchId>> = {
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

/** What 2.0 announces when a step of the harder game begins. (Stub until the sim track's own.) */
export const BETA_NOTES: Record<1 | 2 | 3, { title: string; effect: string }> = {
  1: { title: 'Now learns from last time.', effect: 'one patch from the start' },
  2: { title: 'Now with more company.', effect: 'every system one level harder' },
  3: { title: 'Now even more stable.', effect: 'as hard as it gets' },
};

/** The rival reads your habits: at 25, 50 and 75% it patches the combo you lean on most. */
export function nextPatch(run: Run): PatchId | null {
  const due = [25, 50, 75].filter((p) => run.install >= p).length + (run.beta > 0 ? 1 : 0);
  if (run.patches.length >= due) return null;
  const count = new Map<PatchId, number>();
  for (const [id, n] of Object.entries(run.combos) as [ComboId, number][]) {
    const p = PATCH_FOR[id];
    if (p && !run.patches.includes(p)) count.set(p, (count.get(p) ?? 0) + n);
  }
  const top = [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  return top?.[0] ?? (Object.keys(PATCH_NOTES) as PatchId[]).find((p) => !run.patches.includes(p)) ?? null;
}

/** Bank a won battle: the ship you are in, the freed ships that follow, everybody else sent ahead. */
export function settle(run: Run, node: MapNode, s: State): Outcome {
  const before = people(run);
  const me = s.bodies.find((b) => b.id === s.youBody);
  if (!me || s.over !== 'jumped') throw new Error('settle needs a battle you jumped out of');
  const others = s.bodies.filter((b) => b.id !== me.id && b.freed && isShip(b) && !has(b, 'update'));
  const rank = (files: FileKind[], slots: number): number => files.reduce((n, k) => n + FILES[k].size, 0) + slots * 0.5;
  others.sort((a, b) => rank(b.files.map((f) => f.kind), b.slots) - rank(a.files.map((f) => f.kind), a.slots) || a.id - b.id);
  const ship = (b: typeof me): Ship => ({ hull: b.hull, name: b.name, files: b.files.map((f) => f.kind), crew: b.crew });
  run.fleet = [ship(me), ...others.slice(0, 2).map(ship)];
  for (const b of others.slice(2)) run.safe += b.crew;
  run.at = node.id;
  run.visited.push(node.id);
  run.beats += Math.round(s.tick / BEAT);
  run.battles++;
  for (const c of s.combos) run.combos[c] = (run.combos[c] ?? 0) + 1;
  // Winning early is never punished: only beats past the gate's own time feed the bar.
  const late = Math.max(0, Math.round((s.tick - Math.max(s.gateAt, gateBeats(node.spec) * BEAT)) / BEAT));
  run.install = Math.min(100, run.install + (node.spec.kind === 'derelict' ? 4 : 6) + late);
  const patch = nextPatch(run);
  if (patch) run.patches.push(patch);
  if (node.spec.kind === 'entry') { run.done = 'home'; run.safe = people(run); run.fleet = run.fleet.map((f) => ({ ...f, crew: 0 })); }
  return {
    freed: others.map((b, i) => ({ name: b.name, hull: b.hull, crew: b.crew, follows: i < 2 })),
    people: people(run), gained: people(run) - before, beats: Math.round(s.tick / BEAT), combos: s.combos.slice(), patches: patch ? [patch] : [], lost: s.lost, gift: null, install: run.install,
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

/** Send a follower ahead: its people are safe, its files are gone. */
export function sendAhead(run: Run, ship: number): boolean {
  const f = run.fleet[ship];
  if (!f || ship === 0) return false;
  run.safe += f.crew;
  run.fleet = run.fleet.filter((q) => q !== f);
  return true;
}

export { LOOT, type Ship };
