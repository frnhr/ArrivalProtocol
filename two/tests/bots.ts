// Four ways to play, each by what the desk can know, and a table of how they fare on the real ships.
// Won: the ship is not lost and at least two of the team are home. Clean: and at most one guest walked onto the station.
//   npx tsx two/tests/bots.ts [games] [ship]      BOTS=sensible,shooter to choose, RULES='{"dockTurns":4}' to try other numbers
import { pathToFileURL } from 'node:url';
import { apply, createMission, dist, dropTargets, forecast, guestsKnown, imagine, knownFolder, knownUnits, lit, odds, reach, sees, sounds, unaccounted, walkable, why } from '../src/sim';
import type { Action, FileKind, Forecast, MissionSetup, State, Tile, Unit } from '../src/sim';
import { gridOf, idx, paths } from '../src/sim/grid';
import { newCampaign, setup as storySetup, SHIPS } from '../src/story';

export type Bot = 'sensible' | 'careless' | 'shooter' | 'dark';
export const BOTS: readonly Bot[] = ['sensible', 'careless', 'shooter', 'dark'];

const n = (u: { files: { kind: FileKind }[] }, k: FileKind): number => u.files.reduce((c, f) => c + (f.kind === k ? 1 : 0), 0);
const crewOf = (s: State): Unit[] => s.units.filter((u) => u.kind === 'crew');
const foesOf = (s: State): Unit[] => s.units.filter((u) => u.kind === 'standing' && u.inSight && !u.still && u.alive === null);

/** Tiles on foot between two places, locked doors opened with 12 extra. */
function wayTo(s: State): (goal: number) => (t: Tile) => number {
  const g = gridOf(s.deck), none = new Uint8Array(g.w * g.h), plain: State = { ...s, order: null };
  const open = s.doors.map(() => false), memo = new Map<number, Int32Array[]>();
  return (goal) => {
    let m = memo.get(goal);
    if (!m) memo.set(goal, m = [paths(plain, goal, none, 1e6).cost, paths(plain, goal, none, 1e6, open).cost]);
    return (t) => { const i = idx(g, t), a = m![0]![i]!, b = m![1]![i]!; return a >= 0 ? a / 2 : b >= 0 ? b / 2 + 12 : 60; };
  };
}

interface Plan { way: ReturnType<typeof wayTo>; helm: number; port: number; leader: string | null; jobs: Map<string, number>; seen: ReadonlySet<string> }

function planFor(s: State): Plan {
  const g = gridOf(s.deck), way = wayTo(s), crew = crewOf(s);
  const start = crew[0]!.at;
  const near = g.tiles.filter((t) => g.room[t] === g.bridge && !g.low[t] && dist([t % g.w, (t / g.w) | 0], s.deck.helm) <= 1);
  const helm = (near.filter((t) => way(t)(start) < 60).length ? near.filter((t) => way(t)(start) < 60) : near).sort((a, b) => dist([a % g.w, (a / g.w) | 0], s.deck.helm) - dist([b % g.w, (b / g.w) | 0], s.deck.helm))[0]!;
  const port = g.roomTiles[g.airlock]!.find((t) => !g.low[t] && way(t)(start) < 60) ?? g.roomTiles[g.airlock]![0]!;
  const speed = (u: Unit): number => 2 + 3 * n(u, 'motor');
  const fit = crew.filter((u) => n(u, 'air') > 0);
  const leader = (fit.length ? fit : crew).slice().sort((a, b) => way(helm)(a.at) / speed(a) - way(helm)(b.at) / speed(b))[0] ?? null;
  // Rooms nobody has looked into, and rooms behind a lock while people are missing.
  const jobs = new Map<string, number>();
  if (leader && s.order === null) {
    const spare = s.clock - Math.ceil(way(helm)(leader.at) / speed(leader) / 2);
    const goals = unaccounted(s) > 0 && spare > 3 ? s.rooms.flatMap((r, i) => (r.seen || i === g.bridge ? [] : [g.roomTiles[i]!.find((t) => !g.low[t])!])) : [];
    for (const u of crew) {
      if (u === leader || !goals.length || !n(u, 'air')) continue;
      goals.sort((a, b) => way(a)(u.at) - way(b)(u.at));
      if (way(goals[0]!)(u.at) < 22) jobs.set(u.id, goals.shift()!);
    }
  }
  return { way, helm, port, leader: leader?.id ?? null, jobs, seen: new Set(s.rooms.filter((r) => r.seen).map((r) => r.id)) };
}

const WORTH: Record<FileKind, number> = { air: 5, light: 3, motor: 4, eye: 3, lock: 0, guest: -40 };

/** What the players think things are worth. W='{"file":4}' to try others. */
const W = { down: 22, file: 3, motor: 3, stall: 3, hold: 1, near: 5, press: 90, free: 0, ...(JSON.parse(process.env.W ?? '{}') as Record<string, number>) };

/** How good things look after our turn, by what the desk sees. */
function judge(s: State, f: Forecast, p: Plan, bot: Bot): number {
  let v = 0;
  const g = gridOf(s.deck);
  const crew = crewOf(s), foes = foesOf(s);
  const signed = new Set(f.threats.filter((t) => t.signs).map((t) => t.victim));
  for (const u of crew) {
    v += 120;
    if (signed.has(u.id)) v -= 90;
    const left = f.left[u.id] ?? [];
    const own: Partial<Record<FileKind, number>> = {};
    left.forEach((x) => { const k = (own[x.kind] = (own[x.kind] ?? 0) + 1); v += (WORTH[x.kind] / k) + 2.5; });
    if (left.length === 0) v -= 25;
    if (u.files.some((x) => x.kind === 'lock')) v -= 20;
    const c = f.choking[u.id];
    if (c !== undefined) v -= 70 / c;
    // Standing next to one that can still act is only worth it when it is stopped this turn.
    for (const e of foes) {
      const d = dist(u.at, e.at), depth = e.files.length - 1;
      if (bot === 'sensible' && d > s.rules.reach && d < 8) v -= depth > 1 ? 1 : 0;
    }
    const goal = s.order === 'burn' ? p.port : u.id === p.leader ? p.helm : p.jobs.get(u.id);
    if (goal !== undefined) {
      const far = p.way(goal)(u.at), pace = 2 + 3 * n(u, 'motor');
      const weight = s.order === 'burn' ? 9 : u.id === p.leader ? 6 + W.press / Math.max(1, s.clock) : 3;
      v -= weight * (far / pace);
      if (u.id === p.leader && s.order === null && far === 0) v += 30;
      if (s.order === 'burn' && g.room[idx(g, u.at)] === g.airlock) v += 25;
      if (u.id === p.leader && s.order === null && far / pace / 2 > s.clock - 1.5) v -= 30;
    } else if (p.leader) {
      const l = s.units.find((x) => x.id === p.leader)!;
      v -= 1.5 * Math.max(0, p.way(idx(g, l.at))(u.at) - 9) / (2 + 3 * n(u, 'motor'));
    }
    v += u.rounds * (bot === 'shooter' ? 0 : 5);
  }
  for (const e of s.units) {
    if (e.kind !== 'standing' || e.last !== 'STANDING' || e.still) continue;
    v -= W.down + (e.inSight ? W.file * e.files.length + W.motor * n(e, 'motor') - (e.files[0]!.kind === 'lock' ? W.stall + W.file : 0) : 6);
    // Hands near it, which can empty it next turn: many against one is how it is done.
    if (W.near && e.inSight && e.alive === null) { const hands = crew.filter((u) => u.ap + (f.left[u.id]?.length ?? 0) > 0 && dist(u.at, e.at) <= s.rules.reach + 3).length; v += W.near * Math.min(3, hands); }
    if (e.alive !== null) v -= 30;
  }
  for (const r of s.rooms) if (p.seen.has(r.id) && r.files.some((x) => x.kind === 'guest')) {
    // Out of a suit and into a room is worth it, unless a body lies there to stand up again.
    const i = s.rooms.indexOf(r);
    v -= 7 + (r.files.some((x) => x.kind === 'eye') ? 5 : 0) + (s.rules.signing && s.units.some((u) => u.kind === 'body' && u.last === 'DEAD' && !u.wrecked && g.room[idx(g, u.at)] === i) ? 14 : 0);
  }
  v += s.cage.length * 12;
  v -= 3 * s.rooms.filter((r) => !r.seen).length;
  return v;
}

function options(s: State, p: Plan, bot: Bot): Action[] {
  const out: Action[] = [];
  const g = gridOf(s.deck), foes = foesOf(s);
  for (const u of crewOf(s)) {
    const who = u.id;
    if (u.ap <= 0 && u.free < 0.5) continue;
    const walks = walkable(s, who);
    const goal = s.order === 'burn' ? p.port : who === p.leader ? p.helm : p.jobs.get(who) ?? idx(g, s.units.find((x) => x.id === p.leader)?.at ?? u.at);
    const near = (t: Tile): number => p.way(goal)(t);
    const add = (list: typeof walks, k: number): void => { for (const w of list.slice(0, k)) if (!out.some((a) => a.t === 'walk' && a.who === who && a.to[0] === w.at[0] && a.to[1] === w.at[1])) out.push({ t: 'walk', who, to: w.at }); };
    add([...walks].sort((a, b) => near(a.at) - near(b.at)), 3);
    if (foes.length && bot !== 'careless') {
      const least = (t: Tile): number => Math.min(...foes.map((e) => dist(e.at, t)));
      add([...walks].sort((a, b) => least(b.at) - least(a.at)), 2);
      for (const e of foes.slice(0, 3)) {
        const s2 = walks.filter((w) => dist(w.at, e.at) <= s.rules.reach && sees(s, { ...u, at: w.at }, e.at));
        add(s2.sort((a, b) => dist(b.at, e.at) - dist(a.at, e.at)), 1);
        add(s2.filter((w) => dist(w.at, e.at) === 1), 1);
      }
    }
    if (bot === 'sensible' && u.files.length < 5) {
      for (const k of knownUnits(s)) if (k.status === 'DEAD') add(walks.filter((w) => dist(w.at, k.at) <= 2 && lit(s, k.at)).sort((a, b) => near(a.at) - near(b.at)), 1);
    }
    if (u.ap <= 0) continue;
    for (const e of foes) if (odds(s, who, e.id) !== null) out.push({ t: 'shoot', who, target: e.id });
    if (bot === 'sensible') out.push({ t: 'hold', who });
    if (bot !== 'dark' && !u.lamp) out.push({ t: 'lamp', who, on: true });
    for (const ref of reach(s, who)) {
      if ('cage' in ref || !knownFolder(s, ref)) continue;
      const v = 'unit' in ref ? s.units.find((x) => x.id === ref.unit)! : null;
      if (bot === 'careless' && v?.kind !== 'standing' && !('room' in ref)) continue;
      const files = v ? v.files : 'room' in ref ? s.rooms.find((x) => x.id === ref.room)!.files : [];
      const from = v?.kind === 'standing' ? files.slice(0, 1) : files.filter((x, i) => files.findIndex((y) => y.kind === x.kind) === i);
      for (const x of from) {
        if (v?.kind === 'crew' && x.kind !== 'air' && !(v === u && n(v, x.kind) > 1)) continue;
        let floor = false;
        for (const to of dropTargets(s, x.id)) {
          const t = 'unit' in to ? s.units.find((y) => y.id === to.unit)! : null;
          if (x.kind === 'lock' ? t?.kind === 'crew' : t && t.kind !== 'crew') continue;
          if (x.kind !== 'lock' && x.kind !== 'guest' && !t && v?.kind !== 'standing') continue;
          // One room is as good as another for anything but a guest.
          if (!t && x.kind !== 'guest' && 'room' in to) { if (floor || (x.kind === 'lock' && 'room' in ref && v === null && to.room === s.deck.rooms[g.bridge]!.id)) continue; floor = true; }
          out.push({ t: 'file', who, file: x.id, to });
        }
      }
    }
  }
  return out.filter((a) => why(s, a) === null);
}

interface Tick { n: number; picks: number; real: number }
export function choose(s: State, bot: Bot, tick: Tick): Action {
  const crew = crewOf(s);
  if (s.order === 'dock' && (why(s, { t: 'ride' }) === null || bot === 'careless')) return why(s, { t: 'ride' }) === null ? { t: 'ride' } : { t: 'end' };
  if (bot === 'dark') { const u = crew.find((x) => why(s, { t: 'lamp', who: x.id, on: false }) === null); if (u) return { t: 'lamp', who: u.id, on: false }; }
  const p = planFor(s);
  const now = forecast(s, null);
  const pilot = crew.find((u) => why(s, { t: 'order', who: u.id, order: 'dock' }) === null);
  if (pilot && (!now.threats.some((t) => t.victim) || s.clock <= 4 || bot === 'careless')) {
    const risk = guestsKnown(s) + unaccounted(s) * 0.5;
    const late = crew.some((u) => p.way(p.port)(u.at) / 2 > (s.rules.burnTurns - 1) * 2 * (2 + 3 * n(u, 'motor')));
    if (s.order === null) return { t: 'order', who: pilot.id, order: risk < 1.5 || late || bot === 'careless' ? 'dock' : 'burn' };
  }
  if (bot === 'shooter') {
    const shots = crew.flatMap((u) => foesOf(s).map((e) => ({ u, e, o: why(s, { t: 'shoot', who: u.id, target: e.id }) === null ? odds(s, u.id, e.id) ?? 0 : 0 }))).filter((x) => x.o >= 35).sort((a, b) => b.o - a.o)[0];
    if (shots) return { t: 'shoot', who: shots.u.id, target: shots.e.id };
  }
  if (bot === 'careless') {
    // Straight to the helm, taking what is in the way.
    const c = options(s, p, bot).filter((a) => a.t !== 'shoot' && a.t !== 'hold');
    const best = c.map((a) => ({ a, v: judge(imagine(s, a), { ...now, threats: [], choking: {} }, p, bot) })).sort((x, y) => y.v - x.v)[0];
    return best && best.v > judge(s, { ...now, threats: [], choking: {} }, p, bot) + 0.05 && tick.n++ < 40 ? best.a : { t: 'end' };
  }
  const base = judge(s, now, p, bot);
  let best: { a: Action; v: number } = { a: { t: 'end' }, v: base + 0.3 };
  const gains = new Map<string, number>();
  for (const a of options(s, p, bot)) {
    let v: number;
    if (a.t === 'shoot') {
      const o = odds(s, a.who, a.target)! / 100, hit = imagine(s, a, true), miss = imagine(s, a, false);
      v = o * judge(hit, forecast(hit, null), p, bot) + (1 - o) * judge(miss, forecast(miss, null), p, bot);
      const quiet = now.heard.length === 0;
      if (!quiet) v -= 3 * unaccounted(s);
    } else {
      const t = imagine(s, a);
      // A lock taken out of a room, or put into one, changes the way.
      const moved = a.t === 'file' && [...s.rooms, ...s.units].some((r) => r.files.some((x) => x.id === a.file && x.kind === 'lock'));
      v = judge(t, forecast(t, null), moved ? { ...p, way: wayTo(t) } : p, bot) - 0.3;
      if (a.t === 'hold') v += foesOf(s).some((e) => crew.some((u) => dist(u.at, e.at) > 4)) ? W.hold : -2;
      // The hand that takes the top now leaves the next file for the next hand.
      if (a.t === 'walk') { const u = t.units.find((x) => x.id === a.who)!; if (u.ap > 0 && !u.took) for (const e of foesOf(t)) if (dist(u.at, e.at) <= (e.files[0]!.kind === 'guest' ? 1 : s.rules.reach) && odds(t, u.id, e.id) !== null) { v += e.files[0]!.kind === 'guest' ? 26 : 7; break; } }
    }
    if (v > best.v) best = { a, v };
    if ('who' in a) { const key = `${a.who}/${a.t}/${a.t === 'file' ? a.file : a.t === 'shoot' ? a.target : ''}`; gains.set(key, Math.max(gains.get(key) ?? 0, v - base)); }
  }
  if (best.a.t !== 'end') { tick.picks++; if ([...gains.values()].filter((x) => x >= 0.9 * (best.v - base)).length > 1) tick.real++; }
  return best.a;
}

export interface Game { bot: Bot; ship: string; end: string; won: boolean; clean: boolean; home: number; joined: number; dead: number; lostFiles: number; taken: number; pulled: number; turns: number; helmTurn: number | null; guestAtHelm: boolean | null; docked: number; caged: number; ms: number; picks: number; real: number; quiet: number; contact: number | null; locks: number; shots: number; late: number; back: number }

export function run(setup: MissionSetup, bot: Bot, ship: string, watch?: (s: State, a: Action) => void): Game {
  let s = createMission(setup);
  const start = performance.now();
  const g: Game = { bot, ship, end: 'open', won: false, clean: false, home: 0, joined: 0, dead: 0, lostFiles: 0, taken: 0, pulled: 0, turns: 0, helmTurn: null, guestAtHelm: null, docked: 0, caged: 0, ms: 0, picks: 0, real: 0, quiet: 0, contact: null, locks: 0, shots: 0, late: 0, back: 0 };
  const stolen = new Set<number>();
  const tick: Tick = { n: 0, picks: 0, real: 0 };
  for (let i = 0, here = 0; i < 600 && s.phase !== 'over'; i++) {
    const a: Action = here++ > 24 ? { t: 'end' } : choose(s, bot, tick);
    watch?.(s, a);
    if (a.t === 'order') { g.helmTurn = s.turn; g.guestAtHelm = guestsKnown(s) + unaccounted(s) > 0; }
    const foe = s.units.some((u) => u.kind === 'standing' && u.inSight && !u.still);
    if (foe) g.contact ??= s.turn;
    if (a.t === 'shoot') g.shots++;
    if (a.t === 'file' && s.units.some((u) => u.files.some((f) => f.id === a.file && f.kind === 'lock') || (('unit' in a.to) && u.id === a.to.unit && u.kind === 'standing'))) g.locks++;
    if (a.t === 'end') { here = 0; tick.n = 0; if (s.turn > 3 && s.order === null && !foe && !s.lost.length && !sounds(s).length) g.quiet++; }
    const r = apply(s, a);
    for (const e of r.events) {
      if (e.t === 'file' && e.how === 'taken' && 'unit' in e.from && setup.team.some((t) => t.id === (e.from as { unit: string }).unit)) { g.taken++; stolen.add(e.file.id); if (s.order) g.late++; }
      if (e.t === 'file' && e.how === 'steal') g.back++;
      if (e.t === 'fall') g.pulled++;
      if (e.t === 'join') g.joined++;
    }
    s = r.state;
  }
  const team = setup.team.map((t) => t.id), res = s.result!;
  g.turns = s.turn; g.picks = tick.picks; g.real = tick.real;
  g.end = res.end;
  const kept = new Set(s.units.filter((u) => res.home.includes(u.id)).flatMap((u) => u.files.map((f) => f.id)));
  g.lostFiles = [...stolen].filter((f) => !kept.has(f)).length;
  g.home = res.home.filter((h) => team.includes(h)).length;
  g.dead = team.length - g.home;
  g.docked = res.docked.length; g.caged = res.caged;
  g.won = res.end !== 'lost' && g.home >= Math.min(2, team.length);
  g.clean = g.won && g.docked <= 1;
  g.ms = performance.now() - start;
  return g;
}

export function shipSetup(ship: number, seed: number): MissionSetup {
  const c = { ...newCampaign(seed), ship };
  const extra: FileKind[] = ship ? ['eye', 'motor', 'air'] : ['motor', 'light', 'air'];
  // The first ship is always the same; who carries what is not.
  for (let i = 2, k = seed; i > 0; i--) { const j = k % (i + 1); k = (k / (i + 1)) | 0; [extra[i], extra[j]] = [extra[j]!, extra[i]!]; }
  const made = storySetup(c, c.roster.slice(0, 3).map((p, i) => ({ person: p.id, files: [extra[i]!, 'light', 'motor', 'air'] })));
  if (process.env.CLOCK) made.clock += Number(process.env.CLOCK);
  return process.env.RULES ? { ...made, rules: { ...made.rules, ...(JSON.parse(process.env.RULES) as Partial<MissionSetup['rules']>) } } : made;
}

export function table(games: Game[]): string {
  const pc = (list: Game[], f: (g: Game) => boolean): string => `${Math.round((100 * list.filter(f).length) / Math.max(1, list.length))}%`.padStart(6);
  const av = (list: Game[], f: (g: Game) => number | null): string => { const x = list.map(f).filter((y): y is number => y !== null); return (x.reduce((a, b) => a + b, 0) / Math.max(1, x.length)).toFixed(1).padStart(6); };
  const rows = ['ship           bot       games    won   clean  all home  lost 1+ taken  net   falls joined  helm t  guest left  docked  choice quiet contact shots locks  late  back  end d/b/l'];
  for (const ship of [...new Set(games.map((g) => g.ship))]) for (const bot of BOTS) {
    const l = games.filter((g) => g.ship === ship && g.bot === bot), helm = l.filter((g) => g.helmTurn !== null);
    if (l.length) rows.push(`${ship.padEnd(13)} ${bot.padEnd(9)}${String(l.length).padStart(4)}  ${pc(l, (g) => g.won)}  ${pc(l, (g) => g.clean)}  ${pc(l, (g) => g.end !== 'lost' && g.dead === 0)}  ${pc(l, (g) => g.taken > 0)} ${av(l, (g) => g.taken)} ${av(l, (g) => g.lostFiles)} ${av(l, (g) => g.pulled)} ${av(l, (g) => g.joined)}  ${av(l, (g) => g.helmTurn)}      ${pc(helm, (g) => g.guestAtHelm === true)}  ${av(l, (g) => g.docked)}  ${`${Math.round((100 * l.reduce((n, g) => n + g.real, 0)) / Math.max(1, l.reduce((n, g) => n + g.picks, 0)))}%`.padStart(6)} ${av(l, (g) => g.quiet)} ${av(l, (g) => g.contact)} ${av(l, (g) => g.shots)} ${av(l, (g) => g.locks)} ${av(l, (g) => g.late)} ${av(l, (g) => g.back)}  ${['docked', 'burned', 'lost'].map((e) => l.filter((g) => g.end === e).length).join('/')}`);
  }
  return rows.join('\n');
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  // Stops after TIME seconds (default 50) and says how many games each line has.
  const count = Number(process.argv[2] ?? 20), only = process.argv[3], until = Date.now() + 1000 * Number(process.env.TIME ?? 50);
  const bots = (process.env.BOTS?.split(',') as Bot[] | undefined) ?? BOTS;
  const games: Game[] = [];
  const from = Number(process.env.FROM ?? 0);
  for (let k = from; k < from + count && Date.now() < until; k++) SHIPS.forEach((ship, i) => { if (!only || only.split(',').includes(ship)) for (const bot of bots) games.push(run({ ...shipSetup(i, 1000 + k), seed: 77 + k }, bot, ship)); });
  console.log(table(games));
}
