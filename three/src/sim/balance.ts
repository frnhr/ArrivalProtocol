// Every number that decides how the game feels. Nobody writes another one anywhere else.
import type { Program } from './types';

export const RELAYS_MAX = 7;
export const DIAL = 0.55;                         // seconds a hop, plus its light delay
export const DELAY = { near: 0.05, far: 1.28 };   // seconds of light per hop: near one body, Earth to Moon

/** Trace: (BASE + per hop) x WATCH. A hop is a relay between you and the target. */
export const TRACE = { base: 8, hop: 4, far: 3 /* that hop crosses from Earth to Moon */, mine: 3 /* you hold an account there */, echo: 1.15 /* tracer 2 answers for you: every trace takes this much longer */ };
export const WATCH = [Infinity, 1, 0.8, 0.65, 0.6, 0.45] as const;   // by Machine.watch
export const NOTICE = [0.5, 0.25] as const;
export const beep = (left: number): number => Math.min(2, Math.max(0.12, left / 20)); // seconds between beeps; under 2 s one long tone
export const PATCH = { time: 5, trace: 0.25 };    // a hop has set: this long to patch, and the trace jumps on by this share
export const SETTING = { amber: 45, tick: 10 };
/** Coming back within this time finds the trace where it stopped. */
export const REMEMBER = 300;

/** Seconds of the whole processor (cpu 1). */
export const LETTER = [0, 1.6, 1.05, 0.7, 0.45, 0.3] as const;       // breaker, per letter, by version; x (1 + 0.25 per level the password is above the version)
export const WIPE = [0, 4, 3, 2, 1.4, 1] as const;                  // eraser on a log line; version 1 leaves '[line removed]'
export const DELETE = 0.5;                                            // seconds a block
export const DECODE = [0, 4, 2.6, 1.8, 1.2, 1] as const;              // seconds a block
export const HOLD = { mask: 0.25, bypass: 0.4 };                      // share of the processor taken while they hold
export const BYPASS = 4;                                              // seconds until it holds
export const MASK = [0, 20, 30, 45, 60, 90] as const;                 // seconds a watched machine does not notice, less MASK_WATCH for every watch level, never under 8
export const MASK_WATCH = 8;
export const MASK_LEAST = 8;
export const NEW_PASSWORD = 600;                                      // a watched machine changes a broken password after this long
/** Blocks per second over the link at dish 1, and what every hop past the third takes from it (never more than `most`). */
export const COPY = { rate: 0.28, hop: 0.05, most: 0.25, version: [0, 1, 1.4, 1.9, 2.5, 3] as const };

export const SIZE: Record<Program | 'operator', number> = { operator: 6, breaker: 3, copier: 1, eraser: 2, tracer: 1, decode: 3, mask: 4, bypass: 4, trail: 2 };
export const BLOCKS = [20, 28, 36, 48] as const;  // memory at the start and after each bank

export const TRAIL = { read: 180, faint: 360, hop: 60, lost: 0.35 };  // seconds until somebody reads the log, or a removed line; then a hop. lost: chance that a removed line ends it
export const HUNT = { time: 240, burn: 180, tumble: 180, interceptorTrace: 40 };
export const CREW_FIX = 360;                                          // a crewed ship puts a missing driver back

export const START = { credits: 600, debt: 3000 };
export const RATINGS = [[0, 'Unlisted'], [1, 'Listed'], [4, 'Novice'], [9, 'Competent'], [16, 'Skilled'], [26, 'Professional'], [40, 'Expert'], [60, 'Unnamed']] as const;
export const ratingName = (p: number): string => { let n = 'Unlisted'; for (const [at, name] of RATINGS) if (p >= at) n = name; return n; };
export const PRICE: Record<string, number> = {
  'eraser 2': 900, 'eraser 3': 2400, 'breaker 2': 1200, 'breaker 3': 3000, 'tracer 2': 500, 'copier 2': 800, 'copier 3': 2000, 'decode 1': 1000, 'decode 3': 3200, 'mask 1': 1500, 'mask 3': 4000, 'bypass 1': 2200, 'bypass 3': 4500, 'trail 1': 700,
  'bank 1': 2500, 'bank 2': 5000, 'bank 3': 9000, 'cpu 2': 2000, 'cpu 3': 4500, 'dish 2': 1500, 'dish 3': 4000, router: 1800, radar: 1200, propellant: 900,
};
export const CREDIT_LINE = 20000;                                      // the most that the bank's ledger takes without a question
export const HAGGLE = { more: 0.2, yes: 0.5 };
/** Orbit periods in seconds of game time. */
export const PERIOD = { lowMoon: 480, highMoon: 1200, lowEarth: 720, highEarth: 1500 };
