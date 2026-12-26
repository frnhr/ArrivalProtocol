// Random legal play over the real ships: whatever is done, the promises of the rules hold.
import strict from 'node:assert/strict';
import { apply, createMission, dropTargets, forecast, lit, odds, reach, walkable, why } from '../src/sim';
import type { Action, File, State, Unit } from '../src/sim';
import { newCampaign, setup, SHIPS } from '../src/story';
import type { Campaign } from '../src/app/types';

const assert: typeof strict = strict;
const rng = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const all = (s: State): File[] => [...s.units.flatMap((u) => u.files), ...s.rooms.flatMap((r) => r.files), ...s.cage];
const guests = (s: State): number => all(s).filter((f) => f.kind === 'guest').length;
const others = (s: State): string => all(s).filter((f) => f.kind !== 'guest').map((f) => f.id).sort((a, b) => a - b).join();

function actions(s: State, r: () => number): Action[] {
  const out: Action[] = [];
  const crew = s.units.filter((u) => u.kind === 'crew');
  for (const u of crew) {
    const who = u.id;
    const w = walkable(s, who);
    for (const x of w) assert.equal(why(s, { t: 'walk', who, to: x.at }), null, 'every walkable tile is allowed');
    for (let i = 0; i < 4 && w.length; i++) out.push({ t: 'walk', who, to: w[(w.length * (i < 2 ? 1 - r() * 0.3 : r())) | 0]!.at });
    out.push({ t: 'lamp', who, on: !u.lamp }, { t: 'hold', who }, { t: 'order', who, order: r() < 0.5 ? 'dock' : 'burn' });
    for (const d of s.doors) out.push({ t: 'door', who, door: d.id });
    for (const v of s.units) {
      const a: Action = { t: 'shoot', who, target: v.id };
      if (u.ap > 0 && u.rounds > 0 && !u.files.some((f) => f.kind === 'lock')) assert.equal(why(s, a) === null, odds(s, who, v.id) !== null);
      out.push(a);
    }
    for (const ref of reach(s, who)) {
      const f = 'unit' in ref ? s.units.find((x) => x.id === ref.unit)!.files : 'room' in ref ? s.rooms.find((x) => x.id === ref.room)!.files : [];
      for (const x of f) {
        const to = dropTargets(s, x.id);
        if (to.length) out.push({ t: 'file', who, file: x.id, to: to[(r() * to.length) | 0]! });
      }
    }
  }
  return out.filter((a) => why(s, a) === null);
}

let ends = 0, steps = 0, promised = 0, forecasts = 0, spent = 0, slowest = 0;
const worth: Record<string, number> = {};

function check(before: State, a: Action, after: State, events: ReturnType<typeof apply>['events']): void {
  const burned = events.filter((e) => e.t === 'gone').map((e) => e.file.id);
  const left = others(before).split(',').filter((i) => !burned.includes(+i)).join();
  assert.equal(others(after), left, 'only shots destroy files');
  const copied = after.nextFile - before.nextFile;
  assert.equal(guests(after), guests(before) + copied - events.filter((e) => e.t === 'gone' && e.file.kind === 'guest').length);
  const ids = all(after).map((f) => f.id);
  assert.equal(new Set(ids).size, ids.length, 'a file is in one place');
  const spots = after.units.filter((u) => u.kind !== 'body').map((u) => u.at.join());
  assert.equal(new Set(spots).size, spots.length, 'one suit on a tile');
  for (const u of after.units) {
    assert.ok(u.files.length <= u.slots, `${u.id} is overfull`);
    assert.equal(u.kind === 'standing', u.files.some((f) => f.kind === 'guest'), `${u.id} ${u.kind}`);
    if (u.kind === 'crew') assert.ok(u.inSight && u.ap >= 0 && u.ap <= 2);
  }
  assert.ok(after.cage.length <= after.cageSlots);
  if (after.phase === 'over') { assert.ok(after.result && events.at(-1)?.t === 'over'); return; }
  const w = Math.max(...after.deck.map.map((x) => x.length));
  for (const l of after.lost) {
    const u = after.units.find((x) => x.id === l.unit)!;
    assert.ok(!u.inSight && l.could.includes(u.at[1] * w + u.at[0]), `${u.id} is at ${u.at.join()} outside its hatching after ${a.t}`);
    assert.ok(l.could.every((t) => !after.visible[t]), 'no hatching where the desk looks');
  }
  for (const e of events) {
    if (e.t === 'walk') for (let i = 1; i < e.path.length; i++) assert.ok(Math.max(Math.abs(e.path[i]![0] - e.path[i - 1]![0]), Math.abs(e.path[i]![1] - e.path[i - 1]![1])) === 1, 'a walk has no holes');
  }
  assert.deepEqual(JSON.parse(JSON.stringify(after)), after, 'saves and loads');
}

/** What the forecast said about suits in sight is what they then did. */
function kept(s: State, after: State, events: ReturnType<typeof apply>['events']): void {
  const f = forecast(s, null);
  if (events.some((e) => e.t === 'shot')) return;
  for (const t of f.threats) {
    promised++;
    for (const x of t.takes) assert.ok(events.some((e) => e.t === 'file' && e.how === 'taken' && e.by === t.by && e.file.id === x.id && 'unit' in e.from && e.from.unit === t.victim), `${t.by} was to take ${x.kind} from ${t.victim}`);
    // With nobody left to look, the desk is not told: ask the suit itself.
    if (t.signs) assert.ok(after.units.find((u) => u.id === t.victim)!.kind === 'standing' || after.phase === 'over', `${t.by} was to sign ${t.victim}`);
    if (t.path.length > 1 && t.victim === null) {
      const walked = events.filter((e) => e.t === 'walk' && e.who === t.by).flatMap((e) => (e.t === 'walk' ? e.path.map(String) : []));
      for (const p of t.path) assert.ok(walked.includes(String(p)));
    }
  }
  const unseen = new Set(s.units.filter((u) => u.kind === 'standing' && !u.inSight).map((u) => u.id));
  const meddled = new Set(events.flatMap((e) => (e.t === 'file' && e.by !== null && unseen.has(e.by) && 'unit' in e.from ? [e.from.unit] : e.t === 'sign' && unseen.has(e.by) ? [e.who] : [])));
  for (const [id, files] of Object.entries(f.left)) {
    const u: Unit = after.units.find((x) => x.id === id)!;
    if (meddled.has(id) || (after.turn !== s.turn && events.some((e) => e.t === 'file' && e.how === 'drop' && 'unit' in e.from && e.from.unit === id))) continue;
    assert.deepEqual(u.files.filter((x) => x.kind !== 'guest').map((x) => x.id), files.map((x) => x.id), `${id} was to have these files left`);
  }
}

function play(c: Campaign, seed: number, wild: boolean): void {
  const r = rng(seed);
  const kits = c.roster.slice(0, 3).map((p, i) => ({ person: p.id, files: i === seed % 3 && wild ? ['lock', 'light', 'air'] as const : ['eye', 'light', 'motor', 'air'] as const }));
  const plan = { ...setup(c, kits.map((k) => ({ person: k.person, files: [...k.files] }))), seed };
  if (seed % 3 === 1) {
    // Random feet never find the helm: some games start there.
    const [hx, hy] = plan.deck.helm, low = plan.deck.props.filter((p) => p.blocks !== 'none').flatMap((p) => { const [w, h] = p.size ?? [1, 1]; return Array.from({ length: w * h }, (_, i) => `${p.at[0] + (i % w)},${p.at[1] + ((i / w) | 0)}`); });
    const spots = [[-1, 0], [0, -1], [0, 1], [-1, -1], [-1, 1], [-2, 0], [-2, 1], [-2, -1]].map(([x, y]) => [hx + x!, hy + y!] as const)
      .filter(([x, y]) => plan.deck.map[y]?.[x] === plan.deck.map[hy]![hx] && !low.includes(`${x},${y}`) && !plan.units.some((u) => u.at[0] === x && u.at[1] === y));
    plan.team = plan.team.slice(0, spots.length).map((p, i) => ({ ...p, at: spots[i]! }));
  }
  let s = createMission(plan);
  assert.deepEqual(JSON.parse(JSON.stringify(s)), s);
  for (let n = 0; s.phase !== 'over' && n < 400; n++) {
    const can = actions(s, r);
    const a: Action = !can.length || r() < 0.12 ? (s.order === 'dock' && r() < 0.1 ? { t: 'ride' } : { t: 'end' }) : can[(r() * can.length) | 0]!;
    if (a.t === 'order' && r() < 0.5) continue;
    if (n % 3 === 0) {
      const t = performance.now();
      const f = forecast(s, a);
      const ms = performance.now() - t;
      forecasts++; spent += ms; slowest = Math.max(slowest, forecasts > 200 ? ms : 0);
      const unseen = s.units.filter((u) => !u.inSight && u.kind !== 'body').map((u) => u.id);
      for (const x of f.threats) assert.ok(!unseen.includes(x.by) && !unseen.includes(x.victim ?? ''), 'a forecast names nobody unseen');
      const was = JSON.stringify(s);
      apply(s, a);
      assert.equal(JSON.stringify(s), was, 'the input is not touched');
      assert.deepEqual(apply(JSON.parse(was) as State, a).state, apply(s, a).state, 'the same from a save');
    }
    const step = apply(s, a);
    check(s, a, step.state, step.events);
    if (a.t === 'end') { ends++; kept(s, step.state, step.events); }
    steps++;
    s = step.state;
    void lit;
  }
  worth[s.result?.end ?? 'open'] = (worth[s.result?.end ?? 'open'] ?? 0) + 1;
}

const games = Number(process.env.GAMES ?? 24);
for (let i = Number(process.env.FROM ?? 0); i < games; i++) {
  const c = { ...newCampaign(100 + i), ship: i % SHIPS.length, watch: 1 + ((i >> 2) % 2) };
  try { play(c, i, i % 5 === 0); } catch (e) { console.log(`  game ${i}, ${SHIPS[c.ship]}, watch ${c.watch}`); throw e; }
}
console.log(`  ${games} games, ${steps} actions, ${ends} turns, ${promised} promises kept, ends ${JSON.stringify(worth)}`);
console.log(`  forecast ${(spent / forecasts).toFixed(2)} ms on average, ${slowest.toFixed(1)} ms at worst`);
