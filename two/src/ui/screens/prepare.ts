import type { FileKind, Person, ShipBrief } from '../../app/types';
import { button, h, Page, pane, reveal, type Desk } from './dom';
import { empty, row } from './files';
import { bar, fallClock } from './frame';
import { plan } from './plan';
import { clock, track } from './orbit';
import { suitFigure } from './suitfig';
import { extraFiles, KIT, personLine, planState, STATION_DECK, upgradeText, W } from './words';

interface Item { id: number; kind: FileKind; own: boolean }
interface Berth { person: string | null; files: Item[] }
type Load = { t: 'file'; item: Item } | { t: 'person'; id: string };
type Drop = { t: 'suit'; i: number; index: number } | { t: 'store' } | { t: 'roster' } | null;
export interface Loadout { team: { person: string; files: FileKind[] }[]; store: FileKind[] }

const SLOTS = 5;
const ORDER: readonly FileKind[] = ['light', 'air', 'motor', 'eye', 'lock', 'guest'];

export function prepare(desk: Desk, brief: ShipBrief): Promise<Loadout> {
  return new Promise((resolve) => {
    const T = W.prepare, p = new Page(desk, 'prepare'), c = desk.host.campaign(), top = bar(p, `${W.approach.contact} ${brief.ship}`), tr = track(brief.id, c.watch);
    desk.host.space.hide();
    const limit = extraFiles(c), rounds = c.upgrades.includes('round') ? 2 : 1;
    let id = 0, sel = 0, drag: { load: Load; x: number; y: number; ghost: HTMLElement | null; from: HTMLElement } | null = null, over: Drop = null, swallow = false;
    const make = (kind: FileKind, own: boolean): Item => ({ id: id++, kind, own });
    const ready = c.roster.filter((r) => r.status === 'ready');
    const suits: Berth[] = [0, 1, 2].map((i) => ({ person: ready[i]?.id ?? null, files: KIT.map((k) => make(k, true)) }));
    let store: Item[] = c.store.map((k) => make(k, false));

    const roster = h('div', 'k pr-roster'), racks = h('div', 'pr-suits'), shelf = h('div', 'k k-folder pr-store'), note = h('p', 'pr-note'), stage = h('div', 'pr-stage');
    const go = button(T.go, 'Enter', () => {
      const team = suits.flatMap((s) => (s.person ? [{ person: s.person, files: s.files.map((f) => f.kind) }] : []));
      if (!team.length) { desk.host.sound('deny'); return; }
      const left = [...store, ...suits.filter((s) => !s.person).flatMap((s) => s.files.filter((f) => !f.own))];
      desk.host.sound('confirm');
      p.close();
      resolve({ team, store: left.map((f) => f.kind) });
    }, 'is-main is-wide');
    p.primary = go;
    const count = h('b', '');
    racks.append(stage);
    // The drawings stay under the live picture until it has something to show.
    const figures = [0, 1, 2].map(() => h('div', 'pr-fig', suitFigure() as unknown as Node));
    stage.append(...figures);
    const live = desk.host.suits?.(stage) ?? null;
    const cols = [0, 1, 2].map((i) => { const e = h('section', 'k k-folder pr-suit'); e.dataset['suit'] = String(i); return e; });
    racks.append(h('div', 'pr-cols', ...cols));
    shelf.dataset['store'] = '1';
    roster.dataset['roster'] = '1';

    const ups = c.upgrades.length ? c.upgrades.map((u) => h('p', '', h('b', '', upgradeText(u)[0]), h('span', '', upgradeText(u)[1]))) : [h('p', 'dim', T.none)];
    for (const [i, u] of c.upgrades.entries()) ups[i]!.title = upgradeText(u)[1];
    const officer = h('div', 'pr-officer', h('span', '', T.officer), h('span', 'pr-blank'), h('span', '', `${T.post} ${/\d\d:\d\d/.exec(c.confirmedAt)?.[0] ?? ''}`), c.ship >= 2 && h('span', 'pr-over', T.overdue));
    const pStore = pane('pr-p-store', T.store, T.limit(c), shelf), pUps = pane('pr-p-ups', T.upgrades, null, ...ups);
    const pPlan = pane('pr-p-plan', T.plan, null, plan(STATION_DECK, planState(c)), c.docked.length > 0 && h('p', 'pr-docked', `${T.aboard}: ${c.docked.map((n) => n.split(',')[0]).join(', ')}`));
    const pRoster = pane('pr-p-roster', T.roster, null, roster, officer), pSuits = pane('pr-p-suits', T.team, T.help, racks);
    p.el.append(top.el, h('div', 'pr-left', pRoster), h('div', 'pr-mid', pSuits), h('div', 'pr-right', pStore, pUps, pPlan),
      h('footer', 'pr-foot', h('div', 'pr-f-t', h('span', '', `${brief.ship}, ${brief.kind}`), h('span', 'dim', W.approach.last), count, h('span', 'dim', `${W.approach.turns(tr.turns)}`)), note, go));

    const who = (pid: string | null): Person | null => c.roster.find((r) => r.id === pid) ?? null;
    const berthOf = (pid: string): number => suits.findIndex((s) => s.person === pid);
    const suitOf = (item: Item): number => suits.findIndex((s) => s.files.includes(item));
    const say = (t: string): void => { note.textContent = t; };

    function put(item: Item, to: Drop): boolean {
      const from = suitOf(item);
      if (!to || to.t === 'roster') return false;
      if (to.t === 'store') {
        if (from < 0) return false;
        if (item.own) { say(T.stays); return false; }
        suits[from]!.files = suits[from]!.files.filter((f) => f !== item);
        store.push(item);
        return true;
      }
      const s = suits[to.i]!;
      if (from === to.i) {
        const at = s.files.indexOf(item), rest = s.files.filter((f) => f !== item), i = to.index > at ? to.index - 1 : to.index;
        if (i === at) return false;
        s.files = [...rest.slice(0, i), item, ...rest.slice(i)];
        return true;
      }
      if (item.own) { say(T.stays); return false; }
      if (s.files.length >= SLOTS || s.files.filter((f) => !f.own).length >= limit) { say(T.full); return false; }
      if (from >= 0) suits[from]!.files = suits[from]!.files.filter((f) => f !== item); else store = store.filter((f) => f !== item);
      s.files = [...s.files.slice(0, to.index), item, ...s.files.slice(to.index)];
      sel = to.i;
      return true;
    }
    function seat(pid: string, i: number): boolean {
      const r = who(pid), old = berthOf(pid);
      if (!r || r.status !== 'ready' || old === i) return false;
      if (old >= 0) suits[old]!.person = suits[i]!.person;
      suits[i]!.person = pid;
      sel = i;
      return true;
    }
    const act = (ok: boolean, sound: 'drop' | 'pick' = 'drop'): void => { desk.host.sound(ok ? sound : 'deny'); if (ok) say(''); draw(); };
    const toggle = (pid: string): void => {
      const i = berthOf(pid);
      if (i >= 0) { suits[i]!.person = null; sel = i; act(true, 'pick'); return; }
      const free = suits.findIndex((s) => !s.person);
      act(seat(pid, free >= 0 ? free : sel), 'pick');
    };
    const send = (item: Item): void => {
      if (suitOf(item) >= 0) { act(put(item, { t: 'store' })); return; }
      const fits = (s: Berth): boolean => !!s.person && s.files.length < SLOTS && s.files.filter((f) => !f.own).length < limit;
      const i = fits(suits[sel]!) ? sel : suits.findIndex(fits);
      act(put(item, { t: 'suit', i: i < 0 ? sel : i, index: 0 }));
    };

    function draw(): void {
      const key = (document.activeElement as HTMLElement | null)?.dataset?.['key'];
      roster.replaceChildren(...c.roster.map((r) => {
        const i = berthOf(r.id), gone = r.status !== 'ready';
        const b = h('button', `pr-man is-${r.status}${i >= 0 ? ' is-aboard' : ''}`, h('span', 'pr-man-n', r.name), h('span', 'pr-man-b', gone ? (r.status === 'dead' ? T.dead : T.standing) : i >= 0 ? `${T.suit} ${i + 1}` : ''),
          h('span', 'pr-man-j', personLine(r)));
        b.type = 'button';
        b.disabled = gone;
        b.dataset['key'] = `p${r.id}`;
        if (!gone) { hold(b, { t: 'person', id: r.id }); b.addEventListener('click', () => { if (!swallow) toggle(r.id); }); }
        return b;
      }));
      suits.forEach((s, i) => {
        const r = who(s.person), motors = s.files.filter((f) => f.kind === 'motor').length, has = (k: FileKind): boolean => s.files.some((f) => f.kind === k);
        const walk = h('span', '', T.walk, h('b', '', String(2 + 3 * motors))), rd = h('span', '', T.rounds, h('b', '', String(rounds)));
        const line = h('div', 'pr-facts', walk, h('span', has('light') ? '' : 'is-harm', T.lamp, h('b', '', has('light') ? T.yes : T.no)), h('span', has('air') ? '' : 'is-harm', T.air, h('b', '', has('air') ? T.yes : T.no)), rd);
        const files = s.files.map((f, n) => {
          const b = row(f.kind, { top: n === 0, live: true });
          b.dataset['key'] = `f${f.id}`;
          b.dataset['at'] = String(n);
          if (!f.own) b.classList.add('is-brought'); else b.title += `  ${T.stays}`;
          hold(b, { t: 'file', item: f });
          b.addEventListener('click', () => { if (!swallow && !f.own) send(f); else if (!swallow) { sel = i; act(true, 'pick'); } });
          return b;
        });
        const col = cols[i]!;
        col.classList.toggle('is-sel', sel === i);
        col.classList.toggle('is-empty', !r);
        col.replaceChildren(h('header', 'k-folder-head', h('span', 'k-folder-name', r?.name ?? T.berth), h('span', 'k-folder-kind', `${T.suit} ${i + 1}`)), h('div', 'k-rows', ...files, ...Array.from({ length: SLOTS - s.files.length }, () => empty())), line);
      });
      const sorted = [...store].sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || a.id - b.id);
      shelf.classList.toggle('is-two', sorted.length > 5);
      shelf.replaceChildren(...(sorted.length ? sorted.map((f) => {
        const b = row(f.kind, { live: true });
        b.dataset['key'] = `f${f.id}`;
        hold(b, { t: 'file', item: f });
        b.addEventListener('click', () => { if (!swallow) send(f); });
        return b;
      }) : [h('p', 'dim', T.emptyStore)]));
      if (key) p.el.querySelector<HTMLElement>(`[data-key="${key}"]`)?.focus({ preventScroll: true });
      const n = suits.filter((s) => s.person).length;
      go.disabled = n === 0;
      if (!note.textContent && n < 3) { if (ready.length > n) say(T.short); };
      live?.show(suits.map((s) => { const r = who(s.person); return r ? { person: r.id, name: r.name, files: s.files.map((f) => f.kind) } : null; }), sel);
      figures.forEach((e, i) => { e.classList.toggle('is-empty', !suits[i]!.person); e.classList.toggle('is-sel', i === sel); });
    }
    /** Keys on a focused file: 1 to 3 sends it to a suit, Delete back to the store, Shift with the arrows moves it up or down. */
    function keys(e: KeyboardEvent, item: Item): boolean {
      const to = Number(e.key) - 1, i = suitOf(item);
      if (to >= 0 && to < 3) act(put(item, { t: 'suit', i: to, index: 0 }));
      else if ((e.key === 'Delete' || e.key === 'Backspace') && i >= 0) act(put(item, { t: 'store' }));
      else if (e.shiftKey && i >= 0 && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        const at = suits[i]!.files.indexOf(item), next = at + (e.key === 'ArrowUp' ? -1 : 2);
        if (next >= 0 && next <= suits[i]!.files.length) act(put(item, { t: 'suit', i, index: next }));
      } else return false;
      return true;
    }

    // ---- dragging
    function hold(b: HTMLElement, load: Load): void {
      b.addEventListener('pointerdown', (e) => {
        if (e.button) return;
        swallow = false;
        drag = { load, x: e.clientX, y: e.clientY, ghost: null, from: b };
      });
    }
    const column = (x: number): number => { const r = stage.getBoundingClientRect(); return Math.min(2, Math.max(0, Math.floor(((x - r.left) / r.width) * 3))); };
    function target(x: number, y: number): Drop {
      const e = document.elementFromPoint(x, y), s = e?.closest<HTMLElement>('[data-suit]');
      if (s) {
        const i = Number(s.dataset['suit']), rowsAt = [...s.querySelectorAll<HTMLElement>('[data-at]')];
        const inside = rowsAt[0] && y > rowsAt[0].getBoundingClientRect().top;
        const index = inside ? rowsAt.filter((r) => { const b = r.getBoundingClientRect(); return y > b.top + b.height / 2; }).length : 0;
        return { t: 'suit', i, index };
      }
      if (e && stage.contains(e)) return { t: 'suit', i: column(x), index: 0 };
      return e?.closest('[data-store]') ? { t: 'store' } : e?.closest('[data-roster]') ? { t: 'roster' } : null;
    }
    function legal(load: Load, to: Drop): boolean {
      if (!to) return false;
      if (load.t === 'person') return to.t === 'suit' || (to.t === 'roster' && berthOf(load.id) >= 0);
      const from = suitOf(load.item);
      if (to.t === 'store') return from >= 0 && !load.item.own;
      if (to.t !== 'suit') return false;
      const s = suits[to.i]!;
      return from === to.i || (!load.item.own && s.files.length < SLOTS && s.files.filter((f) => !f.own).length < limit);
    }
    function mark(): void {
      for (const e of p.el.querySelectorAll('.is-legal,.is-over,.is-barred,.ins')) e.classList.remove('is-legal', 'is-over', 'is-barred', 'ins', 'ins-end');
      if (!drag?.ghost) return;
      const load = drag.load;
      cols.forEach((e, i) => e.classList.add(legal(load, { t: 'suit', i, index: 0 }) ? 'is-legal' : 'is-barred'));
      if (legal(load, { t: 'store' })) shelf.classList.add('is-legal');
      if (over && legal(load, over)) {
        const e = over.t === 'suit' ? cols[over.i]! : over.t === 'store' ? shelf : roster;
        e.classList.add('is-over');
        if (over.t === 'suit' && load.t === 'file') {
          const all = e.querySelectorAll('[data-at]'), at = all[over.index];
          if (at) at.classList.add('ins'); else all[all.length - 1]?.classList.add('ins', 'ins-end');
        }
      }
    }
    const move = (e: PointerEvent): void => {
      if (!drag) return;
      if (!drag.ghost) {
        if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5) return;
        const g = h('div', 'k pr-ghost', drag.load.t === 'file' ? row(drag.load.item.kind) : h('div', 'k-row', who(drag.load.id)?.name ?? ''));
        drag.ghost = g;
        drag.from.classList.add('is-held');
        p.el.append(g);
        desk.host.sound('pick');
      }
      drag.ghost.style.transform = `translate(${e.clientX + 10}px,${e.clientY + 8}px)`;
      over = target(e.clientX, e.clientY);
      mark();
    };
    const up = (e: PointerEvent): void => {
      const d = drag;
      drag = null;
      if (!d?.ghost) return;
      d.ghost.remove();
      d.from.classList.remove('is-held');
      swallow = true;
      setTimeout(() => { swallow = false; }, 0);
      const to = e.type === 'pointercancel' ? null : target(e.clientX, e.clientY);
      over = null;
      mark();
      if (!to) { desk.host.sound('close'); return; }
      if (d.load.t === 'file') { act(put(d.load.item, to)); return; }
      if (to.t === 'suit') act(seat(d.load.id, to.i));
      else if (to.t === 'roster' && berthOf(d.load.id) >= 0) { suits[berthOf(d.load.id)]!.person = null; act(true); }
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
    addEventListener('pointercancel', up);
    p.gone = () => { live?.dispose(); removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); };

    stage.addEventListener('click', (e) => { if (swallow) return; sel = column(e.clientX); act(true, 'pick'); });
    p.key = (e) => {
      const k = document.activeElement instanceof HTMLElement ? document.activeElement.dataset['key'] ?? '' : '', i = Number(e.key) - 1;
      const item = k.startsWith('f') ? [...store, ...suits.flatMap((s) => s.files)].find((f) => `f${f.id}` === k) : undefined;
      if (item && keys(e, item)) return true;
      if (k.startsWith('p') && i >= 0 && i < 3) { act(seat(k.slice(1), i)); return true; }
      if (!(i >= 0 && i < 3)) return false; sel = i;
      act(true, 'pick');
      return true;
    };
    const before = fallClock(desk, brief);
    p.tick = () => { top.tick(); const t = clock(before() - tr.last); if (count.textContent !== t) count.textContent = t; };
    draw();
    desk.host.sound('open');
    void reveal(p.run, [pRoster, pSuits, ...cols, pStore, pUps, pPlan, p.el.querySelector('.pr-foot')!], 90).then(() => p.run.hurry());
    p.el.addEventListener('pointerdown', () => p.run.hurry(), true);
  });
}
