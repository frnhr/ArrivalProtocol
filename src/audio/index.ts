import type { Sound } from '../game/contracts';
import { Engine } from './engine';
import { SampleBank } from './samples';

const PUMP_MS = 25;

/**
 * The game's sound. Nothing touches the audio device until `unlock`, which must be called from a click or a key press;
 * scenes and volumes set before that are remembered and start then. Events and interface sounds before it are not queued.
 */
export function createSound(): Sound {
  const bank = new SampleBank();
  setTimeout(() => bank.warm(), 200);

  let context: AudioContext | null = null;
  let engine: Engine | null = null;
  let scene: { name: Parameters<Sound['scene']>[0]; region: number } | null = null;
  let volume = { music: 1, effects: 1 };

  function wake(): void {
    if (!context || document.hidden || context.state === 'running' || context.state === 'closed') return;
    context.resume().catch((e: unknown) => console.warn('audio stays asleep until the next click', e));
  }

  // A hidden tab throttles timers to one a second, which would shred the music. Its clock stops with the context instead,
  // so everything picks up exactly where it was.
  document.addEventListener('visibilitychange', () => {
    if (!context) return;
    if (document.hidden) void context.suspend();
    else wake();
  });

  return {
    unlock() {
      if (!context) {
        context = new AudioContext({ latencyHint: 'interactive' });
        engine = new Engine(context, bank);
        engine.setVolume(volume.music, volume.effects);
        if (scene) engine.enter(scene.name, scene.region);
        const running = engine, clock = context;
        setInterval(() => { if (clock.state === 'running') running.pump(); }, PUMP_MS);
      }
      wake();
    },
    scene(name, region) {
      scene = { name, region };
      engine?.enter(name, region);
    },
    events(list, state) { engine?.events(list, state); },
    frame(f) { engine?.frame(f); },
    ui(name) { engine?.ui(name); },
    setVolume(music, effects) {
      volume = { music, effects };
      engine?.setVolume(music, effects);
    },
  };
}
