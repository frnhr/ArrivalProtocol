// What the desk can promise. It runs their real turn for the suits in sight, who act before all others, so nothing unseen can
// make it untrue; it only says nothing about the unseen. A held shot is left out: it can only make things better.
import { gridOf, tileOf } from './grid';
import { clone, perform, why } from './core';
import { order, takeTurn, type Deed } from './enemy';
import { at, has, roomOf, soundZone, type Ctx } from './know';
import type { Action, File, Forecast, State } from './types';

const unseen = (s: State): Set<string> => new Set(s.units.filter((u) => !u.inSight).map((u) => u.id));

/** The state after an action as far as the desk can foresee it: nobody unseen comes to light. For planning, never for play. */
export function imagine(state: State, action: Action, hit = true): State {
  const s = clone(state);
  if (why(state, action) === null) perform({ s, ev: [], quiet: false, ghosts: unseen(s), theirs: false }, action, hit);
  return s;
}

/** With an action: as if it were done first, without giving away what it would bring to light. A shot counts as a hit. */
export function forecast(state: State, action: Action | null): Forecast {
  const hidden = unseen(state);
  const s = action && action.t !== 'end' && action.t !== 'ride' ? imagine(state, action) : clone(state);
  const g = gridOf(s.deck);
  const zones = new Set<number>();
  for (const u of s.units) if (u.kind === 'crew') for (const r of soundZone(s, g.room[at(s, u)]!)) zones.add(r);
  const known = new Set(s.units.filter((u) => u.kind !== 'crew' && u.last !== null && !(hidden.has(u.id) && u.kind !== 'body')).map((u) => u.id));
  const ours = s.units.filter((u) => u.kind === 'crew');
  for (const u of ours) known.add(u.id);
  const breath = new Map(ours.map((u) => [u.id, u.breath]));
  const deeds: Deed[] = [];
  const c: Ctx = { s, ev: [], quiet: true, ghosts: hidden, theirs: true };
  if (state.phase !== 'over') for (const u of order(s, (x) => x.inSight)) if (u.inSight && u.kind === 'standing') takeTurn(c, u, deeds);
  const left: Record<string, File[]> = {};
  const choking: Record<string, number> = {};
  for (const u of ours) {
    left[u.id] = u.files.filter((f) => f.kind !== 'guest');
    const r = roomOf(s, u);
    if (u.kind === 'crew' && !has(u.files, 'air') && !(has(r.files, 'air') && r.filling <= 1)) choking[u.id] = breath.get(u.id) ?? s.rules.breath;
  }
  return {
    threats: deeds.filter((d) => (d.victim === null ? d.path.length > 1 : known.has(d.victim)))
      .map((d) => ({ by: d.by, path: d.path.map((t) => tileOf(g, t)), victim: d.victim, takes: d.takes, signs: d.signs })),
    left,
    heard: [...zones].map((r) => s.rooms[r]!.id),
    choking,
    ifHit: action?.t === 'shoot',
  };
}
