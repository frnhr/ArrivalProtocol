import type { Campaign, Person, UpgradeId } from '../app/types';
import type { Event, FileKind, Order, State } from '../sim/types';
import { JOBS, POOL, TEAM } from './names';
import { mix, Random } from './random';
import { DESK_ID, jobOf, SHIPS } from './setups';
import { READOUTS } from './text';

export const SAVE_KEY = 'arrival-two/v1';
/** What every suit is issued before boarding, top first. */
export const KIT: readonly FileKind[] = ['light', 'motor', 'air'];
const FIRST_STORE: readonly FileKind[] = ['motor', 'light', 'air', 'lock'];
/** The shelf. What does not fit is not kept; the rarest kinds go on it first. */
export const STORE_SLOTS = 10;
const UPGRADES: readonly UpgradeId[] = ['round', 'cage', 'file', 'burn', 'reach', 'lamp'];

const person = (name: string, job: string): Person => ({ id: name.toLowerCase().replace(/[^a-z]+/g, '-').replace(/-$/, ''), name, job, missions: 0, status: 'ready' });

export function newCampaign(seed: number): Campaign {
  return {
    v: 1, seed: seed >>> 0, watch: 1, ship: 0, roster: TEAM.map(([n, j]) => person(n, j)), store: [...FIRST_STORE], upgrades: [], docked: [], read: 0,
    log: [], mission: null, confirmedAt: '', ending: null,
  };
}

/** The first button of the game. The clock on it is the player's own; the year is not. */
export function confirmPost(c: Campaign, now: Date): Campaign {
  const two = (n: number): string => String(n).padStart(2, '0');
  return { ...c, confirmedAt: `2093-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}:${two(now.getMinutes())}` };
}

export const ready = (c: Campaign): Person[] => c.roster.filter((p) => p.status === 'ready');
export const teamSize = (c: Campaign): number => Math.min(3, ready(c).length);
/** Files from the store each person may carry on top of the kit. */
export const extraFiles = (c: Campaign): number => (c.upgrades.includes('file') ? 2 : 1);

/** Null when the team may board, otherwise what is wrong, in plain words. `store` is what is left on the shelf. */
export function whyNotBoard(c: Campaign, team: readonly { person: string; files: FileKind[] }[], store: readonly FileKind[]): string | null {
  if (!team.length) return 'Nobody is chosen.';
  if (team.length > 3) return 'The shuttle takes three.';
  if (new Set(team.map((t) => t.person)).size !== team.length) return 'One person, one seat.';
  if (team.some((t) => !ready(c).some((p) => p.id === t.person))) return 'Only people who are ready can board.';
  if (team.some((t) => t.files.length > KIT.length + extraFiles(c))) return extraFiles(c) === 1 ? 'One file from the store each.' : 'Two files from the store each.';
  const count = (list: readonly FileKind[], k: FileKind): number => list.filter((f) => f === k).length;
  const all = team.flatMap((t) => t.files), had = [...c.store, ...team.flatMap(() => KIT)];
  for (const k of new Set([...all, ...store, ...had])) if (count(all, k) + count(store, k) > count(had, k)) return 'That file is not in the store.';
  return null;
}

export interface Change { home: string[]; dead: string[]; joined: string[]; files: FileKind[] }

/**
 * Settles a finished mission. Names, not ids, in `change`. The store gets what came home beyond the kit of those who came home.
 * Guests in the cage are opened afterwards, one by one, with openGuest.
 */
export function applyResult(c: Campaign, s: State): { campaign: Campaign; change: Change; guests: number } {
  const r = s.result;
  if (!r) throw new Error('the mission is not over');
  const ship = s.deck.ship, home = new Set(r.home), change: Change = { home: [], dead: [], joined: [], files: [] };
  const roster = c.roster.map((p): Person => {
    const u = s.units.find((x) => x.id === p.id);
    if (!u || p.status !== 'ready') return p;
    if (home.has(p.id)) { change.home.push(p.name); return { ...p, missions: p.missions + 1 }; }
    change.dead.push(p.name);
    return { ...p, missions: p.missions + 1, status: u.kind === 'standing' ? 'standing' : 'dead', since: ship };
  });
  for (const u of s.units) {
    if (roster.some((p) => p.id === u.id) || !home.has(u.id)) continue;
    const joined = person(u.name, jobOf(u.name) ?? JOBS[mix(s.seed, roster.length) % JOBS.length]!);
    if (roster.some((p) => p.id === joined.id)) continue;
    change.joined.push(u.name);
    roster.push({ ...joined, missions: 1, since: ship });
  }
  const files: FileKind[] = r.files.filter((f) => f !== 'guest');
  for (let i = 0; i < change.home.length; i++) for (const k of KIT) { const at = files.indexOf(k); if (at >= 0) files.splice(at, 1); }
  const shelf = [...c.store], many = (k: FileKind): number => shelf.filter((f) => f === k).length;
  while (files.length && shelf.length < STORE_SLOTS) {
    const at = files.reduce((best, k, i) => (many(k) < many(files[best]!) ? i : best), 0), [k] = files.splice(at, 1);
    shelf.push(k!); change.files.push(k!);
  }
  const last = c.ship >= SHIPS.length - 1;
  return {
    change, guests: r.caged,
    campaign: {
      ...c, roster, store: shelf, docked: [...new Set([...c.docked, ...r.docked])], mission: null,
      ship: last ? c.ship : c.ship + 1,
      log: [...c.log, { ship, end: r.end, home: change.home, dead: change.dead, joined: change.joined }],
    },
  };
}

/** A guest in the cage: every line of the Protocol read so far, the new one last, and two changes to choose from. */
export function openGuest(c: Campaign): { campaign: Campaign; lines: string[]; choice: UpgradeId[] } {
  const read = Math.min(READOUTS.length, c.read + 1);
  const left = UPGRADES.filter((u) => !c.upgrades.includes(u));
  return {
    campaign: { ...c, read }, lines: readouts({ ...c, read }),
    choice: new Random(mix(c.seed, c.watch, c.ship, c.read, 77)).shuffle(left).slice(0, 2),
  };
}
export const readouts = (c: Campaign): string[] => READOUTS.slice(0, c.read).map((l) => l.replace('{confirmed}', c.confirmedAt || '2092-10-14 03:10'));
export const chooseUpgrade = (c: Campaign, u: UpgradeId | null): Campaign => (u && !c.upgrades.includes(u) ? { ...c, upgrades: [...c.upgrades, u] } : c);

/** Threshold cannot be put down from her helm: `dock` is the only order there. */
export const ordersFor = (s: State): Order[] => (s.deck.id === 'threshold' ? ['dock'] : ['dock', 'burn']);
/** On Threshold: has the last drag been made? `black`: guest came out of the desk's own folder. `home`: dock went into the helm. */
export function lastMove(s: State, events: readonly Event[]): 'black' | 'home' | null {
  if (s.deck.id !== 'threshold') return null;
  if (events.some((e) => (e.t === 'file' && e.file.kind === 'guest' && 'unit' in e.from && e.from.unit === DESK_ID) || (e.t === 'fall' && e.who === DESK_ID))) return 'black';
  return events.some((e) => e.t === 'order' && e.order === 'dock') ? 'home' : null;
}

export type Next = 'prepare' | 'ending' | 'lost';
export const nextStep = (c: Campaign): Next => (c.ending ? 'ending' : ready(c).length ? 'prepare' : 'lost');
export const end = (c: Campaign, which: 'black' | 'home'): Campaign => ({ ...c, ending: which, mission: null });

/** ANOTHER WATCH: the living stay on, the list is filled up to six, what was learned is kept. The station starts empty. */
export function anotherWatch(c: Campaign): Campaign {
  const r = new Random(mix(c.seed, c.watch, 9)), watch = c.watch + 1;
  const stay = ready(c), names = new Set([...c.roster.map((p) => p.name), ...c.log.flatMap((l) => [...l.home, ...l.dead])]);
  const fresh = r.shuffle(POOL.filter((n) => !names.has(n))).slice(0, Math.max(0, 6 - stay.length)).map((n) => person(n, r.pick(JOBS)));
  return { ...c, seed: mix(c.seed, watch), watch, ship: 0, roster: [...stay, ...fresh], store: [...FIRST_STORE], docked: [], log: [], mission: null, confirmedAt: '', ending: null };
}

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const disk = (): Store | null => { try { return globalThis.localStorage ?? null; } catch { return null; } };

/** False when the browser would not keep it; the game goes on. */
export function save(c: Campaign, store: Store | null = disk()): boolean {
  try { if (!store) return false; store.setItem(SAVE_KEY, JSON.stringify(c)); return true; } catch { return false; }
}

const KINDS: readonly string[] = ['light', 'air', 'motor', 'eye', 'lock', 'guest'];
const isKinds = (a: unknown): boolean => Array.isArray(a) && a.every((k) => KINDS.includes(k as string));
const isNames = (a: unknown): boolean => Array.isArray(a) && a.every((k) => typeof k === 'string');

/** Null for no save, another version or a damaged one. A damaged mission alone is dropped and the campaign kept. */
export function load(store: Store | null = disk()): Campaign | null {
  try {
    const c = JSON.parse(store?.getItem(SAVE_KEY) ?? 'null') as Campaign | null;
    if (!c || c.v !== 1) return null;
    const sound = [c.seed, c.watch, c.ship, c.read].every(Number.isInteger) && c.watch >= 1 && c.ship >= 0 && c.ship < SHIPS.length
      && Array.isArray(c.roster) && c.roster.every((p) => typeof p.id === 'string' && typeof p.name === 'string' && ['ready', 'dead', 'standing'].includes(p.status))
      && isKinds(c.store) && isNames(c.upgrades) && isNames(c.docked) && Array.isArray(c.log) && typeof c.confirmedAt === 'string' && (c.ending === null || c.ending === 'black' || c.ending === 'home');
    if (!sound) return null;
    const m = c.mission, whole = !!m && Array.isArray(m.units) && Array.isArray(m.rooms) && Array.isArray(m.doors) && Array.isArray(m.visible) && Array.isArray(m.deck?.map) && Number.isInteger(m.turn);
    return { ...c, mission: whole ? m : null };
  } catch { return null; }
}
export function clearSave(store: Store | null = disk()): void { try { store?.removeItem(SAVE_KEY); } catch { /* nothing to clear */ } }
