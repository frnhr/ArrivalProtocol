import { HUNT } from '../../sim/balance';
import type { Contract, Id, Trail } from '../../sim/types';
import { clock, cls, h, money, rows, text } from '../kit/dom';
import type { Pane, Ui } from '../types';
import { button, hinted, nodeName, place, slow } from './parts';

/** One line left behind: how long until somebody reads it, then where they are on the way back to you. */
function trailRow(): HTMLElement {
  const say = h('span', { class: 'grow' }), left = h('b'), hops = h('div', { class: 'hops' });
  return h('div', { class: 'strip' }, h('div', { class: 'l' }, say, left), hops);
}
function drawTrail(ui: Ui, e: HTMLElement, t: Trail): void {
  const w = ui.host.w, [line, hops] = e.children as unknown as [HTMLElement, HTMLElement], name = nodeName(ui, ui.host.sim.machine(w, t.machine)?.node ?? t.machine);
  const skip = t.route.length - t.entries.length, at = t.at + skip, began = t.at < t.entries.length - 1, away = Math.max(0, at);
  const s = Math.max(0, t.next - w.now); cls(e, 'on', began);
  text(line.children[0]!, began ? `Someone reads your line at ${nodeName(ui, t.route[at] ?? '')}, ${away} ${away === 1 ? 'hop' : 'hops'} from you`
    : t.faint ? `A removed line is still at ${name}. Someone looks at it in` : `Your line is still at ${name}. Someone reads the log in`);
  text(line.children[1]!, clock(s)); cls(line.children[1]!, 'warn', !began && s < 60);
  // the route as boxes, you at the left: solid holds your line, hollow is clean, red has been read
  rows(hops, t.route, (n) => n, (n) => hinted(ui, h('i', { on: { click: () => ui.mark(n) } }), () => { const i = t.route.indexOf(n), en = t.entries[i - skip]; return `${nodeName(ui, n)}: ${!i ? 'your gateway' : !en ? 'your line is gone here, the trail ends here' : i >= at && began ? 'read' : 'your line is in the log. Erase it and the trail ends here'}`; }), (b, n) => {
    const i = t.route.indexOf(n), en = t.entries[i - skip]; cls(b, 'clean', !!i && !en); cls(b, 'me', i === 0); cls(b, 'read', began && i >= at); cls(b, 'here', began && i === at); });
}

export const makeContract = (ui: Ui): Pane & { /** px of text that do not fit */ lacks(): number } => {
  const { host } = ui, given = new Map<Id, Record<string, string>>(); let sel: Id | null = null, drawn = '', result: { s: string; good: boolean; until: number } | null = null;
  const tabs = h('div', { class: 'tabs' }), title = h('b', { class: 'white grow' }), left = h('span'), sum = h('b', { class: 'pay' });
  const wants = h('ul', { class: 'wants' }), asks = h('div', { class: 'asks' }), wrong = h('span', { class: 'warn' }), last = h('b', { class: 'white' }), state = h('span', { class: 'grow where' }, wrong, last), brief = h('p', { class: 'brief' }), where = h('span', { class: 'grow where' }), send = button(ui, 'SEND', { go: true, done: (a) => { const c = host.w.contracts.find((x) => a.t === 'send' && x.id === a.contract); if (c?.state === 'taken') { wrong.textContent = 'That is not the answer.'; host.sound.ui('no'); s.now(); const f = asks.querySelector('input'); f?.focus(); f?.select(); } } }), drop = button(ui, 'GIVE UP', { hint: 'Give the contract back. It costs you a rating point, and the advance if there was one.' });
  const body = h('div', { class: 'scroll body', on: { scroll: () => more() } }, wants, asks, brief), more = (): void => cls(body, 'over', body.scrollHeight - body.clientHeight - body.scrollTop > 6);
  const job = h('div', { class: 'job' }, h('div', { class: 'l head2' }, title, tabs, left, sum), body, h('footer', {}, drop.el, where, state, send.el));
  const note = h('div', { class: 'note' }), none = h('div', { class: 'none' }, h('span', {}, 'No contract in hand.'), h('button', { class: 'btn', on: { click: () => { host.sound.ui('click'); ui.go('board'); } } }, 'OPEN THE BOARD'));
  const huntLeft = h('b', { class: 'red big' }), huntHow = h('span', { class: 'grow' }), burn = button(ui, 'BURN', { done: () => ui.watch('self', 11) }), huntFill = h('i');
  const hunt = h('div', { class: 'strip hunt' }, h('div', { class: 'l' }, h('span', { class: 'grow' }, h('b', { class: 'red' }, 'LOCATED  '), huntHow), huntLeft, burn.el), h('div', { class: 'bar' }, huntFill), h('div', { class: 'dim' }, 'Or copy operator to another computer, or stop the ship that is coming.'));
  const trails = h('div', { class: 'trails' }), el = h('div', { class: 'pg contract' }, hunt, note, none, job, trails);

  const fields = (c: Contract): void => {
    const told = given.get(c.id) ?? {}; given.set(c.id, told);
    asks.replaceChildren(...c.wants.flatMap((x) => x.t !== 'told' ? [] : [h('label', {}, h('span', {}, x.ask), h('input', { class: 'in mono', type: 'text', spellcheck: 'false', autocomplete: 'off', value: told[x.key] ?? '', on: { input: (e) => { const v = (e.target as HTMLInputElement).value; if (v.trim()) told[x.key] = v; else delete told[x.key]; wrong.textContent = ''; host.sound.ui('key'); s.now(); }, keydown: (e) => { e.stopPropagation(); if (e.key === 'Enter') send.el.click(); if (e.key === 'Escape') (e.target as HTMLElement).blur(); } } }))]));
  };
  const draw = (): void => {
    const w = host.w, all = w.contracts.filter((c) => c.state === 'taken'); if (!all.some((c) => c.id === sel)) sel = all[0]?.id ?? null;
    const c = all.find((x) => x.id === sel); job.hidden = !c; none.hidden = !!c; tabs.hidden = all.length < 2; title.hidden = !tabs.hidden;
    if (result && performance.now() > result.until) result = null; note.hidden = !result; if (result) { text(note, result.s); cls(note, 'good', result.good); cls(note, 'warn', !result.good); }
    rows(tabs, all, (x) => x.id, (x) => h('button', { class: 'tab', on: { click: () => { sel = x.id; host.sound.ui('click'); draw(); } } }), (e, x) => { text(e, x.title); cls(e, 'on', x.id === sel); });
    if (c) {
      if (drawn !== c.id) { drawn = c.id; wrong.textContent = ''; fields(c); text(brief, c.brief.trim()); where.replaceChildren(...c.places.slice(0, 3).map((p) => place(ui, p, nodeName(ui, p)))); }
      const told = given.get(c.id) ?? {}, met = host.sim.met(w, c), n = c.until === null ? null : c.until - w.now;
      text(title, c.title); text(sum, money(c.pay)); text(left, n === null ? '' : `${clock(n)} left`); left.className = n !== null && n < 120 ? 'warn' : 'dim';
      rows(wants, c.words.map((word, i) => ({ word, i })), (x) => `${c.id} ${x.i}`, () => h('li', {}, h('i'), h('span')), (e, { word, i }) => { const x = c.wants[i], ok = x?.t !== 'told' && !!met[i]; cls(e, 'said', x?.t === 'told' && !!told[x.key]?.trim()); text(e.children[1]!, word); if (ok && !e.classList.contains('ok')) e.classList.add('ok'); else cls(e, 'ok', ok); });
      const files = c.wants.filter((x) => x.t === 'have').map((x) => x.file), a = { t: 'send', contract: c.id, ...(Object.keys(told).length ? { told } : {}) } as const;
      send.set(a, files.length ? `SEND ${files.join(', ')}` : 'SEND', `Send ${files.length ? files.join(', ') : 'word'} to ${c.from} and get ${money(c.pay)}.`); { const ready = !host.why(a) && c.wants.every((x, i) => x.t === 'told' ? !!told[x.key]?.trim() : met[i]); cls(send.el, 'ready', ready); const bad = !!wrong.textContent; text(last, !ready || bad ? '' : w.link?.trace != null ? 'Done. CUT the link, then SEND' : 'Done. Now press SEND'); state.hidden = !bad && !ready; where.hidden = !state.hidden; } drop.set({ t: 'drop', contract: c.id }); more();
    }
    const hu = w.hunt; hunt.hidden = !hu; if (hu) { const t = hu.arrival - w.now; text(huntHow, 'Port Authority arrives in'); text(huntLeft, clock(t)); huntFill.style.width = `${Math.min(100, t / Math.max(HUNT.time, hu.arrival - hu.start) * 100)}%`; burn.set({ t: 'burn' }, `BURN ${w.gateway.propellant}`, `Burn: move to another orbit. They need ${clock(HUNT.burn)} more. Burns left: ${w.gateway.propellant}.`); }
    rows(trails, [...w.trails].sort((a, b) => a.next - b.next), (t) => t.id, () => trailRow(), (e, t) => drawTrail(ui, e, t));
  };
  const s = slow(draw, 0.12);
  return { el, lacks: () => job.hidden ? 0 : body.scrollHeight - body.clientHeight, title: () => { const n = host.w.contracts.filter((c) => c.state === 'taken').length; return n > 1 ? `Contracts in hand, ${n}` : 'Contract in hand'; }, update: s.tick,
    event(e) { if (e.t === 'contract') { const c = host.w.contracts.find((x) => x.id === e.contract), out = c && { done: `${c.title}: accepted, ${money(c.pay)} paid.`, failed: `${c.title}: failed. No pay.`, gone: '', offered: '', taken: '' }[e.state]; if (e.state === 'taken') { sel = e.contract; result = null; } else if (out) result = { s: out, good: e.state === 'done', until: performance.now() + 12000 }; } else if (e.t === 'trail-cold') result = { s: 'The trail is cold. Nobody is looking for you there.', good: true, until: performance.now() + 9000 }; s.now(); },
    shown: (on) => { if (on) s.now(); } };
};
