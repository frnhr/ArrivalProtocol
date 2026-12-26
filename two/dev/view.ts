import * as THREE from 'three';
import type { Hover, Pick } from '../src/app/types';
import { newCampaign, seedOf, setup } from '../src/story';
import { apply, createMission, forecast, walkable, why } from '../src/sim';
import type { Action, Event, State, Tile } from '../src/sim';
import { createDeckView } from '../src/view';

const q = new URLSearchParams(location.search), canvas = document.getElementById('c') as HTMLCanvasElement;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.setSize(innerWidth, innerHeight, false);
const view = createDeckView(renderer, canvas, { grey: q.has('grey') });
document.getElementById('h')!.append(view.helmet);
let campaign = newCampaign(Number(q.get('seed') ?? 5));
campaign = { ...campaign, ship: Number(q.get('ship') ?? 0) };
void seedOf;
const pack = campaign.roster.slice(0, 3).map((p) => ({ person: p.id, files: ['light', 'motor', 'air'] as const }));
let state: State = createMission(setup(campaign, pack.map((p) => ({ person: p.person, files: [...p.files] }))));
const log: Event[] = [];
let sel = state.units.find((u) => u.kind === 'crew')!.id;
let hover: Hover = { who: null, walk: null, over: null, link: null, aim: null, forecast: null };
const setHover = (h: Partial<Hover>): void => { hover = { ...hover, ...h }; view.setHover(hover); };
const act = async (a: Action): Promise<string | null> => {
  const no = why(state, a);
  if (no) return no;
  const s = apply(state, a);
  log.push(...s.events);
  await view.play(s.events, s.state, () => undefined);
  state = s.state;
  return null;
};
/** Plays events that did not come from the rules, to look at a scene on demand. */
const stage = async (events: Event[], change: (s: State) => void): Promise<void> => {
  const next = structuredClone(state);
  next.deck = state.deck;
  change(next);
  await view.play(events, next, () => undefined);
  state = next;
};
const put = (change: (s: State) => void): void => { const n = structuredClone(state); n.deck = state.deck; change(n); state = n; view.sync(state); };
const reach = (who: string): Tile[] => walkable(state, who).map((w) => w.at);
const path = (who: string, to: Tile): Tile[] | null => walkable(state, who).find((w) => w.at[0] === to[0] && w.at[1] === to[1])?.path ?? null;
declare global { interface Window { dev: unknown } }
await view.load(state);
view.select(sel);
const t = document.getElementById('t')!;
let manual = q.has('still'), last = performance.now();
const tick = (dt: number): void => { view.update(dt); view.render(); };
const loop = (now: number): void => {
  requestAnimationFrame(loop);
  if (manual) return;
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  tick(dt);
  const s = view.stats();
  t.textContent = `${state.deck.ship} turn ${state.turn}  ${(1 / Math.max(dt, 0.001)).toFixed(0)} fps  ${s.calls} calls  ${s.triangles} tri  ${s.lights} lamps`;
};
requestAnimationFrame(loop);
window.dev = {
  view, THREE, log, act, stage, put, reach, path, setHover, forecast: () => forecast(state, null), renderer,
  state: () => state,
  select: (w: string) => { sel = w; view.select(w); },
  manual: (on: boolean) => { manual = on; last = performance.now(); },
  tick,
  /** Runs `secs` of time, painting only the last frame. */
  run: async (secs: number, dt = 1 / 30) => { for (let k = 0; k < secs; k += dt) { view.update(dt); await Promise.resolve(); await new Promise((r) => setTimeout(r, 0)); } view.render(); },
};
let drag: [number, number] | null = null, over: Pick = null;
canvas.addEventListener('pointerdown', (e) => { if (e.button) drag = [e.clientX, e.clientY]; });
addEventListener('pointerup', () => { drag = null; });
canvas.addEventListener('contextmenu', (e) => e.preventDefault());
canvas.addEventListener('pointermove', (e) => {
  if (drag) { view.pan(e.clientX - drag[0], e.clientY - drag[1]); drag = [e.clientX, e.clientY]; return; }
  over = view.pick(e.clientX, e.clientY);
  setHover({ who: sel, over, walk: { tiles: reach(sel), path: over?.t === 'tile' ? path(sel, over.at) : null }, forecast: forecast(state, null) });
});
canvas.addEventListener('click', () => { view.skip(); if (over?.t === 'tile') void act({ t: 'walk', who: sel, to: over.at }); else if (over?.t === 'unit') { if (state.units.find((u) => u.id === (over as { id: string }).id)?.kind === 'crew') { sel = (over as { id: string }).id; view.select(sel); } else void act({ t: 'shoot', who: sel, target: over.id }); } });
canvas.addEventListener('wheel', (e) => view.zoom(e.deltaY * 0.001));
addEventListener('keydown', (e) => { if (e.key === 'q') view.turn(-1); if (e.key === 'e') view.turn(1); if (e.key === 'Enter') void act({ t: 'end' }); });
document.body.dataset.ready = '1';
