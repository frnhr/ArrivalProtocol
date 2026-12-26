// Listen to everything by hand, and render it offline for measuring: window.offline(script).
import { createSound } from '../src/audio';
import { NAMES, render, type Rendered } from '../src/audio/bank';
import { Director } from '../src/audio/director';
import { Engine } from '../src/audio/engine';
import { PIECES, type PieceName } from '../src/audio/score';
import type { Mood, UiSound } from '../src/app/types';
import type { Event, Running, World } from '../src/sim/types';

/** A world with just enough in it to be heard. */
const fake = (): World => {
  const nodes = ['me', 'r1', 'r2', 'r3', 'ship'].map((id, i) => ({ id, kind: 'relay', name: id, known: true, path: { t: 'point', p: [100 + i * 60, 40] } }));
  return { now: 0, speed: 1, credits: 600, lastRoute: [], bodies: [], nodes, running: [], link: null, contracts: [], ending: null, keys: [], trails: [], hunt: null, flags: {},
    machines: [{ id: 'ship', node: 'ship', body: { lights: true, engine: 0, tumble: 1, bay: 'shut' } }], gateway: { node: 'me', propellant: 2, memory: [{ id: 't', name: 'tracer', kind: 'program', program: 'tracer', size: 1 }] } } as unknown as World;
};
const link = (w: World, trace: number | null = null, time = 60): void => { w.link = { route: ['me', 'r1', 'r2', 'r3', 'ship'], up: 4, dialling: 0, machine: 'ship', page: 'files', hanging: null, folder: null, openFile: null, user: null, rights: 'none', trace, traceTime: time, masked: 0 }; };
const task = (t: 'copy' | 'break'): Running => ({ t, id: t, machine: 'ship', progress: 0, share: 1, left: 9 } as unknown as Running);

export interface Script { seconds: number; piece?: PieceName; bar?: number; heat?: [number, number]; session?: boolean; only?: string; events?: [number, string][]; music?: number }
let bank: Rendered[] | null = null;
async function offline(s: Script): Promise<{ b64: string; ms: number; beeps: number[]; bank: number }> {
  const t0 = performance.now(); bank ??= NAMES.map(render); const made = performance.now() - t0;
  const ctx = new OfflineAudioContext(2, Math.round(s.seconds * 44100), 44100), e = new Engine(ctx), d = new Director(e), w = fake();
  for (const r of bank) e.put(r);
  if (s.music !== undefined) e.setVolume(1, s.music);
  if (s.piece) e.cue(s.piece, s.bar ?? 0);
  const steps: [number, () => void][] = s.session ? session(w, d) : [];
  for (const [t, code] of s.events ?? []) steps.push([t, () => new Function('w', 'd', 'link', code)(w, d, link)]);
  if (s.only) steps.push([0.05, () => e.play(s.only as never, {})]);
  const D = 0.05; let last = 0;
  const step = (t: number): void => {
    e.now = Math.max(e.now, t); const dt = t - last; last = t; w.now = t; if (w.link && w.link.trace !== null) w.link.trace += dt;
    while (steps.length && steps[0]![0] <= t) steps.shift()![1]();
    if (s.piece) { e.heat = s.heat ? s.heat[0] + (s.heat[1] - s.heat[0]) * t / s.seconds : 0; e.score(s.piece); } else if (!s.only) d.update(dt, w);
    e.advance(t);
  };
  step(0);
  for (let k = 1; k * D < s.seconds; k++) void ctx.suspend(k * D).then(() => { step(k * D); void ctx.resume(); });
  const t1 = performance.now(), b = await ctx.startRendering(), ms = performance.now() - t1, l = b.getChannelData(0), r = b.getChannelData(1), pcm = new Float32Array(l.length * 2);
  for (let i = 0; i < l.length; i++) { pcm[i * 2] = l[i]!; pcm[i * 2 + 1] = r[i]!; }
  const bytes = new Uint8Array(pcm.buffer); let out = ''; for (let i = 0; i < bytes.length; i += 32766) out += btoa(String.fromCharCode(...bytes.subarray(i, i + 32766)));
  return { b64: out, ms, beeps: d.beeps, bank: made };
}
/** A whole visit: dial, break, copy, the trace to its last second, cut. 75 s. */
function session(w: World, d: Director): [number, () => void][] {
  const ev = (e: Event) => () => d.event(e, w), out: [number, () => void][] = [];
  for (let i = 0; i < 5; i++) out.push([6 + i * 0.17, () => d.ui('key')]);
  out.push([7.5, () => d.ui('click')], [8, () => { link(w); w.link!.up = 0; }]);
  for (let i = 1; i <= 4; i++) out.push([8 + i * 0.75, () => { w.link!.up = i; d.event({ t: 'hop', n: i, of: 4 }, w); if (i === 4) d.event({ t: 'connected', machine: 'ship' }, w); }]);
  out.push([15, () => { d.ui('drop'); w.running = [task('break')]; w.link!.trace = 0; w.link!.traceTime = 44; d.event({ t: 'trace', machine: 'ship' }, w); }]);
  for (let i = 0; i < 6; i++) out.push([16.3 + i * 1.3, ev({ t: 'letter', n: i })]);
  out.push([23, () => { w.running = [task('copy')]; d.event({ t: 'opened', machine: 'ship' }, w); }], [31, () => { w.running = []; d.event({ t: 'done', task: task('copy') }, w); }], [33, ev({ t: 'command', machine: 'ship', id: 'bay' })], [33.3, ev({ t: 'body', machine: 'ship', key: 'bay' })],
    [40, () => { w.running = [task('copy')]; }], [58, () => { w.running = []; w.link = null; d.event({ t: 'hung-up', left: 1, lineLeft: true }, w); }], [66, ev({ t: 'mail', mail: 'm' })], [69, () => { w.credits += 400; }], [71, ev({ t: 'news', text: 'A hauler lost one container beside the depot. No one was hurt.' })]);
  return out;
}

const sound = createSound(), w = fake(); let run = 0;
const box = document.getElementById('all')!, h = (t: string): void => { box.append(Object.assign(document.createElement('h2'), { textContent: t })); }, b = (t: string, f: () => void): void => { box.append(Object.assign(document.createElement('button'), { textContent: t, onclick: f })); };
const e = (x: Event) => () => sound.event(x, w);
h('Hands'); for (const n of ['key', 'click', 'open', 'close', 'pick', 'drop', 'no', 'mail', 'done', 'money', 'hover'] as UiSound[]) b(n, () => sound.ui(n));
h('A visit');
b('dial', () => { link(w); w.link!.up = 0; let i = 0; const t = setInterval(() => { if (!w.link) return clearInterval(t); w.link.up = ++i; sound.event({ t: 'hop', n: i, of: 4 }, w); if (i === 4) { clearInterval(t); sound.event({ t: 'connected', machine: 'ship' }, w); } }, 750); });
b('trace, 60 s', () => { link(w, 0, 60); run = 1; sound.event({ t: 'trace', machine: 'ship' }, w); }); b('trace, 12 s left', () => { link(w, 48, 60); run = 1; });
b('breaker on/off', () => { w.running = w.running.length ? [] : [task('break')]; }); b('letter', e({ t: 'letter', n: 1 })); b('opened', e({ t: 'opened', machine: 'ship' })); b('copy on/off', () => { w.running = w.running.length ? [] : [task('copy')]; });
b('hangs on/off', () => { if (w.link) w.link.hanging = w.link.hanging ? null : { hop: 2, left: 5 }; }); b('patched', e({ t: 'patched' })); b('cut', () => { w.link = null; run = 0; sound.event({ t: 'hung-up', left: 2, lineLeft: false }, w); }); b('link lost', () => { w.link = null; run = 0; sound.event({ t: 'link-lost', why: 'shadow', at: 'r2' }, w); });
h('World'); for (const x of [{ t: 'news', text: 'A hauler lost one container beside the depot.' }, { t: 'located', how: 'trail' }, { t: 'trail', at: 'r1' }, { t: 'trail-cold' }, { t: 'arrived' }, { t: 'moved', to: 'x' }, { t: 'contract', contract: 'c', state: 'done' }, { t: 'contract', contract: 'c', state: 'failed' }] as Event[]) b(x.t + ('state' in x ? ` ${x.state}` : ''), e(x));
const m = w.machines[0]!; b('lights', () => { m.body.lights = !m.body.lights; e({ t: 'body', machine: 'ship', key: 'lights' })(); }); b('bay', e({ t: 'body', machine: 'ship', key: 'bay' })); b('gyro HOLD', () => { m.body.tumble = 0; e({ t: 'body', machine: 'ship', key: 'tumble' })(); }); b('engine', () => { m.body.engine = m.body.engine ? 0 : 1; if (!w.link) link(w); e({ t: 'body', machine: 'ship', key: 'engine' })(); });
h('Music'); for (const x of ['off', 'desk', 'fall'] as Mood[]) b(x, () => { w.ending = null; sound.mood(x); }); b('job', () => link(w)); for (const x of ['send', 'erase', 'leave', 'taken'] as const) b(x, () => { w.ending = x; });
h('Volume'); const vol = { all: 1, music: 1 }; for (const k of ['all', 'music'] as const) { const l = document.createElement('label'), i = Object.assign(document.createElement('input'), { type: 'range', min: '0', max: '1', step: '0.01', value: '1', oninput: () => { vol[k] = +i.value; sound.volume(vol); } }); l.append(`${k} `, i); box.append(l); }
const pre = document.createElement('pre'); box.append(pre);
let last = performance.now();
const frame = (now: number): void => { const dt = Math.min(0.25, (now - last) / 1000); last = now; w.now += dt; if (run && w.link && w.link.trace !== null) { w.link.trace += dt; if (w.link.trace >= w.link.traceTime) { w.link = null; run = 0; sound.event({ t: 'link-lost', why: 'traced', at: 'ship' }, w); } } sound.update(dt, w); const s = sound.debug(); pre.textContent = `${s.state} ${s.seconds.toFixed(1)} s   piece ${s.piece ?? '-'} bar ${s.bar ?? 0}   voices ${s.voices ?? 0}   sounds ${s.sounds ?? 0}${w.link?.trace != null ? `   ${(w.link.traceTime - w.link.trace).toFixed(1)} s left` : ''}`; requestAnimationFrame(frame); };
requestAnimationFrame(frame);
Object.assign(window, { offline, sound, world: w, link: (t: number | null, n?: number) => link(w, t, n), run: () => { run = 1; }, bars: Object.fromEntries(Object.entries(PIECES).map(([k, p]) => [k, p.bars * p.step * 16])) });
