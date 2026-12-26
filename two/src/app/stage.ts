import * as THREE from 'three';

/** Something that owns the whole canvas while it is on: the deck or a space shot. */
export interface Scene3D { update(dt: number): void; render?(): void }

/** The one renderer, its size and the frame loop. Whoever is on stage draws; nothing else does. */
export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  private on: Scene3D | null = null;
  private last = 0;
  private ticks: ((dt: number) => void)[] = [];
  /** Set by tests: the game runs, nothing is painted. */
  paint = true;

  constructor(readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.setScale(1);
    addEventListener('resize', () => this.resize());
    this.resize();
    requestAnimationFrame((t) => { this.last = t; this.frame(t); });
  }

  setScale(k: number): void { this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2) * k); this.resize(); }

  show(s: Scene3D | null): void {
    this.on = s;
    if (!s) { this.renderer.setRenderTarget(null); this.renderer.setClearColor(0x000000, 1); this.renderer.clear(); }
  }

  each(f: (dt: number) => void): () => void { this.ticks.push(f); return () => { this.ticks = this.ticks.filter((x) => x !== f); }; }

  private resize(): void { this.renderer.setSize(innerWidth, innerHeight, false); }

  private frame = (t: number): void => {
    requestAnimationFrame(this.frame);
    // A tab that slept, or a very slow frame, must not make things jump.
    const dt = Math.min(0.1, Math.max(0, (t - this.last) / 1000));
    this.last = t;
    for (const f of this.ticks) f(dt);
    if (!this.on) return;
    this.on.update(dt);
    if (this.paint) this.on.render?.();
  };
}
