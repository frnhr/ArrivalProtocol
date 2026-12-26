// Random play on every kind of board the director deals, and on boards no director would deal: whatever happens, a state
// stays a state, the same moves give the same battle, and a preview never lies.
import assert from 'node:assert/strict';
import { actions } from '../src/sim/bots';
import { FILES, HULLS } from '../src/sim/files';
import { encounter, LOOT, type NodeKind, type Ship } from '../src/sim/encounters';
import { preview } from '../src/sim/preview';
import { makeRng, type Rng } from '../src/sim/rng';
import { canUndo, check, cloneState, newState, resolve, start, tick, undoTo } from '../src/sim/step';
import type { Action, BodySeed, FileKind, HullKind, PatchId, State } from '../src/sim/types';
import { invariants, runTests, saneEvents, test } from './kit';

const KINDS: NodeKind[] = ['fight', 'swarm', 'low', 'flare', 'derelict', 'boss', 'entry'];
const HULLS_OF: HullKind[] = ['tug', 'lancer', 'barge', 'needle', 'liner', 'warden', 'carrier', 'station'];
const PATCHES: PatchId[] = ['returns', 'cases', 'cabin', 'aimassist', 'dampers', 'fasttrace', 'gravity'];
const PARTS = (Object.keys(FILES) as FileKind[]).filter((k) => k !== 'you');

function randomBoard(rng: Rng, i: number): State {
  const hull = rng.pick(HULLS_OF);
  const pack = (n: number): FileKind[] => Array.from({ length: n }, () => rng.pick(PARTS));
  const mine = pack(rng.int(2, HULLS[hull].slots - 1));
  mine.splice(rng.int(0, mine.length), 0, 'you');
  const fleet: Ship[] = [{ hull, name: 'YOU', files: mine, crew: rng.int(0, 1) * 50 }];
  for (let k = rng.int(0, 2); k > 0; k--) fleet.push({ hull: 'barge', name: 'MATE', files: pack(rng.int(0, 5)), crew: 30 });
  const kind = KINDS[i % KINDS.length]!;
  return encounter({ kind, level: rng.int(1, 9), seed: rng.int(1, 1e9), overrun: rng.next() < 0.3, ...(kind === 'boss' ? { boss: rng.pick(['carrier', 'foundry', 'server'] as const) } : {}) },
    fleet, rng.shuffle(PATCHES).slice(0, rng.int(0, 3)), LOOT, 1);
}

/** Folders where everything has to do with everything else: chains of bombs, links that face links, hooks with updates. */
const THEMES: FileKind[][] = [
  PARTS, PARTS, ['bomb', 'plate'], ['launcher', 'clock', 'fan', 'update'], ['link', 'gun', 'update', 'shield'], ['mass', 'engine', 'bomb', 'update'],
  ['hook', 'clock', 'update', 'plate'], ['copy', 'zip', 'lock', 'bomb', 'undo'], ['forge', 'update', 'clock', 'shield'],
];
/** Any hull with any files anywhere, sometimes one inside another, sometimes thirty of them, in any weather. */
function hostileBoard(rng: Rng): State {
  const theme = rng.pick(THEMES);
  const pack = (n: number): FileKind[] => Array.from({ length: n }, () => (rng.next() < 0.8 ? rng.pick(theme) : rng.pick(PARTS)));
  const hulls = (Object.keys(HULLS) as HullKind[]).filter((h) => h !== 'loose');
  const hull = rng.pick(hulls.filter((h) => HULLS[h].ship));
  const mine = pack(rng.int(0, HULLS[hull].slots - 1));
  mine.splice(rng.int(0, mine.length), 0, 'you');
  const others: BodySeed[] = [];
  for (let k = rng.int(1, rng.next() < 0.1 ? 30 : 10); k > 0; k--) {
    const h = rng.pick(hulls), twin = others.length && rng.next() < 0.1 ? rng.pick(others) : null;
    others.push({
      hull: h, files: pack(rng.int(HULLS[h].ship ? 0 : 1, HULLS[h].slots)), x: twin ? twin.x : rng.int(-170, 170) / 10, z: twin ? twin.z : rng.int(-85, 85) / 10,
      crew: rng.int(0, 1) * 50, freed: rng.next() < 0.3, ...(rng.next() < 0.1 ? { ttl: rng.int(1, 9) } : {}),
    });
  }
  return newState({
    you: { hull, files: mine, x: rng.int(-17, 17), z: rng.int(-8, 8), crew: rng.int(0, 1) * 30 }, others, gate: rng.int(5, 60),
    mods: { lowOrbit: rng.next() < 0.2, patches: rng.shuffle(PATCHES).slice(0, rng.int(0, 7)) },
    flare: rng.next() < 0.2 ? { period: rng.int(1, 8) * 10, next: rng.int(1, 60), dx: 0.447, dz: -0.894 } : null,
    entry: rng.next() < 0.2 ? { next: 30, period: 40, min: 9, count: 0 } : null,
    waves: rng.next() < 0.4 ? [{ at: 50, bodies: others.slice(0, 2), eager: rng.next() < 0.5 }] : [],
  });
}

/** Mostly moves a person would think of, sometimes any legal nonsense. */
function randomAction(s: State, rng: Rng): Action {
  if (rng.next() < 0.6) return rng.pick(actions(s));
  for (let tries = 0; tries < 30; tries++) {
    const body = rng.pick(s.bodies), to = rng.pick(s.bodies), file = body.files.length ? rng.pick(body.files) : null;
    const spot = { x: rng.int(-20, 20), z: rng.int(-10, 10) };
    const a = rng.pick<Action | null>([
      file && { type: 'move', file: file.id, to: to.id, index: rng.int(-1, 9) }, file && { type: 'drop', file: file.id, ...spot },
      { type: 'aim', body: body.id, target: to.id }, { type: 'fly', ...spot },
      file && { type: 'rm', exe: file.id, file: rng.pick(s.bodies.flatMap((b) => b.files)).id }, file && { type: 'sleep', exe: file.id, body: to.id },
    ]);
    if (a && check(s, a).ok) return a;
  }
  return { type: 'wait', beats: rng.int(1, 3) };
}

test('300 random battles keep every promise', () => {
  const seen = new Set<string>();
  let ended = 0, previews = 0;
  for (let i = 0; i < 300; i++) {
    const rng = makeRng(4000 + i);
    const s = randomBoard(rng, i);
    const opening = cloneState(s);
    const log: Action[] = [];
    try {
      invariants(s);
      while (!s.over && s.tick < 600) {
        const a = randomAction(s, rng);
        log.push(a);
        const told = i % 4 === 0 ? preview(s, a) : null;
        assert.ok(start(s, a), 'a checked action starts');
        const cost = s.act ? s.act.total : 0;
        let ticks = 0;
        for (const e of s.events) seen.add(e.k);
        while (s.act) {
          const before = cloneState(s);
          s.events = [];
          tick(s);
          ticks++;
          assert.ok(ticks <= cost, 'an act ends when it said it would');
          invariants(s);
          saneEvents(s.events, before, s);
          for (const e of s.events) seen.add(e.k === 'combo' ? `combo:${e.id}` : e.k);
        }
        s.events = [];
        if (told) {
          previews++;
          assert.equal(JSON.stringify(told.end), JSON.stringify(s), 'the preview told the truth');
          assert.equal(told.dead && told.end.over === 'dead', s.over === 'dead');
        }
      }
      if (s.over) ended++;
      const again = log.reduce((q, a) => resolve(q, a), opening);
      again.events = [];
      assert.equal(JSON.stringify(again), JSON.stringify(s), 'the same moves give the same battle');
    } catch (e) {
      console.log(`  battle ${i}, tick ${s.tick}, move ${log.length}: ${JSON.stringify(log[log.length - 1])}`);
      throw e;
    }
  }
  console.log(`  ${ended} of 300 battles ended, ${previews} previews checked`);
  const missing = ['dig', 'lift', 'mount', 'refused', 'aim', 'shot', 'hit', 'burn', 'pop', 'bubble', 'boom', 'shatter', 'spawn', 'freed', 'infected', 'eaten', 'steal',
    'forged', 'redirect', 'hop', 'fall', 'trace', 'flare', 'scorch', 'gate', 'wave', 'dead', 'lit', 'sleep', 'lost'].filter((k) => !seen.has(k));
  assert.deepEqual(missing, [], 'random play visits every rule');
});

test('1000 hostile boards, and undo at any time', () => {
  let undone = 0, scooped = 0, lit = 0;
  for (let i = 0; i < 1000; i++) {
    const rng = makeRng(77000 + i);
    const s = hostileBoard(rng);
    const opening = cloneState(s);
    const log: Action[] = [];
    let last: State | null = null;
    try {
      invariants(s);
      while (!s.over && s.tick < 600 && log.length < 40) {
        const a = randomAction(s, rng);
        const told = i % 3 === 0 ? preview(s, a) : null;
        if (a.type !== 'wait') last = cloneState(s);
        log.push(a);
        assert.ok(start(s, a), 'a checked action starts');
        while (s.act) {
          const before = cloneState(s);
          s.events = [];
          tick(s);
          invariants(s);
          saneEvents(s.events, before, s);
          for (const e of s.events) { if (e.k === 'lit') lit++; if (e.k === 'steal' && e.scoop) scooped++; }
        }
        s.events = [];
        if (told) assert.equal(JSON.stringify(told.end), JSON.stringify(s), 'the preview told the truth');
        if (!s.over) {
          assert.ok(check(s, { type: 'wait', beats: 1 }).ok, 'you can always wait');
          if (s.tick >= s.gateAt) assert.ok(check(s, { type: 'jump' }).ok, 'a lit gate is open');
        }
        if (last && canUndo(last, s)) { invariants(undoTo(last, s)); undone++; }
      }
      const again = log.reduce((q, a) => resolve(q, a), opening);
      again.events = [];
      assert.equal(JSON.stringify(again), JSON.stringify(s), 'the same moves give the same battle');
    } catch (e) {
      console.log(`  hostile board ${i}, tick ${s.tick}, move ${log.length}: ${JSON.stringify(log[log.length - 1])}`);
      throw e;
    }
  }
  console.log(`  ${undone} undos, ${scooped} files scooped, ${lit} bombs lit`);
  assert.ok(undone > 20 && scooped > 20 && lit > 20, 'the hostile boards reach what they are for');
});

runTests();
