import { BEAT } from '../../sim/files';

// What the ships and the effects have to agree on to the frame.

/** Seconds a scooped file swirls through the air before it slams down on your deck. */
export const SCOOP_FLIGHT = 0.5;
/** Seconds from a hook's shot to the stolen file slamming down on the thief's deck. */
export const CLAW_FLIGHT = 0.75;
/** The share of that in which the claw flies out, empty. */
export const CLAW_OUT = 0.22;
/** Ticks before a wave when its ships begin to show. */
export const HERALD = 4 * BEAT;
