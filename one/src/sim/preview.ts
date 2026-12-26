import { BEAT } from './files';
import { check, cloneState, findFile, isWhite, start, tick, type Refusal } from './step';
import type { Action, Event, State } from './types';

/** What the world will look like if you let go now. Computed with the real rules, so it is never wrong. */
export interface Preview {
  action: Action;
  ok: boolean;
  why: Refusal | null;             // set when it cannot be done
  dig: number;                     // beats
  beats: number;                   // dig + transit: how long time will run
  touching: number | null;         // the white ship it disturbs
  end: State;                      // the state when the action ends
  events: { at: number; event: Event }[];   // `at` in ticks from now, up to `horizon`
  horizon: number;                 // ticks simulated: the action, two beats more, and a fuse it lights to its end
  tracks: Map<number, { x: number; z: number }[]>;  // where moving bodies go, one point per half beat
  burns: Map<number, number>;      // file id -> ticks from now at which it burns or is eaten
  takes: Map<number, number>;      // file id -> ticks from now at which a hook hauls it away
  scoops: Map<number, number>;     // file id -> ticks from now at which your ship picks it up in passing
  deaths: Map<number, number>;     // body id -> ticks from now at which it shatters or falls
  dead: boolean;                   // you die within the horizon
}

export const PREVIEW_AFTER = 2;    // beats shown past the end: far enough to see what you walk into, not to solve it

export function preview(s: State, action: Action): Preview {
  const c = check(s, action);
  const p: Preview = {
    action, ok: c.ok, why: c.ok ? null : c.why, dig: 0, beats: 0, touching: null, end: s, events: [], horizon: 0,
    tracks: new Map(), burns: new Map(), takes: new Map(), scoops: new Map(), deaths: new Map(), dead: false,
  };
  if (!c.ok) return p;
  p.dig = c.cost.dig / BEAT;
  p.beats = (c.cost.dig + c.cost.left) / BEAT;
  p.touching = c.cost.touching;
  const w = cloneState(s);
  start(w, action);
  const from = new Map(s.bodies.map((b) => [b.id, { x: b.x, z: b.z }]));
  const total = c.cost.dig + c.cost.left + PREVIEW_AFTER * BEAT;
  let fuse: number | null = null;                        // the bomb this action lights: what it does is the point of the move
  const burning = (): boolean => { const f = fuse === null ? null : findFile(w, fuse); return f !== null && f.file.t > 0 && isWhite(f.body); };
  for (let i = 0; (i < total || burning()) && !w.over; i++) {
    if (!w.act) {
      if (p.end === s) p.end = cloneState(w);
      start(w, { type: 'wait', beats: PREVIEW_AFTER });
    }
    tick(w);
    p.horizon++;
    for (const event of w.events) {
      p.events.push({ at: i + 1, event });
      if ((event.k === 'burn' || event.k === 'eaten') && !p.burns.has(event.file)) p.burns.set(event.file, i + 1);
      if (event.k === 'steal') { const m = event.scoop ? p.scoops : p.takes; if (!m.has(event.file)) m.set(event.file, i + 1); }
      if ((event.k === 'shatter' || event.k === 'fall') && !p.deaths.has(event.body)) p.deaths.set(event.body, i + 1);
      if (event.k === 'lit') fuse = event.file;
      if (event.k === 'dead') p.dead = true;
    }
    w.events = [];
    if ((i + 1) % (BEAT / 2) === 0) {
      for (const b of w.bodies) {
        const start0 = from.get(b.id) ?? { x: b.x, z: b.z };
        const t = p.tracks.get(b.id);
        if (t) t.push({ x: b.x, z: b.z });
        else if (Math.hypot(b.x - start0.x, b.z - start0.z) > 0.05) p.tracks.set(b.id, [start0, { x: b.x, z: b.z }]);
      }
    }
  }
  if (p.end === s) p.end = cloneState(w);
  return p;
}
