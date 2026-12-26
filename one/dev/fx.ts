import '@fontsource/jetbrains-mono';
import * as THREE from 'three';
import type { Frame, Hand } from '../src/game/contracts';
import { createFx } from '../src/render/fx';
import { lightHulls } from '../src/render/materials';
import { Post } from '../src/render/post';
import type { HullLayer, RenderCtx } from '../src/render/types';
import { createWorld } from '../src/render/world';
import { greedy } from '../src/sim/bots';
import { encounter, opener } from '../src/sim/encounters';
import { HULLS } from '../src/sim/files';
import { preview } from '../src/sim/preview';
import { bodyById, cloneState, newState, start, tick } from '../src/sim/step';
import type { Action, Body, Event, FileKind, State } from '../src/sim/types';

// Effects on their own page. ?scene=<name> opens a battle, ?clean hides the buttons, ?hulls=real loads the real ships.
// window.fx has a hook for every effect; window.__advance(seconds) steps the world without waiting for real time.

const query = new URLSearchParams(location.search);
if (query.has('clean')) document.body.classList.add('clean');

const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
renderer.toneMapping = THREE.NoToneMapping;
document.body.prepend(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, 1, 1, 400);
const tilt = THREE.MathUtils.degToRad(50);
const aimAt = new THREE.Vector3(0.6, 0, -1.6);
const home = new THREE.Vector3(0, Math.sin(tilt), Math.cos(tilt)).multiplyScalar(52).add(aimAt);
camera.position.copy(home);
camera.lookAt(aimAt);

let shake = 0, hold = 0;
const post = new Post(renderer);
const ctx: RenderCtx = {
  scene, camera, renderer, sun: new THREE.Vector3(-0.4, 0.62, -0.67).normalize(),
  quality: query.get('q') === 'low' ? 'low' : 'high', reducedMotion: query.has('calm'),
  shake: (n) => { shake = Math.max(shake, n); },
  hitStop: (ms) => { hold = Math.max(hold, ms / 1000); },
  flash: (n, color = '#ffffff') => { const c = new THREE.Color(color); post.flash.set(c.r, c.g, c.b, Math.max(post.flash.w, n)); },
};

const world = createWorld(ctx);
world.setRegion(Number(query.get('region') ?? 0));
lightHulls(Number(query.get('region') ?? 0));

// ------------------------------------------------------------------ hulls: a stand-in until the real ones are there

const COLORS: Partial<Record<FileKind, string>> = {
  you: '#3fe0ff', update: '#f4f8ff', plate: '#b9ad97', engine: '#7d6a5c', gun: '#8a4a36', rail: '#6d5a78', launcher: '#6b7a55',
  hook: '#a58a4a', bomb: '#c2542e', shield: '#8fb3ad', forge: '#94603a', mass: '#3d3a4c',
};

function standIn(): HullLayer {
  const group = new THREE.Group();
  const bodies = new Map<number, THREE.Group>();
  const parts = new Map<number, THREE.Object3D>();
  const box = new THREE.BoxGeometry(1, 0.7, 1), ball = new THREE.IcosahedronGeometry(1, 1);
  const material = (color: string): THREE.Material => new THREE.MeshStandardMaterial({ color, roughness: 0.7, metalness: 0.1, flatShading: true });
  const paint = new Map<string, THREE.Material>();
  const coat = (color: string): THREE.Material => { let m = paint.get(color); if (!m) paint.set(color, m = material(color)); return m; };
  const part = (kind: FileKind): THREE.Mesh => new THREE.Mesh(box, coat(COLORS[kind] ?? '#5d6b70'));
  const facing = (b: Body, s: State): THREE.Vector3 => {
    const t = bodyById(s, b.target);
    return t ? new THREE.Vector3(t.x - b.x, 0, t.z - b.z).normalize() : new THREE.Vector3(b.id === s.youBody ? 1 : -1, 0, 0);
  };
  return {
    group,
    open() { for (const g of bodies.values()) group.remove(g); bodies.clear(); parts.clear(); },
    events() { /* the stand-in only shows the state */ },
    warm: () => true,
    frame(f) {
      const seen = new Set<number>();
      for (const b of f.state.bodies) {
        seen.add(b.id);
        let g = bodies.get(b.id);
        if (!g) { bodies.set(b.id, g = new THREE.Group()); group.add(g); }
        const key = b.files.map((x) => x.id).join() + b.freed;
        const r = HULLS[b.hull].r;
        if (g.userData['key'] !== key) {
          g.userData['key'] = key;
          g.clear();
          const stone = b.hull === 'rock' || b.hull === 'moon';
          const hull = new THREE.Mesh(stone ? ball : box, coat(stone ? '#8a7a68' : '#565c66'));
          if (stone) hull.scale.setScalar(r * 0.9); else hull.scale.set(r * 2, 0.7, r * 0.5);
          if (b.hull !== 'loose') g.add(hull);
          b.files.forEach((x, i) => {
            const m = part(x.kind);
            const n = b.files.length, size = Math.min(0.85, (r * 1.7) / n);
            m.scale.setScalar(size); m.position.set(r * (0.75 - (1.5 * i) / n), 0.55, 0);
            g!.add(m); parts.set(x.id, m);
          });
        }
        g.position.set(b.x, 0, b.z);
        const d = facing(b, f.state);
        g.rotation.y = Math.atan2(-d.z, d.x);
        g.updateMatrixWorld(true);
      }
      for (const [id, g] of bodies) if (!seen.has(id)) { group.remove(g); bodies.delete(id); }
    },
    partAt: (id, out) => { const m = parts.get(id); return m?.parent?.parent ? m.getWorldPosition(out) : null; },
    bodyAt: (id, out) => { const g = bodies.get(id); return g ? out.copy(g.position) : null; },
    noseOf: (id, out) => { const g = bodies.get(id); return g ? out.set(1, 0, 0).applyQuaternion(g.quaternion) : null; },
    pick: () => null,
    partModel: (kind) => part(kind),
    dispose() { group.removeFromParent(); },
  };
}

/** ?hulls=real shows the ships themselves; without it these effects can be worked on while hulls.ts is broken. */
async function realHulls(): Promise<HullLayer> {
  const { createHulls } = await import('../src/render/hulls');
  return createHulls(ctx);
}

const hulls = query.get('hulls') === 'real' ? await realHulls() : standIn();
scene.add(hulls.group);
const fx = createFx(ctx, hulls);
world.locate = (id, out) => hulls.bodyAt(id, out);

// ------------------------------------------------------------------ the driver

let state: State = opener([{ hull: 'tug', name: 'TUG', files: ['plate', 'gun', 'engine', 'you'], crew: 12 }]);
let alpha = 0, flow = 0, time = 0, bot: ReturnType<typeof greedy> | null = null;
let hand: Hand = { kind: 'none' }, plane = { x: 0, z: 0 }, plan: Frame['preview'] = null;
const TICK = 0.045;                // seconds per tick: a beat is a little under half a second

function layers(fn: (l: { events(e: Event[], s: State, b: State): void; frame(f: Frame): void; open(s: State): void }) => void): void {
  fn(world); fn(hulls); fn(fx);
}

function open(s: State): void {
  state = s; alpha = 0; flow = 0; time = 0; hand = { kind: 'none' }; plan = null;
  layers((l) => l.open(s));
  step(0.001);
}

function emit(list: Event[], before = state): void { layers((l) => l.events(list, state, before)); }

function act(a: Action): boolean {
  const before = cloneState(state);
  const ok = start(state, a);
  const list = state.events; state.events = [];
  if (list.length) emit(list, before);
  hand = { kind: 'none' }; plan = null;
  return ok;
}

function step(dt: number): void {
  hold = Math.max(0, hold - dt);
  const d = hold > 0 ? dt * 0.05 : dt;
  if (!state.act && bot && !state.over) { const a = bot.pick(state); if (!act(a)) act({ type: 'wait', beats: 1 }); }
  if (state.act) {
    alpha += d / TICK;
    while (alpha >= 1 && state.act) {
      alpha--;
      const before = cloneState(state);
      tick(state);
      const list = state.events; state.events = [];
      if (list.length) emit(list, before);
    }
  }
  if (!state.act) alpha = 0;
  flow += ((state.act ? 1 : 0) - flow) * (1 - Math.exp(-d * 12));
  time += d;
  const f: Frame = { state, alpha, dt: d, flow, time, hand, pointer: { x: 0, y: 0 }, plane, hoverBody: null, hoverFile: null, preview: plan };
  layers((l) => l.frame(f));
  shake = Math.max(0, shake - dt * 1.8);
  post.flash.w = Math.max(0, post.flash.w - dt * 1.6);
}

const right = new THREE.Vector3(), up = new THREE.Vector3(), forward = new THREE.Vector3();
function draw(): void {
  const k = ctx.reducedMotion ? 0 : shake * shake * 0.6;
  camera.position.copy(home).add(right.set((Math.random() - 0.5) * k, (Math.random() - 0.5) * k, 0));
  post.flow = flow; post.haze = world.haze;
  post.render(scene, camera, time);
}

function resize(): void {
  const w = innerWidth, h = innerHeight;
  renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  camera.position.copy(home); camera.updateMatrixWorld(true);
  camera.matrixWorld.extractBasis(right, up, forward);
  forward.negate();
  const tanY = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  world.rest({ pos: home.clone(), right: right.clone(), up: up.clone(), forward: forward.clone(), tanX: tanY * camera.aspect, tanY }, w, h);
  post.resize(renderer.domElement.width, renderer.domElement.height, 4);
}
addEventListener('resize', resize);
resize();

// ------------------------------------------------------------------ scenes and hooks

const TUG = { hull: 'tug' as const, name: 'TUG', files: ['plate', 'gun', 'engine', 'you'] as FileKind[], crew: 12 };
const duel = (): State => newState({
  you: { hull: 'tug', files: ['plate', 'gun', 'plate', 'engine', 'you'], x: -10, z: 1 }, gate: 20,
  others: [
    { hull: 'lancer', files: ['plate', 'gun', 'plate', 'update'], x: 6, z: -5, crew: 120 },
    { hull: 'barge', files: ['plate', 'launcher', 'bomb', 'update'], x: 11, z: 3, crew: 200 },
    { hull: 'liner', files: ['plate', 'plate', 'update'], x: 2, z: 6, crew: 420, freed: false },
    { hull: 'rock', files: ['bomb'], x: 0, z: -1 },
  ],
});
/** Everything that announces itself: a wave two beats off, a flare one and a half, you behind a moon, and one of each to lose. */
const omens = (): State => {
  const s = newState({
    you: { hull: 'tug', files: ['plate', 'gun', 'engine', 'you'], x: -9, z: 3 }, gate: 20,
    others: [
      { hull: 'moon', files: ['mass'], x: -10.5, z: -3.5 },
      { hull: 'needle', name: 'MAGPIE', files: ['hook', 'plate', 'update'], x: 1, z: 6.5, crew: 60 },
      { hull: 'warden', name: 'VAULT', files: ['bomb', 'lock', 'gun', 'update'], x: 7, z: -5, crew: 180 },
      { hull: 'lancer', files: ['gun', 'plate'], x: 12, z: 5, crew: 120, freed: true },
      { hull: 'rock', files: ['plate'], x: -3.5, z: 1.5 }, { hull: 'loose', files: ['clock'], x: -1.5, z: -2.5 },
    ],
  });
  s.flare = { period: 80, next: 15, dx: -0.35, dz: -0.94 };
  s.waves = [{ at: 17, bodies: [{ hull: 'lancer', name: 'RAILER', files: ['plate', 'rail', 'plate', 'update'], x: 14, z: -2, crew: 120 }, { hull: 'drone', files: ['engine'], x: 1.5, z: -7 }] }];
  s.bodies.find((b) => b.name === 'MAGPIE')!.files[0]!.t = 12;
  s.bodies.find((b) => b.name === 'VAULT')!.files[0]!.t = 25;
  return s;
};
const SCENES: Record<string, () => State> = {
  duel, omens,
  opener: () => opener([TUG]),
  fight: () => encounter({ kind: 'fight', level: 5, seed: 4 }, [TUG, { hull: 'lancer', name: 'LANCER', files: ['gun', 'plate'], crew: 90 }], []),
  swarm: () => encounter({ kind: 'swarm', level: 5, seed: 7 }, [TUG], []),
  boss: () => encounter({ kind: 'boss', boss: 'server', level: 8, seed: 2 }, [TUG], []),
  entry: () => encounter({ kind: 'entry', level: 9, seed: 2 }, [TUG, { hull: 'liner', name: 'LINER', files: ['plate', 'plate'], crew: 420 }], []),
};

const white = (nth = 0): Body => state.bodies.filter((b) => b.files.some((f) => f.kind === 'update'))[nth]!;
const you = (): Body => bodyById(state, state.youBody)!;
const fileOf = (b: Body, kind: FileKind): number => b.files.find((f) => f.kind === kind)!.id;

function pretend(...list: Event[]): void { emit(list, cloneState(state)); }

/** Hold a file over a place and look at the future it makes. */
function holdFile(file: number, x: number, z: number, action: Action): void {
  hand = { kind: 'file', file }; plane = { x, z }; plan = preview(state, action);
}

const hooks: Record<string, () => void> = {
  steal: () => { const w = white(); act({ type: 'move', file: fileOf(w, 'gun'), to: state.youBody, index: 0 }); },
  evict: () => { const w = white(); act({ type: 'drop', file: fileOf(w, 'update'), x: 1, z: -7 }); },
  hop: () => { const w = white(2); act({ type: 'move', file: fileOf(you(), 'you'), to: w.id, index: 0 }); },
  gift: () => act({ type: 'move', file: fileOf(white(1), 'bomb'), to: white(0).id, index: 0 }),
  hold: () => { const w = white(); holdFile(fileOf(w, 'gun'), -8.5, 2.5, { type: 'move', file: fileOf(w, 'gun'), to: state.youBody, index: 0 }); },
  fly: () => { hand = { kind: 'ship' }; plane = { x: -4, z: 6 }; plan = preview(state, { type: 'fly', x: -4, z: 6 }); },
  aim: () => { hand = { kind: 'arrow', body: white().id }; plane = { x: 10, z: 2 }; plan = preview(state, { type: 'aim', body: white().id, target: white(1).id }); },
  think: () => { plan = preview(state, { type: 'wait', beats: 2 }); },
  /** The future of a flight past everything loose, and of a hook that takes `you`: made up, so it can be seen on any board. */
  gather: () => {
    hand = { kind: 'ship' }; plane = { x: 3, z: 1 };
    const p = preview(state, { type: 'fly', x: 3, z: 1 });
    for (const b of state.bodies.filter((o) => o.hull === 'rock' || o.hull === 'loose')) {
      const f = b.files[0]!;
      p.events.push({ at: 8, event: { k: 'steal', from: b.id, to: state.youBody, file: f.id, kind: f.kind, scoop: true } });
    }
    const w = white();
    p.events.push({ at: 12, event: { k: 'steal', from: state.youBody, to: w.id, file: fileOf(you(), 'you'), kind: 'you' } }, { at: 12, event: { k: 'hop', from: state.youBody, to: w.id } });
    plan = p;
  },
  letgo: () => { hand = { kind: 'none' }; plan = null; },
  boom: () => pretend({ k: 'boom', x: 0, z: -1, r: 2.6, from: 0 }),
  chain: () => pretend({ k: 'boom', x: 0, z: -1, r: 2.6, from: 0 }, { k: 'boom', x: 4, z: 2, r: 2.6, from: 0 }, { k: 'boom', x: 7, z: -3, r: 2.6, from: 0 }),
  shatter: () => pretend({ k: 'shatter', body: -1, hull: 'barge', x: 11, z: 3 }),
  rock: () => pretend({ k: 'shatter', body: -1, hull: 'rock', x: 0, z: -1 }),
  shot: () => pretend({ k: 'shot', from: white().id, to: state.youBody, x: you().x, z: you().z, rail: false }, { k: 'hit', body: state.youBody, cause: 'shot' }, { k: 'burn', body: state.youBody, file: you().files[0]!.id, kind: 'plate', index: 0 }),
  mine: () => pretend({ k: 'shot', from: state.youBody, to: white().id, x: white().x, z: white().z, rail: false }),
  rail: () => pretend({ k: 'shot', from: white().id, to: state.youBody, x: you().x, z: you().z, rail: true }),
  pop: () => pretend({ k: 'pop', body: white().id }),
  redirect: () => pretend({ k: 'redirect', from: state.youBody, to: white(1).id }),
  freed: () => pretend({ k: 'freed', body: white().id, crew: 420 }),
  infected: () => pretend({ k: 'infected', body: white().id }),
  eaten: () => pretend({ k: 'eaten', body: state.youBody, file: you().files[1]!.id, kind: 'gun' }),
  forged: () => pretend({ k: 'forged', body: white().id, file: white().files[0]!.id }),
  scoop: () => {
    for (const b of state.bodies.filter((o) => o.hull === 'rock' || o.hull === 'loose')) {
      const before = cloneState(state), f = b.files.shift()!;
      you().files.unshift(f);
      emit([{ k: 'steal', from: b.id, to: state.youBody, file: f.id, kind: f.kind, scoop: true }], before);
    }
  },
  lit: () => {
    const w = white(1), f = w.files.find((o) => o.kind === 'bomb')!;
    f.t = 30;
    pretend({ k: 'lit', body: w.id, file: f.id });
  },
  sleep: () => { white().asleep = 60; pretend({ k: 'sleep', body: white().id }); },
  lost: () => {
    const before = cloneState(state), b = state.bodies.find((o) => o.hull === 'liner') ?? white();
    state.bodies = state.bodies.filter((o) => o !== b);
    emit([{ k: 'shatter', body: b.id, hull: b.hull, x: b.x, z: b.z }, { k: 'lost', body: b.id, crew: b.crew, x: b.x, z: b.z }], before);
  },
  scorch: () => pretend({ k: 'scorch' }),
  fall: () => pretend({ k: 'fall', body: white(2).id }),
  trace: () => { state.traceFrom = white().id; state.trace = Math.min(state.traceMax - 1, state.trace + 25); },
  wait: () => { act({ type: 'wait', beats: 4 }); },
  bot: () => { bot = bot ? null : greedy(); },
};
/** A claw needs its owner to hold a hook that is due, so set one up. */
hooks['claw'] = () => {
  const w = white(), f = w.files[0]!;
  f.kind = 'hook'; f.t = 1;
  pretend({ k: 'shot', from: w.id, to: state.youBody, x: you().x, z: you().z, rail: false },
    { k: 'steal', from: state.youBody, to: w.id, file: you().files[0]!.id, kind: 'plate' });
};

const bar = document.querySelector('#bar')!;
for (const [name, run] of [...Object.entries(SCENES).map(([n, make]) => [`[${n}]`, () => open(make())] as const), ...Object.entries(hooks)]) {
  const button = document.createElement('button');
  button.textContent = name;
  button.onclick = run;
  bar.append(button);
}

declare global { interface Window { fx: unknown; __advance(seconds: number): void } }
let manual = query.has('manual');
window.fx = { ...hooks, act, open: (name: string) => open(SCENES[name]!()), holdFile, get state() { return state; }, get draws() { return renderer.info.render.calls; },
  /** Milliseconds of script per frame this layer costs, over `n` frames of the running battle. */
  cost(n = 300) {
    let spent = 0;
    const real = fx.frame;
    fx.frame = (f) => { const t = performance.now(); real(f); spent += performance.now() - t; };
    for (let i = 0; i < n; i++) step(1 / 60);
    fx.frame = real;
    return spent / n;
  } };
/** Step in small frames, draw only the last one, and stop the clock there. */
window.__advance = (seconds) => {
  manual = true;
  for (let left = seconds; left > 0; left -= 1 / 60) step(Math.min(left, 1 / 60));
  renderer.info.reset();
  draw();
};

renderer.info.autoReset = false;
open(SCENES[query.get('scene') ?? 'duel']!());
// ?do=steal:0.9,boom:0.2 runs hooks in turn, each followed by that many seconds.
for (const [name, seconds] of (query.get('do') ?? '').split(',').filter(Boolean).map((x) => x.split(':'))) {
  hooks[name!]!();
  if (seconds) window.__advance(Number(seconds));
}
draw();
let last = performance.now();
renderer.setAnimationLoop(() => {
  const now = performance.now(), dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (manual) return;
  renderer.info.reset();
  step(dt);
  draw();
});
