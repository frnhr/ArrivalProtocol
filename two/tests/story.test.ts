import assert from 'node:assert/strict';
import type { Campaign } from '../src/app/types';
import type { FileKind, Result, State, Unit } from '../src/sim/types';
import {
  anotherWatch, applyResult, briefFor, checkSetup, chooseUpgrade, confirmPost, end, endingLines, DESK_ID, KIT, lastMove, load, newCampaign, nextPrompt, nextStep, openGuest,
  outcomeLines, READOUTS, ready, save, SAVE_KEY, setup, SHIPS, STORE_SLOTS, teamSize, whyNotBoard,
} from '../src/story';

const team = (c: Campaign): { person: string; files: FileKind[] }[] => ready(c).slice(0, 3).map((p) => ({ person: p.id, files: [...KIT] }));
const memory = (): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> => {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => { m.set(k, v); }, removeItem: (k) => { m.delete(k); } };
};
/** A finished mission without playing it: `home` and `joined` count from the front of each list. */
function finish(c: Campaign, o: Partial<Result> & { homeTeam: number; joins?: number }): State {
  const m = setup(c, team(c)), units = [
    ...m.team.map((t, i) => ({ id: t.id, name: t.name, kind: i < o.homeTeam ? 'crew' : i === 2 ? 'standing' : 'body', ours: true })),
    ...m.units.map((u) => ({ id: u.id, name: u.name, kind: u.kind, ours: false })),
  ] as Unit[];
  const alive = m.units.filter((u) => u.kind === 'survivor').slice(0, o.joins ?? 0);
  const result: Result = { end: 'burned', files: [], caged: 0, docked: [], dead: [], ...o, home: [...m.team.slice(0, o.homeTeam).map((t) => t.id), ...alive.map((u) => u.id)] };
  return { deck: m.deck, seed: m.seed, units, result } as unknown as State;
}

// every ship, many seeds, three watches: everybody stands somewhere sensible
const bad: string[] = [];
for (let seed = 1; seed <= 60; seed++) for (const watch of [1, 2, 3]) for (let ship = 0; ship < SHIPS.length; ship++) {
  const c: Campaign = { ...newCampaign(seed * 977), watch, ship, docked: seed % 2 ? ['HALVORSEN, T.', 'ORE HOLD', 'ADEYEMI, K.'] : [] };
  if (seed % 3 === 0) { c.roster[0]!.status = 'standing'; c.roster[4]!.status = 'dead'; }
  const m = setup(c, team(c));
  bad.push(...checkSetup(m));
  assert.deepEqual(m, setup(c, team(c)), 'the same campaign gives the same ship');
  assert.equal(new Set(m.units.map((u) => u.name)).size, m.units.length, 'no name twice');
}
assert.deepEqual([...new Set(bad)], []);

// the first ship is fixed
const a = setup(newCampaign(1), team(newCampaign(1))), b = setup(newCampaign(2), team(newCampaign(2)));
assert.deepEqual([a.units, a.rooms], [b.units, b.rooms]);
assert.deepEqual(a.units.map((u) => u.kind).sort(), ['body', 'standing', 'standing', 'survivor']);

// results
let c = confirmPost(newCampaign(5), new Date(2026, 11, 26, 14, 32));
assert.equal(c.confirmedAt, '2093-12-26 14:32');
let r = applyResult(c, finish(c, { homeTeam: 2, joins: 1, files: ['light', 'motor', 'air', 'light', 'motor', 'air', 'lock'], caged: 1 }));
assert.deepEqual(r.change.files, ['lock']);
assert.equal(r.change.joined.length, 1);
assert.equal(r.change.dead.length, 1);
assert.equal(r.guests, 1);
c = r.campaign;
assert.equal(c.ship, 1);
assert.equal(ready(c).length, 6);
assert.equal(c.roster.filter((p) => p.status === 'standing').length, 1);
const g = openGuest(c);
assert.deepEqual(g.lines, [READOUTS[0]]);
assert.equal(new Set(g.choice).size, 2);
c = chooseUpgrade(g.campaign, g.choice[0]!);
assert.equal(c.upgrades.length, 1);
r = applyResult(c, finish(c, { end: 'docked', homeTeam: 3, docked: ['NAKAGAWA, H.', 'ORE HOLD'] }));
assert.deepEqual(r.campaign.docked, ['NAKAGAWA, H.', 'ORE HOLD']);
c = { ...r.campaign, ship: 3 };
const last = setup(c, team(c));
assert.ok(last.units.some((u) => u.name === 'NAKAGAWA, H.' && u.kind === 'standing'), 'the guest that docked stands on the station');
assert.ok(last.units.some((u) => u.ours), 'so does the one who was lost');
assert.ok(last.units.every((u) => u.name !== 'ORE HOLD'));
assert.equal(last.units.filter((u) => u.still).length, 1);
let left = c;
while (ready(left).length) left = applyResult(left, finish(left, { end: 'lost', homeTeam: 0 })).campaign;
assert.equal(nextStep(left), 'lost');
assert.equal(teamSize(left), 0);

// the last drag
const at4 = finish({ ...newCampaign(9), ship: 3 }, { homeTeam: 3 });
const guest = { id: 1, kind: 'guest' } as const;
assert.equal(lastMove(at4, [{ t: 'file', file: guest, from: { unit: DESK_ID }, to: { cage: true }, by: 'okafor-n', how: 'steal' }]), 'black');
assert.equal(lastMove(at4, [{ t: 'order', order: 'dock' }]), 'home');
assert.equal(lastMove(finish(newCampaign(9), { homeTeam: 3 }), [{ t: 'order', order: 'dock' }]), null);
// a full ship does not flood the shelf
r = applyResult(newCampaign(9), finish(newCampaign(9), { homeTeam: 3, end: 'docked', files: Array.from({ length: 30 }, (_, i) => (i === 29 ? 'eye' : 'light') as FileKind) }));
assert.equal(r.campaign.store.length, STORE_SLOTS);
assert.ok(r.change.files.includes('eye'));

// boarding
c = newCampaign(3);
assert.equal(whyNotBoard(c, team(c), c.store), null);
assert.ok(whyNotBoard(c, team(c).map((t) => ({ ...t, files: [...t.files, 'eye'] as FileKind[] })), c.store));
assert.equal(whyNotBoard(c, team(c).map((t, i) => (i ? t : { ...t, files: ['lock', ...t.files] as FileKind[] })), ['motor', 'light', 'air']), null);

// watches and endings
const again = anotherWatch(end({ ...c, upgrades: ['cage'], read: 4 }, 'black'));
assert.deepEqual([again.watch, again.ship, again.roster.length, again.upgrades, again.read, again.ending], [2, 0, 6, ['cage'], 4, null]);
assert.ok(setup(again, team(again)).units.length > a.units.length && setup(again, team(again)).clock < a.clock);
for (const w of ['black', 'home'] as const) assert.ok(endingLines(w, c).includes('DESK:'), 'the desk does not answer');

// saves
const disk = memory();
assert.equal(load(disk), null);
assert.ok(save(c, disk));
assert.deepEqual(load(disk), c);
disk.setItem(SAVE_KEY, '{"v":2}'); assert.equal(load(disk), null);
disk.setItem(SAVE_KEY, '{"v":1,"roster":'); assert.equal(load(disk), null);
disk.setItem(SAVE_KEY, JSON.stringify({ ...c, mission: { turn: 1 } })); assert.equal(load(disk)?.mission, null);
assert.equal(save(c, { ...disk, setItem: () => { throw new Error('full'); } }), false);

for (let ship = 0; ship < 4; ship++) assert.ok(outcomeLines(briefFor({ ...c, ship }, 10), { end: 'lost', home: [], dead: [], files: [], caged: 0, docked: [] }, { home: [], dead: ['OKAFOR, N.'], joined: [], files: [] }).length >= 2);
assert.equal(typeof nextPrompt, 'function');
console.log('set-ups, results, boarding, watches and saves hold');
