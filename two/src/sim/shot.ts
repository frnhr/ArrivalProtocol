// Odds and shots. The die is a hash of the mission's seed and the number of shots so far.
import { dist, gridOf, line } from './grid';
import { die, unitRef } from './files';
import { at, byId, has, litAt, soundZone, type Ctx } from './know';
import type { State, Unit } from './types';

/** Per cent: 75 up to 2 tiles, 7 less for each further one, never under 25. */
export const oddsAt = (d: number): number => Math.max(25, 75 - 7 * Math.max(0, d - 2));

export function odds(s: State, who: string, target: string): number | null {
  const u = byId(s, who), v = byId(s, target);
  if (!u || !v || u.kind !== 'crew' || v.kind !== 'standing' || !v.inSight) return null;
  if (!litAt(s, at(s, v)) || !line(s, at(s, u), at(s, v))) return null;
  return oddsAt(dist(u.at, v.at));
}

export function roll(s: State): number {
  let h = (s.seed ^ Math.imul(s.rolls + 1, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  s.rolls++;
  return (((h ^ (h >>> 16)) >>> 0) / 4294967296) * 100;
}

/** One shot burns the top file. Returns the suits that heard it, wherever they are. */
export function fire(c: Ctx, u: Unit, v: Unit, worse: number, sure: boolean | null = null): Unit[] {
  const { s } = c;
  const g = gridOf(s.deck);
  const chance = oddsAt(dist(u.at, v.at)) - worse;
  u.rounds--;
  const hit = sure ?? roll(s) < chance;
  const burned = hit ? v.files.slice(0, 1) : [];
  const zone = soundZone(s, g.room[at(s, u)]!);
  const heard: string[] = [];
  const turned: Unit[] = [], come: Unit[] = [];
  for (const o of s.units) {
    if (o.kind !== 'standing' || o.alive !== null || o.still) continue;
    const hears = zone.has(g.room[at(s, o)]!);
    if (!hears && o !== v) continue;
    if (hears) come.push(o);
    if (hears && o.inSight) heard.push(o.id);
    if (!o.aware && o.inSight) turned.push(o);
    o.aware = true;
    o.goal = u.at;
  }
  c.ev.push({ t: 'shot', who: u.id, target: v.id, odds: chance, hit, burned, heard });
  if (hit) {
    v.files.splice(0, 1);
    for (const file of burned) c.ev.push({ t: 'gone', file, from: unitRef(v) });
    if (has(burned, 'guest')) {
      v.wrecked = true;
      v.aware = false; v.called = false; v.goal = null;
      if (v.alive !== null) die(c, v, 'shot');
      v.kind = 'body';
      v.lamp = false;
      c.ev.push({ t: 'fall', who: v.id, why: 'shot' });
    }
  }
  for (const o of turned) if (o.kind === 'standing') c.ev.push({ t: 'aware', who: o.id, of: u.id });
  return come;
}
