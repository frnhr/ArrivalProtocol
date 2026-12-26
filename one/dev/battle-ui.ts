import type { Frame, Hand, ScreenSpot, Sound, Stage } from '../src/game/contracts';
import { runBattle } from '../src/game/battle';
import { greedy } from '../src/sim/bots';
import { encounter, opener, type Ship } from '../src/sim/encounters';
import { BEAT, HULLS } from '../src/sim/files';
import { preview } from '../src/sim/preview';
import { arrowIndex, bodyById, cloneState, isWhite, newState, start, tick } from '../src/sim/step';
import type { Action, Body, ComboId, Event, FileKind, State } from '../src/sim/types';
import { createBattleUi } from '../src/ui/battle';

// Dev page of the battle UI, over a flat stand-in for the 3D stage.
//   ?scene=opener|fight|crowd|boss|carrier|swarm|entry|flare|thief|traced|fused|all   a still that window.__advance(seconds) moves on
//   ?scene=auto     the greedy bot plays a level-6 fight in real time
//   ?scene=play     the real game loop with your pointer
//   &stage=real     over the real 3D stage

const params = new URLSearchParams(location.search);
const scene = params.get('scene') ?? 'opener';
const app = document.getElementById('app')!;

// ------------------------------------------------------------ a flat stage with the real camera's geometry

function flatStage(host: HTMLElement): Stage {
  const canvas = document.createElement('canvas');
  canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
  host.append(canvas);
  const ctx = canvas.getContext('2d')!;
  const W = innerWidth, H = innerHeight;
  canvas.width = W; canvas.height = H;
  const tilt = (50 * Math.PI) / 180, focal = H * 1.6, dist = focal / 30;
  const cy = H * 0.55;
  const toScreen = (x: number, z: number, y = 0): { x: number; y: number; k: number } => {
    const depth = dist - z * Math.cos(tilt) - y * Math.sin(tilt), k = focal / depth;
    return { x: W / 2 + x * k, y: cy + (z * Math.sin(tilt) - y * Math.cos(tilt)) * k, k };
  };
  let state: State | null = null;
  const spot = (b: Body): { x: number; y: number; r: number; visible: boolean } => {
    const p = toScreen(b.x, b.z);
    return { x: p.x, y: p.y, r: HULLS[b.hull].r * p.k, visible: true };
  };
  const arrow = (b: Body): { x: number; y: number } | null => {
    const t = bodyById(state!, b.target);
    if (!t || arrowIndex(b) < 0) return null;
    const p = spot(b), q = spot(t), d = Math.hypot(q.x - p.x, q.y - p.y) || 1;
    return { x: p.x + ((q.x - p.x) / d) * (p.r + 46), y: p.y + ((q.y - p.y) / d) * (p.r + 46) };
  };
  const toPlane = (sx: number, sy: number): { x: number; z: number } => {
    const v = sy - cy, z = (v * dist) / (focal * Math.sin(tilt) + v * Math.cos(tilt));
    return { x: (sx - W / 2) * (dist - z * Math.cos(tilt)) / focal, z };
  };
  function draw(): void {
    const sea = ctx.createLinearGradient(0, 0, 0, H);
    sea.addColorStop(0, '#0b2036'); sea.addColorStop(0.17, '#1d5c74'); sea.addColorStop(0.2, '#ffe1a8'); sea.addColorStop(0.23, '#3aa7a8'); sea.addColorStop(0.6, '#1f8a93'); sea.addColorStop(1, '#0f5268');
    ctx.fillStyle = sea;
    ctx.fillRect(0, 0, W, H);
    ctx.lineCap = 'round';
    for (let i = 0; i < 46; i++) {
      ctx.strokeStyle = `rgba(240,250,250,${0.06 + (i % 5) * 0.035})`;
      ctx.lineWidth = 8 + (i % 7) * 7;
      const x = (i * 397) % W, y = 200 + ((i * 211) % 700);
      ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + 90, y - 26, x + 170 + (i % 4) * 40, y + 8); ctx.stroke();
    }
    for (const b of state!.bodies) {
      const p = spot(b), a = arrow(b), t = bodyById(state!, b.target);
      const dir = t ? Math.atan2(toScreen(t.x, t.z).y - p.y, toScreen(t.x, t.z).x - p.x) : b.id === state!.youBody ? 0 : Math.PI;
      ctx.save();
      ctx.translate(p.x, p.y); ctx.rotate(dir);
      ctx.fillStyle = b.id === state!.youBody ? '#58707c' : isWhite(b) ? '#d8dfe6' : b.freed ? '#7c6a58' : '#6d6157';
      ctx.strokeStyle = 'rgba(6,14,22,.65)'; ctx.lineWidth = 3;
      ctx.beginPath();
      if (HULLS[b.hull].ship) ctx.roundRect(-p.r * 1.3, -p.r * 0.5, p.r * 2.6, p.r, [p.r * 0.2, p.r * 0.45, p.r * 0.45, p.r * 0.2]);
      else ctx.arc(0, 0, p.r * 0.9, 0, 7);
      ctx.fill(); ctx.stroke();
      ctx.restore();
      if (a) {
        ctx.strokeStyle = ctx.fillStyle = '#ff3b4e'; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(a.x, a.y); ctx.stroke();
        ctx.beginPath(); ctx.arc(a.x, a.y, 8, 0, 7); ctx.fill();
      }
    }
  }
  const at = (id: number): Body | undefined => state?.bodies.find((b) => b.id === id);
  const instant = (): Promise<void> => Promise.resolve();
  return {
    element: canvas,
    open(s) { state = s; draw(); },
    events() { /* the flat stage shows states only */ },
    frame(f) { state = f.state; draw(); },
    bodySpot(id) { const b = at(id); return b ? spot(b) : null; },
    fileSpot: () => null,
    arrowSpot(id) { const b = at(id), a = b && arrow(b); return a ? { ...a, r: 12, visible: true } : null; },
    toPlane, toScreen,
    pick(x, y) {
      let body: number | null = null, head: number | null = null;
      for (const b of state?.bodies ?? []) {
        const p = spot(b), a = arrow(b);
        if (Math.hypot(p.x - x, p.y - y) < p.r) body = b.id;
        if (a && Math.hypot(a.x - x, a.y - y) < 14) head = b.id;
      }
      return { body, file: null, arrow: head, gate: false };
    },
    cue: instant, idle() { /* not a menu */ }, setQuality() { /* flat */ }, dim() { /* flat */ }, portrait: async () => '', film() { throw new Error('no film here'); }, setReducedMotion() { /* flat */ },
  };
}

/** The real stage is drawn once per picture, not once per step. */
let paint: (on: boolean) => void = () => { /* the flat stage is quick */ };
async function realStage(): Promise<Stage> {
  const { createStage } = await import('../src/render/stage');
  const real = createStage(app);
  real.auto = false;                                     // only __advance moves it: software WebGL is slow
  paint = (on) => { real.paint = on; };
  return real;
}
interface Photo { url: string; spots: [number, ScreenSpot | null, ScreenSpot | null][] }
function photoStage(photo: Photo): Stage {
  const flat = flatStage(app), at = new Map(photo.spots.map(([id, body, arrow]) => [id, { body, arrow }]));
  const picture = document.createElement('img');
  picture.src = photo.url;
  picture.style.cssText = 'position:absolute;inset:0;width:100%;height:100%';
  flat.element.after(picture);
  return { ...flat, bodySpot: (id) => at.get(id)?.body ?? flat.bodySpot(id), arrowSpot: (id) => at.get(id)?.arrow ?? null };
}
const photo = (window as { __photo?: Photo }).__photo;
const stage = photo ? photoStage(photo) : params.get('stage') === 'real' ? await realStage() : flatStage(app);
const ui = createBattleUi(app, stage);
ui.setInstall(Number(params.get('install') ?? 34));
ui.setPeople(Number(params.get('people') ?? 0));

// ------------------------------------------------------------ states

const TUG: Ship = { hull: 'tug', name: 'TUG', files: ['plate', 'gun', 'plate', 'you'], crew: 0 };
const RICH: Ship = { hull: 'barge', name: 'BARGE', files: ['plate', 'shield', 'clock', 'gun', 'you'], crew: 140 };
const MATES: Ship[] = [{ hull: 'liner', name: 'LINER', files: ['plate', 'plate', 'engine'], crew: 420 }, { hull: 'lancer', name: 'LANCER', files: ['gun', 'engine'], crew: 90 }];

/** A fleet late in a run, as the review's crowded fights had it. */
const LATE: Ship[] = [
  { hull: 'tug', name: 'TUG', files: ['plate', 'shield', 'gun', 'engine', 'you'], crew: 0 },
  { hull: 'lancer', name: 'LANCER', files: ['gun', 'plate', 'plate'], crew: 120 }, { hull: 'liner', name: 'LINER', files: ['plate', 'plate', 'gun', 'plate', 'plate'], crew: 420 },
];

const OPENINGS: Record<string, () => State> = {
  crowd: () => encounter({ kind: 'fight', level: 8, seed: Number(params.get('seed') ?? 12345) }, LATE, []),
  carrier: () => encounter({ kind: 'boss', boss: 'carrier', level: 9, seed: 3 }, LATE, []),
  /** A hook one beat from your top file, and a flare behind it. */
  thief: () => {
    const s = newState({
      you: { hull: 'tug', files: ['plate', 'gun', 'engine', 'you'], x: -9, z: 1 },
      others: [
        { hull: 'needle', name: 'MAGPIE', files: ['hook', 'plate', 'update'], x: 4, z: -5, crew: 60 },
        { hull: 'lancer', name: 'TWIN', files: ['gun', 'plate', 'gun', 'update'], x: 9, z: 4, crew: 120 },
        { hull: 'moon', files: ['plate', 'plate', 'mass'], x: 0, z: 6 },
        { hull: 'tug', name: 'WRECK', files: ['plate', 'sleep'], x: -8, z: -6.5 },
      ],
      gate: 20, flare: { period: 80, next: 26, dx: 0.4, dz: -0.9 },
      waves: [{ at: 30, bodies: [{ hull: 'lancer', name: 'TWIN', files: ['gun', 'plate', 'gun', 'update'], x: 13, z: 6, crew: 120 }] },
        { at: 120, bodies: [1, 2, 3, 4].map((i) => ({ hull: 'drone' as const, files: ['engine' as const], x: i, z: 8 })) }],
    });
    s.bodies[1]!.files[0]!.t = 8;
    s.bodies[0]!.files[1]!.fresh = true;
    return s;
  },
  /** One more touch and the trace lands. */
  traced: () => { const s = OPENINGS['crowd']!(); s.trace = 70; s.traceFrom = s.bodies.find(isWhite)!.id; return s; },
  /** The bomb is in their ship. */
  fused: () => {
    const s = opener([TUG]), lancer = s.bodies.find((b) => b.name === 'LANCER')!, missile = s.bodies.find((b) => b.hull === 'missile')!;
    const bomb = missile.files.shift()!;
    lancer.files.unshift({ ...bomb, t: 23 });
    return s;
  },
  opener: () => opener([TUG]),
  fight: () => encounter({ kind: 'fight', level: 6, seed: 11 }, [RICH, MATES[0]!], []),
  boss: () => encounter({ kind: 'boss', boss: 'server', level: 9, seed: 3 }, [RICH, ...MATES], []),
  swarm: () => encounter({ kind: 'swarm', level: 7, seed: 5 }, [RICH, ...MATES], []),
  flare: () => encounter({ kind: 'flare', level: 5, seed: 8 }, [RICH, ...MATES], []),
  entry: () => encounter({ kind: 'entry', level: 9, seed: 2 }, [RICH, ...MATES], []),
};
/** Every icon there is, in five folders. */
const ALL: () => State = () => newState({
  you: { hull: 'carrier', files: ['plate', 'rail', 'proxy', 'rm', 'sleep', 'undo', 'you', 'update'], x: -9, z: 0 },
  others: [
    { hull: 'warden', files: ['shield', 'fan', 'gun', 'lock', 'update'], x: 6, z: -6, crew: 220 },
    { hull: 'foundry', files: ['clock', 'forge', 'zip', 'launcher', 'link', 'hook'], x: 9, z: 4, crew: 800, freed: true },
    { hull: 'station', name: 'DERELICT', files: ['copy', 'mass', 'bomb', 'engine'], x: -2, z: 5, ttl: 9 },
  ],
  gate: 20,
});

let state = scene === 'all' ? ALL() : (OPENINGS[scene] ?? OPENINGS['opener']!)();
let hand: Hand = { kind: 'none' }, peek = false;
let pointer = { x: 700, y: 820 };
let aimAt: ((s: State) => Action | null) | null = null;   // what the held thing is over
let acc = 0, flow = 0, time = 0;
const TICK = 0.056;

function frame(dt: number): void {
  time += dt;
  acc = state.act ? acc + dt : 0;
  while (state.act && acc >= TICK) {
    acc -= TICK;
    const before = cloneState(state);
    tick(state);
    const list = state.events;
    state.events = [];
    stage.events(list, state, before);
    ui.events(list, state);
  }
  flow += ((state.act ? 1 : 0) - flow) * Math.min(1, dt * 8);
  const over = hand.kind === 'none' ? ui.hit(pointer.x, pointer.y) : null;
  const a: Action | null = state.act ? null : aimAt ? aimAt(state) : peek ? { type: 'wait', beats: 1 } : null;
  const f: Frame = {
    state, alpha: state.act ? acc / TICK : 0, dt, flow, time, hand, pointer, plane: stage.toPlane(pointer.x, pointer.y),
    hoverBody: over && over.kind !== 'chrome' ? over.body : stage.pick(pointer.x, pointer.y).body,
    hoverFile: over?.kind === 'tile' ? over.file : null,
    preview: a ? preview(state, a) : null,
  };
  stage.frame(f);
  ui.frame(f);
}

ui.onPeek = (on) => { peek = on; };
ui.onCommand = (a) => act(a);
ui.onJump = () => { if (state.tick < state.gateAt) ui.refuse('gate dark', pointer.x, pointer.y); };

const body = (name: string): Body => state.bodies.find((b) => b.name === name && b.id !== state.youBody) ?? state.bodies.find((b) => b.name === name)!;
const file = (b: Body, kind: FileKind): number => b.files.find((f) => f.kind === kind)!.id;
function act(a: Action): void {
  ui.echo(a, state);
  if (!start(state, a)) throw new Error('refused');
  stage.events(state.events, state, state);
  ui.events(state.events, state);
  state.events = [];
}

Object.assign(window, {
  /** Move the picture on by some seconds, in real frames' worth of steps. */
  __advance(seconds: number) { paint(false); for (let t = 0; t < seconds; t += 1 / 60) frame(1 / 60); paint(true); frame(1 / 60); return state.tick; },
  /** Carry `kind` from one body over a point; `to` names the body it would land in, or null for open space. */
  __hold(from: string, kind: FileKind, to: string | null, index: number, x: number, y: number) {
    const id = file(body(from), kind);
    hand = { kind: 'file', file: id };
    pointer = { x, y };
    aimAt = () => (to === null ? { type: 'drop', file: id, ...stage.toPlane(x, y) } : { type: 'move', file: id, to: body(to).id, index });
  },
  /** Hold every running CSS animation at one moment (ms), to look at it. */
  __at(ms: number) { for (const a of document.getAnimations()) { a.pause(); a.currentTime = ms; } },
  /** Software WebGL is too slow to photograph together with the UI. This takes the 3D picture and where everything is
   *  in it; a second page given it as window.__photo shows the UI over the still. */
  __photo() {
    frame(1 / 60);
    const url = stage.element.querySelector('canvas')!.toDataURL('image/jpeg', 0.95);
    return { url, spots: state.bodies.map((b) => [b.id, stage.bodySpot(b.id), stage.arrowSpot(b.id)]) };
  },
  __let() { const a = aimAt?.(state); hand = { kind: 'none' }; aimAt = null; if (a) act(a); },
  __mv(from: string, kind: FileKind, to: string, index = 0) { act({ type: 'move', file: file(body(from), kind), to: body(to).id, index }); },
  __wait(beats: number) { act({ type: 'wait', beats }); },
  __point(x: number, y: number) { pointer = { x, y }; },
  /** The middle of a file's tile, or of anything on the page. */
  __at_tile(name: string, kind: FileKind) { const r = document.querySelector(`[data-file="${file(body(name), kind)}"]`)!.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; },
  __spot(selector: string) { const r = document.querySelector(selector)!.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; },
  __queue(a: Action | null) { ui.setQueued(a); },
  __combo(id: ComboId, name: string) { ui.events([{ k: 'combo', id, body: body(name).id }], state); },
  __event(e: Event) { ui.events([e], state); },
  __tap() { ui.demo('gate'); },
  __demo(from: string, kind: FileKind, to: string | null) { ui.demo({ file: file(body(from), kind), to: to === null ? null : body(to).id }); },
  __state: () => state, __ui: ui, __stage: stage,
});

const mute: Sound = { unlock() {}, events() {}, frame() {}, scene() {}, ui() {}, setVolume() {} };
if (scene === 'play') {
  const battle = runBattle(OPENINGS[params.get('level') ?? 'opener']!(), { stage, ui, sound: mute, region: 0, entry: false });
  ui.onJump = () => battle.act({ type: 'jump' });
  ui.onCommand = (a) => battle.act(a);
} else {
  if (scene === 'auto') {
    state = cloneState(OPENINGS['fight']!());
    const bot = greedy();
    let rest = 0, last = performance.now();
    const loop = (now: number): void => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      rest += dt;
      if (!state.act && !state.over && rest > 0.9) { act(bot.pick(state)); rest = -BEAT * TICK; }
      frame(dt);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }
  stage.open(state, Number(params.get('region') ?? 0));
  ui.open(state, { first: scene === 'opener', place: params.get('place') ?? 'THE LONG COLD/Onyx' });
  frame(1 / 60);
}
