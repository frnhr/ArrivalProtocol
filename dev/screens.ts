import '../src/ui/tokens.css';
import { greedy, play } from '../src/sim/bots';
import type { State } from '../src/sim/types';
import { choices, newRun, openNode, settle, UNLOCKABLE, type Outcome, type Run } from '../src/sim/run';
import { deathScreen, homeScreen, hullSvg, mapScreen, openingFilm, outcomeCard, pauseMenu, settingsPanel, STAMPS, stampHtml, titleScreen, type ScreenOpts } from '../src/ui/screens';
import type { StageHandle } from '../src/render/stage';
import { takeOverClock } from '../src/ui/screens/clock';
import { paintPlanet } from '../src/ui/screens/starmap';
import type { ComboId, HullKind } from '../src/sim/types';

// Every screen with states from real battles: dev/screens.html?show=map&nodes=5&seed=abc
//   show    title film map outcome patch death home pause settings hulls   (or `flow`: the whole loop, played by hand)
//   nodes   how many systems the greedy bot has already played
//   stage   the real 3D world behind, with its portraits, film set and title ship
//   save daily patches starts ship   what the game would pass in: a run on file, a daily run, hulls to pick, the title's ship
//   install=100   the bar as it stands on the map
//   manual  stop the clock; then window.__advance(seconds) steps every animation
const q = new URLSearchParams(location.search);
const show = q.get('show') ?? 'title', seed = q.get('seed') ?? 'abc', nodes = Number(q.get('nodes') ?? 0);
const host = document.getElementById('app')!;
const log = (...x: unknown[]): void => console.log('[screens]', ...x);
const landed = 48_210;
const opts: ScreenOpts = { reducedMotion: q.has('reduced') };
let stage: StageHandle | null = null;
let muted = false;
const onMute = (): boolean => (muted = !muted);
const w = window as unknown as Record<string, unknown>;
if (q.has('manual')) w.__advance = takeOverClock();

/** A painted stand-in for the 3D stage, or with ?stage the real one (slow without a GPU). */
async function backdrop(region: number): Promise<void> {
  if (q.has('stage')) {
    const [{ buildStage }, { createHulls }, { createFx }] = await Promise.all([import('../src/render/stage'), import('../src/render/hulls'), import('../src/render/fx')]);
    stage = buildStage(host, createHulls, createFx, () => undefined);
    stage.idle(region, landed, show === 'title' && q.has('ship') ? { ship: { hull: 'tug', files: ['plate', 'plate', 'engine', 'you'] } } : {});
    opts.portrait = stage.portrait;
    return;
  }
  host.style.background = 'radial-gradient(1px 1px at 20% 12%, #fff, transparent), radial-gradient(1px 1px at 70% 8%, #fff, transparent), linear-gradient(#050a16, #0b1830)';
  const c = document.createElement('canvas');
  paintPlanet(c, 900, region, 8);
  c.style.cssText = 'position:absolute;width:3000px;left:50%;top:16%;transform:translateX(-50%)';
  host.append(c);
}

let last: Outcome | null = null, before = 0;
/** Fly a node with the greedy bot; if it dies there, hand over what a careful player would have: the opening board, won. */
function battle(run: Run, id: number): Outcome {
  const n = run.nodes[id]!;
  const s = openNode(run, n);
  const r = play(s, greedy(), 30);
  let end: State = r.end;
  if (end.over !== 'jumped') {
    log('the bot died at', n.name);
    end = { ...s, over: 'jumped', tick: s.gateAt, combos: ['return', 'trojan'] };
    for (const b of end.bodies) if (b.files.some((f) => f.kind === 'update')) { b.files = b.files.filter((f) => f.kind !== 'update'); b.freed = true; }
  }
  before = run.install;
  return settle(run, n, end);
}
function played(count: number): Run {
  const run = newRun(seed, '1.3');
  for (let i = 0; i < count; i++) { const c = choices(run); last = battle(run, c[i % c.length]!.id); }
  return run;
}

const pause = { ...opts, place: 'Gale / TIDEWATER', files: ['plate', 'gun', 'engine', 'you'] as const, people: 1840, install: 31 };
const menu = async (): Promise<'stay' | 'leave'> => {
  for (;;) {
    const c = await pauseMenu(host, pause);
    if (c !== 'settings') return c === 'quit' ? 'leave' : 'stay';
    await openSettings();
  }
};
const settings = { music: 0.7, effects: 0.9, muted: false, reducedMotion: false, quality: 'auto' as const };
const openSettings = (): Promise<void> => settingsPanel(host, settings, { ...opts, onChange: (s) => log(s), onEraseSave: () => log('erased') });

const CHANGELOG = 'ARRIVAL PROTOCOL 1.3\n[######X......] 6 of 13 systems\n1,110 people home, 540 lost\nBest trick: Return to sender x3\nLast command: mv you.ai tug/\nUpdated by: TWIN / gun.sys';

/** Where the stage would draw the title's ship. */
const bobbing = (): { x: number; y: number; r: number; visible: boolean } => ({ x: 300 + Math.sin(performance.now() / 900) * 8, y: 580 + Math.cos(performance.now() / 700) * 6, r: 90, visible: true });

async function main(): Promise<void> {
  await backdrop(show === 'home' ? 3 : Number(q.get('region') ?? 0));
  const title = (quick = false): Promise<string> => titleScreen(host, { ...opts, version: '1.3', peopleLanded: landed, quick, muted, onMute,
    ...(q.has('ship') ? { shipSpot: stage ? () => stage!.bodySpot(1) : bobbing } : {}),
    save: q.has('save') ? { version: '1.3', install: 25, people: 1840, systems: 4 } : null, daily: { label: '26 Dec', state: (q.get('daily') || 'new') as 'new' | 'running' | 'done', people: 7030 }, found: { n: 3, of: 9 },
    ship: { name: 'TUG', files: ['plate', 'plate', 'engine', 'you'] } });
  if (show === 'title') log(await title());
  if (show === 'film') await openingFilm(host, stage ? { ...opts, film: stage.film() } : opts);
  if (show === 'map') {
    const run = played(nodes);
    w.__run = run;
    if (q.has('install')) run.install = Number(q.get('install'));
    if (q.has('daily')) run.daily = '2026-12-26';
    log('went to', await mapScreen(host, run, { ...opts, installBefore: before, onMenu: menu, muted, onMute, ...(q.has('starts') ? { starts: { owned: ['tug', 'mule'], locked: 2 }, onStart: (id) => log('flies', id) } : {}) }));
  }
  if (show === 'outcome' || show === 'patch') {
    const run = played(Math.max(1, nodes));
    const o = last!;
    if (show === 'patch') { o.patches = ['returns']; run.patches = ['returns']; } else o.patches = [];
    if (q.has('rich')) { o.combos = (q.get('rich') || 'return,trojan,trojan,crossfire').split(',') as ComboId[]; }
    await outcomeCard(host, o, run, { ...opts, installBefore: before });
  }
  if (show === 'death') {
    const run = played(nodes);
    log(await deathScreen(host, run, { ...opts, nextVersion: '1.4', changelog: CHANGELOG, killer: 'TWIN / gun.sys', lastCommand: 'mv you.ai tug/', choices: [{ kind: 'file', file: UNLOCKABLE[0]! }, { kind: 'start', id: 'dart' }, { kind: 'file', file: 'forge' }] }));
  }
  if (show === 'home') {
    const run = played(nodes);
    run.combos = { return: 4, trojan: 2, crossfire: 1, hijack: 1, chain: 3, eviction: 1, regift: 1, lastsecond: 2 };
    run.done = 'home'; run.safe = 3140; run.install = 88; run.battles = 13; run.beats = 412; run.seconds = 1711;
    await homeScreen(host, run, { ...opts, total: landed + 3140, nextVersion: '1.4', changelog: CHANGELOG, choices: [{ kind: 'file', file: UNLOCKABLE[0]! }, { kind: 'start', id: 'dart' }, { kind: 'file', file: 'forge' }] });
  }
  if (show === 'pause') log(await pauseMenu(host, pause));
  if (show === 'settings') await openSettings();
  if (show === 'hulls') {
    const kinds: HullKind[] = ['tug', 'lancer', 'barge', 'needle', 'liner', 'warden', 'carrier', 'foundry', 'server', 'station', 'drone', 'missile', 'rock', 'moon', 'loose'];
    const sheet = document.createElement('div');
    sheet.style.cssText = 'position:absolute;inset:0;background:#16222c;display:grid;grid-template-columns:repeat(8,1fr);gap:14px;padding:16px;align-items:center;font-size:12px';
    sheet.innerHTML = (['mine', 'freed', 'rival'] as const).flatMap((t) => kinds.map((k) => `<div>${hullSvg(k, t)}${k}</div>`)).join('')
      + (Object.keys(STAMPS) as ComboId[]).map((id) => stampHtml(id)).join('');
    host.append(sheet);
  }
  if (show === 'flow') {
    let choice = await title();
    while (choice === 'settings' || choice === 'install') { if (choice === 'settings') await openSettings(); choice = await title(choice === 'settings'); }
    await openingFilm(host, opts);
    const run = newRun(seed, '1.3');
    while (!run.done) {
      const id = await mapScreen(host, run, { ...opts, installBefore: before, onMenu: menu });
      if (id === null) return;
      await outcomeCard(host, battle(run, id), run, { ...opts, installBefore: before });
    }
    await homeScreen(host, run, { ...opts, total: landed, nextVersion: '1.4', changelog: CHANGELOG, choices: [] });
  }
}
void main();
