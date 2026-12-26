// A whole run played by a bot: newRun -> choices -> openNode -> play -> settle -> repack, to the end.
import { FILE_WORTH, human, play, SKILLS, type Filter, type Report, type Skill } from '../src/sim/bots';
import { FILES, HULLS } from '../src/sim/files';
import { makeRng } from '../src/sim/rng';
import { choices, LOOT, newRun, openNode, people, settle, type MapNode, type Run } from '../src/sim/run';
import type { NodeKind } from '../src/sim/encounters';
import type { FileKind, State } from '../src/sim/types';

// Top to bottom: what a sensible player lets burn first. `you` always sits at the bottom.
const ORDER: FileKind[] = ['plate', 'update', 'lock', 'zip', 'copy', 'sleep', 'engine', 'rm', 'undo', 'shield', 'forge', 'link', 'proxy', 'hook', 'launcher', 'gun', 'rail', 'mass', 'bomb'];
const GUNS: FileKind[] = ['rail', 'launcher', 'hook', 'gun'];

/** Repack the convoy: the roomiest hull with the best files for you, guns and what is left for the two who follow. */
export function repack(run: Run, last: boolean): void {
  run.fleet.sort((a, b) => Number(b.files.includes('update')) - Number(a.files.includes('update')) || HULLS[b.hull].slots - HULLS[a.hull].slots);
  const [mine, ...others] = run.fleet;
  const pool = run.fleet.flatMap((f) => f.files).filter((k) => k !== 'you');
  const take = (k: FileKind): boolean => { const i = (pool as FileKind[]).indexOf(k); if (i >= 0) pool.splice(i, 1); return i >= 0; };
  const room = HULLS[mine!.hull].slots - 1;
  const kit: FileKind[] = [];
  if (take('update')) kit.push('update');
  const gun = GUNS.find((k) => take(k));
  if (gun) kit.push(gun);
  if (take('engine')) kit.push('engine');                // a ship that cannot fly cannot hide
  const boost: FileKind | null = kit.length >= room ? null : gun && gun !== 'hook' && take('clock') ? 'clock' : gun && take('fan') ? 'fan' : null;
  // Half the folder is armour; the rest goes to the most valuable machines.
  while (kit.length + (boost ? 1 : 0) < room && kit.filter((k) => k === 'plate').length < Math.floor(room / 2) && take('plate')) kit.push('plate');
  const rest = pool.filter((k) => !['plate', 'bomb', 'mass', 'lock', 'gun', 'clock', 'fan'].includes(k)).sort((a, b) => FILE_WORTH[b] - FILE_WORTH[a]);
  for (const k of rest) if (kit.length + (boost ? 1 : 0) < room && !(k !== 'plate' && kit.includes(k)) && take(k)) kit.push(k);
  while (kit.length + (boost ? 1 : 0) < room && take('plate')) kit.push('plate');
  // Before the way down there is nothing left to fight: every slot is heat shield.
  if (last) for (const k of pool.filter((q) => q !== 'bomb' && q !== 'plate')) if (kit.length + (boost ? 1 : 0) < room && take(k)) kit.push(k);
  kit.sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
  if (boost && gun) kit.splice(kit.indexOf(gun), 0, boost);
  if (kit.includes('zip')) kit.push(...kit.splice(kit.indexOf('zip'), 1));   // right above you: a hop costs one beat
  mine!.files = [...kit, 'you'];
  // Followers: engines and guns first, then whatever fits. What does not fit is left behind.
  pool.sort((a, b) => FILES[b].size - FILES[a].size);
  for (const o of others) o.files = [];
  for (const k of pool) {
    const o = others.filter((q) => q.files.length < HULLS[q.hull].slots).sort((a, b) => a.files.length - b.files.length)[0];
    if (o) o.files.push(k);
  }
  for (const o of others) o.files.sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b));
}

/** What a beginner does between battles: keeps the ship, hides at the bottom, grabs whatever fits the empty slots. */
function topUp(run: Run): void {
  const [mine, ...others] = run.fleet;
  mine!.files = [...mine!.files.filter((k) => k !== 'you'), 'you'];
  for (const o of others) {
    for (const k of o.files.slice()) {
      if (k === 'bomb' || mine!.files.length >= HULLS[mine!.hull].slots) continue;
      o.files.splice(o.files.indexOf(k), 1);
      mine!.files.unshift(k);
    }
  }
}

export interface Leg { col: number; kind: string; bar: number; opening: State; report: Report }
export interface RunReport { won: boolean; systems: number; diedIn: string | null; people: number; install: number; legs: Leg[]; run: Run }

export function playRun(seed: string, skill: Skill, opts: { filter?: Filter; start?: string; unlocked?: FileKind[]; beta?: number; version?: string; prefer?: NodeKind } = {}): RunReport {
  const run = newRun(seed, opts.version ?? '1.0', { ...(opts.unlocked ? { unlocked: opts.unlocked } : {}), ...(opts.start ? { start: opts.start } : {}), beta: opts.beta ?? 0 });
  const rng = makeRng(run.seed ^ 0x5bd1e995);
  const legs: Leg[] = [];
  let node: MapNode | undefined;
  while (!run.done) {
    const roads = choices(run), any = rng.pick(roads);
    node = roads.find((n) => n.spec.kind === opts.prefer) ?? any;
    if (run.battles > 0) { if (skill === SKILLS.novice) topUp(run); else repack(run, node.spec.kind === 'entry'); }
    const opening = openNode(run, node);
    const report = play(opening, human(skill, rng.int(1, 1e9), opts.filter));
    legs.push({ col: node.col, kind: node.spec.boss ?? node.spec.kind, bar: run.install, opening, report });
    if (report.over === 'dead') { run.done = 'dead'; break; }
    settle(run, node, report.end);
  }
  return { won: run.done === 'home', systems: run.battles, diedIn: run.done === 'dead' ? node!.spec.boss ?? node!.spec.kind : null, people: people(run), install: run.install, legs, run };
}

export { LOOT };
