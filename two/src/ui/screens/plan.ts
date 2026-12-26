// The station plan, drawn from the same text map as the deck of the last mission.
import type { Deck, Tile } from '../../app/types';
import { h, svg } from './dom';

export function plan(deck: Pick<Deck, 'map' | 'rooms' | 'doors'>, note: (room: string) => string): HTMLElement {
  const { map } = deck, H = map.length, U = 10, L = Math.max(...map.map((r) => r.length));
  const at = (x: number, y: number): string => map[y]?.[x] ?? ' ';
  const s = svg('svg', { viewBox: `-3 -3 ${L * U + 6} ${H * U + 6}`, class: 'plan-s', 'aria-hidden': 'true' });
  const door = (a: Tile, b: Tile): boolean => deck.doors.some((d) => (same(d.a, a) && same(d.b, b)) || (same(d.a, b) && same(d.b, a)));
  const mid: Record<string, { x: number; y: number; n: number }> = {};
  const sealed = new Set(deck.rooms.filter((r) => r.kind === 'office').map((r) => r.key));
  let floor = '', shut = '', outer = '', inner = '', doors = '';
  for (let y = 0; y < H; y++) for (let x = 0; x < L; x++) {
    const c = at(x, y);
    if (c !== ' ') {
      const m = (mid[c] ??= { x: 0, y: 0, n: 0 });
      m.x += x + 0.5; m.y += y + 0.5; m.n++;
      const box = `M${x * U} ${y * U}h${U}v${U}h${-U}z`;
      if (sealed.has(c)) shut += box; else floor += box;
    }
  }
  for (let y = -1; y < H; y++) for (let x = -1; x < L; x++) for (const [dx, dy] of [[1, 0], [0, 1]] as const) {
    const a = at(x, y), b = at(x + dx, y + dy);
    if (a === b) continue;
    const seg = dx ? `M${(x + 1) * U} ${y * U}v${U}` : `M${x * U} ${(y + 1) * U}h${U}`;
    if (a !== ' ' && b !== ' ' && door([x, y], [x + dx, y + dy])) doors += seg;
    else if (a === ' ' || b === ' ') outer += seg; else inner += seg;
  }
  const hatch = svg('pattern', { id: 'plan-h', width: 5, height: 5, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, svg('path', { d: 'M0 0V5', class: 'plan-hl' }));
  s.append(svg('defs', {}, hatch), svg('path', { d: floor, class: 'plan-f' }), svg('path', { d: shut, fill: 'url(#plan-h)' }),
    svg('path', { d: inner, class: 'plan-i' }), svg('path', { d: doors, class: 'plan-d' }), svg('path', { d: outer, class: 'plan-o' }));
  const list = h('ol', 'plan-l');
  deck.rooms.forEach((r, i) => {
    const m = mid[r.key], n = r.kind === 'office';
    if (!m) return;
    s.append(svg('text', { x: (m.x / m.n) * U, y: (m.y / m.n) * U, class: n ? 'plan-n is-shut' : 'plan-n' }, String(i + 1)));
    list.append(h('li', n ? 'is-shut' : '', h('span', 'plan-k', String(i + 1)), h('span', '', r.name), h('span', 'plan-st', note(r.id))));
  });
  return h('div', 'plan', s as unknown as Node, list);
}
const same = (a: Tile, b: Tile): boolean => a[0] === b[0] && a[1] === b[1];
