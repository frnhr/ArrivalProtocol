import type { Sound } from '../app/types';
import { NAMES, render, type Rendered, type SoundName } from './bank';
import { Director } from './director';
import { Engine, RECORDED, type Recording } from './engine';

const BEAT = 150;
/** What the first screens need comes first. */
const FIRST: SoundName[] = ['ui-hover', 'ui-tick', 'ui-key', 'ui-pick', 'ui-drop', 'ui-deny', 'ui-confirm', 'ui-open', 'ui-close', 'in', 'out', 'suit-fan', 'far'];


export interface SoundDebug extends Sound {
  debug(): { state: string; voices: number; beds: number; sounds: number; seconds: number };
  dispose(): void;
}

/** `assets` is the folder of the recordings, seen from the page. */
export function createSound(assets = './assets/audio/'): SoundDebug {
  const ready: Rendered[] = [];
  const files = new Map<Recording, Promise<ArrayBuffer | null>>();
  let ctx: AudioContext | null = null, engine: Engine | null = null, director: Director | null = null, timer = 0, volume = 1, gone = false;
  let wanted: Parameters<Sound['scene']>[0] = 'none', heard: Parameters<Sound['listen']>[0] | null = null;

  const order = [...FIRST, ...NAMES.filter((n) => !FIRST.includes(n))];
  const take = (r: Rendered): void => { if (engine) engine.put(r); else ready.push(r); };
  let left = new Set(order);
  const onPage = (): void => {
    const next = [...left][0];
    if (next === undefined || gone) return;
    left.delete(next);
    take(render(next));
    setTimeout(onPage, 12);
  };
  let worker: Worker | null = null;
  try {
    worker = new Worker(new URL('./bank.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<Rendered>) => {
      if (!left.delete(e.data.name)) return;
      take(e.data);
      if (!left.size) { worker?.terminate(); worker = null; }
    };
    worker.onerror = () => { worker?.terminate(); worker = null; onPage(); };
    worker.postMessage(order);
  } catch { worker = null; onPage(); }
  for (const f of RECORDED) files.set(f, fetch(`${assets}${f}.mp3`).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null));

  const beat = (): void => { if (ctx && director && ctx.state === 'running') director.advance(ctx.currentTime); };
  const visible = (): void => {
    if (!ctx) return;
    if (document.hidden) void ctx.suspend(); else void ctx.resume();
  };
  const start = (): void => {
    if (gone) return;
    if (ctx) { if (ctx.state === 'suspended' && !document.hidden) void ctx.resume(); return; }
    try { ctx = new AudioContext({ latencyHint: 'interactive' }); } catch { return; }
    engine = new Engine(ctx);
    director = new Director(engine);
    engine.setVolume(volume);
    for (const r of ready.splice(0)) engine.put(r);
    for (const [name, data] of files) void data.then(async (d) => { if (d && ctx) engine?.putRecording(name, await ctx.decodeAudioData(d)); }).catch(() => undefined);
    files.clear();
    director.scene(wanted);
    if (heard) director.listen(heard);
    timer = window.setInterval(beat, BEAT);
    document.addEventListener('visibilitychange', visible);
    void ctx.resume();
  };
  /** Events arrive between two beats: the engine's clock must not lag behind them. */
  const live = (): Director | null => { if (!ctx || !engine || !director || ctx.state !== 'running') return null; engine.now = Math.max(engine.now, ctx.currentTime); return director; };

  return {
    unlock: start,
    scene(name) { wanted = name; if (director) { live(); director.scene(name); } },
    listen(o) { heard = o; director?.listen(o); },
    event(e, state) { live()?.event(e, state); },
    ui(name) { live()?.ui(name); },
    cue(name) { live()?.cue(name); },
    setVolume(v) { volume = v; live(); engine?.setVolume(v); },
    debug: () => ({ state: ctx?.state ?? 'none', seconds: ctx?.currentTime ?? 0, ...(engine?.counts() ?? { voices: 0, beds: 0, sounds: ready.length }) }),
    dispose() {
      gone = true;
      worker?.terminate();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', visible);
      engine?.dispose();
      void ctx?.close();
    },
  };
}
