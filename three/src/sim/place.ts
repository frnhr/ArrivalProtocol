// Where things are, what sees what, and what a route is worth.
import { COPY, DELAY, HUNT, RELAYS_MAX, REMEMBER, TRACE, WATCH } from './balance';
import type { Body, Id, Machine, Node, Path, RouteInfo, Sight, V2, World } from './types';

export const nodeOf = (w: World, id: Id | null | undefined): Node | undefined => w.nodes.find((n) => n.id === id);
export const machineOf = (w: World, id: Id | null | undefined): Machine | undefined => w.machines.find((m) => m.id === id) ?? w.machines.find((m) => m.node === id);
export const dist = (a: V2, b: V2): number => Math.hypot(a[0] - b[0], a[1] - b[1]);

const along = (w: World, p: Path, t: number, deep: number): V2 => {
  switch (p.t) {
    case 'point': return p.p;
    case 'ground': { const b = w.bodies.find((x) => x.id === p.body); if (!b) return [0, 0]; const a = p.at + b.spin * t; return [b.at[0] + b.r * Math.cos(a), b.at[1] + b.r * Math.sin(a)]; }
    case 'orbit': {
      const b = w.bodies.find((x) => x.id === p.round), n = b ? null : nodeOf(w, p.round);
      const c: V2 = b ? b.at : n && deep < 4 ? along(w, n.path, t, deep + 1) : [0, 0], a = p.at + (2 * Math.PI * t) / p.period;
      return [c[0] + p.r * Math.cos(a), c[1] + p.r * Math.sin(a)];
    }
    case 'transfer': {
      if (t >= p.end) return p.then ? along(w, p.then, t, deep) : p.to;
      const k = Math.max(0, (t - p.start) / Math.max(1, p.end - p.start)), s = k * k * (3 - 2 * k) * 0.35 + k * 0.65, dx = p.to[0] - p.from[0], dy = p.to[1] - p.from[1], up = 4 * s * (1 - s) * p.bend;
      return [p.from[0] + dx * s - dy * up, p.from[1] + dy * s + dx * up];       // bend: how far the middle stands off, as a share of the way
    }
  }
};
export const place = (w: World, id: Id, at = w.now): V2 => { const n = nodeOf(w, id); return n ? along(w, n.path, at, 0) : [0, 0]; };

/** The body a straight line between two points runs through. Discs are taken a little small, so that a dish on the ground sees its horizon. */
const inTheWay = (bodies: readonly Body[], a: V2, b: V2): 'earth' | 'moon' | null => {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy || 1;
  for (const c of bodies) {
    const k = Math.min(1, Math.max(0, ((c.at[0] - a[0]) * dx + (c.at[1] - a[1]) * dy) / l)), x = a[0] + dx * k - c.at[0], y = a[1] + dy * k - c.at[1];
    if (x * x + y * y < (c.r * 0.985) ** 2) return c.id;
  }
  return null;
};
const blocked = (w: World, a: Id, b: Id, t: number): 'earth' | 'moon' | null => inTheWay(w.bodies, place(w, a, t), place(w, b, t));

const AHEAD = 1800, STEP = 5;
interface Seen { by: 'earth' | 'moon' | null; from: number; to: number; sure: boolean; pa: unknown; pb: unknown }
const seen = new WeakMap<World, Map<string, Seen>>();
const pathKey = (w: World, n: Node | undefined): unknown => (n?.path.t === 'orbit' && n.path.round !== 'earth' && n.path.round !== 'moon' ? nodeOf(w, n.path.round)?.path : n?.path);
export const sight = (w: World, a: Id, b: Id, at = w.now): Sight => {
  let c = seen.get(w); if (!c) seen.set(w, (c = new Map()));
  const key = a < b ? `${a}|${b}` : `${b}|${a}`, na = nodeOf(w, a < b ? a : b), nb = nodeOf(w, a < b ? b : a), pa = pathKey(w, na), pb = pathKey(w, nb);
  if (!na || !nb) return { ok: false, left: 0 };
  let s = c.get(key);
  if (!s || s.pa !== pa || s.pb !== pb || at < s.from || at >= s.to || (!s.sure && at > s.from + AHEAD / 6)) {
    const by = blocked(w, na.id, nb.id, at); let t = at, sure = false;
    while (t < at + AHEAD) {
      const n = t + STEP;
      if (!!blocked(w, na.id, nb.id, n) !== !!by) { let lo = t, hi = n; for (let i = 0; i < 6; i++) { const m = (lo + hi) / 2; if (!!blocked(w, na.id, nb.id, m) !== !!by) hi = m; else lo = m; } t = hi; sure = true; break; }
      t = n;
    }
    s = { by, from: at, to: t, sure, pa, pb }; c.set(key, s);
  }
  return s.by ? { ok: false, left: s.to - at, blocked: s.by } : { ok: true, left: s.to - at };
};

const side = (w: World, p: V2): string => { let best = '', d = Infinity; for (const b of w.bodies) { const k = dist(p, b.at) - b.r; if (k < d) { d = k; best = b.id; } } return best; };
const span = (w: World): number => (w.bodies.length > 1 ? dist(w.bodies[0]!.at, w.bodies[1]!.at) : 600);
const own = (w: World, n: Node | undefined): boolean => !!n && (!!n.mine || w.keys.some((k) => k.machine === machineOf(w, n.id)?.id));

/** What one relay adds to the trace, seconds before the target's own watch. */
export const depthOf = (w: World, id: Id): number => (machineOf(w, id)?.depth ?? TRACE.hop) + (own(w, nodeOf(w, id)) ? TRACE.mine : 0);
/** A watched machine that traced you a moment ago goes on where it stopped. The bank does not let you see that. */
const awake = (w: World, m: Machine | undefined, full: number): { gone: number; calm: number } | undefined => {
  if (!m || !m.watch || m.quiet || nodeOf(w, m.node)?.mine) return undefined; const t = w.flags[`trace:${m.id}`], calm = REMEMBER - (w.now - Number(w.flags[`traceat:${m.id}`] ?? -1e9));
  return typeof t === 'number' && calm > 0 ? { gone: Math.min(t, full * 0.9), calm } : undefined;
};
export const route = (w: World, nodes: readonly Id[]): RouteInfo => {
  const at = nodes.map((n) => place(w, n)), sides = at.map((p) => side(w, p)), far = span(w);
  const hops = nodes.slice(1).map((to, i) => { const from = nodes[i]!; return { ...sight(w, from, to), from, to, delay: DELAY.near + (DELAY.far - DELAY.near) * Math.min(1, dist(at[i]!, at[i + 1]!) / far) }; });
  const target = nodes.length > 1 ? machineOf(w, nodes.at(-1)) : undefined, last = nodeOf(w, nodes.at(-1)), relays = nodes.slice(1, last?.kind === 'relay' && !target?.watch ? undefined : -1);
  let sum = TRACE.base; for (const r of relays) sum += depthOf(w, r); for (let i = 1; i < nodes.length; i++) if (sides[i] !== sides[i - 1]) sum += TRACE.far;
  const watch = last?.kind === 'relay' && !target?.watch ? 1 : WATCH[target?.watch ?? 1] ?? 1, over = Math.max(0, hops.length - 3);
  const echo = w.gateway.memory.some((f) => f.program === 'tracer' && (f.v ?? 1) >= 2 && f.part_of === undefined) ? TRACE.echo : 1, full = last?.kind === 'interceptor' ? HUNT.interceptorTrace : sum * watch * echo, still = awake(w, target, full);
  return {
    hops, ok: hops.length > 0 && hops.every((h) => h.ok), left: hops.length ? Math.min(...hops.map((h) => (h.ok ? h.left : 0))) : 0,
    traceTime: full - (still?.gone ?? 0), full, ...(still ? { awake: still } : {}), speed: COPY.rate * w.gateway.dish * (1 - Math.min(COPY.most, COPY.hop * over)), delay: hops.reduce((s, h) => s + h.delay, 0),
  };
};

export const mayRelay = (w: World, n: Node): boolean => n.known && n.id !== w.gateway.node && (n.kind === 'relay' || !!n.mine) && !machineOf(w, n.id)?.down;
/** Best way to a node over relays in sight. 'short': fewest hops. 'deep': most trace time (a beam search, wide enough for some twenty relays). */
export const findRoute = (w: World, to: Id, how: 'short' | 'deep', most = RELAYS_MAX): Id[] | null => {
  const g = w.gateway.node, relays = w.nodes.filter((n) => n.id !== to && mayRelay(w, n)).map((n) => n.id), sides = new Map([g, to, ...relays].map((n) => [n, side(w, place(w, n))]));
  const need = how === 'deep' ? 100 : 15, ok = (a: Id, b: Id, s: number): boolean => { const v = sight(w, a, b); return v.ok && v.left > s; };
  interface Way { ids: Id[]; score: number }
  for (const s of how === 'deep' ? [need * 1.6, need, 45, 12] : [60, need]) {
    let beam: Way[] = [{ ids: [g], score: 0 }], best: Way | null = null;
    for (let n = 0; n <= most && beam.length; n++) {
      for (const b of beam) if (ok(b.ids.at(-1)!, to, s)) { const score = b.score + (sides.get(b.ids.at(-1)!) !== sides.get(to) ? TRACE.far : 0); if (!best || score > best.score) best = { ids: [...b.ids, to], score }; }
      if (best && how === 'short') break;
      if (n === most) break;
      const next: Way[] = [];
      for (const b of beam) for (const r of relays) if (!b.ids.includes(r) && ok(b.ids.at(-1)!, r, s)) next.push({ ids: [...b.ids, r], score: b.score + depthOf(w, r) + (sides.get(b.ids.at(-1)!) !== sides.get(r) ? TRACE.far : 0) });
      // keep some of every last relay, or the beam ends where the target cannot be seen
      const per = new Map<Id, number>(); beam = next.sort((x, y) => y.score - x.score).filter((x) => { const l = x.ids.at(-1)!, c = per.get(l) ?? 0; per.set(l, c + 1); return c < 12; });
    }
    if (best) return best.ids;
  }
  return null;
};
