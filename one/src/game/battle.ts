import { BEAT } from '../sim/files';
import { preview, type Preview } from '../sim/preview';
import { bodyById, canUndo, check, cloneState, findFile, has, isWhite, start, tick, undoTo, type Refusal } from '../sim/step';
import type { Action, Body, Event, State } from '../sim/types';
import type { Frame, Hand, Hint, Sound, Stage } from './contracts';
import type { BattleHud } from '../ui/battle';

/** Real seconds a beat lasts. Long enough to watch a part fly, short enough that a five-beat move is still under 3 s. */
const BEAT_SEC = 0.56;
const TICK_SEC = BEAT_SEC / BEAT;
/** How much faster time runs while the key stays down and nothing asks for a decision, and the seconds it takes to get there. */
const HASTE = 2.5, HASTE_IN = 0.3;
/** A press this short and this still is a click, not a drag. */
const CLICK_MS = 260, CLICK_PX = 7;
/** Seconds a fresh press of SPACE only shows what waiting does, before time runs: longer when it costs you a file. */
const LOOK = 0.2, LOOK_HURT = 0.45;
/** Milliseconds after the warning in which SPACE is still the tapping from before it, and not an answer to it. */
const WARNED_MS = 500;
/** Seconds until the ghost hand comes back after the player picked something up and put it down again. */
const HINT_AGAIN = 6;
/** Seconds the wreck of your ship stays on screen before the camera goes in (or undo.exe saves you). */
const LAST_LOOK = 1.1;
/** Seconds a replay rests on its last picture before it starts over. */
const REPLAY_REST = 1.6;
/** Frames in a row that may throw before the battle gives up: one bad frame is a flicker, thirty are a frozen game. */
const MAX_FAILURES = 30;

const WAIT: Action = { type: 'wait', beats: 1 };

const WHY: Record<Refusal, string> = {
  busy: '', gone: 'gone', bubble: 'bubble up', locked: 'locked', full: 'folder full', 'you-need-a-ship': 'not a ship',
  'no-engine': 'no engine', 'no-arrow': 'nothing to aim', 'not-yours': 'not yours', 'gate-dark': 'gate dark', 'same-place': '',
  over: '', 'too-near': '',
};

/** A battle at one moment, complete: enough to go on from here, to undo the last move and to play it all back. */
export interface Moment {
  opening: State;
  state: State;                    // may be in the middle of an action
  undo: State | null;              // the state before the last move
  actions: Action[] | null;        // null once the battle was rewound: then there is no single uncut take of it
  lastCommand: string | null;      // the last order that was not a wait, as the terminal printed it
}

export interface Battle {
  /** Resolves after the closing cue. Rejects when the battle cannot be shown any more. */
  readonly done: Promise<Moment>;
  readonly state: State;
  /** It is decided: there is nothing left to pause or to quit. */
  readonly settled: boolean;
  /** Everything about this very moment. Read it at once: the battle goes on changing the state in it. */
  moment(): Moment;
  /** Give an order. While a file is still flying it waits its turn. */
  act(a: Action): boolean;
  /** Put back what is in the hand, or call off the order that waits. False when there was neither. */
  cancel(): boolean;
  pause(on: boolean): void;
  stop(): void;
}

export interface BattleDeps {
  stage: Stage; ui: BattleHud; sound: Sound;
  region: number; entry: boolean;
  /** What picks the system's planet, see Stage.open. */
  world?: { seed: number; dead: boolean };
  /** For the interface: the very first battle, and the system's name. */
  first?: boolean;
  place?: string;
  /** Go on from here instead of from the opening. */
  resume?: Moment;
  /** Play these moves back, over and over, with nobody at the controls. */
  replay?: Action[];
  /** What the ghost hand shows a player who has done nothing for `after` seconds. Asked again after every move. */
  hint?: { after: number; next: (state: State) => Hint | null };
  onFrame?: (state: State) => void;
  /** An action began or ended: worth saving. */
  onMoment?: (m: Moment) => void;
  /** Called once, on the first frame the end is certain: the cue has yet to play, but nothing can change it now. */
  onOver?: (m: Moment) => void;
}

/** Free positions snap to quarter units, so the order that was previewed is exactly the order that is carried out. */
function snapped(a: Action): Action {
  if (a.type !== 'drop' && a.type !== 'fly') return a;
  return { ...a, x: Math.round(a.x * 4) / 4, z: Math.round(a.z * 4) / 4 };
}

function sameAction(a: Action, b: Action): boolean {
  switch (a.type) {
    case 'move': return b.type === 'move' && a.file === b.file && a.to === b.to && a.index === b.index;
    case 'drop': return b.type === 'drop' && a.file === b.file && a.x === b.x && a.z === b.z;
    case 'aim': return b.type === 'aim' && a.body === b.body && a.target === b.target;
    case 'fly': return b.type === 'fly' && a.x === b.x && a.z === b.z;
    case 'rm': return b.type === 'rm' && a.exe === b.exe && a.file === b.file;
    case 'sleep': return b.type === 'sleep' && a.exe === b.exe && a.body === b.body;
    case 'wait': return b.type === 'wait' && a.beats === b.beats;
    case 'jump': return b.type === 'jump';
  }
}

/**
 * Is waiting on a mere formality? Nothing of yours or of a ship you freed is about to be hit, and nobody arrives or dies as
 * far as the forecast sees. Good news slows time down only for the beat it happens in.
 */
function uneventful(s: State, p: Preview): boolean {
  const ours = (b: Body | undefined): boolean => b !== undefined && (b.freed || b.id === s.youBody);
  return !p.dead
    && ![...p.burns.keys(), ...p.takes.keys()].some((id) => ours(findFile(s, id)?.body))
    && ![...p.deaths.keys()].some((id) => ours(bodyById(s, id)))
    && !p.events.some(({ at, event: { k } }) =>
      k === 'wave' || k === 'trace' || k === 'flare' || k === 'lost' || (k === 'freed' || k === 'gate') && at <= BEAT);
}

/** One battle, from the first picture to the jump: owns the clock, the hand and the queue. */
export function runBattle(opening: State, deps: BattleDeps): Battle {
  const { stage, ui, sound, resume } = deps;
  const script = deps.replay ?? null;
  const ground = { entry: deps.entry, ...(deps.world ? { world: deps.world } : {}) };
  let state = cloneState(resume?.state ?? opening);
  let undoState: State | null = resume?.undo ?? null;
  let actions: Action[] | null = resume ? resume.actions?.slice() ?? null : [];
  let lastCommand: string | null = resume?.lastCommand ?? null;
  let played = 0;                                        // moves of the script already begun

  let hand: Hand = { kind: 'none' };
  let sticky = false;                                    // picked up with a click, not held down
  let fromWindow = false;                                // picked up from a folder window, not off a hull
  let press: number | null = null;                       // the pointer that is down; every other finger is ignored
  let downAt = { x: 0, y: 0, t: 0 };
  let pointer = { x: innerWidth / 2, y: innerHeight / 2 };
  let queued: Action | null = null;                      // chosen while time was still running

  let spaceDown = false, spaceAsked = false;             // held; and pressed but not answered yet
  let looked = 0;                                        // seconds the answer to that press has been on show
  let peeking = false;                                   // the pointer rests on the clock
  let warned: { tick: number; wait: Action; at: number } | null = null;   // the wait that would kill you, already refused once

  let paused = false, stopped = false, overFor = 0, restFor = 0;
  let ready = script !== null;                           // the ship has dropped out of the jump and the windows are up
  let idleFor = 0, hinted = false, hintAt = deps.hint?.after ?? 0;
  let acc = 0, last = performance.now(), failures = 0;
  let waitedAt = -1;                                     // view.time at which the last beat of waiting ended
  let hasty = false, haste = 1;                          // time may hurry; and how much it does by now
  let shown: Preview | null = null, shownTick = -1;
  let finish!: (m: Moment) => void, fail!: (error: unknown) => void;
  const done = new Promise<Moment>((resolve, reject) => { finish = resolve; fail = reject; });
  /** The one frame object, updated in place. */
  const view: Frame = {
    state, alpha: 0, dt: 0, flow: 0, time: 0, hand, pointer, plane: { x: 0, z: 0 }, hoverBody: null, hoverFile: null, preview: null,
  };

  const moment = (): Moment => ({ opening, state, undo: undoState, actions, lastCommand });
  const openUi = (): void => ui.open(state, { first: deps.first ?? false, ...(deps.place ? { place: deps.place } : {}) });

  stage.open(state, deps.region, ground);
  if (!script) {
    ui.close();
    void stage.cue('arrive').then(() => { if (!stopped) { openUi(); ready = true; } });
  }

  // ------------------------------------------------------------ acting

  function refuse(text: string, at: { x: number; y: number } = pointer): void {
    if (!text) return;
    ui.refuse(text, at.x, at.y);
    sound.ui('refuse');
  }

  function enqueue(a: Action | null): void {
    if (a === queued) return;
    queued = a;
    if (!script) ui.setQueued(a);
  }

  function begin(a: Action): boolean {
    const snapshot = cloneState(state);
    if (!start(state, a)) return false;
    acc = 0;
    // A beat that begins in the very frame the last one ended in: the key, or the button on the clock, is still down.
    hasty = !script && a.type === 'wait' && waitedAt === view.time && uneventful(snapshot, preview(snapshot, a));
    if (!hasty) haste = 1;
    if (!script) {
      if (a.type !== 'wait') undoState = snapshot;
      actions?.push(a);
      warned = null;
      rearmHint(deps.hint?.after ?? 0);
      ui.stopDemo();
      const line = ui.echo(a, snapshot);
      if (a.type !== 'wait') { lastCommand = line; sound.ui('drop'); }
    }
    if (state.events.length) flush(snapshot);
    rested();
    return true;
  }

  function act(order: Action): boolean {
    if (state.over || paused || !ready) return false;
    const a = snapped(order);
    if (!state.act) return obey(a, false);
    enqueue(a);                                          // never swallow an order: it waits its turn
    return true;
  }

  /** Time stands still: do it, or say why not. */
  function obey(a: Action, late: boolean): boolean {
    const c = check(state, a);
    if (!c.ok) { refuse(WHY[c.why] || (late ? 'too late' : '')); return false; }
    if (a.type === 'wait' && !allowed(a)) return false;
    return begin(a);
  }

  /** Waiting costs nothing to order, so it must never kill unasked: the first time it only shows how. */
  function allowed(wait: Action): boolean {
    if (warned?.tick === state.tick || preview(state, wait).end.over !== 'dead') return true;
    warned = { tick: state.tick, wait, at: performance.now() };
    spaceDown = spaceAsked = false;                      // a held key does not count as asking again
    refuse('this kills you', stage.bodySpot(state.youBody) ?? pointer);
    return false;
  }

  /** The world has come to rest, or an action has just begun: both are moments to come back to. */
  function rested(): void {
    if (script) return;
    if (!state.over) { deps.onMoment?.(moment()); return; }
    letGo();
    enqueue(null);
    if (!rewindable()) deps.onOver?.(moment());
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

  const rewindable = (): boolean => undoState !== null && canUndo(undoState, state);

  function rewind(): boolean {
    if (!undoState || !canUndo(undoState, state)) return false;
    state = undoTo(undoState, state);
    undoState = null;
    actions = null;
    warned = null;
    letGo();
    enqueue(null);
    overFor = acc = 0;
    state.events = [];
    stage.open(state, deps.region, ground);
    openUi();
    sound.ui('snap');
    rested();
    return true;
  }

  // ------------------------------------------------------------ what the hand means

  /** The only way out of the hand. */
  function letGo(): boolean {
    if (hand.kind === 'none') return false;
    hand = { kind: 'none' };
    sticky = false;
    return true;
  }

  const putBack = (): void => { if (letGo()) sound.ui('snap'); };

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
    if (hand.kind === 'ship') return body === state.youBody ? null : snapped({ type: 'fly', x: p.x, z: p.z });
    const held = findFile(state, hand.file);
    if (!held) return null;
    const kind = held.file.kind;
    // Throwing a file away takes a real drag: a second click beside everything only means "never mind".
    if (body === null) return kind === 'you' || sticky ? null : snapped({ type: 'drop', file: hand.file, x: p.x, z: p.z });
    const target = bodyById(state, body);
    if (!target) return null;
    const friendly = body === state.youBody || target.freed;
    if (kind === 'sleep' && !friendly) return { type: 'sleep', exe: hand.file, body };
    if (kind === 'rm') {
      const aimed = over?.kind === 'tile' ? over.file : over ? null : picked.file;
      // Among friends rm.exe is cargo like any other file, but nobody wants an update moved around: that one goes.
      if (!friendly || target.files.some((f) => f.id === aimed && f.kind === 'update')) {
        const file = aimed ?? target.files[0]?.id;
        return file === undefined ? null : { type: 'rm', exe: hand.file, file };
      }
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
    fromWindow = over?.kind === 'tile';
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

  /** Pressed and let go on the spot. A file in a window or an arrowhead now waits for a second click. A click on a hull
   *  was only a look, and looking is free. */
  function clicked(): void {
    if (hand.kind === 'ship' || hand.kind === 'file' && !fromWindow) { letGo(); return; }
    const f = hand.kind === 'file' ? findFile(state, hand.file) : null;
    if (f?.file.kind !== 'undo' || f.body.id !== state.youBody) { sticky = true; return; }
    letGo();
    if (!rewind()) refuse('nothing to undo');
  }

  function release(x: number, y: number): void {
    const a = intent(x, y);
    if (!a) { putBack(); return; }
    letGo();
    act(a);
  }

  // ------------------------------------------------------------ input

  const deaf = (): boolean => paused || !ready || state.over !== null;

  const onDown = (e: PointerEvent): void => {
    if (press !== null && e.pointerId !== press) return;
    pointer = { x: e.clientX, y: e.clientY };
    if (deaf()) return;
    if (e.button === 2) { putBack(); return; }
    if (e.button !== 0) return;
    press = e.pointerId;
    if (sticky) return;                                  // the matching pointerup puts it down
    downAt = { x: e.clientX, y: e.clientY, t: performance.now() };
    if (!grab(e.clientX, e.clientY)) return;
    rearmHint(HINT_AGAIN);
    spaceAsked = false;
    warned = null;
    sound.ui('pick');
  };
  const onMove = (e: PointerEvent): void => {
    if (press !== null && e.pointerId !== press) return;
    pointer = { x: e.clientX, y: e.clientY };
    // A mouse reports its second button as a move, and never reports a release that happened over another window.
    if (press === null || e.pointerType !== 'mouse' || (e.buttons & 3) === 1) return;
    press = null;
    putBack();
  };
  const onUp = (e: PointerEvent): void => {
    if (e.pointerId !== press || e.button !== 0) return;
    press = null;
    pointer = { x: e.clientX, y: e.clientY };
    if (deaf() || hand.kind === 'none') return;
    const still = performance.now() - downAt.t < CLICK_MS && Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) < CLICK_PX;
    if (!sticky && still) clicked(); else release(e.clientX, e.clientY);
  };
  const onCancel = (e: PointerEvent): void => { if (e.pointerId === press) { press = null; putBack(); } };

  const typing = (): boolean => document.activeElement instanceof HTMLInputElement;
  const onKey = (e: KeyboardEvent): void => {
    if (typing() || deaf()) return;
    if (e.code === 'Space') e.preventDefault();
    if (e.repeat) return;
    if (e.code === 'Space') {
      if (warned && performance.now() - warned.at < WARNED_MS) return;
      if (sticky) putBack();                             // time was asked for, not this file
      looked = spaceAsked && looked > 0 ? LOOK_HURT : 0; // a second tap during the look means go; starting over would never get there
      spaceDown = true;
      spaceAsked = hand.kind === 'none';                 // remembered in the middle of a drag, it would make letting go cost a beat
    }
    if (e.code === 'KeyJ' || e.code === 'Enter') act({ type: 'jump' });
    if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ' || e.code === 'KeyU') rewind();
  };
  const onKeyUp = (e: KeyboardEvent): void => { if (e.code === 'Space') spaceDown = false; };
  const noMenu = (e: MouseEvent): void => e.preventDefault();
  const onPeek = (on: boolean): void => { peeking = on; };

  /** Nothing is pressed any more: another window or a menu has the player now. */
  function handsOff(): void {
    press = null;
    spaceDown = spaceAsked = false;
    if (!sticky) letGo();
  }

  if (!script) {
    addEventListener('pointerdown', onDown);
    addEventListener('pointermove', onMove);
    addEventListener('pointerup', onUp);
    addEventListener('pointercancel', onCancel);
    addEventListener('keydown', onKey);
    addEventListener('keyup', onKeyUp);
    addEventListener('blur', handsOff);
    addEventListener('contextmenu', noMenu);
    ui.onPeek = onPeek;
  }
  function cleanup(): void {
    removeEventListener('pointerdown', onDown);
    removeEventListener('pointermove', onMove);
    removeEventListener('pointerup', onUp);
    removeEventListener('pointercancel', onCancel);
    removeEventListener('keydown', onKey);
    removeEventListener('keyup', onKeyUp);
    removeEventListener('blur', handsOff);
    removeEventListener('contextmenu', noMenu);
    if (ui.onPeek === onPeek) ui.onPeek = null;
  }

  // ------------------------------------------------------------ the frame

  function advance(dt: number): void {
    if (hasty) haste = Math.min(HASTE, haste + (HASTE - 1) * dt / HASTE_IN);
    acc += dt * haste;
    while (state.act && acc >= TICK_SEC) {
      acc -= TICK_SEC;
      const before = cloneState(state), waiting = state.act.action.type === 'wait';
      tick(state);
      if (waiting && !state.act) waitedAt = view.time;
      flush(before);
      if (!state.act) rested();
    }
    if (state.act) return;
    if (script) { nextInScript(script, dt); return; }
    if (state.over) return;
    if (queued) {
      const next = queued;
      enqueue(null);
      obey(next, true);
      return;
    }
    if (hand.kind === 'none' && (spaceAsked || spaceDown)) runTime(dt);
  }

  function nextInScript(moves: Action[], dt: number): void {
    const next = state.over ? undefined : moves[played];
    if (next) { played++; begin(next); return; }
    if ((restFor += dt) < REPLAY_REST) return;
    state = cloneState(opening);
    played = acc = restFor = 0;
    stage.open(state, deps.region, ground);
  }

  /** SPACE: a fresh press first shows what a beat of waiting does, then time runs for as long as the key is down. */
  function runTime(dt: number): void {
    if ((looked === 0 || !spaceAsked) && !allowed(WAIT)) return;   // once a press, and before every beat of a long one
    if (spaceAsked && warned === null) {
      const me = bodyById(state, state.youBody), forecast = shown?.action === WAIT ? shown : null;
      const hurts = me?.files.some((f) => (forecast?.burns.get(f.id) ?? Infinity) <= BEAT) ?? false;
      if ((looked += dt) < (hurts ? LOOK_HURT : LOOK)) return;
    }
    spaceAsked = false;
    begin(WAIT);
  }

  function refreshPreview(): void {
    // What you hold can burn or be stolen while time runs. A file in the beam is only on its way.
    if (hand.kind === 'file' && !findFile(state, hand.file) && state.act?.lifted?.id !== hand.file) putBack();
    if (hand.kind === 'arrow' && !bodyById(state, hand.body)) putBack();
    const a = state.act || state.over || !ready ? null
      : hand.kind !== 'none' ? intent(pointer.x, pointer.y)
      : warned ? warned.wait
      : peeking || spaceAsked ? WAIT : null;
    if (!a) { shown = null; return; }
    if (shown && shownTick === state.tick && view.state === state && sameAction(shown.action, a)) return;
    shown = preview(state, a);
    shownTick = state.tick;
  }

  function rearmHint(after: number): void {
    idleFor = 0;
    hintAt = after;
    hinted = false;
  }

  function offerHint(dt: number): void {
    if (!deps.hint || !ready || hinted || state.act || state.over || hand.kind !== 'none' || warned) return;
    if ((idleFor += dt) < hintAt) return;
    hinted = true;
    const hint = deps.hint.next(state);
    if (hint) ui.demo(hint);
  }

  function step(now: number): void {
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    if (!paused) {
      view.time += dt;
      if (ready) advance(dt);
      const want = state.act ? 1 : 0;
      view.flow += (want - view.flow) * Math.min(1, dt * (want ? 14 : 7));
      if (state.over) overFor += dt;
      offerHint(dt);
    }
    refreshPreview();
    const over = hand.kind === 'none' ? ui.hit(pointer.x, pointer.y) : null;
    const picked = stage.pick(pointer.x, pointer.y);
    view.state = state;
    view.dt = paused ? 0 : dt;
    view.hand = hand;
    view.pointer = pointer;
    view.preview = shown;
    view.alpha = state.act ? Math.min(1, acc / TICK_SEC) : 0;
    view.plane = stage.toPlane(pointer.x, pointer.y);
    view.hoverBody = over ? over.kind === 'chrome' ? null : over.body : picked.body;
    view.hoverFile = over ? over.kind === 'tile' ? over.file : null : picked.file;
    stage.frame(view);
    if (!script) ui.frame(view);
    sound.frame(view);
    deps.onFrame?.(state);
    if (script || !state.over || overFor < (state.over === 'dead' ? LAST_LOOK : 0.05)) return;
    // An undo.exe aboard is a second life: the move that killed you never happened.
    if (state.over === 'dead' && rewind()) return;
    stopped = true;
    leave();
  }

  /** The next frame is asked for first, so one exception costs a frame and not the game. */
  const frame = (now: number): void => {
    if (stopped) return;
    requestAnimationFrame(frame);
    try {
      step(now);
      failures = 0;
    } catch (error) {
      if (!failures++) console.error('a frame of the battle failed', error);
      if (failures < MAX_FAILURES) return;
      stop();
      fail(error);
    }
  };

  /** The closing cue. The stage has to be kept drawing while it plays, in real time whatever the display's rate. */
  function leave(): void {
    cleanup();
    ui.close();
    let playing = true, before = performance.now();
    Object.assign(view, { alpha: 0, flow: 1, hand: { kind: 'none' }, hoverBody: null, hoverFile: null, preview: null } satisfies Partial<Frame>);
    const loop = (now: number): void => {
      if (!playing) return;
      requestAnimationFrame(loop);
      view.dt = Math.min(0.05, Math.max(0, (now - before) / 1000));
      view.time += view.dt;
      before = now;
      stage.frame(view);
    };
    requestAnimationFrame(loop);
    void stage.cue(state.over === 'dead' ? 'death' : deps.entry ? 'home' : 'jump').then(() => {
      playing = false;
      finish(moment());
    });
  }

  function stop(): void {
    stopped = true;
    cleanup();
    if (!script) ui.close();
  }

  requestAnimationFrame((now) => { last = now; frame(now); });

  return {
    done, act, moment, stop,
    get state() { return state; },
    get settled() { return state.over !== null; },
    cancel() {
      if (hand.kind !== 'none') { putBack(); return true; }
      if (!queued) return false;
      enqueue(null);
      sound.ui('snap');
      return true;
    },
    pause(on) {
      paused = on;
      if (!on) return;
      handsOff();
      letGo();
      peeking = false;
    },
  };
}
