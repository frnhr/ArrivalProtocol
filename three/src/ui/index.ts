import type { CreateDesk, Host } from '../app/types';
import type { Event, Id } from '../sim/types';
import type { MiddlePage, Pane, PaneId, Ui } from './types';
import { NOTICE, ratingName } from '../sim/balance';
import { makeHands, type DeskUi } from './hands';
import { clock, cls, h, money, rows, text } from './kit/dom';
import { makeGateway } from './panes/gateway';
import { makeRunning } from './panes/running';
import { makeRemote } from './panes/remote';
import { makeMap } from './panes/map';
import { makeBoard } from './panes/board';
import { makeMail } from './panes/mail';
import { makeStore } from './panes/store';
import { makeNews } from './panes/news';
import { makeSettings } from './panes/settings';
import { makeContract } from './panes/contract';
import { makeBoot } from './panes/boot';
import { makeEnding } from './panes/ending';

interface Rect { x: number; y: number; w: number; h: number }
interface Box { id: PaneId; el: HTMLElement; title: HTMLElement; body: HTMLElement; back: HTMLElement; home: Rect; moved: Rect | null; big: boolean }
const GAP = 6, PAGES: [MiddlePage, string][] = [['board', 'BOARD'], ['mail', 'MAIL'], ['map', 'MAP'], ['store', 'STORE'], ['news', 'NEWS'], ['settings', 'SETTINGS']];

/** Tiles for any window from 1180 x 680 up. Everything sits on the same lines. */
export function layout(W: number, H: number, s: number, more = 0): Record<PaneId, Rect> & { wide: Rect } {
  const top = Math.round(46 * s) + GAP, end = H - Math.round(30 * s) - GAP, bar = 25 * s, tall = end - top;
  const L = Math.round(Math.min(430, Math.max(248 * s, W * 0.19))), R = Math.round(Math.min(900, Math.max(340 * s, W * 0.328))), M = W - L - R - GAP * 4, xm = GAP * 2 + L, xr = xm + M + GAP;
  // the contract keeps the room its words need; the camera and the pane between give way on a low window
  const job = Math.round(Math.max(Math.min(284 * s, tall * 0.385), tall * 0.27)), cam = Math.round(Math.min(R / 1.6 + bar, (tall - job) * (tall < 700 * s ? 0.58 : 0.62))), left = tall - cam - GAP * 2, side = Math.round(Math.max(Math.min(R * 0.54 + bar, left - job) - more, Math.min(left - job, 150 * s))), run = Math.round(Math.max(150 * s, tall * 0.24));
  return {
    gateway: { x: GAP, y: top, w: L, h: tall - run - GAP }, running: { x: GAP, y: end - run, w: L, h: run }, middle: { x: xm, y: top, w: M, h: tall },
    camera: { x: xr, y: top, w: R, h: cam }, side: { x: xr, y: top + cam + GAP, w: R, h: side }, contract: { x: xr, y: top + cam + side + GAP * 2, w: R, h: left - side }, wide: { x: xm, y: top, w: M + R + GAP, h: tall },
  };
}

export const createDesk: CreateDesk = (root, host0) => {
  const host = host0 as Host & { canvas?: HTMLCanvasElement }, w = () => host.w, sim = host.sim;
  root.classList.add('off');
  let page: MiddlePage = 'map', marked: Id | null = null, swapped = false, show = 0 /* seconds the camera stays large */, on = false, hint: string | null = null, tone: 'plain' | 'no' = 'plain', noFor = 0, slow = 0, dead = false, lookAt: Id | 'self' | null | undefined, gone = 0 /* no signal for a moment after the link */;
  let after: { id: Id | 'self'; left: number } | null = null /* the camera stays here for some seconds, to see what came of it */, shut = 0 /* when the large picture closed */, wantPage: 'files' | 'helm' | 'log' | null = null, lastPage = '', cutAsk = 0, warned = 0, roomFor = '', room = 0 /* what the contract pane needs on top */;

  // ------------------------------------------------------------ what panes share
  const ui: DeskUi = {
    host, get held() { return hands.dragging ? null : hands.file?.id ?? null; }, hold: (f) => hands.take(f),
    go(p) { if (p === 'remote' && !w().link) p = 'map'; if (page === p) return; const was = [pages[page], side()]; page = p; place(); const now = [pages[page], side()]; for (const x of was) if (!now.includes(x)) x.shown?.(false); for (const x of now) if (!was.includes(x)) x.shown?.(true); },
    get page() { return page; }, mark(n) { marked = n; after = null; if (n && page !== 'remote') ui.go('map'); }, get marked() { return marked; },
    aim(n) {
      const node = w().nodes.find((x) => x.id === n) ?? w().nodes.find((x) => x.id === sim.machine(w(), n)?.node), id = node?.id ?? n; ui.mark(id); if (w().link || !node || node.kind === 'relay' || id === w().gateway.node || w().plan.at(-1) === id) return;
      const me = w().gateway.node, route = [me, ...w().plan.slice(1).filter((x) => x !== id && w().nodes.some((k) => k.id === x && k.kind === 'relay')), id];
      for (const r of [route, [me, id], [me]]) if (host.why({ t: 'plan', route: r }) === null) { host.act({ t: 'plan', route: r }); break; }
    },
    watch(id, left) { after = { id, left }; },
    grow(p, big) { const b = boxes[p]; if (b.big === big) return; b.big = big; b.moved = null; if (big) front(b); place(); },
    hint(s, t = 'plain') { if (s === null && noFor > 0) return; hint = s; tone = t; noFor = t === 'no' && s ? 1.6 : 0; say(); },
    address(id) { let n = 2166136261; for (const c of id) n = Math.imul(n ^ c.charCodeAt(0), 16777619) >>> 0; const k = w().nodes.find((x) => x.id === id), p = k?.path, far = p?.t === 'orbit' ? p.round === 'moon' : p?.t === 'ground' ? p.body === 'moon' : p?.t === 'point' ? p.p[0] > 500 : n % 2 === 0; return `${far ? 'LU' : 'EA'} ${10 + n % 89}.${100 + (n >>> 8) % 899}.${1 + (n >>> 20) % 9}`; },
    get hands() { return hands; },
  };
  const hands = makeHands(root, host, () => ui as Ui);
  const mail = makeMail(ui), board = makeBoard(ui), pages: Record<MiddlePage, Pane> = { map: makeMap(ui), remote: makeRemote(ui), board, mail, store: makeStore(ui), news: makeNews(ui), settings: makeSettings(ui) };
  const gateway = makeGateway(ui), running = makeRunning(ui), contract = makeContract(ui); let ending: ReturnType<typeof makeEnding> | null = null;

  // ------------------------------------------------------------ camera, and the latest lines
  const canvas = host.canvas ?? h('canvas'), caps = h('div', { class: 'caps mono' });
  const camera: Pane = { el: h('div', { class: 'camera' }, canvas, caps), title: () => 'CAMERA', update() { const c = host.feed.caption(); rows(caps, c.map((s, i) => ({ s, i })), (x) => x.i + '', () => h('span'), (e, x) => text(e, x.s)); } };
  const feedList = h('div', { class: 'latest scroll' });
  const latest: Pane = {
    el: feedList, title: () => 'LATEST',
    update() {
      const all = [...w().mail.map((m) => ({ id: m.id, at: m.at, who: m.from, s: m.subject, more: m.text.split('\n').find((x) => x.trim()) ?? '', fresh: !m.read, page: 'mail' as const })), ...w().news.map((n, i) => ({ id: `n${i}`, at: n.at, who: 'NEWS', s: n.text.split('\n')[0]!, more: n.text.split('\n')[1] ?? '', fresh: false, page: 'news' as const }))].sort((a, b) => b.at - a.at).slice(0, 14);
      rows(feedList, all, (x) => x.id, (x) => h('div', { class: 'row', 'data-hint': x.page === 'mail' ? 'Open MAIL' : 'Open NEWS', on: { click: () => { host.sound.ui('open'); if (x.page === 'mail') mail.open(x.id); else ui.go(x.page); } } }, h('span', { class: 'dim when' }), h('span', { class: 'who' }), h('span', { class: 'grow' }, h('b'), h('span', { class: 'dim' }))), (e, x) => { text(e.children[0]!, sim.date(w(), x.at).slice(5, 16)); text(e.children[1]!, x.who); text(e.children[2]!.children[0]!, x.s); text(e.children[2]!.children[1]!, x.more); cls(e, 'fresh', x.fresh); });
    },
  };

  // ------------------------------------------------------------ boxes
  const box = (id: PaneId): Box => {
    const title = h('span', { class: 'pt' }), back = h('button', { class: 'p-btn back', 'data-hint': 'Put this pane back', on: { click: (e) => { e.stopPropagation(); home(b); } } }), more = h('button', { class: 'p-btn max', 'data-hint': id === 'camera' ? 'Swap the camera and the middle, C' : 'Larger, or double click the title', on: { click: (e) => { e.stopPropagation(); large(b); } } });
    const bar = h('div', { class: 'p-bar' }, title, back, more), body = h('div', { class: 'p-body' }), el = h('section', { class: `pane p-${id}` }, bar, body), b: Box = { id, el, title, body, back, home: { x: 0, y: 0, w: 0, h: 0 }, moved: null, big: false };
    bar.addEventListener('dblclick', (e) => { if (!(e.target as Element).closest('button')) large(b); });
    bar.addEventListener('pointerdown', (e) => {
      if (e.button || (e.target as Element).closest('button')) return; const r = { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight }, sx = e.clientX, sy = e.clientY; let went = false; bar.setPointerCapture(e.pointerId); front(b);
      const move = (m: PointerEvent): void => { const dx = m.clientX - sx, dy = m.clientY - sy; if (!went && Math.hypot(dx, dy) < 5) return; went = true; el.classList.add('drag'); b.moved = { ...r, x: Math.max(40 - r.w, Math.min(innerWidth - 40, r.x + dx)), y: Math.max(top.offsetHeight, Math.min(innerHeight - 60, r.y + dy)) }; put(b); };
      const up = (): void => { bar.removeEventListener('pointermove', move); bar.removeEventListener('pointerup', up); el.classList.remove('drag'); if (b.moved && Math.hypot(b.moved.x - b.home.x, b.moved.y - b.home.y) < 14) b.moved = null; put(b); };
      bar.addEventListener('pointermove', move); bar.addEventListener('pointerup', up);
    });
    return b;
  };
  let z = 1; const front = (b: Box): void => { b.el.style.zIndex = String(++z); };
  const home = (b: Box): void => { b.moved = null; b.big = false; if (b.id === 'camera' || b.id === 'middle') swapped = false; host.sound.ui('close'); place(); };
  const large = (b: Box): void => { host.sound.ui('open'); if (b.id === 'camera') { show = 0; swapped = !swapped; } else { b.big = !b.big; b.moved = null; front(b); } place(); };
  const boxes = { gateway: box('gateway'), running: box('running'), middle: box('middle'), camera: box('camera'), side: box('side'), contract: box('contract') };
  const put = (b: Box): void => { const r = b.moved ?? b.home, s = b.el.style; s.left = `${r.x}px`; s.top = `${r.y}px`; s.width = `${r.w}px`; s.height = `${r.h}px`; cls(b.back, 'on', !!b.moved || b.big || swapped && (b.id === 'camera' || b.id === 'middle')); };
  /** Pages come in from the side their button is on, in a tenth of a second. */
  const ORDER: MiddlePage[] = ['remote', 'board', 'mail', 'map', 'store', 'news', 'settings'];
  const fill = (b: Box, p: Pane): void => {
    const was = b.body.firstElementChild; if (was === p.el) return; b.body.replaceChildren(p.el); if (!was || !on || host.settings.calm) return;
    const i = (e: Element): number => ORDER.findIndex((k) => pages[k].el === e), dir = b.id === 'middle' ? Math.sign(i(p.el) - i(was)) || 1 : 1;
    p.el.animate([{ transform: `translateX(${dir * 22}px)`, clipPath: dir > 0 ? 'inset(0 0 0 34%)' : 'inset(0 34% 0 0)', opacity: 0.35 }, { transform: 'none', clipPath: 'inset(0)', opacity: 1 }], { duration: 120, easing: 'cubic-bezier(.1,.8,.2,1)' });
  };
  boxes.gateway.body.append(gateway.el); boxes.running.body.append(running.el); boxes.contract.body.append(contract.el); boxes.camera.body.append(camera.el);
  const side = (): Pane => page === 'remote' ? pages.map : latest;
  function place(): void {
    const s = host.settings.scale; root.style.setProperty('--scale', s + ''); const l = layout(innerWidth, innerHeight, s, room * s);
    for (const b of Object.values(boxes)) b.home = b.big ? b.id === 'middle' ? l.wide : l.middle : l[b.id];
    if (swapped) { boxes.camera.home = l.middle; boxes.middle.home = l.camera; } if (show > 0) boxes.camera.home = l.wide;
    boxes.camera.el.classList.toggle('large', show > 0); fill(boxes.middle, pages[page]); fill(boxes.side, side());
    for (const b of Object.values(boxes)) put(b);
    for (const b of nav.children) cls(b, 'sel', (b as HTMLElement).dataset.page === page);
  }

  // ------------------------------------------------------------ top bar
  const date = h('span', { class: 'mono date' }), speeds = h('div', { class: 'speeds' }, ...([0, 1, 8, 60] as const).map((n) => h('button', { 'data-speed': n, class: 'sp', on: { click: () => { const a = { t: 'speed', speed: n } as const, no = host.why(a); if (no) { ui.hint(no, 'no'); host.sound.ui('no'); } else { host.sound.ui('click'); host.act(a); } } } }, n ? `${n}` : h('i'))));
  const credits = h('b', { class: 'white mono' }), debt = h('b', { class: 'mono' }), rating = h('b', { class: 'white' }), state = h('b'), stateNote = h('span'), trace = h('b', { class: 'mono' }), traceNote = h('span'), traceBox = h('div', { class: 'trace' }, traceNote, trace), hunt = h('div', { class: 'cell hunt' }), huntT = h('b', { class: 'mono' });
  hunt.append(h('span', {}, 'Located. Arrival'), huntT);
  const cutBtn = h('button', { class: 'cut', 'data-hint': 'End the link now, Esc', on: { click: () => cut() } }, 'CUT'), cell = (name: string, ...k: HTMLElement[]): HTMLElement => h('div', { class: 'cell' }, h('span', {}, name), ...k);
  const debtCell = cell('Debt', debt), top = h('header', { class: 'topbar' }, h('div', { class: 'cell time' }, h('span', {}, 'Time UTC'), date), speeds, cell('Credits', credits), debtCell, cell('Rating', rating), h('div', { class: 'cell link' }, stateNote, state), hunt, h('div', { class: 'grow' }), traceBox, cutBtn);
  /** Money runs to its new sum, and shows for a moment which way it went. */
  const sums = new Map<HTMLElement, { to: number; shown: number; hot: number }>(); let ticked = performance.now();
  const count = (e: HTMLElement, to: number): void => {
    let c = sums.get(e); if (!c) sums.set(e, c = { to, shown: to, hot: 0 }); if (c.to !== to) { cls(e, 'up', to > c.to); cls(e, 'down', to < c.to); c.to = to; c.hot = performance.now() + 1100; }
    if (c.shown !== c.to) { const d = c.to - c.shown, step = Math.max(1, Math.abs(d) * (1 - Math.exp(-(performance.now() - ticked) / 130))); c.shown = Math.abs(d) <= step || host.settings.calm ? c.to : c.shown + Math.sign(d) * step; }
    if (c.hot && performance.now() > c.hot) { c.hot = 0; e.classList.remove('up', 'down'); } text(e, money(c.shown));
  };
  const cut = (): void => { if (!w().link) return; host.act({ t: 'hangup' }); };
  function bar(): void {
    const l = w().link, n = l ? l.route.length - 1 : 0, up = !!l && l.up >= n, d = sim.date(w()), tracer = w().gateway.memory.some((f) => f.program === 'tracer'), left = l && l.trace !== null ? Math.max(0, l.traceTime - l.trace) : null;
    text(date, d); for (const b of speeds.children) cls(b, 'sel', (b as HTMLElement).dataset.speed === w().speed + ''); cls(speeds, 'locked', !!l);
    count(credits, w().credits); count(debt, w().debt); ticked = performance.now(); cls(debtCell, 'gone', !w().debt); text(rating, ratingName(w().rating));
    text(stateNote, l ? up ? 'Connected to' : `Dialling ${l.up} of ${n}` : 'Link'); text(state, l ? sim.machine(w(), l.machine)?.name ?? '' : 'none'); cls(state, 'white', up); cls(state, 'dim', !l);
    text(traceNote, left === null ? (up ? 'No trace' : '') : tracer ? 'TRACE' : 'TRACED, NO TRACER'); text(trace, left === null ? '' : tracer ? left.toFixed(1) : '--.-');
    cls(traceBox, 'run', left !== null); cls(traceBox, 'near', left !== null && tracer && l!.trace! / l!.traceTime > 1 - NOTICE[1]); cls(cutBtn, 'on', !!l); traceBox.style.setProperty('--t', left === null || !tracer ? '0' : String(l!.trace! / l!.traceTime)); cls(root, 'traced', left !== null && tracer);
    const hu = w().hunt; cls(hunt, 'on', !!hu); if (hu) { text(huntT, clock(hu.arrival - w().now)); }
  }

  // ------------------------------------------------------------ bottom bar
  const nav = h('nav', {}, ...PAGES.map(([p, s]) => h('button', { 'data-page': p, 'data-hint': `Show ${s}`, on: { click: () => { host.sound.ui('click'); ui.go(page === p && w().link ? 'remote' : p); } } }, s, h('i')))), remoteBtn = h('button', { 'data-page': 'remote', class: 'to-remote', 'data-hint': 'Back to the computer you are in', on: { click: () => ui.go('remote') } }, 'REMOTE'), line = h('div', { class: 'hint' }), last = h('div', { class: 'last' });
  nav.prepend(remoteBtn); const bottom = h('footer', { class: 'bottombar' }, nav, line, last);
  const say = (): void => { if (dead) return; text(line, hint ?? ''); cls(line, 'no', tone === 'no'); cls(last, 'gone', !!hint); };
  function foot(): void {
    const m = w().mail.filter((x) => !x.read).length; for (const b of nav.children as HTMLCollectionOf<HTMLElement>) if (b.dataset.page === 'mail' || b.dataset.page === 'board') { const k = b.dataset.page === 'mail' ? m : board.fresh(); text(b.lastElementChild!, k ? k + '' : ''); cls(b, 'new', k > 0); } cls(remoteBtn, 'gone', !w().link);
    const x = w().log.at(-1); text(last, x ? `${sim.date(w(), x.at).slice(11, 19)}  ${x.text}` : ''); last.dataset.tone = x?.tone ?? 'plain';
  }

  // ------------------------------------------------------------ large lines and the switch
  const call = h('div', { class: 'call' }), shout = (a: string, b = '', bad = false): void => { call.className = 'call'; void call.offsetWidth; call.className = `call on${bad ? ' bad' : ''}`; call.replaceChildren(h('b', {}, a), b ? h('span', {}, b) : ''); const r = boxes.middle.home; call.style.left = `${r.x + r.w / 2}px`; };
  root.append(...Object.values(boxes).map((b) => b.el), top, bottom, call); host.sound.mood('boot');
  /** The first click switches the desk on: panes draw in one after another. */
  const start = (): void => {
    on = true; root.classList.remove('off'); root.classList.add('starting'); place();
    [top, boxes.gateway.el, boxes.running.el, boxes.middle.el, boxes.camera.el, boxes.side.el, boxes.contract.el, bottom].forEach((e, i) => { e.style.setProperty('--at', `${i * 0.14}s`); setTimeout(() => host.sound.ui('open'), i * 140); });
    setTimeout(() => root.classList.remove('starting'), 1600); pages[page].shown?.(true);
  };
  void makeBoot(root, host).then(start); addEventListener('pointerdown', () => host.sound.unlock(), { once: true });

  // ------------------------------------------------------------ hints and keys
  root.addEventListener('click', () => { if (show > 0 && show < 6.7) { show = 0; place(); } }, true);
  let hinted: Element | null = null;
  root.addEventListener('pointerover', (e) => { if (hands.file) return; const t = (e.target as Element).closest?.('[data-hint]') ?? null; if (t === hinted) return; hinted = t; if (t) ui.hint((t as HTMLElement).dataset.hint || null); else ui.hint(null); });
  const keys = (e: KeyboardEvent): void => {
    if (!on || w().ending) return; const t = e.target as HTMLElement;
    if (e.key === 'Escape' && w().link) { // first what is in the hand, then the link; and not by a slip while something is on its way
      e.preventDefault(); if (hands.file) { hands.take(null); return; } const busy = w().link!.trace === null && w().running.find((r) => (r.t === 'copy' || r.t === 'upload') && r.progress < 1);
      if (busy && performance.now() > cutAsk) { cutAsk = performance.now() + 2500; host.sound.ui('no'); ui.hint(`${busy.t === 'copy' ? 'A copy' : 'An upload'} is still running. Esc again cuts the link`, 'no'); return; } cut(); return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey || t instanceof HTMLInputElement && t.type !== 'range' || t instanceof HTMLTextAreaElement) return;
    if (show > 0) { show = 0; place(); if (e.key.toLowerCase() === 'c') return; }
    if (pages[page].key?.(e)) { e.preventDefault(); return; } const k = e.key.toLowerCase(), l = w().link;
    if (/^[1-8]$/.test(k)) { const f = w().gateway.memory.filter((m) => m.program)[+k - 1]; if (f) hands.take(hands.file?.id === f.id && !(f.program === 'eraser' && l?.page === 'log') ? null : f.id); }
    else if (k === 'escape') { if (hands.file) hands.take(null); else for (const b of Object.values(boxes)) if (b.big || swapped) home(b); }
    else if (k === 'c') large(boxes.camera);
    else if (l && (k === 'f' || k === 'h' || k === 'l')) { const a = { t: 'page', page: k === 'f' ? 'files' : k === 'h' ? 'helm' : 'log' } as const, no = host.why(a); ui.go('remote'); const soon = w().running.some((r) => r.t === 'break' && r.machine === l.machine); if (soon) { wantPage = a.page; host.sound.ui('click'); ui.hint(`${a.page.toUpperCase()} opens as soon as you are in`); } else if (no) { ui.hint(no, 'no'); host.sound.ui('no'); } else { host.sound.ui('click'); host.act(a); } }
    else if (k === ' ' && !l) { const a = { t: 'speed', speed: w().speed ? 0 : 1 } as const; if (host.why(a) === null) host.act(a); } else return;
    e.preventDefault();
  };
  const size = (): void => place(); addEventListener('keydown', keys); addEventListener('resize', size);

  /** The link needs no hand of yours for the next seconds. */
  const steady = (): boolean => { const l = w().link; if (!l) return true; if (l.hanging) return false; const r = sim.route(w(), l.route); return r.ok && r.left > 12; };
  const event = (e: Event): void => {
    if (e.t === 'connected') { gone = 0; ui.go('remote'); }
    else if (e.t === 'opened') { host.sound.ui('done'); const p = wantPage; wantPage = null; if (p && host.why({ t: 'page', page: p }) === null) queueMicrotask(() => { if (w().link) host.act({ t: 'page', page: p }); }); }
    else if (e.t === 'link-lost') { gone = 2.5; shout(e.why === 'traced' ? 'TRACED' : 'LINK LOST', e.why === 'shadow' ? 'A relay went out of sight.' : e.why === 'traced' ? 'The link was cut from the other side.' : 'It does not answer.', true); }
    else if (e.t === 'hung-up') { if (e.left !== null && e.left < 5) { gone = 1.6; shout(`LINK CUT, ${e.left.toFixed(1)} s LEFT`); } }
    else if (e.t === 'patched') shout('PATCHED', 'The trace has jumped on.');
    else if (e.t === 'located') shout('LOCATED', 'Port Authority is sending a ship.', true);
    else if (e.t === 'body' && e.key !== 'dish' && w().link && w().link!.trace === null && steady() && performance.now() - shut > 6000 && !w().ending) { if (show <= 0) show = 7; }
    else if (e.t === 'story' && (e.id === 'odessa-burn' || e.id === 'odessa-lost')) void host.feed.scene(e.id, w());
    else if (e.t === 'moved') { marked = null; after = { id: 'self', left: 20 }; void host.feed.scene('moved', w()); if (page === 'map' || page === 'remote') show = 8; }
    else if (e.t === 'contract' && e.state === 'done') shout('PAID', w().contracts.find((c) => c.id === e.contract)?.title);
    else if (e.t === 'mail') { host.sound.ui('mail'); const m = w().mail.find((x) => x.id === e.mail); if (m && w().gateway.node !== 'gateway' && /^BOAT .*PORT AUTHORITY/.test(m.from) && !w().link) { after = { id: 'gateway', left: 16 }; if (page === 'map') show = 9; } }
    if (e.t === 'hung-up' || e.t === 'link-lost') { hands.take(null); wantPage = null; if (lookAt && !after) after = { id: lookAt, left: 14 }; }
    for (const p of [gateway, running, contract, ...Object.values(pages)]) p.event?.(e);
  };
  place();
  return {
    update(dt) {
      if (dead) return; if (!on) return;
      const l = w().link, up = !!l && l.up >= l.route.length - 1;
      if (!l && page === 'remote') ui.go('map'); if (l && !up && page !== 'remote' && page !== 'map') ui.go('map');
      if (noFor > 0 && (noFor -= dt) <= 0) { hint = null; say(); } if (gone > 0) gone -= dt; if (show > 0) { if ((show -= dt) <= 0 || l && (l.trace !== null || !steady())) { show = 0; shut = performance.now(); place(); } }
      if (after && !l && (after.left -= dt) <= 0) after = null; if (l && l.up >= 1) after = null;
      if (l && l.page !== lastPage) { if (lastPage && hands.file?.program === 'eraser' && !hands.dragging) hands.take(null); lastPage = l.page; } else if (!l) lastPage = '';
      { const hu = w().hunt, left = hu ? hu.arrival - w().now : 1e9; if (hu && left < 21 && warned !== hu.start) { warned = hu.start; after = null; if (w().speed > 1) host.act({ t: 'speed', speed: 1 }); shout(`${Math.ceil(left)} s`, w().gateway.propellant ? 'Port Authority is here. BURN moves you away.' : 'Port Authority is here.', true); } }
      const hunter = w().nodes.find((n) => n.kind === 'interceptor')?.id ?? 'self', end = w().ending, at = end === 'taken' ? hunter : end === 'leave' ? 'self' : end ? lookAt ?? 'self' : gone > 0 ? null : l ? l.route.at(-1)! : after ? after.id : w().hunt ? hunter : marked ?? (w().plan.length > 1 ? w().plan.at(-1)! : 'self'); if (at !== lookAt) { lookAt = at; host.feed.look(at); }
      bar(); camera.update(dt); gateway.update(dt); running.update(dt); pages[page].update(dt); const s = side(); if (s !== pages[page]) s.update(dt); contract.update(dt);
      if ((slow -= dt) <= 0) {
        slow = 0.2; foot(); if (root.style.getPropertyValue('--scale') !== host.settings.scale + '') place(); cls(root, 'calm', host.settings.calm); if (hands.file) hands.mark();
        const T: [Box, Pane][] = [[boxes.gateway, gateway], [boxes.running, running], [boxes.middle, pages[page]], [boxes.camera, camera], [boxes.side, s], [boxes.contract, contract]]; for (const [b, p] of T) text(b.title, p.title());
        cls(boxes.middle.el, 'far', page === 'remote'); if (l) boxes.middle.el.style.setProperty('--tint', sim.machine(w(), l.machine)?.tint ?? '');
        host.sound.mood(w().ending ? 'end' : l && l.trace !== null ? 'trace' : l || w().hunt ? 'job' : 'desk');
      }
      { const k = [w().hunt ? 1 : 0, w().trails.length, innerWidth, innerHeight, host.settings.scale, ...w().contracts.filter((c) => c.state === 'taken').map((c) => c.id)].join(); if (k !== roomFor) { roomFor = k; room = 0; place(); contract.event?.({ t: 'patched' }); const more = contract.lacks(); if (more > 6) { room = Math.min(130, (more + 8) / host.settings.scale); place(); } } } // the pane above gives what its words need
      if (w().ending && !ending) { show = 0; marked = null; hands.take(null); ui.hint(null); place(); ending = makeEnding(root, host); }
    },
    events(es) { const s = show; for (const e of es) event(e); if (show !== s) place(); },
    dispose() { dead = true; ending?.dispose(); removeEventListener('keydown', keys); removeEventListener('resize', size); root.replaceChildren(); },
  };
};
