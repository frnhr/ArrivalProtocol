// Their turn. No dice: each action is the first line of the list in DESIGN.md that applies.
import { DX, DY, dist, doorBetween, gridOf, locked, paths, stepCost, tileOf, touching, trace } from './grid';
import { carry, dropToFloor, openDoor, roomRef, sign, unitRef } from './files';
import { at, budget, has, litAt, living, look, notice, preySeen, roomOf, seesTile, type Ctx } from './know';
import { fire } from './shot';
import type { File, Side, State, Tile, Unit } from './types';

export interface Deed { by: string; path: number[]; victim: string | null; takes: File[]; signs: boolean }

/** Those on the desk's screen act first, so that a forecast is a promise; then the nearest to a living person. */
export function order(s: State, known: (u: Unit) => boolean): Unit[] {
  const people = s.units.filter(living);
  const near = (u: Unit): number => people.reduce((m, p) => Math.min(m, dist(p.at, u.at)), 999);
  return s.units.filter((u) => u.kind === 'standing' && !u.still)
    .map((u, i) => ({ u, i, k: known(u) ? 0 : 1, d: near(u) }))
    .sort((a, b) => a.k - b.k || a.d - b.d || a.i - b.i)
    .map((x) => x.u);
}

export function takeTurn(c: Ctx, u: Unit, deeds: Deed[]): void {
  const { s } = c;
  let actions = 2 - u.stalled;
  u.stalled = 0;
  const lock = u.files.find((f) => f.kind === 'lock');
  if (lock) { dropToFloor(c, u, lock); u.threw = s.turn; look(c); return; }
  const deed: Deed = { by: u.id, path: [at(s, u)], victim: null, takes: [], signs: false };
  deeds.push(deed);
  // A file is taken only by a suit that begins its turn next to someone: it comes first, and takes next turn. An empty folder it signs at once.
  for (let first = true; actions-- > 0 && u.kind === 'standing' && !has(u.files, 'lock'); first = false) {
    notice(c, u);
    if (!act(c, u, deed, deeds, first ? 'take' : 'sign')) break;
    notice(c, u);
  }
}

/** Whoever heard a shot comes at once: one action, and never a file. The desk is not told of those it cannot see (`ghosts`). */
export function answer(c: Ctx, heard: readonly Unit[]): void {
  for (const u of heard) {
    if (u.kind !== 'standing' || u.stalled || has(u.files, 'lock') || c.ghosts?.has(u.id)) continue;
    const deed: Deed = { by: u.id, path: [at(c.s, u)], victim: null, takes: [], signs: false };
    act(c, u, deed, [deed], 'come');
    notice(c, u);
  }
}

function act(c: Ctx, u: Unit, first: Deed, deeds: Deed[], may: 'take' | 'sign' | 'come'): boolean {
  const { s } = c;
  const g = gridOf(s.deck);
  const here = at(s, u);
  const deedOn = (id: string): Deed => {
    const same = deeds.find((d) => d.by === u.id && (d.victim === id || d.victim === null));
    const d = same ?? { by: u.id, path: [], victim: null, takes: [], signs: false };
    if (!same) deeds.push(d);
    d.victim = id;
    return d;
  };
  // A living person inside only walks: the airlock is all the guest wants of them.
  if (u.alive === null) {
    const reach = s.units.filter((p) => living(p) && touching(s, here, at(s, p)))
      .sort((a, b) => straight(u, a) - straight(u, b));
    const prey = reach[0];
    if (prey) {
      turnTo(u, prey.at);
      const d = deedOn(prey.id);
      const file = prey.files[0];
      if (may === 'come' || (file && may === 'sign')) return false;
      if (!file) { d.signs = true; sign(c, prey, u.id); look(c); return true; }
      d.takes.push(file);
      const room = roomOf(s, u);
      const fits = u.files.length < u.slots;
      carry(c, file, unitRef(prey), fits ? unitRef(u) : roomRef(room), u.id, 'taken', 0, prey.inSight || u.inSight);
      look(c);
      return true;
    }
    const seen = preySeen(s, u);
    if (seen.length && approach(c, u, seen, first)) return true;
    if (s.rules.signing) {
      const body = s.units.find((b) => canStand(s, b) && touching(s, here, at(s, b)));
      if (body) {
        turnTo(u, body.at);
        const d = deedOn(body.id);
        d.signs = true;
        sign(c, body, u.id);
        look(c);
        return true;
      }
    }
    if (u.goal && !seen.length) {
      if (goTo(c, u, u.goal[1] * g.w + u.goal[0], first)) return true;
      u.goal = null;
      if (u.aware) u.aware = false;
    }
  }
  if (u.called && g.airlock >= 0 && g.room[here] !== g.airlock) return walkToAirlock(c, u, first);
  return false;
}

const straight = (u: Unit, p: Unit): number => Math.abs(u.at[0] - p.at[0]) + Math.abs(u.at[1] - p.at[1]);
/** A body gets up only if it is whole, has room for one more file, and nobody stands on it. */
const canStand = (s: State, b: Unit): boolean =>
  b.kind === 'body' && !b.wrecked && b.files.length < b.slots && !s.units.some((o) => o.kind !== 'body' && at(s, o) === at(s, b));

function turnTo(u: Unit, to: Tile): void {
  const dx = to[0] - u.at[0], dy = to[1] - u.at[1];
  if (dx || dy) u.face = (Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? 0 : 2) : dy > 0 ? 1 : 3) as Side;
}

export function blockers(s: State, me: Unit, counts: (o: Unit) => boolean): Uint8Array {
  const g = gridOf(s.deck);
  const out = new Uint8Array(g.w * g.h);
  for (const o of s.units) if (o !== me && o.kind !== 'body' && counts(o)) out[at(s, o)] = 1;
  return out;
}

/** Tiles from which someone on `t` can be touched, a closed door counting as open. */
function around(s: State, t: number): number[] {
  const g = gridOf(s.deck);
  const out: number[] = [];
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const x = (t % g.w) + dx, y = ((t / g.w) | 0) + dy;
    if ((!dx && !dy) || x < 0 || y < 0 || x >= g.w || y >= g.h) continue;
    const n = y * g.w + x;
    if (g.room[n]! < 0 || g.low[n]) continue;
    const door = dx && dy ? -1 : doorBetween(g, n, t);
    if (door >= 0 ? !locked(s, door) : touching(s, n, t)) out.push(n);
  }
  return out;
}

/** Walk to the nearest of them, by the way it has to go, and stop next to them. */
function approach(c: Ctx, u: Unit, seen: Unit[], deed: Deed): boolean {
  const { s } = c;
  const g = gridOf(s.deck);
  const free = paths(s, at(s, u), blockers(s, u, () => true), 1e6);
  let best: { cost: number; to: number; prey: Unit } | null = null;
  const pick = (p: typeof free): void => {
    for (const prey of seen) for (const t of around(s, at(s, prey))) {
      if (p.cost[t]! < 0) continue;
      // Of equally near places it takes the one straight in front.
      const cost = p.cost[t]! + (t % g.w === prey.at[0] || ((t / g.w) | 0) === prey.at[1] ? 0 : 0.5);
      if (!best || cost < best.cost) best = { cost, to: t, prey };
    }
  };
  pick(free);
  let via = free;
  if (!best) {
    via = paths(s, at(s, u), blockers(s, u, living), 1e6);
    pick(via);
  }
  if (!best) return false;
  const { to, prey } = best as { to: number; prey: Unit };
  const walked = walk(c, u, trace(via, to), deed);
  if (at(s, u) === to && u.kind === 'standing') {
    const door = doorBetween(g, to, at(s, prey));
    if (door >= 0 && !s.doors[door]!.open) { openDoor(c, door); look(c); turnTo(u, prey.at); return true; }
    turnTo(u, prey.at);
  }
  return walked;
}

function goTo(c: Ctx, u: Unit, to: number, deed: Deed): boolean {
  const { s } = c;
  const g = gridOf(s.deck);
  const here = at(s, u);
  if (here === to) return false;
  const p = paths(s, here, blockers(s, u, () => true), 1e6);
  let end = to;
  if (p.cost[to]! < 0) {
    // Someone stands on it: next to it is good enough.
    if (touching(s, here, to)) return false;
    let best = -1;
    for (const t of around(s, to)) if (p.cost[t]! >= 0 && (best < 0 || p.cost[t]! < p.cost[best]!)) best = t;
    if (best < 0 || g.room[to]! < 0) return false;
    end = best;
  }
  return end !== here && walk(c, u, trace(p, end), deed);
}

/** They line up from the outer hatch inwards. */
function walkToAirlock(c: Ctx, u: Unit, deed: Deed): boolean {
  const { s } = c;
  const g = gridOf(s.deck);
  const block = blockers(s, u, () => true);
  const line = g.roomTiles[g.airlock]!.filter((t) => !g.low[t] && !block[t]).sort((a, b) => (a % g.w) - (b % g.w) || a - b);
  for (const b of [block, blockers(s, u, living)]) {
    const p = paths(s, at(s, u), b, 1e6);
    const to = line.find((t) => p.cost[t]! >= 0);
    if (to !== undefined) return walk(c, u, trace(p, to), deed);
  }
  return false;
}

function walk(c: Ctx, u: Unit, path: number[], deed: Deed): boolean {
  const { s } = c;
  const g = gridOf(s.deck);
  let left = budget(s, u);
  const block = blockers(s, u, () => true);
  const seg = new Segments(c, u);
  let moved = false;
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!, b = path[i]!;
    const cost = stepCost(s, g.w, a, b);
    if (cost > left || block[b]) break;
    const door = doorBetween(g, a, b);
    if (door >= 0 && !s.doors[door]!.open) { seg.flush(); openDoor(c, door); look(c); }
    left -= cost;
    u.at = tileOf(g, b);
    turnFrom(u, g.w, a, b);
    moved = true;
    if (deed.victim === null) deed.path.push(b);
    seg.step(b);
    if (!c.quiet && holdFire(c, u, seg)) break;
  }
  seg.flush();
  return moved;
}

function turnFrom(u: Unit, w: number, a: number, b: number): void {
  const dx = (b % w) - (a % w), dy = ((b / w) | 0) - ((a / w) | 0);
  for (let d = 0; d < 4; d++) if ((dx && DX[d] === dx) || (!dx && DY[d] === dy)) { u.face = d as Side; return; }
}

/** Cuts a walk into events: what is said about it comes in the order it is seen. */
export class Segments {
  private path: number[] = [];
  private seen = false;
  private from: number;
  constructor(private c: Ctx, private u: Unit) { this.from = at(c.s, u); }
  /** Call after the unit stands on its new tile. Returns true if someone new came into sight. */
  step(to: number): boolean {
    const { c, u } = this;
    const mark = c.ev.length;
    const someone = look(c);
    const news = c.ev.splice(mark);
    if (this.path.length && u.inSight === this.seen) this.path.push(to);
    else {
      this.flush();
      this.path = [this.from, to];
      this.seen = u.inSight;
      // Its own coming into sight, or going, is said before the step that shows it.
      for (const e of news.filter((n) => (n.t === 'see' || n.t === 'lost') && n.who === u.id)) c.ev.push(e);
    }
    this.from = to;
    const others = news.filter((n) => !((n.t === 'see' || n.t === 'lost') && n.who === u.id));
    if (others.length) { this.flush(); c.ev.push(...others); }
    return someone;
  }
  /** Anything else that happens on this tile. */
  also(what: () => void): void {
    const mark = this.c.ev.length;
    what();
    const news = this.c.ev.splice(mark);
    if (news.length) { this.flush(); this.c.ev.push(...news); }
  }
  flush(): void {
    if (this.path.length > 1 && !this.c.quiet) {
      const g = gridOf(this.c.s.deck);
      this.c.ev.push({ t: 'walk', who: this.u.id, path: this.path.map((t) => tileOf(g, t)), seen: this.seen });
    }
    this.path = [];
  }
}

/** Returns true if the walker went down. */
function holdFire(c: Ctx, u: Unit, seg: Segments): boolean {
  const { s } = c;
  for (const p of s.units) {
    if (p.kind !== 'crew' || !p.hold || p.rounds <= 0) continue;
    const t = at(s, u);
    if (!litAt(s, t) || !seesTile(s, p, t)) continue;
    seg.flush();
    p.hold = false;
    fire(c, p, u, 15);
    look(c);
    if (u.kind !== 'standing') return true;
  }
  return false;
}

/** At the end of the round a held room copies its guest into a body lying in it, one a round. */
export function roomsSign(c: Ctx): void {
  const { s } = c;
  if (!s.rules.signing) return;
  for (const r of s.rooms) {
    if (!has(r.files, 'guest')) continue;
    const body = s.units.find((b) => canStand(s, b) && roomOf(s, b) === r);
    if (body) sign(c, body, r.id);
  }
}

