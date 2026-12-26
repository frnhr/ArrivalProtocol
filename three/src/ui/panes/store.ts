import { BLOCKS, COPY, DECODE, LETTER, MASK, MASK_WATCH, SIZE, WIPE, ratingName } from '../../sim/balance';
import type { File, Item, Program, World } from '../../sim/types';
import { cls, h, money, rows, text } from '../kit/dom';
import type { MakePane } from '../types';
import { tint } from './gateway';
import { button, slow, type Act } from './parts';

/** What changes: a label, before and after as words, and as shares of the best there is. */
interface Gain { what: string; was: string; is: string; a: number; b: number }
const two = (n: number): string => String(Math.round(n * 100) / 100);
const program = (i: Item): Program | undefined => { const n = i.id.split(' ')[0]!; return i.file?.program ?? (n in SIZE ? n as Program : undefined); };
const size = (i: Item): number => { const p = program(i); return i.file?.size ?? (p ? SIZE[p] + (+(i.id.split(' ')[1] ?? 1) >= 3 ? 1 : 0) : 0); /* as in sim/make.ts */ };
const g0 = (w: World, i: Item): boolean => w.gateway.memory.some((f) => !!f.program && f.program === program(i));
const blocks = (n: number): string => `${n} ${n === 1 ? 'block' : 'blocks'}`;
function gain(w: World, i: Item): Gain | null {
  const g = w.gateway, p = program(i), v = i.file?.v ?? +(i.id.split(' ')[1] ?? 1), num = +(i.id.split(' ')[1] ?? 0);
  if (p) {
    const have = Math.max(0, ...g.memory.filter((f) => f.program === p).map((f) => f.v ?? 1)), now = have > v ? 0 : have;
    const secs = (what: string, t: readonly number[], unit = ' s'): Gain => ({ what, was: now ? two(t[now]!) + unit : 'none', is: two(t[v]!) + unit, a: now ? t[5]! / t[now]! : 0, b: t[5]! / t[v]! });
    if (p === 'breaker') return secs('a letter', LETTER); if (p === 'eraser') return secs('a log line', WIPE); if (p === 'decode') return secs('a block', DECODE);
    if (p === 'copier') return { what: 'blocks a second', was: now ? two(COPY.rate * COPY.version[now as 1]) : 'none', is: two(COPY.rate * COPY.version[v as 1]), a: now ? COPY.version[now as 1] / 3 : 0, b: COPY.version[v as 1] / 3 };
    if (p === 'mask') return { what: `cover, less ${MASK_WATCH} s a watch level`, was: now ? `${MASK[now as 1]} s` : 'none', is: `${MASK[v as 1]} s`, a: MASK[now as 1] / 90, b: MASK[v as 1] / 90 };
    return { what: p === 'bypass' ? 'opens locks up to' : 'version', was: now ? String(now) : 'none', is: String(v), a: now / 5, b: v / 5 };
  }
  if (i.id.startsWith('bank')) return { what: 'blocks of memory', was: String(g.blocks), is: String(BLOCKS[num as 1] ?? g.blocks), a: g.blocks / 48, b: (BLOCKS[num as 1] ?? 0) / 48 };
  if (i.id.startsWith('cpu')) return { what: 'processor units', was: two(g.cpu), is: String(num), a: g.cpu / 3, b: num / 3 };
  if (i.id.startsWith('dish')) return { what: 'link speed', was: two(g.dish), is: String(num), a: g.dish / 3, b: num / 3 };
  if (i.id === 'propellant') return { what: 'burns', was: String(g.propellant), is: String(g.propellant + 1), a: g.propellant / 3, b: (g.propellant + 1) / 3 };
  return null;
}
/** The colour it will have in memory. */
const mark = (i: Item): string => { const p = program(i); return p ? tint({ name: p, program: p, kind: 'program' } as File) : '#4a6483'; };
export const makeStore: MakePane = (ui) => {
  const { host } = ui, acts = new Map<string, Act>(), list = h('div', { class: 'pg-list scroll shop' }), have = h('b', { class: 'white' }), room = h('b', { class: 'white' });
  const el = h('div', { class: 'pg' }, h('div', { class: 'pg-top' }, h('span', { class: 'dim' }, 'You have'), have, h('span', { class: 'grow' }), h('span', { class: 'dim' }, 'Free memory'), room), list);
  /** The order when the page was opened: nothing moves under the pointer, and what was bought stays where it was. */ let order: string[] = [], quiet = 0; const at = (i: Item): number => { const k = order.indexOf(i.id); return k < 0 ? 1e3 : k; };
  type Row = { head: string } | { item: Item };
  const draw = (): void => {
    const w = host.w, best = (i: Item): number => Math.max(0, ...w.gateway.memory.filter((f) => f.program && f.program === program(i)).map((f) => f.v ?? 1)),
      // not for sale: what came with the gateway and is still there, and versions below the one you run
      items = host.sim.store(w).filter((i) => order.includes(i.id) || !(i.has && i.price === 0) && !(program(i) && +(i.id.split(' ')[1] ?? 1) < best(i))), part = (k: Item['kind'], head: string): Row[] => { const x = items.filter((i) => i.kind === k).sort((a, b) => at(a) - at(b) || Number(!!a.has) - Number(!!b.has) || a.rating - b.rating || a.price - b.price); return x.length ? [{ head }, ...x.map((item) => ({ item }))] : []; };
    const free = w.gateway.blocks - host.sim.used(w); text(have, money(w.credits)); text(room, `${free} of ${w.gateway.blocks} blocks`);
    const all = [...part('program', 'Programs'), ...part('hardware', 'Hardware, fitted to your gateway')]; if (!order.length) order = all.flatMap((r) => 'item' in r ? [r.item.id] : []);
    rows(list, all, (r) => 'head' in r ? r.head : r.item.id, (r) => {
      if ('head' in r) return h('div', { class: 'head' }, r.head);
      const b = button(ui, 'BUY', { guard: () => performance.now() > quiet, done: () => { quiet = performance.now() + 700; } }); acts.set(r.item.id, b); const bar = (c: string): HTMLElement => h('span', { class: `bar ${c}` }, h('i'));
      return h('div', { class: 'item cols-store' }, h('div', { style: { borderLeftColor: mark(r.item) } }, h('b'), h('span', { class: 'dim size' }), h('div', { class: 'what' }, r.item.what)), h('div', { class: 'gain' }, h('div', { class: 'l' }, h('span', { class: 'dim' }), h('span', { class: 'dim' }, ' to '), h('b'), h('span', { class: 'dim' })), bar('was'), bar('is')), h('span', { class: 'r white' }), b.el);
    }, (e, r) => {
      if ('head' in r) return; const i = r.item, [a, g, p, b] = e.children as unknown as [HTMLElement, HTMLElement, HTMLElement, HTMLElement], act = { t: 'buy', item: i.id } as const, no = host.why(act), again = i.price === 0 || (!!i.has && !no && !!program(i));
      text(a.children[0]!, i.name); text(a.children[1]!, size(i) ? blocks(size(i)) : ''); text(a.children[2]!, i.what);
      const own = !!i.has && !(again && !no), x = gain(w, i); g.style.visibility = x && !own ? '' : 'hidden';
      if (x) { const l = g.children[0]!.children; text(l[0]!, x.was); text(l[2]!, x.is); text(l[3]!, x.what); (g.children[1]!.firstElementChild as HTMLElement).style.width = `${x.a * 100}%`; (g.children[2]!.firstElementChild as HTMLElement).style.width = `${x.b * 100}%`; }
      const short = !i.has && w.rating >= i.rating && w.credits < i.price; text(p, i.has || again ? '' : money(i.price)); cls(p, 'dim', short); cls(e, 'own', own); cls(e, 'shut', w.rating < i.rating);
      const btn = acts.get(i.id)!; btn.set(act, own ? 'YOU HAVE IT' : again ? 'FETCH, FREE' : w.rating < i.rating ? `needs ${ratingName(i.rating)}` : 'BUY', again ? `Fetch ${i.name} again. You have paid for it.` : `Buy ${i.name} for ${money(i.price)}.${size(i) ? ` It takes ${blocks(size(i))} of memory${g0(w, i) ? ' and replaces the one you have' : ''}.` : ''}`); cls(b, 'can', !own && !no); cls(e, 'again', again);
    });
  };
  const s = slow(draw, 0.3);
  return { el, title: () => 'Store', update: s.tick, event: s.now, shown: (on) => { order = []; if (on) s.now(); } };
};
