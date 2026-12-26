// The balance tables. Not a test: run by hand after touching files.ts or encounters.ts.
//   npx tsx tests/balance.ts runs   novice,average,expert 40 [from] [mule|dart|ambulance|beta1..3|again|derelict]
//                                                                         whole runs; again: not the first life; derelict: always to the rest stop
//   npx tsx tests/balance.ts levels idle,average fight,swarm 1,5,9 20    one battle, with the kit a run brings there
//   npx tsx tests/balance.ts tricks 40                                   one-trick players against the same skill
//   npx tsx tests/balance.ts without 100                                 the same boards without flying, aiming, ...
//   npx tsx tests/balance.ts entry  20                                   the way down, by what you bring
//   npx tsx tests/balance.ts loot   60                                   what each file in the loot pool is worth
import { human, idle, play, SKILLS, type Filter, type Policy, type Report, type Skill } from '../src/sim/bots';
import { cloneState, findFile, isWhite, resolve } from '../src/sim/step';
import { encounter, LOOT, type BossId, type NodeKind, type Ship } from '../src/sim/encounters';
import type { FileKind, HullKind, State } from '../src/sim/types';
import { playRun } from './playrun';

const KITS: { upTo: number; hull: HullKind; files: FileKind[] }[] = [
  { upTo: 2, hull: 'tug', files: ['plate', 'plate', 'engine', 'you'] },
  { upTo: 4, hull: 'tug', files: ['plate', 'plate', 'engine', 'gun', 'you'] },
  { upTo: 7, hull: 'barge', files: ['plate', 'plate', 'engine', 'clock', 'gun', 'you'] },
  { upTo: 9, hull: 'liner', files: ['plate', 'plate', 'plate', 'shield', 'clock', 'gun', 'you'] },
];
const ofFile = (s: State, id: number, kind: FileKind): boolean => s.bodies.some((b) => b.files.some((f) => f.id === id && f.kind === kind));
const evicts: Filter = (s, a) => (a.type === 'move' || a.type === 'drop') && ofFile(s, a.file, 'update');
const hops: Filter = (s, a) => a.type === 'move' && ofFile(s, a.file, 'you') && a.to !== s.youBody;
export const TRICKS: Record<string, Filter> = {
  everything: () => true,
  aimOnly: (_s, a) => a.type === 'aim', evictOnly: evicts, hopOnly: hops, flyOnly: (_s, a) => a.type === 'fly',
  neverEvict: (s, a) => !evicts(s, a), neverFly: (_s, a) => a.type !== 'fly', neverAim: (_s, a) => a.type !== 'aim', neverHop: (s, a) => !hops(s, a),
};

const mean = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
const pct = (n: number, of: number): string => `${Math.round((100 * n) / Math.max(1, of))}%`.padStart(4);
const tally = (xs: string[]): string => {
  const m = new Map<string, number>();
  for (const x of xs) m.set(x, (m.get(x) ?? 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1]).map(([k, n]) => `${k} ${n}`).join(', ');
};
/** What each move was, in a player's words. */
function verbs(r: Report, s0: State): string[] {
  let s = cloneState(s0);
  const out: string[] = [];
  for (const a of r.log) {
    if (a.type === 'move' || a.type === 'drop') {
      const src = findFile(s, a.file);
      if (src) {
        const from = src.body.id === s.youBody ? 'mine' : isWhite(src.body) ? 'white' : src.body.freed ? 'freed' : src.body.hull;
        const to = a.type === 'drop' ? null : s.bodies.find((b) => b.id === a.to);
        const dest = a.type === 'drop' ? 'space' : to!.id === src.body.id ? 'reorder' : to!.id === s.youBody ? 'me' : isWhite(to!) ? 'white' : to!.freed ? 'freed' : to!.hull;
        out.push(`${src.file.kind}:${from}>${dest}`);
      }
    } else if (a.type !== 'wait' && a.type !== 'fly') out.push(a.type);
    const after = resolve(s, a);
    if (a.type === 'fly') out.push(after.events.some((e) => e.k === 'steal' && e.scoop) ? 'fly-and-scoop' : 'fly');
    s = after;
  }
  return out;
}

/** Moves by what they are for. */
function family(verb: string): string {
  if (!verb.includes(':')) return verb;
  const [kind, way] = verb.split(':') as [string, string];
  const [from, to] = way.split('>') as [string, string];
  if (kind === 'you') return to === 'reorder' ? 'reorder' : 'hop';
  if (kind === 'update') return from === 'white' ? 'evict' : 'throw-update-out';
  if (to === 'reorder') return 'reorder';
  if (from === 'missile' || from === 'drone') return 'disarm';
  if (from === 'white') return 'steal';
  if (to === 'white') return 'plant';
  if (to === 'freed') return 'give-to-friend';
  return kind === 'plate' ? 'take-armour' : 'salvage';
}

const [mode, ...args] = process.argv.slice(2);

const road = (how: string): Parameters<typeof playRun>[2] =>
  how.startsWith('beta') ? { beta: Number(how.slice(4)) } : how === 'again' ? { version: '1.1' } : how === 'derelict' ? { prefer: 'derelict' } : how ? { start: how } : {};

function runs(label: string, skill: Skill, n: number, from: number, filter?: Filter, how = ''): void {
  const t = Date.now();
  const all = Array.from({ length: n }, (_, i) => playRun(`balance-${from + i}`, skill, { ...(filter ? { filter } : {}), ...road(how) }));
  const legs = all.flatMap((r) => r.legs);
  console.log(`${label.padEnd(11)} won ${pct(all.filter((r) => r.won).length, n)}  systems ${mean(all.map((r) => r.systems)).toFixed(1)}  people ${mean(all.map((r) => r.people)).toFixed(0)}`
    + `  bar ${mean(all.filter((r) => r.won).map((r) => r.install)).toFixed(0)}  moves ${mean(legs.map((l) => l.report.moves)).toFixed(1)}  beats ${mean(legs.map((l) => l.report.beats)).toFixed(1)}  ${((Date.now() - t) / n / 1000).toFixed(1)}s/run`);
  if (filter) return;
  console.log(`  died in: ${tally(all.flatMap((r) => (r.diedIn ? [`${r.diedIn}@${r.systems}`] : [])))}`);
  const seen = tally(legs.map((l) => l.kind)).split(', ').map((q) => q.split(' ')[0]!);
  const last = all.flatMap((r) => r.legs.filter((l) => l.kind === 'entry')), down = last.filter((l) => l.report.over !== 'dead');
  const behind = (l: typeof legs[number]): number => l.opening.bodies.filter((b) => b.freed && b.id !== l.opening.youBody).reduce((sum, b) => sum + b.crew, 0);
  console.log(`  on the way down: in ${tally(last.map((l) => l.opening.bodies[0]!.hull))}; winners brought ${mean(down.map(behind)).toFixed(0)} people behind them and lost ${mean(down.map((l) => l.report.end.lost)).toFixed(0)}; bar on arrival ${mean(down.map((l) => l.bar)).toFixed(0)}`);
  console.log(`  death rate: ${seen.map((k) => { const l = legs.filter((q) => q.kind === k); return `${k} ${pct(l.filter((q) => q.report.over === 'dead').length, l.length).trim()} of ${l.length}`; }).join(', ')}`);
  const regions: [string, number, number][] = [['1', 0, 3], ['2', 4, 7], ['3', 8, 11]];
  const rate = (q: typeof legs): string => `${pct(q.filter((l) => l.report.over === 'dead').length, q.length).trim()} of ${q.length}`;
  console.log(`  by region: ${regions.map(([name, a, b]) => { const l = legs.filter((q) => q.col >= a && q.col <= b); const boss = (k: string): boolean => ['carrier', 'foundry', 'server'].includes(k); return `${name}: boss ${rate(l.filter((q) => boss(q.kind)))}, others ${rate(l.filter((q) => !boss(q.kind)))}`; }).join('; ')}`);
  const acts = legs.flatMap((l) => l.report.log.filter((a) => a.type !== 'wait'));
  const shares = tally(legs.flatMap((l) => verbs(l.report, l.opening).map(family))).split(', ').map((q) => { const [k, c] = q.split(' '); return `${k} ${pct(Number(c), acts.length).trim()}`; });
  console.log(`  what they do: ${shares.join(', ')}`);
  if (process.env.V) console.log(`  moves: ${tally(legs.flatMap((l) => verbs(l.report, l.opening)))}`);
  console.log(`  combos: ${tally(legs.flatMap((l) => l.report.combos))}`);
}

if (mode === 'runs') {
  const [names = 'novice,average', n = '20', from = '0', how = ''] = args;
  for (const k of names.split(',') as (keyof typeof SKILLS)[]) runs(k, SKILLS[k], Number(n), Number(from), undefined, how);
} else if (mode === 'tricks') {
  const [n = '30', who = Object.keys(TRICKS).join(','), skill = 'average', from = '0'] = args;
  for (const k of who.split(',')) runs(k, SKILLS[skill as keyof typeof SKILLS], Number(n), Number(from), TRICKS[k]!);
} else if (mode === 'levels') {
  const [names = 'idle,average', kinds = 'fight', levels = '1,2,3,4,5,6,7,8,9', n = '20'] = args;
  for (const kind of kinds.split(',')) for (const level of levels.split(',').map(Number)) for (const name of names.split(',')) {
    const kit = KITS.find((k) => level <= k.upTo)!;
    const fleet: Ship[] = [{ hull: kit.hull, name: 'YOU', files: kit.files, crew: 0 }];
    const boss = ['carrier', 'foundry', 'server'].includes(kind) ? (kind as BossId) : null;
    let director = 0;
    const all = Array.from({ length: Number(n) }, (_, i) => {
      const t = performance.now();
      const s = encounter({ kind: boss ? 'boss' : (kind as NodeKind), level, seed: 31 + i * 101 + level * 7, ...(boss ? { boss } : {}) }, fleet, []);
      director += performance.now() - t;
      const bot: Policy = name === 'idle' ? idle : human(SKILLS[name as keyof typeof SKILLS], i + 1);
      return { r: play(s, bot), foes: s.bodies.filter((b) => b.files.some((f) => f.kind === 'update')).length };
    });
    const rs = all.map((q) => q.r);
    console.log(`${kind.padEnd(8)} L${level} ${name.padEnd(8)} dead ${pct(rs.filter((r) => r.over === 'dead').length, rs.length)}  freed ${mean(rs.map((r) => r.freed)).toFixed(1)}/${mean(all.map((q) => q.foes)).toFixed(1)}`
      + `  files ${mean(rs.map((r) => r.files)).toFixed(1)}  moves ${mean(rs.map((r) => r.moves)).toFixed(1)}  beats ${mean(rs.map((r) => r.beats)).toFixed(0)}  director ${(director / rs.length).toFixed(0)}ms  ${tally(rs.flatMap((r) => r.combos))}`);
  }
} else if (mode === 'without') {
  // One battle at a time, the same boards, with an engine and a gun aboard: what refusing one kind of move costs.
  const [n = '100', who = 'everything,neverFly,neverAim,neverEvict,neverHop', kinds = 'fight,swarm,low,flare'] = args;
  for (const kind of kinds.split(',') as NodeKind[]) for (const k of who.split(',')) {
    const rs = Array.from({ length: Number(n) }, (_, i) => play(
      encounter({ kind, level: 3 + (i % 7), seed: 5 + i * 31 }, [{ hull: 'liner', name: 'YOU', files: ['plate', 'plate', 'plate', 'engine', 'clock', 'gun', 'you'], crew: 0 }], [], LOOT, 2),
      human(SKILLS.average, i, TRICKS[k]!)));
    console.log(`${kind.padEnd(6)} ${k.padEnd(11)} dead ${pct(rs.filter((r) => r.over === 'dead').length, rs.length)}  files left ${mean(rs.map((r) => r.files)).toFixed(1)}  freed ${mean(rs.map((r) => r.freed)).toFixed(1)}  flights ${mean(rs.map((r) => r.log.filter((a) => a.type === 'fly').length)).toFixed(1)}`);
  }
} else if (mode === 'entry') {
  // Alone, with these files, from the first burn to the gate.
  const [n = '20'] = args;
  const kits: [HullKind, FileKind[]][] = [
    ['tug', ['engine', 'you']], ['tug', ['plate', 'plate', 'plate', 'engine', 'gun', 'you']], ['liner', ['plate', 'plate', 'plate', 'plate', 'engine', 'gun', 'you']],
    ['carrier', ['plate', 'plate', 'plate', 'plate', 'plate', 'plate', 'shield', 'engine', 'you']],
    ['server', ['plate', 'plate', 'plate', 'plate', 'plate', 'plate', 'plate', 'clock', 'shield', 'engine', 'you']],
  ];
  const who: [string, (i: number) => Policy][] = [['idle', () => idle], ...(['novice', 'average', 'expert'] as const).map((k): [string, (i: number) => Policy] => [k, (i) => human(SKILLS[k], i)]),
    ['average, never flies', (i) => human(SKILLS.average, i, TRICKS.neverFly!)]];
  for (const [hull, files] of kits) console.log(`${`${hull} with ${files.length} files`.padEnd(21)} alive: ${who.map(([name, bot]) => {
    const alive = Array.from({ length: Number(n) }, (_, i) => play(encounter({ kind: 'entry', level: 9, seed: 9000 + i * 77 }, [{ hull, name: 'YOU', files, crew: 0 }], []), bot(i + 1))).filter((q) => q.over !== 'dead').length;
    return `${name} ${pct(alive, Number(n)).trim()}`;
  }).join(', ')}`);
  // With 1,320 people behind you: what the files you give them buy.
  for (const [hull, files] of kits.slice(1)) for (const each of [0, 1, 2, 4]) for (const k of ['average', 'expert'] as const) {
    const mates: Ship[] = (['liner', 'carrier'] as const).map((h, i) => ({ hull: h, name: h.toUpperCase(), files: Array.from({ length: each }, () => 'plate' as const), crew: [420, 900][i]! }));
    const ends = Array.from({ length: Number(n) }, (_, i) => play(encounter({ kind: 'entry', level: 9, seed: 9000 + i * 77 }, [{ hull, name: 'YOU', files, crew: 0 }, ...mates], []), human(SKILLS[k], i + 1))).filter((q) => q.over !== 'dead');
    console.log(`${`${hull} with ${files.length} files`.padEnd(21)} ${each} on each follower, ${k.padEnd(7)} alive ${pct(ends.length, Number(n))}  of 1320 people lost ${mean(ends.map((q) => q.end.lost)).toFixed(0)}`);
  }
} else if (mode === 'loot') {
  // The same boards twice, with the file aboard and with a plate in its place; and how often that changes anything.
  const [n = '60', which = LOOT.join(',')] = args;
  const kitFor = (k: FileKind): Ship[] => {
    const under: FileKind[] = k === 'copy' ? ['bomb', 'gun', 'you'] : ['gun', 'you'];
    return [{ hull: 'liner', name: 'YOU', crew: 0, files: k === 'zip' ? ['plate', 'plate', 'plate', 'gun', 'zip', 'you'] : ['plate', 'plate', 'plate', k, ...under] }];
  };
  const plain = (k: FileKind): Ship[] => kitFor(k).map((q) => ({ ...q, files: q.files.map((f) => (f === k ? 'plate' : f)) }));
  for (const kind of which.split(',') as FileKind[]) {
    const has = { alive: 0, freed: 0, files: 0 }, not = { alive: 0, freed: 0, files: 0 };
    let differs = 0;
    for (let i = 0; i < Number(n); i++) {
      const spec = { kind: (['fight', 'fight', 'swarm', 'low'] as const)[i % 4]!, level: 4 + (i % 5), seed: 977 + i * 31 };
      const go = (fleet: Ship[]): Report => play(encounter(spec, fleet, [], LOOT, 1), human(SKILLS.average, i));
      const a = go(kitFor(kind)), b = go(plain(kind));
      for (const [r, sum] of [[a, has], [b, not]] as const) { sum.alive += Number(r.over !== 'dead'); sum.freed += r.freed; sum.files += r.files; }
      differs += Number(a.over !== b.over || a.freed !== b.freed || a.files !== b.files);
    }
    const line = (q: typeof has): string => `alive ${pct(q.alive, Number(n))} freed ${(q.freed / Number(n)).toFixed(2)} files ${(q.files / Number(n)).toFixed(2)}`;
    console.log(`${kind.padEnd(8)} ${line(has)}   a plate instead: ${line(not)}   battles that end differently ${pct(differs, Number(n))}`);
  }
} else throw new Error('balance.ts runs | levels | tricks | without | entry | loot');
