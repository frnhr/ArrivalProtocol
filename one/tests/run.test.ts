// The run around the battles: the map, settling up, repacking, patches, and a save that comes back as the same game.
import assert from 'node:assert/strict';
import { human, idle, play, SKILLS } from '../src/sim/bots';
import { BEAT, HULLS } from '../src/sim/files';
import { encounter, gateBeats, type NodeKind, type NodeSpec, type Ship } from '../src/sim/encounters';
import { BASE_UNLOCKED, BETA_NOTES, canSendAhead, choices, COLS, frontCol, installAfter, LOOT, newRun, nextPatch, nodeById, openNode, overrun, people, rearrange, sendAhead, settle, STARTS, UNLOCKABLE, type Run } from '../src/sim/run';
import { arrowIndex, cloneState, has, isWhite } from '../src/sim/step';
import type { Body, FileKind, State } from '../src/sim/types';
import { invariants, runTests, test } from './kit';
import { playRun } from './playrun';

const allFiles = (run: Run): string => run.fleet.flatMap((f) => f.files).sort().join(',');
/** A battle won the short way: the state as it opened, jumped out of. */
const won = (s: State, edit: (s: State) => void = () => {}): State => { const e = cloneState(s); edit(e); e.over = 'jumped'; return e; };

test('every map: all nodes reachable, every road ends at Arrival, one boss per region', () => {
  let forks = 0, ways = 0;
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
    // A map without choices is a corridor: most systems that are not before a boss offer a fork.
    const open = run.nodes.filter((n) => n.col < COLS - 1 && run.nodes.filter((t) => t.col === n.col + 1).length > 1);
    forks += open.filter((n) => n.next.length > 1).length; ways += open.length;
  }
  assert.ok(forks / ways > 0.6, `${forks} of ${ways} systems offer a choice`);
});
test('the same seed text is the same run', () => {
  assert.equal(JSON.stringify(newRun('abc', '1.0')), JSON.stringify(newRun('abc', '1.0')));
  assert.notEqual(JSON.stringify(newRun('abc', '1.0').nodes), JSON.stringify(newRun('abd', '1.0').nodes));
});
/** What you see of a hull: about twice as long as wide for a ship, nose to the side. */
const covers = (a: Body, b: Body): boolean => {
  const half = (h: Body): [number, number] => { const { r, ship } = HULLS[h.hull]; return ship ? [r * 1.6, r * 0.95] : [r, r]; };
  const [al, aw] = half(a), [bl, bw] = half(b);
  return Math.abs(a.x - b.x) < al + bl && Math.abs(a.z - b.z) < aw + bw;
};
const TUG: Ship = { hull: 'tug', name: 'TUG', files: ['plate', 'plate', 'gun', 'you'], crew: 0 };
test('every kind of system opens as a sound battle at every level: nobody sits in anybody', () => {
  const convoy: Ship[] = [TUG, { hull: 'liner', name: 'LINER', files: ['plate'], crew: 400 }, { hull: 'barge', name: 'BARGE', files: ['launcher'], crew: 160 }];
  for (const kind of ['fight', 'swarm', 'low', 'flare', 'derelict', 'boss', 'entry'] as NodeKind[]) {
    for (let i = 0; i < 54; i++) {
      const level = 1 + (i % 9);
      const spec: NodeSpec = { kind, level, seed: i * 97, overrun: i % 2 === 0, ...(i % 4 === 1 ? { fresh: 'fan' } : {}), ...(kind === 'boss' ? { boss: (['carrier', 'foundry', 'server'] as const)[level % 3]! } : {}) };
      const s = encounter(spec, i % 3 ? convoy : [TUG], ['cases', 'gravity'], LOOT, 1);
      invariants(s);
      assert.equal(s.tick, 0);
      assert.equal(s.gateAt, gateBeats(spec) * BEAT);
      for (const a of s.bodies) for (const b of s.bodies) if (a.id < b.id) assert.ok(!covers(a, b), `${kind} ${level} seed ${spec.seed}: ${a.name} (${a.x},${a.z}) sits in ${b.name} (${b.x},${b.z})`);
    }
  }
});
test('a level 1 fight: at most two white ships and one new kind of file; never three of a hull', () => {
  const known = new Set<FileKind>(['plate', 'gun', 'engine', 'bomb', 'clock', 'update', 'you']);
  for (let seed = 0; seed < 300; seed++) {
    const one = encounter({ kind: 'fight', level: 1, seed }, [TUG], [], BASE_UNLOCKED, 1);
    const white = one.bodies.filter(isWhite);
    assert.ok(white.length >= 1 && white.length <= 2, `seed ${seed}: ${white.length} white ships`);
    const news = new Set(one.bodies.flatMap((b) => b.files.map((f) => f.kind)).filter((k) => !known.has(k)));
    assert.ok(news.size <= 1, `seed ${seed}: ${[...news].join()}`);
    const any = encounter({ kind: (['fight', 'swarm', 'low', 'flare'] as const)[seed % 4]!, level: 2 + (seed % 8), seed }, [TUG], [], LOOT, 1);
    const hulls = any.bodies.filter((b) => isWhite(b) && b.hull !== 'drone').map((b) => b.hull);
    for (const h of hulls) assert.ok(hulls.filter((q) => q === h).length <= 2, `seed ${seed}: ${hulls.join()}`);
    assert.ok(any.waves.some((w) => w.eager), 'and there is a second act');
  }
});
test('repacking on the map never changes who waits there', () => {
  const run = newRun('scout', '1.0');
  for (let i = 0; i < 4; i++) {
    const node = choices(run)[0]!;
    const enemies = (): string => JSON.stringify(openNode(run, node).bodies.filter((b) => b.x > -5).map((b) => [b.hull, b.x, b.z, b.files.map((f) => f.kind)]));
    const before = enemies();
    const [mine] = run.fleet;
    const files = mine!.files;
    mine!.files = ['you'];
    run.fleet = [mine!];
    assert.equal(enemies(), before, 'a weak kit does not buy a weak enemy');
    mine!.files = files;
    const p = play(openNode(run, node), human(SKILLS.expert, 3 + i));
    if (p.over === 'dead') break;
    settle(run, node, p.end);
    assert.deepEqual(run.scouted, run.fleet);
    assert.notEqual(run.scouted[0]!.files, run.fleet[0]!.files, 'a copy, not the same list');
  }
});
test('the file you just unlocked waits in a WRECK in the first ordinary battle, marked, and once', () => {
  for (let i = 0; i < 40; i++) {
    const run = newRun(`fresh-${i}`, '1.0', { unlocked: [...BASE_UNLOCKED, 'fan'], fresh: 'fan' });
    const node = choices(run)[0]!, s = openNode(run, node);
    const marked = s.bodies.filter((b) => b.files.some((f) => f.fresh));
    if (node.spec.kind === 'derelict') { assert.equal(marked.length, 0); continue; }
    assert.equal(marked.length, 1);
    assert.equal(marked[0]!.name, 'WRECK');
    assert.ok(marked[0]!.files.some((f) => f.fresh && f.kind === 'fan'));
    settle(run, node, won(s));
    assert.equal(run.fresh, null);
    assert.ok(!openNode(run, choices(run)[0]!).bodies.some((b) => b.files.some((f) => f.fresh)));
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
test('the bar: a percent for every two and a half beats, in any battle, the same live as when you settle', () => {
  const run = newRun('bar', '1.0');
  assert.equal(installAfter(run, 0), run.install);
  assert.equal(installAfter(run, 25), run.install + 1);
  assert.equal(installAfter(run, 18 * BEAT), run.install + 7);
  assert.equal(installAfter(newRun('bar', '1.0', { beta: 3 }), 20 * BEAT), 1 + 10, 'a quarter faster');
  assert.equal(installAfter({ ...run, install: 97 }, 300), 100, 'full is full');
  const node = choices(run)[0]!, live = installAfter(run, 173);
  const out = settle(run, node, won(openNode(run, node), (e) => { e.tick = 173; }));
  assert.equal(run.install, live);
  assert.equal(out.install, live);
});
test('a clean run stays ahead of the white front, a slow one does not, and at 100% it is everywhere', () => {
  const run = newRun('front', '1.0');
  const last = run.nodes.find((n) => n.spec.kind === 'entry')!;
  for (let col = 0; col < COLS; col++) {
    const at = (beats: number): Run => ({ ...run, install: Math.min(100, 1 + Math.round((col * beats) / 2.5)) });
    assert.ok(frontCol(at(17.5)) < col, `column ${col}: the usual 17.5 beats a battle keep you ahead`);
    if (col >= 3 && col < COLS - 1) assert.ok(frontCol(at(26)) >= col, `column ${col}: 26 beats a battle do not`);
  }
  run.install = 99;
  assert.ok(!overrun(run, last));
  run.install = 100;
  assert.ok(run.nodes.every((n) => overrun(run, n)));
  const s = openNode(run, last);
  assert.equal(s.trace, s.traceMax / 2, 'half the trace is burnt before you arrive');
  assert.ok(s.bodies.some((b) => isWhite(b) && b.hull !== 'drone'), 'and somebody is there to run it');
  const other = openNode(run, choices(run)[0]!);
  assert.equal(other.trace, other.traceMax / 2);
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
test('before the way down nobody can be sent ahead: who comes home is what it is about', () => {
  const run = newRun('last', '1.0'), mate = (): Ship => ({ hull: 'barge', name: 'B', files: ['plate'], crew: 160 });
  run.fleet.push(mate(), mate());
  run.at = run.nodes.find((n) => n.spec.boss === 'foundry')!.id;
  assert.ok(canSendAhead(run) && sendAhead(run, 2));
  run.at = run.nodes.find((n) => n.spec.boss === 'server')!.id;
  assert.ok(!canSendAhead(run) && !sendAhead(run, 1));
  assert.equal(run.fleet.length, 2);
});
test('a derelict is a landmark: at most one to a region, none in the last', () => {
  let found = 0;
  for (let i = 0; i < 200; i++) {
    const regions = newRun(`rest-${i}`, '1.0').nodes.filter((n) => n.spec.kind === 'derelict').map((n) => Math.floor(n.col / 4));
    assert.equal(new Set(regions).size, regions.length);
    assert.ok(regions.every((r) => r < 2));
    found += regions.length;
  }
  assert.ok(found > 200, `${found} on 200 maps`);
});
test('back from backup the first region climbs at once; a daily is the same map whoever plays it', () => {
  const levels = (r: Run): number[] => Array.from({ length: COLS }, (_, col) => r.nodes.find((n) => n.col === col)!.spec.level);
  const first = levels(newRun('x', '1.0')), again = levels(newRun('x', '1.4'));
  assert.ok(again.every((l, i) => l >= first[i]!) && again.join() !== first.join());
  for (const l of [first, again]) assert.ok(l.every((q, i) => i === 0 || q >= l[i - 1]!), l.join());
  assert.deepEqual(newRun('daily', '1.0', { daily: '2026-12-26' }).nodes, newRun('daily', '1.7', { daily: '2026-12-26' }).nodes);
});
test('patches come at 25, 45 and 65, answer the favourite trick, may come in pairs, and never on the way down', () => {
  const run = newRun('patch', '1.0');
  run.combos = { return: 1, eviction: 9, chain: 3 };
  assert.equal(nextPatch(run), null);
  run.install = 25;
  assert.equal(nextPatch(run), 'fasttrace');
  run.patches.push('fasttrace');
  assert.equal(nextPatch(run), null);
  run.install = 46;
  assert.equal(nextPatch(run), 'dampers');
  // A long battle crosses two marks at once.
  const slow = newRun('patch', '1.0'), node = choices(slow)[0]!;
  slow.install = 24;
  const out = settle(slow, node, won(openNode(slow, node), (e) => { e.tick = 60 * BEAT; }));
  assert.equal(out.patches.length, 2);
  assert.deepEqual(slow.patches, out.patches);
  assert.equal(new Set(out.patches).size, 2);
  const late = newRun('patch', '1.0'), arrival = late.nodes.find((n) => n.spec.kind === 'entry')!;
  late.install = 70;
  assert.deepEqual(settle(late, arrival, won(openNode(late, arrival))).patches, []);
});
test('a boss you save always follows you, with a machine its crew built in', () => {
  for (const [boss, files] of [['carrier', 'clock,launcher'], ['foundry', 'clock,forge'], ['server', 'clock,engine']] as const) {
    const run = newRun('gift', '1.0'), node = run.nodes.find((n) => n.spec.boss === boss)!;
    const free = (left: FileKind[]) => (e: State): void => {
      const b = e.bodies.find((q) => q.hull === boss)!;
      b.freed = true;
      b.files = left.map((kind, k) => ({ id: 800 + k, kind, t: 0, n: 0 }));
      for (let i = 0; i < 3; i++) e.bodies.push({ ...b, id: 900 + i, hull: 'lancer', name: `L${i}`, slots: 5, files: ['gun', 'gun', 'gun'].map((kind, k) => ({ id: 910 + i * 9 + k, kind: kind as FileKind, t: 0, n: 0 })) });
    };
    const out = settle(run, node, won(openNode(run, node), free(['plate'])));
    const ship = run.fleet.find((f) => f.hull === boss)!;
    assert.ok(ship, 'however well armed the others are');
    assert.equal(ship.files.join(), `${files},plate`);
    assert.deepEqual(out.gift, { ship: ship.name, files: files.split(',') });
    // No room, no gift; and an ordinary system gives none.
    const full = newRun('gift', '1.0');
    const none = settle(full, node, won(openNode(full, node), free(Array.from({ length: HULLS[boss].slots }, () => 'plate' as const))));
    assert.equal(none.gift, null);
    assert.equal(full.fleet.find((f) => f.hull === boss)!.files.length, HULLS[boss].slots);
  }
  const run = newRun('gift', '1.0'), node = choices(run)[0]!;
  assert.equal(settle(run, node, won(openNode(run, node))).gift, null);
});
test('the dead are counted over the run', () => {
  const run = newRun('lost', '1.0');
  for (const lost of [90, 250]) { const node = choices(run)[0]!; assert.equal(settle(run, node, won(openNode(run, node), (e) => { e.lost = lost; })).lost, lost); }
  assert.equal(run.lost, 340);
});
test('each beta step does what its note says, in at most ten words', () => {
  assert.equal(BETA_NOTES.length, 3);
  for (const b of BETA_NOTES) assert.ok(b.note.split(' ').length <= 10, b.note);
  const at = (beta: number): Run => newRun('beta', '1.0', { beta });
  const levels = (r: Run): number[] => r.nodes.filter((n) => n.spec.kind === 'fight').map((n) => n.spec.level);
  assert.deepEqual([0, 1, 2, 3].map((b) => at(b).patches.length), [0, 1, 1, 1]);
  assert.ok(levels(at(1)).every((l, i) => l >= levels(at(0))[i]!) && levels(at(1)).join() !== levels(at(0)).join());
  assert.ok(levels(at(2)).every((l, i) => l >= levels(at(1))[i]!) && levels(at(2)).join() !== levels(at(1)).join());
  assert.ok(installAfter(at(3), 200) > installAfter(at(2), 200));
});
test('on the way down nobody survives by waiting, whatever the kit', () => {
  const server = (files: FileKind[]): Ship => ({ hull: 'server', name: 'S', files: [...files, 'you'], crew: 0 });
  const kits: Ship[] = [
    { ...TUG, files: ['engine', 'you'] },
    server(['plate', 'plate', 'plate', 'plate', 'plate', 'plate', 'plate', 'plate', 'clock', 'forge']),
    server(['clock', 'forge', 'plate', 'plate', 'plate', 'plate', 'clock', 'forge', 'plate', 'plate']),
    { hull: 'carrier', name: 'C', files: ['plate', 'plate', 'shield', 'clock', 'forge', 'plate', 'plate', 'engine', 'you'], crew: 0 },
    { hull: 'server', name: 'S', files: ['clock', 'shield', 'clock', 'forge', 'plate', 'plate', 'plate', 'plate', 'plate', 'forge', 'you'], crew: 0 }];
  for (const kit of kits) for (let seed = 0; seed < 3; seed++) assert.equal(play(encounter({ kind: 'entry', level: 9, seed }, [kit], []), idle).over, 'dead', kit.files.join());
});
test('nothing opens or falls past where your convoy waits or your folder hangs, on the way down least of all', () => {
  // The dock at the lower left hides x < -10, z > 4 at every window size; the berths are where followers wait.
  const convoy: Ship[] = [TUG, { hull: 'liner', name: 'A', files: [], crew: 0 }, { hull: 'liner', name: 'B', files: [], crew: 0 }];
  for (const kind of ['fight', 'swarm', 'low', 'flare', 'entry'] as NodeKind[]) for (let seed = 0; seed < 40; seed++) {
    const s = encounter({ kind, level: 8, seed }, convoy, [], LOOT, 1);
    const [, a, b] = s.bodies as [Body, Body, Body];
    for (const o of [...s.bodies.slice(3), ...s.waves.flatMap((w) => w.bodies)]) assert.ok(!(o.x < -10 && o.z > 4), `${kind} ${seed}: ${o.hull} at ${o.x},${o.z}`);
    if (kind === 'entry') for (const o of s.waves.flatMap((w) => w.bodies)) for (const f of [a, b]) assert.ok(!covers(f, { ...f, hull: o.hull, x: o.x, z: o.z }), `rubble at ${o.x},${o.z} in ${f.name}`);
  }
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
    const s = openNode(newRun('start', '1.0', { start: st.id }), choices(newRun('start', '1.0'))[0]!);
    invariants(s);
    assert.ok(s.bodies.some(isWhite));
    // Without an engine or a gun of your own there is always one to be had.
    if (arrowIndex(s.bodies[0]!) < 0 || !st.files.includes('engine')) assert.ok(s.bodies.slice(1).some((b) => arrowIndex(b) >= 0));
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
