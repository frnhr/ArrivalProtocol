import type { Campaign } from '../app/types';
import type { Deck, FileKind, MissionSetup, Rules, Side, SuitLook, Tile, UnitSpec } from '../sim/types';
import { ANNA_MERRILL, KESTREL, TALLOW, THRESHOLD } from './decks';
import { MANIFESTS, POOL } from './names';
import type { Hand } from './names';
import { mix, Random } from './random';

export type ShipId = 'kestrel' | 'anna-merrill' | 'tallow' | 'threshold';
/** `Campaign.ship` is an index into this list. */
export const SHIPS: readonly ShipId[] = ['kestrel', 'anna-merrill', 'tallow', 'threshold'];
export const DECKS: Record<ShipId, Deck> = { kestrel: KESTREL, 'anna-merrill': ANNA_MERRILL, tallow: TALLOW, threshold: THRESHOLD };
/** The seated suit in the duty office. Taking `guest` out of this unit ends the game. */
export const DESK_ID = 'desk';
export type Pack = { person: string; files: FileKind[] };

const CLOCK: Record<ShipId, number> = { kestrel: 11, 'anna-merrill': 12, tallow: 12, threshold: 13 };
/** Turns aboard, on each watch. */
export const turnsAboard = (ship: ShipId, watch: number): number => Math.max(8, CLOCK[ship] - (watch - 1));
const TEAM_AT: Record<ShipId, Tile[]> = {
  kestrel: [[3, 5], [2, 4], [1, 5]],
  'anna-merrill': [[3, 3], [2, 4], [2, 2]],
  tallow: [[3, 7], [2, 6], [2, 8]],
  threshold: [[4, 5], [4, 6], [3, 4]],
};

export function rulesFor(c: Campaign): Rules {
  const has = (u: Campaign['upgrades'][number]): boolean => c.upgrades.includes(u);
  return {
    rounds: has('round') ? 2 : 1,
    reach: has('reach') ? 4 : 3,
    walk: 2,
    perMotor: 3,
    lampRange: has('lamp') ? 7 : 5,
    burnTurns: has('burn') ? 7 : 5,
    breath: 3,
    hold: c.ship > 0 || c.watch > 1,
    rollCall: 3,
    signing: c.ship > 0 || c.watch > 1,
    dockTurns: 4,
  };
}

type Draft = Omit<UnitSpec, 'id' | 'name'> & { name?: string; id?: string };
type Plan = { units: Draft[]; rooms: Record<string, FileKind[]>; sun?: MissionSetup['sun'] };
/** Hands out places one by one, never the same tile twice. */
const places = (r: Random) => {
  const used = new Set<string>();
  return (list: readonly Tile[]): Tile => {
    const free = list.filter((t) => !used.has(String(t))), at = r.pick(free);
    used.add(String(at));
    return at;
  };
};
const face = (r: Random): Side => r.int(4) as Side;
const standing = (at: Tile, side: Side, files: FileKind[], look: SuitLook = 'crew'): Draft => ({ kind: 'standing', at, face: side, files: [...files, 'guest'], look });
const body = (at: Tile, side: Side, files: FileKind[], look: SuitLook = 'crew'): Draft => ({ kind: 'body', at, face: side, files, look });
const living = (at: Tile, side: Side, files: FileKind[]): Draft => ({ kind: 'survivor', at, face: side, files, look: 'survivor' });

/** The first ship is always the same: the lesson depends on who stands where. */
const kestrelFirst = (): Plan => ({
  units: [
    body([6, 5], 2, ['motor', 'air']),
    standing([11, 4], 0, ['motor', 'light', 'motor']),
    standing([24, 4], 0, ['air', 'motor', 'light', 'motor'], 'rigger'),
    living([9, 1], 1, ['light', 'air']),
  ],
  rooms: { airlock: ['light', 'air'], corridor: ['air'], cabins: ['lock', 'air'], hold: ['motor'], bridge: ['light', 'air', 'guest'] },
});

function kestrel(r: Random): Plan {
  const at = places(r), dark = r.int(2) === 0;
  return {
    units: [
      body(at([[6, 5], [7, 5], [8, 4], [18, 6]]), face(r), r.pick<FileKind[]>([['motor', 'air'], ['motor', 'light'], ['air', 'motor']])),
      standing(at([[12, 4], [13, 5], [11, 5]]), 0, r.pick<FileKind[]>([['motor', 'light'], ['light', 'air'], ['air', 'light']])),
      standing(at([[28, 4], [26, 3], [21, 4], [18, 2]]), 0, r.pick<FileKind[]>([['air', 'motor', 'light'], ['light', 'motor', 'motor'], ['motor', 'air', 'light']]), 'rigger'),
      living(at([[9, 1], [11, 2], [8, 2]]), 1, r.pick<FileKind[]>([['light', 'air'], ['air']])),
    ],
    rooms: {
      airlock: ['light', 'air'], corridor: dark ? ['air'] : ['light', 'air'], cabins: ['lock', 'air'],
      hold: r.pick<FileKind[]>([['motor'], ['lock'], ['light', 'motor']]), bridge: dark ? ['light', 'air', 'guest'] : ['air'],
    },
  };
}

function annaMerrill(r: Random): Plan {
  const at = places(r), guard = r.pick(['hold', 'galley']);
  return {
    units: [
      body(at([[9, 0], [12, 1], [7, 1]]), face(r), ['motor', 'eye']),
      standing(at([[21, 1], [23, 0], [18, 1]]), 0, ['motor', 'eye'], 'lampless'),
      standing(at([[13, 6], [14, 7], [10, 6]]), 0, ['motor', 'light', 'air']),
      standing(at([[21, 6], [19, 4], [22, 5]]), r.pick<Side>([0, 1]), ['motor', 'eye', 'air'], 'lampless'),
      standing(at([[29, 5], [28, 4], [30, 4]]), 0, ['light', 'eye', 'motor', 'air'], 'rigger'),
      living(at([[6, 3], [8, 4], [7, 4]]), 1, ['air']),
      body(at([[27, 3], [28, 5], [27, 4]]), face(r), ['light', 'air', 'motor']),
    ],
    rooms: {
      airlock: ['light', 'air'], gallery: ['air'], cabins: ['lock', 'air'], galley: guard === 'galley' ? ['guest', 'eye', 'air'] : ['eye', 'air'],
      service: ['air'], engine: r.pick<FileKind[]>([['motor', 'lock', 'light'], ['motor', 'motor', 'light']]),
      hold: guard === 'hold' ? ['guest', 'eye', 'air'] : ['air'], bridge: ['air'],
    },
    sun: { phase: r.int(5), cycle: 5, on: 3 },
  };
}

function tallow(r: Random): Plan {
  const at = places(r);
  return {
    units: [
      living([8, 6], 1, []), living([11, 6], 1, []), living([7, 7], 3, []),
      body(at([[7, 4], [7, 3], [6, 9]]), face(r), ['air', 'motor']),
      standing(at([[21, 6], [19, 6]]), 1, ['motor', 'light']),
      standing(at([[15, 3], [16, 3]]), 0, ['motor', 'eye'], 'lampless'),
      standing(at([[14, 4], [12, 4]]), 0, ['light', 'motor', 'air']),
      body(at([[25, 8], [26, 5], [25, 6]]), face(r), ['motor', 'air', 'light']),
      standing(at([[27, 6], [24, 8]]), 0, ['light', 'eye', 'motor', 'air'], 'rigger'),
      body(at([[11, 9], [13, 10]]), face(r), ['light', 'motor']),
    ],
    rooms: {
      airlock: ['light', 'air'], port: [], starboard: ['light'], theatre: ['light', 'motor'], ward: ['lock', 'air', 'light'],
      isolation: ['guest', 'eye'], plant: ['air', 'motor'], bridge: ['light'],
    },
    sun: { phase: r.int(6), cycle: 6, on: 3 },
  };
}

/** Threshold holds the people who were lost and the guests that were let in, then her own staff to make up the number. */
function threshold(r: Random, c: Campaign): Plan {
  const posts: Tile[] = r.shuffle<Tile>([[12, 6], [16, 5], [24, 6], [13, 1], [23, 2], [12, 9], [18, 8], [22, 9], [25, 8], [20, 6]]);
  const kits: FileKind[][] = r.shuffle<FileKind[]>([['light', 'motor'], ['motor', 'air', 'light'], ['light', 'eye'], ['motor', 'light'], ['air', 'light'], ['eye', 'motor', 'light']]);
  const lost = c.roster.filter((p) => p.status !== 'ready').map((p) => ({ name: p.name, id: p.id, ours: true }));
  const staff = MANIFESTS.threshold.map((h) => ({ name: h[0], id: undefined, ours: false }));
  const seen = new Set<string>(), all = [...lost, ...c.docked.map((name) => ({ name, id: undefined, ours: false })), ...staff]
    .filter((g) => !seen.has(g.name) && seen.add(g.name));
  const people = all.filter((g) => g.name.includes(','));
  const count = Math.min(8, Math.max(c.watch > 1 ? 6 : 4, 2 + lost.length + c.docked.length) + (c.watch > 1 ? 1 : 0));
  return {
    units: [
      { kind: 'standing', id: DESK_ID, name: '', at: [30, 6], face: 0, files: ['eye', 'light', 'guest'], look: 'crew', still: true },
      ...people.slice(0, count).map((g, i): Draft => ({
        ...standing(posts[i]!, 0, kits[i % kits.length]!, g.ours ? 'team' : 'crew'), name: g.name, ...(g.id ? { id: g.id } : {}), ...(g.ours ? { ours: true } : {}),
      })),
      { ...body([11, 2], 1, ['air', 'motor']), name: people[count]?.name ?? POOL.find((n) => !seen.has(n))! },
    ],
    rooms: {
      airlock: ['light', 'air'], spine: ['light', 'air'], quarantine: ['air', 'motor'], cabins: ['air', 'lock'], galley: ['light', 'air'], plant: ['eye', 'air'],
      office: ['lock', 'air'],
    },
  };
}

/** One more on their feet and one turn less, for every watch after the first. */
function harder(plan: Plan, deck: ShipId, r: Random, watch: number): void {
  const spare: Record<ShipId, Tile[]> = {
    kestrel: [[20, 4], [18, 5], [25, 5]], 'anna-merrill': [[19, 1], [10, 9], [16, 3]], tallow: [[20, 12], [9, 1], [18, 7]], threshold: [],
  };
  for (const at of r.shuffle(spare[deck]).slice(0, Math.min(watch - 1, 2))) plan.units.push(standing(at, face(r), r.pick<FileKind[]>([['light', 'motor'], ['air', 'light'], ['motor']])));
}

function manifest(ship: ShipId, c: Campaign, r: Random, count: number): Hand[] {
  const known: readonly Hand[] = c.watch === 1 ? MANIFESTS[ship] : [];
  const taken = new Set([...c.roster.map((p) => p.name), ...c.docked, ...known.map((h) => h[0]), ...c.log.flatMap((l) => [...l.dead, ...l.home])]);
  const rest = r.shuffle(POOL.filter((n) => !taken.has(n))).map((n): Hand => [n, r.pick(['deckhand', 'engineer', 'mate', 'loader', 'signals'])]);
  return [...known, ...rest].slice(0, count);
}

export const seedOf = (c: Campaign): number => mix(c.seed, c.watch, c.ship);
export const shipOf = (c: Campaign): ShipId => SHIPS[Math.min(c.ship, SHIPS.length - 1)]!;

export function setup(c: Campaign, team: readonly Pack[]): MissionSetup {
  const ship = shipOf(c), seed = seedOf(c), r = new Random(seed), deck = DECKS[ship];
  const plan = ship === 'kestrel' ? (c.watch === 1 ? kestrelFirst() : kestrel(r)) : ship === 'anna-merrill' ? annaMerrill(r) : ship === 'tallow' ? tallow(r) : threshold(r, c);
  if (c.watch > 1) harder(plan, ship, r, c.watch);
  const names = manifest(ship, c, r, plan.units.filter((u) => u.name === undefined).length);
  let n = 0;
  const units = plan.units.map(({ id, name, ...u }, i): UnitSpec => ({ id: id ?? `${ship}-${c.watch}-${i + 1}`, name: name ?? names[n++]![0], ...u }));
  return {
    deck, seed, clock: turnsAboard(ship, c.watch), rules: rulesFor(c), cageSlots: c.upgrades.includes('cage') ? 2 : 1,
    team: team.map((p, i) => ({ id: p.person, name: c.roster.find((q) => q.id === p.person)?.name ?? p.person, files: [...p.files], at: TEAM_AT[ship][i]!, face: 0 })),
    units, rooms: plan.rooms, sun: plan.sun ?? { phase: 0, cycle: 0, on: 0 },
  };
}

/** What someone on a manifest did for a living, for the desk's list. */
export function jobOf(name: string): string | null {
  return [...Object.values(MANIFESTS).flat() as Hand[]].find((h) => h[0] === name)?.[1] ?? null;
}
