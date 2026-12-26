import { h, type Desk, type Page } from './dom';
import type { ShipBrief } from '../../app/types';
import { track } from './orbit';
import { W } from './words';

/** The desk's clock is the player's own; the year is not. */
export function deskTime(): string {
  const d = new Date(), p = (v: number): string => String(v).padStart(2, '0');
  return `2093-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/** The strip along the top of every desk screen. */
export function bar(page: Page, where: string): { el: HTMLElement; tick(): void } {
  const time = h('span', 'bar-t');
  const menu = h('button', 'bar-m', 'MENU', h('kbd', '', 'Esc'));
  menu.type = 'button';
  menu.tabIndex = -1;
  menu.addEventListener('click', () => page.desk.menu());
  const el = h('header', 'bar', h('span', 'bar-d', W.desk), h('span', 'bar-w', where), time, menu);
  let shown = '';
  const tick = (): void => { const v = deskTime(); if (v !== shown) time.textContent = shown = v; };
  tick();
  return { el, tick };
}

const opened = new Map<string, number>();
/** Seconds to her closest point. The fall goes on in real time from the first look at the contact, while other screens are open too. */
export function fallClock(desk: Desk, brief: ShipBrief): () => number {
  const c = desk.host.campaign(), key = `${brief.id}/${c.seed}/${c.watch}/${c.log.length}`, tr = track(brief.id, c.watch), began = opened.get(key) ?? Date.now();
  opened.set(key, began);
  return () => Math.max(tr.last + tr.turns * 30, tr.open - (Date.now() - began) / 1000);
}
