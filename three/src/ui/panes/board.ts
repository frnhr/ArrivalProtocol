import { HAGGLE, RATINGS, ratingName } from '../../sim/balance';
import type { Contract, Id } from '../../sim/types';
import { clock, cls, h, money, rows, text } from '../kit/dom';
import type { MakePane } from '../types';
import { button, nodeName, place, slow } from './parts';

export const makeBoard: MakePane = (ui) => {
  const { host } = ui; let sel: Id | null = null, drawn = '';
  const rate = h('b', { class: 'white' }), next = h('span', { class: 'dim grow' }), fill = h('i'), owe = h('b', { class: 'white' });
  const pay = button(ui, 'PAY 500');
  const list = h('div', { class: 'pg-list scroll' }), empty = h('div', { class: 'pg-none' }, 'Nothing on the board. New work comes in all the time.');
  const title = h('h2'), from = h('span'), sum = h('b', { class: 'pay' }), brief = h('div', { class: 'pg-text' }), wants = h('ol', { class: 'asked' }), places = h('div', { class: 'places' }), terms = h('span', { class: 'dim grow' });
  const more = button(ui, 'ASK FOR MORE'), take = button(ui, 'ACCEPT', { go: true, hint: 'Take this contract and mark the place on the map. You can hold three.', done: (a) => { const c = host.w.contracts.find((x) => a.t === 'take' && x.id === a.contract); if (c?.state === 'taken') ui.mark(c.places[0] ?? null); } });
  const view = h('div', { class: 'pg-view' }, h('header', {}, h('div', { class: 'grow' }, title, h('div', { class: 'dim' }, 'Client  ', from)), sum),
    h('div', { class: 'scroll pg-body' }, brief, h('div', { class: 'sub' }, 'Asked'), wants, h('div', { class: 'sub' }, 'Where'), places), h('footer', {}, terms, more.el, take.el));
  const el = h('div', { class: 'pg split' }, h('div', { class: 'pg-top' }, h('span', { class: 'dim' }, 'Your rating'), rate, h('span', { class: 'bar rate' }, fill), next, h('span', { class: 'dim' }, 'You owe'), owe, pay.el),
    h('div', { class: 'cols-board head' }, h('span', {}, 'Contract'), h('span', {}, 'Client'), h('span', {}, 'Closes'), h('span', { class: 'r' }, 'Pays')), list, view);

  const draw = (): void => {
    const w = host.w, all = w.contracts.filter((c) => c.state === 'offered' || c.state === 'taken'), can = (c: Contract): boolean => w.rating >= c.needs;
    const order = (c: Contract): number => c.state === 'taken' ? 0 : can(c) ? 1 : 2 + c.needs;
    all.sort((a, b) => order(a) - order(b));
    if (!all.some((c) => c.id === sel)) sel = (all.find((c) => c.state === 'offered' && can(c)) ?? all[0])?.id ?? null;
    const at = RATINGS.filter(([p]) => w.rating >= p).length - 1, here = RATINGS[at]?.[0] ?? 0, up = RATINGS[at + 1];
    text(rate, ratingName(w.rating)); text(next, up ? `${up[1]} at ${up[0]} ${up[0] === 1 ? 'point' : 'points'}, you have ${w.rating}` : ''); fill.style.width = `${up ? (w.rating - here) / (up[0] - here) * 100 : 100}%`;
    text(owe, money(w.debt)); const part = Math.min(500, w.debt); pay.set(w.debt > 0 ? { t: 'pay', amount: part } : null, `PAY ${money(part)}`, `Pay ${money(part)} of what you owe the board.`);
    rows(list, all, (c) => c.id, (c) => h('div', { class: 'row cols-board', on: { pointerdown: () => { sel = c.id; host.sound.ui('click'); draw(); } } }, h('span', { class: 'grow name' }), h('span', { class: 'grow from' }), h('span', { class: 'when' }), h('span', { class: 'r' })), (e, c) => {
      const [a, b, d, p] = e.children as unknown as [Element, Element, Element, Element];
      cls(e, 'sel', c.id === sel); cls(e, 'shut', !can(c)); text(a, c.title); text(b, c.from); text(p, money(c.pay));
      text(d, c.state === 'taken' ? 'in hand' : !can(c) ? `needs ${ratingName(c.needs)}` : c.until === null ? '' : clock(c.until - w.now)); cls(d, 'good', c.state === 'taken');
    });
    if (!all.length) list.append(empty);
    const c = all.find((x) => x.id === sel); view.classList.toggle('blank', !c); if (!c) return;
    const sign = `${c.id} ${c.brief}`;
    if (sign !== drawn) {
      drawn = sign; text(title, c.title); text(from, c.from); brief.replaceChildren(h('p', {}, c.brief.trim()));
      wants.replaceChildren(...c.words.map((s) => h('li', {}, s))); places.replaceChildren(...c.places.map((p) => h('div', {}, place(ui, p, nodeName(ui, p)), h('span', { class: 'dim' }, ui.address(p)))));
      (places.previousElementSibling as HTMLElement).hidden = !c.places.length;
    }
    text(sum, money(c.pay)); const ask = Math.round(c.pay * (1 + HAGGLE.more) / 10) * 10, open = c.state === 'offered';
    text(terms, [c.state === 'taken' ? 'In hand' : !can(c) ? `Needs ${ratingName(c.needs)}` : c.until === null ? 'No time limit' : `Closes in ${clock(c.until - w.now)}`, c.advance ? `${money(c.advance)} in advance` : '', `${c.rating} ${c.rating === 1 ? 'point' : 'points'}`, c.haggled ? 'price settled' : ''].filter(Boolean).join('   '));
    more.set(open && can(c) && !c.haggled ? { t: 'haggle', contract: c.id } : null, undefined, `Ask for ${money(ask)}. You can ask once. About every second client agrees; the price does not drop.`);
    take.set(open ? { t: 'take', contract: c.id } : null, can(c) ? 'ACCEPT' : `NEEDS ${ratingName(c.needs).toUpperCase()}`);
  };
  const s = slow(draw);
  return { el, title: () => 'Board', update: s.tick, event: s.now, shown: (on) => { if (on) s.now(); },
    key: (e) => { if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return false; const k = [...list.children].map((x) => (x as HTMLElement).dataset.key!).filter(Boolean), i = k.indexOf(sel ?? ''); sel = k[Math.max(0, Math.min(k.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))] ?? sel; s.now(); return true; } };
};
