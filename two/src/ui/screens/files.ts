import type { FileKind } from '../../app/types';
import { glyph } from '../kit';
import { h } from './dom';
import { fileText, W } from './words';

/** A file as a row of a folder, drawn with the shared kit. As a button it can be dragged and has the keyboard. */
export function row(kind: FileKind, o: { top?: boolean; note?: string; still?: boolean; live?: boolean } = {}): HTMLElement {
  const e = h(o.live ? 'button' : 'div', `k-row${o.top ? ' is-top' : ''}${o.still ? ' is-still' : ''}`);
  if (e instanceof HTMLButtonElement) e.type = 'button';
  e.innerHTML = glyph(kind);
  const note = o.note ?? (o.top ? W.prepare.topMark : '');
  e.append(h('span', 'k-row-name', kind));
  if (note) e.append(h('span', 'k-row-end', note));
  e.title = fileText(kind);
  return e;
}
export const empty = (note = ''): HTMLElement => h('div', 'k-row is-free', note && h('span', 'k-row-end', note));
