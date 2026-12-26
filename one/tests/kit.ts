// Small helpers for the tests: hand-built boards, driving a state, and what must be true of every state.
import assert from 'node:assert/strict';
import { FILES, HULLS } from '../src/sim/files';
import { bodyById, isShip, isWhite, newState, start, tick } from '../src/sim/step';
import type { Action, Body, BodySeed, ComboId, Event, FileKind, State } from '../src/sim/types';

const cases: { name: string; fn: () => void }[] = [];
export const test = (name: string, fn: () => void): void => { cases.push({ name, fn }); };
export function runTests(): void {
  let bad = 0;
  for (const c of cases) {
    try { c.fn(); } catch (e) { bad++; console.log(`  x ${c.name}\n${(e as Error).stack?.split('\n').slice(0, 9).join('\n')}`); }
  }
  console.log(`  ${cases.length - bad}/${cases.length} passed`);
  if (bad) process.exitCode = 1;
}

type Seed = Partial<BodySeed> & { files: FileKind[] };
/** Your tug at (-10, 0); others where they are put. The gate is far away unless asked for. */
export function board(you: FileKind[] | Seed, others: Seed[] = [], opts: Partial<Parameters<typeof newState>[0]> = {}): State {
  const seed = (s: Seed, at: Partial<BodySeed>): BodySeed => ({ hull: 'tug', x: 0, z: 0, ...at, ...s });
  return newState({ gate: 99, ...opts, you: seed(Array.isArray(you) ? { files: you } : you, { x: -10 }), others: others.map((o) => seed(o, { hull: 'lancer', x: 6 })) });
}
/** A plain hostile gunship. */
export const gunship = (extra: Partial<BodySeed> = {}): Seed => ({ hull: 'lancer', files: ['gun', 'plate', 'update'], crew: 90, ...extra });

export const me = (s: State): Body => bodyById(s, s.youBody)!;
export const other = (s: State, n = 0): Body => s.bodies.filter((b) => b.id !== s.youBody)[n]!;
export const kinds = (b: Body): string => b.files.map((f) => f.kind).join(',');
export const fileOf = (b: Body, kind: FileKind, n = 0): number => {
  const f = b.files.filter((q) => q.kind === kind)[n];
  assert.ok(f, `${b.name} has a ${kind}`);
  return f.id;
};
export const only = <K extends Event['k']>(list: Event[], k: K): Extract<Event, { k: K }>[] => list.filter((e): e is Extract<Event, { k: K }> => e.k === k);
export const scored = (s: State, id: ComboId): number => s.combos.filter((c) => c === id).length;

/** Do it to the end; returns every event it made. The action must be legal. */
export function act(s: State, a: Action): Event[] {
  assert.ok(start(s, a), `refused: ${JSON.stringify(a)}`);
  const list = s.events; s.events = [];
  while (s.act) { tick(s); list.push(...s.events); s.events = []; }
  return list;
}
export function wait(s: State, beats: number): Event[] {
  const list: Event[] = [];
  for (let i = 0; i < beats && !s.over; i++) list.push(...act(s, { type: 'wait', beats: 1 }));
  return list;
}

/** What must hold after every single tick of any battle. */
export function invariants(s: State): void {
  const ids = new Set<number>(), names = new Set<string>();
  const id = (n: number): void => { assert.ok(!ids.has(n), `id ${n} used twice`); assert.ok(n < s.nextId, `id ${n} from the future`); ids.add(n); };
  let yous = 0;
  for (const b of s.bodies) {
    id(b.id);
    if (b.hull !== 'loose') { assert.ok(!names.has(b.name), `two bodies are called ${b.name}`); names.add(b.name); }   // a floating file is called what it is
    assert.ok(b.crew >= 0, `${b.name} has people or none`);
    assert.ok(b.files.length <= b.slots, `${b.name} holds ${b.files.length}/${b.slots}`);
    assert.ok(b.files.length > 0 || isShip(b), `an empty ${b.hull} is gone`);
    assert.ok(Number.isFinite(b.x) && Number.isFinite(b.z) && Math.abs(b.x) < 40 && Math.abs(b.z) < 40, `${b.name} is at ${b.x},${b.z}`);
    assert.ok(b.bubbleDown >= 0 && b.asleep >= 0 && b.bounce >= 0 && (b.ttl === null || b.ttl > 0), `${b.name} counters`);
    assert.notEqual(b.target, b.id, `${b.name} aims at itself`);
    if (b.id !== s.youBody) assert.ok(!(b.freed && isWhite(b)), `${b.name} is freed and white at once`);
    assert.ok(HULLS[b.hull], b.hull);
    for (const f of b.files) {
      id(f.id);
      assert.ok(FILES[f.kind] && Number.isFinite(f.t) && f.n >= 0, `file ${f.kind}`);
      if (f.kind === 'you') { yous++; assert.equal(b.id, s.youBody, 'youBody is where you are'); }
    }
  }
  if (s.act?.lifted) { id(s.act.lifted.id); if (s.act.lifted.kind === 'you') yous++; }
  if (s.over === 'dead') { assert.equal(yous, 0, 'dead: you are gone'); assert.ok(s.killer, 'something killed you'); }
  else { assert.equal(yous, 1, `one you, not ${yous}`); assert.ok(me(s), 'youBody exists'); }
  assert.ok(s.trace >= 0 && Number.isFinite(s.trace), 'trace');
}

/** Events may only speak of things that exist now, existed a tick ago, or were made this tick. */
export function saneEvents(list: Event[], before: State, after: State): void {
  const known = (n: number): boolean => n === -1 || n < after.nextId;
  const bodies = new Set([...before.bodies, ...after.bodies].map((b) => b.id));
  for (const e of list) if (e.k === 'spawn') bodies.add(e.body);
  let dead = 0, lost = 0;
  const gone = new Set<number>();
  for (const e of list) {
    if (e.k === 'dead') dead++;
    if (e.k === 'lost') { lost += e.crew; assert.ok(e.crew > 0 && !gone.has(e.body), 'a crew dies once'); gone.add(e.body); }
    if ('body' in e && e.k !== 'combo') assert.ok(bodies.has(e.body), `${e.k} speaks of body ${e.body}`);
    if ('file' in e) assert.ok(known(e.file), `${e.k} speaks of file ${e.file}`);
    if ('x' in e) assert.ok(Number.isFinite(e.x) && Number.isFinite(e.z), `${e.k} has a place`);
  }
  assert.ok(!list.some((e) => e.k === 'freed' && gone.has(e.body)), 'nobody is told of a rescue that ended in the same bang');
  assert.equal(after.lost - before.lost, lost, 'the lost are counted');
  assert.ok(dead <= 1, 'you die once');
  assert.equal(dead === 1, after.over === 'dead' && before.over !== 'dead', 'the dead event comes with the death');
}
