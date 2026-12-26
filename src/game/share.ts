import { COLS, people, type Run } from '../sim/run';
import type { ComboId } from '../sim/types';
import { STAMPS } from '../ui/screens/stamps';

/** What it takes to tell somebody about a run: a patch note in plain text. The terminal look is the joke. */
export function changelog(run: Run, end: { killer: string | null; lastCommand: string | null }, address: string): string {
  const won = run.done === 'home', n = (x: number): string => Math.round(x).toLocaleString('en-US');
  const crossed = Math.min(COLS, run.battles);
  const bar = won ? '#'.repeat(COLS) : `${'#'.repeat(crossed)}X`.slice(0, COLS).padEnd(COLS, '.');
  // Whoever was still aboard when 2.0 got the ship did not make it either.
  const home = won ? people(run) : run.safe, lost = run.lost + (won ? 0 : people(run) - run.safe);
  const best = (Object.entries(run.combos) as [ComboId, number][]).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
  return [
    `ARRIVAL PROTOCOL ${run.version}${run.daily ? ` (daily ${run.daily})` : ''}`,
    `[${bar}] ${won ? COLS : crossed} of ${COLS} systems`,
    `${n(home)} people home${lost ? `, ${n(lost)} lost` : ''}`,
    ...(best ? [`Best trick: ${STAMPS[best[0]].name}${best[1] > 1 ? ` x${best[1]}` : ''}`] : []),
    ...(won ? ['1 device could not be updated.'] : [
      ...(end.lastCommand ? [`Last command: ${end.lastCommand}`] : []),
      ...(end.killer ? [`Updated by: ${end.killer}`] : []),
    ]),
    address,
  ].join('\n');
}
