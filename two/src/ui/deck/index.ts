import type { DeckHost, DeckUi, Hover, Pick, UiSound } from '../../app/types';
import { rideIn, sounds, walkable as walkableFrom } from '../../sim';
import type { Action, Event, File, FolderRef, Forecast, Order, State, Tile, Unit } from '../../sim/types';
import { cls, el, esc, glyph, setHtml } from '../kit';
import '../kit';
import './deck.css';
import { complete, parse } from './command';
import {
  cageHtml, breathText, heardText, helmHtml, nearHtml, personHtml, suitKind, tipHtml, topHtml, verbsHtml, type Carry, type Density, type Look, type Verb, type VerbState,
} from './panels';
import {
  actionKey, crew, difference, distance, effect, findFile, folderFiles, folderName, has, inDanger, isLit, isVisible, keyRef, nameOf, near, odds, refKey, roomIdAt, roomName, sameTile, short,
  signedBy, takings, unit, zoneOf, type Near,
} from './read';
import { SoundTrace } from './trace';
import { eventLine, goalOf, overText } from './words';

const VERBS: readonly Verb[] = ['walk', 'file', 'shoot', 'hold'];
const DRAG_FROM = 5;
const LOG_SECONDS = 9;
const NOTHING: Forecast = { threats: [], left: {}, heard: [], choking: {}, ifHit: false };

export function createDeckUi(root: HTMLElement, host: DeckHost): DeckUi {
  const box = el('div', 'dk k', root);
  const stage = el('div', 'dk-stage', box);
  const lines = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  lines.setAttribute('class', 'dk-lines');
  lines.setAttribute('aria-hidden', 'true');
  box.append(lines);
  const tags = el('div', 'dk-tags', box);
  const top = el('header', 'dk-top', box);
  const goal = el('button', 'dk-goal', box);
  goal.type = 'button';
  goal.dataset.goal = '';
  const banner = el('div', 'dk-turn', box);
  banner.setAttribute('role', 'status');
  const log = el('div', 'dk-log', box);
  log.setAttribute('role', 'log');
  const people = el('div', 'dk-people', box);
  people.setAttribute('aria-label', 'People');
  const nearBox = el('div', 'dk-near', box);
  nearBox.setAttribute('aria-label', 'In reach');
  const foot = el('div', 'dk-foot k-pane', box);
  const prompt = el('div', 'dk-prompt', foot);
  const fore = el('div', 'dk-fore', foot);
  fore.setAttribute('aria-live', 'polite');
  const cmd = el('label', 'dk-cmd', foot);
  cmd.innerHTML = '<span class="k-dim">/</span>';
  const input = el('input', '', cmd);
  input.setAttribute('aria-label', 'Command');
  input.spellcheck = false;
  input.autocomplete = 'off';
  const cmdSay = el('span', 'dk-cmd-say', cmd);
  cmd.hidden = true;
  const sound = el('div', 'dk-sound', foot);
  sound.innerHTML = '<span class="dk-label">SOUND</span>';
  const paper = el('canvas', '', sound);
  paper.setAttribute('role', 'img');
  const trace = new SoundTrace(paper);
  const verbs = el('div', 'dk-verbs', foot);
  const helmet = el('div', 'dk-helmet k-pane', box);
  const helmetPic = el('div', 'dk-helmet-pic', helmet);
  helmetPic.append(host.helmet);
  const helmetLine = el('div', 'dk-helmet-line', helmet);
  const helm = el('section', 'dk-helm', box);
  helm.setAttribute('role', 'dialog');
  helm.setAttribute('aria-label', 'Manifest and helm');
  helm.hidden = true;
  const tip = el('div', 'dk-tip', box);
  tip.hidden = true;
  const ghost = el('div', 'dk-ghost', box);
  ghost.hidden = true;

  // ---------------------------------------------------------------- what the windows remember

  let verb: Verb = 'walk';
  let carry: Carry | null = null;
  let bars: Map<string, string | null> | null = null;
  let over: Pick = null;
  /** The deed under the pointer; its forecast is compared with doing nothing. */
  let trying: Action | null = null;
  /** The suit SHOOT is set on. */
  let aim: string | null = null;
  let cursor: Tile | null = null;
  let armed: 'hold' | null = null;
  let asking = false;
  let theirs = false;
  let helmOpen = false;
  let slot: Order | null = null;
  let heldOrder: Order | null = null;
  let overSlot = false;
  let at = { x: 0, y: 0 };
  let press: { x: number; y: number; kind: 'row' | 'order' | 'stage'; moved: boolean; id: number; button: number; wasHeld: boolean } | null = null;
  let onPane = false;
  /** A finger hides what is under it: the chip rides higher. */
  let finger = false;
  let dirty = true;
  let said: { text: string; harm: boolean; age: number }[] = [];
  /** Folders opened by the pointer: they stay open until it leaves the column, so nothing moves away under the hand. */
  const opened = new Set<string>();
  let openNow = new Set<string>();
  /** The card under the pointer at the right. */
  let card: string | null = null;
  /** Where in the chip the hand has it, and the chip as it was in its folder. */
  let grab: DOMRect | null = null;
  let gapAt: string | null = null;
  let landed: number | null = null;
  let bannerOff = 0;
  let over_ = false;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  let lineFrom: { near: Near; path: SVGPathElement; dot: SVGCircleElement }[] = [];

  let seen: State | null = null;
  /** The state as far as it has been shown: while a turn is acted out the folders change with each event, not at the end. */
  let live: State | null = null;
  const forecasts = new Map<string, Forecast>();
  const reasons = new Map<string, string | null>();
  const walkable = new Map<string, { tiles: Tile[]; path(to: Tile): Tile[] | null; free: boolean }>();

  const fresh = (): State => {
    const s = live && host.busy() ? live : host.state();
    if (s !== seen) { seen = s; forecasts.clear(); reasons.clear(); walkable.clear(); }
    return s;
  };
  const forecast = (a: Action | null): Forecast => {
    fresh();
    const k = actionKey(a);
    let f = forecasts.get(k);
    if (!f) forecasts.set(k, f = host.forecast(a));
    return f;
  };
  const why = (a: Action): string | null => {
    fresh();
    const k = actionKey(a);
    let w = reasons.get(k);
    if (w === undefined) reasons.set(k, w = host.why(a));
    return w;
  };
  const walks = (who: string) => {
    const s = fresh();
    let w = walkable.get(who);
    if (!w) {
      const ways = walkableFrom(s, who);
      walkable.set(who, w = { tiles: ways.map((x) => x.at), path: (to) => ways.find((x) => sameTile(x.at, to))?.path ?? null, free: ways.some((x) => x.free) });
    }
    return w;
  };

  function begin(a: Action): void {
    const s = host.state();
    live = { ...s, units: s.units.map((u) => ({ ...u, files: [...u.files] })), rooms: s.rooms.map((x) => ({ ...x, files: [...x.files] })), doors: s.doors.map((d) => ({ ...d })), cage: [...s.cage] };
    const u = 'who' in a ? unit(live, a.who) : undefined;
    if (u && (a.t === 'file' || a.t === 'shoot' || a.t === 'hold' || a.t === 'order' || (a.t === 'walk' && !walks(u.id).free))) u.ap = Math.max(0, u.ap - 1);
    if (a.t === 'file') shift(live, a.file, a.to, a.index ?? 0);
    if (a.t === 'shoot' && u) { u.rounds--; u.ap = 0; }
  }
  function shift(s: State, id: number, to: FolderRef, index = 0): void {
    const from = findFile(s, id);
    if (!from) return;
    if (refKey(from.at) === refKey(to) && !index) { if (folderFiles(s, to)?.files[0]?.id === id) return; }
    for (const f of [...s.units, ...s.rooms]) f.files = f.files.filter((x) => x.id !== id);
    s.cage = s.cage.filter((x) => x.id !== id);
    ('cage' in to ? s.cage : folderFiles(s, to)?.files)?.splice(index, 0, from.file);
  }
  function follow(e: Event): void {
    if (!live) return;
    const u = 'who' in e ? unit(live, e.who) : undefined;
    switch (e.t) {
      case 'file': if (!(findFile(live, e.file.id) && e.how === 'move')) shift(live, e.file.id, e.to); break;
      case 'gone': for (const f of [...live.units, ...live.rooms]) f.files = f.files.filter((x) => x.id !== e.file.id); break;
      case 'walk': if (u) u.at = e.path[e.path.length - 1] ?? u.at; break;
      case 'see': if (u) { u.inSight = true; u.found = true; u.last = u.kind === 'standing' ? 'STANDING' : u.kind === 'body' ? 'DEAD' : 'ALIVE'; } break;
      case 'lost': if (u) { u.inSight = false; u.lastAt = u.at; } break;
      case 'fall': case 'dead': if (u) { u.kind = 'body'; u.last = 'DEAD'; } break;
      case 'sign': if (u) { u.kind = 'standing'; u.last = 'STANDING'; } break;
      case 'back': case 'join': if (u) { u.kind = 'crew'; u.inSight = true; u.last = 'ALIVE'; } break;
      case 'breath': if (u) u.breath = e.left; break;
      case 'lamp': if (u) u.lamp = e.on; break;
      case 'door': { const d = live.doors.find((x) => x.id === e.door); if (d) d.open = e.open; break; }
      case 'order': live.order = e.order; break;
      case 'turn': live.turn = e.turn; live.clock = e.clock; break;
      default: return;
    }
    live = { ...live };
  }

  const me = (): Unit | undefined => unit(fresh(), host.selected());
  const ours = (): boolean => !host.busy() && fresh().phase === 'ours';
  const play = (n: UiSound) => host.sound(n);
  const redraw = () => { dirty = true; };

  // ---------------------------------------------------------------- moving a file

  /** The selected person's hand if it can do it, otherwise the hand the file is in. */
  function moveOf(file: number, to: FolderRef, index = 0): { action: Action; why: string | null } {
    const s = fresh();
    const from = findFile(s, file)?.at;
    const hands = [host.selected(), from && 'unit' in from && unit(s, from.unit)?.kind === 'crew' ? from.unit : null].filter((x, i, a): x is string => !!x && a.indexOf(x) === i);
    let first: { action: Action; why: string | null } | null = null;
    for (const who of hands) {
      const action: Action = index ? { t: 'file', who, file, to, index } : { t: 'file', who, file, to };
      const w = why(action);
      if (w === null) return { action, why: null };
      first ??= { action, why: w };
    }
    return first ?? { action: { t: 'file', who: '', file, to }, why: 'Nobody is selected.' };
  }

  function take(file: File, from: string): void {
    carry = { file, from, over: null, index: 0 };
    grab = box.querySelector(`[data-folder="${CSS.escape(from)}"] [data-file="${file.id}"]`)?.getBoundingClientRect() ?? null;
    gapAt = null;
    asking = false;
    armed = null;
    bars = new Map();
    for (const e of box.querySelectorAll<HTMLElement>('[data-folder]')) {
      const ref = keyRef(e.dataset.folder ?? '');
      if (ref) bars.set(refKey(ref), moveOf(file.id, ref).why);
    }
    play('pick');
    redraw();
  }
  function letGo(): void {
    carry = null;
    bars = null;
    trying = null;
    ghost.hidden = true;
    redraw();
  }
  function target(key: string | null, index = 0): void {
    if (!carry) return;
    if (carry.over === key && (key !== carry.from || carry.index === index)) return;
    carry.over = null;
    carry.index = key === carry.from ? index : 0;
    trying = null;
    if (key) {
      const ref = keyRef(key);
      if (ref) {
        const m = moveOf(carry.file.id, ref, carry.index);
        if (key !== carry.from) bars?.set(key, m.why);
        if (m.why === null) { carry.over = key; trying = m.action; play('hover'); }
      }
    }
    redraw();
  }
  function dropOn(key: string | null, index = 0): boolean {
    if (!carry) return false;
    const c = carry;
    const ref = key ? keyRef(key) : null;
    const body = ghost.hidden ? null : ghost.firstElementChild;
    const chip = body ? { html: body.innerHTML, r: body.getBoundingClientRect() } : null;
    const home = rowRect(c.from, `[data-file="${c.file.id}"], .is-out`);
    const hole = key ? rowRect(key, '.is-in') : null;
    letGo();
    if (!ref) { fly(chip, home); return false; }
    const m = moveOf(c.file.id, ref, key === c.from ? index : 0);
    if (m.why !== null && key === c.from) { fly(chip, home); return false; }
    if (m.why !== null) { fly(chip, home); say(sentence(m.why), false); play('deny'); return false; }
    landed = c.file.id;
    fly(chip, hole ?? null);
    setTimeout(() => play('drop'), calm.matches || !hole ? 0 : 80);
    void act(m.action);
    return true;
  }
  const rowRect = (key: string, what: string): DOMRect | null => box.querySelector(`[data-folder="${CSS.escape(key)}"] ${what}`)?.getBoundingClientRect() ?? null;
  /** The chip goes from the hand to a row and is gone. */
  function fly(chip: { html: string; r: DOMRect } | null, to: DOMRect | null): void {
    if (!chip || !to || calm.matches) return;
    const o = box.getBoundingClientRect();
    const e = el('div', 'dk-chip', box);
    e.innerHTML = chip.html;
    e.style.width = `${chip.r.width}px`;
    const p = (q: DOMRect): string => `translate(${q.left - o.left}px, ${q.top - o.top}px)`;
    e.animate([{ transform: p(chip.r), opacity: 1 }, { transform: p(to), opacity: 1, offset: 0.9 }, { transform: p(to), opacity: 0 }], { duration: 110, easing: 'cubic-bezier(.3,0,.2,1)' }).finished.finally(() => e.remove()).catch(() => undefined);
  }

  /** The thing under the pointer; the door a hand is on is caught a little beside it as well. */
  function pickAt(x: number, y: number): Pick {
    const p = host.pick(x, y), m = me();
    if (p || !m) return p;
    for (const n of near(fresh(), m)) {
      if (!n.door) continue;
      const q = host.project({ t: 'door', id: n.door });
      if (q && Math.hypot(q.x - x, (q.y - y) * 0.6) < 44) return { t: 'door', id: n.door };
    }
    return null;
  }
  const refOfPick = (p: Pick): FolderRef | null => {
    const s = fresh();
    if (!p) return null;
    if (p.t === 'unit') return { unit: p.id };
    if (p.t === 'helm') { const r = s.deck.rooms.find((x) => x.kind === 'bridge' || x.kind === 'office'); return r ? { room: r.id } : null; }
    if (p.t === 'tile') { const r = roomIdAt(s, p.at); return r ? { room: r } : null; }
    const d = s.deck.doors.find((x) => x.id === p.id);
    if (!d) return null;
    const [a, b] = [roomIdAt(s, d.a), roomIdAt(s, d.b)];
    const m = me();
    const here = m ? roomIdAt(s, m.at) : null;
    const r = a === here ? b : a;
    return r ? { room: r } : null;
  };

  // ---------------------------------------------------------------- doing

  async function act(a: Action): Promise<void> {
    if (!ours()) return;
    const w = why(a);
    if (w !== null) {
      const u = a.t === 'walk' ? unit(fresh(), a.who) : undefined;
      const far = u && u.ap > 0 ? walks(u.id).tiles.reduce((n, t) => Math.max(n, (walks(u.id).path(t)?.length ?? 1) - 1), 0) : 0;
      say(u && w.startsWith('Too far') ? `Too far. ${short(u.name)} walks ${far} tiles.` : u && u.ap < 1 ? `${short(u.name)} has no actions left.` : sentence(w), false);
      play('deny');
      return;
    }
    asking = false;
    armed = null;
    trying = null;
    cursor = null;
    letGo();
    begin(a);
    said = [];
    try { await host.act(a); } finally { live = null; ended = performance.now(); }
    const s = fresh();
    const m = unit(s, host.selected());
    // Whoever is done hands over to the next who is not.
    if (a.t !== 'end' && s.phase === 'ours' && m && m.ap < 1 && m.free < 1) {
      const next = crew(s).find((u) => u.ap > 0);
      if (next) { host.select(next.id); verb = 'walk'; aim = null; }
    }
    if (aim && !unit(s, aim)) aim = null;
    if (verb === 'shoot' && aim && unit(s, aim)?.kind !== 'standing') { aim = null; verb = 'walk'; }
    redraw();
  }

  function select(id: string): void {
    if (id === host.selected()) return;
    const was = host.selected();
    if (was && onColumn()) opened.add(was);
    host.select(id);
    play('key');
    trying = null; cursor = null; armed = null; aim = null; asking = false;
    if (verb !== 'walk') verb = 'walk';
    redraw();
  }

  const onColumn = (): boolean => at.x < people.offsetLeft + people.offsetWidth + 10 && at.y > people.offsetTop - 8 && at.y < people.offsetTop + people.offsetHeight + 8;

  const targets = (): Unit[] => {
    const s = fresh();
    const m = me();
    return m ? s.units.filter((u) => u.kind === 'standing' && isVisible(u)).sort((a, b) => distance(a.at, m.at) - distance(b.at, m.at)) : [];
  };
  const shotWhy = (u: Unit | undefined): string | null => {
    const m = me();
    return !m ? 'Nobody is selected.' : !u ? 'No standing suit in sight.' : why({ t: 'shoot', who: m.id, target: u.id });
  };

  function verbStates(): Record<Verb, VerbState> {
    const s = fresh();
    const m = me();
    if (!m) { const x = { why: 'Nobody is selected.', note: '' }; return { walk: x, file: x, shoot: x, hold: x }; }
    const w = walks(m.id).tiles.length;
    const best = targets().find((u) => shotWhy(u) === null);
    const spent = m.ap < 1;
    return {
      walk: { why: w ? null : spent ? 'No actions left' : 'No way', note: walks(m.id).free && m.ap < 1 ? `${Math.floor(m.free)} free steps` : `${w} tiles` },
      file: { why: spent ? 'No actions left' : null, note: '1 action' },
      shoot: { why: best ? null : m.rounds < 1 ? 'No rounds left' : spent ? 'No actions left' : targets().length ? shotWhy(targets()[0]) : 'Nobody in sight', note: best ? `${short(best.name)}, ${odds(s, m, best)}%` : '' },
      hold: { why: why({ t: 'hold', who: m.id }), note: armed === 'hold' ? 'press again' : '1 round' },
    };
  }

  function setVerb(v: Verb): void {
    if (!ours()) return;
    const x = verbStates()[v];
    if (x.why) { say(sentence(x.why), false); play('deny'); return; }
    play('key');
    if (carry) letGo();
    trying = null;
    asking = false;
    const m = me();
    if (v === 'hold') {
      if (armed === 'hold' && m) { armed = null; verb = 'walk'; void act({ t: 'hold', who: m.id }); return; }
      armed = 'hold';
      verb = 'hold';
      if (m) trying = { t: 'hold', who: m.id };
    } else {
      armed = null;
      verb = v;
      if (v === 'shoot') setAim(targets().find((u) => shotWhy(u) === null)?.id ?? null);
      if (v === 'file') people.querySelector<HTMLElement>('.is-picked [data-file]')?.focus();
    }
    redraw();
  }
  function setAim(id: string | null): void {
    aim = id;
    const m = me();
    trying = id && m && shotWhy(unit(fresh(), id)) === null ? { t: 'shoot', who: m.id, target: id } : null;
    redraw();
  }

  function endTurn(): void {
    if (!ours()) return;
    const s = fresh();
    if (why({ t: 'end' }) !== null) { play('deny'); return; }
    if (!asking && crew(s).some((u) => u.ap > 0) && inDanger(forecast(null))) {
      asking = true;
      trying = null;
      play('deny');
      redraw();
      return;
    }
    asking = false;
    play('confirm');
    trace.clear();
    void act({ t: 'end' });
  }

  function lamp(who: string): void {
    const u = unit(fresh(), who);
    if (u) { play('key'); void act({ t: 'lamp', who, on: !u.lamp }); }
  }

  // ---------------------------------------------------------------- the helm

  const orderBy = (o: Order): { who: Unit | null; why: string | null } => {
    const s = fresh();
    const list = [me(), ...crew(s)].filter((u): u is Unit => !!u);
    for (const u of list) if (why({ t: 'order', who: u.id, order: o }) === null) return { who: u, why: null };
    return { who: null, why: list[0] ? why({ t: 'order', who: list[0].id, order: o }) : 'Nobody is there.' };
  };
  function openHelm(open: boolean): void {
    if (open === helmOpen) return;
    helmOpen = open;
    slot = null; heldOrder = null; overSlot = false;
    helm.hidden = !open;
    box.classList.toggle('has-helm', open);
    play(open ? 'open' : 'close');
    letGo();
    if (open) { drawHelm(); (helm.querySelector<HTMLElement>('[data-order]:not(:disabled)') ?? helm.querySelector<HTMLElement>('[data-close]'))?.focus(); }
  }
  function putOrder(o: Order | null): void {
    heldOrder = null; overSlot = false; ghost.hidden = true;
    if (o && orderBy(o).why === null) { slot = o; play('drop'); }
    redraw();
    if (o) { drawHelm(); helm.querySelector<HTMLElement>('[data-take]')?.focus(); }
  }
  function drawHelm(): void {
    if (!helmOpen) return;
    const [d, b] = [orderBy('dock'), orderBy('burn')];
    setHtml(helm, helmHtml({ s: fresh(), by: (slot === 'burn' ? b.who : d.who), why: { dock: d.why, burn: b.why }, slot, held: heldOrder, over: overSlot }));
  }

  // ---------------------------------------------------------------- the pointer

  const keyUnder = (x: number, y: number): string | null => {
    const e = document.elementFromPoint(x, y);
    const f = e?.closest<HTMLElement>('[data-folder]');
    if (f && box.contains(f)) return f.dataset.folder ?? null;
    if (e !== stage) return null;
    const ref = refOfPick(pickAt(x, y));
    return ref ? refKey(ref) : null;
  };

  /** Which place in its own folder the held file is over. */
  const placeUnder = (x: number, y: number): number => {
    const folder = carry && box.querySelector(`[data-folder="${CSS.escape(carry.from)}"]`);
    if (!folder || !carry) return 0;
    const files = folderFiles(fresh(), keyRef(carry.from)!)?.files ?? [];
    const row = folder.querySelector('.k-row')?.getBoundingClientRect();
    if (!row || folder.classList.contains('is-strip')) return files.indexOf(carry.file);
    const i = Math.floor((y - row.top) / row.height);
    return i < 0 || x < row.left || i > files.length ? files.indexOf(carry.file) : Math.min(files.length - 1, i);
  };

  function drawGhost(): void {
    const held = carry ? carry.file.kind : heldOrder;
    if (!held) { ghost.hidden = true; return; }
    let line = '';
    let barred = false;
    if (carry) {
      const s = fresh();
      const key = keyUnder(at.x, at.y);
      const ref = key && (key !== carry.from || carry.over) ? keyRef(key) : null;
      if (ref) {
        const m = moveOf(carry.file.id, ref, carry.index);
        barred = m.why !== null;
        const hand = 'who' in m.action ? unit(s, m.action.who) : undefined;
        line = m.why ? sentence(m.why) : `To ${folderName(s, ref)}, ${carry.index ? `place ${carry.index + 1}` : 'on top'}. ${hand ? `${short(hand.name)}, 1 action.` : ''}`;
      }
    } else line = overSlot ? 'Into the helm. Not sent until you confirm.' : '';
    const first = ghost.hidden;
    ghost.className = cls('dk-ghost', barred && 'is-barred', !!line && !barred && 'is-set');
    setHtml(ghost, `<div>${glyph(held)}<span>${held}</span></div>${line ? `<p>${esc(line)}</p>` : ''}`);
    ghost.hidden = false;
    const [chip, note] = [ghost.firstElementChild as HTMLElement, ghost.children[1] as HTMLElement | undefined];
    const colL = people.offsetLeft + people.offsetWidth;
    const colR = nearBox.offsetLeft;
    const [w, h] = [chip.offsetWidth, chip.offsetHeight];
    // In the hand, a little above it. The words stand beside the folder, so that the rows they are about stay readable.
    const x = Math.round(Math.max(4, Math.min(at.x - 18, box.clientWidth - w - 4)));
    const y = Math.round(Math.max(4, Math.min(at.y - h - (finger ? 30 : 3), box.clientHeight - h - 4)));
    ghost.style.transform = `translate(${x}px, ${y}px)`;
    if (note) {
      const nw = note.offsetWidth;
      const nx = helmOpen ? x + w + 8 : at.x < colL ? colL + 10 : at.x > colR ? colR - nw - 26 : Math.min(x + w + 8, colR - nw - 26);
      note.style.transform = `translateX(${Math.round(nx - x)}px)`;
    }
    if (first && grab && !calm.matches) {
      const o = box.getBoundingClientRect();
      chip.animate([{ transform: `translate(${grab.left - o.left - x}px, ${grab.top - o.top - y}px)`, boxShadow: '0 0 0 rgb(0 0 0 / 0)' }, { transform: 'none' }], { duration: 90, easing: 'ease-out' });
    }
  }

  function hoverStage(): void {
    const s = fresh();
    const m = me();
    over = onPane ? null : pickAt(at.x, at.y);
    if (over?.t === 'unit') { const u = unit(s, over.id); if (!u || !isVisible(u)) over = null; }
    stage.style.cursor = over && over.t !== 'tile' && !carry ? 'pointer' : '';
    if (carry || !ours()) { redraw(); return; }
    let next: Action | null = null;
    if (m && over && verb === 'walk') {
      if (over.t === 'tile' && why({ t: 'walk', who: m.id, to: over.at }) === null) next = { t: 'walk', who: m.id, to: over.at };
    }
    if (verb === 'shoot') {
      if (over?.t === 'unit' && unit(s, over.id)?.kind === 'standing') { if (aim !== over.id) setAim(over.id); return; }
      return redraw();
    }
    if (verb === 'hold') return redraw();
    if (actionKey(next) !== actionKey(trying)) { trying = next; cursor = null; }
    redraw();
  }

  function clickStage(): void {
    const s = fresh();
    const m = me();
    if (host.busy()) { host.skip?.(); return; }
    // The last of the clicks that hurried the playback is not an order.
    if (performance.now() - ended < 350) return;
    if (carry) { dropOn(keyUnder(at.x, at.y)); return; }
    over = pickAt(at.x, at.y);
    if (!over) { say('Nothing there that the desk can see. Click a marked tile.', false); play('deny'); return; }
    if (over.t === 'helm') { openHelm(true); return; }
    if (over.t === 'unit') {
      const u = unit(s, over.id);
      if (!u) return;
      if (u.kind === 'crew') { select(u.id); return; }
      if (u.kind === 'standing' && m) {
        if (verb === 'shoot' && aim === u.id) { void act({ t: 'shoot', who: m.id, target: u.id }); return; }
        const w = shotWhy(u);
        if (w === null) { verb = 'shoot'; setAim(u.id); play('key'); } else { say(sentence(w), false); play('deny'); }
      }
      return;
    }
    if (!m) return;
    if (over.t === 'door') { void act({ t: 'door', who: m.id, door: over.id }); return; }
    if (verb === 'shoot' || verb === 'hold') { verb = 'walk'; aim = null; armed = null; trying = null; redraw(); return; }
    void act({ t: 'walk', who: m.id, to: over.at });
  }

  function onDown(e: PointerEvent): void {
    if (!root.isConnected || press) return;
    at = { x: e.clientX, y: e.clientY };
    finger = e.pointerType === 'touch';
    const t = e.target as Element;
    const row = t.closest<HTMLElement>('[data-file]');
    const order = t.closest<HTMLElement>('[data-order]');
    if (e.button === 0 && row && ours()) {
      const id = Number(row.dataset.file);
      const from = row.closest<HTMLElement>('[data-folder]')?.dataset.folder ?? '';
      if (carry && carry.file.id !== id) return;
      const wasHeld = !!carry;
      const f = findFile(fresh(), id);
      if (!f) return;
      press = { x: at.x, y: at.y, kind: 'row', moved: false, id: e.pointerId, button: 0, wasHeld };
      if (!wasHeld) take(f.file, from);
      e.preventDefault();
      return;
    }
    if (e.button === 0 && order && ours() && !(order as HTMLButtonElement).disabled) {
      const o = order.dataset.order as Order;
      press = { x: at.x, y: at.y, kind: 'order', moved: false, id: e.pointerId, button: 0, wasHeld: heldOrder === o };
      heldOrder = o;
      play('pick');
      e.preventDefault();
      redraw();
      return;
    }
    if (t === stage) {
      if (host.busy()) e.preventDefault();
      if (document.activeElement instanceof HTMLElement && box.contains(document.activeElement)) document.activeElement.blur();
      if (helmOpen) { openHelm(false); return; }
      press = { x: at.x, y: at.y, kind: 'stage', moved: false, id: e.pointerId, button: e.button, wasHeld: false };
      if (e.button === 1) e.preventDefault();
    }
  }
  function onMove(e: PointerEvent): void {
    if (press && e.pointerId !== press.id) return;
    const [dx, dy] = [e.clientX - at.x, e.clientY - at.y];
    at = { x: e.clientX, y: e.clientY };
    const t = document.elementFromPoint(at.x, at.y);
    onPane = t !== stage;
    hoverCards(t);
    if (press && !press.moved && Math.hypot(at.x - press.x, at.y - press.y) > DRAG_FROM) press.moved = true;
    if (press?.kind === 'stage') { if (press.moved) host.pan?.(dx, dy); return; }
    if (carry) { const k = keyUnder(at.x, at.y); target(k, k === carry.from ? placeUnder(at.x, at.y) : 0); drawGhost(); return; }
    if (heldOrder) { overSlot = !!t?.closest('[data-slot]'); redraw(); return; }
    if (!onPane || over) hoverStage();
    if (onPane) hoverPane(t);
  }
  function onUp(e: PointerEvent): void {
    if (!press || e.pointerId !== press.id) return;
    const p = press;
    press = null;
    at = { x: e.clientX, y: e.clientY };
    if (p.kind === 'stage') {
      if (!p.moved && p.button === 0) clickStage();
      else if (!p.moved && p.button === 2) cancel();
      return;
    }
    if (p.kind === 'row') {
      if (p.moved) { const k = keyUnder(at.x, at.y); dropOn(k, k === carry?.from ? placeUnder(at.x, at.y) : 0); }
      else if (p.wasHeld) letGo();
      return;
    }
    if (p.moved) putOrder(overSlot ? heldOrder : null);
    else if (p.wasHeld) putOrder(null);
  }

  let resting: string | undefined;
  let rest = 0;
  function hoverCards(t: Element | null): void {
    const f = t?.closest<HTMLElement>('[data-folder]');
    const c = f && nearBox.contains(f) ? f.dataset.folder ?? null : null;
    if (c !== card) { card = c; redraw(); }
    const p = f && people.contains(f) ? f.dataset.folder?.slice(5) : undefined;
    // A folder opens when the pointer rests on it, not when it passes; with a file in the hand nothing may move, so it stays shut.
    if (p !== resting) {
      resting = p;
      clearTimeout(rest);
      if (p && !carry && !opened.has(p)) rest = window.setTimeout(() => { if (resting !== p || carry || press) return; opened.add(p); if (!openNow.has(p)) redraw(); }, 170);
    }
    if (!p && opened.size && !carry && !onColumn()) { opened.clear(); redraw(); }
  }

  let paneAction = '';
  function hoverPane(t: Element | null): void {
    if (!ours()) return;
    const m = me();
    const b = t?.closest<HTMLElement>('[data-lamp], [data-verb], [data-door], .is-standing[data-folder]');
    let next: Action | null = null;
    if (b?.dataset.lamp) { const u = unit(fresh(), b.dataset.lamp); if (u) next = { t: 'lamp', who: u.id, on: !u.lamp }; }
    else if (b?.dataset.door && m) next = { t: 'door', who: m.id, door: b.dataset.door };
    else if (b?.dataset.verb === 'hold' && m) next = { t: 'hold', who: m.id };
    else if (b?.dataset.verb === 'shoot' && m) { const u = targets().find((x) => shotWhy(x) === null); if (u) next = { t: 'shoot', who: m.id, target: u.id }; }
    const k = actionKey(next);
    if (k === paneAction) return;
    paneAction = k;
    if (verb === 'shoot' || verb === 'hold') return;
    trying = next && why(next) === null ? next : null;
    redraw();
  }

  function onClick(e: MouseEvent): void {
    const t = (e.target as Element).closest<HTMLElement>('button, [data-folder]');
    if (!t || !box.contains(t)) return;
    const keyboard = e.detail === 0;
    const d = t.dataset;
    if (d.file !== undefined) {
      const key = t.closest<HTMLElement>('[data-folder]')?.dataset.folder ?? '';
      const id = Number(d.file);
      if (keyboard && ours()) {
        if (!carry) { const f = findFile(fresh(), id); if (f) take(f.file, key); } else if (carry.file.id === id) letGo(); else dropOn(key);
      } else if (carry && carry.file.id !== id) dropOn(key, key === carry.from ? placeUnder(e.clientX, e.clientY) : 0);
      return;
    }
    if (d.order !== undefined) { if (keyboard) { heldOrder = heldOrder === d.order ? null : d.order as Order; redraw(); drawHelm(); helm.querySelector<HTMLElement>('[data-slot]')?.focus(); } return; }
    if (d.slot !== undefined) { if (heldOrder) putOrder(heldOrder); return; }
    if (d.take !== undefined) { putOrder(null); slot = null; play('close'); return; }
    if (d.confirm !== undefined) {
      const o = slot;
      const by = o && orderBy(o).who;
      if (!o || !by) return;
      play('confirm');
      openHelm(false);
      void act({ t: 'order', who: by.id, order: o });
      return;
    }
    if (d.close !== undefined) { openHelm(false); return; }
    if (d.manifest !== undefined) { openHelm(!helmOpen); return; }
    if (d.goal !== undefined) { if (!fresh().order && (orderBy('dock').who || orderBy('burn').who)) { openHelm(true); return; } const g = goalOf(fresh()).at; if (g) { play('key'); host.focus(g); } return; }
    if (d.menu !== undefined) { host.menu(); return; }
    if (d.lamp !== undefined) { lamp(d.lamp); return; }
    if (d.door !== undefined) { const m = me(); if (m) void act({ t: 'door', who: m.id, door: d.door }); return; }
    if (d.verb !== undefined) { setVerb(d.verb as Verb); return; }
    if (d.end !== undefined) { endTurn(); return; }
    if (d.undo !== undefined) { undo(); return; }
    if (d.ride !== undefined) { void act({ t: 'ride' }); return; }
    if (d.folder !== undefined) {
      if (carry) { if (!press && d.folder !== carry.from) dropOn(d.folder); return; }
      const ref = keyRef(d.folder);
      if (ref && 'unit' in ref && unit(fresh(), ref.unit)?.kind === 'crew') select(ref.unit);
      else if (ref && 'unit' in ref) host.focus({ t: 'unit', id: ref.unit });
    }
  }

  function undo(): void {
    if (host.undo && ours()) { play('close'); host.undo(); trying = null; cursor = null; asking = false; redraw(); }
  }

  /** One step back: the hand, then the verb, then a window, then the menu. */
  function cancel(menu = false): void {
    if (carry) { letGo(); play('close'); return; }
    if (heldOrder) { putOrder(null); return; }
    if (slot) { slot = null; redraw(); return; }
    if (helmOpen) { openHelm(false); return; }
    if (asking) { asking = false; redraw(); return; }
    if (verb !== 'walk' || cursor) { verb = 'walk'; armed = null; aim = null; cursor = null; trying = null; redraw(); return; }
    if (menu) host.menu();
  }

  // ---------------------------------------------------------------- the keys

  function openCmd(open: boolean): void {
    cmd.hidden = !open;
    if (open) { input.value = ''; hint(); input.focus(); play('open'); } else { input.blur(); trying = null; redraw(); }
  }
  function hint(): void {
    const c = complete(fresh(), host.selected(), input.value);
    const p = parse(fresh(), host.selected(), input.value);
    trying = 'action' in p && p.action.t !== 'end' && why(p.action) === null ? p.action : null;
    const no = 'action' in p ? why(p.action) : null;
    setHtml(cmdSay, c.length ? c.map((x, i) => (i ? esc(x) : `<u>${esc(x)}</u>`)).join('  ') + '  Tab' : no ? esc(no) : 'action' in p ? 'Enter' : '');
    redraw();
  }
  input.addEventListener('input', hint);
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); openCmd(false); return; }
    if (e.key === 'Tab') {
      e.preventDefault();
      const c = complete(fresh(), host.selected(), input.value)[0];
      if (c) { input.value = input.value.replace(/\S*$/, c) + ' '; play('key'); hint(); }
      return;
    }
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const p = parse(fresh(), host.selected(), input.value);
    if ('list' in p) { cmdSay.textContent = p.list; input.value = ''; return; }
    if ('error' in p) { cmdSay.textContent = p.error; play('deny'); return; }
    const w = why(p.action);
    if (w !== null) { cmdSay.textContent = w; play('deny'); return; }
    openCmd(false);
    if (p.action.t === 'end') endTurn(); else void act(p.action);
  });

  /** Up and down through the files of a side, left and right between the sides; with a file in the hand, from folder to folder. */
  function rove(dx: number, dy: number): void {
    if (carry) {
      const all = [...box.querySelectorAll<HTMLElement>('.dk-people [data-folder], .dk-near [data-folder]')];
      const keys = all.map((e) => e.dataset.folder ?? '').filter((k) => bars?.get(k) === null && k !== carry?.from);
      if (!keys.length) { play('deny'); return; }
      const i = carry.over ? keys.indexOf(carry.over) : -1;
      target(keys[(i + (dx + dy > 0 ? 1 : keys.length - (i < 0 ? 0 : 1))) % keys.length] ?? null);
      return;
    }
    const now = document.activeElement as HTMLElement | null;
    const side = now && nearBox.contains(now) ? nearBox : people;
    const other = side === people ? nearBox : people;
    const list = [...(dx ? other : side).querySelectorAll<HTMLElement>('button:not(:disabled)')];
    const i = dx ? -1 : list.indexOf(now as HTMLElement);
    list[(i + (dx ? 1 : dy) + list.length) % list.length]?.focus();
  }

  /** Move the tile mark in the direction the arrow points on the screen. */
  function step(dx: number, dy: number): void {
    const s = fresh();
    const m = me();
    if (!m) return;
    const tiles = walks(m.id).tiles;
    const from = cursor ?? m.at;
    const a = host.project({ t: 'tile', at: from });
    if (!a) return;
    let best: Tile | null = null;
    let score = 0.5;
    for (const [x, y] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
      const to: Tile = [from[0] + x, from[1] + y];
      if (!sameTile(to, m.at) && !tiles.some((t) => sameTile(t, to))) continue;
      const b = host.project({ t: 'tile', at: to });
      if (!b) continue;
      const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const dot = ((b.x - a.x) * dx + (b.y - a.y) * dy) / len - (x && y ? 0.06 : 0);
      if (dot > score) { score = dot; best = to; }
    }
    if (!best) { play('deny'); return; }
    cursor = sameTile(best, m.at) ? null : best;
    over = { t: 'tile', at: best };
    trying = cursor ? { t: 'walk', who: m.id, to: cursor } : null;
    void s;
    redraw();
  }

  function onKey(e: KeyboardEvent): void {
    if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey || root.inert || !box.isConnected || !box.offsetWidth) return;
    const focus = document.activeElement;
    if (focus && focus !== document.body && !root.contains(focus) && focus instanceof HTMLElement && focus.closest('button, input, select, textarea, [role="dialog"], dialog')) return;
    const arrow = ({ ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] } as Record<string, [number, number]>)[e.key];
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (host.busy() && key !== 'Escape' && !'qef'.includes(key)) {
      if (key === ' ' || key === 'Enter') { e.preventDefault(); host.skip?.(); }
      return;
    }
    if (helmOpen) {
      if (key === 'Escape' || key === 'm') { e.preventDefault(); if (key === 'm') openHelm(false); else cancel(); }
      if (key === 'Tab') {
        const list = [...helm.querySelectorAll<HTMLElement>('button:not(:disabled):not([tabindex="-1"])')];
        const i = list.indexOf(focus as HTMLElement);
        e.preventDefault();
        list[(i + (e.shiftKey ? -1 : 1) + list.length) % list.length]?.focus();
      }
      return;
    }
    if (arrow) {
      e.preventDefault();
      const inRows = focus instanceof HTMLElement && box.contains(focus);
      if (verb === 'shoot') {
        const t = targets();
        const i = t.findIndex((u) => u.id === aim);
        setAim(t[(i + arrow[0] + arrow[1] + t.length) % t.length]?.id ?? null);
      } else if (carry || verb === 'file' || inRows) rove(...arrow);
      else step(...arrow);
      return;
    }
    switch (key) {
      case 'Tab': {
        e.preventDefault();
        const list = crew(fresh());
        const i = list.findIndex((u) => u.id === host.selected());
        const next = list[(i + (e.shiftKey ? -1 : 1) + list.length) % list.length];
        if (document.activeElement instanceof HTMLElement && box.contains(document.activeElement)) document.activeElement.blur();
        if (next) select(next.id);
        return;
      }
      case '1': case '2': case '3': case '4': e.preventDefault(); setVerb(VERBS[Number(key) - 1]!); return;
      case ' ': e.preventDefault(); endTurn(); return;
      case 'l': { const m = me(); if (m) lamp(m.id); return; }
      case 'q': host.turn?.(-1); return;
      case 'e': host.turn?.(1); return;
      case 'f': { const m = me(); if (m) host.focus({ t: 'unit', id: m.id }); return; }
      case 'z': undo(); return;
      case 'r': if (why({ t: 'ride' }) === null) void act({ t: 'ride' }); return;
      case 'm': openHelm(true); return;
      case '/': e.preventDefault(); openCmd(true); return;
      case 'Escape': e.preventDefault(); cancel(true); return;
      case 'Enter': {
        if (carry?.over) { e.preventDefault(); dropOn(carry.over); return; }
        if (focus instanceof HTMLButtonElement && box.contains(focus)) return;
        const m = me();
        if (!m) return;
        if (verb === 'shoot' && aim) void act({ t: 'shoot', who: m.id, target: aim });
        else if (verb === 'hold') setVerb('hold');
        else if (cursor) void act({ t: 'walk', who: m.id, to: cursor });
        return;
      }
    }
  }
  const onKeyUp = (e: KeyboardEvent) => { if (e.key === ' ' && document.activeElement instanceof HTMLButtonElement && box.contains(document.activeElement) && !helmOpen) e.preventDefault(); };
  const onWheel = (e: WheelEvent) => { e.preventDefault(); host.zoom?.(e.deltaY * 0.001); };
  const onMenu = (e: MouseEvent) => e.preventDefault();
  const onLost = () => { press = null; };

  box.addEventListener('pointerdown', onDown);
  addEventListener('pointermove', onMove);
  addEventListener('pointerup', onUp);
  addEventListener('pointercancel', onLost);
  addEventListener('keydown', onKey);
  addEventListener('keyup', onKeyUp);
  addEventListener('resize', redraw);
  box.addEventListener('click', onClick);
  box.addEventListener('contextmenu', onMenu);
  stage.addEventListener('wheel', onWheel, { passive: false });

  // ---------------------------------------------------------------- drawing

  const sentence = (t: string): string => `${t.charAt(0).toUpperCase()}${t.slice(1)}${/[.!?]$/.test(t) ? '' : '.'}`;

  function say(text: string, harm: boolean): void {
    if (said[0]?.text === text) { said[0].age = 0; return; }
    said = [{ text, harm, age: 0 }, ...said].slice(0, 2);
    drawLog();
  }
  const drawLog = () => setHtml(log, said.map((l) => `<p class="${l.harm ? 'is-harm' : ''}">${esc(l.text)}</p>`).join(''));

  /** What happens if nothing is done, or what the hovered deed changes. */
  function foreHtml(s: State, now: Forecast, then: Forecast | null): string {
    const m = me();
    if (host.busy() || s.phase !== 'ours') return theirs ? '<i>THEIR TURN</i><span class="k-dim">They move. Click to hurry.</span>' : '';
    if (asking) {
      const idle = crew(s).filter((u) => u.ap > 0).map((u) => `${short(u.name)} ${u.ap}`);
      return `<i>ACTIONS LEFT</i><span>${esc(idle.join(', '))}.</span> <span class="is-harm">${esc(doing(s, now))}</span> Press again to end the turn.`;
    }
    if (carry && !trying) return `<i>MOVE</i>${esc(carry.file.kind)}: ${carry.over ? '' : 'choose a folder. Outlined ones can take it. Esc puts it back.'}`;
    if (trying && then) {
      const d = difference(s, now, then);
      const what = trying.t === 'walk' ? walkText(trying.who, trying.to) : trying.t === 'shoot' ? `SHOOT ${short(nameOf(s, trying.target))}, ${m ? odds(s, m, unit(s, trying.target)!) : 0}%, ${heardText(s, m)}` : trying.t === 'file' ? 'MOVE' : trying.t.toUpperCase();
      const lead = then.ifHit ? 'If it hits: ' : '';
      const does = trying.t === 'file' ? effect(s, trying.file, trying.to) : '';
      if (does) return `<i>MOVE</i>${esc(does)} ${d.map((x) => `<span class="${x.better ? 'is-change' : 'is-harm'}">${esc(x.text)}</span>`).join(' ')}`;
      return `<i>${esc(what)}</i>${d.length ? lead + d.map((x) => `<span class="${x.better ? 'is-change' : 'is-harm'}">${esc(x.text)}</span>`).join(' ') : `<span class="k-dim">${lead}No change to what they do next.</span>`}`;
    }
    if (verb === 'shoot') return '<i>SHOOT</i>Choose a suit. Click again to fire.';
    const t = doing(s, now);
    return `<i>IF YOU END NOW</i><span class="${now.threats.some((x) => x.victim && (x.takes.length || x.signs)) || Object.keys(now.choking).length ? 'is-harm' : ''}">${esc(t)}</span>`;
  }
  function walkText(who: string, to: Tile): string {
    const p = walks(who).path(to);
    const n = p ? p.length - (p[0] && sameTile(p[0], unit(fresh(), who)?.at ?? to) ? 1 : 0) : 0;
    return n ? `WALK, ${n} tile${n === 1 ? '' : 's'}` : 'WALK';
  }
  function doing(s: State, f: Forecast): string {
    const out: string[] = [];
    for (const u of s.units.filter((x) => x.kind === 'crew' || x.kind === 'survivor')) {
      const by = signedBy(f, u.id);
      const t = takings(f, u.id);
      for (const w of [...new Set(t.map((x) => x.by))]) out.push(`${short(nameOf(s, w))} takes ${t.filter((x) => x.by === w).map((x) => x.file.kind).join(', ')} from ${short(u.name)}.`);
      if (by) out.push(`${short(nameOf(s, by))} signs ${short(u.name)} in.`);
      const c = f.choking[u.id];
      if (c !== undefined) out.push(`${short(u.name)} has ${c} turn${c === 1 ? '' : 's'} of air.`);
    }
    if (out.length) return out.join(' ');
    const comes = f.threats.filter((t) => t.victim && !t.takes.length && !t.signs && t.path.length > 1);
    if (comes.length) return comes.map((t) => `${short(nameOf(s, t.by))} walks up to ${short(nameOf(s, t.victim))}.`).join(' ');
    const known = s.units.some((u) => u.kind === 'standing' && isVisible(u));
    return known ? 'No standing suit in sight reaches your people.' : 'No standing suit in sight.';
  }

  function draw(): void {
    dirty = false;
    const s = fresh();
    const m = me();
    const busy = host.busy();
    const [w, h] = [box.clientWidth, box.clientHeight];
    box.classList.toggle('is-short', h < 800);
    box.classList.toggle('is-narrow', w < 1360);
    const now = busy ? NOTHING : forecast(null);
    const then = trying && !busy ? forecast(trying) : null;
    const l: Look = { s, selected: host.selected(), verb, carry, now, then, bars };

    box.classList.toggle('is-theirs', theirs && busy);
    const g = goalOf(s);
    setHtml(goal, `<b>${esc(g.lead)}</b><span>${esc(g.rest)}</span>`);
    setHtml(top, topHtml(s, theirs && busy, w < (s.sunCycle && s.deck.windows.length ? 1720 : 1480)));
    const team = crew(s);
    const open: Density = h > 660 || team.length <= 3 ? team.length <= 3 && h >= 800 ? 'open' : 'tight' : 'tight';
    const danger = (u: Unit): boolean => [now, then].some((f) => !!f && (takings(f, u.id).length > 0 || !!signedBy(f, u.id) || f.choking[u.id] !== undefined)) || u.breath !== null || has(u.files, 'lock') || u.hold;
    // While a turn is played, or a file is in the hand, nothing closes and only the pointer opens.
    openNow = new Set(team.filter((u) => u.id === host.selected() || opened.has(u.id) || (busy || carry ? openNow.has(u.id) : danger(u))).map((u) => u.id));
    steady(people, team.map((u) => personHtml(l, u, openNow.has(u.id) ? open : 'strip', busy ? 'Not now.' : !has(u.files, 'light') ? 'No light in the suit.' : why({ t: 'lamp', who: u.id, on: !u.lamp }))).join(''));

    const reach = m ? near(s, m) : [];
    let shown = reach.slice(0, 4);
    const hot = over?.t === 'unit' ? over.id : aim;
    const extra = hot && !shown.some((n) => 'unit' in n.ref && n.ref.unit === hot) ? reach.find((n) => 'unit' in n.ref && n.ref.unit === hot) : undefined;
    if (extra) shown = [...shown.slice(0, 3), extra];
    const isHot = (n: Near) => !carry && (card === refKey(n.ref) || ('unit' in n.ref && n.ref.unit === hot) || (over?.t === 'door' && n.door === over.id));
    const hidden = reach.length - shown.length;
    steady(nearBox, shown.map((n) => nearHtml(l, m, n, n.door && m ? why({ t: 'door', who: m.id, door: n.door }) : null, isHot(n))).join('')
      + (s.cageSlots ? cageHtml(l) : '') + (hidden > 0 ? `<div class="dk-more">${hidden} more in reach. Point at it.</div>` : ''));
    // Only what fits: first the helmet picture goes, then the small print.
    if (!carry) {
      box.classList.remove('is-long', 'is-packed');
      const low = nearBox.offsetTop + nearBox.offsetHeight + 8;
      box.classList.toggle('is-long', low > h - 12 - 24 - (h < 800 ? 114 : 144));
      box.classList.toggle('is-packed', low > h - 44);
    }
    drawLinks(shown, isHot);
    openGap();

    const vs = verbStates();
    const ap = team.reduce((a, u) => a + u.ap, 0);
    setHtml(verbs, verbsHtml({ verb: carry ? 'file' : verb, verbs: vs, end: ap ? `${ap} action${ap === 1 ? '' : 's'} left` : 'all actions used', asking, theirs: theirs && busy, ready: !busy && ap === 0, busy: busy || s.phase !== 'ours', canEnd: why({ t: 'end' }) === null, undo: !!host.undo && !busy, helm: !busy && !s.order && (orderBy('dock').who !== null || orderBy('burn').who !== null), ride: s.order === 'dock' && why({ t: 'ride' }) === null, rideIn: s.order === 'dock' ? rideIn(s) : 0, hold: s.rules.hold }));
    setHtml(fore, foreHtml(s, now, then));
    trace.sync(s, sounds(s).map((x) => x.room));
    paper.setAttribute('aria-label', trace.text());
    drawHelmet(s, m);
    drawHelm();
    drawTags(s, now, shown);
    drawTip(l, m, shown);
    drawGhost();
    drawLog();
    tell(s, m, now, then);
  }

  /** Draws a column again without moving the folder that is under the pointer. */
  function steady(e: HTMLElement, html: string): void {
    const inside = at.x >= e.offsetLeft && at.x <= e.offsetLeft + e.offsetWidth;
    const f = inside ? document.elementFromPoint(at.x, at.y)?.closest<HTMLElement>('[data-folder]') : null;
    const key = f && e.contains(f) ? f.dataset.folder! : null;
    const was = key ? f!.getBoundingClientRect().top : 0;
    const by = Number(e.dataset.by ?? 0);
    let next = key ? by : 0;
    if (setHtml(e, html) && key) {
      const now = e.querySelector(`[data-folder="${CSS.escape(key)}"]`)?.getBoundingClientRect().top;
      if (now !== undefined) next = by + was - now;
    }
    if (next !== by) { e.dataset.by = String(next); e.style.transform = next ? `translateY(${next}px)` : ''; }
  }

  /** The rows make room for the file above them, and the one that has just been put down shows it. */
  function openGap(): void {
    const now = carry?.over ? `${carry.over}/${carry.index}` : null;
    if (now !== gapAt) {
      gapAt = now;
      const hole = now && !calm.matches ? box.querySelector<HTMLElement>(`[data-folder="${CSS.escape(carry!.over!)}"] .k-row.is-in`) : null;
      if (hole) {
        const strip = !!hole.closest('.is-strip');
        const from = strip ? `translateX(${-hole.offsetWidth}px)` : `translateY(${-hole.offsetHeight}px)`;
        for (let e = hole.nextElementSibling; e; e = e.nextElementSibling) e.animate([{ transform: from }, { transform: 'none' }], { duration: 110, easing: 'cubic-bezier(.2,.7,.2,1)' });
      }
    }
    if (landed !== null && host.busy()) {
      const e = box.querySelector<HTMLElement>(`[data-file="${landed}"]`);
      landed = null;
      if (e && !calm.matches) e.animate([{ background: 'rgba(216,218,211,.0)' }, { background: 'rgba(216,218,211,.34)', offset: 0.25 }, { background: 'rgba(216,218,211,0)' }], { duration: 420, easing: 'ease-out' });
    }
  }

  function drawHelmet(s: State, m: Unit | undefined): void {
    helmet.hidden = !m;
    if (!m) return;
    const lit = isLit(s, m);
    setHtml(helmetLine, `<b>${esc(short(m.name))}</b><span>${esc(roomName(s, roomIdAt(s, m.at)))}</span><span>${lit ? 'lit' : 'dark'}</span><span>${esc(breathText(s, m).text)}</span>`);
  }

  function drawLinks(shown: Near[], isHot: (n: Near) => boolean): void {
    lines.replaceChildren();
    const moving = (n: Near) => !!carry && (carry.over === refKey(n.ref) || carry.from === refKey(n.ref));
    const focus = document.activeElement?.closest<HTMLElement>('.dk-near [data-folder]')?.dataset.folder;
    lineFrom = shown.filter((n) => moving(n) || isHot(n) || (!carry && focus === refKey(n.ref))).map((n) => {
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
      dot.setAttribute('r', '2');
      if (moving(n)) path.setAttribute('class', 'is-moving');
      else if (isHot(n)) path.setAttribute('class', 'is-hot');
      lines.append(path, dot);
      return { near: n, path, dot };
    });
  }
  const objectOf = (s: State, n: Near): Pick => {
    if (n.door) return { t: 'door', id: n.door };
    if ('unit' in n.ref) return { t: 'unit', id: n.ref.unit };
    if (!('room' in n.ref)) return null;
    const id = n.ref.room;
    const tiles: Tile[] = [];
    s.deck.map.forEach((row, y) => [...row].forEach((_, x) => { if (roomIdAt(s, [x, y]) === id) tiles.push([x, y]); }));
    // The floor nearest to the middle of the room with nobody on it or beside it.
    const [cx, cy] = [tiles.reduce((a, t) => a + t[0], 0) / tiles.length, tiles.reduce((a, t) => a + t[1], 0) / tiles.length];
    const shown = s.units.filter(isVisible);
    const cost = (t: Tile): number => Math.hypot(t[0] - cx, t[1] - cy) + shown.reduce((a, u) => a + ([60, 12][distance(u.at, t)] ?? 0), 0);
    const best = tiles.map((t) => ({ t, c: cost(t) })).sort((a, b) => a.c - b.c)[0]?.t;
    return best ? { t: 'tile', at: best } : null;
  };
  function placeLinks(): void {
    const s = fresh();
    const o = box.getBoundingClientRect();
    for (const l of lineFrom) {
      const card = nearBox.querySelector<HTMLElement>(`[data-folder="${CSS.escape(refKey(l.near.ref))}"]`);
      const p = host.project(objectOf(s, l.near));
      const show = !!card && !!p && !p.behind;
      l.path.style.display = l.dot.style.display = show ? '' : 'none';
      if (!card || !p) continue;
      const r = card.getBoundingClientRect();
      const [x, y] = [r.left - o.left, r.top - o.top + 13.5];
      const [px, py] = [Math.min(p.x, x - 8), p.y];
      const bend = Math.max(px, x - 34);
      l.path.setAttribute('d', `M${x} ${y}H${bend}L${px} ${py}`);
      l.dot.setAttribute('cx', String(px));
      l.dot.setAttribute('cy', String(py));
    }
  }

  const tagOf = new Map<string, { e: HTMLElement; at: Pick }>();
  function drawTags(s: State, now: Forecast, shown: Near[]): void {
    const live = new Set<string>();
    const put = (id: string, at: Pick, text: string, name: string) => {
      live.add(id);
      let t = tagOf.get(id);
      if (!t) tagOf.set(id, t = { e: el('div', 'dk-tag', tags), at });
      t.at = at;
      t.e.className = cls('dk-tag', name);
      if (t.e.textContent !== text) t.e.textContent = text;
    };
    for (const u of s.units) {
      if (!isVisible(u)) continue;
      const threat = now.threats.find((t) => t.by === u.id && t.victim && (t.takes.length || t.signs));
      const text = u.kind === 'crew' ? short(u.name) : u.kind === 'standing' ? `${short(u.name)}, ${suitKind(u)}${threat?.victim ? `, reaches ${short(nameOf(s, threat.victim))}` : ''}` : `${short(u.name)}, ${suitKind(u)}`;
      put(u.id, { t: 'unit', id: u.id }, text, cls(u.id === host.selected() && 'is-picked', threat && 'is-harm', shown.some((n) => 'unit' in n.ref && n.ref.unit === u.id) && 'is-near', card === `unit:${u.id}` && 'is-hot'));
    }
    for (const n of shown) if ('room' in n.ref && n.how !== 'camera') put(`room:${n.ref.room}`, objectOf(s, n), roomName(s, n.ref.room), cls('is-room', card === refKey(n.ref) && 'is-hot'));
    const g = goalOf(s);
    if (g.at && g.mark && !host.busy()) put('goal', g.at, g.mark, 'is-goal');
    for (const x of s.lost) if (!unit(s, x.unit)?.inSight) put(`lost:${x.unit}`, { t: 'tile', at: x.at }, `${short(nameOf(s, x.unit))}, seen turn ${x.turn}`, 'is-lost');
    for (const [id, t] of tagOf) if (!live.has(id)) { t.e.remove(); tagOf.delete(id); }
  }
  /** Where a tile off the screen would be, from the ground around the selected person. */
  function guess(of: Pick): { x: number; y: number; behind: boolean } | null {
    const s = fresh(), m = me();
    const to = of?.t === 'helm' ? s.deck.helm : of?.t === 'tile' ? of.at : null;
    if (!m || !to) return null;
    const [x, y] = m.at, spot = (at: Tile) => host.project({ t: 'tile', at });
    const [o, a, b, c, d] = [spot(m.at), spot([x + 1, y]), spot([x - 1, y]), spot([x, y + 1]), spot([x, y - 1])];
    if (!o) return null;
    const ex = a ? [a.x - o.x, a.y - o.y] : b ? [o.x - b.x, o.y - b.y] : [0, 0], ey = c ? [c.x - o.x, c.y - o.y] : d ? [o.x - d.x, o.y - d.y] : [0, 0];
    const [dx, dy] = [to[0] - x, to[1] - y];
    return { x: o.x + dx * ex[0]! + dy * ey[0]!, y: o.y + dx * ex[1]! + dy * ey[1]!, behind: false };
  }
  function placeTags(): void {
    const colR = nearBox.offsetLeft;
    const colL = people.offsetLeft + people.offsetWidth;
    const set: { x: number; y: number; w: number }[] = [];
    const [loX, hiX, loY, hiY] = [colL + 8, colR - 26, 128, foot.offsetTop - 44];
    const list = [...tagOf.entries()].map(([id, t]) => {
      const p = host.project(t.at) ?? (id === 'goal' ? guess(t.at) : null);
      if (id !== 'goal') return { t, p };
      // Where to go is always on the screen: at the edge, with a mark for the side, when the place itself is not.
      const away = !p || p.behind || p.x < loX || p.x > hiX || p.y < loY || p.y > hiY;
      t.e.classList.toggle('is-left', away && !!p && p.x < (loX + hiX) / 2);
      t.e.classList.toggle('is-right', away && (!p || p.x >= (loX + hiX) / 2));
      return { t, p: p && away ? { behind: false, x: Math.max(loX, Math.min(hiX, p.x)), y: Math.max(loY, Math.min(hiY, p.y)) } : p };
    }).sort((a, b) => (b.p?.y ?? 0) - (a.p?.y ?? 0));
    for (const { t, p } of list) {
      const show = !!p && !p.behind && p.x > colL && p.x < colR && p.y > 40 && p.y < box.clientHeight;
      t.e.style.visibility = show ? '' : 'hidden';
      if (!p || !show) continue;
      const w = t.e.offsetWidth;
      const x = Math.round(Math.min(colR - w - 4, Math.max(colL + 4, p.x - w / 2)));
      let y = Math.round(p.y - 22);
      for (let i = 0; i < set.length; i++) {
        const o = set[i]!;
        if (x < o.x + o.w + 3 && x + w + 3 > o.x && Math.abs(y - o.y) < 18) { y = o.y - 18; i = -1; }
      }
      set.push({ x, y, w });
      t.e.style.transform = `translate(${x}px, ${y}px)`;
    }
  }

  /** The card at the right says it all already when the suit is in reach. */
  function drawTip(l: Look, m: Unit | undefined, shown: Near[]): void {
    const id = !carry && over?.t === 'unit' ? over.id : null;
    const u = shown.some((n) => 'unit' in n.ref && n.ref.unit === id) ? undefined : unit(l.s, id);
    tip.hidden = !u || u.kind === 'crew';
    if (!u || tip.hidden) return;
    setHtml(tip, tipHtml(l, u, m, u.kind === 'standing' ? shotWhy(u) : null));
    const p = host.project(over) ?? at;
    const left = p.x + 46 + 232 > nearBox.offsetLeft ? p.x - 46 - 232 : p.x + 46;
    tip.style.left = `${Math.max(people.offsetLeft + people.offsetWidth + 8, left)}px`;
    tip.style.top = `${Math.max(44, Math.min(p.y - 10, box.clientHeight - tip.offsetHeight - 140))}px`;
  }

  let told = '';
  /** Tell the picture what is being pointed at. */
  function tell(s: State, m: Unit | undefined, now: Forecast, then: Forecast | null): void {
    const free = ours();
    const w = free && m && verb === 'walk' && !carry ? walks(m.id) : null;
    const goal = trying?.t === 'walk' ? trying.to : null;
    const to: FolderRef | null = carry ? (carry.over ? keyRef(carry.over) : null) : over?.t === 'unit' && over.id !== m?.id ? { unit: over.id } : null;
    const target = trying?.t === 'shoot' ? unit(s, trying.target) : undefined;
    const k = JSON.stringify([m?.id, verb, goal, over, to, target?.id, actionKey(trying), free, s.turn, s.rolls]) + (s === toldState ? '' : '!');
    if (k === told) return;
    told = k;
    toldState = s;
    const h: Partial<Hover> = {
      who: m?.id ?? null,
      walk: w && w.tiles.length ? { tiles: w.tiles, path: goal ? w.path(goal) : null } : null,
      over,
      link: to && m ? { from: trying && 'who' in trying ? trying.who : m.id, to } : null,
      aim: target && m ? { from: m.id, to: target.id, odds: odds(s, m, target) ?? 0 } : null,
      forecast: free ? then ?? now : null,
    };
    host.hover(h);
  }
  let still = 0;
  let ended = 0;
  let toldState: State | null = null;

  /** Two or three words in the middle: whose turn it is, or what has been ordered. */
  function announce(text: string, more = '', hold = 1500): void {
    clearTimeout(bannerOff);
    banner.innerHTML = `<b>${esc(text)}</b>${more ? `<span>${esc(more)}</span>` : ''}`;
    banner.classList.add('is-on');
    if (hold) bannerOff = window.setTimeout(() => banner.classList.remove('is-on'), hold);
  }

  const wake = window.setInterval(() => { for (const l of said) l.age += 0.5; if (said.some((l) => l.age > LOG_SECONDS)) { said = said.filter((l) => l.age <= LOG_SECONDS); drawLog(); } }, 500);

  return {
    sync(): void {
      const s = fresh();
      if (carry && !findFile(s, carry.file.id)) letGo();
      if (s.phase === 'over') { openHelm(false); if (!over_ && s.result) { over_ = true; const x = overText(s, s.result); announce(x.lead, x.rest, 0); box.classList.add('is-over'); } }
      redraw();
    },
    event(e: Event): void {
      const line = eventLine(fresh(), e);
      follow(e);
      const s = fresh();
      if (line) { say(line.text, line.harm ?? false); }
      if (e.t === 'hear') trace.hear([e.room], 0.62);
      if (e.t === 'shot') {
        const from = unit(s, e.who);
        if (from) trace.hear(zoneOf(s, from), 1, 'shot');
      }
      if (e.t === 'turn' && e.whose === 'theirs') trace.clear();
      if (e.t === 'turn') { theirs = e.whose === 'theirs'; asking = false; armed = null; verb = 'walk'; aim = null; if (!over_) announce(theirs ? 'THEIR TURN' : 'YOUR TURN', theirs ? '' : `${e.clock} left`, theirs ? 1100 : 1400); }
      if (e.t === 'order') announce(e.order === 'burn' ? 'BURN' : 'DOCK', e.order === 'burn' ? `${s.rules.burnTurns} turns to reach the airlock` : 'Everything aboard comes home', 2600);
      if (e.t === 'over') { over_ = true; const x = overText(s, e.result); announce(x.lead, x.rest, 0); box.classList.add('is-over'); }
      redraw();
    },
    prompt(text: string | null): void { setHtml(prompt, text ? `<span>${esc(text)}</span>` : ''); },
    update(dt: number): void {
      // The camera moves under a resting pointer: what it points at changes with it.
      still += dt;
      if (still > 0.12 && !onPane && !press && !host.busy() && at.x) {
        still = 0;
        if (JSON.stringify(pickAt(at.x, at.y)) !== JSON.stringify(over)) hoverStage();
      }
      if (dirty) draw();
      placeLinks();
      placeTags();
      trace.update(dt);
    },
    dispose(): void {
      clearInterval(wake);
      clearTimeout(bannerOff);
      clearTimeout(rest);
      removeEventListener('pointermove', onMove);
      removeEventListener('pointerup', onUp);
      removeEventListener('pointercancel', onLost);
      removeEventListener('keydown', onKey);
      removeEventListener('keyup', onKeyUp);
      removeEventListener('resize', redraw);
      box.remove();
    },
  };
}
