// What the pages share: a button that says what it will do or why it cannot, a dated line, text with addresses in it.
import '../pages.css';
import { cls, h, text } from '../kit/dom';
import type { Ui } from '../types';
import type { Action, Id } from '../../sim/types';

export interface Act { el: HTMLButtonElement; set(a: Action | null, label?: string, hint?: string): void }
/** `hint`: exactly what a click does. The reason why it cannot comes from the sim. */
export function button(ui: Ui, label: string, o: { go?: boolean; hint?: string; done?: (a: Action) => void; /** false: not now, the click is not meant */ guard?: () => boolean } = {}): Act {
  let a: Action | null = null, hint = o.hint ?? '';
  const no = (): string | null => a ? ui.host.why(a) : null;
  const say = (): void => { const n = no(); ui.hint(n ?? (hint || null), n ? 'no' : 'plain'); };
  const el = h('button', { class: `btn${o.go ? ' go' : ''}`, type: 'button', on: {
    pointerenter: () => { say(); }, pointerleave: () => { ui.hint(null); },
    click: () => { if (!a || o.guard && !o.guard()) return; if (no()) { ui.host.sound.ui('no'); say(); return; } ui.host.sound.ui('click'); const did = a; ui.host.act(did); o.done?.(did); ui.hint(null); /* the line below now says what came of it; the hint comes back with the pointer */ },
  } }, label);
  return { el, set(next, l, t) { a = next; if (l !== undefined) text(el, l); if (t !== undefined) hint = t; el.hidden = !a; if (a) cls(el, 'off', !!no()); } };
}
export const hinted = (ui: Ui, e: HTMLElement, s: () => string): HTMLElement => { e.addEventListener('pointerenter', () => ui.hint(s())); e.addEventListener('pointerleave', () => ui.hint(null)); return e; };
export const nodeName = (ui: Ui, id: Id): string => ui.host.w.nodes.find((n) => n.id === id)?.name ?? ui.host.sim.machine(ui.host.w, id)?.name ?? id;
/** '11 Jun 05:40' */
export const stamp = (ui: Ui, at: number): string => { const d = ui.host.sim.date(ui.host.w, at); return `${d.slice(8, 10)} ${MONTHS[+d.slice(5, 7) - 1] ?? ''} ${d.slice(11, 16)}`; };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** A place that can be clicked: with no link up it becomes the end of the route. */
export function place(ui: Ui, node: Id, label: string): HTMLElement {
  const e = h('span', { class: 'addr', on: { click: (ev) => { ev.stopPropagation(); ui.host.sound.ui('click'); ui.aim(node); if (ev.shiftKey) ui.go('map'); }, dblclick: () => ui.go('map') } }, label);
  return hinted(ui, e, () => `${nodeName(ui, node)}. ${ui.host.w.link ? 'Click: mark it on the map.' : 'Click: aim the route at it.'}`);
}
/** Paragraphs in which addresses and the names of known places can be clicked. */
export function prose(ui: Ui, box: HTMLElement, s: string): void {
  const by = new Map<string, Id>(); for (const n of ui.host.w.nodes) { by.set(ui.address(n.id), n.id); if (n.name.length > 3 && n.name === n.name.toUpperCase()) by.set(n.name, n.id); }
  const names = [...by.keys()].sort((a, b) => b.length - a.length).map((k) => k.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const find = names.length ? new RegExp(`(?<![\\w.])(${names.join('|')})(?![\\w-])`, 'g') : null;
  box.replaceChildren(...s.split(/\n\s*\n/).map((para) => { const p = h('p'); let at = 0; if (find) for (const m of para.matchAll(find)) { p.append(para.slice(at, m.index), place(ui, by.get(m[0])!, m[0])); at = m.index + m[0].length; } p.append(para.slice(at)); return p; }));
}
/** Calls `f` a few times a second at most, and at once when asked. */
export function slow(f: () => void, every = 0.2): { tick(dt: number): void; now(): void } { let t = every; return { tick(dt) { t += dt; if (t >= every) { t = 0; f(); } }, now() { t = 0; f(); } }; }
