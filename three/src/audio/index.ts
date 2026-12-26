// The sound of the game: a synthesised bank, rendered in a worker while the desk opens, a mixing desk and a director.
import type { CreateSound, Mood, Sound } from '../app/types';
import { NAMES, render, type Rendered } from './bank';
import { Director } from './director';
import { Engine } from './engine';
import type { World } from '../sim/types';

export interface SoundDebug extends Sound { debug(): { state: string; seconds: number } & Partial<ReturnType<Engine['counts']>>; readonly director: Director | null; dispose(): void }

export const createSound = ((): SoundDebug => {
  const ready: Rendered[] = [], left = new Set(NAMES);
  let ctx: AudioContext | null = null, engine: Engine | null = null, director: Director | null = null, timer = 0, gone = false, mood: Mood = 'desk', volume = { all: 1, music: 1 }, worker: Worker | null = null;
  const take = (r: Rendered): void => { if (engine) engine.put(r); else ready.push(r); };
  /** Without a worker: one sound at a time, between frames. */
  const onPage = (): void => { const [next] = left; if (!next || gone) return; left.delete(next); take(render(next)); setTimeout(onPage, 12); };
  try {
    worker = new Worker(new URL('./bank.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<Rendered>) => { if (left.delete(e.data.name)) take(e.data); if (!left.size) { worker?.terminate(); worker = null; } };
    worker.onerror = () => { worker?.terminate(); worker = null; onPage(); };
    worker.postMessage(NAMES);
  } catch { worker = null; onPage(); }

  const visible = (): void => { if (ctx) void (document.hidden ? ctx.suspend() : ctx.resume()); };
  /** The engine's clock must not lag behind what is asked of it. */
  const live = (): Director | null => { if (!ctx || !engine || !director || ctx.state !== 'running') return null; engine.now = Math.max(engine.now, ctx.currentTime); return director; };
  const unlock = (): void => {
    if (gone) return;
    if (ctx) { if (ctx.state === 'suspended' && !document.hidden) void ctx.resume(); return; }
    try { ctx = new AudioContext({ latencyHint: 'interactive' }); } catch { return; }
    engine = new Engine(ctx); director = new Director(engine); director.mood(mood); engine.setVolume(volume.all, volume.music);
    for (const r of ready.splice(0)) engine.put(r);
    timer = window.setInterval(() => { if (live()) engine!.advance(ctx!.currentTime); }, 120);
    document.addEventListener('visibilitychange', visible);
    void ctx.resume();
  };
  // A browser lets sound begin only after a touch; whoever builds the desk need not think of it.
  const first = (): void => { unlock(); removeEventListener('pointerdown', first, true); removeEventListener('keydown', first, true); };
  addEventListener('pointerdown', first, true); addEventListener('keydown', first, true);

  return {
    unlock,
    ui(name) { live()?.ui(name); },
    event(e, w) { live()?.event(e, w); },
    update(dt: number, w: World) { const d = live(); if (d) { d.update(dt, w); engine!.advance(ctx!.currentTime); } },
    mood(m) { mood = m; director?.mood(m); },
    volume(v) { volume = { all: v.all, music: v.music }; live(); engine?.setVolume(v.all, v.music); },
    debug: () => ({ state: ctx?.state ?? 'none', seconds: ctx?.currentTime ?? 0, ...engine?.counts() }),
    get director() { return director; },
    dispose() { gone = true; worker?.terminate(); clearInterval(timer); document.removeEventListener('visibilitychange', visible); first(); engine?.dispose(); void ctx?.close(); },
  };
}) satisfies CreateSound;
