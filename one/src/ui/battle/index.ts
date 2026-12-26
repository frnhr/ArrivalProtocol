import '@fontsource/jetbrains-mono/latin-500.css';
import '@fontsource/jetbrains-mono/latin-700.css';
import '@fontsource/chakra-petch/latin-700.css';
import '../tokens.css';
import './battle.css';
import type { BattleUi, Frame, Hand, Hint, Stage, UiHit } from '../../game/contracts';
import { BEAT, FILES, HULLS, WEAPONS } from '../../sim/files';
import { preview, type Preview } from '../../sim/preview';
import { arrowIndex, bodyById, check, closed, digBeats, findFile, flareVictims, isShip, isWhite, transferBeats } from '../../sim/step';
import type { Action, Body, Event, FileInst, State } from '../../sim/types';
import { icon } from '../icons';
import { Bars } from './bars';
import { div, kick, setAttr, svg } from './dom';
import { Effects } from './effects';
import { Cargo, Demo, HandView, WHY, type ArrowHint } from './hand';
import { follow, layout, type Box, type Circle } from './layout';
import { Terminal } from './terminal';
import type { Outlook } from './tile';
import { TipView, type Tip } from './tip';
import { Voice } from './voice';
import { FolderWindow, formOf, type Form, type View } from './window';

export { completeCommand, parseCommand } from './commands';

/** What the game loop gets beyond the shared contract: the bars' values, the buttons, the hint. */
export interface BattleHud extends BattleUi {
  onJump: (() => void) | null;
  onPause: (() => void) | null;
  onMute: (() => void) | null;
  onCommand: ((a: Action) => void) | null;
  /** How far 2.0 is installed, 0..100. */
  setInstall(pct: number): void;
  setMuted(on: boolean): void;
  setReducedMotion(on: boolean): void;
  /** Everybody already safe or not on this field: the counter shows them together with the people here. */
  setPeople(elsewhere: number): void;
  /** The order that waits for the running one to end; null when none does. */
  setQueued(a: Action | null): void;
  /** The pointer rests on the clock: show what letting time run would do. */
  onPeek: ((on: boolean) => void) | null;
  /** 2.0 says something: for its sound. */
  onNote: (() => void) | null;
  /** Show, on a loop, a ghost hand doing one thing. Any real move ends it. */
  demo(hint: Hint): void;
  stopDemo(): void;
  /** The player has dragged an arrow once: the hint about it is over. Lasts for this visit; whoever keeps progress may set it. */
  aimed: boolean;
  dispose(): void;
}

const EDGE = 16, EDGE_COMPACT = 6;
/** Seconds between two looks for better window spots while things move. */
const RELAYOUT = 0.14;
/** Below this there is no room to spell everything out: phones on their side, small windows. */
const COMPACT = { width: 1000, height: 620 };
/** What a window costs that hides a thing: your own ship first of all. A rock with a file in it is loot, or a bomb. */
const WEIGHT = { you: 3, ship: 1, freed: 0.8, loot: 1, empty: 0.3 };
/** Beats before a wave from which the windows make room: that is when the stage marks the spots. */
const WAVE_AHEAD = 4;
/** Seconds of looking at a ship that aims at you, until the ghost hand turns its arrow on another one. */
const ARROW_AFTER = 14;
/** A flare is worth marking on the tiles for this many beats. */
const SUN_AHEAD = 3;
/** After a drop the pointer still rests where it let go. Nobody asked about that file: it must move first. */
const QUIET_PX = 12;
const NOWHERE = { x: -1, y: -1 };
const POINTING = ['pointermove', 'pointerdown'] as const;
const NOTHING: ReadonlyMap<number, number> = new Map();
const NOBODY: ReadonlySet<number> = new Set();

interface Tether { group: SVGGElement; path: SVGPathElement; end: SVGRectElement; x0: number; y0: number; x2: number; y2: number }

export function createBattleUi(host: HTMLElement, stage: Stage): BattleHud {
  const root = div('bt', host);
  root.hidden = true;
  const wires = svg('svg', root, 'bt-wires');
  const windowLayer = div('bt-windows', root);
  const cargo = new Cargo(root);
  const view: View = { width: 0, height: 0, compact: false, first: false };
  const next = div('bt-next', root);
  const terminal = new Terminal(root);
  const bars = new Bars(root, view, terminal.zone);
  const tips = new TipView(root);
  const effects = new Effects(root);
  const voice = new Voice(root);
  const demo = new Demo(root);
  const handView = new HandView(root);

  const windows = new Map<number, FolderWindow>();
  const tethers = new Map<number, Tether>();
  /** Last place each body was seen, so a word can still be said over a ship that just blew up. */
  const lastSeen = new Map<number, Circle>();
  const entering = new Map<number, string>();            // file id -> how its tile arrives
  const deaths = new Map<number, 'shatter' | 'fall'>();
  const floating: FolderWindow[] = [];                   // every window but yours, in a stable order
  const hulls: Circle[] = [], heads: (Circle & { body: number })[] = [];
  const bounds: Box = { x: 0, y: 0, w: 0, h: 0 };
  const dock: Box = { x: 0, y: 0, w: 0, h: 0 }, footer: Box = { x: 0, y: 0, w: 0, h: 0 }, clockBox: Box = { x: 0, y: 0, w: 0, h: 0 };
  const wire: Box = { x: 0, y: 0, w: 0, h: 0 };          // your own tether, corner to corner
  const topMiddle: Box = { x: 0, y: 0, w: 0, h: 0 };
  const keepOut = [dock, footer, clockBox, topMiddle];
  const look: Outlook = { held: null, spend: 0, dig: 0, burns: NOTHING, takes: NOTHING, scoops: NOTHING, rmTarget: null, hover: null, sun: 0, sunlit: NOBODY, digBody: null, digPast: 0 };

  let current: State | null = null;
  let seen: { state: State | null; tick: number; act: unknown; preview: unknown; hand: string; hover: string } =
    { state: null, tick: -1, act: null, preview: null, hand: '', hover: '' };
  let sinceLayout = 0, layoutDue = true, clock = 0;
  let hovered: unknown = null, hoverFor = 0;
  let queued: Action | null = null, queuedIcon: string | null = null;
  /** A newcomer's first real move: from then on the SPACE key is shown. */
  let moved = true;
  /** The pointer has moved since the battle opened. Until then the place the game reports for it is only a guess. */
  let pointed = false;
  let stillFor = 0, offered = false;                     // seconds without a move; and that this battle had its hint about arrows
  const letGo = { x: 0, y: 0, still: false };            // where the hand was last emptied, and that it has not moved since
  let handWas: Hand['kind'] = 'none';
  let overWindow: FolderWindow | null = null;            // the window the held file would go into

  // ------------------------------------------------------------ keeping windows and bodies in step

  function measure(): void {
    const { compact, height } = view;
    view.width = host.clientWidth; view.height = host.clientHeight;
    view.compact = view.width < COMPACT.width || view.height < COMPACT.height;
    root.classList.toggle('compact', view.compact);
    setAttr(wires, 'viewBox', `0 0 ${view.width} ${view.height}`);
    // Rows are cut to the height of a small screen, so there every window is made again.
    if (view.compact !== compact || (compact && view.height !== height)) for (const w of [...windows.values()]) closeWindow(w, null);
    const { width: W, height: H } = view;
    if (view.compact) {
      Object.assign(bounds, { x: 4, y: 46, w: W - 8, h: H - 46 - 6 });
      Object.assign(footer, { x: 0, y: H, w: 0, h: 0 });
      Object.assign(clockBox, { x: W - 78, y: H - 76, w: 78, h: 76 });
      Object.assign(topMiddle, { x: W / 2 - 130, y: 0, w: 260, h: 50 });
    } else {
      Object.assign(bounds, { x: 10, y: 62, w: W - 20, h: H - 62 - 12 });
      Object.assign(footer, { x: 240, y: H - 62, w: 380, h: 62 });
      Object.assign(clockBox, { x: W - 200, y: H - 96, w: 200, h: 96 });
      Object.assign(topMiddle, { x: W / 2 - 230, y: 0, w: 460, h: 74 });
    }
    bars.resized();
    // The windows' places follow from the screen, so nothing seen before counts any more.
    seen.state = null;
    layoutDue = true;
  }

  function openWindow(b: Body, form: Form): FolderWindow {
    const w = new FolderWindow(b.id, form, view, windowLayer);
    windows.set(b.id, w);
    if (!w.mine) floating.push(w);
    const g = svg('g', wires, 'bt-tether');
    const path = svg('path', g), end = svg('rect', g);
    end.setAttribute('width', '7'); end.setAttribute('height', '7');
    tethers.set(b.id, { group: g, path, end, x0: NaN, y0: 0, x2: 0, y2: 0 });
    layoutDue = true;
    return w;
  }

  function closeWindow(w: FolderWindow, how: 'shatter' | 'fall' | null): void {
    windows.delete(w.id);
    const at = floating.indexOf(w);
    if (at >= 0) floating.splice(at, 1);
    tethers.get(w.id)?.group.remove();
    tethers.delete(w.id);
    layoutDue = true;
    if (!how) { w.el.remove(); return; }
    w.el.classList.add(how === 'fall' ? 'gone-fall' : 'gone-shatter');
    setTimeout(() => w.el.remove(), 520);
  }

  function readHand(f: Frame): void {
    const p = f.preview?.ok ? f.preview : null, s = f.state;
    look.held = f.hand.kind === 'file' ? f.hand.file : null;
    look.spend = p ? p.beats : 0;
    look.dig = p ? p.dig : 0;
    look.burns = p ? p.burns : NOTHING;
    look.takes = p ? p.takes : NOTHING;
    look.scoops = p ? p.scoops : NOTHING;
    look.rmTarget = p?.action.type === 'rm' ? p.action.file : null;
    look.hover = f.hoverFile;
    // Every file on top of the one you want costs a beat: show which.
    const file = f.hand.kind === 'file' ? f.hand.file : f.hand.kind === 'none' && !s.act ? f.hoverFile : null;
    const wanted = file === null ? null : findFile(s, file);
    const from = f.hand.kind === 'arrow' ? bodyById(s, f.hand.body) : wanted?.body;
    look.digBody = from && !closed(from) ? from.id : null;
    look.digPast = from ? digBeats(s, from, wanted ? wanted.index : Math.max(0, arrowIndex(from))) : 0;
    // Who stands in the light. A preview that reaches the flare knows better: it has moved the ships already.
    const flareIn = s.flare ? s.flare.next - s.tick : Infinity;
    look.sun = flareIn <= SUN_AHEAD * BEAT && !(p && p.horizon >= flareIn) ? Math.max(1, Math.ceil(flareIn / BEAT)) : 0;
    look.sunlit = look.sun > 0 ? new Set(flareVictims(s).map((b) => b.id)) : NOBODY;
  }

  /** The window that is drawn large: the one under the pointer. A hull opens its window too, but not under a hand full of file. */
  function openFor(f: Frame): number | null {
    const busy = f.hand.kind !== 'none';
    return busy ? windowAt(f.pointer.x, f.pointer.y)?.id ?? (view.compact ? null : f.hoverBody) : f.hoverBody;
  }

  function sync(f: Frame, openId: number | null): void {
    const s = f.state;
    readHand(f);
    for (const w of windows.values()) {
      const b = bodyById(s, w.id);
      if (!b) { closeWindow(w, deaths.get(w.id) ?? null); continue; }
      // Hopping ships: the new body's window becomes your folder and flies to its corner. A ship without a crew folds up.
      const form = formOf(s, b, view);
      if (w.form !== form) {
        const { sx, sy } = w;
        closeWindow(w, null);
        const fresh = openWindow(b, form);
        fresh.sx = sx; fresh.sy = sy;
      }
    }
    for (const b of s.bodies) {
      const w = windows.get(b.id) ?? openWindow(b, formOf(s, b, view)), before = w.h;
      w.sync(s, b, look, entering, f.preview?.ok ? f.preview.deaths.get(b.id) : undefined);
      w.setOpen(openId === b.id);
      w.el.classList.toggle('hovered', openId === b.id);
      if (w.h !== before) layoutDue = true;
    }
    entering.clear();
    deaths.clear();
    const me = windows.get(s.youBody);
    if (me) {
      const edge = view.compact ? EDGE_COMPACT : EDGE;
      me.x = edge; me.y = view.height - edge - me.h;
      dock.x = 0; dock.y = me.y - (view.compact ? 4 : 20); dock.w = edge + me.w + 10; dock.h = view.height;
      const landing = f.preview?.ok ? f.preview.events.find((e) => e.event.k === 'trace') : undefined;
      me.setGhost(landing ? Math.ceil(landing.at / BEAT) : 0);
    }
    root.classList.toggle('opened', openId !== null && (windows.get(openId)?.open ?? false));
    showTargets(f);
  }

  /** Lift what the hand could do, dim what it could not, and draw the line where the file would go in. */
  function showTargets(f: Frame): void {
    const s = f.state, { hand, preview } = f;
    const choosing = (hand.kind === 'file' || hand.kind === 'arrow') && !s.act;
    root.classList.toggle('holding', choosing);
    const a = preview?.action ?? null;
    const over = !a ? null : a.type === 'move' ? a.to : a.type === 'aim' ? a.target : a.type === 'sleep' ? a.body
      : a.type === 'rm' ? findFile(s, a.file)?.body.id ?? null : null;
    root.classList.toggle('aimed', choosing && over !== null && Boolean(preview?.ok));
    overWindow = choosing && over !== null && preview?.ok ? windows.get(over) ?? null : null;
    for (const w of windows.values()) {
      const b = bodyById(s, w.id)!;
      const legal = choosing && accepts(s, hand, b);
      w.el.classList.toggle('legal', legal);
      // What it would cost you is part of the choice: a window with a forecast on it never steps back.
      w.el.classList.toggle('illegal', choosing && !legal && !w.fated);
      w.el.classList.toggle('source', choosing && (hand.kind === 'arrow' ? hand.body === w.id : look.held !== null && w.tiles.has(look.held)));
      w.el.classList.toggle('over', choosing && over === w.id && Boolean(preview?.ok));
      w.el.classList.toggle('refuses', choosing && over === w.id && !preview?.ok && preview?.why !== 'same-place');
      const order = a?.type === 'move' && a.to === w.id && preview?.ok ? a : s.act?.action.type === 'move' && s.act.action.to === w.id ? s.act.action
        : queued?.type === 'move' && queued.to === w.id ? queued : null;
      const row = order ? landingRow(b, order) : -1;
      w.setInsert(row);
      w.el.classList.toggle('waiting', !choosing && row >= 0 && order !== queued);
      w.el.classList.toggle('next', row >= 0 && order === queued);
    }
  }

  /** The index of a move is the place after the file has left its old one. */
  function landingRow(b: Body, a: { file: number; index: number }): number {
    const src = b.files.findIndex((q) => q.id === a.file), at = Math.min(a.index, b.files.length);
    return isWhite(b) ? 0 : src >= 0 && at > src ? at + 1 : at;
  }

  function accepts(s: State, hand: Hand, b: Body): boolean {
    if (hand.kind === 'arrow') return check(s, { type: 'aim', body: hand.body, target: b.id }).ok;
    if (hand.kind !== 'file') return false;
    const src = findFile(s, hand.file);
    if (!src) return false;
    if (src.body.id === b.id) return check(s, { type: 'move', file: hand.file, to: b.id, index: src.index === 0 ? 1 : 0 }).ok;
    if (src.file.kind === 'sleep' && check(s, { type: 'sleep', exe: hand.file, body: b.id }).ok) return true;
    if (src.file.kind === 'rm' && b.files.some((v) => check(s, { type: 'rm', exe: hand.file, file: v.id }).ok)) return true;
    return check(s, { type: 'move', file: hand.file, to: b.id, index: 0 }).ok;
  }

  // ------------------------------------------------------------ where things are

  function locate(s: State): void {
    hulls.length = 0;
    heads.length = 0;
    for (const b of s.bodies) {
      const w = windows.get(b.id)!, spot = stage.bodySpot(b.id);
      w.visible = spot !== null && spot.visible;
      w.el.hidden = !w.visible && !w.mine;
      if (!spot) continue;
      w.ax = spot.x; w.ay = spot.y; w.ar = spot.r;
      let c = lastSeen.get(b.id);
      if (!c) { c = { x: 0, y: 0, r: 0, weight: 1 }; lastSeen.set(b.id, c); }
      c.x = spot.x; c.y = spot.y; c.r = spot.r;
      c.weight = b.id === s.youBody ? WEIGHT.you : isWhite(b) ? WEIGHT.ship : b.freed ? WEIGHT.freed : b.files.length ? WEIGHT.loot : WEIGHT.empty;
      hulls.push(c);
      const head = stage.arrowSpot(b.id);
      if (head?.visible) heads.push({ x: head.x, y: head.y, r: head.r, weight: b.id === s.youBody ? 2 : 1, body: b.id });
    }
    for (const wave of s.waves) {
      if (wave.at - s.tick > WAVE_AHEAD * BEAT) continue;
      for (const seed of wave.bodies) {
        const { r } = HULLS[seed.hull], p = stage.toScreen(seed.x, seed.z), rim = stage.toScreen(seed.x + r, seed.z);
        hulls.push({ x: p.x, y: p.y, r: rim.x - p.x, weight: WEIGHT.loot });
      }
    }
  }

  /** Where its machines stand. Asked only when the windows look for new places: it costs more than the rest together. */
  function findParts(s: State): void {
    for (const w of floating) {
      const spots: { x: number; y: number }[] = [];
      for (const f of bodyById(s, w.id)?.files ?? []) {
        const at = stage.fileSpot(f.id);
        if (at?.visible) spots.push(at);
      }
      w.parts = spots;
    }
  }

  function moveWindows(dt: number): void {
    sinceLayout += dt;
    const deep = (view.compact ? 46 : 62) + bars.gate.depth;
    if (topMiddle.h !== deep + 12) { topMiddle.h = deep + 12; layoutDue = true; }
    if (layoutDue || sinceLayout > RELAYOUT) {
      const me = current && windows.get(current.youBody);
      if (me) { wire.x = me.x + me.w; wire.y = me.y; wire.w = me.ax - wire.x; wire.h = me.ay - wire.y; }
      if (current) findParts(current);
      layout(floating, hulls, heads, keepOut, bounds, me ? wire : null);
      sinceLayout = 0;
      layoutDue = false;
    } else follow(floating, bounds);
    const k = 1 - Math.exp(-dt * 13);
    for (const w of windows.values()) {
      if (Number.isNaN(w.sx)) { w.sx = w.x; w.sy = w.y; }
      const dx = w.x - w.sx, dy = w.y - w.sy;
      if (Math.abs(dx) + Math.abs(dy) < 0.6) { w.sx = w.x; w.sy = w.y; } else { w.sx += dx * k; w.sy += dy * k; }
      const place = `translate(${Math.round(w.sx)}px, ${Math.round(w.sy)}px)`;
      if (w.el.style.transform !== place) w.el.style.transform = place;
      w.settle();
      drawTether(w);
    }
  }

  /** From the top corner of the pocket, a short step out, then straight to the rim of the hull. */
  function drawTether(w: FolderWindow): void {
    const t = tethers.get(w.id)!, { left, top, wide, tall } = w;
    const inside = w.ax > left - 8 && w.ax < left + wide + 8;
    const x0 = inside ? left + wide / 2 : w.ax > left + wide ? left + wide : left;
    const y0 = inside ? (w.ay > top ? top + tall : top) : top + (w.folded ? tall / 2 : w.mine && !view.compact ? 26 : 21);
    const x1 = inside ? x0 : x0 + (w.ax > x0 ? 12 : -12);
    const y1 = inside ? y0 + (w.ay > y0 ? 8 : -8) : y0;
    const dx = w.ax - x1, dy = w.ay - y1, d = Math.hypot(dx, dy) || 1;
    const reach = Math.max(0, d - w.ar * 0.82);
    const x2 = x1 + (dx / d) * reach, y2 = y1 + (dy / d) * reach;
    if (t.group.dataset['theme'] !== w.theme) t.group.dataset['theme'] = w.theme ?? 'plain';
    setAttr(t.group, 'visibility', w.visible ? 'visible' : 'hidden');
    if (Math.abs(x0 - t.x0) + Math.abs(y0 - t.y0) + Math.abs(x2 - t.x2) + Math.abs(y2 - t.y2) < 0.4) return;   // not NaN: drawn before
    t.x0 = x0; t.y0 = y0; t.x2 = x2; t.y2 = y2;
    t.path.setAttribute('d', `M${x0.toFixed(0)} ${y0.toFixed(0)}L${x1.toFixed(0)} ${y1.toFixed(0)}L${x2.toFixed(1)} ${y2.toFixed(1)}`);
    t.end.setAttribute('x', (x2 - 3.5).toFixed(1));
    t.end.setAttribute('y', (y2 - 3.5).toFixed(1));
  }

  const target: Box = { x: 0, y: 0, w: 0, h: 0 };
  /** Where an order takes its file, on screen. */
  function destination(s: State, a: Action | null): Box {
    if (a?.type === 'move') {
      const w = windows.get(a.to), b = bodyById(s, a.to);
      if (w && b) return w.rowBox(isWhite(b) ? 0 : Math.min(a.index, b.files.length));
    } else if (a?.type === 'rm') {
      const v = findFile(s, a.file), w = v && windows.get(v.body.id);
      if (v && w) return w.rowBox(v.index);
    } else if (a?.type === 'sleep' || a?.type === 'aim') {
      const c = lastSeen.get(a.type === 'aim' ? a.target : a.body);
      if (c) { target.x = c.x - 60; target.y = c.y - 14; }
    } else if (a?.type === 'drop' || a?.type === 'fly') {
      const p = stage.toScreen(a.x, a.z);
      target.x = p.x - 14; target.y = p.y - 14;
    }
    return target;
  }

  // ------------------------------------------------------------ events

  const skinOf = (w: FolderWindow): string => (w.mine ? 'mine' : w.folded && !w.open ? w.form : '');

  function burnTile(body: number, file: number, how: 'burn' | 'eat'): void {
    const w = windows.get(body), t = w?.detach(file);
    if (!w || !t) return;
    effects[how](t.el, t.box, w.theme ?? 'plain', skinOf(w));
  }

  /** Bodies that die in the list of events being played: nobody is saved from a ship that is gone in the same breath. */
  const doomed = new Set<number>();

  function onEvents(list: Event[], s: State): void {
    let lost = 0;
    for (const e of list) if (e.k === 'lost') { lost += e.crew; doomed.add(e.body); }
    for (const e of list) onEvent(e, s);
    doomed.clear();
    if (lost > 0) voice.lost(lost);
  }

  function onEvent(e: Event, s: State): void {
    switch (e.k) {
      case 'lift': {
        const w = windows.get(e.from), t = w?.detach(e.file);
        const file = s.act?.lifted ?? null;
        if (file && t) cargo.lift(file, t.box, s.act!.left);
        break;
      }
      case 'mount': cargo.hide(); entering.set(e.file, 'mounted'); windows.get(e.to)?.kick('thunk'); break;
      case 'refused': cargo.hide(); windows.get(e.to)?.kick('shake'); break;
      case 'forged': entering.set(e.file, 'forged'); break;
      case 'steal': {
        const from = windows.get(e.from), to = windows.get(e.to), t = from?.detach(e.file);
        if (from && to && t) effects.fly(t.el, t.box, to.rowBox(0), from.theme ?? 'plain', skinOf(from));
        entering.set(e.file, 'stolen');
        break;
      }
      case 'burn': burnTile(e.body, e.file, 'burn'); break;
      case 'eaten': burnTile(e.body, e.file, 'eat'); break;
      case 'hit': windows.get(e.body)?.kick(e.body === s.youBody ? 'quake' : 'shake'); break;
      case 'pop': windows.get(e.body)?.kick('popped'); break;
      case 'freed': {
        windows.get(e.body)?.kick('wiped');
        const c = lastSeen.get(e.body);
        if (c && e.crew > 0 && !doomed.has(e.body)) effects.people(c.x, c.y + c.r + 34, e.crew);   // below: a combo's name goes above
        break;
      }
      case 'infected': windows.get(e.body)?.kick('infected'); break;
      case 'trace': {
        const me = bodyById(s, e.body);
        if (me?.files[0]) entering.set(me.files[0].id, 'slammed');
        windows.get(e.body)?.kick('quake');
        voice.say('trace');
        break;
      }
      case 'lost': {
        const p = stage.toScreen(e.x, e.z);
        effects.lost(p.x, p.y, e.crew);
        bars.people.mourn();
        break;
      }
      case 'shatter': deaths.set(e.body, 'shatter'); break;
      case 'fall': deaths.set(e.body, 'fall'); break;
      case 'combo': {
        const c = lastSeen.get(e.body);
        effects.combo(e.id, c ? c.x : view.width / 2, c ? c.y - c.r - 34 : view.height / 2, clock, view.width, view.height);
        voice.say(e.id);
        break;
      }
      default: break;                                    // the rest is the stage's to show
    }
  }

  // ------------------------------------------------------------ hints

  /** What a file is, where it is: the same update is a pilot, a parasite or scrap. */
  function fileTip(s: State, file: FileInst, body: Body): Tip {
    const def = FILES[file.kind];
    let text = def.blurb;
    if (file.kind === 'update') {
      if (body.hull === 'loose') text = `Harmless out here. Falls in ${Math.ceil((body.ttl ?? 0) / BEAT)} beats.`;
      else if (body.id === s.youBody) text = 'Eats the file under it. Throw it out.';
    } else if (file.kind === 'bomb' && file.t > 0 && isWhite(body)) text = `In their ship. Blows in ${Math.ceil(file.t / BEAT)}. Two hits near.`;
    const tip: Tip = { title: def.name, text };
    if (file.kind === 'undo' && body.id === s.youBody) tip.key = 'U';
    const index = body.files.indexOf(file), dig = digBeats(s, body, index);
    if (dig > 0 && !closed(body)) tip.more = `${transferBeats(body, index)} + ${dig} beats: ${dig} on top.`;
    return tip;
  }

  function arrowTip(s: State, b: Body): Tip {
    const does = b.files.some((q) => WEAPONS.has(q.kind)) ? 'fires' : b.files.some((q) => q.kind === 'engine') ? 'flies' : 'passes hits on';
    return b.id === s.youBody ? { title: 'YOUR ARROW', text: `Where your ship ${does}. Drag it to aim.` }
      : { title: `${b.name}'S ARROW`, text: `Where it ${does}. Drag it to another ship.` };
  }

  function fallTip(s: State, b: Body): Tip {
    // In a low orbit an engine is all it takes. Everything else that falls has its time, and nothing changes that.
    const cure = s.mods.lowOrbit && isShip(b) && b.hull !== 'station' ? b.crew > 0 ? ' Give it an engine, or jump.' : ' An engine would hold it.' : '';
    return { title: 'FALLING', text: `Burns up in ${Math.ceil((b.ttl ?? 0) / BEAT)} beats.${cure}` };
  }

  /** The counter under a window that is about to fall. */
  function fallAt(x: number, y: number): FolderWindow | null {
    for (const w of windows.values()) if (w.overFall(x, y)) return w;
    return null;
  }
  /** An arrowhead a press would grab: windows lie over it, and it lies over the hulls. */
  function headAt(x: number, y: number): (typeof heads)[number] | null {
    if (windowAt(x, y)) return null;
    let best: (typeof heads)[number] | null = null, least = Infinity;
    for (const h of heads) {
      const d = Math.hypot(h.x - x, h.y - y);
      if (d < h.r && d < least) { least = d; best = h; }
    }
    return best;
  }

  function showTip(f: Frame): void {
    if (f.hand.kind === 'none' && handWas !== 'none') { letGo.x = f.pointer.x; letGo.y = f.pointer.y; letGo.still = true; }
    else if (letGo.still && Math.hypot(f.pointer.x - letGo.x, f.pointer.y - letGo.y) > QUIET_PX) letGo.still = false;
    handWas = f.hand.kind;
    const under = bars.over(f.pointer.x, f.pointer.y), zone = under && (under.press || f.hoverFile === null) ? under : null;
    const { x, y } = f.pointer, falls = zone ? null : fallAt(x, y), head = zone || falls ? null : headAt(x, y);
    const on: unknown = zone ?? falls ?? (head ? `arrow ${head.body}` : f.hoverFile);
    if (on !== hovered) { hovered = on; hoverFor = 0; } else hoverFor += f.dt;
    if (on === null || f.hand.kind !== 'none' || f.state.act || hoverFor < 0.22) { tips.hide(); return; }
    if (zone) {
      const tip = zone.tip();
      if (tip) tips.near(tip, zone.box, view.width, view.height); else tips.hide();
      return;
    }
    const extra = falls ? bodyById(f.state, falls.id) : head ? bodyById(f.state, head.body) : undefined;
    if (extra) {
      if (falls) Object.assign(plate, falls.fallBox());
      else if (head) { plate.x = head.x - head.r; plate.y = head.y - head.r; plate.w = plate.h = head.r * 2; }
      if (letGo.still) tips.hide(); else tips.near(falls ? fallTip(f.state, extra) : arrowTip(f.state, extra), plate, view.width, view.height);
      return;
    }
    const at = letGo.still ? null : findFile(f.state, f.hoverFile!), w = at && windows.get(at.body.id);
    if (!at || !w) { tips.hide(); return; }
    plate.x = w.left; plate.y = w.top; plate.w = w.wide; plate.h = w.tall;
    tips.beside(fileTip(f.state, at.file, at.body), w.rowBox(at.index), plate, lastSeen.get(at.body.id)!, w.leftward() && !w.mine, view.width, view.height);
  }
  const plate: Box = { x: 0, y: 0, w: 0, h: 0 };

  function runDemo(f: Frame): void {
    const { hint } = demo;
    if (!hint) return;
    if (f.state.act || f.hand.kind !== 'none') { demo.stop(); return; }
    if (hint === 'gate') { demo.tap(f.dt, bars.gate.zones[0]!.box); return; }
    if ('arrow' in hint) {
      const head = heads.find((h) => h.body === hint.arrow), on = lastSeen.get(hint.to);
      if (!head || !on || !bodyById(f.state, hint.to)) { demo.stop(); return; }
      demo.pull(f.dt, head, on);
      return;
    }
    const at = findFile(f.state, hint.file), w = at && windows.get(at.body.id);
    if (!at || !w) { demo.stop(); return; }
    const to = hint.to === null ? null : windows.get(hint.to), b = hint.to === null ? null : bodyById(f.state, hint.to);
    if (to && b) demo.drag(f.dt, w.rowBox(at.index), to.rowBox(isWhite(b) ? 0 : b.files.length));
    else {
      target.x = w.ax + (w.ax < view.width / 2 ? 150 : -190); target.y = Math.max(70, w.ay - 120);
      demo.drag(f.dt, w.rowBox(at.index), target);
    }
  }

  /** A ship that aims at you, and the other one its next shot should hit instead: the pair that saves you most, against
   *  just waiting. None when turning an arrow does nothing now, or the hint would teach the wrong thing. */
  function arrowHint(s: State): ArrowHint | null {
    const me = bodyById(s, s.youBody), foes = s.bodies.filter(isWhite);
    const burning = (p: Preview): number => me?.files.filter((q) => p.burns.has(q.id)).length ?? 0;
    const hits = (p: Preview, id: number): number => p.events.filter(({ event: e }) => e.k === 'hit' && e.body === id).length;
    let best: ArrowHint | null = null, most = -1;
    for (const b of foes) {
      if (b.target !== s.youBody || !b.files.some((q) => WEAPONS.has(q.kind))) continue;
      for (const o of foes) {
        const aimed = preview(s, { type: 'aim', body: b.id, target: o.id });
        if (!aimed.ok || aimed.dead) continue;
        const idle = preview(s, { type: 'wait', beats: aimed.beats }), saved = burning(idle) - burning(aimed);
        if (saved > most && hits(aimed, o.id) > hits(idle, o.id)) { most = saved; best = { arrow: b.id, to: o.id }; }
      }
    }
    return best;
  }

  /** Nobody guesses that arrows can be dragged. The game's own hints come first; this one waits for a long look. */
  function offerArrow(f: Frame): void {
    if (f.state.act || f.hand.kind !== 'none') { stillFor = 0; return; }
    if (ui.aimed || view.first || offered || demo.hint || f.state.over || (stillFor += f.dt) < ARROW_AFTER) return;
    stillFor = -Infinity;                                // the answer stays the same until the next move
    const hint = arrowHint(f.state);
    if (!hint) return;
    offered = true;
    demo.start(hint, null);
  }

  /** The order that waits: a dashed plate where it will go. A waiting jump makes the gate's button breathe instead. */
  function showQueued(s: State): void {
    const a = queued && queued.type !== 'jump' && queued.type !== 'wait' ? queued : null;
    next.classList.toggle('on', a !== null);
    if (!a) return;
    const id = 'file' in a ? ('exe' in a ? a.exe : a.file) : a.type === 'sleep' ? a.exe : null;
    const sign = id === null ? '' : findFile(s, id)?.file.kind ?? (s.act?.lifted?.id === id ? s.act.lifted.kind : '');
    if (sign !== queuedIcon) { queuedIcon = sign; next.innerHTML = `NEXT${sign ? icon(sign) : ''}`; }
    const to = destination(s, a);
    next.style.transform = `translate(${Math.round(to.x + (a.type === 'move' || a.type === 'rm' ? 8 : -20))}px, ${Math.round(to.y - 13)}px)`;
  }

  /** The window at a point: the one drawn on top answers first, and that is the open one. */
  function windowAt(x: number, y: number): FolderWindow | null {
    let best: FolderWindow | null = null;
    for (const w of windows.values()) if ((!best || w.open) && w.at(x, y)) best = w;
    return best;
  }

  function onKey(e: KeyboardEvent): void {
    // By its place, too: on many keyboards that key is a dead one. The slash is where every keyboard can type it.
    const place = e.code === 'Backquote' && !e.ctrlKey && !e.metaKey && !e.altKey;
    if (root.hidden || terminal.typing || document.querySelector('.ap-screen') || !(place || e.key === '`' || e.key === '/')) return;
    e.preventDefault();
    terminal.show(true);
  }
  addEventListener('keydown', onKey);
  addEventListener('resize', measure);
  const onPointer = (): void => { pointed = true; };
  for (const kind of POINTING) addEventListener(kind, onPointer, true);
  bars.gate.button.addEventListener('click', () => {
    const dark = current !== null && current.tick < current.gateAt;
    if (dark) bars.gate.refuse();
    // While time runs an order would wait its turn, and so would the answer.
    if (dark && current?.act) ui.refuse(WHY['gate-dark'], view.width / 2, 100);
    else ui.onJump?.();                                  // dark, too: the refusal comes back with its word and its sound
  });
  bars.pause.addEventListener('click', () => ui.onPause?.());
  bars.mute.addEventListener('click', () => ui.onMute?.());
  terminal.onCommand = (a) => ui.onCommand?.(a);
  bars.clock.onPeek = (on) => ui.onPeek?.(on);
  bars.clock.onRun = () => ui.onCommand?.({ type: 'wait', beats: 1 });
  voice.onNote = () => ui.onNote?.();

  const ui: BattleHud = {
    element: root,
    onJump: null, onPause: null, onMute: null, onCommand: null, onPeek: null, onNote: null, aimed: false,

    open(s, opts = {}) {
      root.hidden = false;
      view.first = opts.first ?? false;
      moved = !view.first;
      pointed = offered = false;
      stillFor = 0;
      terminal.hideKey(view.first);
      bars.clock.hideKey(!moved);
      voice.hush();
      ui.setQueued(null);
      for (const w of [...windows.values()]) closeWindow(w, null);
      windowLayer.replaceChildren();
      lastSeen.clear(); entering.clear(); deaths.clear();
      effects.clear(); cargo.hide(); handView.hide(); demo.stop();
      current = s;
      seen.state = null;
      clock = 0;
      measure();
      bars.open(s);
      terminal.open(s, opts.place ?? '');
      kick(root, 'opening');
    },

    events(list, s) { onEvents(list, s); },

    frame(real) {
      if (root.hidden) return;
      const f = pointed ? real : { ...real, pointer: NOWHERE, hoverBody: null, hoverFile: null };
      const s = f.state;
      current = s;
      clock += f.dt;
      terminal.setState(s);
      // Most frames nothing but positions changed: then the windows' contents are left alone.
      const hand = f.hand.kind === 'file' ? `f${f.hand.file}` : f.hand.kind === 'arrow' ? `a${f.hand.body}` : f.hand.kind;
      const openId = openFor(f), hover = `${openId}/${f.hoverFile}`;
      if (seen.state !== s || seen.tick !== s.tick || seen.act !== s.act || seen.preview !== f.preview || seen.hand !== hand || seen.hover !== hover) {
        seen = { state: s, tick: s.tick, act: s.act, preview: f.preview, hand, hover };
        sync(f, openId);
      }
      root.classList.toggle('running', s.act !== null);
      locate(s);
      moveWindows(f.dt);
      if (cargo.active) cargo.frame(f, destination(s, s.act?.action ?? null));
      showQueued(s);
      handView.frame(f, look, overWindow, view);
      if (bars.frame(f, windows.get(s.youBody)?.y ?? view.height, view.first)) voice.say('wave');
      voice.frame(f.dt);
      showTip(f);
      offerArrow(f);
      runDemo(f);
      terminal.frame(f.dt);
    },

    hit(x, y): UiHit | null {
      if (root.hidden || !current) return null;
      const zone = bars.over(x, y), w = windowAt(x, y), at = w?.at(x, y);
      if (zone && (zone.press || !w?.open)) return { kind: 'chrome' };
      if (!w || !at) return null;
      const file = bodyById(current, w.id)?.files[at.row];
      return at.tile && file
        ? { kind: 'tile', body: w.id, file: file.id, index: at.row, half: at.half }
        : { kind: 'folder', body: w.id, index: at.row };
    },

    echo(a, s) {
      demo.stop();
      if (a.type === 'aim') ui.aimed = true;
      if (!moved && a.type !== 'wait') { moved = true; bars.clock.hideKey(false); }
      return terminal.echo(a, s);
    },
    refuse(text, x, y) {
      // "When?" is the only question a dark gate leaves open.
      const dark = text === WHY['gate-dark'] && current;
      effects.word(dark ? `opens in ${bars.gate.opensIn}` : text, Math.max(70, Math.min(view.width - 70, x)), Math.max(50, y));
    },
    setInstall(pct) { bars.setInstall(pct); },
    setMuted(on) { bars.setMuted(on); },
    setReducedMotion(on) { effects.reduced = on; root.classList.toggle('calm', on); },
    demo(hint) { if (current) demo.start(hint, hint === 'gate' ? null : findFile(current, hint.file)?.file ?? null); },
    setPeople(elsewhere) { bars.people.setElsewhere(elsewhere); },
    setQueued(a) {
      if (a === queued) return;
      queued = a;
      bars.gate.setQueued(a?.type === 'jump');
      terminal.setQueued(a);
      seen.state = null;                                 // the dashed line belongs to the windows' contents
    },
    stopDemo() { demo.stop(); },

    close() {
      root.hidden = true;
      terminal.show(false);
      demo.stop();
      handView.hide();
      cargo.hide();
      bars.clock.close();
      current = null;
    },
    dispose() {
      removeEventListener('keydown', onKey);
      removeEventListener('resize', measure);
      for (const kind of POINTING) removeEventListener(kind, onPointer, true);
      bars.dispose();
      root.remove();
    },
  };
  bars.setInstall(0);
  return ui;
}

