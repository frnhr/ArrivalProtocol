import { BEAT, FILES, HULLS, TUNE, WEAPONS, arrowSet } from './files';
import { PREVIEW_AFTER } from './preview';
import { makeRng } from './rng';
import { alongLine, arrowIndex, bodyById, burnsLeft, canUndo, check, cloneState, flareVictims, flyPoint, has, hostileLeft, isShip, isWhite, resolve, scoopable, start, tick, undoTo } from './step';
import type { Action, Body, FileInst, FileKind, State } from './types';

// Search bots. They prove the rules have depth (a planner must beat a greedy player, which must beat an idle one), they
// tune the numbers, and the encounter director uses the cheap one to throw away boards with no answer.

export const FILE_WORTH: Record<FileKind, number> = {
  you: 0, update: -9, plate: 2, engine: 3, gun: 5, rail: 7, launcher: 7, hook: 6, bomb: 1.5, shield: 5, forge: 6, mass: 2,
  clock: 4, copy: 3, zip: 2, fan: 4, link: 4, lock: 0.5, proxy: 3, rm: 3, sleep: 3, undo: 3,
};

export function worth(s: State): number {
  if (s.over === 'dead') return -1000;
  const me = bodyById(s, s.youBody)!;
  let v = 0;
  const depth = me.files.findIndex((f) => f.kind === 'you');
  // Four files of cover are plenty in a fight; on the way down every one counts that the fire will still ask for.
  v += Math.min(s.entry ? burnsLeft(s, me) : 4, Math.max(0, depth)) * 3;
  if (depth === 0) v -= 6;
  for (const f of me.files) v += FILE_WORTH[f.kind];
  v += HULLS[me.hull].slots * 0.8;
  for (const b of s.bodies) {
    if (b.id === me.id) continue;
    if (isWhite(b)) {
      v -= 7 + b.files.length * 0.9;
      // A gun that has something solid in its way is hardly aimed at you at all: that is what cover is worth.
      const open = b.target === me.id && alongLine(s, b, me.x, me.z, 80)[0]?.id === me.id;
      for (const f of b.files) if (WEAPONS.has(f.kind)) v -= open || (b.target === me.id && f.kind !== 'gun' && f.kind !== 'hook') ? 5 : 2;
    } else if (b.freed) {
      // On the way down a friend is worth what its files buy it, and never more than your own next plate: nobody is saved by half.
      const burns = s.entry ? burnsLeft(s, b) : 0;
      v += burns ? 8 * Math.min(1, b.files.length / burns) : 8 + b.crew / 60;
      for (const f of b.files) v += FILE_WORTH[f.kind] * 0.5;
      if (b.ttl !== null) v -= 6;
    } else if (b.target === me.id && has(b, 'engine')) v -= has(b, 'bomb') ? 6 : 3;
  }
  if (s.flare && flareVictims(s).includes(me)) v -= 5;
  v -= (s.trace / s.traceMax) * 6;
  return v;
}

export type Filter = (s: State, a: Action) => boolean;

/**
 * Where people fly to: behind something solid as seen from a ship that shoots at them (its friends are solid too), and
 * out of the sun when a flare is due.
 */
function hidingPlaces(s: State, me: Body): [number, number][] {
  const out: [number, number][] = [];
  const behind = (b: Body, x: number, z: number): void => {
    const dx = b.x - x, dz = b.z - z, d = Math.hypot(dx, dz) || 1, gap = HULLS[b.hull].r + HULLS[me.hull].r + 0.4;
    out.push([b.x + (dx / d) * gap, b.z + (dz / d) * gap]);
  };
  const solid = s.bodies.filter((b) => b.id !== me.id && HULLS[b.hull].r >= 1.2);
  for (const foe of solid) {
    if (!isWhite(foe) || foe.target !== me.id || !foe.files.some((f) => WEAPONS.has(f.kind))) continue;
    for (const b of solid) if (b.id !== foe.id) behind(b, foe.x, foe.z);
  }
  if (s.flare) for (const b of solid) behind(b, b.x + s.flare.dx * 9, b.z + s.flare.dz * 9);
  return out.filter(([x, z]) => Math.abs(x) <= TUNE.arena.x && Math.abs(z) <= TUNE.arena.z);
}

/**
 * Flights that bring something back: the preview rings what a flight will pick up, so people find the ones that take two
 * things at once. The best three by files per beat, from spots beside everything that can be had.
 */
function harvests(s: State, me: Body): [number, number][] {
  const goods = s.bodies.filter((b) => scoopable(s, b));
  const speed = TUNE.flySpeed * (me.files.some((f, i) => f.kind === 'engine' && me.files[i - 1]?.kind === 'clock') ? 2 : 1);
  const found: { at: [number, number]; v: number }[] = [];
  for (const b of goods) {
    const gap = HULLS[b.hull].r + HULLS[me.hull].r + 0.35;
    for (let k = 0; k < 8; k++) {
      const p = flyPoint(s, b.x + Math.cos((k * Math.PI) / 4) * gap, b.z + Math.sin((k * Math.PI) / 4) * gap);
      if (p.dist < 0.5) continue;
      const ux = (p.x - me.x) / p.dist, uz = (p.z - me.z) / p.dist;
      let n = 0;
      for (const o of goods) {
        const along = Math.max(0, Math.min(p.dist, (o.x - me.x) * ux + (o.z - me.z) * uz));
        if (Math.hypot(o.x - me.x - ux * along, o.z - me.z - uz * along) <= HULLS[o.hull].r + HULLS[me.hull].r + TUNE.scoop) n++;
      }
      if (n) found.push({ at: [p.x, p.z], v: Math.min(n, me.slots - me.files.length) / Math.ceil(p.dist / speed) - p.dist * 0.001 });
    }
  }
  return found.sort((a, b) => b.v - a.v).slice(0, 3).map((f) => f.at);
}

export function actions(s: State): Action[] {
  const out: Action[] = [];
  const me = bodyById(s, s.youBody);
  if (!me) return out;
  const ships = s.bodies.filter((b) => b.hull !== 'loose');
  for (const b of s.bodies) {
    b.files.forEach((f, index) => {
      if (f.kind === 'you') {
        for (const t of ships) if (t.id !== me.id && isShip(t)) out.push({ type: 'move', file: f.id, to: t.id, index: t.files.length });
        if (index !== b.files.length - 1) out.push({ type: 'move', file: f.id, to: b.id, index: b.files.length - 1 });
        return;
      }
      if (b.id === me.id) {
        if (index > 0) out.push({ type: 'move', file: f.id, to: b.id, index: 0 });
        if (f.kind === 'update' || f.kind === 'bomb') out.push({ type: 'drop', file: f.id, x: b.x - 4, z: b.z + (b.z > 0 ? -5 : 5) });
        for (const t of ships) {
          if (t.id === me.id) continue;
          if (isWhite(t) ? f.kind === 'bomb' || f.kind === 'mass' || f.kind === 'update' : t.freed && f.kind !== 'bomb') {
            out.push({ type: 'move', file: f.id, to: t.id, index: 0 });
          }
        }
        if (f.kind === 'rm') for (const t of ships) for (const v of t.files) out.push({ type: 'rm', exe: f.id, file: v.id });
        if (f.kind === 'sleep') for (const t of ships) if (isWhite(t)) out.push({ type: 'sleep', exe: f.id, body: t.id });
        return;
      }
      if (b.freed && !b.files.includes(f)) return;
      const depth = me.files.findIndex((q) => q.kind === 'you');
      if (f.kind !== 'update') {
        out.push({ type: 'move', file: f.id, to: me.id, index: f.kind === 'plate' ? 0 : Math.max(0, depth) });
        for (const t of ships) {
          if (t.id !== b.id && t.id !== me.id && isWhite(t) && (f.kind === 'bomb' || f.kind === 'mass')) {
            out.push({ type: 'move', file: f.id, to: t.id, index: 0 });
          }
        }
      }
      if (f.kind === 'update' || (isWhite(b) && WEAPONS.has(f.kind)) || (b.hull === 'missile' && f.kind === 'engine')) {
        out.push({ type: 'drop', file: f.id, x: b.x * 0.5 + 6, z: b.z > 0 ? b.z - 6 : b.z + 6 });
      }
    });
    if (arrowSet(b.files.map((f) => f.kind)) && arrowIndex(b) >= 0) {
      for (const t of ships) if (t.id !== b.id && t.id !== me.id && isWhite(t)) out.push({ type: 'aim', body: b.id, target: t.id });
    }
  }
  if (has(me, 'engine')) {
    for (const [x, z] of hidingPlaces(s, me)) out.push({ type: 'fly', x, z });
    if (me.files.length < me.slots) for (const [x, z] of harvests(s, me)) out.push({ type: 'fly', x, z });
  }
  out.push({ type: 'wait', beats: 1 }, { type: 'wait', beats: 2 });
  return out.filter((a) => check(s, a).ok);
}

export interface Policy { name: string; pick(s: State): Action; filter?: Filter }

/** How a position looks a few beats from now if nobody touches it: the cheapest honest judge of a move. */
const outlook = (s: State, beats: number): number => worth(resolve(s, { type: 'wait', beats }));

const cost = (s: State, a: Action): number => { const c = check(s, a); return c.ok ? (c.cost.dig + c.cost.left) / 10 : 99; };

export function greedy(filter: Filter = () => true, look = 5, name = 'greedy'): Policy {
  return {
    name,
    pick(s) {
      let best: Action = { type: 'wait', beats: 1 }, bestV = outlook(s, look + 1);
      for (const a of actions(s)) {
        if (a.type === 'wait' || !filter(s, a)) continue;
        const next = resolve(s, a);
        const v = outlook(next, look) - cost(s, a) * 0.15;
        if (v > bestV + 0.01) { bestV = v; best = a; }
      }
      return best;
    },
  };
}

export function planner(depth = 3, width = 6, look = 5, filter: Filter = () => true): Policy {
  return {
    name: `planner${depth}`,
    pick(s) {
      interface Node { s: State; first: Action; v: number }
      let front: Node[] = [];
      const expand = (from: State, first: Action | null, spent: number): Node[] => actions(from)
        .filter((a) => filter(from, a))
        .map((a) => {
          const n = resolve(from, a);
          return { s: n, first: first ?? a, v: outlook(n, look) - (spent + cost(from, a)) * 0.15 };
        });
      front = expand(s, null, 0).sort((p, q) => q.v - p.v).slice(0, width);
      let best = front[0]!;
      for (let d = 1; d < depth; d++) {
        const next = front.flatMap((n) => (n.s.over ? [n] : expand(n.s, n.first, (n.s.tick - s.tick) / 10)));
        next.sort((p, q) => q.v - p.v);
        const seen = new Set<string>();
        front = next.filter((n) => { const k = JSON.stringify([n.first, n.v.toFixed(2)]); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, width);
        if (front[0] && front[0].v > best.v) best = front[0];
      }
      return best.first;
    },
  };
}

export const idle: Policy = { name: 'idle', pick: () => ({ type: 'wait', beats: 2 }) };

// ---------------------------------------------------------------- people

/** How a person falls short of a search: sees few of the moves, looks a short way, judges roughly, overlooks things. */
export interface Skill {
  name: string;
  sees: [number, number];          // how many of the possible moves come to mind
  look: number;                    // beats imagined past the end of a move
  noise: number;                   // spread of the judgement, in worth() points
  misses: number;                  // chance that a decision is made without looking ahead at all
  blind: number;                   // chance to let go although the picture shows the skull
  depth: number;                   // moves planned in a row
}
export const SKILLS = {
  novice: { name: 'novice', sees: [8, 10], look: 2, noise: 24, misses: 0.5, blind: 0.15, depth: 1 },
  average: { name: 'average', sees: [10, 14], look: 3, noise: 5, misses: 0.1, blind: 0.03, depth: 1 },
  expert: { name: 'expert', sees: [20, 24], look: 3, noise: 1, misses: 0, blind: 0, depth: 2 },
} as const satisfies Record<string, Skill>;

/** How often somebody who sees the skull looks for another way before giving in. */
const SECOND_THOUGHTS = 6;

export function human(skill: Skill, seed: number, filter: Filter = () => true): Policy {
  const rng = makeRng(seed);
  // Two dice make a hump: small misjudgements are common, wild ones rare.
  const wobble = (): number => (rng.next() + rng.next() - 1) * skill.noise;
  // The filter comes last: somebody who refuses to fly has no extra attention for everything else.
  // Where to fly your own ship always crosses their mind, a few places beside whatever else they notice: goods and cover
  // are the big things on the field.
  const minded = (s: State): Action[] => {
    const all = rng.shuffle(actions(s).filter((a) => a.type !== 'wait'));
    const flights = all.filter((a) => a.type === 'fly').slice(0, 4);
    return [...flights, ...all.filter((a) => a.type !== 'fly').slice(0, rng.int(...skill.sees))].filter((a) => filter(s, a));
  };
  const think = (s: State): Action => {
    const look = rng.next() < skill.misses ? 0 : skill.look;
    const judge = (from: State, a: Action, spent: number): { a: Action; s: State; v: number; spent: number } => {
      const next = resolve(from, a);
      const total = spent + cost(from, a);
      return { a, s: next, v: outlook(next, look) - total * 0.15 + wobble(), spent: total };
    };
    const wait: Action = { type: 'wait', beats: 1 };
    const first = [wait, ...minded(s)].map((a) => judge(s, a, 0)).sort((p, q) => q.v - p.v);
    let best = first[0]!;
    if (skill.depth > 1) {
      for (const f of first.slice(0, 4)) {
        if (f.s.over) continue;
        for (const a of minded(f.s)) {
          const then = judge(f.s, a, f.spent);
          if (then.v > best.v) best = { ...then, a: f.a };
        }
      }
    }
    return best.a;
  };
  return {
    name: skill.name, filter,
    // The game draws a skull on a move that kills you before you let go of it, so nearly everybody thinks again.
    pick(s) {
      let a = think(s);
      if (rng.next() < skill.blind) return a;
      for (let i = 0; i < SECOND_THOUGHTS && resolve(s, a, PREVIEW_AFTER).over === 'dead'; i++) a = think(s);
      return a;
    },
  };
}

// ---------------------------------------------------------------- playing a battle out

export interface Report { over: 'dead' | 'jumped'; moves: number; beats: number; crew: number; freed: number; files: number; depth: number; undos: number; log: Action[]; combos: string[]; end: State }

/** With nothing left to fear, people fill their pockets while it is still free: the best file per beat, into any free slot. */
function pickLoot(s: State, until: number, filter: Filter): Action | null {
  const me = bodyById(s, s.youBody)!;
  if (me.files.length >= me.slots) return null;
  let best: Action | null = null, bestV = 1;         // two and a half beats are a percent of the bar: scraps are not worth it
  const weigh = (f: FileInst, a: Action): void => {
    const beats = cost(s, a);
    if (f.kind === 'bomb' || f.kind === 'mass' || f.kind === 'lock' || s.tick + beats * BEAT > until || !filter(s, a)) return;
    const v = FILE_WORTH[f.kind] / beats;
    if (v > bestV) { bestV = v; best = a; }
  };
  for (const b of s.bodies) {
    if (b.id === me.id || b.freed) continue;             // what freed ships carry comes along by itself
    for (const f of b.files) weigh(f, { type: 'move', file: f.id, to: me.id, index: 0 });
    if (scoopable(s, b)) weigh(b.files[0]!, { type: 'fly', x: b.x, z: b.z });
  }
  return best;
}

/** Play a battle out. The bot leaves once the gate is lit and no white ship is left, or when staying is costing it. */
export function play(s0: State, p: Policy, maxBeats = 45): Report {
  let s = cloneState(s0);
  let before: State | null = null, beforeAt = 0;       // the state undo.exe goes back to, and its place in the log
  const log: Action[] = [];
  let stale = 0, undos = 0;
  for (;;) {
    if (s.over === 'dead' && before && canUndo(before, s)) { s = undoTo(before, s); before = null; log.length = beforeAt; undos++; }
    if (s.over) break;
    const lit = s.tick >= s.gateAt;
    const whites = s.bodies.some(isWhite);
    const loot = p.name !== 'idle' && !s.entry && !hostileLeft(s) ? pickLoot(s, s0.gateAt, p.filter ?? (() => true)) : null;
    if (lit && !loot && (!whites || stale >= 2 || s.tick > maxBeats * BEAT)) { start(s, { type: 'jump' }); break; }
    const a = loot ?? p.pick(s);
    if (lit && a.type === 'wait') stale++;
    log.push(a);
    const snapshot = cloneState(s);
    if (a.type !== 'wait') { before = snapshot; beforeAt = log.length - 1; }
    if (!start(s, a)) throw new Error(`${p.name} chose an impossible move: ${JSON.stringify(a)}`);
    while (s.act) tick(s);
    s.events = [];
    if (s.tick > (maxBeats + 40) * BEAT) break;
  }
  const me = bodyById(s, s.youBody);
  const saved = s.over === 'dead' ? [] : s.bodies.filter((b) => b.freed);
  return {
    over: s.over ?? 'dead', moves: log.filter((a) => a.type !== 'wait').length, beats: s.tick / BEAT,
    crew: saved.reduce((n, b) => n + b.crew, 0), freed: saved.length, files: me?.files.length ?? 0,
    depth: me?.files.findIndex((f) => f.kind === 'you') ?? -1, undos, log, combos: s.combos, end: s,
  };
}

export const bodyLine = (b: Body): string => `${b.name}#${b.id}[${b.files.map((f) => f.kind).join(',')}]`;
export { FILES, TUNE };
