import { guestsKnown, odds as oddsOf, pressure, reach, roomAt, roomsNotSeen } from '../../sim';
import { dist, gridOf, paths } from '../../sim/grid';
import { at, breathing, budget, litAt, soundZone } from '../../sim/know';
import type { Action, File, FolderRef, Forecast, ManifestStatus, Order, Room, State, Tile, Unit } from '../../sim/types';

// Questions the windows ask of a State. Nothing here changes one.

export const TURN_SECONDS = 30;
/** Closest approach comes this long after the last turn in which she can still be turned. */
export const APPROACH_AFTER = 6 * 60;

export const distance = dist;
export const unit = (s: State, id: string | null): Unit | undefined => s.units.find((u) => u.id === id);
export const crew = (s: State): Unit[] => s.units.filter((u) => u.kind === 'crew');
export const isVisible = (u: Unit): boolean => u.kind === 'crew' || u.inSight;
export const isLit = (s: State, u: Unit): boolean => litAt(s, at(s, u));
export const breathes = breathing;

export const roomIdAt = (s: State, t: Tile): string | null => roomAt(s, t)?.id ?? null;
export const room = (s: State, id: string): Room | undefined => s.rooms.find((r) => r.id === id);
export const roomName = (s: State, id: string | null): string => s.deck.rooms.find((r) => r.id === id)?.name ?? 'outside';
export const nameOf = (s: State, id: string | null): string => unit(s, id)?.name ?? 'someone';
/** "OKAFOR, N." reads as OKAFOR in a sentence. */
export const short = (name: string): string => name.split(',')[0] ?? name;

export const sameTile = (a: Tile, b: Tile): boolean => a[0] === b[0] && a[1] === b[1];
export const has = (files: readonly File[], kind: File['kind']): boolean => files.some((f) => f.kind === kind);

export const refKey = (r: FolderRef): string => ('unit' in r ? `unit:${r.unit}` : 'room' in r ? `room:${r.room}` : 'cage');
export function keyRef(key: string): FolderRef | null {
  if (key === 'cage') return { cage: true };
  const at = key.indexOf(':');
  const [kind, id] = [key.slice(0, at), key.slice(at + 1)];
  return kind === 'unit' ? { unit: id } : kind === 'room' ? { room: id } : null;
}
export function folderName(s: State, r: FolderRef): string {
  return 'unit' in r ? short(nameOf(s, r.unit)) : 'room' in r ? roomName(s, r.room) : 'the cage';
}
export function folderFiles(s: State, r: FolderRef): { files: File[]; slots: number } | null {
  if ('unit' in r) return unit(s, r.unit) ?? null;
  if ('room' in r) return room(s, r.room) ?? null;
  return { files: s.cage, slots: s.cageSlots };
}
export function findFile(s: State, id: number): { file: File; at: FolderRef } | null {
  for (const u of s.units) for (const f of u.files) if (f.id === id) return { file: f, at: { unit: u.id } };
  for (const r of s.rooms) for (const f of r.files) if (f.id === id) return { file: f, at: { room: r.id } };
  for (const f of s.cage) if (f.id === id) return { file: f, at: { cage: true } };
  return null;
}

/** Folders the selected person's hands can get at, nearest first. */
export interface Near { ref: FolderRef; how: 'room' | 'door' | 'suit' | 'camera' | 'cage'; door?: string; steps: number }
export function near(s: State, who: Unit): Near[] {
  const here = roomIdAt(s, who.at);
  const out = reach(s, who.id).flatMap((ref): Near[] => {
    if ('unit' in ref) {
      const u = unit(s, ref.unit);
      return !u || u.kind === 'crew' ? [] : [{ ref, how: 'suit', steps: dist(u.at, who.at) }];
    }
    if (!('room' in ref)) return [];
    if (ref.room === here) return [{ ref, how: 'room', steps: 0 }];
    const door = s.deck.doors
      .map((d) => ({ id: d.id, on: roomIdAt(s, d.a) === ref.room ? d.b : roomIdAt(s, d.b) === ref.room ? d.a : null }))
      .find((d) => d.on && roomIdAt(s, d.on) === here && dist(d.on, who.at) <= 1);
    return [door ? { ref, how: 'door', door: door.id, steps: 1 } : { ref, how: 'camera', steps: 90 }];
  });
  return out.sort((a, b) => a.steps - b.steps);
}

/** Per cent; null when there is no shot. */
export const odds = (s: State, from: Unit, to: Unit): number | null => oddsOf(s, from.id, to.id);

// ---------------------------------------------------------------- air

export interface AirSpace { air: boolean; rooms: string[]; filling: number }

/** Rooms that share their air through doors that are not locked; then everything in vacuum as one. */
export function airSpaces(s: State, known: (room: string) => boolean): { spaces: AirSpace[]; unseen: string[] } {
  const done = new Set<number>();
  const spaces: AirSpace[] = [];
  s.rooms.forEach((r, i) => {
    if (done.has(i) || !known(r.id) || !pressure(s, r.id)) return;
    const zone = [...soundZone(s, i)].filter((z) => known(s.rooms[z]!.id)).sort((a, b) => a - b);
    for (const z of zone) done.add(z);
    spaces.push({ air: true, rooms: zone.map((z) => s.rooms[z]!.id), filling: 0 });
  });
  const dry = s.rooms.filter((r) => known(r.id) && !pressure(s, r.id));
  for (const r of dry) if (r.filling) spaces.push({ air: false, rooms: [r.id], filling: r.filling });
  const empty = dry.filter((r) => !r.filling).map((r) => r.id);
  if (empty.length) spaces.push({ air: false, rooms: empty, filling: 0 });
  return { spaces, unseen: s.rooms.filter((r) => !known(r.id)).map((r) => r.id) };
}
/** Named rooms joined by air to this person: what they shoot is heard there. */
export const zoneOf = (s: State, u: Unit): string[] => [...soundZone(s, gridOf(s.deck).room[at(s, u)] ?? -1)].map((z) => s.rooms[z]!.id);

// ---------------------------------------------------------------- the count

/** As last seen by the desk. */
export const statusOf = (u: Unit): ManifestStatus => (u.kind === 'crew' ? 'ALIVE' : u.last ?? 'UNACCOUNTED');
export const placeOf = (u: Unit): Tile => (isVisible(u) ? u.at : u.lastAt ?? u.at);
export interface Count { alive: number; dead: number; standing: number; unaccounted: number; total: number; guests: number; roomsUnseen: number }
export function count(s: State): Count {
  const list = s.units.filter((u) => u.manifest);
  const by = (x: ManifestStatus) => list.filter((u) => statusOf(u) === x).length;
  return {
    alive: by('ALIVE'), dead: by('DEAD'), standing: by('STANDING'), unaccounted: by('UNACCOUNTED'), total: list.length,
    guests: guestsKnown(s), roomsUnseen: roomsNotSeen(s),
  };
}
export function countText(c: Count): string {
  return `GUEST ABOARD: ${c.guests} KNOWN. UNACCOUNTED: ${c.unaccounted}. ROOMS NOT SEEN: ${c.roomsUnseen}.`;
}

/** What an order is known to bring home and what it leaves, from what the desk knows. */
export interface Outcome { home: string[]; left: string[]; files: string; guests: string[]; caged: number; filesLeft: string }
const tally = (files: File[]): string => {
  const n = new Map<string, number>();
  for (const f of files) if (f.kind !== 'guest') n.set(f.kind, (n.get(f.kind) ?? 0) + 1);
  return n.size ? [...n].map(([k, c]) => `${c} ${k}`).join(', ') : 'none';
};
export function outcome(s: State, order: Order): Outcome {
  const known = s.units.filter((u) => statusOf(u) !== 'UNACCOUNTED');
  const airlock = s.deck.rooms.find((r) => r.kind === 'airlock')?.id ?? '';
  const inside = (u: Unit) => order === 'dock' || roomIdAt(s, placeOf(u)) === airlock;
  const alive = known.filter((u) => statusOf(u) === 'ALIVE' || (isVisible(u) && u.alive !== null));
  const rooms = s.rooms.filter((r) => r.seen);
  const kept = rooms.filter((r) => order === 'dock' || r.id === airlock);
  return {
    home: alive.filter(inside).map((u) => u.name),
    left: alive.filter((u) => !inside(u)).map((u) => `${u.name}  ${roomName(s, roomIdAt(s, placeOf(u)))}`),
    files: tally([...known.filter(inside).flatMap((u) => u.files), ...kept.flatMap((r) => r.files)]),
    filesLeft: tally([...known.filter((u) => !inside(u)).flatMap((u) => u.files), ...rooms.filter((r) => !kept.includes(r)).flatMap((r) => r.files)]),
    guests: [
      ...known.filter((u) => inside(u) && statusOf(u) === 'STANDING').map((u) => u.name),
      ...kept.filter((r) => has(r.files, 'guest')).map((r) => roomName(s, r.id)),
    ],
    caged: s.cage.filter((f) => f.kind === 'guest').length,
  };
}

// ---------------------------------------------------------------- the forecast

export interface Taking { file: File; by: string }
export function takings(f: Forecast, who: string): Taking[] {
  return f.threats.filter((t) => t.victim === who).flatMap((t) => t.takes.map((file) => ({ file, by: t.by })));
}
export const signedBy = (f: Forecast, who: string): string | null => f.threats.find((t) => t.victim === who && t.signs)?.by ?? null;

/** What a deed changes in the forecast, one short sentence a person. */
export function difference(s: State, now: Forecast, then: Forecast): { text: string; better: boolean }[] {
  const out: { text: string; better: boolean }[] = [];
  const names = (t: Taking[]) => t.map((x) => x.file.kind).join(', ');
  for (const u of s.units.filter((x) => x.kind === 'crew' || x.kind === 'survivor')) {
    const [a, b] = [takings(now, u.id), takings(then, u.id)];
    const who = short(u.name);
    const [sa, sb] = [signedBy(now, u.id), signedBy(then, u.id)];
    if (sa && !sb) out.push({ text: `${who} is not signed in.`, better: true });
    if (!sa && sb) out.push({ text: `${short(nameOf(s, sb))} signs ${who} in.`, better: false });
    const kept = a.filter((x) => !b.some((y) => y.file.id === x.file.id));
    const lost = b.filter((x) => !a.some((y) => y.file.id === x.file.id));
    if (kept.length && !lost.length) out.push({ text: `${who} keeps ${names(kept)}.`, better: true });
    if (lost.length) out.push({ text: `${who} ${kept.length && names(kept) === names(lost) ? 'still ' : ''}loses ${names(lost)}${kept.length && names(kept) !== names(lost) ? ` instead of ${names(kept)}` : ''}.`, better: false });
    const [ca, cb] = [now.choking[u.id], then.choking[u.id]];
    if (ca !== undefined && cb === undefined) out.push({ text: `${who} can breathe.`, better: true });
    if (cb !== undefined && ca === undefined) out.push({ text: `${who} has no air: ${cb} turns.`, better: false });
  }
  return out;
}

export const inDanger = (f: Forecast): boolean => f.threats.some((t) => t.victim !== null && (t.takes.length > 0 || t.signs)) || Object.values(f.choking).some((n) => n <= 1);

export function clockText(seconds: number): string {
  const m = Math.floor(seconds / 60);
  return `${String(m).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}
/** 1 = lit, for this turn and the next ones; null when the sun never comes in. */
export function sunAhead(s: State, turns: number): boolean[] | null {
  if (!s.sunCycle || !s.deck.windows.length) return null;
  return Array.from({ length: turns }, (_, i) => (s.turn + i + s.sunPhase) % s.sunCycle < s.sunOn);
}

export const actionKey = (a: Action | null): string => (a ? JSON.stringify(a) : '-');

/** What a file does where it is going, and what stops where it came from: rooms and suits do what their files do. */
export function effect(s: State, id: number, to: FolderRef): string {
  const f = findFile(s, id);
  if (!f || refKey(f.at) === refKey(to)) return '';
  const kind = f.file.kind;
  const gains = (r: FolderRef, sign: 1 | -1): string => {
    if ('cage' in r) return sign > 0 ? 'It is shut in.' : '';
    const n = (folderFiles(s, r)?.files.filter((x) => x.kind === kind).length ?? 0) + (sign > 0 ? 0 : -1);
    const who = folderName(s, r);
    const u = 'unit' in r ? unit(s, r.unit) : undefined;
    if (kind === 'motor') return u && u.kind !== 'body' ? `${who} walks ${s.rules.walk + s.rules.perMotor * (n + (sign > 0 ? 1 : 0))} tiles.` : '';
    if (n > 0) return '';
    if (kind === 'light') return u ? (u.kind === 'crew' && sign > 0 ? `${who} has a lamp.` : u.kind !== 'body' && sign < 0 ? `${who} goes dark.` : '') : `${who} ${sign > 0 ? 'is lit' : 'goes dark'}.`;
    if (kind === 'air') return u ? (u.kind === 'crew' || u.kind === 'survivor' ? `${who} ${sign > 0 ? 'has air' : 'has no air in the suit'}.` : '') : sign > 0 ? `${who} fills with air.` : `${who} vents.`;
    if (kind === 'eye') return u ? (u.kind === 'body' ? '' : `${who} ${sign > 0 ? 'sees suits in the dark' : 'loses the eye'}.`) : sign > 0 ? `${who} stays in sight.` : '';
    if (kind === 'lock') return u ? (sign > 0 ? `${who} cannot move.` : `${who} can move.`) : `The doors of ${who} ${sign > 0 ? 'are sealed' : 'open'}.`;
    return u ? (sign < 0 && u.kind === 'standing' ? (u.alive !== null ? `${who} is free.` : `${who} falls.`) : '') : `${who} is ${sign > 0 ? 'held' : 'free'}.`;
  };
  return [gains(to, 1), gains(f.at, -1)].filter(Boolean).join(' ');
}

/** Turns this person needs to walk to the airlock during a burn, at today's pace and with nobody in the way; 0 = is in it, null = no way. */
export function turnsAft(s: State, u: Unit): number | null {
  const g = gridOf(s.deck), here = at(s, u);
  if (g.room[here] === g.airlock) return 0;
  if (has(u.files, 'lock')) return null;
  const way = paths({ ...s, order: 'burn' }, here, new Uint8Array(g.w * g.h), 4000);
  const costs = (g.roomTiles[g.airlock] ?? []).map((t) => way.cost[t] ?? -1).filter((c) => c >= 0);
  return costs.length ? Math.ceil(Math.ceil(Math.min(...costs) / budget(s, u)) / 2) : null;
}
export const aftText = (n: number | null): string => (n === null ? 'no way' : n === 0 ? 'in the airlock' : `${n} turn${n === 1 ? '' : 's'}`);
