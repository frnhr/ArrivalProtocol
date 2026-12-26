// The rules in DESIGN.md, one small board at a time.
import assert from 'node:assert/strict';
import { BEAT, FILES, TUNE } from '../src/sim/files';
import { opener } from '../src/sim/encounters';
import { preview } from '../src/sim/preview';
import { newRun } from '../src/sim/run';
import { burnsLeft, bodyById, canUndo, check, cloneState, flareVictims, flyPoint, has, isWhite, start, tick, typeName, undoTo } from '../src/sim/step';
import type { Action, Body, FileKind, State } from '../src/sim/types';
import { act, board, fileOf, gunship, kinds, me, only, other, runTests, scored, test, wait } from './kit';

const beats = (s: State, a: Action): number => { const c = check(s, a); assert.ok(c.ok, c.ok ? '' : c.why); return (c.cost.dig + c.cost.left) / BEAT; };
const why = (s: State, a: Action): string => { const c = check(s, a); assert.ok(!c.ok, 'should be refused'); return c.why; };
const move = (file: number, to: number, index = 0): Action => ({ type: 'move', file, to, index });

// ---------------------------------------------------------------- 1. things do what their files do

test('a gun fires every period and burns one file; stolen, it fires no more', () => {
  const s = board(['plate', 'plate', 'plate', 'you'], [gunship()]);
  const gun = FILES.gun.period!;
  assert.equal(only(wait(s, gun - 1), 'shot').length, 0);
  assert.equal(only(wait(s, 1), 'shot').length, 1);
  assert.equal(kinds(me(s)), 'plate,plate,you');
  act(s, move(fileOf(other(s), 'gun'), s.youBody, 2));
  const mine = me(s).files.length;
  const after = only(wait(s, 12), 'shot');
  assert.ok(after.length > 0 && after.every((e) => e.from === s.youBody), 'only your new gun fires');
  assert.ok(me(s).files.length <= mine);
});
test('a file in the beam neither works nor burns', () => {
  const s = board(['you'], [gunship()]);
  wait(s, FILES.gun.period! - 1);
  start(s, move(fileOf(other(s), 'gun'), s.youBody, 0));
  assert.equal(other(s).files.length, 2);
  for (let i = 0; i < 15; i++) tick(s);
  assert.equal(s.over, null, 'the gun was in the beam when it was due');
});
test('rail goes through everything, a gun stops at the first', () => {
  const foes = (w: FileKind) => board(['plate', 'plate', 'plate', w, 'you'], [
    { hull: 'rock', files: ['plate', 'plate'], x: -4 }, { hull: 'lancer', files: ['plate', 'plate', 'update'], x: 6 }]);
  const g = foes('gun'); wait(g, 3);
  assert.deepEqual([kinds(other(g)), kinds(other(g, 1))], ['plate', 'plate,plate,update']);
  const r = foes('rail'); wait(r, 5);
  assert.deepEqual([kinds(other(r)), kinds(other(r, 1))], ['plate', 'plate,update']);
});
test('a launcher builds a missile that flies at the arrow, rams once and blows for two', () => {
  const s = board(['plate', 'plate', 'plate', 'plate', 'you'], [{ hull: 'barge', files: ['launcher', 'update'], x: 6 }]);
  const spawned = only(wait(s, 6), 'spawn');
  assert.equal(spawned.length, 1);
  const m = bodyById(s, spawned[0]!.body)!;
  assert.equal(kinds(m), 'bomb,engine');
  assert.equal(m.target, s.youBody);
  const boomed = only(wait(s, 8), 'boom');
  assert.ok(boomed.length >= 1);
  assert.equal(kinds(me(s)), 'plate,you');
});
test('a forge prints plates until the folder is full', () => {
  const s = board(['forge', 'you'], []);
  wait(s, 60);
  assert.equal(kinds(me(s)), 'plate,plate,plate,plate,forge,you');
});
test('mass pulls loose things, not ships that fly', () => {
  const s = board(['plate', 'you'], [{ hull: 'moon', files: ['plate', 'mass'], x: 0 }, { hull: 'rock', files: ['plate'], x: 7 }, gunship({ x: 0, z: 7 })]);
  const rock = other(s, 1), foe = other(s, 2), x = rock.x, z = foe.z;
  wait(s, 2);
  assert.ok(rock.x < x - 1.5);
  assert.equal(foe.z, z);
});
test('a rock that falls on a ship bounces off and falls again until it is gone', () => {
  const s = board(['plate', 'plate', 'you'], [{ hull: 'barge', files: ['plate', 'mass', 'plate', 'plate', 'plate', 'update'], x: 6 }, { hull: 'rock', files: ['plate', 'plate'], x: 11 }]);
  const list = wait(s, 20);
  assert.equal(only(list, 'hit').filter((e) => e.cause === 'ram').length, 4, 'two rams, both sides hit');
  assert.ok(!s.bodies.some((b) => b.hull === 'rock'));
});
test('a hook steals the top file and mounts it', () => {
  const s = board(['plate', 'engine', 'you'], [{ hull: 'needle', files: ['hook', 'update'], x: 6 }]);
  const list = wait(s, FILES.hook.period!);
  assert.equal(only(list, 'steal').length, 1);
  assert.equal(kinds(other(s)), 'plate,hook,update');
});

// ---------------------------------------------------------------- 2, 4. moving files

test('what a file costs: its size, plus one beat for each file on top, none aboard your own ship', () => {
  const s = board(['plate', 'gun', 'you'], [gunship()]);
  assert.equal(beats(s, move(fileOf(other(s), 'gun'), s.youBody)), FILES.gun.size);
  assert.equal(beats(s, move(fileOf(other(s), 'update'), s.youBody)), FILES.update.size + 2);
  assert.equal(beats(s, { type: 'drop', file: fileOf(me(s), 'gun'), x: 0, z: 3 }), FILES.gun.size);
  assert.equal(beats(s, move(fileOf(me(s), 'you'), s.youBody, 0)), 1);
});
test('a file keeps working until it is dug out', () => {
  const s = board(['plate', 'plate', 'plate', 'plate', 'you'], [{ files: ['plate', 'plate', 'plate', 'plate', 'gun'], hull: 'barge' }]);
  other(s).files.push({ id: s.nextId++, kind: 'update', t: 0, n: 0 });
  tick(s); wait(s, 1);                                   // its arrow is drawn on the first tick
  other(s).files[4]!.t = 30;
  const list = act(s, move(fileOf(other(s), 'gun'), s.youBody, 0));
  assert.equal(only(list, 'shot').length, 1, 'four beats of digging, one shot');
  assert.deepEqual(only(list, 'dig').length, 1);
});
test('on a white ship a file lands on top, on yours where you put it', () => {
  const s = board(['plate', 'bomb', 'you'], [gunship()]);
  act(s, move(fileOf(me(s), 'bomb'), other(s).id, 2));
  assert.equal(kinds(other(s)), 'bomb,gun,plate,update');
  act(s, move(fileOf(other(s), 'plate'), s.youBody, 1));
  assert.ok(kinds(me(s)).includes('you'));
});
test('dropped in space a file floats, still working, for twelve beats and then falls', () => {
  const s = board(['plate', 'gun', 'you'], [gunship({ files: ['plate', 'plate', 'plate', 'plate', 'update'] })]);
  act(s, { type: 'drop', file: fileOf(me(s), 'gun'), x: 0, z: 4 });
  const loose = other(s, 1);
  assert.equal(loose.hull, 'loose');
  act(s, { type: 'aim', body: loose.id, target: other(s).id });
  assert.ok(only(wait(s, 4), 'shot').some((e) => e.from === loose.id), 'a floating gun shoots');
  assert.equal(only(wait(s, 8), 'fall').length, 1);
});
test('a floating update is nobody: not white, not aimed, and the gate does not wait for it', () => {
  const s = board(['plate', 'plate', 'plate', 'gun', 'you'], [gunship()]);
  act(s, { type: 'drop', file: fileOf(other(s), 'update'), x: 6, z: 6 });
  const loose = s.bodies.find((b) => b.hull === 'loose')!;
  assert.equal(isWhite(loose), false);
  assert.equal(loose.target, null);
  assert.ok(s.tick >= s.gateAt, 'nothing white is left');
});
test('refusals', () => {
  const s = board(['plate', 'plate', 'plate', 'gun', 'plate', 'you'], [gunship(), { hull: 'rock', files: ['bomb'], x: 0, z: 5 }]);
  assert.equal(why(s, move(fileOf(other(s), 'gun'), s.youBody)), 'full');
  assert.equal(why(s, move(fileOf(me(s), 'you'), other(s, 1).id)), 'you-need-a-ship');
  assert.equal(why(s, { type: 'drop', file: fileOf(me(s), 'you'), x: 0, z: 0 }), 'you-need-a-ship');
  assert.equal(why(s, move(fileOf(other(s), 'plate'), other(s).id)), 'not-yours');
  assert.equal(why(s, { type: 'fly', x: 0, z: 0 }), 'no-engine');
  assert.equal(why(s, { type: 'aim', body: other(s, 1).id, target: s.youBody }), 'no-arrow');
  assert.equal(why(s, { type: 'jump' }), 'gate-dark');
  assert.equal(why(s, move(9999, s.youBody)), 'gone');
  start(s, { type: 'wait', beats: 1 });
  assert.equal(why(s, { type: 'wait', beats: 1 }), 'busy');
});

// ---------------------------------------------------------------- 3. time

test('the world stands still unless something is in progress', () => {
  const s = board(['you'], [gunship()]);
  const before = JSON.stringify(s);
  for (let i = 0; i < 100; i++) tick(s);
  assert.equal(JSON.stringify(s), before);
});

// ---------------------------------------------------------------- 5. hits

test('a hit burns the top file; an empty ship shatters; you burn, you die', () => {
  const s = board(['plate', 'you'], [gunship()]);
  const list = wait(s, 9);
  assert.deepEqual(only(list, 'burn').map((e) => e.kind), ['plate', 'you']);
  assert.equal(s.over, 'dead');
  assert.equal(only(list, 'dead').length, 1);
  assert.equal(start(s, { type: 'wait', beats: 1 }), false);
  assert.equal(why(s, { type: 'jump' }), 'over');

  const t = board(['plate', 'plate', 'gun', 'you'], [{ files: ['update'], crew: 50 }]);
  wait(t, 3);
  assert.equal(other(t).freed, true, 'its update burned: the people have it back, though it is empty');
  assert.equal(only(wait(t, 6), 'shot').length, 0, 'your gun lets go of a rescued ship');
  act(t, { type: 'aim', body: t.youBody, target: other(t).id });
  wait(t, 3);
  assert.equal(t.bodies.length, 1, 'hit again, it shatters');
});
test('a bomb burns for two hits on everything near, its own ship included', () => {
  const s = board(['plate', 'gun', 'you'], [{ files: ['bomb', 'plate', 'plate', 'plate', 'update'] }, gunship({ files: ['plate', 'plate', 'plate', 'update'], z: 4 })]);
  wait(s, 3);
  assert.deepEqual([kinds(other(s)), kinds(other(s, 1))], ['plate,update', 'plate,update']);
});

// ---------------------------------------------------------------- 6. arrows

test('a re-aim is borrowed for one shot; crossfire counts', () => {
  const s = board(['plate', 'plate', 'you'], [gunship(), gunship({ files: ['plate', 'plate', 'plate', 'update'], x: 8, z: 6 })]);
  act(s, { type: 'aim', body: other(s).id, target: other(s, 1).id });
  const list = wait(s, 3);
  assert.equal(kinds(other(s, 1)), 'plate,plate,update');
  assert.equal(scored(s, 'crossfire'), 1);
  assert.equal(other(s).target, s.youBody);
  assert.ok(only(list, 'aim').some((e) => e.by === 'update'));
});
test('re-aiming digs to the topmost weapon', () => {
  const s = board(['you'], [gunship({ files: ['plate', 'plate', 'gun', 'update'] }), gunship({ z: 6 })]);
  assert.equal(beats(s, { type: 'aim', body: other(s).id, target: other(s, 1).id }), 3);
});
test('arrows on you follow you when you hop; the ship you leave stays behind', () => {
  const s = board({ files: ['plate', 'gun', 'you'], crew: 40 }, [gunship({ files: ['plate', 'plate', 'plate', 'gun', 'update'] }), { hull: 'tug', files: ['plate'], x: -8, z: 5 }]);
  const old = s.youBody, wreck = other(s, 1);
  const list = act(s, move(fileOf(me(s), 'you'), wreck.id, 9));
  assert.equal(s.youBody, wreck.id);
  assert.equal(only(list, 'hop').length, 1);
  assert.equal(other(s, 1).target, wreck.id);
  assert.equal(bodyById(s, old)!.freed, true, 'the people you left behind fly on');
});

// ---------------------------------------------------------------- 7. cover and flying

test('rocks are cover', () => {
  const s = board(['plate', 'you'], [gunship(), { hull: 'rock', files: ['plate', 'plate'], x: 0 }]);
  wait(s, 6);
  assert.equal(kinds(me(s)), 'plate,you');
  assert.ok(!s.bodies.some((b) => b.hull === 'rock'), 'two hits and the cover is gone');
});
test('you fly where the order really ends: inside the arena, inside range, beside the rocks', () => {
  const s = board(['plate', 'engine', 'you'], [{ hull: 'rock', files: ['plate'], x: -4, z: 0 }]);
  const far = flyPoint(s, 60, 60);
  assert.equal(beats(s, { type: 'fly', x: 60, z: 60 }), Math.ceil(far.dist / TUNE.flySpeed));
  act(s, { type: 'fly', x: 60, z: 60 });
  assert.ok(Math.hypot(me(s).x - far.x, me(s).z - far.z) < 0.01);
  const t = board(['plate', 'engine', 'you'], [{ hull: 'rock', files: ['plate'], x: -4, z: 0 }]);
  act(t, { type: 'fly', x: -4, z: 0 });
  assert.ok(Math.hypot(me(t).x + 4, me(t).z) > 2.8, 'not inside the rock');
});
test('losing the engine in mid-flight ends the flight', () => {
  const s = board(['engine', 'plate', 'you'], [gunship()]);
  wait(s, 2);
  act(s, { type: 'fly', x: 0, z: 8 });
  assert.equal(has(me(s), 'engine'), false);
  assert.ok(me(s).x < -4);
});

// ---------------------------------------------------------------- 8. bubbles

test('a bubble stops one hit and your hands, and is back after five beats', () => {
  const s = board(['plate', 'gun', 'you'], [gunship({ files: ['plate', 'shield', 'plate', 'plate', 'update'] })]);
  assert.equal(why(s, move(fileOf(other(s), 'update'), s.youBody)), 'bubble');
  assert.equal(why(s, move(fileOf(me(s), 'plate'), other(s).id)), 'bubble');
  const list = wait(s, 3);
  assert.equal(only(list, 'pop').length, 1);
  assert.equal(only(list, 'hit').length, 0);
  assert.equal(check(s, move(fileOf(other(s), 'update'), s.youBody)).ok, true);
  assert.equal(only(wait(s, 5), 'bubble').length, 1);
});
test('one bang is one bang: a bubble takes a whole bomb', () => {
  const s = board(['plate', 'gun', 'you'], [{ hull: 'rock', files: ['bomb'], x: 5 }, gunship({ files: ['shield', 'plate', 'update'], x: 7 })]);
  act(s, { type: 'aim', body: s.youBody, target: other(s).id });
  wait(s, 3);
  assert.equal(kinds(other(s)), 'shield,plate,update');
});
test('a bubble still down does not swallow hits, even on a sleeping ship', () => {
  const s = board(['sleep', 'plate', 'plate', 'gun', 'you'], [gunship({ files: ['shield', 'plate', 'plate', 'plate', 'update'] })]);
  wait(s, 3);
  act(s, { type: 'sleep', exe: fileOf(me(s), 'sleep'), body: other(s).id });
  wait(s, 5);
  assert.equal(has(other(s), 'shield'), false, 'the second shot got through');
});
test('a bubble that comes back while you dig shuts you out', () => {
  const s = board(['plate', 'gun', 'you'], [gunship({ files: ['shield', 'plate', 'plate', 'plate', 'update'] })]);
  wait(s, 3);                                            // popped; it is back in five beats
  me(s).files.splice(1, 1);
  wait(s, 3);
  const list = act(s, move(fileOf(other(s), 'update'), s.youBody));
  assert.equal(only(list, 'refused').length, 1);
  assert.equal(isWhite(other(s)), true);
});
test('a shield mounted in battle starts with its bubble down', () => {
  const s = board(['shield', 'you'], [{ hull: 'tug', files: ['plate'], x: -8, z: 5 }]);
  act(s, move(fileOf(me(s), 'shield'), other(s).id));
  assert.equal(other(s).bubbleDown, 5 * BEAT);
});

// ---------------------------------------------------------------- 9. the update

test('pull the update out and the ship is yours: amber, and its guns turn on its old friends', () => {
  const s = board(['plate', 'plate', 'plate', 'plate', 'plate', 'you'], [gunship(), gunship({ files: ['plate', 'plate', 'plate', 'update'], z: 7 })]);
  const list = act(s, { type: 'drop', file: fileOf(other(s), 'update'), x: 0, z: -7 });
  assert.deepEqual(only(list, 'freed').map((e) => e.crew), [90]);
  assert.equal(scored(s, 'eviction'), 1);
  wait(s, 3);
  assert.equal(other(s).freed, true);
  assert.equal(other(s).target, other(s, 1).id);
  assert.ok(other(s, 1).files.length < 4);
});
test('two updates: one out is not enough', () => {
  const s = board(['plate', 'plate', 'plate', 'you'], [gunship({ files: ['update', 'update'] })]);
  act(s, { type: 'drop', file: fileOf(other(s), 'update'), x: 0, z: -7 });
  assert.equal(isWhite(other(s)), true);
  act(s, { type: 'drop', file: fileOf(other(s), 'update'), x: 0, z: -7 });
  assert.equal(other(s).freed, true);
});
test('an update aboard your ship eats the file under it every four beats, you too', () => {
  const s = board(['update', 'gun', 'plate', 'you'], []);
  const list = wait(s, 12);
  assert.deepEqual(only(list, 'eaten').map((e) => e.kind), ['gun', 'plate', 'you']);
  assert.equal(s.over, 'dead');
});
test('an update that lands on a freed ship takes it back', () => {
  const s = board(['update', 'plate', 'you'], [{ files: ['gun'], freed: true, crew: 30 }, gunship({ z: 7 })]);
  const ship = other(s);
  const list = act(s, move(fileOf(me(s), 'update'), ship.id));
  assert.equal(only(list, 'infected').length, 1);
  assert.equal(ship.freed, false);
  tick(s); wait(s, 1);
  assert.equal(ship.target, s.youBody);
  assert.equal(scored(s, 'regift'), 0, 'hurting your own people is no trick');
});
test('a hook that steals an update brings it home', () => {
  const s = board(['plate', 'you'], [{ hull: 'needle', files: ['hook'], freed: true, x: 0 }, { files: ['update', 'plate'], crew: 10, x: 6 }]);
  const mine = other(s), foe = other(s, 1);
  const list = wait(s, 4);
  assert.equal(foe.freed, true);
  assert.equal(isWhite(mine) && !mine.freed, true);
  assert.equal(only(list, 'infected').length, 1);
});

// ---------------------------------------------------------------- 10. the trace

test('nine beats of touching white ships and the update lands on your folder', () => {
  const s = board(['plate', 'plate', 'you'], [{ files: ['plate', 'plate', 'plate', 'gun', 'update'], x: 6 }, { files: ['plate', 'plate', 'plate', 'plate', 'update'], x: 6, z: 7 }]);
  other(s).files[3]!.t = 9999;                           // hold its fire: this is about the trace
  act(s, move(fileOf(other(s), 'gun'), s.youBody, 2));   // 3 + 3 beats
  other(s).target = s.youBody;
  me(s).files.find((f) => f.kind === 'gun')!.t = 9999;
  assert.equal(s.trace, 6 * BEAT);
  const list = act(s, move(fileOf(other(s, 1), 'plate', 2), s.youBody, 0));
  assert.equal(only(list, 'trace').length, 1);
  assert.equal(kinds(me(s)), 'plate,update,plate,plate,gun,you'.replace('plate,update', list.some((e) => e.k === 'mount') ? 'plate,update' : 'update'));
});
test('the trace fades while you keep your hands off, and proxy.exe slows it', () => {
  const s = board(['proxy', 'plate', 'you'], [gunship({ files: ['plate', 'update'] })]);
  act(s, move(fileOf(other(s), 'plate'), s.youBody));
  assert.equal(s.trace, BEAT);
  assert.equal(s.traceMax, (TUNE.trace + TUNE.proxy) * BEAT);
  assert.equal(s.traceFrom, other(s).id);
  wait(s, 3);
  assert.equal(s.trace, 0);
  assert.equal(s.traceFrom, null);
});
test('the trace burns nothing unless the folder is full, and never you', () => {
  const s = board({ hull: 'needle', files: ['you', 'plate', 'plate', 'plate'] }, [gunship({ files: ['plate', 'update'] })]);
  s.trace = TUNE.trace * BEAT - 1;
  s.bodies[1]!.files.forEach((f) => { f.t = 9999; });
  start(s, { type: 'rm', exe: -1, file: -1 });
  s.act = { action: { type: 'wait', beats: 1 }, dig: 0, left: 10, total: 10, lifted: null, from: null, touching: other(s).id, scooped: [] };
  tick(s);
  assert.equal(kinds(me(s)), 'update,you,plate,plate');
  assert.equal(s.over, null);
});

// ---------------------------------------------------------------- 11. programs

test('clock doubles what is under it: gun, forge, bubble, engine', () => {
  const s = board(['plate', 'clock', 'gun', 'you'], [gunship({ files: ['plate', 'plate', 'plate', 'plate', 'update'] })]);
  assert.equal(only(wait(s, 6), 'shot').length, 4);
  const b = board(['clock', 'shield', 'you'], [gunship()]);
  wait(b, 3);
  assert.equal(b.bodies[0]!.bubbleDown > 0, true);
  assert.equal(only(wait(b, 3), 'bubble').length, 1, 'back in two and a half beats');
  const slow = board(['engine', 'you'], []), fast = board(['clock', 'engine', 'you'], []);
  const go: Action = { type: 'fly', x: 2, z: 0 };
  assert.deepEqual([beats(slow, go), beats(fast, go)], [2, 1]);
});
test('copy leaves the file behind, once; zip halves it; lock holds it', () => {
  const s = board(['copy', 'gun', 'you'], [{ hull: 'tug', files: [], freed: true, x: -8, z: 5 }]);
  act(s, move(fileOf(me(s), 'gun'), other(s).id));
  assert.deepEqual([kinds(me(s)), kinds(other(s))], ['gun,you', 'gun']);
  assert.notEqual(me(s).files[0]!.id, other(s).files[0]!.id);
  const z = board(['zip', 'rail', 'you'], [{ hull: 'tug', files: [], freed: true }]);
  assert.equal(beats(z, move(fileOf(me(z), 'rail'), other(z).id)), 2);
  const l = board(['you'], [gunship({ files: ['lock', 'gun', 'lock', 'update'] })]);
  assert.equal(why(l, move(fileOf(other(l), 'gun'), l.youBody)), 'locked');
  assert.equal(why(l, { type: 'drop', file: fileOf(other(l), 'update'), x: 0, z: 0 }), 'locked');
  act(l, { type: 'drop', file: fileOf(other(l), 'lock'), x: 0, z: 6 });
  assert.equal(check(l, move(fileOf(other(l), 'gun'), l.youBody)).ok, true);
});
test('programs stack one deep: a zip over a copy shrinks the copy, a lock over a copy guards the copy', () => {
  const s = board(['zip', 'copy', 'rail', 'you'], [{ hull: 'tug', files: [], freed: true }]);
  assert.equal(beats(s, move(fileOf(me(s), 'rail'), other(s).id)), 4);
  act(s, move(fileOf(me(s), 'rail'), other(s).id));
  assert.equal(kinds(me(s)), 'zip,rail,you');
  const l = board(['you'], [gunship({ files: ['lock', 'clock', 'gun', 'update'] })]);
  assert.equal(check(l, move(fileOf(other(l), 'gun'), l.youBody)).ok, true);
  assert.equal(why(l, move(fileOf(other(l), 'clock'), l.youBody)), 'locked');
});
test('copy works on a tool too: one use, one left', () => {
  const s = board(['copy', 'sleep', 'you'], [gunship()]);
  act(s, { type: 'sleep', exe: fileOf(me(s), 'sleep'), body: other(s).id });
  assert.equal(kinds(me(s)), 'sleep,you');
});
test('fan hits two more on the same side', () => {
  const s = board(['plate', 'plate', 'fan', 'gun', 'you'], [0, 6, -6, 8].map((z) => gunship({ files: ['plate', 'plate', 'update'], x: 8, z })));
  assert.equal(only(wait(s, 3), 'shot').filter((e) => e.from === s.youBody).length, 3);
});
test('link sends two hits to the arrow, then it is gone; two links facing each other do not hang', () => {
  const s = board(['link', 'gun', 'plate', 'you'], [gunship({ files: ['plate', 'plate', 'plate', 'gun', 'update'] })]);
  me(s).files[1]!.t = 9999;
  wait(s, 6);
  assert.equal(kinds(me(s)), 'gun,plate,you');
  assert.equal(scored(s, 'hotpotato'), 2);
  const t = board(['link', 'gun', 'plate', 'you'], [gunship({ files: ['link', 'gun', 'plate', 'update'] })]);
  wait(t, 9);
  assert.ok(t.tick === 90);
});
test('rm deletes any file at any depth under any lock; sleep freezes a ship for six beats', () => {
  const s = board(['plate', 'plate', 'rm', 'sleep', 'you'], [gunship({ files: ['gun', 'lock', 'update'] }), gunship({ z: 7 })]);
  const rm: Action = { type: 'rm', exe: fileOf(me(s), 'rm'), file: fileOf(other(s), 'update') };
  assert.equal(beats(s, rm), 1, 'no digging');
  act(s, rm);
  assert.equal(other(s).freed, true);
  assert.equal(has(me(s), 'rm'), false);
  const foe = other(s, 1);
  act(s, { type: 'sleep', exe: fileOf(me(s), 'sleep'), body: foe.id });
  assert.equal(foe.asleep, TUNE.sleep * BEAT);
  assert.equal(only(wait(s, 6), 'shot').filter((e) => e.from === foe.id).length, 0);
});
test('a tool whose target is gone comes back', () => {
  const s = board(['rm', 'plate', 'plate', 'plate', 'you'], [gunship(), { hull: 'rock', files: ['plate'], x: 0 }]);
  other(s).files[0]!.t = 5;
  const list = act(s, { type: 'rm', exe: fileOf(me(s), 'rm'), file: fileOf(other(s, 1), 'plate') });
  assert.equal(only(list, 'refused').length, 1);
  assert.ok(has(me(s), 'rm'));
});

// ---------------------------------------------------------------- undo.exe

test('undo: the state before the last move, one undo.exe poorer', () => {
  const s = board(['plate', 'undo', 'gun', 'you'], [gunship()]);
  const prev = cloneState(s);
  act(s, move(fileOf(other(s), 'plate'), s.youBody));
  assert.ok(canUndo(prev, s));
  const back = undoTo(prev, s);
  assert.equal(back.tick, 0);
  assert.equal(kinds(me(back)), 'plate,gun,you');
  assert.equal(kinds(other(back)), 'gun,plate,update');
  assert.equal(JSON.stringify(undoTo(prev, s)), JSON.stringify(back));
  assert.ok(has(me(prev), 'undo'), 'prev is left alone');
  assert.ok(!canUndo(back, back));
  assert.throws(() => undoTo(back, back));
});
test('undo: the move that fetched it, and the move that killed you', () => {
  const s = board(['plate', 'you'], [{ hull: 'tug', files: ['plate', 'undo'], x: -8, z: 6 }]);
  const prev = cloneState(s);
  act(s, move(fileOf(other(s), 'undo'), s.youBody));
  const back = undoTo(prev, s);
  assert.equal(kinds(other(back)), 'plate');
  const d = board(['undo', 'you'], [gunship()]);
  const alive = cloneState(d);
  act(d, { type: 'wait', beats: 9 });
  assert.equal(d.over, 'dead');
  assert.equal(undoTo(alive, d).over, null);
});

// ---------------------------------------------------------------- hopping

test('hop into a white ship: hijack; the update in there starts eating', () => {
  const s = board(['plate', 'plate', 'you'], [gunship(), gunship({ files: ['plate', 'plate', 'plate', 'plate', 'update'], z: 7 })]);
  const foe = other(s);
  act(s, move(fileOf(me(s), 'you'), foe.id, 9));
  assert.equal(scored(s, 'hijack'), 1);
  assert.equal(s.youBody, foe.id);
  assert.equal(isWhite(foe), false);
  assert.equal(kinds(foe), 'you,gun,plate,update', 'on a white ship everything lands on top');
  wait(s, 1);
  assert.notEqual(foe.target, foe.id);
  const list = act(s, { type: 'drop', file: fileOf(foe, 'update'), x: 0, z: 0 });
  assert.equal(only(list, 'freed').length, 1, 'its people have their ship back, with you aboard');
});
test('with an update aboard your own ship is still yours: you land where you put yourself, even under a bubble', () => {
  const at = (files: FileKind[], index: number, bubble = 0): string => {
    const s = board(files, []);
    me(s).bubbleDown = bubble;
    act(s, move(fileOf(me(s), 'you'), s.youBody, index));
    assert.equal(s.over, null, files.join());
    assert.equal(scored(s, 'hijack'), 0);
    return kinds(me(s));
  };
  assert.equal(at(['update', 'plate', 'plate', 'you'], 2), 'update,plate,you,plate');
  assert.equal(at(['you', 'update', 'plate', 'plate'], 3), 'update,plate,plate,you');
  assert.equal(at(['update', 'shield', 'plate', 'you'], 1), 'update,you,shield,plate', 'the bubble is up');
  assert.equal(at(['update', 'shield', 'plate', 'you'], 1, 40), 'update,you,shield,plate', 'the bubble is down');
  // And if the way in closes while you are under way, home is still home.
  const s = board(['update', 'shield', 'plate', 'you'], [gunship({ files: ['shield', 'plate', 'update'] })]);
  other(s).bubbleDown = 15;
  assert.equal(only(act(s, move(fileOf(me(s), 'you'), other(s).id)), 'refused').length, 1);
  assert.equal(s.over, null);
  assert.equal(kinds(me(s)), 'update,shield,plate,you');
});
test('hooked: the magpie carries you off', () => {
  const s = board(['you', 'engine', 'plate'], [{ hull: 'needle', files: ['hook', 'plate', 'update'], x: 6, crew: 60 }]);
  const old = s.youBody;
  wait(s, 3);
  start(s, { type: 'fly', x: -10, z: 8 });
  while (s.act) tick(s);
  assert.notEqual(s.youBody, old);
  assert.equal(kinds(me(s)), 'you,hook,plate,update');
  assert.equal(s.over, null);
});
test('your ship breaks up while you are in the beam: arrows follow you, and you land', () => {
  const s = board({ files: ['you'] }, [gunship(), { hull: 'tug', files: ['plate', 'plate'], x: -8, z: 6 }]);
  const to = other(s, 1).id;
  wait(s, 2);
  const list = act(s, move(fileOf(me(s), 'you'), to, 2));
  assert.equal(s.over, null);
  assert.equal(s.bodies.length, 2, 'the empty ship shattered behind you');
  assert.equal(s.youBody, to);
  assert.equal(other(s).target, to);
  assert.equal(only(list, 'hop').length, 1);
});
test('the ship you hop to dies under way: you are back at the bottom of your own', () => {
  const s = board(['plate', 'plate', 'gun', 'you'], [{ hull: 'tug', files: [], x: 0 }, gunship({ files: ['plate', 'update'], x: 9, z: 0 })]);
  me(s).files[2]!.t = 15;
  s.bodies[0]!.target = other(s).id;
  const list = act(s, move(fileOf(me(s), 'you'), other(s).id));
  assert.equal(only(list, 'refused').length, 1);
  assert.equal(kinds(me(s)), 'plate,plate,gun,you');
  assert.equal(s.over, null);
});
test('leaving a ship with an update aboard leaves it to the update', () => {
  const s = board({ files: ['update', 'gun', 'plate', 'you'], crew: 20, freed: false }, [{ hull: 'tug', files: ['plate', 'plate', 'plate'], x: 4, z: 0 }]);
  const old = me(s);
  start(s, move(fileOf(old, 'you'), other(s).id, 3));
  while (s.act) { tick(s); assert.notEqual(old.target, old.id); }
  assert.ok(isWhite(old) && !old.freed);
  wait(s, 1);
  assert.equal(old.target, s.youBody);
});

// ---------------------------------------------------------------- crashes

test('a rammer hits, bounces off and comes back; its arrow is borrowed for one ram', () => {
  const s = board(['plate', 'plate', 'plate', 'plate', 'you'], [{ hull: 'needle', files: ['plate', 'plate', 'engine', 'update'], x: -4 }]);
  const list = wait(s, 9);
  assert.ok(only(list, 'hit').filter((e) => e.cause === 'ram' && e.body === s.youBody).length >= 2);
  const t = board(['plate', 'you'], [{ hull: 'needle', files: ['plate', 'plate', 'engine', 'update'], x: 2 }, gunship({ files: ['plate', 'plate', 'plate', 'update'], x: 6, z: 4 })]);
  act(t, { type: 'aim', body: other(t).id, target: other(t, 1).id });
  const foe = other(t);
  for (let i = 0; i < 40 && foe.target !== t.youBody; i++) wait(t, 1);
  assert.equal(foe.target, t.youBody);
});
test('a missile leaves its launcher alone at first, but can be sent back', () => {
  const s = board(['plate', 'plate', 'plate', 'plate', 'you'], [{ hull: 'barge', files: ['launcher', 'plate', 'plate', 'plate', 'plate', 'update'], x: 11 }]);
  wait(s, 6);
  const m = s.bodies.find((b) => b.hull === 'missile')!;
  assert.equal(only(wait(s, 1), 'hit').length, 0);
  act(s, { type: 'aim', body: m.id, target: other(s).id });
  wait(s, 6);
  assert.equal(scored(s, 'return'), 1);
});
test('a missile born inside another ship hits that ship', () => {
  const s = board(['plate', 'plate', 'you'], [{ hull: 'barge', files: ['launcher', 'plate', 'update'], x: 6 }, gunship({ files: ['plate', 'plate', 'plate', 'plate', 'update'], x: 2.4 })]);
  wait(s, 7);
  assert.equal(kinds(other(s, 1)).split(',').length, 2);
});

// ---------------------------------------------------------------- combos

test('trojan and demolition and blackhole and ghostship and defused', () => {
  const s = board(['plate', 'bomb', 'gun', 'you'], [gunship({ files: ['plate', 'plate', 'plate', 'plate', 'update'].slice(1) as FileKind[] })]);
  me(s).files[2]!.t = 60;
  act(s, move(fileOf(me(s), 'bomb'), other(s).id));
  wait(s, 6);
  assert.equal(scored(s, 'trojan'), 1);

  const d = board(['plate', 'gun', 'you'], [{ hull: 'rock', files: ['bomb'], x: 4 }, gunship({ x: 7 })]);
  act(d, { type: 'aim', body: d.youBody, target: other(d).id });
  wait(d, 2);
  assert.equal(scored(d, 'demolition'), 1);

  const b = board(['mass', 'plate', 'plate', 'you'], [gunship({ files: ['plate', 'plate', 'plate', 'update'] }), { hull: 'rock', files: ['plate'], x: 11 }]);
  act(b, move(fileOf(me(b), 'mass'), other(b).id));
  wait(b, 5);
  assert.equal(scored(b, 'blackhole'), 1);

  const g = board(['plate', 'plate', 'engine', 'you'], [gunship({ files: ['plate', 'plate', 'plate', 'plate', 'update'] }), { hull: 'tug', files: ['plate'], x: -8, z: 5 }]);
  const mine = me(g);
  assert.equal(mine.target, other(g).id, 'your arrow found the only white ship by itself');
  act(g, move(fileOf(mine, 'you'), other(g, 1).id, 1));
  wait(g, 10);
  assert.equal(scored(g, 'ghostship'), 2, 'the empty ship rams its arrow, bounces and rams again');

  const m = board(['plate', 'you'], [{ hull: 'missile', files: ['bomb', 'engine'], x: 0 }]);
  act(m, move(fileOf(other(m), 'bomb'), m.youBody));
  assert.equal(scored(m, 'defused'), 1);
});
test('regift: an update from your own folder into another ship', () => {
  const s = board(['update', 'plate', 'plate', 'you'], [gunship()]);
  act(s, move(fileOf(me(s), 'update'), other(s).id));
  assert.equal(scored(s, 'regift'), 1);
  assert.equal(kinds(other(s)), 'update,gun,plate,update');
});
test('tablecloth, lastsecond, pickpocket, chain, forkbomb', () => {
  const s = board(['plate', 'plate', 'gun', 'you'], [gunship({ files: ['plate', 'gun', 'plate', 'update'] })]);
  wait(s, 2);
  act(s, move(fileOf(other(s), 'plate'), s.youBody));
  assert.equal(scored(s, 'tablecloth'), 1);
  const l = board(['plate', 'plate', 'you'], [gunship()]);
  wait(l, 2);
  act(l, move(fileOf(other(l), 'gun'), l.youBody));
  assert.equal(scored(l, 'lastsecond'), 1);
  const p = board(['plate', 'hook', 'you'], [gunship({ files: ['plate', 'plate', 'plate', 'update'] })]);
  wait(p, 4);
  assert.equal(scored(p, 'pickpocket'), 1);
  const c = board(['plate', 'gun', 'you'], [0, 3, 6].map((z) => ({ hull: 'rock' as const, files: ['bomb'] as FileKind[], x: 4, z })));
  act(c, { type: 'aim', body: c.youBody, target: other(c).id });
  wait(c, 3);
  assert.equal(scored(c, 'chain'), 1);
  const f = board(['plate', 'fan', 'launcher', 'you'], [0, 6, -6].map((z) => gunship({ files: ['plate', 'plate', 'update'], x: 8, z })));
  wait(f, 6);
  assert.equal(scored(f, 'forkbomb'), 1);
});

// ---------------------------------------------------------------- 12. gate, waves, weather

test('the gate lights on time, or when nothing white is left, but not while more are due', () => {
  const s = board(['plate', 'plate', 'plate', 'plate', 'plate', 'you'], [gunship()], { gate: 9 });
  assert.equal(only(wait(s, 9), 'gate').length, 1);
  assert.ok(start(s, { type: 'jump' }));
  assert.equal(s.over, 'jumped');
  const t = board(['plate', 'plate', 'plate', 'plate', 'you'], [gunship()], { gate: 30, waves: [{ at: 80, bodies: [{ hull: 'drone', files: ['engine'], x: 16, z: 0 }] }] });
  act(t, { type: 'drop', file: fileOf(other(t), 'update'), x: 0, z: 6 });
  assert.ok(t.tick < t.gateAt, 'company is due');
  const list = wait(t, 12);
  assert.equal(only(list, 'wave').length, 1);
  assert.equal(only(list, 'gate').length, 1);
  assert.ok(t.tick >= t.gateAt && t.gateAt < 300);
});
test('drones that arrive come for you', () => {
  const s = board(['plate', 'plate', 'you'], [], { waves: [{ at: 10, bodies: [{ hull: 'drone', files: ['engine'], x: -4, z: 0 }] }] });
  wait(s, 1);
  assert.equal(other(s).target, s.youBody);
  assert.equal(only(wait(s, 4), 'hit').filter((e) => e.body === s.youBody).length, 1);
});
test('flares burn whatever has no shadow', () => {
  const s = board(['plate', 'plate', 'you'], [{ hull: 'moon', files: ['plate'], x: -10, z: -5 }, gunship({ files: ['plate', 'plate', 'update'] })], { flare: { period: 80, next: 20, dx: 0, dz: -1 } });
  assert.deepEqual(flareVictims(s).map((b) => b.id), [other(s, 1).id]);
  const list = wait(s, 2);
  assert.equal(only(list, 'flare').length, 1);
  assert.deepEqual([kinds(me(s)), kinds(other(s, 1))], ['plate,plate,you', 'plate,update']);
});
test('low orbit: a ship with neither pilot nor engine falls; an engine saves it', () => {
  const s = board(['plate', 'engine', 'you'], [{ files: ['gun'], freed: true, x: 4 }, { files: ['engine'], freed: true, x: 4, z: 6 }], { mods: { lowOrbit: true } });
  const list = wait(s, TUNE.orphanTtl + 1);
  assert.equal(only(list, 'fall').length, 1);
  assert.equal(s.bodies.length, 2);
  const t = board(['plate', 'engine', 'you'], [{ files: ['gun'], freed: true, x: 4 }], { mods: { lowOrbit: true } });
  wait(t, 3);
  act(t, move(fileOf(me(t), 'engine'), other(t).id));
  assert.equal(only(wait(t, 12), 'fall').length, 0);
});
test('entry burns the top file off your ship on a quickening beat', () => {
  const s = board(['plate', 'plate', 'plate', 'plate', 'plate', 'you'], [{ files: ['plate', 'plate'], freed: true }, { hull: 'rock', files: ['plate'], x: 0, z: 6 }], { gate: 24, entry: { next: 50, period: 40, min: 20, count: 0 } });
  const at: number[] = [];
  while (!s.over) { start(s, { type: 'wait', beats: 1 }); while (s.act) { tick(s); if (s.events.some((e) => e.k === 'scorch')) at.push(s.tick); s.events = []; } }
  assert.deepEqual(at.slice(0, 6), [50, 85, 115, 140, 160, 180]);
  assert.ok(s.bodies.some((b) => b.hull === 'rock'), 'rocks are not ships');
});
/** The way down as the game deals it, without its rubble. */
const descent = (you: Parameters<typeof board>[0], others: Parameters<typeof board>[1] = []): State =>
  board(you, others, { gate: 24, entry: { next: 80, period: 30, min: 10, count: 0 } });
test('burnsLeft is what the fire then takes: two now and then off a big hull, every fifth burn off the convoy', () => {
  const total: Record<string, number> = {};
  for (const hull of ['tug', 'liner', 'carrier', 'server'] as const) {
    const s = descent({ hull, files: ['you'] }, [{ hull: 'liner', files: ['plate', 'plate', 'plate'], freed: true, crew: 420 }]), mate = other(s);
    const said = burnsLeft(s, me(s)), wake = burnsLeft(s, mate);
    let burnt = 0;
    // An endless folder: whatever burns is put back, so only the fire is counted.
    while (s.tick < s.gateAt) {
      const before = burnsLeft(s, me(s)), n = only(wait(s, 1), 'burn').filter((e) => e.body === s.youBody).length;
      burnt += n;
      assert.equal(burnsLeft(s, me(s)), before - n);
      while (me(s).files.length < 4) me(s).files.unshift({ id: s.nextId++, kind: 'plate', t: 0, n: 0 });
    }
    assert.equal(burnt, said, hull);
    assert.equal(mate.files.length, 3 - wake, 'the convoy flies in your wake');
    total[hull] = said;
  }
  assert.deepEqual(total, { tug: 14, liner: 14, carrier: 16, server: 18 });
  assert.equal(burnsLeft(board(['you']), me(board(['you']))), 0, 'nowhere else');
});
test('a follower with a file for every burn arrives, an empty one does not; a white ship has no wake to hide in', () => {
  const mates = [{ hull: 'liner' as const, files: ['plate', 'plate'] as FileKind[], freed: true, crew: 420, z: 5 }, { hull: 'liner' as const, files: [], freed: true, crew: 90, z: -5 }];
  const s = descent({ hull: 'server', files: ['you'] }, [...mates, { hull: 'warden', files: ['plate', 'plate', 'plate', 'update'], x: 12 }]);
  while (s.tick < s.gateAt) { wait(s, 1); me(s).files = [...Array.from({ length: 4 }, () => ({ id: s.nextId++, kind: 'plate' as const, t: 0, n: 0 })), ...me(s).files.filter((f) => f.kind === 'you')]; }
  assert.equal(s.lost, 90);
  assert.equal(s.bodies.find((b) => b.crew === 420)!.files.length, 0);
  assert.ok(!s.bodies.some(isWhite), 'the fire took its update');
});
test('a forge prints until the fire starts, and no more', () => {
  const s = descent({ hull: 'server', files: ['clock', 'forge', 'you'] });
  assert.equal(only(wait(s, 7), 'forged').length, 2);
  assert.equal(only(wait(s, 9), 'forged').length, 0);
});

// ---------------------------------------------------------------- the patches

test('patches change what they say they change', () => {
  const aimed = board(['you'], [gunship(), gunship({ z: 6 })], { mods: { patches: ['aimassist', 'fasttrace'] } });
  assert.equal(beats(aimed, { type: 'aim', body: other(aimed).id, target: other(aimed, 1).id }), 2);
  act(aimed, { type: 'wait', beats: 1 });
  assert.equal(aimed.traceMax, (TUNE.trace - 2) * BEAT);
  const damp = board(['plate', 'gun', 'you'], [{ hull: 'rock', files: ['bomb'], x: 5 }, gunship({ files: ['plate', 'plate', 'plate', 'update'], x: 7 })], { mods: { patches: ['dampers'] } });
  act(damp, { type: 'aim', body: damp.youBody, target: other(damp).id });
  wait(damp, 2);
  assert.equal(kinds(other(damp)), 'plate,plate,update');
  const cabin = board(['update', 'plate', 'plate', 'you'], [], { mods: { patches: ['cabin'] } });
  assert.equal(only(wait(cabin, 7), 'eaten').length, 2);
});

// ---------------------------------------------------------------- 13. the volley, the fuse, the scoop, the second act

test('a borrowed arrow takes the whole volley, and is taken back after it', () => {
  const s = board(['plate', 'plate', 'plate', 'you'], [
    gunship({ files: ['gun', 'gun', 'gun', 'plate', 'update'] }), gunship({ files: ['plate', 'plate', 'plate', 'plate', 'update'], x: 8, z: 6 })]);
  act(s, { type: 'aim', body: other(s).id, target: other(s, 1).id });
  const list = wait(s, 3);
  assert.equal(only(list, 'shot').filter((e) => e.to === other(s, 1).id).length, 3);
  assert.equal(kinds(me(s)), 'plate,plate,plate,you', 'none of the three came your way');
  assert.equal(other(s).target, s.youBody);
});
test('a bomb you plant in a white ship is lit, and goes off three beats later', () => {
  const s = board(['bomb', 'plate', 'plate', 'you'], [gunship({ files: ['plate', 'plate', 'plate', 'update'] })]);
  const bomb = fileOf(me(s), 'bomb');
  const list = act(s, move(bomb, other(s).id));
  assert.deepEqual(only(list, 'lit'), [{ k: 'lit', body: other(s).id, file: bomb }]);
  assert.equal(other(s).files[0]!.t, TUNE.fuse * BEAT);
  wait(s, TUNE.fuse - 1);
  assert.equal(other(s).files[0]!.t, BEAT, 'the fuse is there to be read');
  assert.equal(only(wait(s, 1), 'boom').length, 1);
  assert.equal(kinds(other(s)), 'plate,update');
  assert.equal(scored(s, 'trojan'), 1);
});
test('a fuse stops for sleep.exe and dies with the update', () => {
  const s = board(['bomb', 'sleep', 'plate', 'you'], [gunship({ files: ['plate', 'plate', 'plate', 'update'] })]);
  act(s, move(fileOf(me(s), 'bomb'), other(s).id));
  const list = act(s, { type: 'sleep', exe: fileOf(me(s), 'sleep'), body: other(s).id });
  assert.deepEqual(only(list, 'sleep'), [{ k: 'sleep', body: other(s).id }]);
  const left = other(s).files[0]!.t;
  assert.equal(only(wait(s, TUNE.sleep - 1), 'boom').length, 0);
  assert.ok(left - other(s).files[0]!.t <= 1, 'asleep: the fuse waits');
  wait(s, 4);
  assert.equal(scored(s, 'trojan'), 1, 'awake: it burns on');

  const d = board(['bomb', 'plate', 'you'], [gunship({ files: ['update'] })]);
  act(d, move(fileOf(me(d), 'bomb'), other(d).id));
  act(d, move(fileOf(other(d), 'update'), d.youBody));
  assert.ok(other(d).freed);
  assert.equal(only(wait(d, 6), 'boom').length, 0, 'the crew pinched it out');
  // A bomb that was in the ship before you came, or that lies in a ship nobody flies, is just a file.
  const n = board(['bomb', 'plate', 'you'], [{ hull: 'tug', files: ['plate'] }, gunship({ files: ['bomb', 'plate', 'update'], x: 12 })]);
  assert.equal(only(act(n, move(fileOf(me(n), 'bomb'), other(n).id)), 'lit').length, 0);
  assert.equal(only(wait(n, 8), 'boom').length, 0);
});
test('the preview runs on until the fuse it lights has burnt down, and not longer', () => {
  const s = board(['bomb', 'plate', 'plate', 'you'], [gunship({ files: ['plate', 'plate', 'plate', 'update'] }), { hull: 'tug', files: ['plate'], x: 0, z: 6 }]);
  const lit = preview(s, move(fileOf(me(s), 'bomb'), other(s).id));
  assert.equal(lit.events.filter((e) => e.event.k === 'boom').length, 1);
  assert.equal(lit.horizon, lit.beats * BEAT + TUNE.fuse * BEAT);
  const not = preview(s, move(fileOf(me(s), 'bomb'), other(s, 1).id));
  assert.equal(not.horizon, not.beats * BEAT + 2 * BEAT, 'nothing lit: as ever');
});
test('fly past it and it is yours: one file from each, on top, never an update, never more than fits', () => {
  const s = board(['plate', 'engine', 'you'], [
    { hull: 'rock', files: ['bomb', 'plate'], x: -6, z: 2 }, { hull: 'loose', files: ['gun'], x: -3, z: 1.6 }, { hull: 'loose', files: ['update'], x: -4, z: -1.6 },
    { hull: 'tug', name: 'WRECK', files: ['shield'], x: 0, z: 2.4 }, gunship({ x: 14, z: -7, files: ['plate', 'update'] })]);
  const a: Action = { type: 'fly', x: 0, z: 0 };
  const told = preview(s, a);
  const list = act(s, a);
  const got = only(list, 'steal').filter((e) => e.scoop);
  assert.deepEqual(got.map((e) => e.kind), ['bomb', 'gun', 'shield']);
  assert.equal(kinds(me(s)), 'shield,gun,bomb,plate,engine,you');
  assert.ok(me(s).bubbleDown > 0, 'a scooped shield starts like any other: bubble down');
  assert.deepEqual([...told.scoops.keys()], got.map((e) => e.file), 'the preview rings them');
  assert.ok(!s.bodies.some((b) => b.hull === 'loose' && b.files[0]!.kind === 'gun'));
  act(s, { type: 'fly', x: -10, z: 0 });
  assert.equal(me(s).files.length, 6, 'full: nothing more comes aboard');
});
test('a flight takes one file from each body, however long it stays beside it', () => {
  const s = board(['engine', 'you'], [{ hull: 'rock', files: ['plate', 'plate'], x: 0, z: 2.6 }, gunship({ x: 14, z: -7, files: ['plate', 'update'] })]);
  act(s, { type: 'fly', x: 3, z: 0 });
  assert.equal(kinds(me(s)), 'plate,engine,you');
});
test('the second act comes at once when nobody armed is left, with time to look up', () => {
  const late = [{ at: 200, eager: true, bodies: [{ hull: 'lancer' as const, files: ['gun', 'update'] as FileKind[], x: 12, z: 5 }] }];
  const s = board(['plate', 'plate', 'plate', 'plate', 'you'], [gunship()], { waves: late });
  wait(s, 1);
  assert.equal(s.waves[0]!.at, 200, 'the first one is still at it');
  start(s, move(fileOf(other(s), 'gun'), s.youBody));
  while (!s.act!.lifted) tick(s);
  tick(s);
  assert.ok(s.waves[0]!.at <= s.tick + TUNE.rush * BEAT, 'disarmed is as good as gone');
  assert.ok(s.waves[0]!.at >= s.tick + TUNE.rush * BEAT - 1);
  while (s.act) tick(s);
  wait(s, TUNE.rush);
  assert.equal(s.waves.length, 0);
  assert.ok(s.bodies.some((b) => b.files.some((f) => f.kind === 'gun') && isWhite(b)));
});

// ---------------------------------------------------------------- 14. names, people, and who killed you

test('everybody has a name of their own, once and for good', () => {
  const twin = (z: number) => gunship({ name: 'TWIN', files: ['plate', 'update'], z });
  const s = board(['rm', 'rm', 'you'], [twin(-5), twin(0), twin(5)], { waves: [{ at: 60, bodies: [{ hull: 'lancer', name: 'TWIN', files: ['update'], x: 12, z: 0 }] }] });
  const names = (): string[] => s.bodies.slice(1).map((b) => b.name);
  assert.deepEqual(names(), ['TWIN', 'TWIN 2', 'TWIN 3']);
  assert.equal(typeName(other(s, 2)), 'TWIN');
  s.bodies = s.bodies.filter((b) => b.name !== 'TWIN 2');
  wait(s, 6);
  assert.deepEqual(names(), ['TWIN', 'TWIN 3', 'TWIN 2'], 'nobody is renumbered; the newcomer takes the free one');
  // A ship that follows you keeps the number it came with.
  const next = board(['you'], [gunship({ name: 'TWIN 2', freed: true, files: ['gun'] }), twin(5)]);
  assert.deepEqual(next.bodies.slice(1).map((b) => b.name), ['TWIN 2', 'TWIN']);
});
test('people are lost with their ship, whichever side flew it, and only once', () => {
  const s = board(['plate', 'gun', 'you'], [
    { hull: 'rock', files: ['bomb'], x: 6 }, gunship({ files: ['update'], crew: 90, x: 8 }), { hull: 'liner', files: ['plate'], crew: 400, freed: true, x: 0, z: 7, ttl: 5 }]);
  act(s, { type: 'aim', body: s.youBody, target: other(s).id });
  // The first hit of the blast frees the ship, the second breaks it up. That is no rescue.
  const list = wait(s, 7);
  assert.deepEqual(only(list, 'lost').map((e) => e.crew).sort(), [400, 90]);
  assert.equal(only(list, 'freed').length, 0);
  assert.equal(s.lost, 490);
});
test('the last thing that hurt your ship gets the blame', () => {
  const blame = (s: State, beats: number): string | null => { wait(s, beats); assert.equal(s.over, 'dead'); return s.killer; };
  assert.equal(blame(board(['you'], [gunship()]), 3), 'LANCER / gun.sys');
  assert.equal(blame(board(['you'], [{ hull: 'missile', files: ['engine'], x: -7 }]), 3), 'MISSILE / engine.sys');
  assert.equal(blame(board(['you'], [], { flare: { period: 40, next: 10, dx: 0, dz: -1 } }), 1), 'the sun');
  assert.equal(blame(board(['you'], [], { entry: { next: 10, period: 40, min: 10, count: 0 } }), 1), 're-entry');
  assert.equal(blame(board(['update', 'you'], [gunship({ files: ['plate', 'update'] })]), 4), `TUG / ${FILES.update.name}`);
  const b = board(['gun', 'you'], [{ hull: 'rock', files: ['bomb'], x: -7 }, gunship({ files: ['plate', 'update'], x: 12, z: 6 })]);
  act(b, { type: 'aim', body: b.youBody, target: other(b).id });
  assert.equal(blame(b, 3), 'ROCK / bomb.sys');
});

// ---------------------------------------------------------------- 15. what used to go wrong

test('a file you are placing keeps its neighbours, whatever burns above it meanwhile', () => {
  const s = board(['plate', 'plate', 'gun', 'you'], [gunship({ files: ['plate', 'gun', 'plate', 'update'] }), { hull: 'tug', files: ['launcher'], x: -8, z: 5 }]);
  wait(s, 2);
  const order = move(fileOf(other(s, 1), 'launcher'), s.youBody, 2);
  act(s, order);
  assert.equal(kinds(me(s)), 'plate,launcher,gun,you', 'still right above the gun');
  assert.equal(order.type === 'move' && order.index, 2, 'the order you gave is not edited');
});
test('guns that nobody turned by hand look for a target they can hit', () => {
  const s = board(['plate', 'plate', 'gun', 'you'], [gunship({ x: 4, files: ['plate', 'update'] }), gunship({ x: 8, z: 7, files: ['plate', 'update'] }), { hull: 'rock', files: ['plate', 'plate'], x: -3 }]);
  assert.equal(me(s).target, other(s, 1).id, 'the nearer one is behind a rock');
  act(s, { type: 'aim', body: s.youBody, target: other(s).id });
  wait(s, 2);
  assert.equal(me(s).target, other(s).id, 'but your own word stands');
});
test('a rock that burns its last file, a link, is gone', () => {
  const s = board(['gun', 'plate', 'plate', 'you'], [{ hull: 'rock', files: ['link'], x: 0 }, gunship({ files: ['plate', 'plate', 'plate', 'update'], x: 6, z: 6 })]);
  const rock = other(s), foe = other(s, 1);
  rock.target = foe.id;
  act(s, { type: 'aim', body: s.youBody, target: rock.id });
  wait(s, 8);
  assert.ok(!s.bodies.includes(rock));
});
test('your place is kept while you are in the beam: a forge does not print into it', () => {
  const s = board(['plate', 'forge', 'plate', 'plate', 'plate', 'you'], [gunship({ files: ['plate', 'update'] })]);
  assert.equal(me(s).files.length, me(s).slots);
  me(s).files[1]!.t = 5;
  const list = act(s, move(fileOf(me(s), 'you'), s.youBody, 0));
  assert.equal(only(list, 'refused').length + only(list, 'dead').length, 0);
  assert.equal(kinds(me(s)), 'you,plate,forge,plate,plate,plate');
});
test('undo of a move that copied the undo.exe spends the one it was copied from', () => {
  const s = board(['plate', 'you'], [gunship({ files: ['plate', 'plate', 'plate', 'plate', 'update'] }), { hull: 'tug', files: ['copy', 'undo'], x: -8, z: 5 }]);
  const before = cloneState(s);
  act(s, move(fileOf(other(s, 1), 'undo'), s.youBody));
  assert.ok(canUndo(before, s));
  assert.equal(kinds(other(undoTo(before, s), 1)), 'copy');
});

// ---------------------------------------------------------------- 16. the first battle ever played

test('the opener: the ghost move pays, waiting kills, and most first moves are not a skull', () => {
  const open = (): State => opener(newRun('first', '1.0').fleet);
  const named = (s: State, hull: string): Body => s.bodies.find((b) => b.hull === hull)!;
  const idle = open();
  wait(idle, 12);
  assert.equal(idle.over, 'dead');
  assert.ok(idle.tick >= 8 * BEAT && idle.tick <= 10 * BEAT, `doing nothing kills at beat ${idle.tick / BEAT}`);

  const s = open(), ghost = move(fileOf(named(s, 'missile'), 'bomb'), named(s, 'lancer').id);
  assert.ok(preview(s, ghost).events.some((e) => e.event.k === 'boom'), 'the preview shows what the bomb is for');
  act(s, ghost);
  const list = wait(s, 20);
  assert.equal(scored(s, 'trojan'), 1);
  assert.equal(only(list, 'dead').length, 0);
  const lancer = named(s, 'lancer');
  assert.equal(kinds(lancer), 'update', 'and leaves the LANCER one pull from freedom');
  act(s, { type: 'drop', file: fileOf(lancer, 'update'), x: 4, z: -7 });
  assert.ok(lancer.freed);

  let all = 0, skulls = 0;
  const first = open(), mine = me(first);
  const spots = [{ x: -10, z: 6 }, { x: -10, z: -7 }, { x: 0, z: 7 }];
  const tries: Action[] = spots.map((p) => ({ type: 'fly', ...p }));
  for (const b of first.bodies) for (const t of first.bodies) if (b !== t) {
    tries.push({ type: 'aim', body: b.id, target: t.id });
    for (const f of b.files) for (const index of t === mine ? [0, t.files.length - 1] : [0]) tries.push({ type: 'move', file: f.id, to: t.id, index });
  }
  for (const b of first.bodies) for (const f of b.files) for (const p of spots) tries.push({ type: 'drop', file: f.id, ...p });
  for (const a of tries) { const p = preview(first, a); if (p.ok) { all++; if (p.dead) skulls++; } }
  assert.ok(all > 60, `${all} first moves tried`);
  assert.ok(skulls * 2 <= all, `${skulls} of ${all} first moves show a skull`);
});

// ---------------------------------------------------------------- determinism and the preview

test('cloneState shares nothing that changes', () => {
  const s = board(['plate', 'gun', 'you'], [gunship()], { waves: [{ at: 30, bodies: [gunship({ x: 12, z: 6 }) as never] }], flare: { period: 40, next: 40, dx: 0, dz: -1 }, entry: { next: 50, period: 40, min: 10, count: 0 } });
  start(s, move(fileOf(other(s), 'gun'), s.youBody));
  tick(s);
  const c = cloneState(s), before = JSON.stringify(c);
  while (s.act) tick(s);
  wait(s, 6);
  assert.equal(JSON.stringify(c), before);
});
test('a preview says exactly what then happens', () => {
  const s = board(['plate', 'plate', 'plate', 'gun', 'you'], [gunship(), { hull: 'barge', files: ['launcher', 'plate', 'update'], x: 5, z: 6 }]);
  const a = move(fileOf(other(s), 'update'), s.youBody);
  const p = preview(s, a);
  assert.equal(p.beats, beats(s, a));
  act(s, a);
  assert.equal(JSON.stringify(p.end), JSON.stringify(s));
});

runTests();
