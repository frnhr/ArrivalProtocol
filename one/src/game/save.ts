import type { BossId, NodeKind } from '../sim/encounters';
import { FILES, HULLS } from '../sim/files';
import { BASE_UNLOCKED, STARTS, UNLOCKABLE, type Run } from '../sim/run';
import type { ComboId, FileKind, State } from '../sim/types';
import type { Unlock } from '../ui/screens';
import { STAMPS } from '../ui/screens/stamps';
import type { Moment } from './battle';
import type { Quality } from './contracts';

// Two runs can wait at once: the player's own and today's daily. Every save is checked when it is read. One that does not
// hold together is dropped with a warning, so it can never take the game down with it.

/** Raise it when the shape of a saved run changes: older ones are then dropped instead of misread. */
const VERSION = 2;
export type Slot = 'run' | 'daily';
const RUN_KEY: Record<Slot, string> = { run: 'arrival/run/v1', daily: 'arrival/daily/v1' };
const META_KEY = 'arrival/meta/v1';

/** The battle the run is in the middle of. */
export interface Fight extends Moment { node: number }
export interface SavedRun { run: Run; fight: Fight | null }

export interface Settings { music: number; effects: number; muted: boolean; reducedMotion: boolean; quality: Quality }

/** What a run is compared with: people home and systems crossed, each at its highest. */
export interface Best { home: number; systems: number }

/** A run that is over, with its reward still to be taken: closing the tab at the pick must not cost it. */
export interface Pending {
  run: Run;
  choices: Unlock[];
  nextVersion: string;
  changelog: string;
  killer: string | null;
  lastCommand: string | null;
  best: Best | null;               // as it was before this run
}

/** What outlives a run. */
export interface Meta {
  minor: number;                   // you are version 1.<minor>
  runs: number;
  homes: number;                   // runs that reached Arrival
  landed: number;                  // people landed, all time: the lights on the title planet
  unlocked: FileKind[];
  starts: string[];
  lastStart: string;               // the hull the next run starts in
  fresh: FileKind | null;          // the file just unlocked: the next run puts it on its first field
  combos: ComboId[];
  best: Best | null;               // the furthest any run got; null before the first has ended
  aimed: boolean;                  // the player has turned an arrow: no hand needs to show it any more
  opened: boolean;                 // the opening battle has been played
  beta: number;                    // the hardest step 2.0 has already announced
  daily: { date: string; people: number; systems: number } | null;   // the best result of the last daily flown to its end
  pending: Pending | null;
  settings: Settings;
}

const newMeta = (): Meta => ({
  minor: 0, runs: 0, homes: 0, landed: 0, unlocked: BASE_UNLOCKED.slice(), starts: [STARTS[0]!.id], lastStart: STARTS[0]!.id, fresh: null,
  combos: [], best: null, aimed: false, opened: false, beta: 0, daily: null, pending: null,
  settings: {
    music: 0.7, effects: 0.9, muted: false, quality: 'auto',
    reducedMotion: typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches,
  },
});

// ---------------------------------------------------------------- the store

/** What could not be written, by key. A blocked or full localStorage must not stop anybody playing: for this visit the
 *  game then remembers by itself. An empty text means deleted. */
const unsaved = new Map<string, string>();
let warnedOfStorage = false;

/** False once the browser has refused to keep something: closing the tab will lose it. */
export const savesHold = (): boolean => unsaved.size === 0;

function put(key: string, text: string): void {
  try {
    if (text) localStorage.setItem(key, text); else localStorage.removeItem(key);
    unsaved.delete(key);
  } catch (error) {
    unsaved.set(key, text);
    if (!warnedOfStorage) console.warn(`cannot save ${key}: the game lasts until the tab closes`, error);
    warnedOfStorage = true;
  }
}

/** The parsed save, or null when there is none or it is not JSON. */
function read(key: string): unknown {
  try {
    const text = unsaved.get(key) ?? localStorage.getItem(key);
    return text ? JSON.parse(text) as unknown : null;
  } catch (error) {
    console.warn(`cannot read ${key}`, error);
    return null;
  }
}

// ---------------------------------------------------------------- is it what it says it is?

type Fields = Record<string, unknown>;
const isObject = (v: unknown): v is Fields => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isText = (v: unknown): v is string => typeof v === 'string';
const isList = <T>(v: unknown, item: (x: unknown) => x is T): v is T[] => Array.isArray(v) && v.every(item);
const isFile = (v: unknown): v is FileKind => isText(v) && Object.hasOwn(FILES, v);
const isCombo = (v: unknown): v is ComboId => isText(v) && Object.hasOwn(STAMPS, v);
const isHull = (v: unknown): boolean => isText(v) && Object.hasOwn(HULLS, v);
const isStart = (v: unknown): v is string => STARTS.some((s) => s.id === v);
const count = (v: unknown): number => (isNumber(v) && v > 0 ? v : 0);

function isShip(v: unknown): boolean {
  return isObject(v) && isHull(v['hull']) && isText(v['name']) && isList(v['files'], isFile) && isNumber(v['crew']);
}

// Records, so that a new kind of system or boss cannot be forgotten here.
const KINDS: Record<NodeKind, true> = { fight: true, swarm: true, low: true, flare: true, derelict: true, boss: true, entry: true };
const BOSSES: Record<BossId, true> = { carrier: true, foundry: true, server: true };
function isSpec(v: unknown): boolean {
  return isObject(v) && isText(v['kind']) && Object.hasOwn(KINDS, v['kind']) && isNumber(v['level']) && isNumber(v['seed'])
    && (v['kind'] !== 'boss' || isText(v['boss']) && Object.hasOwn(BOSSES, v['boss']));
}
/** Your ship, and at most the two that follow: there are no berths for more. */
const isFleet = (v: unknown): boolean =>
  Array.isArray(v) && v.length > 0 && v.length <= 3 && v.every(isShip) && (v[0] as { files: unknown[] }).files.includes('you');

/** Strict about all that the next map and battle are built from: a run that passes but cannot open leaves only a loop back to the title. */
function isRun(v: unknown): v is Run {
  if (!isObject(v)) return false;
  const { nodes, at, done } = v;
  return Array.isArray(nodes) && nodes.length > 0
    && nodes.every((n, i) => isObject(n) && n['id'] === i && isNumber(n['col']) && isSpec(n['spec'])
      && isList(n['next'], isNumber) && n['next'].every((id) => nodes[id] !== undefined))
    && isFleet(v['fleet']) && isFleet(v['scouted'])
    && (at === null || isNumber(at) && nodes[at] !== undefined)
    && (['seed', 'safe', 'install', 'beats', 'battles', 'beta', 'lost', 'seconds'] as const).every((k) => isNumber(v[k]))
    && isText(v['version']) && isList(v['visited'], isNumber) && Array.isArray(v['patches']) && isObject(v['combos']) && isList(v['unlocked'], isFile)
    && (v['daily'] === null || isText(v['daily'])) && (v['fresh'] === null || isFile(v['fresh']))
    && (done === null || done === 'dead' || done === 'home');
}

function isState(v: unknown): v is State {
  if (!isObject(v)) return false;
  const { bodies, act } = v;
  return (['tick', 'nextId', 'youBody', 'trace', 'traceMax', 'gateAt'] as const).every((k) => isNumber(v[k]))
    && Array.isArray(bodies) && bodies.some((b) => isObject(b) && b['id'] === v['youBody'])
    && bodies.every((b) => isObject(b) && isNumber(b['id']) && isNumber(b['x']) && isNumber(b['z']) && isHull(b['hull'])
      && Array.isArray(b['files']) && b['files'].every((f) => isObject(f) && isNumber(f['id']) && isFile(f['kind'])))
    && (act === null || isObject(act) && isObject(act['action']) && isNumber(act['left']) && isNumber(act['dig']))
    && isObject(v['mods']) && Array.isArray(v['waves']) && Array.isArray(v['combos']) && Array.isArray(v['shake']) && Array.isArray(v['events']);
}

function isFight(v: unknown, run: Run): v is Fight {
  return isObject(v) && isNumber(v['node']) && run.nodes[v['node']] !== undefined && isState(v['opening']) && isState(v['state'])
    && (v['undo'] === null || isState(v['undo'])) && (v['actions'] === null || Array.isArray(v['actions']) && v['actions'].every(isObject))
    && (v['lastCommand'] === null || isText(v['lastCommand']));
}

const isBest = (v: unknown): v is Best => isObject(v) && isNumber(v['home']) && isNumber(v['systems']);
const isUnlock = (v: unknown): v is Unlock =>
  isObject(v) && (v['kind'] === 'file' ? isFile(v['file']) : v['kind'] === 'start' && isStart(v['id']));

function isPending(v: unknown): v is Pending {
  return isObject(v) && isRun(v['run']) && v['run'].done !== null && isList(v['choices'], isUnlock) && isText(v['nextVersion']) && isText(v['changelog'])
    && (v['killer'] === null || isText(v['killer'])) && (v['lastCommand'] === null || isText(v['lastCommand']))
    && (v['best'] === null || isBest(v['best']));
}

// ---------------------------------------------------------------- runs

export const saveRun = (slot: Slot, run: Run, fight: Fight | null): void =>
  put(RUN_KEY[slot], JSON.stringify({ v: VERSION, run, fight }));
export const clearRun = (slot: Slot): void => put(RUN_KEY[slot], '');

/** The run waiting in a slot. A damaged battle costs the battle; a damaged run is gone. */
export function loadRun(slot: Slot): SavedRun | null {
  const saved = read(RUN_KEY[slot]);
  if (saved === null) return null;
  if (!isObject(saved) || saved['v'] !== VERSION || !isRun(saved['run']) || saved['run'].done !== null) {
    console.warn(`the saved ${slot} is damaged or from another version of the game: dropped`);
    clearRun(slot);
    return null;
  }
  const { run, fight } = saved as { run: Run; fight: unknown };
  if (fight === null) return { run, fight };
  if (isFight(fight, run)) return { run, fight };
  console.warn(`the battle in the saved ${slot} is damaged: back to the map`);
  return { run, fight: null };
}

// ---------------------------------------------------------------- meta

/** Any save becomes a whole Meta: what is missing or makes no sense is as in a new game. */
function readMeta(saved: Fields): Meta {
  const base = newMeta(), s = isObject(saved['settings']) ? saved['settings'] : {};
  const level = (v: unknown, or: number): number => (isNumber(v) ? Math.min(1, Math.max(0, v)) : or);
  const union = <T>(first: T[], more: unknown, item: (x: unknown) => x is T): T[] =>
    [...new Set([...first, ...(Array.isArray(more) ? more.filter(item) : [])])];
  const starts = union(base.starts, saved['starts'], isStart), daily = saved['daily'];
  if (saved['pending'] && !isPending(saved['pending'])) console.warn('the reward still to be taken is damaged: dropped');
  return {
    minor: count(saved['minor']), runs: count(saved['runs']), homes: count(saved['homes']), landed: count(saved['landed']), beta: count(saved['beta']),
    unlocked: union(base.unlocked, saved['unlocked'], isFile), starts, combos: union(base.combos, saved['combos'], isCombo),
    lastStart: starts.find((id) => id === saved['lastStart']) ?? base.lastStart,
    fresh: isFile(saved['fresh']) ? saved['fresh'] : null,
    best: isBest(saved['best']) ? saved['best'] : null, aimed: saved['aimed'] === true, opened: saved['opened'] === true,
    daily: isObject(daily) && isText(daily['date']) ? { date: daily['date'], people: count(daily['people']), systems: count(daily['systems']) } : null,
    pending: isPending(saved['pending']) ? saved['pending'] : null,
    settings: {
      music: level(s['music'], base.settings.music), effects: level(s['effects'], base.settings.effects), muted: s['muted'] === true,
      reducedMotion: typeof s['reducedMotion'] === 'boolean' ? s['reducedMotion'] : base.settings.reducedMotion,
      quality: s['quality'] === 'low' || s['quality'] === 'high' ? s['quality'] : 'auto',
    },
  };
}

export function loadMeta(): Meta {
  const saved = read(META_KEY);
  if (isObject(saved)) return readMeta(saved);
  if (saved !== null) console.warn('the saved progress is damaged: starting over');
  return newMeta();
}
export const saveMeta = (m: Meta): void => put(META_KEY, JSON.stringify(m));

/** Another tab saved: take over what it found and earned. `text` is what it wrote. */
export function mergeMeta(mine: Meta, text: string): void {
  let saved: unknown;
  try { saved = JSON.parse(text); } catch { return; }
  if (!isObject(saved)) return;
  const other = readMeta(saved);
  for (const k of ['minor', 'runs', 'homes', 'landed', 'beta'] as const) mine[k] = Math.max(mine[k], other[k]);
  mine.unlocked = [...new Set([...mine.unlocked, ...other.unlocked])];
  mine.starts = [...new Set([...mine.starts, ...other.starts])];
  mine.combos = [...new Set([...mine.combos, ...other.combos])];
  mine.opened ||= other.opened;
  mine.aimed ||= other.aimed;
  mine.best = further(mine.best, other.best);
  mine.settings = other.settings;
  if (other.daily && (!mine.daily || other.daily.date >= mine.daily.date)) mine.daily = other.daily;
}
/** For the storage event of another tab. */
export const isMetaKey = (key: string | null): boolean => key === META_KEY;

export function eraseAll(): void {
  clearRun('run');
  clearRun('daily');
  put(META_KEY, '');
}

export const further = (a: Best | null, b: Best | null): Best | null =>
  (a && b ? { home: Math.max(a.home, b.home), systems: Math.max(a.systems, b.systems) } : a ?? b);

export const versionOf = (m: Meta): string => `1.${m.minor}`;

/** Files and hulls found beyond the first ones. */
export const found = (m: Meta): { n: number; of: number } => ({
  n: m.unlocked.length - BASE_UNLOCKED.length + m.starts.length - 1,
  of: UNLOCKABLE.length + STARTS.length - 1,
});
