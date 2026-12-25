import type { Frame } from '../src/game/contracts';
import { buildStage, createStage } from '../src/render/stage';
import { greedy } from '../src/sim/bots';
import { encounter, opener, type NodeKind } from '../src/sim/encounters';
import { BEAT } from '../src/sim/files';
import { newRun } from '../src/sim/run';
import { cloneState, start, tick } from '../src/sim/step';
import type { State } from '../src/sim/types';
import { placeholderFx, placeholderHulls } from './world.placeholder';

// dev/world.html?region=0..3&kind=fight|flare|low|entry|boss|opener|idle&seed=7&beats=12&flow=1&lights=3000&auto=1
//   beats   play this many beats with the greedy bot before the first picture
//   ships=blocks   plain stand-ins instead of the real hulls and effects
//   at      pretend this many beats have passed (for the end of an entry, or the last beats before a flare)
//   auto    run in real time (otherwise only window.__advance(seconds) moves anything)
// In the console: __advance(s), __cue('jump', s): start a cue and stop s seconds into it, __stage.

const q = new URLSearchParams(location.search);
const region = Number(q.get('region') ?? 0), kind = q.get('kind') ?? 'opener', seed = Number(q.get('seed') ?? 7);
const fleet = newRun('dev', '1.0').fleet;
const make = (): State => (kind === 'opener' || kind === 'idle' ? opener(fleet)
  : encounter({ kind: kind as NodeKind, level: Number(q.get('level') ?? 5), seed, ...(kind === 'boss' ? { boss: 'carrier' as const } : {}) }, fleet, []));

const host = document.getElementById('app')!;
const stage = q.get('ships') === 'blocks' ? buildStage(host, placeholderHulls, placeholderFx, () => undefined) : createStage(host);
stage.auto = false;
let state = make(), carry = 0, time = 0;
const bot = greedy();
let flow = Number(q.get('flow') ?? 1);
const frame: Frame = {
  state, alpha: 0, dt: 0, flow, time: 0, hand: { kind: 'none' }, pointer: { x: innerWidth / 2, y: innerHeight / 2 }, plane: { x: 0, z: 0 }, hoverBody: null, hoverFile: null, preview: null,
};

/** One rule tick, with the bot choosing whenever the player would. */
function step(): void {
  if (state.over) return;
  if (!state.act) start(state, q.get('wait') ? { type: 'wait', beats: 1 } : bot.pick(state));
  const before = cloneState(state);
  tick(state);
  const list = state.events;
  state.events = [];
  stage.events(list, state, before);
}

function advance(seconds: number): number {
  const dt = 1 / 30;
  for (let t = 0; t < seconds - 1e-6; t += dt) {
    if (kind !== 'idle' && flow > 0.5) {
      carry += dt * BEAT * 1.6;                    // ticks: a bit over one and a half beats a second
      while (carry >= 1) { carry--; step(); }
    }
    time += dt;
    Object.assign(frame, { state, dt, time, flow, alpha: flow > 0.5 ? carry : 0 });
    stage.paint = t + dt >= seconds - 1e-6;             // software WebGL is slow: only the last picture is drawn
    stage.frame(frame);
  }
  return state.tick / BEAT;
}

if (kind === 'idle') stage.idle(region, Number(q.get('lights') ?? 0));
else {
  stage.open(state, region, { entry: kind === 'entry' });
  for (let i = Number(q.get('beats') ?? 0) * BEAT; i > 0; i--) step();
}
if (q.get('at')) {
  state.tick = Number(q.get('at')) * BEAT;
  if (state.entry) state.entry.next = state.tick + 12;
}
advance(Number(q.get('settle') ?? 0.1));

Object.assign(window, {
  __stage: stage, __advance: advance, __state: () => state,
  __flow: (v: number) => { flow = v; },
  __cue: (name: 'arrive' | 'jump' | 'hop' | 'death' | 'home', seconds: number) => { void stage.cue(name); return advance(seconds); },
});
if (q.get('auto')) {
  let last = performance.now();
  const loop = (now: number): void => { requestAnimationFrame(loop); const s = Math.min(0.1, (now - last) / 1000); last = now; advance(Math.max(1 / 30, s)); };
  requestAnimationFrame(loop);
}
