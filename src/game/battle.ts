import { BEAT } from '../sim/files';
import { preview, type Preview } from '../sim/preview';
import { bodyById, canUndo, check, cloneState, findFile, has, isWhite, start, tick, undoTo, type Refusal } from '../sim/step';
import type { Action, Event, State } from '../sim/types';
import type { Frame, Hand, Sound, Stage } from './contracts';
import type { BattleHud } from '../ui/battle';

/** Real seconds a beat lasts. Long enough to watch a part fly, short enough that a five-beat move is still under 3 s. */
const BEAT_SEC = 0.56;
const TICK_SEC = BEAT_SEC / BEAT;
/** A press this short and this still is a click: the file stays in the hand until the next click. */
const CLICK_MS = 260, CLICK_PX = 7;
/** Seconds a new player may look at the first picture before a ghost hand shows what hands do here. */
const DEMO_AFTER = 3.5;

const WHY: Record<Refusal, string> = {
  busy: '', gone: 'gone', bubble: 'bubble up', locked: 'locked', full: 'folder full', 'you-need-a-ship': 'not a ship',
  'no-engine': 'no engine', 'no-arrow': 'nothing to aim', 'not-yours': 'not yours', 'gate-dark': 'gate dark', 'same-place': '',
  over: '', 'too-near': '',
};

/** `actions` is null when the battle was rewound: then there is no single uncut take of it to play back. */
export interface BattleResult { state: State; opening: State; actions: Action[] | null }

export interface Battle {
  readonly done: Promise<BattleResult>;
  act(a: Action): boolean;
  pause(on: boolean): void;
  readonly state: State;
  stop(): void;
}

export interface BattleDeps {
  stage: Stage; ui: BattleHud; sound: Sound;
  region: number; entry: boolean;
  /** Play these moves back at full speed with nobody at the controls. */
  replay?: Action[];
  /** What the ghost hand shows a player who has not moved yet. */
  demo?: (state: State) => { file: number; to: number | null } | null;
}

/** One battle, from the first picture to the jump: owns the clock, the hand and the queue. */
export function runBattle(opening: State, deps: BattleDeps): Battle {
  const { stage, ui, sound } = deps;
  let state = cloneState(opening);
  let undoState: State | null = null;
  let actions: Action[] | null = [];
  let hand: Hand = { kind: 'none' };
  let sticky = false;                                    // picked up with a click, not held down
  let downAt = { x: 0, y: 0, t: 0 };
  let pointer = { x: innerWidth / 2, y: innerHeight / 2 };
  let queued: Action | null = null;                      // chosen while time was still running
  let spaceDown = false;
  let paused = false, stopped = false, overFor = 0;
  let ready = Boolean(deps.replay);                     // the ship has dropped out of the jump and the windows are up
  let idleFor = 0, demoShown = false;
  let acc = 0, flow = 0, time = 0, last = performance.now();
  let shown: Preview | null = null, shownKey = '';
  let script = deps.replay?.slice() ?? null;
  let finish!: (r: BattleResult) => void;
  const done = new Promise<BattleResult>((resolve) => { finish = resolve; });

  stage.open(state, deps.region, { entry: deps.entry });
  if (!script) {
    ui.close();
    void stage.cue('arrive').then(() => { if (!stopped) { ui.open(state); ready = true; } });
  }

  // ------------------------------------------------------------ acting

  function begin(a: Action): boolean {
    const snapshot = cloneState(state);
    if (!start(state, a)) return false;
    if (a.type !== 'wait') undoState = snapshot;
    actions?.push(a);
    idleFor = 0;
    ui.stopDemo();
    if (!script && a.type !== 'wait') { ui.echo(a, snapshot); sound.ui('drop'); }
    if (state.events.length) flush(snapshot);
    acc = 0;
    return true;
  }

  function act(a: Action): boolean {
    if (state.over || paused || !ready) return false;
    if (state.act) {
      // Never swallow an order: while a file is still flying the next one waits its turn.
      queued = a;
      return true;
    }
    const c = check(state, a);
    if (!c.ok) {
      if (WHY[c.why]) { ui.refuse(WHY[c.why], pointer.x, pointer.y); sound.ui('refuse'); }
      return false;
    }
    return begin(a);
  }

  function flush(before: State): void {
    const list: Event[] = state.events;
    state.events = [];
    if (!list.length) return;
    stage.events(list, state, before);
    if (list.some((e) => e.k === 'hop') && !script && !state.over) void stage.cue('hop');
    if (!script) ui.events(list, state);
    sound.events(list, state);
  }

  function rewind(): boolean {
    if (!undoState || !canUndo(undoState, state)) return false;
    state = undoTo(undoState, state);
    undoState = null;
    actions = null;
    queued = null;
    overFor = 0;
    acc = 0;
    state.events = [];
    stage.open(state, deps.region, { entry: deps.entry });
    ui.open(state);
    sound.ui('snap');
    return true;
  }

  // ------------------------------------------------------------ what the hand means

  /** The slot a file takes when it is dropped on a hull and not on a slot: armour on the nose, the rest above you. */
  function restingPlace(file: number, bodyId: number): number {
    const b = bodyById(state, bodyId), f = findFile(state, file);
    if (!b || !f) return 0;
    if (f.file.kind === 'plate' || f.file.kind === 'you' && b.files.length === 0) return 0;
    if (f.file.kind === 'you') return b.files.length;
    const you = b.files.findIndex((q) => q.kind === 'you');
    return you >= 0 ? you : b.files.length;
  }

  function intent(x: number, y: number): Action | null {
    if (hand.kind === 'none') return null;
    const over = ui.hit(x, y);
    if (over?.kind === 'chrome') return null;
    const picked = stage.pick(x, y);
    const body = over ? over.body : picked.body;
    if (hand.kind === 'arrow') {
      return body !== null && body !== hand.body ? { type: 'aim', body: hand.body, target: body } : null;
    }
    const p = stage.toPlane(x, y);
    if (hand.kind === 'ship') return body === state.youBody ? null : { type: 'fly', x: p.x, z: p.z };
    const held = findFile(state, hand.file);
    if (!held) return null;
    const kind = held.file.kind;
    if (body === null) return kind === 'you' ? null : { type: 'drop', file: hand.file, x: p.x, z: p.z };
    const target = bodyById(state, body);
    if (!target) return null;
    const friendly = body === state.youBody || target.freed;
    if (kind === 'sleep' && !friendly) return { type: 'sleep', exe: hand.file, body };
    if (kind === 'rm' && !friendly) {
      const aimed = over?.kind === 'tile' ? over.file : picked.file ?? target.files[0]?.id;
      return aimed === undefined ? null : { type: 'rm', exe: hand.file, file: aimed };
    }
    let index = over?.kind === 'tile' ? over.index + (over.half === 'bottom' ? 1 : 0)
      : over?.kind === 'folder' ? over.index : isWhite(target) ? 0 : restingPlace(hand.file, body);
    if (body === held.body.id && held.index < index) index--;   // its own slot closes behind it
    if (body === held.body.id && over === null) return null;     // let go over the ship it is already on
    return { type: 'move', file: hand.file, to: body, index };
  }

  function grab(x: number, y: number): boolean {
    const over = ui.hit(x, y);
    if (over?.kind === 'chrome') return false;
    if (over?.kind === 'tile') { hand = { kind: 'file', file: over.file }; return true; }
    if (over) return false;
    const p = stage.pick(x, y);
    if (p.arrow !== null) { hand = { kind: 'arrow', body: p.arrow }; return true; }
    if (p.gate) { act({ type: 'jump' }); return false; }
    if (p.body === null) return false;
    // Your own hull flies; a machine on anybody's hull comes off. Your machines come off from the window, or by
    // grabbing the machine itself when you cannot fly anyway.
    const me = bodyById(state, state.youBody);
    if (p.body === state.youBody && me && has(me, 'engine')) { hand = { kind: 'ship' }; return true; }
    if (p.file !== null) { hand = { kind: 'file', file: p.file }; return true; }
    return false;
  }

  function release(x: number, y: number): void {
    const a = intent(x, y);
    hand = { kind: 'none' };
    sticky = false;
    if (a) act(a);
  }

  // ------------------------------------------------------------ input

  const onDown = (e: PointerEvent): void => {
    pointer = { x: e.clientX, y: e.clientY };
    sound.unlock();
    if (paused || state.over || script || !ready) return;
    if (e.button === 2) { hand = { kind: 'none' }; sticky = false; return; }
    if (e.button !== 0) return;
    if (sticky) return;                                  // the matching pointerup drops it
    downAt = { x: e.clientX, y: e.clientY, t: performance.now() };
    if (grab(e.clientX, e.clientY)) sound.ui('pick');
  };
  const onMove = (e: PointerEvent): void => { pointer = { x: e.clientX, y: e.clientY }; };
  const onUp = (e: PointerEvent): void => {
    pointer = { x: e.clientX, y: e.clientY };
    if (paused || script || hand.kind === 'none' || e.button !== 0) return;
    const click = performance.now() - downAt.t < CLICK_MS && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) < CLICK_PX;
    if (!sticky && click) {
      const f = hand.kind === 'file' ? findFile(state, hand.file) : null;
      if (f && f.file.kind === 'undo' && f.body.id === state.youBody) { hand = { kind: 'none' }; rewind(); return; }
      sticky = true;
      return;
    }
    release(e.clientX, e.clientY);
  };
  const typing = (): boolean => document.activeElement instanceof HTMLInputElement;
  const onKey = (e: KeyboardEvent): void => {
    if (typing() || paused || script) return;
    if (e.code === 'Space') { spaceDown = true; e.preventDefault(); }
    if (e.code === 'Escape' && hand.kind !== 'none') { hand = { kind: 'none' }; sticky = false; e.stopImmediatePropagation(); }
    if (e.code === 'KeyJ' || e.code === 'Enter') act({ type: 'jump' });
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ' || e.code === 'KeyU') rewind();
  };
  const onKeyUp = (e: KeyboardEvent): void => { if (e.code === 'Space') spaceDown = false; };
  const onBlur = (): void => { spaceDown = false; if (!sticky) hand = { kind: 'none' }; };
  const noMenu = (e: Event2): void => e.preventDefault();

  addEventListener('pointerdown', onDown);
  addEventListener('pointermove', onMove);
  addEventListener('pointerup', onUp);
  addEventListener('keydown', onKey);
  addEventListener('keyup', onKeyUp);
  addEventListener('blur', onBlur);
  addEventListener('contextmenu', noMenu);

  // ------------------------------------------------------------ the frame

  function advance(dt: number): void {
    acc += dt;
    while (state.act && acc >= TICK_SEC) {
      acc -= TICK_SEC;
      const before = cloneState(state);
      tick(state);
      flush(before);
    }
    if (state.act) return;
    if (state.over) return;
    const next = script ? script.shift() ?? null : queued;
    queued = null;
    if (next && check(state, next).ok) { begin(next); return; }
    if (script) { stopped = true; finish({ state, opening, actions }); return; }
    if (spaceDown && ready && hand.kind === 'none') begin({ type: 'wait', beats: 1 });
  }

  function refreshPreview(): void {
    if (hand.kind === 'none' || state.act || state.over) { shown = null; shownKey = ''; return; }
    if (hand.kind === 'file' && !findFile(state, hand.file)) { hand = { kind: 'none' }; shown = null; return; }
    const a = intent(pointer.x, pointer.y);
    if (!a) { shown = null; shownKey = ''; return; }
    // Free positions are rounded, so moving the pointer a pixel does not re-run the future.
    const key = JSON.stringify(a, (_k, v: unknown) => (typeof v === 'number' ? Math.round(v * 2) / 2 : v)) + state.tick;
    if (key === shownKey) return;
    shownKey = key;
    shown = preview(state, a);
  }

  const frame = (now: number): void => {
    if (stopped) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!paused) {
      time += dt;
      advance(dt);
      if (stopped) return;
      const want = state.act ? 1 : 0;
      flow += (want - flow) * Math.min(1, dt * (want ? 14 : 7));
      if (state.over) overFor += dt;
    }
    refreshPreview();
    const over = hand.kind === 'none' ? ui.hit(pointer.x, pointer.y) : null;
    const picked = stage.pick(pointer.x, pointer.y);
    const f: Frame = {
      state, dt: paused ? 0 : dt, flow, time, hand, pointer, preview: shown,
      alpha: state.act ? Math.min(1, acc / TICK_SEC) : 0,
      plane: stage.toPlane(pointer.x, pointer.y),
      hoverBody: over && over.kind !== 'chrome' ? over.body : over ? null : picked.body,
      hoverFile: over?.kind === 'tile' ? over.file : over ? null : picked.file,
    };
    stage.frame(f);
    if (!script) ui.frame(f);
    sound.frame(f);
    if (ready && deps.demo && !demoShown && hand.kind === 'none' && !state.act && (idleFor += dt) > DEMO_AFTER) {
      const d = deps.demo(state);
      demoShown = true;
      if (d) ui.demo(d.file, d.to);
    }
    // An undo.exe aboard is a second life: the move that killed you never happened.
    if (state.over === 'dead' && overFor > 1.1 && !script && rewind()) { requestAnimationFrame(frame); return; }
    if (state.over && !script && overFor > (state.over === 'dead' ? 1.1 : 0.05)) {
      stopped = true;
      void leave();
      return;
    }
    requestAnimationFrame(frame);
  };

  async function leave(): Promise<void> {
    ui.close();
    // The cue needs the stage to keep drawing while it plays.
    let going = true;
    const loop = (): void => {
      if (!going) return;
      stage.frame({ state, alpha: 0, dt: 1 / 60, flow: 1, time: (time += 1 / 60), hand: { kind: 'none' }, pointer, plane: { x: 0, z: 0 }, hoverBody: null, hoverFile: null, preview: null });
      requestAnimationFrame(loop);
    };
    loop();
    await stage.cue(state.over === 'dead' ? 'death' : deps.entry ? 'home' : 'jump');
    going = false;
    cleanup();
    finish({ state, opening, actions });
  }

  function cleanup(): void {
    removeEventListener('pointerdown', onDown);
    removeEventListener('pointermove', onMove);
    removeEventListener('pointerup', onUp);
    removeEventListener('keydown', onKey);
    removeEventListener('keyup', onKeyUp);
    removeEventListener('blur', onBlur);
    removeEventListener('contextmenu', noMenu);
  }

  requestAnimationFrame((now) => { last = now; frame(now); });

  return {
    done, act,
    get state() { return state; },
    pause(on) { paused = on; if (on) { hand = { kind: 'none' }; sticky = false; spaceDown = false; } },
    stop() { stopped = true; cleanup(); if (!deps.replay) ui.close(); },
  };
}

type Event2 = globalThis.Event;
