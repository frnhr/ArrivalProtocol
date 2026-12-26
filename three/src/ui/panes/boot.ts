import '../pages.css';
import type { Host } from '../../app/types';
import { h, money } from '../kit/dom';
import { pace } from '../kit/type';

/** Black, one click (the browser wants one before there is sound), eight lines, the desk. Resolves when the desk may show. `?noboot` skips it. */
export async function makeBoot(root: HTMLElement, host: Host): Promise<void> {
  if (new URLSearchParams(location.search).has('noboot')) return;
  const w = host.w, g = w.gateway, back = w.now > 60, p = pace(), n = (x: number, s: string): string => `${x} ${s}${x === 1 ? '' : 's'}`;
  const ask = h('div', { class: 'boot-ask' }, 'click to switch on'), out = h('div', { class: 'boot-out mono' }), el = h('div', { class: 'boot' }, ask, out); root.append(el);
  await new Promise<void>((ok) => { const go = (e: Event): void => { e.preventDefault(); removeEventListener('keydown', go, true); el.removeEventListener('pointerdown', go); ok(); }; addEventListener('keydown', go, true); el.addEventListener('pointerdown', go); });
  host.sound.unlock(); host.sound.mood('boot'); host.sound.ui('open'); ask.remove();
  const hurry = (e: Event): void => { e.preventDefault(); e.stopPropagation(); p.skip(); }; addEventListener('keydown', hurry, true); el.addEventListener('pointerdown', hurry);
  const used = host.sim.used(w), op = g.memory.find((f) => f.inUse), tools = g.memory.filter((f) => f.kind === 'program'), unread = w.mail.filter((m) => !m.read).length;
  const operator: [string, string, string] = ['  operator', n(op?.size ?? 6, 'block'), 'in use'];
  const lines: [string, string, string][] = back ? [['memory', `${used} of ${g.blocks} blocks`, 'restored'], operator, ['clock', host.sim.date(w), 'running']]
    : [['power', 'two panels, in sunlight', 'ok'], ['processor', n(g.cpu, 'unit'), 'ok'], ['memory', `${used} of ${g.blocks} blocks`, 'ok'], ['  programs', n(tools.reduce((s, f) => s + f.size, 0), 'block'), `${tools.length} found`], operator, ['dish', 'pointing', 'ok'], ['clock', host.sim.date(w), 'set'], ['board', `you owe ${money(w.debt)}`, unread ? `${unread} new` : 'open']];
  await p.wait(back ? 0.15 : 0.6);
  for (const [a, b, c] of lines) { const end = h('span'); out.append(h('div', {}, h('span', {}, a), h('span', {}, b), end)); host.sound.ui('key'); await p.wait(back ? 0.08 : 0.12); end.textContent = c; await p.wait(back ? 0.06 : 0.08); }
  await p.wait(back ? 0.3 : 0.7);
  removeEventListener('keydown', hurry, true); host.sound.mood('desk'); el.classList.add('off'); setTimeout(() => el.remove(), host.settings.calm ? 0 : 260);
}
