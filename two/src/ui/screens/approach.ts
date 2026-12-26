import type { ShipBrief, SpaceShotName } from '../../app/types';
import { button, h, Page, pane, reveal, rows, type Desk } from './dom';
import { bar, fallClock } from './frame';
import { clock, falls, km, track } from './orbit';
import { createPlot } from './plot';
import { W } from './words';

export function approach(desk: Desk, brief: ShipBrief): Promise<void> {
  return new Promise((resolve) => {
    const A = W.approach, p = new Page(desk, 'approach'), top = bar(p, `${A.contact} ${brief.ship}`), tr = track(brief.id, desk.host.campaign().watch);
    const before = fallClock(desk, brief);

    const card = pane('ap-card', A.contact, tr.designation,
      h('h1', 'ap-ship', brief.ship), h('p', 'ap-kind', brief.kind),
      h('div', 'ap-facts', h('p', '', `${brief.silent}.`), h('p', 'is-amber', brief.pass)), rows([A.crew, String(brief.crew)], [A.answer, A.none]),
      h('div', 'ap-lines', ...brief.lines.map((l) => h('p', '', l))));
    const v = { alt: h('b', ''), speed: h('b', ''), fall: h('b', ''), tca: h('b', ''), last: h('b', '') };
    const u = (b: HTMLElement, unit: string): HTMLElement => h('span', '', b, h('small', 'unit', unit));
    const plot = createPlot(tr, brief.ship);
    const track_ = pane('ap-track', A.track, null, plot.el, rows(
      [tr.end > 0 ? A.hit : A.closest, v.tca], [A.surface, u(v.alt, 'km')], [A.speed, u(v.speed, 'km/s')], [A.climb, u(v.fall, 'km/s')], [A.last, h('span', 'is-amber', v.last)], [A.window, `${A.turns(tr.turns)}, ${clock(tr.turns * 30).slice(3)}`]));

    const view = h('div', 'ap-view', h('i', 'c1'), h('i', 'c2'), h('i', 'c3'), h('i', 'c4')), label = h('span', 'ap-cam');
    const tabs = (['approach', 'telescope'] as const).map((shot, i) => button(shot === 'approach' ? A.camera : A.telescope, String(i + 1), () => show(shot), 'tab'));
    const go = button(A.board, 'Enter', () => { desk.host.sound('confirm'); p.close(); resolve(); }, 'is-main is-wide');
    view.append(h('div', 'ap-tabs', ...tabs, label));
    p.primary = go;
    p.el.append(top.el, h('div', 'ap-left', card, go), view, track_);

    let shot: SpaceShotName | null = null;
    const show = (s: 'approach' | 'telescope'): void => {
      if (s === shot) return;
      if (shot) desk.host.sound('pick');
      shot = s;
      tabs.forEach((t, i) => t.setAttribute('aria-pressed', String((i === 0) === (s === 'approach'))));
      view.classList.toggle('is-tele', s === 'telescope');
      label.textContent = s === 'approach' ? A.from : brief.id.includes('threshold') ? A.lensShuttle : A.lens;
      void desk.host.space.shot(s, { ship: brief.id }).catch(() => undefined);
    };
    show('approach');
    const place = (): void => { const r = view.getBoundingClientRect(); if (r.width) desk.host.space.frame?.({ x: r.x, y: r.y, w: r.width, h: r.height }); };
    const seen = new ResizeObserver(() => { place(); drawn = -1; });
    seen.observe(view);
    p.gone = () => { seen.disconnect(); desk.host.space.frame?.(null); };

    let drawn = -1;
    const set = (e: HTMLElement, s: string): void => { if (e.textContent !== s) e.textContent = s; };
    p.tick = (t) => {
      top.tick();
      const b = before(), f = falls(tr, b);
      set(v.alt, km(f.alt, 1)); set(v.speed, f.speed.toFixed(4)); set(v.fall, (-f.climb).toFixed(4)); set(v.tca, clock(b)); set(v.last, clock(b - tr.last));
      if (drawn < 0 || t - drawn > 1) { drawn = t; plot.draw(b); }
    };
    p.key = (e) => { const t = tabs[Number(e.key) - 1]; if (t) t.click(); return !!t; };
    desk.host.sound('open');
    void reveal(p.run, [view, card, ...card.querySelectorAll('.rows > div, .ap-lines p'), track_, ...track_.querySelectorAll('.rows > div'), go], 85).then(() => { go.classList.remove('hid'); p.run.hurry(); });
    p.el.addEventListener('pointerdown', () => p.run.hurry());
  });
}
