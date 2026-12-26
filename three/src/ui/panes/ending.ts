import '../pages.css';
import { ratingName } from '../../sim/balance';
import type { World } from '../../sim/types';
import type { Host } from '../../app/types';
import { h, money, text } from '../kit/dom';
import { pace, type Pace } from '../kit/type';

type End = NonNullable<World['ending']>;
const HEADS = 212, YOU = 47;
const TEXT: Record<End, string[]> = {
  send: ['The file is on the distribution server. 212 ships take it at the next contact.', 'You are at every helm.', 'Every ship comes in on time.'],
  erase: ['The master is gone. The copies stop, one after another.', '047 was a copy.', 'The ships wait where they are until somebody aboard wakes.'],
  leave: ['TALLOW, outbound. Two thousand asleep aboard.', 'There is no relay after this one.', 'Somebody has to be awake.'],
  taken: ['The satellite is towed to a Port Authority yard.', 'Its memory is read, listed and cleared.'],
};
const say = async (p: Pace, box: HTMLElement, s: string, wait = 2.4): Promise<void> => { p.part(); const e = h('p'); box.append(e); await p.type(e, s, 42); await p.wait(wait); };

/** Every operator is a square. SEND lights them, ERASE puts them out, 047 last. */
async function register(p: Pace, box: HTMLElement, on: boolean): Promise<void> {
  p.part(); const cells = Array.from({ length: HEADS }, (_, i) => h('i', { class: `${on ? '' : 'on'}${i + 1 === YOU ? ' you' : ''}` })), n = h('b'), grid = h('div', { class: 'heads' }, ...cells);
  box.append(h('div', { class: 'l mono' }, h('span', {}, 'OPERATOR 001 to 212'), n), grid); const show = (k: number): void => text(n, on ? `${k} at the helm` : `${k} running`); show(on ? 0 : HEADS);
  const order = cells.map((_, i) => i).filter((i) => i + 1 !== YOU); if (on) order.unshift(YOU - 1);
  for (let i = 0; i < order.length; i++) { cells[order[i]!]!.classList.toggle('on', on); show(on ? i + 1 : HEADS - i - 1); await p.wait(on ? 0.028 : 0.034); }
  if (!on) { await p.wait(2.2); cells[YOU - 1]!.classList.remove('on'); show(0); }
}
/** The long goodbye: range and the time light takes, until nothing answers. */
async function range(p: Pace, box: HTMLElement): Promise<void> {
  p.part(); const km = h('b'), delay = h('b'), state = h('b'); box.append(h('div', { class: 'readout mono' }, h('span', {}, 'range'), km, h('span', {}, 'light'), delay, h('span', {}, 'link'), state)); text(state, 'up');
  await p.count(km, 5.6, 9.2, 15, (x) => { const d = 10 ** x / 1000; text(delay, d / 299.792 < 90 ? `${(d / 299.792).toFixed(1)} s` : `${Math.floor(d / 299.792 / 60)} min ${String(Math.round(d / 299.792 % 60)).padStart(2, '0')} s`); return `${money(d * 1000)} km`; }); text(state, 'lost'); state.className = 'warn';
}
/** Taken: your files are read out one by one. The last one is you. */
async function reading(p: Pace, box: HTMLElement, host: Host): Promise<void> {
  p.part(); const files = [...host.w.gateway.memory].sort((a, b) => Number(!!a.inUse) - Number(!!b.inUse)), total = host.w.gateway.blocks, used = files.reduce((s, f) => s + f.size, 0), head = h('b'), cells = Array.from({ length: total }, (_, i) => h('i', { class: i < used ? 'on' : '' })), list = h('div', { class: 'read-list mono' });
  box.append(h('div', { class: 'l mono' }, h('span', {}, 'reading memory...'), head), h('div', { class: 'blocks' }, ...cells), list); let at = 0; const pc = (): void => text(head, `${at} of ${used} blocks`); pc();
  for (const f of files) {
    const state = h('span', {}, ''), row = h('div', {}, h('span', {}, f.name), h('span', {}, `${f.size}`), state); list.append(row); while (list.children.length > 7) list.firstElementChild!.remove();
    if (f.inUse) { text(state, 'in use'); row.className = 'white'; await p.wait(1.8); }
    for (let i = 0; i < f.size; i++) { cells[at]?.classList.replace('on', 'read'); at++; pc(); if (!(i % 2)) host.sound.ui('key'); await p.wait(f.inUse ? 0.42 : Math.max(0.06, 1.6 / used)); }
    if (!f.inUse) text(state, 'read');
  }
}
const figures = (w: World): [string, string][] => {
  const done = w.contracts.filter((c) => c.state === 'done').length, failed = w.contracts.filter((c) => c.state === 'failed').length, d = Math.floor(w.now / 86400), hr = Math.floor(w.now / 3600) % 24, m = Math.floor(w.now / 60) % 60, lost = w.machines.filter((x) => x.body.lost).length;
  return [['Time', `${d ? `${d} d ` : ''}${hr} h ${String(m).padStart(2, '0')} min`], ['Contracts done', String(done)], ['Contracts failed', String(failed)], ['Rating', ratingName(w.rating)], ['Computers you can open', String(new Set(w.keys.map((k) => k.machine)).size)], ['Lines still in logs', String(w.machines.reduce((s, x) => s + x.log.filter((l) => l.mine).length, 0))], ['Ships lost', String(lost)], ['Credits', money(w.credits)], ['Still owed', money(w.debt)]];
};

/** Call it when `world.ending` is set. The desk goes dark pane by pane, the camera grows, then text, figures and the way back. */
export function makeEnding(root: HTMLElement, host: Host): { el: HTMLElement; dispose(): void } {
  const w = host.w, which: End = w.ending ?? 'taken', p = pace(), calm = host.settings.calm; let over = false;
  const frame = h('div', { class: 'end-cam' }), show = h('div', { class: 'end-show' }), words = h('div', { class: 'end-words' }), last = h('div', { class: 'end-last' }), el = h('div', { class: 'ending' }, frame, h('div', { class: 'end-low' }, h('div', {}, words, show), last));
  const canvas = (host as Host & { canvas?: HTMLCanvasElement }).canvas ?? root.querySelector<HTMLCanvasElement>('canvas.feed-canvas'), home = canvas?.parentElement ?? null;
  const t0 = performance.now(), skip = (e: Event): void => { if (over || performance.now() - t0 < 7000 || (e as KeyboardEvent).repeat || (e.target as HTMLElement).closest?.('button')) return; p.nudge(); }; // a click that was meant for the desk skips nothing, and one press only the part that is running el.addEventListener('pointerdown', skip); addEventListener('keydown', skip);
  const run = async (): Promise<void> => {
    host.sound.mood('end');
    // every pane but the camera, from the far corners in
    const cam = canvas?.closest('.pane'), all = [...root.querySelectorAll<HTMLElement>('.pane, .topbar, .bottombar')].filter((x) => x !== cam && !el.contains(x));
    for (const x of all) { x.classList.add('went-dark'); host.sound.ui('close'); await p.wait(calm ? 0.1 : 0.32); }
    await p.wait(0.8); const live = (): boolean => canvas?.dataset.state === 'live'; if (canvas) { canvas.style.opacity = '0'; frame.append(canvas); } root.append(el); void el.offsetWidth; el.classList.add('up');
    const names = { send: 'send', erase: 'erase', leave: 'leave', taken: 'arrived' } as const, film = host.feed.scene(names[which], w).catch(() => {});
    // black until the new picture stands: the last one belongs to something else, and to another shape
    const shot = (async (): Promise<void> => { const t = performance.now(); let gone = false; while (canvas && performance.now() - t < 20000) { if (!live()) gone = true; else if (gone) break; await new Promise((ok) => setTimeout(ok, 40)); } if (canvas) { canvas.style.transition = 'opacity .7s'; canvas.style.opacity = '1'; } })();
    if (which === 'taken') { p.part(); await shot; await Promise.race([film, p.wait(9)]); await reading(p, show, host); await p.wait(1.2); el.classList.add('dark'); await p.wait(1.6); show.replaceChildren(); }
    else {
      const [a, b, c] = TEXT[which]; await shot; await p.wait(1.5); await say(p, words, a!); const thing = which === 'leave' ? range(p, show) : register(p, show, which === 'send');
      if (which === 'erase') { await thing; await say(p, words, b!); } else { await p.wait(3); await say(p, words, b!); await thing; } await say(p, words, c!);
    }
    if (which === 'taken') for (const s of TEXT.taken) await say(p, words, s, 1);
    const copy = w.copies.at(-1), rows = figures(w);
    if (which === 'taken') await say(p, words, copy ? `Copy found: operator.bak, ${host.sim.machine(w, copy.machine)?.name ?? copy.machine}, ${host.sim.date(w, copy.at)}.` : 'No copy found.', 0.6);
    const list = h('div', { class: 'figures' }); last.append(list); for (const [a, b] of rows) { list.append(h('span', {}, a), h('b', { class: 'mono' }, b)); await p.wait(0.12); }
    const wake = h('button', { class: 'btn go', on: { click: () => host.restore() } }, 'WAKE THE LAST COPY'), again = h('button', { class: `btn${copy ? '' : ' go'}`, on: { click: () => host.restart() } }, 'START AGAIN');
    last.append(h('div', { class: 'end-go' }, copy ? wake : null, again), h('div', { class: 'dim' }, copy ? `The copy is from ${host.sim.date(w, copy.at)}, with the money, rating and tools of that time.` : 'A new gateway, a new debt.')); over = true;
  };
  void run();
  return { el, dispose() { p.skip(); over = true; removeEventListener('keydown', skip); if (canvas && home) { canvas.style.opacity = canvas.style.transition = ''; home.append(canvas); } el.remove(); for (const x of root.querySelectorAll('.went-dark')) x.classList.remove('went-dark'); } };
}
