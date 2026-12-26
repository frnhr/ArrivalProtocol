// Moving files between folders, and what happens to a folder when its files change.
import { gridOf } from './grid';
import { at, byId, has, living, pressureIn, roomOf, type Ctx } from './know';
import type { File, FolderRef, Room, State, Unit } from './types';

/** Turns a person lives with a guest in their suit. */
export const GRAB_TURNS = 3;
export const FILL_TURNS = 2;

export type Folder = { files: File[]; slots: number };

export function folderOf(s: State, ref: FolderRef): Folder | null {
  if ('unit' in ref) return byId(s, ref.unit) ?? null;
  if ('room' in ref) return s.rooms.find((r) => r.id === ref.room) ?? null;
  return { files: s.cage, slots: s.cageSlots };
}

export const sameRef = (a: FolderRef, b: FolderRef): boolean =>
  'unit' in a ? 'unit' in b && a.unit === b.unit : 'room' in a ? 'room' in b && a.room === b.room : 'cage' in b;

export function whereIs(s: State, file: number): { ref: FolderRef; index: number; file: File } | null {
  const find = (files: File[], ref: FolderRef) => {
    const index = files.findIndex((f) => f.id === file);
    return index < 0 ? null : { ref, index, file: files[index]! };
  };
  for (const u of s.units) { const hit = find(u.files, { unit: u.id }); if (hit) return hit; }
  for (const r of s.rooms) { const hit = find(r.files, { room: r.id }); if (hit) return hit; }
  return find(s.cage, { cage: true });
}

export const roomRef = (r: Room): FolderRef => ({ room: r.id });
export const unitRef = (u: Unit): FolderRef => ({ unit: u.id });

/** Take a file out of one folder, put it into another, and let the consequences happen. */
export function carry(c: Ctx, file: File, from: FolderRef, to: FolderRef, by: string | null, how: 'move' | 'steal' | 'taken' | 'drop', index = 0, tell = true): void {
  const { s } = c;
  const a = folderOf(s, from)!, b = folderOf(s, to)!;
  const roomFrom = 'room' in from ? (a as Room) : null;
  const aired = roomFrom !== null && pressureIn(roomFrom);
  const airBefore = 'room' in to && has(b.files, 'air');
  a.files.splice(a.files.indexOf(file), 1);
  b.files.splice(index, 0, file);
  if (tell) c.ev.push({ t: 'file', file, from, to, by, how });
  if (sameRef(from, to)) return;
  if (roomFrom && file.kind === 'air' && !has(roomFrom.files, 'air')) {
    roomFrom.filling = 0;
    if (aired) {
      const g = gridOf(s.deck);
      for (const u of s.units) if (u.kind !== 'body' && s.rooms[g.room[at(s, u)]!] === roomFrom) u.stalled = 1;
      if (tell) c.ev.push({ t: 'vent', room: roomFrom.id });
    }
  }
  if ('room' in to) {
    const room = b as Room;
    if (file.kind === 'air' && !airBefore) room.filling = FILL_TURNS;
    if (file.kind === 'lock') seal(c, room);
  }
  if ('unit' in from && file.kind === 'guest') release(c, a as Unit);
  if ('unit' in to && file.kind === 'air') breatheAgain(c, b as Unit);
}

function seal(c: Ctx, room: Room): void {
  const g = gridOf(c.s.deck);
  const r = c.s.rooms.indexOf(room);
  g.doorTiles.forEach((d, i) => { if (d.roomA === r || d.roomB === r) shutDoor(c, i); });
}

export function shutDoor(c: Ctx, door: number): void { setDoor(c, door, false); }
export function openDoor(c: Ctx, door: number): void { setDoor(c, door, true); }
function setDoor(c: Ctx, door: number, open: boolean): void {
  const { s } = c;
  const d = s.doors[door]!;
  if (d.open === open) return;
  d.open = open;
  const t = gridOf(s.deck).doorTiles[door]!;
  if (s.visible[t.a] || s.visible[t.b]) c.ev.push({ t: 'door', door: d.id, open });
}

/** The guest is out: a living person is theirs again, a dead one falls. */
function release(c: Ctx, u: Unit): void {
  if (u.kind !== 'standing' || has(u.files, 'guest')) return;
  u.aware = false; u.called = false; u.goal = null; u.stalled = 0;
  if (u.alive !== null) {
    u.kind = 'crew';
    u.alive = null;
    u.ap = 0;
    u.acted = true;
    u.inSight = true;
    c.ev.push({ t: 'back', who: u.id });
  } else {
    u.kind = 'body';
    u.lamp = false;
    if (u.inSight) c.ev.push({ t: 'fall', who: u.id, why: 'pulled' });
  }
}

/** A copy of guest goes into a suit. */
export function sign(c: Ctx, u: Unit, by: string): void {
  const person = living(u);
  const airlock = gridOf(c.s.deck).airlock;
  const known = u.inSight;
  u.files.unshift({ id: c.s.nextFile++, kind: 'guest' });
  u.kind = 'standing';
  u.lamp = true;
  u.ap = 0; u.free = 0; u.hold = false; u.breath = null; u.stalled = 0;
  u.aware = false; u.goal = null;
  u.called = person && airlock >= 0;
  u.alive = person ? GRAB_TURNS : null;
  if (known) c.ev.push({ t: 'sign', who: u.id, by });
}

export function die(c: Ctx, u: Unit, why: 'air' | 'guest' | 'left' | 'shot'): void {
  const known = u.inSight || u.ours;
  if (why === 'guest') u.alive = null;
  else {
    u.kind = 'body';
    u.alive = null;
    u.lamp = false;
  }
  u.ap = 0; u.free = 0; u.hold = false; u.breath = null;
  if (known) c.ev.push({ t: 'dead', who: u.id, why });
}

export function breatheAgain(c: Ctx, u: Unit): void {
  if (u.breath === null) return;
  u.breath = null;
  if (u.inSight) c.ev.push({ t: 'breath', who: u.id, left: null });
}

export function dropToFloor(c: Ctx, u: Unit, file: File): void {
  carry(c, file, unitRef(u), roomRef(roomOf(c.s, u)), u.id, 'drop', 0, u.inSight);
}
