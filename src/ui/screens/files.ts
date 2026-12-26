import type { Portrait } from '../../game/contracts';
import { FILES, PROGRAM_BELOW } from '../../sim/files';
import type { FileKind, HullKind } from '../../sim/types';
import { icon } from '../icons';
import { hullSvg, type HullTone } from './hulls';
import { el, svg, type Screen } from './kit';

// Files and ships as the screens show them, in the look of the battle windows: a solid icon cell in the folder's colour.

const stem = (kind: FileKind): string => FILES[kind].name.slice(0, FILES[kind].name.indexOf('.'));
const dots = (kind: FileKind): HTMLElement => el('span', 'fdots', ...Array.from({ length: FILES[kind].size }, () => el('i')));

/** Where the file is that a program works on. A folder window has it below, a folder lying on its side has it next door. */
type Under = 'below' | 'to its right' | 'to its left';

function dress<T extends HTMLElement>(e: T, kind: FileKind, under: Under): T {
  e.classList.add(`k-${kind}`);
  if (PROGRAM_BELOW.has(kind)) e.classList.add('program');
  e.dataset.tip = FILES[kind].name;
  e.dataset.text = PROGRAM_BELOW.has(kind) ? FILES[kind].blurb.replace(' below', ` ${under}`) : FILES[kind].blurb;
  return e;
}

/** A file as one row of a folder window. */
export function fileRow(kind: FileKind): HTMLElement {
  const { name } = FILES[kind];
  return dress(el('div', 'frow', svg(icon(kind), 'fcell'), el('span', 'fname', stem(kind), el('em', '', name.slice(stem(kind).length))), dots(kind)), kind, 'below');
}

/** A file as a key: the icon over its short name. Keys stand in a row, nose first on the left unless `under` says otherwise. */
export function fileKey(kind: FileKind, tag: 'button' | 'span' = 'span', under: Under = 'to its right'): HTMLElement {
  return dress(el(tag, 'fkey', svg(icon(kind), 'fcell'), el('span', 'fname', stem(kind))), kind, under);
}

/** One hover box for a whole screen: whatever carries data-tip explains itself under the pointer or the keyboard focus. */
export function tips(screen: Screen): void {
  const box = el('div', 'tip'), name = el('b'), text = el('span');
  box.append(name, text);
  box.setAttribute('role', 'tooltip');
  screen.root.append(box);
  const show = (target: EventTarget | null): void => {
    const of = target instanceof Element ? target.closest<HTMLElement>('[data-tip]') : null;
    box.classList.toggle('on', !!of);
    if (!of) return;
    name.textContent = of.dataset.tip!;
    if (of.dataset.key) name.append(el('kbd', '', of.dataset.key));
    text.textContent = of.dataset.text ?? '';
    const a = of.getBoundingClientRect(), w = box.offsetWidth, h = box.offsetHeight;
    const above = a.y > h + 14;
    box.style.left = `${Math.round(Math.max(8, Math.min(window.innerWidth - w - 8, a.x + a.width / 2 - w / 2)))}px`;
    box.style.top = `${Math.round(above ? a.y - h - 8 : a.bottom + 8)}px`;
  };
  screen.listen(screen.root, 'pointerover', (e) => show(e.target));
  screen.listen(screen.root, 'pointerleave', () => show(null));
  screen.listen(screen.root, 'pointerdown', () => show(null));
  screen.listen(screen.root, 'focusin', (e) => { if (e.target instanceof Element && e.target.matches(':focus-visible')) show(e.target); });
  screen.listen(screen.root, 'focusout', () => show(null));
}

const TONE: Record<Parameters<Portrait>[2], HullTone> = { mine: 'mine', freed: 'freed', white: 'rival', grey: 'neutral' };

/** A ship: the picture of its real model, and the flat drawing until that is there. The old picture stays up meanwhile. */
export class ShipPicture {
  readonly root: HTMLElement;
  private key = '';

  constructor(cls: string, private readonly portrait: Portrait | undefined) {
    this.root = el('span', `ship-pic ${cls}`);
  }

  show(hull: HullKind, files: readonly FileKind[], side: Parameters<Portrait>[2]): this {
    const key = `${hull}/${files.join()}/${side}`;
    if (key === this.key) return this;
    this.key = key;
    const draw = (): void => { this.root.innerHTML = hullSvg(hull, TONE[side]); };
    if (!this.portrait) { draw(); return this; }
    // The drawing only shows (by CSS, after a moment) when the picture takes its time: no flash of flat art before each one.
    if (!this.root.firstChild) { draw(); this.root.classList.add('waiting'); }
    const img = el('img');
    img.alt = ''; img.draggable = false;
    this.portrait(hull, files.slice(), side).then(async (url) => {
      img.src = url;
      await img.decode();
      if (this.key !== key) return;
      this.root.replaceChildren(img);
      this.root.classList.remove('waiting');
    }).catch((error: unknown) => {
      console.warn(`no picture of ${key}`, error);
      if (this.key === key) { draw(); this.root.classList.remove('waiting'); }
    });
    return this;
  }
}
