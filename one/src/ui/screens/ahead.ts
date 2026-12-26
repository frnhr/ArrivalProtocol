import type { Run } from '../../sim/run';

/**
 * People on ships that could not follow the player out of the battle just settled, on their way to Arrival. The outcome says
 * that they go; the next map lets them land and forgets them.
 */
export const ahead = new WeakMap<Run, number>();
