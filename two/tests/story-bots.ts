// Three ways to play a mission, by what the desk can see only: carefully, by shooting, and in the dark.
import { apply, createMission, dist, dropTargets, guestsKnown, helmReady, knownFolder, odds, reach, roomAt, sees, unaccounted, walkable, why, pressure } from '../src/sim';
import type { Action, Deck, FileKind, FolderRef, MissionSetup, State, Tile, Unit } from '../src/sim';
import { flood } from '../src/story';

export type Style = 'careful' | 'shooter' | 'dark';
export interface Summary { end: string; home: number; team: number; joined: number; won: boolean; turns: number; lostFiles: number; guestAtHelm: number | null; caged: number; docked: number; firstLoss: number | null; clockLeft: number }

const far = new WeakMap<Deck, Map<string, Map<string, number>>>();
function away(s: State, to: Tile, at: Tile): number {
  let d = far.get(s.deck);
  if (!d) far.set(s.deck, d = new Map());
  const shut = s.rooms.filter((r) => r.seen && r.files.some((f) => f.kind === 'lock')).map((r) => r.id), key = `${to}|${shut}`;
  let m = d.get(key);
  if (!m) d.set(key, m = flood(s.deck, to, shut));
  return m.get(`${at[0]},${at[1]}`) ?? 99;
}
const has = (u: { files: { kind: FileKind }[] }, k: FileKind): boolean => u.files.some((f) => f.kind === k);
const num = (u: Unit, k: FileKind): number => u.files.filter((f) => f.kind === k).length;
const helmTile = (s: State): Tile => {
  const [x, y] = s.deck.helm, near: Tile[] = [[x - 1, y], [x, y - 1], [x, y + 1], [x + 1, y]];
  return near.find((t) => !s.units.some((u) => u.still && String(u.at) === String(t)) && flood(s.deck, s.deck.doors[0]!.a).has(`${t[0]},${t[1]}`))!;
};

function choose(s: State, style: Style): Action {
  const crew = s.units.filter((u) => u.kind === 'crew'), foes = s.units.filter((u) => u.kind === 'standing' && u.inSight && !u.still);
  const may = (a: Action): Action | null => (why(s, a) === null ? a : null);
  const helm = helmTile(s), port = s.deck.doors[0]!.a, inPort = (u: Unit): boolean => roomAt(s, u.at)?.id === s.deck.rooms[0]!.id;
  const leader = [...crew].filter((u) => !(u.breath !== null && !has(u, 'air'))).sort((a, b) => away(s, helm, a.at) / (2 + 3 * num(a, 'motor')) - away(s, helm, b.at) / (2 + 3 * num(b, 'motor')))[0] ?? crew[0];
  if (s.order === 'dock') return { t: 'ride' };
  if (style === 'dark') for (const u of crew) { const a = u.lamp && has(u, 'light') && may({ t: 'lamp', who: u.id, on: false }); if (a) return a; }

  const put = (u: Unit, file: number, kind: FileKind): FolderRef | null => {
    const to = dropTargets(s, file), pick = (f: (r: FolderRef) => boolean): FolderRef | undefined => to.find(f);
    if (kind === 'guest') return pick((r) => 'cage' in r) ?? pick((r) => 'room' in r && r.room !== s.deck.rooms[0]!.id) ?? null;
    if (kind !== 'lock' && u.files.length < 5 && pick((r) => 'unit' in r && r.unit === u.id)) return { unit: u.id };
    return pick((r) => 'unit' in r && kind !== 'lock' && r.unit !== u.id && crew.some((c) => c.id === r.unit && c.files.length < 5)) ?? pick((r) => 'room' in r) ?? null;
  };
  const close = [...crew].filter((u) => u.ap > 0).sort((a, b) => Math.min(...foes.map((f) => dist(f.at, a.at)), 99) - Math.min(...foes.map((f) => dist(f.at, b.at)), 99));

  // the ones in front of us
  for (const v of [...foes].sort((a, b) => Math.min(...crew.map((c) => dist(c.at, a.at))) - Math.min(...crew.map((c) => dist(c.at, b.at))))) {
    const top = v.files[0]!, depth = v.files.findIndex((f) => f.kind === 'guest'), near = Math.min(...crew.map((c) => dist(c.at, v.at)));
    const wait = style === 'careful' ? close.filter((u) => !u.took && dist(u.at, v.at) <= 8).length : 0;
    if (style !== 'dark') for (const u of close) {
      const o = odds(s, u.id, v.id);
      if (o === null || u.rounds <= 0) continue;
      const good = style === 'shooter' ? true : (depth <= 1 && (o >= 75 || (o >= 60 && near <= 6))) && !(depth === 0 && wait > 0 && near <= 2) || (depth > wait && o >= 80);
      const a = good && may({ t: 'shoot', who: u.id, target: v.id });
      if (a) return a;
    }
    if (style === 'shooter' && close.some((u) => u.rounds > 0)) continue;
    for (const u of close) {
      if (u.took) continue;
      const to = put(u, top.id, top.kind), a = to && may({ t: 'file', who: u.id, file: top.id, to });
      if (a) return a;
    }
    const lock = close.flatMap((u) => reach(s, u.id).flatMap((r) => ('room' in r ? s.rooms.find((x) => x.id === r.room)!.files : 'unit' in r && r.unit === u.id ? u.files : []).filter((f) => f.kind === 'lock').map((f) => ({ u, f }))))[0];
    if (lock && near <= 3 && depth > 0) { const a = may({ t: 'file', who: lock.u.id, file: lock.f.id, to: { unit: v.id } }); if (a) return a; }
    // step up to it when there are hands enough to finish it, or it only needs a hand
    if (near <= 8 && (depth <= wait || near <= 4 || v.aware)) for (const u of close) {
      if (u.took || u.ap < 2) continue;
      const beside = (t: Tile): boolean => Math.max(Math.abs(t[0] - v.at[0]), Math.abs(t[1] - v.at[1])) <= 1 && roomAt(s, t) === roomAt(s, v.at);
      const step = walkable(s, u.id).filter((w) => (depth === 0 ? beside(w.at) : dist(w.at, v.at) <= s.rules.reach && sees(s, { ...u, at: w.at }, v.at)))
        .sort((p, q) => (depth === 0 ? 0 : dist(q.at, v.at) - dist(p.at, v.at)))[0];
      if (step && dist(step.at, u.at) > 0) return { t: 'walk', who: u.id, to: step.at };
    }
  }

  // a held room, when the cage has space
  if (s.cage.length < s.cageSlots && style !== 'dark') for (const u of close) for (const r of s.rooms) {
    const f = r.seen && r.files.find((x) => x.kind === 'guest'), a = f && may({ t: 'file', who: u.id, file: f.id, to: { cage: true } });
    if (a) return a;
  }

  // air first, then what lies about
  const danger = foes.some((f) => crew.some((c) => dist(c.at, f.at) <= 7));
  for (const u of close) {
    const want: FileKind[] = [...(has(u, 'air') ? [] : ['air' as const]), ...(num(u, 'motor') < 2 ? ['motor' as const] : []), ...(has(u, 'light') || style === 'dark' ? [] : ['light' as const]), ...(has(u, 'eye') ? [] : ['eye' as const])];
    if (danger && has(u, 'air')) continue;
    if (s.order === 'burn' && has(u, 'air')) continue;
    for (const k of want) for (const r of reach(s, u.id)) {
      if (u.files.length >= 5 || !knownFolder(s, r) || 'cage' in r) continue;
      if ('unit' in r) { const v = s.units.find((x) => x.id === r.unit)!; if (v === u || v.kind === 'standing' || (v.kind !== 'body' && !(k === 'air' && num(v, 'air') > 1))) continue; }
      if ('room' in r && (k === 'air' && crew.some((c) => !has(c, 'air') && roomAt(s, c.at)?.id === r.room && c !== u))) continue;
      const f = ('unit' in r ? s.units.find((x) => x.id === r.unit)!.files : s.rooms.find((x) => x.id === r.room)!.files).find((x) => x.kind === k);
      const a = f && may({ t: 'file', who: u.id, file: f.id, to: { unit: u.id } });
      if (a) return a;
    }
  }
  // give air to whoever has none
  for (const poor of crew.filter((c) => !has(c, 'air') && c.files.length < 5)) for (const u of close) {
    const a2 = num(u, 'air') > 1 && may({ t: 'file', who: u.id, file: u.files.find((f) => f.kind === 'air')!.id, to: { unit: poor.id } });
    if (a2) return a2;
  }

  if (leader && s.order === null && !danger && helmReady(s, leader.id) && leader.ap > 0) {
    const guests = guestsKnown(s) + unaccounted(s), slow = crew.some((c) => away(s, port, c.at) > 2 * s.rules.burnTurns * (2 + 3 * num(c, 'motor')) * 1.4);
    return { t: 'order', who: leader.id, order: guests === 0 || slow ? 'dock' : 'burn' };
  }

  // a sealed room with someone in it
  if (s.order === null && (s.clock > 5 || away(s, helm, port) === 99)) for (const u of close) for (const d of s.deck.doors) for (const t of [d.a, d.b]) {
    const r = roomAt(s, t)!, l = r.files.find((f) => f.kind === 'lock');
    const door = l && roomAt(s, helm) === r;
    if (!l || danger || (!door && !s.units.some((x) => x.kind === 'survivor' && roomAt(s, x.at) === r))) continue;
    const other = t === d.a ? d.b : d.a;
    // a lock put into a room seals that one instead; a body or an empty side room is the place for it
    const spots = dropTargets(s, l.id), drop = spots.find((x) => 'unit' in x && s.units.find((v) => v.id === x.unit)!.kind === 'body') ?? spots.find((x) => 'room' in x && x.room !== r.id && x.room !== roomAt(s, u.at)!.id && s.deck.doors.filter((q) => [q.a, q.b].some((z) => roomAt(s, z)!.id === x.room)).length === 1);
    const take = drop && may({ t: 'file', who: u.id, file: l.id, to: drop });
    if (take) return take;
    if ((door || u !== leader) && away(s, other, u.at) < (door ? 99 : 14)) {
      const lying = s.units.find((v) => v.kind === 'body' && v.last !== null && dist(v.at, other) <= 4);
      const spot = lying && walkable(s, u.id).find((w) => dist(w.at, other) <= 1 && roomAt(s, w.at) === roomAt(s, other) && dist(w.at, lying.at) <= s.rules.reach);
      if (spot && !(dist(u.at, other) <= 1 && dist(u.at, lying.at) <= s.rules.reach)) return { t: 'walk', who: u.id, to: spot.at };
      const w = towards(s, u, other);
      if (w) return w;
    }
  }
  for (const u of close) for (const d of s.deck.doors) {
    const r = [d.a, d.b].map((t) => roomAt(s, t)!).find((x) => s.units.some((v) => v.kind === 'survivor' && !v.inSight && roomAt(s, v.at) === x));
    const a = r && style !== 'dark' && may({ t: 'door', who: u.id, door: d.id });
    if (a) return a;
  }

  if (s.order === 'burn') {
    for (const u of [...crew].sort((a, b) => away(s, port, a.at) - away(s, port, b.at))) { const w = u.ap > 0 && !inPort(u) ? towards(s, u, port, true) : u.ap > 0 && s.units.some((x) => x !== u && x.kind === 'crew' && !inPort(x)) ? towards(s, u, [0, port[1]]) : null; if (w) return w; }
    return { t: 'end' };
  }
  if (danger && style !== 'dark' && s.clock > 3) {
    const v = [...foes].sort((a, b) => Math.min(...crew.map((c) => dist(c.at, a.at))) - Math.min(...crew.map((c) => dist(c.at, b.at))))[0]!;
    for (const u of close) if (!u.manifest && !u.took && dist(u.at, v.at) > 3) {
      const now = away(s, v.at, u.at), step = walkable(s, u.id).filter((w) => dist(w.at, v.at) >= 2).map((w) => ({ w, d: away(s, v.at, w.at) })).sort((a, b) => a.d - b.d)[0];
      if (step && step.d < now) return { t: 'walk', who: u.id, to: step.w.at };
    }
    return { t: 'end' };
  }
  for (const u of [leader!, ...close.filter((x) => x !== leader)]) {
    if (!u || (u.ap <= 0 && u.free < 1)) continue;
    if (!has(u, 'air')) continue;
    const behind = crew.filter((c) => !c.manifest && c !== leader && has(c, 'air') && away(s, helm, c.at) > away(s, helm, leader!.at) + 8);
    if (u.id === leader?.id && behind.some((c) => c.ap > 0) && s.clock > 4) { for (const c of behind) { const w = c.ap > 0 ? towards(s, c, leader!.at) : null; if (w) return w; } }
    if (u.id === leader?.id) { if (behind.length && s.clock > 4) continue; const w = towards(s, u, helm); if (w) return w; continue; }
    if (leader && leader.ap > 0 && away(s, helm, leader.at) > 1 && u.ap > 0 && away(s, helm, u.at) < away(s, helm, leader.at)) { const w = towards(s, u, helm); if (w) return w; }
    if (u.manifest) { if (!inPort(u)) { const w = towards(s, u, port, true); if (w) return w; } continue; }
    if (away(s, helm, u.at) > away(s, helm, leader!.at) + 3) { const w = towards(s, u, leader!.at); if (w) return w; }
  }
  return { t: 'end' };
}
function towards(s: State, u: Unit, to: Tile, any = false): Action | null {
  const now = away(s, to, u.at), airless = !has(u, 'air');
  const best = walkable(s, u.id).filter((w) => !airless || any || pressure(s, roomAt(s, w.at)!.id)).map((w) => ({ w, d: away(s, to, w.at) })).sort((a, b) => a.d - b.d)[0];
  return best && best.d < now ? { t: 'walk', who: u.id, to: best.w.at } : null;
}

/** `done` gets the finished state, for settling a campaign with it. */
export function playOut(setup: MissionSetup, style: Style, watch?: (s: State, a: Action) => void, done?: (s: State) => void): Summary {
  let s = createMission(setup), lostFiles = 0, guestAtHelm: number | null = null, firstLoss: number | null = null, turns = 0, clockLeft = 0;
  for (let i = 0; i < 1200 && !s.result; i++) {
    let a = choose(s, style);
    if (why(s, a) !== null) a = { t: 'end' };
    watch?.(s, a);
    if (a.t === 'order') { guestAtHelm = guestsKnown(s) + unaccounted(s); clockLeft = s.clock; }
    turns = s.turn;
    const r = apply(s, a);
    s = r.state;
    for (const e of r.events) if (e.t === 'file' && e.how === 'taken') { lostFiles++; firstLoss ??= turns; }
  }
  done?.(s);
  const r = s.result!, ids = new Set(setup.team.map((t) => t.id)), home = r.home.filter((h) => ids.has(h)).length;
  return { end: r.end, home, team: ids.size, joined: r.home.length - home, won: r.end !== 'lost' && home >= Math.ceil(ids.size * 0.6), turns, lostFiles, guestAtHelm, caged: r.caged, docked: r.docked.length, firstLoss, clockLeft };
}
