// The balance table: what each bot makes of each level with the kit a run would bring there.
import { encounter, type NodeKind, type NodeSpec, type Ship } from '../src/sim/encounters';
import { greedy, idle, planner, play, bodyLine, type Policy } from '../src/sim/bots';
import type { FileKind, HullKind } from '../src/sim/types';
const KITS: [HullKind, FileKind[]][] = [
  ['tug', ['plate', 'plate', 'engine', 'you']], ['tug', ['plate', 'gun', 'engine', 'plate', 'you']],
  ['barge', ['plate', 'plate', 'clock', 'gun', 'you']], ['liner', ['plate', 'plate', 'plate', 'clock', 'gun', 'engine', 'you']],
];
const [names = 'idle,greedy', kinds = 'fight', levels = '1,2,3,4,5,6,7,8,9', nArg = '12', bossArg] = process.argv.slice(2);
const bots: Record<string, Policy> = { idle, greedy: greedy(), plan2: planner(2, 5), plan3: planner(3, 5),
  noEvict: greedy((s, a) => !((a.type === 'drop' || a.type === 'move') && s.bodies.some((b) => b.id !== s.youBody && b.files.some((f) => f.id === a.file && f.kind === 'update')))),
  aimOnly: greedy((_s, a) => a.type === 'aim') };
for (const kind of kinds.split(',')) for (const level of levels.split(',').map(Number)) for (const name of names.split(',')) {
  const n = Number(nArg); let dead = 0, freed = 0, foes = 0, moves = 0, beats = 0, files = 0, traced = 0; const t0 = Date.now(); const combos: Record<string, number> = {}; const types: Record<string, number> = {};
  for (let i = 0; i < n; i++) {
    const kit = KITS[Math.min(3, Math.floor(level / 2.5))]!;
    const fleet: Ship[] = [{ hull: kit[0], name: 'YOU', files: kit[1], crew: 0 }];
    const spec: NodeSpec = { kind: kind as NodeKind, level, seed: 31 + i * 101 + level * 7, ...(bossArg ? { boss: bossArg as 'carrier' } : {}) };
    const s = encounter(spec, fleet, []);
    foes += s.bodies.filter((b) => b.files.some((f) => f.kind === 'update')).length;
    if (process.env.V === '2') console.log(s.bodies.map(bodyLine).join(' '));
    const r = play(s, bots[name]!);
    if (r.over === 'dead') dead++; freed += r.freed; moves += r.moves; beats += r.beats; files += r.files;
    for (const c of r.combos) combos[c] = (combos[c] ?? 0) + 1; for (const a of r.log) types[a.type] = (types[a.type] ?? 0) + 1;
    if (process.env.V) console.log('  ', i, r.over, 'freed', r.freed, 'beats', r.beats);
  }
  void traced;
  console.log(`${kind} L${level} ${name.padEnd(7)} dead ${String(Math.round(100 * dead / n)).padStart(3)}% freed ${(freed / n).toFixed(1)}/${(foes / n).toFixed(1)} files ${(files / n).toFixed(1)} moves ${(moves / n).toFixed(1)} beats ${(beats / n).toFixed(0)} ${Date.now() - t0}ms ${JSON.stringify(types)} ${JSON.stringify(combos)}`);
}
