// The sound bench: every sound on a button, a mock mission, and `bench` for the offline measurements.
import type { Event, Sound, SoundCue, State, UiSound } from '../src/app/types';
import { createSound } from '../src/audio';
import { NAMES, render } from '../src/audio/bank';
import { Director } from '../src/audio/director';
import { Engine, RECORDED } from '../src/audio/engine';
import { createMission, RULES } from '../src/sim/core';
import type { Deck, File, FileKind } from '../src/sim/types';

const deck: Deck = {
  id: 'bench', ship: 'BENCH', map: ['AAACCCCCCBB', 'AAACCCCCCBB', 'AAAGGGEEEBB', 'AAAGGGEEEBB'],
  rooms: [{ key: 'A', id: 'a', name: 'AIRLOCK', kind: 'airlock' }, { key: 'C', id: 'c', name: 'CORRIDOR', kind: 'corridor' }, { key: 'G', id: 'g', name: 'GALLEY', kind: 'galley' }, { key: 'E', id: 'e', name: 'ENGINE', kind: 'engine' }, { key: 'B', id: 'b', name: 'BRIDGE', kind: 'bridge' }],
  doors: [{ id: 'd1', a: [2, 1], b: [3, 1] }, { id: 'd2', a: [4, 1], b: [4, 2] }, { id: 'd3', a: [8, 1], b: [9, 1] }, { id: 'd4', a: [7, 1], b: [7, 2] }],
  windows: [], props: [], helm: [10, 1],
};
const station: Deck = { ...deck, id: 'station', rooms: deck.rooms.map((r) => (r.key === 'B' ? { ...r, kind: 'office' as const } : r)) };
export function mock(air: boolean, onStation = false): State {
  const files: FileKind[] = ['light', 'motor', 'air'], room: FileKind[] = air ? ['light', 'air'] : ['light'];
  return createMission({
    deck: onStation ? station : deck, seed: 7, clock: 12, rules: { ...RULES }, cageSlots: 2,
    team: [{ id: 'p1', name: 'ONE', files, at: [1, 1], face: 0 }, { id: 'p2', name: 'TWO', files, at: [1, 2], face: 0 }, { id: 'p3', name: 'THREE', files, at: [0, 1], face: 0 }],
    units: [{ id: 's1', name: 'FOUR', kind: 'standing', at: [5, 1], face: 2, files: ['light', 'guest'], look: 'crew' }, { id: 's2', name: 'FIVE', kind: 'standing', at: [7, 3], face: 2, files: ['guest'], look: 'crew' }, { id: 'b1', name: 'SIX', kind: 'body', at: [4, 3], face: 0, files: ['air'], look: 'crew' }],
    rooms: { a: room, c: room, g: room, e: room, b: room }, sun: { phase: 0, cycle: 0, on: 0 },
  });
}
const f = (kind: FileKind): File => ({ id: 900, kind });
export const EVENTS: Record<string, Event> = {
  'walk, own': { t: 'walk', who: 'p1', path: [[1, 1], [2, 1], [3, 1], [4, 1], [5, 1], [6, 1]], seen: true },
  'walk, other': { t: 'walk', who: 'p2', path: [[3, 0], [4, 0], [5, 0], [6, 0]], seen: true },
  'walk, standing': { t: 'walk', who: 's1', path: [[8, 1], [7, 1], [6, 1], [5, 1], [4, 1], [3, 1]], seen: true },
  'hear': { t: 'hear', room: 'e', who: 's2' },
  'door opens': { t: 'door', door: 'd1', open: true },
  'door closes': { t: 'door', door: 'd1', open: false },
  'lamp on': { t: 'lamp', who: 'p1', on: true },
  'file moved': { t: 'file', file: f('motor'), from: { unit: 'p1' }, to: { unit: 'p2' }, by: 'p1', how: 'move' },
  'file taken from a standing suit': { t: 'file', file: f('light'), from: { unit: 's1' }, to: { unit: 'p1' }, by: 'p1', how: 'steal' },
  'guest into the cage': { t: 'file', file: f('guest'), from: { unit: 's1' }, to: { cage: true }, by: 'p1', how: 'steal' },
  'file taken from us': { t: 'file', file: f('air'), from: { unit: 'p1' }, to: { unit: 's1' }, by: 's1', how: 'taken' },
  'file destroyed': { t: 'gone', file: f('light'), from: { unit: 's1' } },
  'shot, hit': { t: 'shot', who: 'p1', target: 's1', odds: 60, hit: true, burned: [], heard: [] },
  'shot, miss': { t: 'shot', who: 'p1', target: 's1', odds: 60, hit: false, burned: [], heard: [] },
  'falls': { t: 'fall', who: 's1', why: 'pulled' },
  'stands up': { t: 'sign', who: 'b1', by: 's1' },
  'ours again': { t: 'back', who: 'p2' },
  'vents': { t: 'vent', room: 'a' },
  'vents, elsewhere': { t: 'vent', room: 'e' },
  'fills': { t: 'fill', room: 'a' },
  'breath 3': { t: 'breath', who: 'p1', left: 3 },
  'breath 1, other': { t: 'breath', who: 'p2', left: 1 },
  'dead, air': { t: 'dead', who: 'p1', why: 'air' },
  'dead, other': { t: 'dead', who: 'p2', why: 'guest' },
  'first sight': { t: 'see', who: 's1', by: 'p1', first: true },
  'lost from sight': { t: 'lost', who: 's1' },
  'it turns its head': { t: 'aware', who: 's1', of: 'p1' },
  'roll call': { t: 'called', who: 's1' },
  'joins': { t: 'join', who: 'p3' },
  'hold': { t: 'hold', who: 'p1' },
  'order dock': { t: 'order', order: 'dock' },
  'order burn': { t: 'order', order: 'burn' },
  'sun on the hull': { t: 'sun', lit: true },
  'sun gone': { t: 'sun', lit: false },
  'their turn': { t: 'turn', whose: 'theirs', turn: 3, clock: 9 },
  'our turn': { t: 'turn', whose: 'ours', turn: 4, clock: 8 },
  'our turn, 3 left': { t: 'turn', whose: 'ours', turn: 10, clock: 3 },
  'over, docked': { t: 'over', result: { end: 'docked', home: [], dead: [], files: [], caged: 0, docked: [] } },
  'over, burned': { t: 'over', result: { end: 'burned', home: [], dead: [], files: [], caged: 0, docked: [] } },
  'over, lost': { t: 'over', result: { end: 'lost', home: [], dead: [], files: [], caged: 0, docked: [] } },
};
const UI: UiSound[] = ['hover', 'pick', 'drop', 'deny', 'key', 'confirm', 'open', 'close', 'tick'];
const CUES: SoundCue[] = ['puff', 'clamp', 'burn', 'cutoff', 'call', 'still'];

type Target = Pick<Sound, 'scene' | 'listen' | 'event' | 'ui' | 'cue'>;
type Beat = [number, string, (s: Target) => void];
/** A short mission told by its events; shared by the button and the offline render. */
export function mission(): Beat[] {
  const quiet = mock(false), airy = mock(true), last = mock(false, true);
  let s = quiet, order: State['order'] = null;
  const at = [1, 1] as const, burnt = (): State => ({ ...s, order });
  const hear = (air: boolean, dread: number, breath: number | null = null) => (t: Target): void => t.listen({ air, dread, breath, at });
  const ev = (time: number, name: string): Beat => [time, name, (t) => t.event(EVENTS[name]!, burnt())];
  const ui = (time: number, name: UiSound): Beat => [time, `ui ${name}`, (t) => t.ui(name)];
  return [
    [0, 'title', (t) => { t.scene('space'); }], ui(9, 'confirm'),
    [10, 'desk', (t) => t.scene('desk')], ui(12, 'hover'), ui(12.6, 'pick'), ui(13.4, 'drop'), ui(14.2, 'deny'), ui(15, 'key'), ui(15.2, 'key'), ui(15.35, 'key'), ui(16.5, 'open'), ui(17.5, 'close'), ui(19, 'confirm'),
    [20, 'deck, no air', (t) => { t.scene('deck'); hear(false, 0.06)(t); }], ev(23, 'our turn'), ev(26, 'lamp on'), ev(28, 'walk, own'), ev(30.5, 'door opens'), ev(33, 'walk, other'), ev(36, 'file moved'), ev(39, 'their turn'), ev(41, 'roll call'),
    [44, 'dread 0.4', hear(false, 0.4)], ev(46, 'first sight'), ev(54, 'it turns its head'), ev(57, 'walk, standing'), ev(61, 'file taken from us'),
    [63, 'dread 0.7, breath 3', hear(false, 0.7, 3)], ev(64, 'breath 3'), ev(67, 'hold'), ev(69, 'shot, hit'), ev(69.15, 'file destroyed'), ev(69.3, 'falls'),
    [74, 'air, dread 0.3', (t) => { s = airy; hear(true, 0.3)(t); }], ev(75, 'fills'), ev(80, 'walk, own'), ev(84, 'hear'), ev(89, 'door closes'), ev(92, 'file taken from a standing suit'), ev(95, 'stands up'), ev(101, 'shot, miss'), ev(105, 'walk, standing'),
    ev(109, 'vents'), [109.1, 'no air, dread 0.8', (t) => { s = quiet; hear(false, 0.8)(t); }], ev(113, 'sun on the hull'),
    [120, 'order', () => { order = 'burn'; }], ev(120.1, 'order burn'), ev(127, 'walk, own'), ev(131, 'our turn, 3 left'), ev(136, 'over, burned'),
    [150, 'station', (t) => { s = last; order = null; t.scene('deck'); hear(false, 0.5)(t); }], ev(152, 'roll call'), ev(158, 'dead, other'),
    [166, 'dock', (t) => t.cue('clamp')], [175, 'still', (t) => t.cue('still')],
  ];
}

// ---------------------------------------------------------------- offline measurements

async function offline(seconds: number, beats: Beat[], rate = 44100, bare = false): Promise<{ left: Float32Array; right: Float32Array; voices: number; most: number }> {
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * rate), rate), e = new Engine(ctx), d = new Director(e);
  e.bare = bare;
  for (const n of NAMES) e.put(cache.get(n) ?? (cache.set(n, render(n)), cache.get(n)!));
  for (const r of RECORDED) e.putRecording(r, await ctx.decodeAudioData(await (await fetch(`../assets/audio/${r}.mp3`)).arrayBuffer()));
  let i = 0, most = 0;
  const step = (t: number): void => {
    e.now = Math.max(e.now, t);
    while (i < beats.length && beats[i]![0] <= t + 1e-6) beats[i++]![2](d);
    d.advance(t);
    most = Math.max(most, e.counts().voices);
  };
  step(0);
  for (let t = 0.1; t < seconds - 0.05; t += 0.1) void ctx.suspend(t).then(() => { step(ctx.currentTime); void ctx.resume(); });
  const b = await ctx.startRendering();
  return { left: b.getChannelData(0), right: b.getChannelData(1), voices: e.counts().voices, most };
}
const cache = new Map<string, ReturnType<typeof render>>();
const pack = (x: Float32Array): string => { let s = ''; const b = new Uint8Array(x.buffer, x.byteOffset, x.byteLength); for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s); };
const bench = {
  offline, EVENTS, mock,
  events: Object.keys(EVENTS), ui: UI, cues: CUES,
  async event(name: string, air: boolean, seconds = 10): Promise<{ left: string; right: string }> {
    const s = mock(air), r = await offline(seconds, [[0, '', (t) => { t.scene('deck'); t.listen({ air, dread: 0.05, breath: null, at: [1, 1], person: false }); }], [3, '', (t) => { if (EVENTS[name]) t.event(EVENTS[name], s); else if ((UI as string[]).includes(name)) t.ui(name as UiSound); else t.cue(name as SoundCue); }]], 44100, true);
    return { left: pack(r.left), right: pack(r.right) };
  },
  async bed(scene: 'space' | 'desk' | 'deck', air: boolean, dread: number, breath: number | null, seconds = 24): Promise<{ left: string; right: string }> {
    const r = await offline(seconds, [[0, '', (t) => { t.scene(scene); t.listen({ air, dread, breath, at: [1, 1] }); }]]);
    return { left: pack(r.left), right: pack(r.right) };
  },
  async mission(from: number, to: number): Promise<{ left: string; right: string; voices: number; most: number }> {
    const r = await offline(to, mission().filter((b) => b[0] < to));
    return { left: pack(r.left.slice(from * 44100)), right: pack(r.right.slice(from * 44100)), voices: r.voices, most: r.most };
  },
  /** Ten minutes of play without the sound card: how many nodes are alive at the end. */
  async soak(seconds: number): Promise<{ voices: number; most: number; peak: number; bad: number }> {
    const beats: Beat[] = [];
    for (let t = 0; t < seconds; t += 176) for (const b of mission()) if (!['still'].includes(b[1])) beats.push([b[0] + t, b[1], b[2]]);
    const r = await offline(seconds, beats, 22050);
    let peak = 0, bad = 0;
    for (const x of [r.left, r.right]) for (const v of x) { const a = Math.abs(v); if (a > peak) peak = a; if (!Number.isFinite(v)) bad++; }
    return { voices: r.voices, most: r.most, peak, bad };
  },
};
Object.assign(window, { bench });

// ---------------------------------------------------------------- the page

const sound = createSound('../assets/audio/'), $ = (id: string): HTMLElement => document.getElementById(id)!;
Object.assign(window, { sound });
const airBox = $('air') as HTMLInputElement, dread = $('dread') as HTMLInputElement, breath = $('breath') as HTMLSelectElement, vol = $('vol') as HTMLInputElement;
const tell = (): void => sound.listen({ air: airBox.checked, dread: Number(dread.value), breath: breath.value ? Number(breath.value) : null, at: [1, 1] });
for (const x of [airBox, dread, breath]) x.addEventListener('input', tell);
vol.addEventListener('input', () => sound.setVolume(Number(vol.value)));
const button = (to: HTMLElement, label: string, go: () => void): HTMLButtonElement => {
  const b = document.createElement('button');
  b.textContent = label;
  b.addEventListener('click', () => { sound.unlock(); setTimeout(go, 60); });
  to.append(b);
  return b;
};
const scenes: HTMLButtonElement[] = [];
const setScene = (n: 'none' | 'desk' | 'space' | 'deck'): void => { sound.scene(n); tell(); for (const b of scenes) b.classList.toggle('on', b.textContent === `scene ${n}`); };
for (const n of ['none', 'desk', 'space', 'deck'] as const) scenes.push(button($('scene'), `scene ${n}`, () => setScene(n)));
for (const [name, e] of Object.entries(EVENTS)) button($('events'), name, () => { if (!scenes[3]!.classList.contains('on')) setScene('deck'); sound.event(e, mock(airBox.checked)); });
for (const n of UI) button($('ui'), n, () => sound.ui(n));
for (const n of CUES) button($('cues'), n, () => sound.cue(n));
let dry: AudioContext | null = null;
for (const n of NAMES) button($('raw'), n, () => {
  dry ??= new AudioContext();
  const r = render(n), t = r.takes[Math.floor(Math.random() * r.takes.length)]!, b = dry.createBuffer(1, t.length, r.rate), s = dry.createBufferSource(), g = dry.createGain();
  b.copyToChannel(t as Float32Array<ArrayBuffer>, 0); g.gain.value = 0.5; s.buffer = b; s.connect(g).connect(dry.destination); s.start();
});
let timers: number[] = [];
const halt = (): void => { for (const t of timers) clearTimeout(t); timers = []; };
$('run').addEventListener('click', () => {
  sound.unlock(); halt(); $('log').textContent = '';
  for (const [time, name, go] of mission()) timers.push(window.setTimeout(() => { go(sound); $('log').textContent += `${time.toFixed(1)}  ${name}\n`; }, 100 + time * 1000));
});
$('stop').addEventListener('click', () => { halt(); sound.scene('none'); });
setInterval(() => { const d = sound.debug(); $('stat').textContent = `${d.state}  sounds ${d.sounds}  playing ${d.voices}`; }, 300);
