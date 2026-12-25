import { newState, isWhite } from '../src/sim/step';
import { makeRng } from '../src/sim/rng';
import { greedy, idle, planner, play, bodyLine, type Policy, type Filter } from '../src/sim/bots';
import type { BodySeed, FileKind, State } from '../src/sim/types';
const FOES: BodySeed[] = [
  { hull: 'lancer', files: ['plate', 'gun', 'update'], x: 0, z: 0, crew: 120 },
  { hull: 'lancer', files: ['gun', 'plate', 'update'], x: 0, z: 0, crew: 120 },
  { hull: 'barge', files: ['launcher', 'plate', 'plate', 'update'], x: 0, z: 0, crew: 240 },
  { hull: 'needle', files: ['hook', 'plate', 'update'], x: 0, z: 0, crew: 60 },
  { hull: 'warden', files: ['shield', 'gun', 'plate', 'update'], x: 0, z: 0, crew: 180 },
];
export function board(seed: number, foes: number): State {
  const r = makeRng(seed);
  const spots = r.shuffle([[4, -6], [9, 1], [3, 6], [13, -5], [12, 6]] as [number, number][]);
  const others = r.shuffle(FOES).slice(0, foes).map((f, i) => ({ ...f, x: spots[i]![0], z: spots[i]![1] }));
  others.push({ hull: 'rock', files: ['plate', 'plate'], x: -3 + r.int(-2, 2), z: r.int(-6, 6) });
  others.push({ hull: 'rock', files: ['bomb'], x: 7, z: r.int(-3, 3) });
  if (r.next() < 0.4) others.push({ hull: 'moon', files: ['plate', 'plate', 'mass'], x: 0, z: r.next() < 0.5 ? -4 : 5 });
  const kits: FileKind[][] = [['plate', 'gun', 'engine', 'you'], ['plate', 'plate', 'engine', 'you'], ['plate', 'gun', 'plate', 'you']];
  return newState({ you: { hull: 'tug', files: r.pick(kits), x: -10, z: r.int(-3, 3) }, others, gate: 18 });
}
const only = (types: string[]): Filter => (_s, a) => types.includes(a.type);
const bots: Record<string, Policy> = {
  idle, greedy: greedy(), plan2: planner(2, 5), plan3: planner(3, 6),
  aimOnly: greedy(only(['aim']), 5), flyOnly: greedy(only(['fly']), 5),
  hopOnly: greedy((s, a) => a.type === 'move' && s.bodies.some((b) => b.files.some((f) => f.id === a.file && f.kind === 'you')), 5),
  noAim: greedy((_s, a) => a.type !== 'aim'), noFly: greedy((_s, a) => a.type !== 'fly'),
};
const [names, foesArg, nArg, off] = process.argv.slice(2);
const n = Number(nArg ?? 20), from = Number(off ?? 0);
for (const foes of (foesArg ?? '2,3').split(',').map(Number)) for (const name of (names ?? 'idle,greedy,plan2').split(',')) {
  const t0 = Date.now(); let dead = 0, crew = 0, freed = 0, moves = 0, beats = 0, files = 0; const kinds: Record<string, number> = {}; const combos: Record<string, number> = {};
  for (let i = from; i < from + n; i++) {
    const s = board(1000 + i, foes); const r = play(s, bots[name]!);
    if (r.over === 'dead') dead++; crew += r.crew; freed += r.freed; moves += r.moves; beats += r.beats; files += r.files;
    for (const a of r.log) kinds[a.type] = (kinds[a.type] ?? 0) + 1; for (const c of r.combos) combos[c] = (combos[c] ?? 0) + 1;
    if (process.env.V) console.log(i, r.over, r.freed, r.beats, bodyLine(r.end.bodies.find((b) => b.id === r.end.youBody) ?? r.end.bodies[0]!), r.end.bodies.filter(isWhite).length);
  }
  console.log(`${foes} foes ${name.padEnd(8)} dead ${(100 * dead / n).toFixed(0).padStart(3)}% freed ${(freed / n).toFixed(2)} files ${(files / n).toFixed(1)} moves ${(moves / n).toFixed(1)} beats ${(beats / n).toFixed(0)} ${Date.now() - t0}ms`, JSON.stringify(kinds), JSON.stringify(combos));
}
