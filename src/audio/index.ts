import type { Sound } from '../game/contracts';
import { Engine } from './engine';
import { SampleBank } from './samples';

const PUMP_MS = 25;

interface Live { context: AudioContext; engine: Engine; timer: number }

/**
 * The game's sound. Nothing touches the audio device until `unlock`, which must be called from a click or a key press;
 * scenes and volumes set before that are remembered and start then. Events and interface sounds before it are not queued.
 *
 * Sound is never worth a crash: whatever goes wrong in here is reported once and stays in here. If the device cannot be
 * opened, the next click tries again. With both volumes at zero the device is not opened at all, or put to sleep.
 */
export function createSound(): Sound {
  const bank = new SampleBank();
  let live: Live | null = null;
  let unlocked = false, warned = false;
  let scene: { name: Parameters<Sound['scene']>[0]; region: number } | null = null;
  let volume = { music: 1, effects: 1 };

  const audible = (): boolean => volume.music > 0 || volume.effects > 0;
  const trouble = (e: unknown): void => {
    if (!warned) console.warn('sound trouble, the game goes on without', e);
    warned = true;
  };
  const warm = (): void => { try { if (audible()) bank.warm(); } catch (e) { trouble(e); } };
  setTimeout(warm, 200);

  function open(): void {
    let context: AudioContext | null = null;
    try {
      // The device picks the rate: everything in the engine works at any.
      context = new AudioContext({ latencyHint: 'interactive' });
      // A volume that comes back while the device is still being put to sleep would otherwise lose the race.
      context.onstatechange = () => { if (live?.context.state === 'suspended') wake(); };
      const engine = new Engine(context, bank);
      engine.setVolume(volume.music, volume.effects);
      if (scene) engine.enter(scene.name, scene.region);
      live = { context, engine, timer: window.setInterval(pump, PUMP_MS) };
      warm();
    } catch (e) {
      context?.close().catch(trouble);
      trouble(e);
    }
  }

  function wake(): void {
    if (!live || document.hidden || !audible() || live.context.state === 'running') return;
    live.context.resume().catch(trouble);
  }

  function pump(): void {
    if (live?.context.state !== 'running') return;
    try {
      live.engine.pump();
      if (live.engine.silent) live.context.suspend().catch(trouble);
    } catch (e) { trouble(e); }
  }

  /** Nothing is played into a hidden tab: its clock stands still, and everything would sound at once on return. */
  const ear = (): Engine | null => (document.hidden ? null : live?.engine ?? null);

  // A hidden tab throttles timers to one a second, which would shred the music. Its clock stops with the context instead,
  // so everything picks up exactly where it was.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) live?.context.suspend().catch(trouble);
    else wake();
  });

  return {
    unlock() {
      unlocked = true;
      if (live?.context.state === 'closed') {              // the browser took the device away
        clearInterval(live.timer);
        live = null;
      }
      if (!live && audible()) open();
      wake();
    },
    scene(name, region) {
      scene = { name, region };
      try { live?.engine.enter(name, region); } catch (e) { trouble(e); }
    },
    events(list, state) { try { ear()?.events(list, state); } catch (e) { trouble(e); } },
    frame(f) { try { ear()?.frame(f); } catch (e) { trouble(e); } },
    ui(name) { try { ear()?.ui(name); } catch (e) { trouble(e); } },
    setVolume(music, effects) {
      volume = { music, effects };
      try { live?.engine.setVolume(music, effects); } catch (e) { trouble(e); }
      if (unlocked && !live && audible()) open();
      wake();
    },
  };
}
