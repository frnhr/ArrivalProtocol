// A small board for one rule at a time. Capital letters are rooms; `#` and `=` in a map stand for a tall and a low prop.
import assert from 'node:assert/strict';
import { apply, createMission, RULES } from '../src/sim';
import type { Action, Deck, Event, FileKind, MissionSetup, PropDef, RoomDef, Rules, Side, State, Tile, Unit, UnitSpec } from '../src/sim';

type U = Partial<Omit<UnitSpec, 'at' | 'files'>> & { at: Tile; files: string };
export interface Board {
  map: string[];
  doors?: [Tile, Tile][];
  team: { at: Tile; files: string; id?: string }[];
  units?: U[];
  rooms?: Record<string, string>;
  rules?: Partial<Rules>;
  clock?: number;
  windows?: { at: Tile; side: Side }[];
  sun?: { phase: number; cycle: number; on: number };
  helm?: Tile;
  seed?: number;
  cage?: number;
}
const KIND: Record<string, FileKind> = { l: 'light', a: 'air', m: 'motor', e: 'eye', k: 'lock', g: 'guest' };
export const files = (s: string): FileKind[] => [...s].map((c) => { const k = KIND[c]; if (!k) throw new Error(`no file "${c}"`); return k; });
export const short = (u: { files: { kind: FileKind }[] }): string => u.files.map((f) => Object.keys(KIND).find((k) => KIND[k] === f.kind)).join('');

export function board(b: Board): State {
  const props: PropDef[] = [];
  const map = b.map.map((row, y) => [...row].map((c, x) => {
    if (c !== '#' && c !== '=') return c;
    props.push({ kind: 'rack', at: [x, y], turn: 0, blocks: c === '#' ? 'all' : 'walk' });
    return row[x - 1]!;
  }).join(''));
  const keys = [...new Set(map.join('').replace(/ /g, ''))];
  const rooms: RoomDef[] = keys.map((key) => ({ key, id: key, name: `ROOM ${key}`, kind: key === 'A' ? 'airlock' : key === 'Z' ? 'bridge' : 'hold' }));
  const deck: Deck = {
    id: 'test', ship: 'TEST', map, rooms, props, windows: b.windows ?? [],
    doors: (b.doors ?? []).map(([a, c], i) => ({ id: `d${i}`, a, b: c })),
    helm: b.helm ?? [0, 0],
  };
  const setup: MissionSetup = {
    deck, seed: b.seed ?? 1, clock: b.clock ?? 20, rules: { ...RULES, ...b.rules }, cageSlots: b.cage ?? 1,
    team: b.team.map((p, i) => ({ id: p.id ?? `p${i}`, name: `PERSON ${i}`, files: files(p.files), at: p.at, face: 0 })),
    units: (b.units ?? []).map((u, i) => ({ id: u.id ?? `u${i}`, name: u.name ?? `CREW ${i}`, kind: u.kind ?? (u.files.includes('g') ? 'standing' : 'body'), at: u.at, face: 0, look: 'crew', files: files(u.files) })),
    rooms: Object.fromEntries(Object.entries(b.rooms ?? {}).map(([k, v]) => [k, files(v)])),
    sun: b.sun ?? { phase: 0, cycle: 0, on: 0 },
  };
  return createMission(setup);
}
export const get = (s: State, id: string): Unit => s.units.find((u) => u.id === id)!;
export const room = (s: State, id: string) => s.rooms.find((r) => r.id === id)!;
export const file = (o: { files: { id: number; kind: FileKind }[] }, k: string): number => o.files.find((f) => f.kind === KIND[k])!.id;

export class Play {
  events: Event[] = [];
  constructor(public s: State) {}
  do(a: Action): this { const r = apply(this.s, a); this.s = r.state; this.events = r.events; return this; }
  end(n = 1): this { for (let i = 0; i < n; i++) this.do({ t: 'end' }); return this; }
  u(id: string): Unit { return get(this.s, id); }
  has(t: Event['t']): boolean { return this.events.some((e) => e.t === t); }
  of<T extends Event['t']>(t: T): Extract<Event, { t: T }>[] { return this.events.filter((e): e is Extract<Event, { t: T }> => e.t === t); }
}

const tests: [string, () => void][] = [];
export const test = (name: string, run: () => void): void => { tests.push([name, run]); };
export function runTests(): void {
  let bad = 0;
  for (const [name, run] of tests) {
    try { run(); } catch (e) { bad++; console.log(`  FAIL ${name}\n    ${(e as Error).stack?.split('\n').slice(0, 6).join('\n    ')}`); }
  }
  console.log(`  ${tests.length - bad} of ${tests.length} passed`);
  assert.equal(bad, 0);
}
