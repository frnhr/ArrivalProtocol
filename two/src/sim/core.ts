// The mission: how it begins, what may be done, what doing it changes. Never touches the state it is given.
import { atPanel, at, breathing, budget, byId, count, has, heardNow, living, look, notice, ourCamera, roomOf, soundZone, spread, sunMask, beside, type Ctx } from './know';
import { HALF, dist, doorBetween, gridOf, idx, inside, line, locked, paths, stepCost, tileOf, touching, trace } from './grid';
import { breatheAgain, carry, die, dropToFloor, folderOf, openDoor, sameRef, shutDoor, whereIs } from './files';
import { answer, blockers, order as actingOrder, roomsSign, Segments, takeTurn } from './enemy';
import { fire, odds } from './shot';
import type { Action, File, FileKind, FolderRef, MissionSetup, Result, Rules, State, Step, Tile, Unit, UnitSpec } from './types';

export const SUIT_SLOTS = 5;
export const ROOM_SLOTS = 6;
export const RULES: Rules = { rounds: 1, reach: 3, walk: 2, perMotor: 3, lampRange: 5, burnTurns: 5, breath: 3, hold: false, rollCall: 3, signing: false };

export function createMission(setup: MissionSetup): State {
  const { deck } = setup;
  const g = gridOf(deck);
  let next = 1;
  const make = (kinds: readonly FileKind[]): File[] => kinds.map((kind) => ({ id: next++, kind }));
  const base = (id: string, name: string, tile: Tile, face: Unit['face'], files: readonly FileKind[]): Unit => {
    if (!inside(g, tile) || g.low[idx(g, tile)]) throw new Error(`${deck.id}: ${id} stands outside the deck or in a prop at ${tile[0]},${tile[1]}`);
    return {
      id, name, kind: 'crew', at: [tile[0], tile[1]], face, files: make(files), slots: Math.max(SUIT_SLOTS, files.length), ap: 0, rounds: 0, lamp: false,
      acted: false, took: false, hold: false, breath: null, alive: null, manifest: false, ours: false, wrecked: false, found: false,
      look: 'team', aware: false, goal: null, called: false, stalled: 0, inSight: false, last: null, lastAt: null, free: 0, lived: true,
    };
  };
  const team = setup.team.map((p): Unit => ({
    ...base(p.id, p.name, p.at, p.face, p.files), rounds: setup.rules.rounds, ap: 2, lamp: true, ours: true,
  }));
  const others = setup.units.map((p: UnitSpec): Unit => ({
    ...base(p.id, p.name, p.at, p.face, p.files), kind: p.kind, manifest: true, ours: p.ours ?? false, look: p.look, ...(p.still ? { still: true } : {}),
    lamp: p.kind === 'standing', lived: p.kind === 'survivor',
  }));
  for (const u of others) if ((u.kind === 'standing') !== has(u.files, 'guest')) throw new Error(`${deck.id}: ${u.id} is ${u.kind} and ${u.kind === 'standing' ? 'has no' : 'has a'} guest`);
  const s: State = {
    deck, seed: setup.seed, rolls: 0, nextFile: 0, turn: 1, clock: setup.clock, phase: 'ours',
    units: [...team, ...others],
    rooms: deck.rooms.map((r) => ({ id: r.id, files: make(setup.rooms[r.id] ?? []), slots: ROOM_SLOTS, filling: 0, seen: false })),
    doors: deck.doors.map((d) => ({ id: d.id, open: false })),
    cage: [], cageSlots: setup.cageSlots, order: null, orderTurn: null,
    sunPhase: setup.sun.phase, sunCycle: setup.sun.cycle, sunOn: setup.sun.on,
    visible: [], explored: new Array<boolean>(g.w * g.h).fill(false), lost: [], rules: { ...setup.rules }, result: null,
  };
  s.nextFile = next;
  const c = context(s);
  for (const u of s.units) if (u.kind === 'crew') throwLock(c, u);
  look(c);
  notice(c);
  return s;
}

export const context = (s: State): Ctx => ({ s, ev: [], quiet: false, ghosts: null, theirs: false });

const copyFiles = (files: readonly File[]): File[] => files.slice();
export function clone(s: State): State {
  return {
    ...s,
    units: s.units.map((u) => ({ ...u, files: copyFiles(u.files) })),
    rooms: s.rooms.map((r) => ({ ...r, files: copyFiles(r.files) })),
    doors: s.doors.map((d) => ({ ...d })),
    cage: copyFiles(s.cage),
    explored: s.explored.slice(),
    lost: s.lost.map((l) => ({ ...l })),
  };
}

// ---------------------------------------------------------------- what may be done

/** Every way this person can walk now: for nothing with what is left of a broken-off walk, or with one action. */
export function ways(s: State, u: Unit): { free: ReturnType<typeof paths> | null; paid: ReturnType<typeof paths> | null; freeMax: number; paidMax: number } {
  // People the desk has not seen are not marked as in the way: that would give them away.
  const block = blockers(s, u, (o) => o.inSight);
  const freeMax = Math.floor(u.free * HALF), paidMax = budget(s, u);
  return {
    freeMax, paidMax,
    free: freeMax > 0 ? paths(s, at(s, u), block, freeMax) : null,
    paid: u.ap > 0 ? paths(s, at(s, u), block, paidMax) : null,
  };
}

/** Turns until she can be ridden in after `dock`. */
export const rideIn = (s: State): number => (s.orderTurn === null ? 0 : Math.max(0, s.orderTurn + (s.rules.dockTurns ?? 0) - s.turn));

const sealed = (u: Unit): boolean => has(u.files, 'lock');

/** Can this person put a hand (or a link) on this folder? */
export function reachWhy(s: State, u: Unit, ref: FolderRef): string | null {
  if ('cage' in ref) return null;
  if ('room' in ref) {
    const r = s.rooms.findIndex((x) => x.id === ref.room);
    if (r < 0) return 'No such room';
    return atPanel(s, u, r) || ourCamera(s.rooms[r]!) ? null : 'Stand in the room or at its door';
  }
  const v = byId(s, ref.unit);
  if (!v) return 'No such suit';
  if (v === u) return null;
  if (!v.inSight) return 'Not in sight';
  if (dist(u.at, v.at) > s.rules.reach) return 'Too far';
  return line(s, at(s, u), at(s, v)) ? null : 'No line of sight';
}

function takeWhy(s: State, u: Unit, src: NonNullable<ReturnType<typeof whereIs>>): string | null {
  if ('cage' in src.ref) return 'The cage stays shut';
  const no = reachWhy(s, u, src.ref);
  if (no) return no;
  if ('unit' in src.ref) {
    const v = byId(s, src.ref.unit)!;
    if (v.kind === 'standing') {
      if (src.index > 0) return 'Only the top file';
      if (u.took) return 'One file a turn from the standing';
      if (src.file.kind === 'guest' && !touching(s, at(s, u), at(s, v))) return 'Guest needs a hand on the suit: stand next to it';
    }
  } else if (src.file.kind === 'guest') {
    const room = src.ref.room;
    if (!atPanel(s, u, s.rooms.findIndex((r) => r.id === room))) return 'Guest needs a hand on the panel';
  }
  return null;
}

function putWhy(s: State, file: File, from: FolderRef, to: FolderRef): string | null {
  const b = folderOf(s, to);
  if (!b) return 'No such folder';
  if ('cage' in to && file.kind !== 'guest') return 'The cage only takes guest';
  if (file.kind === 'guest' && 'unit' in to) return 'Guest goes into a room or the cage';
  if (sameRef(from, to)) return null;
  if (file.kind === 'lock' && 'unit' in to && byId(s, to.unit)!.threw === s.turn - 1) return 'It threw one off last turn';
  if (!('cage' in to) && !s.units.some((p) => p.kind === 'crew' && reachWhy(s, p, to) === null)) return 'Nobody can reach that folder';
  return b.files.length >= b.slots ? 'The folder is full' : null;
}

export function why(s: State, a: Action): string | null {
  if (s.phase !== 'ours') return s.phase === 'over' ? 'It is over' : 'Not our turn';
  if (a.t === 'end') return null;
  if (a.t === 'ride') {
    if (s.order !== 'dock') return 'No order to dock';
    const wait = rideIn(s);
    return wait > 0 ? `Lining up: ${wait} more ${wait === 1 ? 'turn' : 'turns'}` : null;
  }
  const u = byId(s, a.who);
  if (!u || u.kind !== 'crew') return 'Not one of ours';
  if (sealed(u)) return 'The joints are sealed';
  if (a.t === 'lamp') {
    if (!has(u.files, 'light')) return 'No light in the suit';
    if (u.acted) return 'Only before the first action';
    return u.lamp === a.on ? (a.on ? 'Already on' : 'Already off') : null;
  }
  if (a.t === 'door') {
    const g = gridOf(s.deck);
    const i = s.doors.findIndex((d) => d.id === a.door);
    if (i < 0) return 'No such door';
    const d = g.doorTiles[i]!;
    if (!beside(g, at(s, u), d.a) && !beside(g, at(s, u), d.b)) return 'Stand next to the door';
    if (s.doors[i]!.open) return 'Already open';
    return locked(s, i) ? 'Locked' : null;
  }
  if (a.t === 'walk') {
    const g = gridOf(s.deck);
    if (!inside(g, a.to)) return 'Outside the hull';
    const t = idx(g, a.to);
    if (g.low[t]) return 'Something stands there';
    if (t === at(s, u)) return 'Already there';
    if (s.units.some((o) => o !== u && o.inSight && o.kind !== 'body' && at(s, o) === t)) return 'Someone stands there';
    if (u.ap <= 0 && u.free < 0.5) return 'No actions left';
    const w = ways(s, u);
    return (w.free && w.free.cost[t]! >= 0) || (w.paid && w.paid.cost[t]! >= 0) ? null : 'Too far';
  }
  if (u.ap <= 0) return 'No actions left';
  switch (a.t) {
    case 'file': {
      const src = whereIs(s, a.file);
      if (!src || ('unit' in src.ref && !byId(s, src.ref.unit)!.inSight)) return 'Not in sight';
      const no = takeWhy(s, u, src);
      if (no) return no;
      if (sameRef(src.ref, a.to)) {
        if ('unit' in src.ref && byId(s, src.ref.unit)!.kind === 'standing') return 'Already there';
        const len = folderOf(s, a.to)!.files.length, to = a.index ?? 0;
        return to === src.index || to < 0 || to >= len || !Number.isInteger(to) ? 'Already there' : null;
      }
      if (a.index) return 'A file lands on top';
      return putWhy(s, src.file, src.ref, a.to);
    }
    case 'shoot': {
      const v = byId(s, a.target);
      if (!v || !v.inSight) return 'Not in sight';
      if (v.kind !== 'standing') return 'Not a standing suit';
      if (u.rounds <= 0) return 'No rounds left';
      if (!line(s, at(s, u), at(s, v))) return 'No line of sight';
      return odds(s, u.id, v.id) === null ? 'Not lit' : null;
    }
    case 'hold':
      if (!s.rules.hold) return 'Not trained for this yet';
      if (u.hold) return 'Already holding';
      return u.rounds > 0 ? null : 'No rounds left';
    case 'order': {
      if (s.order) return 'The order is given';
      const g = gridOf(s.deck);
      return g.room[at(s, u)] === g.bridge && dist(u.at, s.deck.helm) <= 1 && line(s, at(s, u), g.helm) ? null : 'Stand at the helm';
    }
  }
}

// ---------------------------------------------------------------- doing it

export function apply(state: State, a: Action): Step {
  const no = why(state, a);
  if (no) throw new Error(`${a.t}: ${no}`);
  const c = context(clone(state));
  perform(c, a, null);
  return { state: c.s, events: c.ev };
}

/** `hit`: how a shot ends when it is only imagined; null rolls. */
export function perform(c: Ctx, a: Action, hit: boolean | null): void {
  const { s } = c;
  const heard = c.ghosts ? null : heardNow(s);
  const g = gridOf(s.deck);
  if (a.t === 'end') endTurn(c);
  else if (a.t === 'ride') finish(c);
  else {
    const u = byId(s, a.who)!;
    switch (a.t) {
      case 'walk': walk(c, u, idx(g, a.to)); break;
      case 'lamp':
        u.lamp = a.on;
        c.ev.push({ t: 'lamp', who: u.id, on: a.on });
        break;
      case 'door': openDoor(c, s.doors.findIndex((d) => d.id === a.door)); break;
      case 'file': {
        const src = whereIs(s, a.file)!;
        spend(u);
        const from = 'unit' in src.ref ? byId(s, src.ref.unit)! : null;
        const steal = from?.kind === 'standing';
        if (steal) u.took = true;
        face(u, 'unit' in src.ref && from !== u ? from!.at : null);
        carry(c, src.file, src.ref, a.to, u.id, steal ? 'steal' : 'move', a.index ?? 0);
        break;
      }
      case 'shoot': {
        const v = byId(s, a.target)!;
        spend(u);
        // Shooting ends that person's turn.
        u.ap = 0;
        face(u, v.at);
        const heard = fire(c, u, v, 0, hit);
        look(c);
        const loud = soundZone(s, g.room[at(s, u)]!).size > 0, locks = s.doors.map((_, i) => locked(s, i)), motors = motorsNow(s);
        c.theirs = true;
        answer(c, heard);
        // The desk knows that a shot in air is answered, not by whom.
        if (loud && !c.ghosts) spread(s, locks, motors, 1);
        c.theirs = false;
        break;
      }
      case 'hold':
        spend(u);
        u.hold = true;
        c.ev.push({ t: 'hold', who: u.id });
        break;
      case 'order':
        spend(u);
        s.order = a.order;
        s.orderTurn = s.turn;
        if (a.order === 'burn') s.clock = s.rules.burnTurns;
        for (const o of s.units) o.free = 0;
        c.ev.push({ t: 'order', order: a.order });
        break;
    }
    if (a.t !== 'walk') { look(c); notice(c); }
  }
  if (heard) tellHeard(c, heard);
}

function spend(u: Unit): void { u.ap--; u.acted = true; u.free = 0; }

function face(u: Unit, to: Tile | null): void {
  if (!to) return;
  const dx = to[0] - u.at[0], dy = to[1] - u.at[1];
  if (dx || dy) u.face = Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 0 : 2) : dy > 0 ? 1 : 3;
}

function tellHeard(c: Ctx, before: Map<string, number>): void {
  if (c.s.phase === 'over') return;
  for (const [who, room] of heardNow(c.s)) if (before.get(who) !== room) c.ev.push({ t: 'hear', room: c.s.rooms[room]!.id, who });
}

function walk(c: Ctx, u: Unit, to: number): void {
  const { s } = c;
  const g = gridOf(s.deck);
  const w = ways(s, u);
  const isFree = w.free !== null && w.free.cost[to]! >= 0;
  const path = trace(isFree ? w.free! : w.paid!, to);
  let left = isFree ? w.freeMax : w.paidMax;
  if (!isFree) u.ap--;
  u.acted = true;
  u.free = 0;
  const seg = new Segments(c, u);
  let stopped = false;
  for (let i = 1; i < path.length && !stopped; i++) {
    const a = path[i - 1]!, b = path[i]!;
    const door = doorBetween(g, a, b);
    if (door >= 0 && !s.doors[door]!.open) {
      seg.flush();
      openDoor(c, door);
      stopped = look(c);
      notice(c);
      if (stopped) break;
    }
    if (s.units.some((o) => o !== u && o.kind !== 'body' && !c.ghosts?.has(o.id) && at(s, o) === b)) { stopped = true; break; }
    left -= stepCost(s, g.w, a, b);
    face(u, tileOf(g, b));
    u.at = tileOf(g, b);
    stopped = seg.step(b);
    seg.also(() => notice(c));
  }
  seg.flush();
  if (stopped || isFree) u.free = left / HALF;
}

// ---------------------------------------------------------------- the end of a turn

const motorsNow = (s: State): Map<string, number> => new Map(s.units.filter((u) => u.kind === 'standing').map((u) => [u.id, count(u.files, 'motor')]));

function endTurn(c: Ctx): void {
  const { s } = c;
  s.phase = 'theirs';
  c.theirs = true;
  const held = new Set(s.units.filter((u) => u.alive !== null).map((u) => u.id));
  for (const u of s.units) { u.ap = 0; u.free = 0; }
  c.ev.push({ t: 'turn', whose: 'theirs', turn: s.turn, clock: s.clock });
  const locks = s.doors.map((_, i) => locked(s, i));
  const motors = motorsNow(s);
  for (const u of actingOrder(s, (x) => x.inSight)) if (u.kind === 'standing') takeTurn(c, u, []);
  look(c);
  spread(s, locks, motors);
  c.theirs = false;
  look(c);
  round(c, held);
  if (over(s)) finish(c);
}

const over = (s: State): boolean => s.clock <= 0 || !s.units.some((u) => u.kind === 'crew');

/** `held`: those who were already taken when the turn began; the others keep their full count. */
function round(c: Ctx, held: ReadonlySet<string>): void {
  const { s } = c;
  const g = gridOf(s.deck);
  roomsSign(c);
  if (s.rules.rollCall > 0 && s.turn % s.rules.rollCall === 0) {
    const u = s.units.find((x) => x.kind === 'standing' && x.manifest && x.alive === null && !x.still && !x.aware && !x.called);
    if (u) { u.called = true; if (u.last === 'STANDING') c.ev.push({ t: 'called', who: u.id }); }
  }
  for (const r of s.rooms) {
    if (r.filling > 0 && --r.filling === 0) c.ev.push({ t: 'fill', room: r.id });
  }
  for (const u of s.units) {
    if (u.kind === 'standing' && u.alive !== null) {
      if (held.has(u.id) && --u.alive <= 0) die(c, u, 'guest');
      continue;
    }
    if (!living(u)) continue;
    if (breathing(s, u)) { breatheAgain(c, u); continue; }
    u.breath = u.breath === null ? s.rules.breath : u.breath - 1;
    if (u.breath <= 0) die(c, u, 'air');
    else if (u.inSight) c.ev.push({ t: 'breath', who: u.id, left: u.breath });
  }
  s.doors.forEach((d, i) => {
    if (!d.open) return;
    const t = g.doorTiles[i]!;
    if (!s.units.some((u) => u.kind !== 'body' && (beside(g, at(s, u), t.a) || beside(g, at(s, u), t.b)))) shutDoor(c, i);
  });
  s.clock--;
  if (over(s)) return;
  const sun = sunMask(s, 0) !== null;
  s.turn++;
  s.phase = 'ours';
  if ((sunMask(s, 0) !== null) !== sun) c.ev.push({ t: 'sun', lit: !sun });
  c.ev.push({ t: 'turn', whose: 'ours', turn: s.turn, clock: s.clock });
  for (const u of s.units) {
    if (u.kind !== 'crew') continue;
    u.ap = Math.max(0, 2 - u.stalled);
    u.stalled = 0;
    u.acted = false; u.took = false; u.hold = false; u.free = 0;
    throwLock(c, u);
  }
  look(c);
  notice(c);
}

/** A lock in a suit seals the joints: getting it off costs the turn, and it seals the room it falls in. */
function throwLock(c: Ctx, u: Unit): void {
  const lock = u.files.find((f) => f.kind === 'lock');
  if (!lock) return;
  dropToFloor(c, u, lock);
  u.ap = 0;
}

/** The ship docks, burns home, or falls. */
export function finish(c: Ctx): void {
  const { s } = c;
  const g = gridOf(s.deck);
  const end: Result['end'] = s.order === 'dock' ? 'docked' : s.order === 'burn' ? 'burned' : 'lost';
  const comes = (room: number): boolean => end === 'docked' || (end === 'burned' && room === g.airlock);
  const home: string[] = [], docked: string[] = [], files: FileKind[] = [];
  const loot = (from: readonly File[]): void => { for (const f of from) if (f.kind !== 'guest') files.push(f.kind); };
  for (const u of s.units) {
    const aboard = comes(g.room[at(s, u)]!);
    if (aboard) {
      loot(u.files);
      if (has(u.files, 'guest')) docked.push(u.name);
    }
    if (living(u)) {
      if (aboard) home.push(u.id);
      else die(c, u, 'left');
    } else if (u.alive !== null) die(c, u, 'guest');
  }
  s.rooms.forEach((r, i) => {
    if (!comes(i)) return;
    loot(r.files);
    if (has(r.files, 'guest')) docked.push(s.deck.rooms[i]!.name);
  });
  const result: Result = {
    end, home, dead: s.units.filter((u) => u.lived && !home.includes(u.id)).map((u) => u.id), files,
    caged: end === 'lost' ? 0 : s.cage.length, docked,
  };
  s.phase = 'over';
  s.result = result;
  c.ev.push({ t: 'over', result });
}

export { roomOf };
