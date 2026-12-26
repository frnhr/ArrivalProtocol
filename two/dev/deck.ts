import '../src/ui/kit';
import type { DeckHost, Pick } from '../src/app/types';
import { apply, createMission, forecast, why, type Action, type Event, type FileKind, type MissionSetup, type State, type Tile } from '../src/sim';
import { newCampaign } from '../src/story/campaign';
import { setup } from '../src/story/setups';
import { nextPrompt } from '../src/story/prompts';
import { createDeckUi } from '../src/ui/deck';
import { Picture } from './deck-picture';
import type { DeckView, Hover } from '../src/app/types';

const query = new URLSearchParams(location.search);
const picture = new Picture(document.querySelector('canvas')!);
const campaign = newCampaign(7);
campaign.ship = Number(query.get('ship') ?? 0);
const kits: FileKind[][] = [['light', 'motor', 'air', 'eye'], ['light', 'motor', 'air'], ['motor', 'light', 'air']];
const mission: MissionSetup = setup(campaign, campaign.roster.slice(0, 3).map((p, i) => ({ person: p.id, files: kits[i]! })));

let state: State = createMission(mission);
/** ?real puts the 3D deck behind the windows instead of the stand-in. */
let view: DeckView | null = null;
let paint = (): void => {};
if (query.has('real')) {
  const [{ WebGLRenderer }, { createDeckView }] = await Promise.all([import('three'), import('../src/view')]);
  const canvas = document.querySelector('canvas')!;
  const renderer = new WebGLRenderer({ canvas: canvas.cloneNode() as HTMLCanvasElement });
  canvas.after(renderer.domElement);
  renderer.setSize(innerWidth, innerHeight, false);
  const v = createDeckView(renderer, renderer.domElement);
  await v.load(state);
  view = v;
  paint = () => v.render();
}
const hover: Hover = { who: null, walk: null, over: null, link: null, aim: null, forecast: null };
let before: State | null = null;
let selected: string | null = state.units.find((u) => u.kind === 'crew')?.id ?? null;
let busy = false;
let last: Event[] = [];

const helmet = view?.helmet ?? document.createElement('canvas');
if (!view) { helmet.width = 504; helmet.height = 284; }
function drawHelmet(): void {
  if (view) return;
  const g = helmet.getContext('2d')!;
  const u = state.units.find((x) => x.id === selected);
  g.fillStyle = '#060707'; g.fillRect(0, 0, 504, 284);
  const lamp = g.createRadialGradient(262, 150, 4, 262, 150, 190);
  const on = u?.lamp ? 0.5 : 0.1;
  lamp.addColorStop(0, `rgba(190,186,170,${on})`); lamp.addColorStop(1, 'rgba(20,20,20,0)');
  g.fillStyle = lamp; g.fillRect(0, 0, 504, 284);
  g.strokeStyle = 'rgba(0,0,0,.7)'; g.lineWidth = 3;
  g.strokeRect(182, 72, 160, 150); g.beginPath(); g.moveTo(0, 0); g.lineTo(182, 72); g.moveTo(504, 0); g.lineTo(342, 72); g.moveTo(0, 284); g.lineTo(182, 222); g.moveTo(504, 284); g.lineTo(342, 222); g.stroke();
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const host: DeckHost = {
  state: () => state,
  selected: () => selected,
  select: (id) => { selected = id; view?.select(id); drawHelmet(); const u = state.units.find((x) => x.id === id); if (u) center(u.at); },
  why: (a) => why(state, a),
  forecast: (a) => forecast(state, a),
  async act(a) {
    const r = apply(state, a);
    before = a.t === 'walk' && !r.events.some((e) => e.t === 'see' || e.t === 'file') ? state : null;
    host.undo = before ? () => { state = before!; before = null; host.undo = null; ui.sync(); } : null;
    busy = true;
    last = r.events;
    ui.sync();
    if (view) await view.play(r.events, r.state, (e) => ui.event(e));
    else for (const e of r.events) { ui.event(e); if (!query.has('fast') && e.t !== 'walk') await wait(160); }
    state = r.state;
    busy = false;
    drawHelmet();
    ui.sync();
    help();
  },
  undo: null,
  hover: (h) => { Object.assign(picture.hover, h); Object.assign(hover, h); view?.setHover(hover); },
  pick: (x, y) => (view ? view.pick(x, y) : picture.pick(state, x, y)),
  project: (of) => (view ? view.project(of) : picture.project(state, of)),
  focus: (of) => { view?.focus(of); const p = of?.t === 'unit' ? state.units.find((u) => u.id === of.id)?.at : of?.t === 'tile' ? of.at : null; if (p) center(p); },
  helmet,
  busy: () => busy,
  sound: () => {},
  menu: () => { console.log('menu'); },
  turn: (q) => { view?.turn(q); picture.quarter = (picture.quarter + q + 4) % 4; },
  zoom: (d) => { view?.zoom(d); picture.k = Math.max(34, Math.min(90, picture.k * (d > 0 ? 0.92 : 1.08))); },
  skip: () => view?.skip(),
  pan: (dx, dy) => { view?.pan(dx, dy); picture.x -= dx / picture.k; picture.y -= dy / picture.k / 0.72; },
};
const center = (t: Tile) => { picture.x = t[0] + 0.5; picture.y = t[1]; };
const ui = createDeckUi(document.getElementById('ui')!, host);
const help = () => ui.prompt(query.has('quiet') ? null : nextPrompt(state, last, [])?.text ?? null);
if (selected) host.select(selected);
help();
drawHelmet();
let t0 = performance.now();
const frame = (t: number) => { const dt = Math.min(0.1, (t - t0) / 1000); if (view) { view.update(dt); paint(); } else picture.draw(state); ui.update(dt); t0 = t; requestAnimationFrame(frame); };
requestAnimationFrame(frame);

export interface DeckDev { state(): State; set(f: (s: State) => void): void; act(a: Action): Promise<void>; ui: typeof ui; at(p: Pick): { x: number; y: number } | null; select(id: string): void; focus(t: Tile): void }
const dev: DeckDev = {
  state: () => state,
  set(f) { const s = structuredClone(state); s.deck = state.deck; f(s); state = s; view?.sync(state); ui.sync(); },
  act: (a) => host.act(a),
  ui,
  at: (p) => host.project(p),
  select: (id) => { host.select(id); ui.sync(); },
  focus: (t) => { center(t); view?.focus({ t: 'tile', at: t }); },
};
(window as unknown as { dev: DeckDev }).dev = dev;
