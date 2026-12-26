// Quality 'auto': watch real frame times and give up picture for speed, one step at a time, until the game runs smoothly.

export interface Step { pixels: number; share: number; samples: 0 | 2 | 4; bloom: number; plain: boolean }

/**
 * From everything to the least. Nearly all of a frame's cost is per pixel, so that is what every step takes away first:
 *   pixels   most pixels drawn, and `share` of the screen's own (so that a step is a step on a small screen, too)
 *   samples  edge smoothing: at 4 it is the biggest block of memory the game moves
 *   bloom    levels of glow
 *   plain    ctx.quality 'low': the planet without its fine noise and at half the texture size, about half the particles
 */
export const STEPS: readonly Step[] = [
  { pixels: 3.4e6, share: 1, samples: 4, bloom: 6, plain: false },
  { pixels: 2.2e6, share: 1, samples: 2, bloom: 6, plain: false },
  { pixels: 1.3e6, share: 0.8, samples: 2, bloom: 5, plain: true },
  { pixels: 0.8e6, share: 0.6, samples: 0, bloom: 5, plain: true },
];
export const LOWEST = STEPS.length - 1;

const WINDOW = 90;                 // frames per verdict: a second and a half
const HURRY = 3000, ENOUGH = 12;   // ms: a very slow picture is judged after this long, on at least so many frames
const SLOW = 21;                   // ms: a median above this misses every other frame of a 60 Hz screen
const SMOOTH = 17.6;               // ms: as fast as such a screen can show
const PATIENCE = 10;               // smooth verdicts in a row before trying a step back up

export class Pace {
  step = 0;
  private readonly gaps = new Float32Array(WINDOW);
  private count = 0;
  private span = 0;                // ms the counted gaps add up to
  private grace = 0;               // ms still not counted
  private first = 0;               // the median that made us start stepping down
  private smooth = 0;
  private raised = false;
  private settled = false;

  /** Start over from the full picture. */
  reset(): void {
    this.step = this.count = this.smooth = this.first = 0;
    this.raised = this.settled = false;
    this.ignore(1);
  }

  /** Something heavy is going on that is not the picture's fault (a battle opening, shaders being built). */
  ignore(seconds: number): void { this.grace = Math.max(this.grace, seconds * 1000); this.count = this.span = 0; }

  /** One real gap between two painted frames. True when `step` has just changed. */
  frame(ms: number): boolean {
    if (this.settled) return false;
    if (this.grace > 0) { this.grace -= ms; return false; }
    this.gaps[this.count++] = ms;                 // one long gap, a tab that slept, does not move a median
    this.span += ms;
    if (this.count < WINDOW && (this.span < HURRY || this.count < ENOUGH)) return false;
    const median = this.gaps.subarray(0, this.count).sort()[this.count >> 1]!;
    this.count = this.span = 0;
    if (median > SLOW) return this.slower(median);
    this.smooth = median < SMOOTH ? this.smooth + 1 : 0;
    if (this.step === 0 || this.raised || this.smooth < PATIENCE) return false;
    // Whatever was in the way may be over. One try per session: a picture that keeps changing is worse than a plain one.
    this.raised = true;
    return this.go(this.step - 1);
  }

  private slower(median: number): boolean {
    this.smooth = 0;
    if (this.first === 0) this.first = median;
    if (this.step < LOWEST) return this.go(this.step + 1);
    this.settled = true;
    // A third of the pixels and no faster: the screen or the browser is held at that rate, so a poor picture buys nothing.
    return median > this.first * 0.92 && this.go(1);
  }

  private go(step: number): boolean {
    this.step = step;
    this.ignore(0.5);
    return true;
  }
}
