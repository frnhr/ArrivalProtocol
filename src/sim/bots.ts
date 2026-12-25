import { FILES, HULLS, TUNE, WEAPONS, arrowSet } from './files';
import { arrowIndex, bodyById, check, has, isShip, isWhite, resolve, start, tick, cloneState } from './step';
import type { Action, Body, FileKind, State } from './types';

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
  v += Math.min(4, Math.max(0, depth)) * 3;
  if (depth === 0) v -= 6;
  for (const f of me.files) v += FILE_WORTH[f.kind];
  v += HULLS[me.hull].slots * 0.8;
  for (const b of s.bodies) {
    if (b.id === me.id) continue;
    if (isWhite(b)) {
      v -= 7 + b.files.length * 0.9;
      for (const f of b.files) if (WEAPONS.has(f.kind)) v -= b.target === me.id ? 5 : 2;
    } else if (b.freed) {
      v += 8 + b.crew / 60;
      for (const f of b.files) v += FILE_WORTH[f.kind] * 0.5;
      if (b.ttl !== null) v -= 6;
    } else if (b.target === me.id && has(b, 'engine')) v -= has(b, 'bomb') ? 6 : 3;
  }
  v -= (s.trace / s.traceMax) * 6;
  return v;
}

export type Filter = (s: State, a: Action) => boolean;

const SPOTS: [number, number][] = [[-14, -6], [-14, 0], [-14, 6], [-7, -7], [-7, 7], [-5, 0], [0, -7], [0, 7], [3, 0], [9, -7], [9, 7]];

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
          if (isWhite(t) ? f.kind === 'bomb' || f.kind === 'mass' || f.kind === 'update' : t.freed) {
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
  if (has(me, 'engine')) for (const [x, z] of SPOTS) out.push({ type: 'fly', x, z });
  out.push({ type: 'wait', beats: 1 }, { type: 'wait', beats: 2 });
  return out.filter((a) => check(s, a).ok);
}

export interface Policy { name: string; pick(s: State): Action }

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

export interface Report { over: 'dead' | 'jumped'; moves: number; beats: number; crew: number; freed: number; files: number; depth: number; log: Action[]; combos: string[]; end: State }

/** Play a battle out. The bot leaves once the gate is lit and no white ship is left, or when staying is costing it. */
export function play(s0: State, p: Policy, maxBeats = 45): Report {
  const s = cloneState(s0);
  const log: Action[] = [];
  let stale = 0;
  while (!s.over) {
    const lit = s.tick >= s.gateAt;
    const whites = s.bodies.some(isWhite);
    if (lit && (!whites || stale >= 2 || s.tick > maxBeats * 10)) { start(s, { type: 'jump' }); break; }
    const a = p.pick(s);
    if (lit && a.type === 'wait') stale++;
    log.push(a);
    if (!start(s, a)) { start(s, { type: 'wait', beats: 1 }); }
    while (s.act) tick(s);
    if (s.tick > (maxBeats + 40) * 10) break;
  }
  const me = bodyById(s, s.youBody);
  const saved = s.over === 'dead' ? [] : s.bodies.filter((b) => b.freed);
  return {
    over: s.over ?? 'dead', moves: log.filter((a) => a.type !== 'wait').length, beats: s.tick / 10,
    crew: saved.reduce((n, b) => n + b.crew, 0), freed: saved.length, files: me?.files.length ?? 0,
    depth: me?.files.findIndex((f) => f.kind === 'you') ?? -1, log, combos: s.combos, end: s,
  };
}

export const bodyLine = (b: Body): string => `${b.name}#${b.id}[${b.files.map((f) => f.kind).join(',')}]`;
export { FILES, TUNE };
