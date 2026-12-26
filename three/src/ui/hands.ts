import type { Action, File, Id, Program, World } from '../sim/types';
import type { Host } from '../app/types';
import type { Ui } from './types';
import { cls, h, text } from './kit/dom';

/** What the player has in hand: a program that sticks to the cursor, or a file being dragged. */
export interface Hands {
  readonly file: File | null; readonly own: boolean; readonly dragging: boolean;
  /** file under the pointer that may be copied here: the memory grid shows the room it needs */ wanted: File | null;
  take(file: Id | null): void;
  /** pointerdown on a file row: a drag starts after a few pixels */ grab(e: PointerEvent, file: File, own: boolean): void;
  /** Blue hairlines on what the held thing can be used on. */ mark(): void;
}
export interface DeskUi extends Ui { hands: Hands }

type Kind = 'password' | 'file' | 'entry' | 'machine';
const KIND: Record<Program, Kind> = { breaker: 'password', copier: 'file', eraser: 'file', decode: 'file', tracer: 'machine', mask: 'machine', bypass: 'machine', trail: 'machine' };
/** What each program is for, in one line. */
export const DOES: Record<Program | 'operator', string> = {
  breaker: 'Opens a password. Use it on a password line.', copier: 'Copies files over the link, both ways.', eraser: 'Deletes files and log lines.', tracer: 'Shows how far a trace has come. Works while it is in memory.',
  decode: 'Unseals a sealed file.', mask: 'A watched machine notices later.', bypass: 'Holds a lock open while it runs.', trail: 'Shows who walks back along your old log lines.', operator: 'In use. Cannot be deleted.',
};
export const blocks = (n: number): string => `${n} block${n === 1 ? '' : 's'}`;
export const full = (f: File): string => f.program ? `${f.name} ${f.v ?? 1}` : f.name;

/** Marks for elements: data-use="file:<machine or empty>:<id>" | "entry:<id>" | "password:<user>" | "machine:", data-folder="/nav", data-own (my memory). */
export function makeHands(root: HTMLElement, host: Host, ui: () => Ui): Hands {
  const name = h('b'), size = h('span', { class: 'dim' }), tip = h('div', { class: 'held' }, name, size); root.append(tip);
  let id: Id | null = null, drag: { file: File; own: boolean } | null = null, start: { x: number; y: number; file: File; own: boolean } | null = null, over: Element | null = null, eat = false;
  const mine = (w: World, f: Id | null): File | null => w.gateway.memory.find((m) => m.id === f) ?? null;
  const file = (): File | null => drag ? drag.file : mine(host.w, id);
  const where = (f: string): string => f ? host.sim.machine(host.w, f)?.name ?? 'there' : 'your memory';

  /** What a click or a drop on this element would do. */
  /** With a link up a click on your own program changes hands, it never deletes: drop the eraser on it for that. */
  const safe = (id: Id): boolean => !drag && !!host.w.link && !!mine(host.w, id)?.program;
  const what = (el: Element | null): { a: Action; words: string; at: Element } | null => {
    const f = file(); if (!f || !el) return null;
    const own = drag ? drag.own : true;
    if (!own) { const at = el.closest('[data-own]'); return at ? { a: { t: 'copy', file: f.id }, words: `Copy ${f.name} to your memory, ${blocks(f.size)}`, at } : null; }
    if (f.program) {
      const at = f.program === 'eraser' ? el.closest('[data-use^="file:"],[data-use^="entry:"]') : el.closest(`[data-use^="${KIND[f.program]}:"]`);
      const [k, a = '', b = ''] = (at as HTMLElement | null)?.dataset.use?.split(':') ?? [];
      if (at && f.program === 'copier' && k === 'file' && a) return { a: { t: 'copy', file: b }, words: 'Copy this file to your memory', at };
      if (at && f.program !== 'copier' && !(k === 'file' && !a && (b === f.id || safe(b)))) {
        const use = (on: Extract<Action, { t: 'use' }>['on'], words: string) => ({ a: { t: 'use', program: f.id, on } as Action, words, at });
        if (k === 'password') return use({ t: 'password', user: a }, `Break the password of ${a}`);
        if (k === 'entry') return use({ t: 'entry', entry: a }, (f.v ?? 1) > 1 ? 'Remove this line from the log' : 'Remove this line. Version 1 leaves "[line removed]"');
        if (k === 'machine') return use({ t: 'machine' }, `Run ${full(f)} on this computer`);
        return use({ t: 'file', where: a || null, file: b }, f.program === 'decode' ? 'Unseal this file' : `Delete this file from ${where(a)}`);
      }
    }
    const at = drag ? el.closest('[data-folder]') : null;
    return at ? { a: { t: 'upload', file: f.id, folder: (at as HTMLElement).dataset.folder! }, words: `Upload ${f.name} to ${(at as HTMLElement).dataset.folder}, ${blocks(f.size)}`, at } : null;
  };
  const mark = (): void => {
    const f = file();
    for (const e of root.querySelectorAll('[data-use],[data-folder],[data-own]')) {
      let on = false; if (f) { const x = what(e); on = !!x && x.at === e && host.why(x.a) === null; } cls(e, 'target', on);
    }
  };
  const show = (): void => { const f = file(); cls(tip, 'on', !!f); cls(root, 'holding', !!f); if (f) { text(name, full(f)); text(size, f.size + ''); } mark(); };
  const say = (): void => { const x = what(over); if (!file()) return; const no = x && host.why(x.a); ui().hint(x ? no ?? x.words : drag ? 'Drop it on a marked place' : `${full(file()!)}: click a marked place. Right click puts it back`, no ? 'no' : 'plain'); };
  const run = (el: Element | null): boolean => {
    const x = what(el); if (!x) return false;
    const no = host.why(x.a); if (no) { host.sound.ui('no'); ui().hint(no, 'no'); return true; }
    host.sound.ui('drop'); host.act(x.a); return true;
  };
  const hands: Hands = {
    get file() { return file(); }, get own() { return drag ? drag.own : true; }, get dragging() { return !!drag; }, wanted: null,
    take(f) { if (id === f) return; id = f; if (f) host.sound.ui('pick'); else ui().hint(null); show(); if (f) say(); },
    grab(e, f, own) { if (e.button === 0) start = { x: e.clientX, y: e.clientY, file: f, own }; }, mark,
  };
  addEventListener('pointermove', (e) => {
    tip.style.transform = `translate(${e.clientX + 14}px, ${e.clientY + 12}px)`;
    if (start && !drag && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 6) { id = null; drag = { file: start.file, own: start.own }; host.sound.ui('pick'); show(); }
    if (!file()) return;
    const el = document.elementFromPoint(e.clientX, e.clientY); if (el !== over || drag) { over = el; say(); }
  });
  addEventListener('pointerup', (e) => {
    start = null; if (!drag) return; eat = true; setTimeout(() => { eat = false; });
    if (!run(document.elementFromPoint(e.clientX, e.clientY))) host.sound.ui('no'); drag = null; ui().hint(null); show();
  });
  root.addEventListener('click', (e) => {
    if (eat) { eat = false; e.stopPropagation(); return; }
    if (id && !drag && run(e.target as Element)) { e.stopPropagation(); e.preventDefault(); const f = file(); if (!f || f.program !== 'eraser') hands.take(null); else show(); }
  }, true);
  root.addEventListener('contextmenu', (e) => { e.preventDefault(); if (id) { host.sound.ui('drop'); hands.take(null); } });
  return hands;
}
