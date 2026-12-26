// Light, sight, sound and air: everything both sides can know. And the desk's own memory of it.
import { dist, gridOf, idx, line, locked, tileOf, paths, view, HALF, type Grid } from './grid';
import type { Event, File, FileKind, Room, State, Unit } from './types';

/** `quiet`: the desk does not look (forecast). `ghosts`: units the desk may not learn of (hovering must not give anyone away). */
export interface Ctx { s: State; ev: Event[]; quiet: boolean; ghosts: ReadonlySet<string> | null; theirs: boolean }

export const EYE_RANGE = 5;
const SUIT_LAMP = 5;

export const has = (files: readonly File[], kind: FileKind): boolean => files.some((f) => f.kind === kind);
export const count = (files: readonly File[], kind: FileKind): number => files.reduce((n, f) => n + (f.kind === kind ? 1 : 0), 0);
export const living = (u: Unit): boolean => u.kind === 'crew' || u.kind === 'survivor';
export const at = (s: State, u: Unit): number => u.at[1] * gridOf(s.deck).w + u.at[0];
export const roomOf = (s: State, u: Unit): Room => s.rooms[gridOf(s.deck).room[at(s, u)]!]!;
export const byId = (s: State, id: string): Unit | undefined => s.units.find((u) => u.id === id);

// ---------------------------------------------------------------- light

export const lampOn = (u: Unit): boolean => u.lamp && u.kind !== 'body' && has(u.files, 'light');
const lampRange = (s: State, u: Unit): number => (u.kind === 'crew' ? s.rules.lampRange : SUIT_LAMP);

/** Sunlight falls from a window across its room, slanting a little further each turn. */
export function sunMask(s: State, turnsAhead: number): Uint8Array | null {
  if (s.sunCycle <= 0) return null;
  const k = (((s.turn + turnsAhead + s.sunPhase) % s.sunCycle) + s.sunCycle) % s.sunCycle;
  if (k >= s.sunOn) return null;
  const g = gridOf(s.deck);
  const key = `${k}/${s.sunOn}`;
  const old = g.sun.get(key);
  if (old) return old;
  const mask = new Uint8Array(g.w * g.h);
  const slope = (k - (s.sunOn - 1) / 2) * 0.5;
  for (const win of s.deck.windows) {
    const from = idx(g, win.at), room = g.room[from]!;
    if (room < 0) continue;
    const inX = win.side === 0 ? -1 : win.side === 2 ? 1 : 0, inY = win.side === 1 ? -1 : win.side === 3 ? 1 : 0;
    for (let d = 0; ; d++) {
      const slide = Math.round(slope * d);
      const x = win.at[0] + inX * d + (inX ? 0 : slide), y = win.at[1] + inY * d + (inY ? 0 : slide);
      if (x < 0 || y < 0 || x >= g.w || y >= g.h) break;
      const t = y * g.w + x;
      if (g.room[t] !== room || !line(s, from, t)) break;
      mask[t] = 1;
    }
  }
  g.sun.set(key, mask);
  return mask;
}

export function litAt(s: State, t: number): boolean {
  const g = gridOf(s.deck);
  const room = g.room[t]!;
  if (room < 0) return false;
  if (has(s.rooms[room]!.files, 'light')) return true;
  if (sunMask(s, 0)?.[t]) return true;
  const tile = tileOf(g, t);
  return s.units.some((u) => lampOn(u) && dist(u.at, tile) <= lampRange(s, u) && line(s, at(s, u), t));
}

function litMap(s: State): Uint8Array {
  const g = gridOf(s.deck);
  const out = new Uint8Array(g.w * g.h);
  const sun = sunMask(s, 0);
  if (sun) out.set(sun);
  s.rooms.forEach((r, i) => { if (has(r.files, 'light')) for (const t of g.roomTiles[i]!) out[t] = 1; });
  for (const u of s.units) {
    if (!lampOn(u)) continue;
    const range = lampRange(s, u), clear = view(s, at(s, u));
    for (let y = Math.max(0, u.at[1] - range); y <= Math.min(g.h - 1, u.at[1] + range); y++) {
      for (let x = Math.max(0, u.at[0] - range); x <= Math.min(g.w - 1, u.at[0] + range); x++) {
        const t = y * g.w + x;
        if (!out[t] && g.room[t]! >= 0 && clear[t] && dist(u.at, [x, y]) <= range) out[t] = 1;
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------- sight

/** The one rule for both sides: would this unit see someone standing there? */
export function seesTile(s: State, u: Unit, t: number, lit?: Uint8Array): boolean {
  const g = gridOf(s.deck);
  const d = dist(u.at, tileOf(g, t));
  if (d > 1 && !(d <= EYE_RANGE && has(u.files, 'eye')) && !(lit ? lit[t] : litAt(s, t))) return false;
  return line(s, at(s, u), t);
}

/** A camera works for whoever holds the room: us once one of ours has linked it, them while a guest is in it. */
export const ourCamera = (r: Room): boolean => r.seen && has(r.files, 'eye') && !has(r.files, 'guest');
export const theirCamera = (r: Room): boolean => has(r.files, 'eye') && has(r.files, 'guest');

/** Everyone living this standing suit knows of right now. */
export function preySeen(s: State, u: Unit): Unit[] {
  return s.units.filter((p) => living(p) && (seesTile(s, u, at(s, p)) || theirCamera(roomOf(s, p))));
}

// ---------------------------------------------------------------- air and sound

export const pressureIn = (r: Room): boolean => r.filling === 0 && has(r.files, 'air');
export const breathing = (s: State, u: Unit): boolean => has(u.files, 'air') || pressureIn(roomOf(s, u));

/** Room indexes joined to this one by air: open space and unlocked doors, open or closed. Empty in vacuum. */
export function soundZone(s: State, room: number): Set<number> {
  const g = gridOf(s.deck);
  const out = new Set<number>();
  if (room < 0 || !pressureIn(s.rooms[room]!)) return out;
  const queue = [room];
  out.add(room);
  for (let r = queue.pop(); r !== undefined; r = queue.pop()) {
    g.doorTiles.forEach((d, i) => {
      const next = d.roomA === r ? d.roomB : d.roomB === r ? d.roomA : -1;
      if (next < 0 || out.has(next) || !pressureIn(s.rooms[next]!) || locked(s, i)) return;
      out.add(next);
      queue.push(next);
    });
  }
  return out;
}

function ears(s: State): Set<number> {
  const g = gridOf(s.deck);
  const out = new Set<number>();
  for (const u of s.units) {
    if (u.kind !== 'crew') continue;
    const r = g.room[at(s, u)]!;
    if (!out.has(r)) for (const z of soundZone(s, r)) out.add(z);
  }
  return out;
}

/** Unseen standing suits the desk can hear, by room index. One of ours must be in the same connected air. */
export function heardNow(s: State): Map<string, number> {
  const g = gridOf(s.deck);
  const zone = ears(s);
  const out = new Map<string, number>();
  for (const u of s.units) {
    if (u.kind !== 'standing' || u.inSight) continue;
    const r = g.room[at(s, u)]!;
    if (zone.has(r)) out.set(u.id, r);
  }
  return out;
}

// ---------------------------------------------------------------- what the desk knows

function visibleMap(s: State, lit: Uint8Array): boolean[] {
  const g = gridOf(s.deck);
  const out = new Array<boolean>(g.w * g.h).fill(false);
  s.rooms.forEach((r, i) => { if (ourCamera(r)) for (const t of g.roomTiles[i]!) out[t] = true; });
  for (const u of s.units) {
    if (u.kind !== 'crew') continue;
    const clear = view(s, at(s, u)), eye = has(u.files, 'eye');
    for (const t of g.tiles) {
      if (out[t] || !clear[t]) continue;
      if (!lit[t]) {
        const d = Math.round(Math.hypot((t % g.w) - u.at[0], ((t / g.w) | 0) - u.at[1]));
        if (d > 1 && !(eye && d <= EYE_RANGE)) continue;
      }
      out[t] = true;
    }
  }
  return out;
}

/** Look again. Returns true if someone new (standing or alive) came into sight. */
export function look(c: Ctx): boolean {
  const { s } = c;
  if (c.quiet) return false;
  const g = gridOf(s.deck);
  let someone = false;
  for (let again = true; again;) {
    again = false;
    const lit = litMap(s);
    s.visible = visibleMap(s, lit);
    for (const t of g.tiles) if (s.visible[t]) { s.explored[t] = true; s.rooms[g.room[t]!]!.seen = true; }
    for (const u of s.units) {
      if (c.ghosts?.has(u.id)) continue;
      const t = at(s, u);
      const now = u.kind === 'crew' || (s.visible[t]! && (u.kind !== 'body' || lit[t] === 1 || ourCamera(s.rooms[g.room[t]!]!)));
      const before = u.inSight;
      u.inSight = now;
      if (now) {
        if (!before && u.kind !== 'crew') {
          c.ev.push({ t: 'see', who: u.id, by: seer(s, u, lit), first: u.last === null });
          if (u.kind !== 'body') someone = true;
        }
        u.found = true;
        u.last = u.kind === 'body' ? 'DEAD' : u.kind === 'standing' ? 'STANDING' : 'ALIVE';
        u.lastAt = u.at;
        if (u.kind === 'survivor') {
          u.kind = 'crew';
          u.ap = 0;
          u.acted = true;
          c.ev.push({ t: 'join', who: u.id });
          again = true;
        }
      } else if (before) {
        if (u.kind === 'standing') {
          s.lost.push({ unit: u.id, at: u.lastAt ?? u.at, turn: s.turn, could: [idx(g, u.lastAt ?? u.at)] });
          c.ev.push({ t: 'lost', who: u.id });
        }
      }
    }
  }
  s.lost = s.lost.filter((l) => { const u = byId(s, l.unit); return u && !u.inSight && u.kind === 'standing'; });
  if (!c.theirs) narrow(s);
  return someone;
}

function seer(s: State, u: Unit, lit: Uint8Array): string {
  const t = at(s, u);
  return s.units.find((o) => o.kind === 'crew' && o !== u && seesTile(s, o, t, lit))?.id ?? roomOf(s, u).id;
}

function narrow(s: State): void {
  if (!s.lost.length) return;
  const g = gridOf(s.deck);
  const heard = heardNow(s);
  for (const l of s.lost) {
    const room = heard.get(l.unit);
    l.could = l.could.filter((t) => !s.visible[t] && (room === undefined || g.room[t] === room));
  }
}

/** Their turn is over: spread the hatching by the furthest each lost suit can have walked (one walk after a shot). */
export function spread(s: State, lockedBefore: boolean[], motorsBefore: ReadonlyMap<string, number>, walks = 2): void {
  const g = gridOf(s.deck);
  const none = new Uint8Array(g.w * g.h);
  for (const l of s.lost) {
    const u = byId(s, l.unit)!;
    const motors = Math.max(count(u.files, 'motor'), motorsBefore.get(u.id) ?? 0);
    const max = walks * HALF * (s.rules.walk + s.rules.perMotor * motors);
    const p = paths(s, l.could, none, max, lockedBefore);
    l.could = g.tiles.filter((t) => p.cost[t]! >= 0);
  }
}

/** Standing suits turn their heads: whoever they see now is where they will go. */
export function notice(c: Ctx, only?: Unit): void {
  const { s } = c;
  if (s.phase === 'over') return;
  for (const u of only ? [only] : s.units) {
    if (u.kind !== 'standing' || u.alive !== null || u.still) continue;
    const seen = preySeen(s, u);
    if (!seen.length) continue;
    seen.sort((a, b) => dist(a.at, u.at) - dist(b.at, u.at));
    u.goal = seen[0]!.at;
    if (!u.aware) {
      u.aware = true;
      if (u.inSight) c.ev.push({ t: 'aware', who: u.id, of: seen[0]!.id });
    }
  }
}

export const budget = (s: State, u: Unit): number => {
  const full = s.rules.walk + s.rules.perMotor * count(u.files, 'motor');
  return HALF * (litAt(s, at(s, u)) ? full : Math.ceil(full / 2));
};

/** The panel of a room is read from inside or from next to one of its doors, on the other side of it. */
export function atPanel(s: State, u: Unit, room: number): boolean {
  const g = gridOf(s.deck);
  const here = at(s, u);
  if (g.room[here] === room) return true;
  return g.doorTiles.some((d) => (d.roomA === room && beside(g, here, d.b)) || (d.roomB === room && beside(g, here, d.a)));
}
export const beside = (g: Grid, t: number, doorTile: number): boolean =>
  g.room[t] === g.room[doorTile] && dist(tileOf(g, t), tileOf(g, doorTile)) <= 1;
