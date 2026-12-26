import '@fontsource/jetbrains-mono/latin-500.css';
import '@fontsource/jetbrains-mono/latin-700.css';
import '@fontsource/chakra-petch/latin-700.css';
import '../tokens.css';
import './battle.css';
import type { BattleUi, Frame, Hand, Hint, Stage, UiHit } from '../../game/contracts';
import { FILES } from '../../sim/files';
import { bodyById, check, findFile, isWhite } from '../../sim/step';
import type { Action, Body, Event, FileInst, State } from '../../sim/types';
import { Bars } from './bars';
import { div, kick, setAttr, svg } from './dom';
import { Effects } from './effects';
import { Cargo, Demo, HandView } from './hand';
import { follow, layout, type Box, type Circle } from './layout';
import { Terminal } from './terminal';
import type { Outlook } from './tile';
import { FolderWindow } from './window';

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
  dispose(): void;
}

const EDGE = 16;
/** Seconds between two looks for better window spots while things move. */
const RELAYOUT = 0.14;
const NO_BURNS: ReadonlyMap<number, number> = new Map();

interface Tether { path: SVGPathElement; end: SVGRectElement }

export function createBattleUi(host: HTMLElement, stage: Stage): BattleHud {
  const root = div('bt', host);
  root.hidden = true;
  const wires = svg('svg', root, 'bt-wires');
  const windowLayer = div('bt-windows', root);
  const cargo = new Cargo(root);
  const blurb = div('bt-blurb', root);
  const bars = new Bars(root);
  const terminal = new Terminal(root);
  const effects = new Effects(root);
  const demo = new Demo(root);
  const handView = new HandView(root);

  const windows = new Map<number, FolderWindow>();
  const tethers = new Map<number, Tether>();
  /** Last place each body was seen, so a word can still be said over a ship that just blew up. */
  const lastSeen = new Map<number, Circle>();
  const entering = new Map<number, string>();            // file id -> how its tile arrives
  const deaths = new Map<number, 'shatter' | 'fall'>();
  const floating: FolderWindow[] = [];                   // every window but yours, in a stable order
  const hulls: Circle[] = [], heads: Circle[] = [];
  const bounds: Box = { x: 0, y: 0, w: 0, h: 0 };
  const dock: Box = { x: 0, y: 0, w: 0, h: 0 }, footer: Box = { x: 0, y: 0, w: 0, h: 0 }, clockBox: Box = { x: 0, y: 0, w: 0, h: 0 };
  const wire: Box = { x: 0, y: 0, w: 0, h: 0 };          // your own tether, corner to corner
  const topMiddle: Box = { x: 0, y: 0, w: 0, h: 0 };
  const keepOut = [dock, footer, clockBox, topMiddle];
  const look: Outlook = { held: null, spend: 0, dig: 0, burns: null, rmTarget: null, hover: null };

  let width = 0, height = 0;
  let current: State | null = null;
  let seen: { state: State | null; tick: number; act: unknown; preview: unknown; hand: string; hover: string } =
    { state: null, tick: -1, act: null, preview: null, hand: '', hover: '' };
  let sinceLayout = 0, layoutDue = true, clock = 0;
  let hoverFile: number | null = null, hoverFor = 0;

  // ------------------------------------------------------------ keeping windows and bodies in step

  function measure(): void {
    width = host.clientWidth; height = host.clientHeight;
    setAttr(wires, 'viewBox', `0 0 ${width} ${height}`);
    Object.assign(bounds, { x: 10, y: 62, w: width - 20, h: height - 62 - 12 });
    Object.assign(footer, { x: 240, y: height - 62, w: 420, h: 62 });
    Object.assign(clockBox, { x: width - 260, y: height - 96, w: 260, h: 96 });
    Object.assign(topMiddle, { x: width / 2 - 230, y: 0, w: 460, h: 74 });
    layoutDue = true;
  }

  function openWindow(s: State, b: Body): FolderWindow {
    const mine = b.id === s.youBody;
    const w = new FolderWindow(b.id, b, mine, windowLayer);
    windows.set(b.id, w);
    if (!mine) floating.push(w);
    const g = svg('g', wires, 'bt-tether');
    const path = svg('path', g), end = svg('rect', g);
    end.setAttribute('width', '7'); end.setAttribute('height', '7');
    tethers.set(b.id, { path, end });
    layoutDue = true;
    return w;
  }

  function closeWindow(w: FolderWindow, how: 'shatter' | 'fall' | null): void {
    windows.delete(w.id);
    const at = floating.indexOf(w);
    if (at >= 0) floating.splice(at, 1);
    tethers.get(w.id)?.path.parentElement?.remove();
    tethers.delete(w.id);
    layoutDue = true;
    if (!how) { w.el.remove(); return; }
    w.el.classList.add(how === 'fall' ? 'gone-fall' : 'gone-shatter');
    setTimeout(() => w.el.remove(), 520);
  }

  function readHand(f: Frame): void {
    const p = f.preview;
    look.held = f.hand.kind === 'file' ? f.hand.file : null;
    look.spend = p?.ok ? p.beats : 0;
    look.dig = p?.ok ? p.dig : 0;
    look.burns = p?.ok ? p.burns : NO_BURNS;
    look.rmTarget = p?.ok && p.action.type === 'rm' ? p.action.file : null;
    look.hover = f.hoverFile;
  }

  function sync(f: Frame): void {
    const s = f.state;
    readHand(f);
    for (const w of windows.values()) {
      const b = bodyById(s, w.id);
      if (!b) { closeWindow(w, deaths.get(w.id) ?? null); continue; }
      // Hopping ships: the new body's window becomes your folder and flies to its corner.
      if (w.mine !== (b.id === s.youBody)) {
        const from = { x: w.sx, y: w.sy };
        closeWindow(w, null);
        const fresh = openWindow(s, b);
        fresh.sx = from.x; fresh.sy = from.y;
      }
    }
    for (const b of s.bodies) {
      const w = windows.get(b.id) ?? openWindow(s, b), before = w.h;
      w.sync(s, b, look, entering, f.preview?.ok ? f.preview.deaths.get(b.id) : undefined);
      if (w.h !== before) layoutDue = true;
    }
    entering.clear();
    deaths.clear();
    const me = windows.get(s.youBody);
    if (me) {
      me.x = EDGE; me.y = height - EDGE - me.h;
      dock.x = 0; dock.y = me.y - 20; dock.w = EDGE + me.w + 10; dock.h = height;
    }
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
    for (const w of windows.values()) {
      const b = bodyById(s, w.id)!;
      const legal = choosing && accepts(s, hand, b);
      w.el.classList.toggle('legal', legal);
      w.el.classList.toggle('illegal', choosing && !legal);
      w.el.classList.toggle('source', choosing && (hand.kind === 'arrow' ? hand.body === w.id : look.held !== null && w.tiles.has(look.held)));
      w.el.classList.toggle('over', choosing && over === w.id && Boolean(preview?.ok));
      w.el.classList.toggle('refuses', choosing && over === w.id && !preview?.ok && preview?.why !== 'same-place');
      let row = -1;
      const order = a?.type === 'move' && a.to === w.id && preview?.ok ? a : s.act?.action.type === 'move' && s.act.action.to === w.id ? s.act.action : null;
      if (order) {
        // The index is the place after the file has left its old one.
        const src = b.files.findIndex((q) => q.id === order.file);
        const at = Math.min(order.index, b.files.length);
        row = isWhite(b) ? 0 : src >= 0 && at > src ? at + 1 : at;
      }
      w.setInsert(row);
      w.el.classList.toggle('waiting', !choosing && row >= 0);
    }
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
      const c = lastSeen.get(b.id) ?? { x: 0, y: 0, r: 0 };
      c.x = spot.x; c.y = spot.y; c.r = spot.r;
      lastSeen.set(b.id, c);
      hulls.push(c);
      const head = stage.arrowSpot(b.id);
      if (head?.visible) heads.push(head);
    }
  }

  function moveWindows(dt: number): void {
    sinceLayout += dt;
    if (layoutDue || sinceLayout > RELAYOUT) {
      const me = current && windows.get(current.youBody);
      if (me) { wire.x = me.x + me.w; wire.y = me.y; wire.w = me.ax - wire.x; wire.h = me.ay - wire.y; }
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
      w.el.classList.toggle('left', w.leftward());
      drawTether(w);
    }
  }

  /** From the top corner of the pocket, a short step out, then straight to the rim of the hull. */
  function drawTether(w: FolderWindow): void {
    const t = tethers.get(w.id)!, g = t.path.parentElement!;
    const box = w.rowBox(0);
    const left = box.x, right = box.x + box.w;
    const inside = w.ax > w.sx - 8 && w.ax < w.sx + w.w + 8;
    const x0 = inside ? (left + right) / 2 : w.ax > right ? w.sx + w.w : w.sx;
    const y0 = inside ? (w.ay > w.sy ? w.sy + w.h : w.sy) : w.sy + (w.mini ? w.h / 2 : w.mine ? 26 : 21);
    const x1 = inside ? x0 : x0 + (w.ax > x0 ? 12 : -12);
    const y1 = inside ? y0 + (w.ay > y0 ? 8 : -8) : y0;
    const dx = w.ax - x1, dy = w.ay - y1, d = Math.hypot(dx, dy) || 1;
    const reach = Math.max(0, d - w.ar * 0.82);
    const x2 = x1 + (dx / d) * reach, y2 = y1 + (dy / d) * reach;
    setAttr(t.path, 'd', `M${x0.toFixed(0)} ${y0.toFixed(0)}L${x1.toFixed(0)} ${y1.toFixed(0)}L${x2.toFixed(1)} ${y2.toFixed(1)}`);
    setAttr(t.end, 'x', (x2 - 3.5).toFixed(1));
    setAttr(t.end, 'y', (y2 - 3.5).toFixed(1));
    setAttr(g, 'data-theme', w.theme ?? 'plain');
    setAttr(g, 'visibility', w.visible ? 'visible' : 'hidden');
  }

  const target: Box = { x: 0, y: 0, w: 0, h: 0 };
  /** Where the file in the beam is heading, on screen. */
  function destination(s: State): Box {
    const a = s.act?.action;
    if (a?.type === 'move') {
      const w = windows.get(a.to), b = bodyById(s, a.to);
      if (w && b) return w.rowBox(isWhite(b) ? 0 : Math.min(a.index, b.files.length));
    } else if (a?.type === 'rm') {
      const v = findFile(s, a.file), w = v && windows.get(v.body.id);
      if (v && w) return w.rowBox(v.index);
    } else if (a?.type === 'sleep') {
      const c = lastSeen.get(a.body);
      if (c) { target.x = c.x - 60; target.y = c.y - 14; }
    } else if (a?.type === 'drop') {
      const p = stage.toScreen(a.x, a.z);
      target.x = p.x - 14; target.y = p.y - 14;
    }
    return target;
  }

  // ------------------------------------------------------------ events

  const skinOf = (w: FolderWindow): string => (w.mine ? 'mine' : w.mini && !w.expanded ? 'mini' : '');

  function burnTile(body: number, file: number, how: 'burn' | 'eat'): void {
    const w = windows.get(body), t = w?.detach(file);
    if (!w || !t) return;
    effects[how](t.el, t.box, w.theme ?? 'plain', skinOf(w));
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
        if (c && e.crew > 0) effects.people(c.x, c.y + c.r + 34, e.crew);   // below: a combo's name goes above
        break;
      }
      case 'infected': windows.get(e.body)?.kick('infected'); break;
      case 'trace': {
        const me = bodyById(s, e.body);
        if (me?.files[0]) entering.set(me.files[0].id, 'slammed');
        windows.get(e.body)?.kick('quake');
        break;
      }
      case 'shatter': deaths.set(e.body, 'shatter'); break;
      case 'fall': deaths.set(e.body, 'fall'); break;
      case 'combo': {
        const c = lastSeen.get(e.body);
        effects.combo(e.id, c ? c.x : width / 2, c ? c.y - c.r - 34 : height / 2, clock, width, height);
        break;
      }
      default: break;                                    // the rest is the stage's to show
    }
  }

  // ------------------------------------------------------------ hints

  function showBlurb(f: Frame): void {
    if (f.hoverFile !== hoverFile) { hoverFile = f.hoverFile; hoverFor = 0; } else hoverFor += f.dt;
    const at = hoverFile !== null && f.hand.kind === 'none' && !f.state.act && hoverFor > 0.22 ? findFile(f.state, hoverFile) : null;
    const w = at && windows.get(at.body.id);
    blurb.classList.toggle('on', Boolean(w));
    if (!at || !w) return;
    const text = `<b>${FILES[at.file.kind].name}</b>${FILES[at.file.kind].blurb}`;
    if (blurb.dataset['kind'] !== at.file.kind) { blurb.dataset['kind'] = at.file.kind; blurb.innerHTML = text; }
    const box = w.rowBox(at.index);
    // On the side away from the hull, so the line never hides what it talks about.
    const right = box.x + box.w + 12;
    const toRight = !w.leftward() || w.mine ? right + 230 < width : box.x < 250;
    blurb.style.transform = `translate(${Math.round(toRight ? right : box.x - 12 - blurbWidth)}px, ${Math.round(Math.min(height - 90, box.y - 4))}px)`;
  }
  const blurbWidth = 218;                                // same as in the stylesheet

  function runDemo(f: Frame): void {
    const d = demo.target;
    if (!d) return;
    const at = findFile(f.state, d.file), w = at && windows.get(at.body.id);
    if (!at || !w || f.state.act || f.hand.kind !== 'none') { demo.stop(); return; }
    const to = d.body === null ? null : windows.get(d.body), b = d.body === null ? null : bodyById(f.state, d.body);
    if (to && b) demo.frame(f.dt, w.rowBox(at.index), to.rowBox(isWhite(b) ? 0 : b.files.length));
    else {
      target.x = w.ax + (w.ax < width / 2 ? 150 : -190); target.y = w.ay - 120;
      demo.frame(f.dt, w.rowBox(at.index), target);
    }
  }

  function fileById(s: State, id: number): FileInst | null { return findFile(s, id)?.file ?? null; }

  function onKey(e: KeyboardEvent): void {
    if (root.hidden || e.key !== '`') return;
    e.preventDefault();
    terminal.show(true);
  }
  addEventListener('keydown', onKey);
  addEventListener('resize', measure);
  bars.jump.addEventListener('click', () => ui.onJump?.());
  bars.pause.addEventListener('click', () => ui.onPause?.());
  bars.mute.addEventListener('click', () => ui.onMute?.());
  terminal.onCommand = (a) => ui.onCommand?.(a);

  const ui: BattleHud = {
    element: root,
    onJump: null, onPause: null, onMute: null, onCommand: null, onPeek: null, onNote: null,

    open(s) {
      root.hidden = false;
      for (const w of [...windows.values()]) closeWindow(w, null);
      windowLayer.replaceChildren();
      lastSeen.clear(); entering.clear(); deaths.clear();
      effects.clear(); cargo.hide(); handView.hide(); demo.stop();
      current = s;
      seen.state = null;
      clock = 0;
      measure();
      bars.open(s);
      terminal.open(s);
      kick(root, 'opening');
    },

    events(list, s) { for (const e of list) onEvent(e, s); },

    frame(f) {
      if (root.hidden) return;
      const s = f.state;
      current = s;
      clock += f.dt;
      terminal.setState(s);
      // Most frames nothing but positions changed: then the windows' contents are left alone.
      const hand = f.hand.kind === 'file' ? `f${f.hand.file}` : f.hand.kind === 'arrow' ? `a${f.hand.body}` : f.hand.kind;
      const hover = `${f.hoverBody}/${f.hoverFile}`;
      if (seen.state !== s || seen.tick !== s.tick || seen.act !== s.act || seen.preview !== f.preview || seen.hand !== hand || seen.hover !== hover) {
        seen = { state: s, tick: s.tick, act: s.act, preview: f.preview, hand, hover };
        for (const w of windows.values()) {
          w.expanded = w.mini && f.hoverBody === w.id;
          w.el.classList.toggle('wide', w.expanded);
          w.el.classList.toggle('hovered', f.hoverBody === w.id);
        }
        sync(f);
      }
      root.classList.toggle('running', s.act !== null);
      locate(s);
      moveWindows(f.dt);
      if (cargo.active) cargo.frame(f, destination(s));
      handView.frame(f, look, width, height);
      bars.frame(f, dock.y + 20);
      showBlurb(f);
      runDemo(f);
      terminal.frame(f.dt);
    },

    hit(x, y): UiHit | null {
      if (root.hidden || !current) return null;
      for (const b of bars.controls()) {
        const r = b.getBoundingClientRect();
        if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return { kind: 'chrome' };
      }
      // The window drawn on top answers first: the one that is open under the pointer.
      let best: FolderWindow | null = null;
      for (const w of windows.values()) if ((!best || w.expanded) && w.at(x, y)) best = w;
      if (!best) return null;
      const at = best.at(x, y)!, file = bodyById(current, best.id)?.files[at.row];
      return at.tile && file
        ? { kind: 'tile', body: best.id, file: file.id, index: at.row, half: at.half }
        : { kind: 'folder', body: best.id, index: at.row };
    },

    echo(a, s) { demo.stop(); return terminal.echo(a, s); },
    refuse(text, x, y) { effects.word(text, x, y); },
    setInstall(pct) { bars.setInstall(pct); },
    setMuted(on) { bars.setMuted(on); },
    setReducedMotion(on) { effects.reduced = on; root.classList.toggle('calm', on); },
    demo(hint) { if (current && hint !== 'gate') demo.start(hint.file, hint.to, fileById(current, hint.file)); },
    setPeople() { /* track C */ },
    setQueued() { /* track C */ },
    stopDemo() { demo.stop(); },

    close() {
      root.hidden = true;
      terminal.show(false);
      demo.stop();
      handView.hide();
      cargo.hide();
      current = null;
    },
    dispose() {
      removeEventListener('keydown', onKey);
      removeEventListener('resize', measure);
      root.remove();
    },
  };
  bars.setInstall(0);
  return ui;
}

