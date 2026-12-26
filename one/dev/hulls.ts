import '@fontsource/jetbrains-mono';
import * as THREE from 'three';
import { greedy } from '../src/sim/bots';
import { encounter, opener, type NodeSpec, type Ship } from '../src/sim/encounters';
import { BEAT, FILES, HULLS } from '../src/sim/files';
import { preview } from '../src/sim/preview';
import { bodyById, cloneState, newState, start, tick } from '../src/sim/step';
import type { Action, BodySeed, FileKind, State } from '../src/sim/types';
import type { Frame } from '../src/game/contracts';
import { createHulls } from '../src/render/hulls';
import { createPortraits } from '../src/render/portrait';
import { lightHulls } from '../src/render/materials';
import type { RenderCtx } from '../src/render/types';

// Dev bench for the hulls track.  ?view=law|portraits|marks|ships|bosses|small|files|states|battle  &region=0..3  &zoom=1.5  &live=1
// stage=1 puts the same thing in the game's real stage (planet, effects, post) instead of this bench's painted sky.
// Time stands still unless live=1: call __advance(seconds) to move it, and __act(action) to do something first.

const query = new URLSearchParams(location.search);
const view = query.get('view') ?? 'battle';
const region = Number(query.get('region') ?? 0);
const zoom = Number(query.get('zoom') ?? 1);
document.getElementById('nav')!.innerHTML = ['law', 'portraits', 'marks', 'ships', 'bosses', 'small', 'files', 'states', 'battle'].map((v) => `<a href="?view=${v}&live=1">${v}</a>`).join('');

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(devicePixelRatio);
renderer.toneMapping = THREE.NeutralToneMapping;      // what the stage's post pass does
document.body.append(renderer.domElement);

const scene = new THREE.Scene();
// Something like the planet: brightness and colour matter here, not beauty.
const skies = [['#2f8fa0', '#0f4f66', '#e9dcae'], ['#9a4a2c', '#4a1d17', '#ffb98a'], ['#8d86c9', '#4a4688', '#dfe4ff'], ['#3f8f6d', '#1d5a72', '#f2f4e6']][region]!;
const paper = document.createElement('canvas');
paper.width = 1024; paper.height = 640;
const pen = paper.getContext('2d')!;
const wash = pen.createLinearGradient(0, 0, 0, 640);
wash.addColorStop(0, '#050a14'); wash.addColorStop(0.12, '#0a1626'); wash.addColorStop(0.16, skies[2]!); wash.addColorStop(0.24, skies[0]!); wash.addColorStop(1, skies[1]!);
pen.fillStyle = wash; pen.fillRect(0, 0, 1024, 640);
for (let i = 0; i < 90; i++) {
  pen.fillStyle = `rgba(255,255,255,${0.02 + (i % 5) * 0.012})`;
  pen.beginPath(); pen.ellipse((i * 397) % 1024, 150 + ((i * 211) % 490), 60 + (i % 7) * 22, 6 + (i % 4) * 4, 0.1, 0, 7); pen.fill();
}
scene.background = new THREE.CanvasTexture(paper);
scene.background.colorSpace = THREE.SRGBColorSpace;

const camera = new THREE.PerspectiveCamera(32, innerWidth / innerHeight, 1, 300);
const tilt = (50 * Math.PI) / 180, far = 52 / zoom, focus = new THREE.Vector3(Number(query.get('x') ?? 0), 0, Number(query.get('z') ?? 0));
camera.position.set(focus.x, Math.sin(tilt) * far, focus.z + Math.cos(tilt) * far);
camera.lookAt(focus);
camera.updateMatrixWorld();

const ctx: RenderCtx = {
  scene, camera, renderer, sun: new THREE.Vector3(-0.42, 0.66, -0.62).normalize(), quality: 'high', reducedMotion: false,
  shake: () => undefined, hitStop: () => undefined, flash: () => undefined,
};
lightHulls(region);
const hulls = createHulls(ctx);
scene.add(hulls.group);

const tug: Ship = { hull: 'tug', name: 'TUG', files: ['plate', 'plate', 'engine', 'you'], crew: 40 };
const labels: { text: string; at: THREE.Vector3 }[] = [];

function gallery(rows: (BodySeed & { label?: string })[]): State {
  const s = newState({ you: rows[0]!, others: rows.slice(1), gate: 99 });
  // Everyone stands in profile, not at each other's throats.
  for (const b of s.bodies) if (view === 'law' || view === 'marks' || b.id === s.youBody || b.freed) b.target = null;
  rows.forEach((r) => labels.push({ text: r.label ?? r.name ?? HULLS[r.hull].name, at: new THREE.Vector3(r.x, 0, r.z + (HULLS[r.hull].r + 1.1)) }));
  return s;
}

function build(): State {
  if (view === 'law') {
    // The colour law side by side: the update's ships in the upper rows, the people's below them, nobody's and yours last.
    const rows: { files: FileKind[]; freed: boolean; crew: number; z: number; tag: string }[] = [
      { files: ['plate', 'gun', 'plate', 'update'], freed: false, crew: 1, z: -5.6, tag: 'white' },
      { files: ['plate', 'gun', 'plate'], freed: true, crew: 1, z: -0.4, tag: 'freed' },
      { files: ['plate', 'gun', 'plate'], freed: false, crew: 0, z: 5.2, tag: 'nobody' },
    ];
    const hulls: [BodySeed['hull'], number, number][] = [['lancer', -12.6, 120], ['barge', -4.6, 160], ['liner', 4.6, 420], ['warden', 12.8, 180]];
    return gallery([
      { hull: 'tug', files: ['plate', 'plate', 'engine', 'you'], x: 0, z: 9.6, crew: 40, label: 'yours' },
      ...rows.flatMap((r) => hulls.map(([hull, x, crew]) => ({ hull, files: r.files.slice(), x, z: r.z, crew: r.crew * crew, freed: r.freed, label: `${hull} (${r.tag})` }))),
    ]);
  }
  if (view === 'marks') {
    // Everyone who wears an insignia. The upper two rows are announced for now, so ghosts can be looked at too: &ghosts=1.
    const named: [string, BodySeed['hull'], FileKind[], number, number][] = [
      ['VAULT', 'warden', ['plate', 'lock', 'gun', 'plate', 'update'], -11.5, -6], ['PRINTER', 'warden', ['plate', 'clock', 'forge', 'update'], -3.8, -6],
      ['HYDRA', 'warden', ['plate', 'fan', 'gun', 'update'], 3.8, -6], ['VOODOO', 'warden', ['link', 'plate', 'gun', 'update'], 12.5, -6],
      ['TWIN', 'lancer', ['gun', 'plate', 'gun', 'update'], -11.5, 0.5], ['RAILER', 'lancer', ['plate', 'rail', 'plate', 'update'], -3.8, 0.5],
      ['GATLING', 'lancer', ['clock', 'gun', 'plate', 'update'], 4.4, 0.5], ['HASTY', 'barge', ['clock', 'launcher', 'plate', 'update'], 12.8, 0.5],
      ['ARSENAL', 'liner', ['gun', 'gun', 'plate', 'gun', 'update'], -10.5, 7], ['MAGPIE', 'needle', ['hook', 'plate', 'update'], -1.5, 7], ['RAMMER', 'needle', ['engine', 'plate', 'update'], 5.5, 7],
    ];
    const seeds = named.map(([name, hull, files, x, z]): BodySeed => ({ name, hull, files, x, z, crew: 150 }));
    const tug: BodySeed = { hull: 'tug', files: ['plate', 'plate', 'engine', 'you'], x: 13, z: 7.5, crew: 40 };
    if (!query.get('ghosts')) return gallery([tug, ...seeds]);
    const s = gallery([tug]);
    s.waves = [{ at: 5, bodies: seeds }];
    return s;
  }
  if (view === 'ships') {
    return gallery([
      { hull: 'tug', files: ['you'], x: -300, z: 0 },
      { hull: 'tug', files: ['plate', 'plate', 'engine', 'gun'], x: -12, z: -5, crew: 40, freed: true, label: 'tug (freed)' },
      { hull: 'lancer', files: ['plate', 'gun', 'plate', 'update'], x: -3, z: -5, crew: 120 },
      { hull: 'barge', files: ['launcher', 'plate', 'update'], x: 6, z: -5, crew: 160 },
      { hull: 'needle', files: ['hook', 'plate', 'update'], x: 13.5, z: -5, crew: 60 },
      { hull: 'liner', files: ['plate', 'plate', 'plate', 'plate', 'update'], x: -11, z: 1, crew: 420 },
      { hull: 'warden', files: ['shield', 'gun', 'plate', 'plate', 'update'], x: -2, z: 1.5, crew: 180 },
      { hull: 'liner', files: ['plate', 'clock', 'gun', 'plate'], x: 9, z: 1, crew: 420, freed: true, label: 'liner (freed)' },
      { hull: 'lancer', files: ['gun', 'plate'], x: -12, z: 7, crew: 90, freed: true, label: 'lancer (freed)' },
      { hull: 'barge', files: ['forge', 'mass', 'plate'], x: -3, z: 7, crew: 160, freed: true, label: 'barge (freed)' },
      { hull: 'needle', files: ['engine', 'rail'], x: 5, z: 7, crew: 60, freed: true, label: 'needle (freed)' },
      { hull: 'warden', files: ['plate', 'rail', 'clock'], x: 13, z: 7, crew: 180, label: 'warden (nobody)' },
    ]);
  }
  if (view === 'bosses') {
    return gallery([
      { hull: 'tug', files: ['you'], x: -300, z: 0 },
      { hull: 'carrier', files: ['plate', 'launcher', 'plate', 'launcher', 'plate', 'plate', 'update'], x: -7.5, z: -4.5, crew: 900 },
      { hull: 'foundry', files: ['plate', 'clock', 'forge', 'rail', 'plate', 'update'], x: 8, z: -4.5, crew: 1200 },
      { hull: 'server', files: ['clock', 'gun', 'lock', 'update', 'launcher', 'plate', 'lock', 'update', 'plate'], x: -3, z: 4.5, crew: 2000 },
      { hull: 'station', files: ['plate', 'rm', 'plate', 'clock', 'plate', 'shield'], x: 10, z: 4.5 },
    ]);
  }
  if (view === 'small') {
    return gallery([
      { hull: 'tug', files: ['plate', 'engine', 'you'], x: -9, z: 4.5, crew: 40 },
      { hull: 'missile', files: ['bomb', 'engine'], x: -10, z: -3 },
      { hull: 'drone', files: ['engine'], x: -6, z: -3 }, { hull: 'drone', files: ['plate', 'engine'], x: -2, z: -3 },
      { hull: 'rock', files: ['bomb'], x: 2, z: -4 }, { hull: 'rock', files: ['plate', 'plate'], x: 6, z: -4 }, { hull: 'rock', files: ['bomb', 'plate'], x: 10, z: -4 },
      { hull: 'moon', files: ['plate', 'plate', 'mass'], x: 0, z: 4 },
      { hull: 'loose', files: ['gun'], x: 5.5, z: 3 }, { hull: 'loose', files: ['bomb'], x: 8.5, z: 3 }, { hull: 'loose', files: ['undo'], x: 11.5, z: 3 },
    ]);
  }
  if (view === 'states') {
    const s = gallery([
      { hull: 'tug', files: ['plate', 'shield', 'engine', 'you'], x: -11, z: -4, crew: 40, label: 'your bubble' },
      { hull: 'warden', files: ['shield', 'gun', 'plate', 'plate', 'update'], x: -2, z: -4, crew: 180, label: 'its bubble' },
      { hull: 'warden', files: ['shield', 'gun', 'plate', 'plate', 'update'], x: 7, z: -4, crew: 180, label: 're-forming' },
      { hull: 'lancer', files: ['plate', 'gun', 'plate', 'update'], x: -11, z: 4, crew: 120, label: 'asleep' },
      { hull: 'lancer', files: ['plate', 'rail', 'plate', 'update'], x: -3, z: 4, crew: 120, label: 'about to fire' },
      { hull: 'tug', files: ['bomb', 'clock'], x: 5, z: 4, ttl: 1.5, label: 'falling' },
      { hull: 'liner', files: ['plate', 'gun', 'plate', 'update'], x: 12.5, z: 5, crew: 400, label: 'plate about to burn, gun hovered' },
    ]);
    s.bodies[2]!.bubbleDown = 22;
    s.bodies[3]!.asleep = 60;
    s.bodies[4]!.files[1]!.t = 1.5;
    return s;
  }
  if (view === 'files' || view === 'portraits') return newState({ you: { hull: 'tug', files: ['you'], x: 60, z: 60 }, others: [], gate: 99 });
  if (query.get('opener')) return opener([tug]);
  const spec: NodeSpec = { kind: (query.get('kind') ?? 'fight') as NodeSpec['kind'], level: Number(query.get('level') ?? 4), seed: Number(query.get('seed') ?? 7) };
  const boss = query.get('boss');
  if (boss) { spec.kind = 'boss'; spec.boss = boss as 'carrier' | 'foundry' | 'server'; }
  const mate: Ship = { hull: 'lancer', name: 'KESTREL', files: ['gun', 'plate'], crew: 120 };
  return encounter(spec, [tug, mate], [], ['clock', 'rail', 'shield', 'forge', 'fan'], 3);
}

const state = build();
const shelf: THREE.Object3D[] = [];
if (view === 'files') {
  (Object.keys(FILES) as FileKind[]).forEach((kind, i) => {
    const m = hulls.partModel(kind);
    m.position.set(-12.5 + (i % 6) * 5, 0, -7 + Math.floor(i / 6) * 5);
    m.scale.setScalar(2.4);
    m.rotation.y = kind === 'you' ? 0 : -0.5;
    shelf.push(m); scene.add(m);
    labels.push({ text: FILES[kind].name, at: new THREE.Vector3(m.position.x, 0, m.position.z + 2.0) });
  });
}
hulls.open(state);
// Loaded only when asked for: the other tracks' files are not needed to work on this one.
const stage = query.get('stage') ? await (async () => {
  const [{ buildStage }, { createFx }] = await Promise.all([import('../src/render/stage'), import('../src/render/fx')]);
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;inset:0';
  document.body.append(host);
  const s = buildStage(host, createHulls, createFx, lightHulls);
  s.auto = false; s.paint = false;
  s.open(state, region);
  return s;
})() : null;

if (!stage) for (const l of labels) {
  const p = l.at.clone().project(camera), el = document.createElement('div');
  el.className = 'label'; el.textContent = l.text;
  el.style.left = `${(p.x * 0.5 + 0.5) * innerWidth}px`; el.style.top = `${(0.5 - p.y * 0.5) * innerHeight}px`;
  document.body.append(el);
}

const frame: Frame = {
  state, alpha: 0, dt: 0, flow: 0, time: 0, hand: { kind: 'none' }, pointer: { x: 900, y: 300 }, plane: { x: 0, z: 0 }, hoverBody: null, hoverFile: null, preview: null,
};
if (view === 'states') {
  const last = state.bodies[6]!;
  frame.hoverFile = last.files[1]!.id;
  frame.preview = { ...preview(state, { type: 'wait', beats: 1 }), burns: new Map([[last.files[0]!.id, 5]]) };
}
const caster = new THREE.Raycaster(), mouse = new THREE.Vector2();
const pickAt = (x: number, y: number): ReturnType<typeof hulls.pick> => {
  caster.setFromCamera(mouse.set((x / innerWidth) * 2 - 1, 1 - (y / innerHeight) * 2), camera);
  return hulls.pick(caster);
};
addEventListener('pointermove', (e) => {
  frame.pointer = { x: e.clientX, y: e.clientY };
  const hit = pickAt(e.clientX, e.clientY);
  frame.hoverBody = hit?.body ?? null; frame.hoverFile = hit?.file ?? null;
});

const bot = greedy(() => true, 4);
const TICK = 0.045;
let owed = 0;
const queue: Action[] = [];
function step(dt: number): void {
  const plays = view === 'battle' || queue.length > 0 || state.act !== null;
  if (plays && !state.over) {
    owed += dt;
    while (owed >= TICK && !state.over) {
      owed -= TICK;
      if (!state.act) start(state, queue.shift() ?? (query.get('hold') ? { type: 'wait', beats: 1 } : bot.pick(state)));
      const before = cloneState(state);
      before.events = state.events; state.events = [];
      tick(state);
      const happened = [...before.events, ...state.events];
      state.events = [];
      (stage ?? hulls).events(happened, state, before);
    }
  }
  frame.alpha = state.act ? owed / TICK : 0;
  frame.flow += ((state.act ? 1 : 0) - frame.flow) * Math.min(1, dt * 6);
  frame.dt = dt; frame.time += dt;
  (stage ?? hulls).frame(frame);
}
function draw(): void {
  if (!stage) { renderer.render(scene, camera); return; }
  stage.paint = true;
  stage.frame({ ...frame, dt: 0 });
  stage.paint = false;
}

const { portrait } = createPortraits(renderer);
if (view === 'portraits') {
  // Every ship in every side, over dark and over light: edges must be clean on both. Drawn while the bench is running, so
  // a portrait that disturbs the renderer shows up at once.
  const sheet = document.createElement('div');
  sheet.style.cssText = 'position:fixed;inset:30px 0 0;display:grid;grid-template-columns:repeat(8,1fr);gap:2px;overflow:auto;background:#000';
  document.body.append(sheet);
  const sides = ['mine', 'freed', 'white', 'grey'] as const;
  const ships: [BodySeed['hull'], FileKind[]][] = [
    ['tug', ['plate', 'plate', 'engine']], ['lancer', ['plate', 'gun', 'plate']], ['barge', ['launcher', 'plate', 'bomb']], ['needle', ['hook', 'plate']],
    ['liner', ['plate', 'clock', 'gun', 'plate']], ['warden', ['shield', 'plate', 'gun']], ['warden', ['lock', 'plate', 'gun']], ['lancer', ['plate', 'rail', 'plate']],
    ['carrier', ['plate', 'launcher', 'plate', 'launcher']], ['foundry', ['clock', 'forge', 'rail']], ['server', ['clock', 'gun', 'lock', 'launcher', 'plate']], ['station', ['plate', 'rm', 'clock']],
  ];
  const from = performance.now();
  const all = ships.flatMap(([hull, files]) => ['#0a1220', '#dfe6ea'].flatMap((paper) => sides.map(async (side) => {
    const img = new Image();
    img.style.cssText = `width:100%;display:block;background:${paper}`;
    sheet.append(img);
    const own: FileKind[] = side === 'mine' ? [...files, 'you'] : side === 'white' ? [...files, 'update'] : files;
    img.src = await portrait(hull, own, side);
  })));
  void Promise.all(all).then(() => { document.title = 'ready'; console.log(`# ${all.length} portraits in ${(performance.now() - from).toFixed(0)} ms`); });
}

declare global { interface Window { __portrait: typeof portrait; __advance(seconds: number): unknown; __act(a: Action): void; __state: State; __pick(x: number, y: number): unknown; __cost(frames: number): number; __until(kind: string, extra?: number): unknown } }
window.__state = state;
window.__portrait = portrait;
window.__pick = (x, y) => {
  const hit = pickAt(x, y), body = bodyById(state, hit?.body ?? null);
  return hit && [body?.name, body?.files.find((f) => f.id === hit.file)?.kind];
};
/** Milliseconds of script one frame of this layer takes, without drawing. */
window.__cost = (frames) => {
  const from = performance.now();
  for (let i = 0; i < frames; i++) hulls.frame({ ...frame, dt: 1 / 60, time: frame.time + i / 60 });
  return (performance.now() - from) / frames;
};
window.__act = (a) => { queue.push(a); };
const report = (): unknown => ({ tick: state.tick, over: state.over, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, bodies: state.bodies.map((b) => `${b.name}${b.id === state.youBody ? '*' : ''}:${b.files.map((f) => f.kind).join(',')}`) });
window.__advance = (seconds) => {
  for (let t = 0; t < seconds; t += 1 / 40) step(1 / 40);
  draw();
  requestAnimationFrame(draw);                       // drawn outside a frame, a picture may never reach the screen
  return report();
};
/** Run until an event of this kind happens, then `extra` seconds more. */
window.__until = (kind, extra = 0.1) => {
  let seen = false;
  const shown = stage ?? hulls, events = shown.events.bind(shown);
  shown.events = (list, s, before) => { if (list.some((e) => e.k === kind)) seen = true; events(list, s, before); };
  for (let i = 0; i < 4000 && !seen && !state.over; i++) step(1 / 40);
  shown.events = events;
  return window.__advance(extra);
};

// A few frames build every model, then the clock stops.
const t0 = performance.now();
window.__advance(Number(query.get('t') ?? (view === 'battle' ? 0.05 : 1)));
step(0.0001); draw();
console.log(`first picture after ${(performance.now() - t0).toFixed(0)} ms; ${renderer.info.render.calls} calls, ${renderer.info.render.triangles} triangles, turn ${state.tick / BEAT}`, bodyById(state, state.youBody)?.name);
if (query.get('live')) {
  let last = performance.now();
  renderer.setAnimationLoop((now) => { step(Math.min(0.05, (now - last) / 1000)); last = now; draw(); });
}
