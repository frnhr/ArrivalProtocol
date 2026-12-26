/** Small clockwork for acting things out. When hurried, everything still pending jumps to its end at once. */
export class Timeline {
  private live: { t: number; len: number; f: (k: number) => void; done: () => void }[] = [];
  hurry = false;
  run(len: number, f: (k: number) => void = () => undefined): Promise<void> {
    if (this.hurry || len <= 0) { f(1); return Promise.resolve(); }
    f(0);
    return new Promise((done) => { this.live.push({ t: 0, len, f, done }); });
  }
  wait(len: number): Promise<void> { return this.run(len); }
  /** Finish what is running now without touching what comes later. */
  flush(): void { const l = this.live; this.live = []; for (const q of l) { q.f(1); q.done(); } }
  skip(): void { this.hurry = true; this.flush(); }
  get idle(): boolean { return this.live.length === 0; }
  update(dt: number): void {
    const now = this.live;
    this.live = [];
    for (const q of now) {
      q.t += dt;
      const k = Math.min(1, q.t / q.len);
      q.f(k);
      if (k >= 1) q.done(); else this.live.push(q);
    }
  }
}
export const ease = (t: number): number => t * t * (3 - 2 * t);
export const span = (k: number, a: number, b: number): number => Math.max(0, Math.min(1, (k - a) / (b - a)));
