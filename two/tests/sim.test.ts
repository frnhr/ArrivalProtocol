// Every rule in DESIGN.md, one small board at a time.
import strict from 'node:assert/strict';
import { apply, dropTargets, forecast, guestsKnown, helmReady, knownUnits, lit, manifest, odds, pressure, reach, roomsNotSeen, sees, sounds, sunlit, unaccounted, walkable, why } from '../src/sim';
import type { Action, Tile } from '../src/sim';
import { board, file, get, Play, room, runTests, short, test } from './simkit';

const assert: typeof strict = strict;
const eq: typeof strict.deepEqual = strict.deepEqual;
const walk = (who: string, x: number, y: number): Action => ({ t: 'walk', who, to: [x, y] });
const refuse = (p: Play, a: Action, r: RegExp): void => {
  assert.match(why(p.s, a) ?? 'allowed', r);
  assert.throws(() => apply(p.s, a));
};
const HALL = ['AAAAAAAAAAAAAAAAAAAA', 'AAAAAAAAAAAAAAAAAAAA', 'AAAAAAAAAAAAAAAAAAAA'];
/** Two rooms and a door in the middle row. */
const PAIR = { map: ['AAAAABBBBB', 'AAAAABBBBB', 'AAAAABBBBB'], doors: [[[4, 1], [5, 1]]] as [Tile, Tile][] };
const far = (p: Play, who: string): number => Math.max(...walkable(p.s, who).map((w) => w.at[0] - p.u(who).at[0]));

// ---------------------------------------------------------------- walking

test('a walk is 2 tiles and 3 more for each motor; in the dark without a lamp it is half, rounded up', () => {
  const p = new Play(board({ map: HALL, team: [{ at: [0, 1], files: 'lm' }, { at: [0, 0], files: 'lmm' }, { at: [0, 2], files: 'la' }] }));
  eq([far(p, 'p0'), far(p, 'p1'), far(p, 'p2')], [5, 8, 2]);
  const d = new Play(board({ map: HALL, team: [{ at: [0, 1], files: 'm' }] }));
  eq(far(d, 'p0'), 3);
});
test('no cutting corners, low things are walked around, tall ones hide', () => {
  const p = new Play(board({ map: ['AAAAA', 'A#AAA', 'AAAAA'], team: [{ at: [0, 1], files: 'l' }], rooms: { A: 'l' }, units: [{ at: [2, 1], files: 'lg' }] }));
  const w = walkable(p.s, 'p0').map((x) => x.at.join());
  assert.ok(!w.includes('1,1') && !w.includes('2,1'));
  assert.ok(w.includes('1,0') && !w.includes('2,0'), 'the corner of the rack costs a step');
  assert.equal(p.u('u0').inSight, false);
  const q = new Play(board({ map: ['AAAAA', 'A=AAA', 'AAAAA'], team: [{ at: [0, 1], files: 'l' }], rooms: { A: 'l' }, units: [{ at: [2, 1], files: 'lg' }] }));
  assert.equal(q.u('u0').inSight, true);
});
test('a door opens for whoever walks through, and closes at the end of the round when nobody is beside it', () => {
  const p = new Play(board({ ...PAIR, team: [{ at: [3, 1], files: 'lm' }], rooms: { A: 'l' } }));
  p.do(walk('p0', 8, 1));
  eq(p.of('door').map((e) => e.open), [true]);
  const kinds = p.events.map((e) => e.t);
  assert.ok(kinds.indexOf('walk') < kinds.indexOf('door') && kinds.lastIndexOf('walk') > kinds.indexOf('door'), 'walk, door, walk');
  eq(p.of('walk')[0]!.path[0], [3, 1]);
  eq(p.of('walk').at(-1)!.path.at(-1), [8, 1]);
  p.end();
  assert.equal(p.s.doors[0]!.open, false);
  p.do(walk('p0', 6, 1)).end();
  p.do({ t: 'door', who: 'p0', door: 'd0' });
  assert.equal(p.u('p0').ap, 2, 'opening a door is free');
  p.end();
  assert.equal(p.s.doors[0]!.open, true, 'held open by standing beside it');
  refuse(p, { t: 'door', who: 'p0', door: 'd0' }, /Already open/);
});
test('a locked room lets nobody through until the lock is out, which its door panel allows', () => {
  const p = new Play(board({ ...PAIR, team: [{ at: [4, 1], files: 'lm' }], rooms: { A: 'l', B: 'k' } }));
  refuse(p, walk('p0', 5, 1), /Too far/);
  refuse(p, { t: 'door', who: 'p0', door: 'd0' }, /Locked/);
  p.do({ t: 'file', who: 'p0', file: file(room(p.s, 'B'), 'k'), to: { room: 'A' } });
  refuse(p, { t: 'door', who: 'p0', door: 'd0' }, /Locked/);
  assert.equal(short(room(p.s, 'A')), 'kl');
});
test('walking stops when someone new is seen, and the rest of the walk can be continued for nothing', () => {
  const p = new Play(board({ map: HALL, team: [{ at: [0, 1], files: 'lmm' }], units: [{ at: [9, 1], files: 'mg' }] }));
  p.do(walk('p0', 7, 1));
  eq(p.u('p0').at, [4, 1]);
  eq([p.u('p0').free, p.u('p0').ap], [4, 1]);
  eq(p.of('see').map((e) => [e.who, e.first]), [['u0', true]]);
  assert.ok(p.events.findIndex((e) => e.t === 'walk') < p.events.findIndex((e) => e.t === 'see'));
  const w = walkable(p.s, 'p0');
  assert.ok(w.some((x) => x.free) && w.filter((x) => x.free).every((x) => x.path.length <= 5));
  p.do(walk('p0', 5, 1));
  eq([p.u('p0').free, p.u('p0').ap], [3, 1]);
  p.do({ t: 'file', who: 'p0', file: file(p.u('p0'), 'l'), to: { unit: 'p0' }, index: 2 });
  assert.equal(p.u('p0').free, 0, 'another action ends it');
});
test('standing and living suits are in the way, bodies are not', () => {
  const p = new Play(board({ map: ['AAAAAAAA'], team: [{ at: [1, 0], files: 'lm' }, { at: [0, 0], files: 'lm' }], units: [{ at: [3, 0], files: 'a' }] }));
  refuse(p, walk('p1', 2, 0), /Too far/);
  refuse(p, walk('p1', 1, 0), /Someone/);
  p.do(walk('p0', 3, 0));
  eq(p.u('p0').at, [3, 0]);
});
test('the lamp is switched only before the first action', () => {
  const p = new Play(board({ map: HALL, team: [{ at: [0, 1], files: 'lm' }] }));
  p.do({ t: 'lamp', who: 'p0', on: false });
  eq([p.u('p0').ap, lit(p.s, [0, 1])], [2, false]);
  p.do(walk('p0', 2, 1));
  refuse(p, { t: 'lamp', who: 'p0', on: true }, /before the first/);
});

// ---------------------------------------------------------------- sight and sound

test('light is seen at any distance; in the dark only 1 tile, or 5 with an eye', () => {
  const p = new Play(board({ map: HALL, team: [{ at: [0, 1], files: 'm' }, { at: [0, 2], files: 'e' }], units: [{ at: [15, 1], files: 'lg' }, { at: [5, 2], files: 'g' }, { at: [8, 2], files: 'g' }] }));
  eq(['u0', 'u1', 'u2'].map((u) => p.u(u).inSight), [true, true, false]);
  eq([sees(p.s, 'p0', [5, 2]), sees(p.s, 'p1', [5, 2]), sees(p.s, 'p0', [1, 2])], [false, true, true]);
});
test('a body in the dark is not seen, in the light it is', () => {
  const p = new Play(board({ map: HALL, team: [{ at: [0, 1], files: 'el' }], units: [{ at: [3, 1], files: 'a' }] }));
  assert.equal(p.u('u0').inSight, true);
  p.do({ t: 'lamp', who: 'p0', on: false });
  assert.equal(p.u('u0').inSight, false);
  eq(knownUnits(p.s).filter((k) => k.id === 'u0'), [{ id: 'u0', at: [3, 1], status: 'DEAD', now: false }]);
  eq(reach(p.s, 'p0'), [{ unit: 'p0' }, { room: 'A' }]);
});
test('sound goes through closed doors in air, not into vacuum, and says which room', () => {
  const b = { ...PAIR, team: [{ at: [1, 1] as Tile, files: 'la' }], units: [{ at: [8, 1] as Tile, files: 'g' }] };
  eq(sounds(board({ ...b, rooms: { A: 'a', B: 'a' } })), [{ room: 'B' }]);
  eq(sounds(board({ ...b, rooms: { A: 'a' } })), []);
  eq(sounds(board({ ...b, rooms: { A: 'a', B: 'ak' } })), []);
});
test('a suit lost from sight is hatched where it could have walked, sound narrows it to a room', () => {
  const p = new Play(board({ ...PAIR, team: [{ at: [3, 1], files: 'l' }, { at: [0, 1], files: 'l' }], units: [{ at: [6, 1], files: 'mg' }], rooms: { B: 'l' } }));
  p.do({ t: 'door', who: 'p0', door: 'd0' });
  eq(p.u('u0').inSight, true);
  p.do({ t: 'file', who: 'p0', file: file(room(p.s, 'B'), 'l'), to: { room: 'A' } });
  assert.equal(p.u('u0').inSight, true, 'the lamp still reaches it');
  const q = new Play(board({ map: HALL, team: [{ at: [0, 1], files: 'l' }], units: [{ at: [10, 1], files: 'mg' }], rooms: { A: 'l' } }));
  assert.equal(q.u('u0').inSight, true);
  q.do({ t: 'file', who: 'p0', file: file(room(q.s, 'A'), 'l'), to: { unit: 'p0' } });
  eq(q.s.lost.map((l) => [l.at, l.could]), [[[10, 1], [30]]]);
  assert.ok(q.has('lost'));
});
test('a camera shows its room and keeps it in reach; with a guest in the room it works for them', () => {
  const p = new Play(board({ ...PAIR, team: [{ at: [4, 1], files: 'l' }, { at: [0, 0], files: 'l' }], units: [{ at: [9, 2], files: 'g' }], rooms: { B: 'e' } }));
  assert.equal(p.u('u0').inSight, false);
  p.do({ t: 'door', who: 'p0', door: 'd0' });
  assert.equal(p.u('u0').inSight, true, 'dark, but on camera');
  assert.equal(why(p.s, { t: 'file', who: 'p1', file: file(room(p.s, 'B'), 'e'), to: { unit: 'p1' } }), null);
  const q = new Play(board({ ...PAIR, team: [{ at: [6, 1], files: 'a' }], units: [{ at: [0, 0], files: 'mg' }], rooms: { B: 'eg' } }));
  q.end();
  assert.ok(q.u('u0').aware && q.u('u0').at[0] >= 4, 'it comes for someone only the camera sees');
});
test('the sun lights a strip that moves and goes out', () => {
  const s = board({ map: ['AAAAA', 'AAAAA', 'AAAAA'], team: [{ at: [0, 2], files: 'a' }], windows: [{ at: [2, 0], side: 3 }], sun: { phase: 0, cycle: 4, on: 2 } });
  assert.ok(sunlit(s, 0).length >= 3 && lit(s, [2, 0]));
  assert.notDeepEqual(sunlit(s, 0), sunlit(s, 3));
  eq([sunlit(s, 1).length, sunlit(s, 2).length], [0, 0]);
  const p = new Play(s).end();
  eq(p.of('sun').map((e) => e.lit), [false]);
});

// ---------------------------------------------------------------- moving files

test('one file, one action, from anything in reach to anything the team can reach, on top', () => {
  const p = new Play(board({ map: HALL, team: [{ at: [0, 1], files: 'lm' }, { at: [15, 1], files: 'lm' }], units: [{ at: [3, 1], files: 'ae' }, { at: [6, 1], files: 'ae' }] }));
  p.do({ t: 'file', who: 'p0', file: file(p.u('u0'), 'e'), to: { unit: 'p1' } });
  eq([short(p.u('p1')), short(p.u('u0')), p.u('p0').ap], ['elm', 'a', 1]);
  eq(p.of('file').map((e) => [e.how, e.by, e.from, e.to]), [['move', 'p0', { unit: 'u0' }, { unit: 'p1' }]]);
  refuse(p, { t: 'file', who: 'p0', file: file(p.u('u1'), 'e'), to: { unit: 'p1' } }, /Not in sight|Too far/);
  refuse(p, { t: 'file', who: 'p0', file: file(p.u('u0'), 'a'), to: { cage: true } }, /only takes guest/);
});
test('a full folder takes nothing more', () => {
  const p = new Play(board({ map: HALL, team: [{ at: [0, 1], files: 'lmmaa' }], rooms: { A: 'aaaaaa' } }));
  refuse(p, { t: 'file', who: 'p0', file: file(room(p.s, 'A'), 'a'), to: { unit: 'p0' } }, /full/);
  refuse(p, { t: 'file', who: 'p0', file: file(p.u('p0'), 'm'), to: { room: 'A' } }, /full/);
  eq(dropTargets(p.s, file(p.u('p0'), 'm')), []);
});
test('from the standing: the top file only, one a turn for each person, the guest only by hand', () => {
  const p = new Play(board({ map: HALL, team: [{ at: [0, 1], files: 'lm' }, { at: [0, 0], files: 'lm' }], units: [{ at: [3, 1], files: 'mlg' }, { at: [3, 0], files: 'g' }] }));
  refuse(p, { t: 'file', who: 'p0', file: file(p.u('u0'), 'l'), to: { unit: 'p0' } }, /top/);
  refuse(p, { t: 'file', who: 'p0', file: file(p.u('u1'), 'g'), to: { cage: true } }, /hand/);
  p.do({ t: 'file', who: 'p0', file: file(p.u('u0'), 'm'), to: { unit: 'p0' } });
  eq(p.of('file')[0]!.how, 'steal');
  refuse(p, { t: 'file', who: 'p0', file: file(p.u('u0'), 'l'), to: { unit: 'p0' } }, /One file a turn/);
  p.do({ t: 'file', who: 'p1', file: file(p.u('u0'), 'l'), to: { unit: 'p1' } });
  eq(short(p.u('u0')), 'g');
});
test('a guest pulled out: the suit falls; it goes into the cage or a room, never into a suit, and the cage stays shut', () => {
  const p = new Play(board({ map: HALL, team: [{ at: [2, 1], files: 'lm' }, { at: [3, 0], files: 'lm' }], units: [{ at: [3, 1], files: 'g' }] }));
  const g = file(p.u('u0'), 'g');
  refuse(p, { t: 'file', who: 'p0', file: g, to: { unit: 'p1' } }, /room or the cage/);
  eq(dropTargets(p.s, g), [{ room: 'A' }, { cage: true }]);
  p.do({ t: 'file', who: 'p0', file: g, to: { cage: true } });
  eq([p.u('u0').kind, p.s.cage.length], ['body', 1]);
  eq(p.of('fall').map((e) => e.why), ['pulled']);
  refuse(p, { t: 'file', who: 'p0', file: g, to: { room: 'A' } }, /shut/);
});
test('a lock in a suit costs its next turn and lands on the floor, for both sides', () => {
  const p = new Play(board({ map: HALL, team: [{ at: [4, 1], files: 'lm' }], units: [{ at: [6, 1], files: 'mg' }], rooms: { A: 'k' } }));
  p.do({ t: 'file', who: 'p0', file: file(room(p.s, 'A'), 'k'), to: { unit: 'u0' } }).end();
  eq([p.u('u0').at, short(p.u('u0')), short(room(p.s, 'A')), short(p.u('p0'))], [[6, 1], 'mg', 'k', 'lm']);
  eq(p.of('file').map((e) => e.how), ['drop']);
  p.do({ t: 'file', who: 'p0', file: file(room(p.s, 'A'), 'k'), to: { unit: 'p0' } });
  refuse(p, walk('p0', 5, 1), /sealed/);
  p.end();
  eq([p.u('u0').at, short(p.u('p0')), short(room(p.s, 'A'))], [[5, 1], 'lm', 'k']);
});
test('the same suit cannot be locked two turns running', () => {
  const p = new Play(board({ map: HALL, team: [{ at: [4, 1], files: 'lm' }], units: [{ at: [6, 1], files: 'g' }], rooms: { A: 'k' } }));
  const lock: Action = { t: 'file', who: 'p0', file: file(room(p.s, 'A'), 'k'), to: { unit: 'u0' } };
  p.do(lock).end();
  refuse(p, lock, /threw one/);
  p.end();
  assert.equal(why(p.s, lock), null);
});
test('air out of a room: everyone in it loses one action; air in takes two turns', () => {
  const p = new Play(board({ ...PAIR, team: [{ at: [1, 1], files: 'la' }], units: [{ at: [9, 1], files: 'mg' }], rooms: { A: 'a', B: 'a' } }));
  const a = file(room(p.s, 'A'), 'a');
  p.do({ t: 'file', who: 'p0', file: a, to: { unit: 'p0' } });
  assert.ok(p.has('vent') && !pressure(p.s, 'A'));
  p.end();
  assert.equal(p.u('p0').ap, 1);
  p.do({ t: 'file', who: 'p0', file: a, to: { room: 'A' } });
  assert.equal(pressure(p.s, 'A'), false);
  p.end();
  assert.equal(pressure(p.s, 'A'), false);
  p.end();
  assert.ok(pressure(p.s, 'A') && p.has('fill'));
});
test('without air three turns, then dead; any air stops the count', () => {
  const p = new Play(board({ map: HALL, team: [{ at: [1, 1], files: 'l' }, { at: [2, 1], files: 'laa' }] }));
  p.end();
  assert.equal(p.u('p0').breath, 3);
  p.end();
  assert.equal(p.u('p0').breath, 2);
  p.do({ t: 'file', who: 'p1', file: file(p.u('p1'), 'a'), to: { unit: 'p0' } });
  assert.equal(p.u('p0').breath, null);
  p.do({ t: 'file', who: 'p0', file: file(p.u('p0'), 'a'), to: { room: 'A' } });
  const q = new Play(board({ map: HALL, team: [{ at: [1, 1], files: 'l' }, { at: [2, 1], files: 'la' }] })).end(3);
  eq([q.u('p0').breath, q.u('p0').kind], [1, 'crew']);
  eq(forecast(q.s, null).choking, { p0: 1 });
  q.end();
  eq([q.u('p0').kind, q.of('dead').map((e) => e.why)], ['body', ['air']]);
});

// ---------------------------------------------------------------- shooting

test('odds: 75 up to 2 tiles, 7 less for each further, never under 25; needs light and a line', () => {
  const s = board({ map: ['A'.repeat(30)], team: [{ at: [0, 0], files: 'e' }], units: [{ at: [4, 0], files: 'g' }, { at: [29, 0], files: 'lg' }] });
  eq([odds(s, 'p0', 'u0'), odds(s, 'p0', 'u1')], [null, 25]);
  const near = board({ map: [...HALL], team: [{ at: [0, 1], files: 'l' }], units: [{ at: [2, 0], files: 'lg' }, { at: [5, 1], files: 'lg' }, { at: [18, 2], files: 'lg' }] });
  eq(['u0', 'u1', 'u2'].map((u) => odds(near, 'p0', u)), [75, 54, 25]);
});
test('a hit burns the top file and ends that turn; with the guest gone it never stands again', () => {
  for (let seed = 1; seed < 8; seed++) {
    const p = new Play(board({ seed, map: HALL, team: [{ at: [0, 1], files: 'l' }], units: [{ at: [2, 1], files: 'lg' }], rules: { signing: true, rounds: 2 } }));
    p.do({ t: 'shoot', who: 'p0', target: 'u0' });
    const e = p.of('shot')[0]!;
    assert.equal(e.odds, 75);
    assert.equal(p.u('p0').ap, 0);
    eq(short(p.u('u0')), e.hit ? 'g' : 'lg');
    p.s = { ...p.s, units: p.s.units.map((u) => (u.id === 'p0' ? { ...u, ap: 2 } : u)) };
    p.do({ t: 'shoot', who: 'p0', target: 'u0' });
    if (e.hit && p.of('shot')[0]!.hit) eq([p.u('u0').kind, p.u('u0').wrecked, p.of('fall')[0]!.why], ['body', true, 'shot']);
    refuse(new Play({ ...p.s, units: p.s.units.map((u) => ({ ...u, ap: 2 })) }), { t: 'shoot', who: 'p0', target: 'u0' }, /No rounds|Not a standing/);
  }
});
test('a shot is heard in all connected air, and not at all in vacuum', () => {
  const b = { ...PAIR, team: [{ at: [0, 1] as Tile, files: 'la' }], units: [{ at: [3, 1] as Tile, files: 'laaaag' }, { at: [9, 1] as Tile, files: 'mg' }] };
  const loud = new Play(board({ ...b, rooms: { A: 'a', B: 'a' } }));
  eq(forecast(loud.s, null).heard, ['A', 'B']);
  loud.do({ t: 'shoot', who: 'p0', target: 'u0' });
  eq([loud.u('u1').aware, loud.u('u1').goal], [true, [0, 1]]);
  assert.ok(loud.u('u1').at[0] < 9, 'and it comes at once');
  eq(short(loud.u('p0')), 'la');
  const quiet = new Play(board({ ...b, rooms: {} }));
  eq(forecast(quiet.s, null).heard, []);
  quiet.do({ t: 'shoot', who: 'p0', target: 'u0' });
  assert.equal(quiet.u('u1').aware, false);
});
test('hold fires at the first suit that moves in sight, 15 points worse', () => {
  const b = { map: HALL, team: [{ at: [0, 1] as Tile, files: 'laa' }], units: [{ at: [12, 1] as Tile, files: 'lmg' }] };
  refuse(new Play(board(b)), { t: 'hold', who: 'p0' }, /Not trained/);
  const p = new Play(board({ ...b, rules: { hold: true } }));
  p.do({ t: 'hold', who: 'p0' }).end();
  const e = p.of('shot');
  eq([e.length, e[0]!.odds, p.u('p0').rounds, p.u('p0').hold], [1, 25 - 15, 0, false]);
  const still = new Play(board({ map: HALL, team: b.team, rules: { hold: true } })).do({ t: 'hold', who: 'p0' }).end();
  assert.equal(still.u('p0').rounds, 1, 'the round is kept if nothing moved');
});

// ---------------------------------------------------------------- the standing

test('it walks to the nearest it sees and stops beside; the turn after, it takes the top file', () => {
  const p = new Play(board({ map: HALL, team: [{ at: [2, 1], files: 'lma' }], units: [{ at: [7, 1], files: 'mg' }] }));
  const f = forecast(p.s, null);
  eq(f.threats.map((t) => [t.by, t.victim, t.takes.map((x) => x.kind), t.signs]), [['u0', 'p0', [], false]]);
  eq(f.left.p0!.map((x) => x.kind), ['light', 'motor', 'air']);
  p.end();
  eq([p.u('u0').at, short(p.u('p0'))], [[3, 1], 'lma']);
  eq(forecast(p.s, null).threats[0]!.takes.map((x) => x.kind), ['light']);
  p.end();
  eq([p.u('u0').at, short(p.u('u0')), short(p.u('p0'))], [[3, 1], 'lmg', 'ma']);
  assert.ok(p.of('file').every((e) => e.how === 'taken' && e.by === 'u0'));
});
test('what does not fit its folder falls to the room', () => {
  const p = new Play(board({ map: HALL, team: [{ at: [2, 1], files: 'lma' }], units: [{ at: [3, 1], files: 'aaaag' }], rooms: { A: 'mmmmmm' } }));
  p.end();
  eq([short(p.u('u0')), short(p.u('p0')), short(room(p.s, 'A'))], ['aaaag', 'ma', 'lmmmmmm']);
});
test('someone with an empty folder is signed in, walks for the airlock, and comes back when the guest is pulled in time', () => {
  const make = () => new Play(board({ map: ['AAAABBBBBBBBBBBBBB', 'AAAABBBBBBBBBBBBBB'], doors: [[[3, 0], [4, 0]]], team: [{ at: [15, 0], files: 'a' }, { at: [16, 0], files: 'la' }], units: [{ at: [14, 0], files: 'g' }], rooms: { B: 'la', A: 'l' } }));
  const p = make().end();
  eq([p.u('p0').kind, p.u('p0').alive, short(p.u('p0'))], ['standing', 3, 'g']);
  assert.ok(p.has('sign') && p.u('p0').called);
  p.do({ t: 'file', who: 'p1', file: file(p.u('p0'), 'g'), to: { cage: true } });
  eq([p.u('p0').kind, p.u('p0').alive, p.has('back')], ['crew', null, true]);
  const q = make().end();
  q.do(walk('p1', 17, 1)).end();
  assert.ok(q.u('p0').at[0] < 15, 'walking aft');
  eq(q.u('p0').alive, 2);
  let dead = 0;
  for (let i = 0; i < 2; i++) { if (q.s.phase === 'over') break; q.end(); dead += q.of('dead').filter((e) => e.who === 'p0' && e.why === 'guest').length; }
  assert.equal(dead, 1);
  eq([q.u('p0').kind, q.u('p0').alive], ['standing', null]);
});
test('from the second ship it copies guest into a body beside it, and a held room signs in whoever lies there', () => {
  const b = { ...PAIR, team: [{ at: [0, 1] as Tile, files: 'la' }], units: [{ at: [8, 0] as Tile, files: 'g' }, { at: [9, 0] as Tile, files: 'm' }] };
  assert.equal(new Play(board(b)).end().u('u1').kind, 'body');
  const p = new Play(board({ ...b, rules: { signing: true } })).end();
  eq([p.u('u1').kind, short(p.u('u1'))], ['standing', 'gm']);
  assert.ok(!p.has('sign'), 'nobody on the desk saw it');
  const q = new Play(board({ ...PAIR, team: b.team, units: [{ at: [9, 0], files: 'm' }], rooms: { B: 'g' }, rules: { signing: true } })).end();
  assert.equal(q.u('u0').kind, 'standing');
});
test('it goes where it last saw someone', () => {
  const p = new Play(board({ map: ['AAAAAAAAAAAA', 'AAAAAA#AAAAA', 'AAAAAA#AAAAA'], team: [{ at: [5, 0], files: 'lmm' }], units: [{ at: [10, 0], files: 'g' }] }));
  assert.ok(p.u('u0').aware);
  p.do({ t: 'lamp', who: 'p0', on: false }).do(walk('p0', 4, 2)).do(walk('p0', 1, 2)).end();
  assert.ok(p.u('u0').at[0] < 10, 'came looking');
  assert.ok(p.u('u0').aware);
});
test('every third turn the next unaware one is called and lines up in the airlock', () => {
  const p = new Play(board({ map: ['AAABBBBB', 'AAABBBBB', '   CCCCC'], doors: [[[2, 0], [3, 0]], [[5, 1], [5, 2]]], team: [{ at: [7, 2], files: 'a' }], units: [{ at: [6, 0], files: 'mg' }, { at: [7, 0], files: 'mg' }], rooms: { A: 'l', B: 'k' } }));
  p.end(2);
  assert.ok(!p.u('u0').called);
  p.end();
  eq([p.u('u0').called, p.u('u1').called], [true, false]);
  p.end();
  eq(p.u('u0').at, [6, 0], 'a locked room stops them');
  p.s = { ...p.s, rooms: p.s.rooms.map((r) => ({ ...r, files: r.files.filter((f) => f.kind !== 'lock') })) };
  p.end(2);
  eq([p.u('u0').at, p.u('u1').called], [[0, 0], true]);
});
test('a locked door keeps them out even when they see someone', () => {
  const p = new Play(board({ ...PAIR, team: [{ at: [4, 1], files: 'la' }], units: [{ at: [7, 1], files: 'lmg' }], rooms: { A: 'e', B: 'gek' } }));
  p.end(3);
  assert.equal(short(p.u('p0')), 'la');
});

// ---------------------------------------------------------------- survivors, the desk, the helm

test('a survivor joins the moment they are seen and acts from the next turn', () => {
  const p = new Play(board({ map: HALL, team: [{ at: [0, 1], files: 'lm' }], units: [{ at: [8, 1], files: 'a', kind: 'survivor' }] }));
  eq(manifest(p.s), [{ id: 'u0', name: 'CREW 0', status: 'UNACCOUNTED' }]);
  p.do(walk('p0', 4, 1));
  assert.ok(p.has('join') && p.has('see'));
  eq([p.u('u0').kind, p.u('u0').ap, manifest(p.s)[0]!.status], ['crew', 0, 'ALIVE']);
  p.end();
  assert.equal(p.u('u0').ap, 2);
});
test('the desk counts only what it has seen', () => {
  const s = board({ ...PAIR, team: [{ at: [0, 1], files: 'l' }], units: [{ at: [3, 1], files: 'g' }, { at: [8, 1], files: 'g' }], rooms: { B: 'g' } });
  eq([guestsKnown(s), unaccounted(s), roomsNotSeen(s)], [1, 1, 1]);
});
const SHIP = { map: ['AAAAABBBBBZZZZ', 'AAAAABBBBBZZZZ'], doors: [[[4, 0], [5, 0]], [[9, 0], [10, 0]]] as [Tile, Tile][], helm: [12, 0] as Tile };
test('dock: only at the helm, once, then ride; everything aboard comes home, guests walk onto the station', () => {
  const p = new Play(board({ ...SHIP, team: [{ at: [9, 1], files: 'lma' }, { at: [0, 0], files: 'la' }], units: [{ at: [2, 1], files: 'aag', name: 'OKAFOR, N.' }, { at: [6, 1], files: 'a', kind: 'survivor' }], rooms: { B: 'm' } }));
  refuse(p, { t: 'ride' }, /No order/);
  refuse(p, { t: 'order', who: 'p0', order: 'dock' }, /helm/);
  p.do(walk('p0', 12, 0));
  assert.ok(helmReady(p.s, 'p0'));
  p.do({ t: 'order', who: 'p0', order: 'dock' });
  refuse(p, { t: 'order', who: 'p1', order: 'burn' }, /given/);
  p.do({ t: 'ride' });
  const r = p.s.result!;
  eq([r.end, r.home, r.dead, r.docked, r.caged], ['docked', ['p0', 'p1', 'u1'], [], ['OKAFOR, N.'], 0]);
  eq(r.files.length, 3 + 2 + 2 + 1 + 1);
  refuse(p, { t: 'end' }, /over/);
});
test('when the rules ask for it, docking takes turns before she can be ridden in', () => {
  const p = new Play(board({ ...SHIP, team: [{ at: [12, 0], files: 'la' }], rules: { dockTurns: 2 } }));
  p.do({ t: 'order', who: 'p0', order: 'dock' });
  refuse(p, { t: 'ride' }, /2 more turns/);
  p.end();
  refuse(p, { t: 'ride' }, /1 more turn$/);
  p.end().do({ t: 'ride' });
  eq(p.s.result!.end, 'docked');
});
test('burn: five turns, aft is half and forward double, only the airlock comes home', () => {
  const p = new Play(board({ ...SHIP, team: [{ at: [12, 0], files: 'lma' }, { at: [7, 1], files: 'lma' }] }));
  p.do({ t: 'order', who: 'p0', order: 'burn' });
  assert.equal(p.s.clock, 5);
  const w = walkable(p.s, 'p1').map((x) => x.at[0]);
  eq([Math.min(...w), Math.max(...w)], [0, 9]);
  p.do(walk('p0', 4, 0)).end(5);
  const r = p.s.result!;
  eq([r.end, r.home, r.dead], ['burned', ['p0'], ['p1']]);
  assert.ok(p.of('dead').some((e) => e.who === 'p1' && e.why === 'left'));
});
test('no order in time: lost with everyone; everyone dead ends it at once', () => {
  const p = new Play(board({ ...SHIP, team: [{ at: [12, 0], files: 'la' }], clock: 2 })).end(2);
  eq([p.s.result!.end, p.s.result!.dead], ['lost', ['p0']]);
  const q = new Play(board({ map: HALL, team: [{ at: [2, 1], files: '' }], units: [{ at: [3, 1], files: 'lg' }], rooms: { A: 'a' } })).end();
  eq([q.s.phase, q.s.result!.end, q.s.result!.dead], ['over', 'lost', ['p0']]);
});
test('a forecast of an action gives nothing away and a forecast of a shot shows the hit', () => {
  const p = new Play(board({ map: HALL, team: [{ at: [0, 1], files: 'lmm' }], units: [{ at: [9, 1], files: 'mg' }] }));
  eq(forecast(p.s, walk('p0', 7, 1)).threats, []);
  p.do(walk('p0', 7, 1));
  const f = forecast(p.s, null);
  assert.equal(f.threats[0]!.victim, 'p0');
  eq(forecast(p.s, { t: 'shoot', who: 'p0', target: 'u0' }).ifHit, true);
  const q = new Play(board({ map: HALL, team: [{ at: [0, 1], files: 'l' }], units: [{ at: [4, 1], files: 'g' }] }));
  eq([forecast(q.s, null).threats.length, forecast(q.s, { t: 'shoot', who: 'p0', target: 'u0' }).threats.length], [1, 0]);
});
test('apply leaves its input alone', () => {
  const s = board({ map: HALL, team: [{ at: [0, 1], files: 'lm' }], units: [{ at: [9, 1], files: 'mg' }] });
  const before = JSON.stringify(s);
  apply(s, walk('p0', 5, 1)); apply(s, { t: 'end' }); forecast(s, null); forecast(s, walk('p0', 4, 1));
  assert.equal(JSON.stringify(s), before);
  assert.ok(get(s, 'p0'));
});
runTests();
