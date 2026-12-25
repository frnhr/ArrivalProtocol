// The run around the battles: the map, settling up, repacking, patches, and a save that comes back as the same game.
import assert from 'node:assert/strict';
import { human, play, SKILLS } from '../src/sim/bots';
import { HULLS } from '../src/sim/files';
import { encounter, gateBeats, type NodeKind } from '../src/sim/encounters';
import { BASE_UNLOCKED, choices, COLS, LOOT, newRun, nextPatch, nodeById, openNode, people, rearrange, sendAhead, settle, STARTS, UNLOCKABLE, type Run } from '../src/sim/run';
import { cloneState, has, isWhite } from '../src/sim/step';
import type { FileKind, State } from '../src/sim/types';
import { invariants, runTests, test } from './kit';
import { playRun } from './playrun';

const allFiles = (run: Run): string => run.fleet.flatMap((f) => f.files).sort().join(',');
/** A battle won the short way: the state as it opened, jumped out of. */
const won = (s: State, edit: (s: State) => void = () => {}): State => { const e = cloneState(s); edit(e); e.over = 'jumped'; return e; };

test('every map: all nodes reachable, every road ends at Arrival, one boss per region', () => {
  for (let i = 0; i < 200; i++) {
    const run = newRun(`map-${i}`, '1.0');
    const reached = new Set(choices(run).map((n) => n.id));
    for (const id of reached) for (const t of nodeById(run, id).next) reached.add(t);
    assert.equal(reached.size, run.nodes.length, `map-${i}: every system can be visited`);
    for (const n of run.nodes) {
      assert.equal(run.nodes[n.id], n);
      assert.equal(new Set(n.next).size, n.next.length, 'no doubled road');
      if (n.col === COLS - 1) assert.equal(n.spec.kind, 'entry');
      else { assert.ok(n.next.length > 0, 'no dead end'); assert.ok(n.next.every((t) => nodeById(run, t).col === n.col + 1)); }
    }
    assert.deepEqual(run.nodes.filter((n) => n.spec.boss).map((n) => n.spec.boss), ['carrier', 'foundry', 'server']);
  }
});
test('the same seed text is the same run', () => {
  assert.equal(JSON.stringify(newRun('abc', '1.0')), JSON.stringify(newRun('abc', '1.0')));
  assert.notEqual(JSON.stringify(newRun('abc', '1.0').nodes), JSON.stringify(newRun('abd', '1.0').nodes));
});
test('every kind of system opens as a sound battle at every level', () => {
  for (const kind of ['fight', 'swarm', 'low', 'flare', 'derelict', 'boss', 'entry'] as NodeKind[]) {
    for (let i = 0; i < 27; i++) {
      const level = 1 + (i % 9);
      const spec = { kind, level, seed: i * 97, overrun: i % 2 === 0, ...(kind === 'boss' ? { boss: (['carrier', 'foundry', 'server'] as const)[level % 3]! } : {}) };
      const s = encounter(spec, [{ hull: 'tug', name: 'TUG', files: ['plate', 'plate', 'gun', 'you'], crew: 0 }], ['cases', 'gravity'], LOOT, 1);
      invariants(s);
      assert.equal(s.tick, 0);
      assert.equal(s.gateAt, gateBeats(spec) * 10);
      for (const a of s.bodies) for (const b of s.bodies) {
        if (a.id < b.id) assert.ok(Math.hypot(a.x - b.x, a.z - b.z) > (HULLS[a.hull].r + HULLS[b.hull].r) * 0.8, `${kind} ${level}: ${a.name} sits in ${b.name}`);
      }
    }
  }
});
test('opening a boss twice with patches does not change the boss', () => {
  const open = (): string => JSON.stringify(encounter({ kind: 'boss', boss: 'foundry', level: 6, seed: 3 }, [{ hull: 'tug', name: 'T', files: ['you'], crew: 0 }], ['cases']));
  assert.equal(open(), open());
});
test('a battle keeps the rules it opened with, whatever is patched later', () => {
  const run = newRun('patched', '1.0');
  const s = openNode(run, choices(run)[0]!);
  run.patches.push('fasttrace');
  assert.deepEqual(s.mods.patches, []);
});
test('settle: your ship, two followers, the rest goes ahead; nobody is lost', () => {
  const run = newRun('settle', '1.0');
  const node = choices(run)[0]!;
  const s = won(openNode(run, node), (e) => {
    e.bodies = e.bodies.filter((b) => b.id === e.youBody);
    [90, 120, 160, 200].forEach((crew, i) => e.bodies.push({ ...e.bodies[0]!, id: 900 + i, hull: 'lancer', name: `L${i}`, slots: 5, crew, freed: true, files: (i === 3 ? ['gun', 'gun', 'plate'] : ['plate']).map((kind, k) => ({ id: 950 + i * 9 + k, kind: kind as FileKind, t: 0, n: 0 })) }));
    e.bodies.push({ ...e.bodies[1]!, id: 990, freed: false, crew: 500, files: [{ id: 991, kind: 'update', t: 0, n: 0 }] });
  });
  const out = settle(run, node, s);
  assert.equal(run.fleet.length, 3);
  assert.equal(run.fleet[1]!.name, 'L3', 'the best armed follows');
  assert.equal(people(run), 570);
  assert.equal(out.gained, 570);
  assert.equal(out.freed.filter((f) => f.follows).length, 2);
  assert.equal(run.at, node.id);
  assert.equal(run.battles, 1);
  assert.throws(() => settle(run, node, { ...s, over: 'dead' }));
});
test('the bar: a system costs six, a derelict four, and only beats past the gate\'s own time cost more', () => {
  const bar = (tick: number, gateAt: number): number => {
    const run = newRun('bar', '1.0');
    const node = choices(run)[0]!;
    const s = won(openNode(run, node), (e) => { e.tick = tick; e.gateAt = gateAt; });
    settle(run, node, s);
    return run.install - 1;
  };
  const gate = 190;                                      // level 1
  assert.equal(bar(100, 60), 6, 'cleared early, looted a while: free');
  assert.equal(bar(gate, gate), 6);
  assert.equal(bar(gate + 50, gate), 11);
});
test('rearrange and sendAhead lose no file and no person', () => {
  const run = newRun('repack', '1.0');
  run.fleet.push({ hull: 'barge', name: 'B', files: ['launcher', 'gun'], crew: 160 }, { hull: 'needle', name: 'N', files: ['plate', 'plate', 'plate', 'plate'], crew: 60 });
  const files = allFiles(run), folk = people(run);
  assert.ok(rearrange(run, { ship: 1, index: 0 }, { ship: 0, index: 2 }));
  assert.equal(run.fleet[0]!.files.join(), 'plate,plate,launcher,engine,you');
  assert.ok(!rearrange(run, { ship: 0, index: 0 }, { ship: 2, index: 0 }), 'the needle is full');
  assert.ok(!rearrange(run, { ship: 0, index: 9 }, { ship: 1, index: 0 }));
  assert.ok(rearrange(run, { ship: 0, index: 4 }, { ship: 1, index: 9 }));
  assert.equal(run.fleet[0]!.name, 'B', 'the ship you are in comes first');
  assert.equal(allFiles(run), files);
  assert.equal(people(run), folk);
  assert.ok(!sendAhead(run, 0), 'not the ship you are in');
  assert.ok(sendAhead(run, run.fleet.findIndex((f) => f.name === 'N')));
  assert.equal(run.fleet.length, 2);
  assert.equal(people(run), folk);
  run.fleet[0]!.files.unshift('update');
  assert.ok(!rearrange(run, { ship: 0, index: 0 }, { ship: 1, index: 0 }), 'an update is not cargo');
  assert.ok(rearrange(run, { ship: 0, index: 0 }, { ship: 0, index: 1 }));
});
test('patches come at 25, 50 and 75 and answer the favourite trick', () => {
  const run = newRun('patch', '1.0');
  run.combos = { return: 1, eviction: 9, chain: 3 };
  assert.equal(nextPatch(run), null);
  run.install = 25;
  assert.equal(nextPatch(run), 'fasttrace');
  run.patches.push('fasttrace');
  assert.equal(nextPatch(run), null);
  run.install = 76;
  assert.equal(nextPatch(run), 'dampers');
});
test('a run saved as JSON and loaded opens the same battle and plays the same', () => {
  const run = newRun('save', '1.0');
  for (let i = 0; i < 3; i++) {
    const node = choices(run)[0]!;
    const back = JSON.parse(JSON.stringify(run)) as Run;
    const s = openNode(run, node), t = openNode(back, choices(back)[0]!);
    assert.equal(JSON.stringify(t), JSON.stringify(s));
    const a = play(s, human(SKILLS.average, 7)), b = play(JSON.parse(JSON.stringify(t)) as State, human(SKILLS.average, 7));
    assert.equal(JSON.stringify(b.end), JSON.stringify(a.end));
    if (a.over === 'dead') return;
    settle(run, node, a.end);
  }
});
test('every start ship can play; loot and unlocks agree', () => {
  for (const st of STARTS) {
    assert.ok(st.files.length <= HULLS[st.hull].slots && st.files.includes('you'));
    const s = openNode(newRun('start', '1.0', BASE_UNLOCKED, st.id), choices(newRun('start', '1.0'))[0]!);
    invariants(s);
    assert.ok(s.bodies.some(isWhite));
  }
  assert.deepEqual([...BASE_UNLOCKED, ...UNLOCKABLE].sort(), LOOT.slice().sort());
});
test('whole runs end, and people only grow by rescue', () => {
  for (let i = 0; i < 4; i++) {
    const r = playRun(`whole-${i}`, SKILLS.average);
    assert.ok(r.run.done);
    assert.ok(r.systems <= COLS);
    for (const l of r.legs) assert.ok(l.report.end.over && (l.report.over === 'dead' || l.report.end.bodies.some((b) => has(b, 'you'))));
  }
});

runTests();
