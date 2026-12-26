// One clock for every scripted moment on the screens, so a dev page (or a test) can step it by hand.

type FrameFn = (dt: number) => void;

const live = new Set<FrameFn>();
let raf = 0;
let last = 0;
let manual = false;

function step(dt: number): void {
  for (const fn of live) fn(dt);
}
function loop(now: number): void {
  // A long hitch must not swallow a whole animation.
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  step(dt);
  raf = live.size && !manual ? requestAnimationFrame(loop) : 0;
}
function onFrame(fn: FrameFn): () => void {
  live.add(fn);
  if (!raf && !manual) { last = performance.now(); raf = requestAnimationFrame(loop); }
  return () => { live.delete(fn); };
}

/** Dev only: stop real time. Afterwards `advance` is the only thing that moves screens, CSS animations included. */
export function takeOverClock(): (seconds: number) => Promise<void> {
  manual = true;
  cancelAnimationFrame(raf);
  raf = 0;
  const dt = 1 / 30;
  return async (seconds) => {
    for (let i = Math.round(seconds / dt); i > 0; i--) {
      step(dt);
      for (const a of document.getAnimations()) {
        a.pause();
        const end = a.effect?.getComputedTiming().endTime;
        const at = Number(a.currentTime ?? 0) + dt * 1000;
        if (typeof end === 'number' && Number.isFinite(end) && at >= end) a.finish();
        else a.currentTime = at;
      }
      // Let the async scripts waiting on this step run before the next one.
      await new Promise((done) => { setTimeout(done, 0); });
    }
  };
}

export const ease = {
  out: (t: number): number => 1 - (1 - t) ** 3,
  inOut: (t: number): number => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2),
};

/** Waits and tweens of one screen. `skip` finishes everything at once; `stop` abandons it. */
export class Timeline {
  private rushed = false;
  private readonly finish = new Set<() => void>();
  private readonly cancel = new Set<() => void>();

  wait(seconds: number): Promise<void> {
    return this.tween(seconds, () => undefined);
  }

  /** Calls fn with 0..1; always ends on exactly 1. */
  tween(seconds: number, fn: (t: number) => void): Promise<void> {
    if (this.rushed || seconds <= 0) { fn(1); return Promise.resolve(); }
    return new Promise((resolve) => {
      let at = 0;
      const end = (): void => {
        off(); this.finish.delete(end); this.cancel.delete(off);
        fn(1); resolve();
      };
      const off = onFrame((dt) => {
        at += dt;
        if (at >= seconds) end(); else fn(at / seconds);
      });
      this.finish.add(end);
      this.cancel.add(off);
    });
  }

  /** Runs every frame until the screen goes away or the returned function is called. */
  frame(fn: FrameFn): () => void {
    const off = onFrame(fn);
    this.cancel.add(off);
    return () => { off(); this.cancel.delete(off); };
  }

  skip(): void {
    this.rushed = true;
    for (const end of [...this.finish]) end();
  }

  stop(): void {
    for (const off of this.cancel) off();
    this.cancel.clear();
    this.finish.clear();
  }
}
