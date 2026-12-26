import * as THREE from 'three';

/** Something that owns the whole canvas while it is on: the deck or a space shot. */
export interface Scene3D { update(dt: number): void; render?(): void }

/** The one renderer, its size and the frame loop. Whoever is on stage draws; nothing else does. */
export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  private on: Scene3D | null = null;
  private last = 0;
  private pixels = 2.4e6;
  private slow: { ms: number; slow: () => void } | null = null;
  private times: number[] = [];
  private shown = 0;
  private ticks: ((dt: number) => void)[] = [];
  /** Set by tests: the game runs, nothing is painted. */
  paint = true;

  constructor(readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    addEventListener('resize', () => this.resize());
    this.resize();
    requestAnimationFrame((t) => { this.last = t; this.frame(t); });
  }

  /** Most pixels to draw, whatever the screen: a 4K screen must not cost four times as much. */
  budget(pixels: number): void { this.pixels = pixels; this.resize(); }

  /** Called when a run of painted frames took longer than `ms` each in the middle. */
  watchSpeed(ms: number, slow: () => void): void { this.slow = { ms, slow }; this.times = []; }

  show(s: Scene3D | null): void {
    this.on = s;
    this.shown = 0;
    this.times = [];
    if (!s) { this.renderer.setRenderTarget(null); this.renderer.setClearColor(0x000000, 1); this.renderer.clear(); }
  }

  each(f: (dt: number) => void): () => void { this.ticks.push(f); return () => { this.ticks = this.ticks.filter((x) => x !== f); }; }

  private resize(): void {
    const css = Math.max(1, innerWidth * innerHeight);
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2, Math.sqrt(this.pixels / css)));
    this.renderer.setSize(innerWidth, innerHeight, false);
  }

  private time(ms: number): void {
    // The first frames of a scene compile and upload; a second or more is a tab that slept.
    if (!this.slow || ms > 1000 || document.hidden || ++this.shown < 20) return;
    this.times.push(ms);
    if (this.times.length < 60) return;
    const mid = this.times.sort((a, b) => a - b)[30]!;
    this.times = [];
    if (mid > this.slow.ms) this.slow.slow();
  }

  private frame = (t: number): void => {
    requestAnimationFrame(this.frame);
    // A tab that slept, or a very slow frame, must not make things jump.
    const ms = t - this.last, dt = Math.min(0.1, Math.max(0, ms / 1000));
    this.last = t;
    for (const f of this.ticks) f(dt);
    if (!this.on) return;
    this.on.update(dt);
    if (this.paint) { this.on.render?.(); this.time(ms); }
  };
}
