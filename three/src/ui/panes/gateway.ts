import { COPY, DECODE, LETTER, MASK, WIPE } from '../../sim/balance';
import type { File } from '../../sim/types';
import type { MakePane } from '../types';
import { blocks, DOES, full, type DeskUi } from '../hands';
import { cls, h, money, rows, text } from '../kit/dom';

const TINT: Record<string, string> = { breaker: '#2b66b8', copier: '#26808f', eraser: '#6b559f', tracer: '#837245', decode: '#357c63', mask: '#51677f', bypass: '#8c566a', trail: '#4b7d92', driver: '#4c7550', data: '#3f6191', text: '#3a4e69', system: '#8d9aa8', blob: '#2f3f57' };
export const tint = (f: File): string => f.name.startsWith('operator') ? '#dbe6f0' : TINT[f.program ?? f.kind] ?? '#3a4e69';
const KIND = { program: 'program', driver: 'driver', data: 'data', text: 'text', system: 'system', blob: 'data' } as const;

/** Memory: one solid grid of blocks, the list under it, and what the chosen file says. */
export const makeGateway: MakePane = (ui0) => {
  const ui = ui0 as DeskUi, { host } = ui;
  const used = h('b', { class: 'white' }), room = h('span', { class: 'dim' }), need = h('span', { class: 'warn need' });
  const grid = h('div', { class: 'mem-grid' }), list = h('div', { class: 'mem-list scroll' }), more = h('div', { class: 'mem-more' });
  const el = h('div', { class: 'gateway', 'data-own': true }, h('div', { class: 'mem-head' }, used, room, need), grid, list, more);
  let grown = false /* a long table took the middle */, hover: string | null = null, sel: string | null = null, sig = '', moreSig = '', t = 0;

  const point = (id: string | null): void => { hover = id; for (const e of el.querySelectorAll<HTMLElement>('[data-file]')) cls(e, 'hot', !!id && e.dataset.file === id); if (!sel && roomy()) more1(); };
  const pick = (f: File): void => {
    if (f.program) { ui.hold(ui.held === f.id ? null : f.id); return; }
    sel = sel === f.id ? null : f.id; host.sound.ui('open'); { const g = find(sel ?? undefined), long = !!g && !g.sealed && (g.lines ?? []).reduce((n, x) => n + 12 + x.value.length, 0) > 150; if (long && !host.w.link) { ui.grow('gateway', true); grown = true; } else if (grown) { grown = false; ui.grow('gateway', false); } } more1();
  };
  const watch = (e: HTMLElement, get: () => File | undefined): void => {
    e.addEventListener('pointerenter', () => { const f = get(); point(f?.id ?? null); if (f && !ui.hands.file) ui.hint(says(f)); });
    e.addEventListener('pointerleave', () => { point(null); if (!ui.hands.file) ui.hint(null); });
    e.addEventListener('pointerdown', (p) => { const f = get(); if (f) ui.hands.grab(p, f, true); });
    e.addEventListener('click', () => { const f = get(); if (f) pick(f); });
  };
  const says = (f: File): string => f.program ? `${full(f)}, ${blocks(f.size)}. ${DOES[f.program]}` : f.name === 'operator' ? `operator, ${blocks(f.size)}. ${DOES.operator}` : `${f.name}, ${blocks(f.size)}. Click to read, drag to a computer to upload`;
  const find = (id?: string): File | undefined => host.w.gateway.memory.find((f) => f.id === id);
  const keyOf = (f: File): number => host.w.gateway.memory.filter((m) => m.program).indexOf(f) + 1;

  function draw(): void {
    const g = host.w.gateway, want = ui.hands.wanted, cols = g.blocks > 36 ? 8 : g.blocks > 28 ? 6 : g.blocks > 20 ? 7 : 5, n = Math.ceil(g.blocks / cols);
    const u = g.memory.reduce((s, f) => s + f.size, 0), free = g.blocks - u;
    text(used, `${u}`); text(room, ` of ${g.blocks} blocks`); text(need, want ? want.size > free ? `needs ${want.size}, free ${Math.max(0, free)}` : `takes ${want.size}` : ''); cls(need, 'fits', !!want && want.size <= free);
    const s = [Math.round(el.clientHeight / 20), g.blocks, want?.id ?? '', ...g.memory.map((f) => f.id + f.size)].join(); if (s === sig) return; sig = s;
    grid.style.setProperty('--cols', cols + ''); grid.style.setProperty('--rh', `${Math.round(Math.min(66, Math.max(26, el.clientHeight * 0.4 / n / host.settings.scale)))}px`); grid.replaceChildren();
    let at = 0;
    const run = (f: File | null, size: number, kind: string): void => {
      // a file is a run of blocks: one piece per line of the grid, the name goes on the widest
      const pieces: { r: number; c: number; w: number }[] = []; for (let left = size, p = at; left > 0;) { const c = p % cols, w = Math.min(left, cols - c); pieces.push({ r: Math.floor(p / cols), c, w }); p += w; left -= w; }
      const best = pieces.reduce((a, b) => b.w > a.w ? b : a, pieces[0]!);
      for (const p of pieces) {
        const e = h('div', { class: `piece ${kind}`, style: { gridRow: `${p.r + 1}`, gridColumn: `${p.c + 1} / span ${p.w}`, ...(f && kind === '' ? { background: tint(f) } : {}) } });
        e.style.setProperty('--w', p.w + '');
        if (f && kind === '') { e.dataset.file = f.id; e.dataset.use = `file::${f.id}`; cls(e, 'oper', f.name === 'operator'); if (p === best && f.name.length <= p.w * 10) e.append(h('span', {}, f.name.length > p.w * 9 ? f.name.split('.')[0]! : f.name)); watch(e, () => find(f.id)); }
        grid.append(e);
      }
      at += size;
    };
    for (const f of g.memory) run(f, f.size, '');
    const fit = want ? Math.min(want.size, Math.max(0, g.blocks - at)) : 0;
    if (fit) run(null, fit, want!.size > g.blocks - at ? 'short' : 'ghost');
    for (let i = at; i < g.blocks; i++) grid.append(h('div', { class: 'piece free', style: { gridRow: `${Math.floor(i / cols) + 1}`, gridColumn: `${i % cols + 1}` } }));
    point(hover);
  }
  function lines(): void {
    const mem = host.w.gateway.memory, order = [...mem.filter((f) => f.program), ...mem.filter((f) => !f.program)];
    rows(list, order, (f) => f.id, (f) => {
      const e = h('div', { class: 'row mem-row', 'data-file': f.id, 'data-use': `file::${f.id}` }, h('i', { class: 'key' }), h('i', { class: 'sw', style: { background: tint(f) } }), h('span', { class: 'grow' }), h('span', { class: 'dim ver' }), h('span', { class: 'num' }));
      watch(e, () => find(f.id)); return e;
    }, (e, f) => {
      const c = e.children, k = keyOf(f); text(c[0]!, f.program && k < 9 ? k + '' : ''); text(c[2]!, f.name); text(c[3]!, f.program ? `v${f.v ?? 1}` : f.sealed ? 'sealed' : f.part_of ? 'broken' : f.inUse ? 'in use' : KIND[f.kind]); text(c[4]!, f.size + '');
      cls(e, 'sel', ui.held === f.id || sel === f.id); cls(e, 'oper', f.name === 'operator');
    });
  }
  /** Room to spare under the list: what is under the pointer or in hand, else what the gateway is made of. */
  const spare = (): number => (el.clientHeight - grid.offsetHeight) / host.settings.scale - host.w.gateway.memory.length * 22 - 44, roomy = (): boolean => spare() > 84;
  const two = (n: number): string => String(Math.round(n * 100) / 100), fact = (k: string, v: string): HTMLElement => h('div', { class: v.length > 8 ? 'spec wide' : 'spec' }, h('span', { class: 'dim' }, k), h('i'), h('b', {}, v));
  const facts = (f: File): HTMLElement[] => {
    const v = (f.v ?? 1) as 1, g = host.w.gateway, o = [fact('Takes', blocks(f.size))], p = f.program; if (p) o.push(fact('Version', `${v}`));
    if (p === 'breaker') o.push(fact('One letter', `${two(LETTER[v] / g.cpu)} s`)); if (p === 'eraser') o.push(fact('One log line', `${two(WIPE[v] / g.cpu)} s`), fact('Leaves behind', +v > 1 ? 'nothing' : '[line removed]')); if (p === 'decode') o.push(fact('One block', `${two(DECODE[v] / g.cpu)} s`), fact('Opens seals to', `level ${v}`));
    if (p === 'copier') o.push(fact('Blocks a second', two(COPY.rate * COPY.version[v] * g.dish))); if (p === 'mask') o.push(fact('Cover', `${MASK[v]} s`)); if (p === 'bypass') o.push(fact('Holds locks to', `level ${v}`)); return o;
  };
  const spec = (): void => {
    const g = host.w.gateway, f = find(hover ?? ui.held ?? undefined), s = f ? `spec ${f.id} ${f.v} ${g.cpu} ${g.dish}` : `spec ${[g.cpu, g.dish, g.router, g.radar, g.propellant, g.node].join()}`; cls(more, 'on', true); if (s === moreSig) return; moreSig = s;
    if (f) more.replaceChildren(h('div', { class: 'more-top' }, h('b', { class: 'white' }, f.name), h('span', { class: 'dim' }, KIND[f.kind])), ...facts(f), h('p', { class: 'dim' }, f.program ? DOES[f.program] : f.name === 'operator' ? DOES.operator : 'Click to read it. Drag it to a computer to upload it.'));
    else more.replaceChildren(h('div', { class: 'more-top' }, h('b', { class: 'white' }, host.w.nodes.find((n) => n.id === g.node)?.name ?? ''), h('span', { class: 'dim' }, 'your gateway')), fact('Processor', `${two(g.cpu)}x`), fact('Dish', `${two(g.dish)}x`), fact('Router', g.router ? 'fitted' : 'none'), fact('Radar', g.radar ? 'fitted' : 'none'), fact('Propellant', `${g.propellant} ${g.propellant === 1 ? 'burn' : 'burns'}`));
  };
  function more1(): void {
    cls(el, 'roomy', roomy()); cls(el, 'tight', spare() < 136); if (!find(sel ?? undefined) && roomy()) { spec(); return; }
    const f = find(sel ?? undefined), l = host.w.link, s = f ? [f.id, l?.folder, l?.rights, f.sealed, JSON.stringify(f.lines ?? '')].join() : ''; if (s === moreSig || more.contains(document.activeElement) && f) return; moreSig = s; more.replaceChildren(); cls(more, 'on', !!f); if (!f) return;
    more.append(h('div', { class: 'more-top' }, h('b', { class: 'white' }, f.name), h('span', { class: 'dim' }, [f.date?.slice(0, 10), f.by].filter(Boolean).join('  '))));
    if (f.sealed) more.append(h('p', { class: 'dim' }, 'Sealed. Use decode on it.'));
    else if (f.name === 'operator') more.append(h('p', {}, DOES.operator));
    else if (f.text) more.append(h('p', {}, f.text));
    else if (f.part) more.append(h('p', {}, `Driver for the ${f.part}. A machine that has it can use its ${f.part}.`));
    for (const x of f.sealed ? [] : f.lines ?? []) more.append(line(x.key, x.value, x.edit, (v) => { const a = { t: 'edit', where: null, file: f.id, key: x.key, value: v } as const, no = host.why(a); if (no) { ui.hint(no, 'no'); host.sound.ui('no'); } else host.act(a); }));
    const act = h('div', { class: 'more-act' });
    if (l && l.up >= l.route.length - 1) { const a = { t: 'upload', file: f.id, folder: l.folder ?? '/' } as const, no = host.why(a); act.append(h('button', { class: `btn${no ? ' off' : ' go'}`, 'data-hint': no ?? `Upload ${f.name} to ${l.folder ?? '/'}`, on: { click: () => { const n = host.why(a); if (n) { ui.hint(n, 'no'); host.sound.ui('no'); } else host.act(a); } } }, 'UPLOAD')); }
    if (f.worth) { const a = { t: 'sell', file: f.id } as const; act.append(h('button', { class: 'btn', 'data-hint': `Sell ${f.name} for ${money(f.worth)}`, on: { click: () => { if (host.why(a) === null) host.act(a); } } }, `SELL ${money(f.worth)}`)); }
    if (act.childElementCount) more.append(act);
  }
  return {
    el, title: () => 'GATEWAY',
    update(dt) { if ((t -= dt) > 0) return; t = 0.1; draw(); lines(); if (sel && !find(sel)) sel = null; more1(); },
  };
};

/** One line of a data file: a key and a value, some can be changed on the spot. */
export function line(key: string, value: string, edit: 'text' | 'number' | readonly string[] | undefined, set: (v: string) => void): HTMLElement {
  const k = h('span', { class: 'dim k' }, key);
  if (!edit) return h('div', { class: 'line' }, k, h('span', { class: 'v' }, value));
  if (typeof edit !== 'string') return h('div', { class: 'line can' }, k, h('span', { class: 'opts' }, ...edit.map((o) => h('button', { class: o === value ? 'opt on' : 'opt', 'data-hint': `Set ${key} to ${o}`, on: { click: () => set(o) } }, o))));
  const i = h('input', { value, spellcheck: 'false', 'data-hint': `Change ${key}: type, then Enter`, ...(edit === 'number' ? { inputmode: 'decimal' } : {}) });
  i.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') i.blur(); if (e.key === 'Escape') { i.value = value; i.blur(); } });
  i.addEventListener('focus', () => i.select()); i.addEventListener('blur', () => { if (i.value !== value) set(i.value.trim()); });
  return h('div', { class: 'line can' }, k, i);
}
