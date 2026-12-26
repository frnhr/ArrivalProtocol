import { h, rows } from '../kit/dom';
import type { MakePane } from '../types';
import { prose, slow, stamp } from './parts';

export const makeNews: MakePane = (ui) => {
  const list = h('div', { class: 'pg-list scroll wire' }), empty = h('div', { class: 'pg-none' }, 'No news yet.');
  const el = h('div', { class: 'pg' }, h('div', { class: 'head cols-news' }, h('span', {}, 'Time'), h('span', {}, 'Cislunar news, all stations')), list);
  const draw = (): void => {
    const all = [...ui.host.w.news].sort((a, b) => b.at - a.at);
    rows(list, all, (n) => `${n.at} ${n.text.slice(0, 40)}`, (n) => {
      // the headline is the first line, or the first sentence
      const cut = n.text.includes('\n') ? n.text.indexOf('\n') : (/[.?!](?=\s)/.exec(n.text)?.index ?? n.text.length - 1) + 1, body = h('div', { class: 'body' }); prose(ui, body, n.text.slice(cut).trim());
      return h('div', { class: 'item cols-news' }, h('span', { class: 'dim' }, stamp(ui, n.at)), h('div', {}, h('b', {}, n.text.slice(0, cut).trim()), body));
    }, () => {});
    if (!all.length) list.append(empty);
  };
  const s = slow(draw, 0.5);
  return { el, title: () => 'News', update: s.tick, event: s.now, shown: (on) => { if (on) s.now(); } };
};
