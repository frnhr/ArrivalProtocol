// The rules' public face. Everything here is pure: a State goes in, a new State comes out.
import { gridOf, idx, inside, tileOf, trace } from './grid';
import { reachWhy, ways, why } from './core';
import { folderOf, sameRef, whereIs, type Folder } from './files';
import { at, byId, has, heardNow, litAt, living, pressureIn, seesTile, sunMask } from './know';
import { odds as oddsOf } from './shot';
import type { FolderRef, ManifestStatus, Room, State, Tile, Unit } from './types';

export type * from './types';
export type { Folder } from './files';
export { createMission, apply, why, rideIn, RULES, SUIT_SLOTS, ROOM_SLOTS } from './core';
export { forecast, imagine } from './forecast';
export { dist } from './grid';

/** Where this person can go now, nearest first. `free`: costs no action (what is left of a walk that was broken off). */
export function walkable(s: State, who: string): { at: Tile; path: Tile[]; free: boolean }[] {
  const u = byId(s, who);
  if (!u || u.kind !== 'crew' || s.phase !== 'ours' || has(u.files, 'lock')) return [];
  const g = gridOf(s.deck);
  const w = ways(s, u);
  const here = at(s, u);
  const out: { at: Tile; path: Tile[]; free: boolean; cost: number }[] = [];
  for (const t of g.tiles) {
    if (t === here) continue;
    const free = w.free !== null && w.free.cost[t]! >= 0;
    const p = free ? w.free! : w.paid;
    if (!p || p.cost[t]! < 0) continue;
    out.push({ at: tileOf(g, t), path: trace(p, t).map((x) => tileOf(g, x)), free, cost: p.cost[t]! });
  }
  return out.sort((a, b) => a.cost - b.cost).map(({ at: a, path, free }) => ({ at: a, path, free }));
}

/** Folders this person can take from where they stand, nearest first. Their own comes first; `why` says what holds for one file. */
export function reach(s: State, who: string): FolderRef[] {
  const u = byId(s, who);
  if (!u || u.kind !== 'crew') return [];
  const g = gridOf(s.deck);
  const away = (t: Tile): number => Math.hypot(t[0] - u.at[0], t[1] - u.at[1]);
  const out: { ref: FolderRef; d: number }[] = [];
  for (const v of s.units) if (reachWhy(s, u, { unit: v.id }) === null) out.push({ ref: { unit: v.id }, d: v === u ? -1 : away(v.at) });
  s.rooms.forEach((r, i) => {
    if (reachWhy(s, u, { room: r.id }) !== null) return;
    const inIt = g.room[at(s, u)] === i;
    out.push({ ref: { room: r.id }, d: inIt ? 0.5 : Math.min(...g.roomTiles[i]!.map((t) => away(tileOf(g, t)))) });
  });
  return out.sort((a, b) => a.d - b.d).map((x) => x.ref);
}

/** Every folder this file could be put into now, whoever takes it. */
export function dropTargets(s: State, file: number): FolderRef[] {
  const src = whereIs(s, file);
  if (!src) return [];
  const guest = src.file.kind === 'guest';
  const crew = s.units.filter((u) => u.kind === 'crew');
  const all: FolderRef[] = [
    ...(guest ? [] : s.units.map((u): FolderRef => ({ unit: u.id }))),
    ...s.rooms.map((r): FolderRef => ({ room: r.id })),
    ...(guest ? [{ cage: true } as const] : []),
  ];
  return all.filter((ref) => {
    if (sameRef(ref, src.ref)) return false;
    const f = folderOf(s, ref)!;
    return f.files.length < f.slots && ('cage' in ref || crew.some((u) => reachWhy(s, u, ref) === null));
  });
}

/** Per cent, or null when there is no shot. */
export const odds = (s: State, who: string, target: string): number | null => oddsOf(s, who, target);

export const lit = (s: State, t: Tile): boolean => inside(gridOf(s.deck), t) && litAt(s, idx(gridOf(s.deck), t));
/** Would this unit see someone standing on that tile? The same rule for both sides. */
export function sees(s: State, unit: string | Unit, t: Tile): boolean {
  const u = typeof unit === 'string' ? byId(s, unit) : unit;
  return !!u && inside(gridOf(s.deck), t) && seesTile(s, u, idx(gridOf(s.deck), t));
}
export function pressure(s: State, roomId: string): boolean {
  const r = s.rooms.find((x) => x.id === roomId);
  return !!r && pressureIn(r);
}
export function roomAt(s: State, t: Tile): Room | null {
  const g = gridOf(s.deck);
  return inside(g, t) ? s.rooms[g.room[idx(g, t)]!]! : null;
}
/** Whoever stands on the tile; only if nobody does, a body lying there. */
export function unitAt(s: State, t: Tile): Unit | null {
  const here = s.units.filter((u) => u.at[0] === t[0] && u.at[1] === t[1]);
  return here.find((u) => u.kind !== 'body') ?? here[0] ?? null;
}
export const unit = (s: State, id: string): Unit | null => byId(s, id) ?? null;
export const folder = (s: State, ref: FolderRef): Folder | null => folderOf(s, ref);
export const fileAt = (s: State, file: number): { ref: FolderRef; index: number } | null => {
  const hit = whereIs(s, file);
  return hit && { ref: hit.ref, index: hit.index };
};
/** Can the desk show this folder's files? Suits: while in sight. Rooms: once seen, or from their door. */
export function knownFolder(s: State, ref: FolderRef): boolean {
  if ('cage' in ref) return true;
  if ('unit' in ref) return byId(s, ref.unit)?.inSight ?? false;
  const r = s.rooms.find((x) => x.id === ref.room);
  return !!r && (r.seen || s.units.some((u) => u.kind === 'crew' && reachWhy(s, u, ref) === null));
}

export function manifest(s: State): { name: string; status: ManifestStatus; id: string }[] {
  return s.units.filter((u) => u.manifest).map((u) => ({ id: u.id, name: u.name, status: u.kind === 'crew' ? 'ALIVE' : (u.last ?? 'UNACCOUNTED') }));
}
/** Where to draw everyone the desk knows of: those in sight, and bodies where they were last seen. Lost suits are in `state.lost`. */
export function knownUnits(s: State): { id: string; at: Tile; status: ManifestStatus; now: boolean }[] {
  const out: { id: string; at: Tile; status: ManifestStatus; now: boolean }[] = [];
  for (const u of s.units) {
    if (u.inSight) out.push({ id: u.id, at: u.at, status: u.last ?? 'ALIVE', now: true });
    else if (u.last === 'DEAD' && u.lastAt) {
      const gone = u.kind !== 'body' && s.visible[idx(gridOf(s.deck), u.lastAt)] && lit(s, u.lastAt);
      if (!gone) out.push({ id: u.id, at: u.lastAt, status: 'DEAD', now: false });
    }
  }
  return out;
}
/** Suits last seen standing, and seen rooms with a guest. The cage does not count. */
export const guestsKnown = (s: State): number =>
  s.units.filter((u) => u.last === 'STANDING').length + s.rooms.filter((r) => r.seen && has(r.files, 'guest')).length;
export const unaccounted = (s: State): number => manifest(s).filter((m) => m.status === 'UNACCOUNTED').length;
export const roomsNotSeen = (s: State): number => s.rooms.filter((r) => !r.seen).length;
/** Unseen standing suits heard through the air, one entry each. The desk does not know who they are. */
export function sounds(s: State): { room: string }[] {
  return [...heardNow(s).values()].map((r) => ({ room: s.rooms[r]!.id }));
}
export const helmReady = (s: State, who: string): boolean => why(s, { t: 'order', who, order: 'dock' }) === null;
/** Tiles in direct sun this many turns from now. */
export function sunlit(s: State, turnsAhead: number): Tile[] {
  const g = gridOf(s.deck);
  const mask = sunMask(s, turnsAhead);
  return mask ? g.tiles.filter((t) => mask[t]).map((t) => tileOf(g, t)) : [];
}
export const alive = (u: Unit): boolean => living(u) || u.alive !== null;
