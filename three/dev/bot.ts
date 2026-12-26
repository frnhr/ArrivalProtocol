// Plays contracts by actions only, at the pace of a hand, and says how much of the trace a clean run used. `npx tsx three/dev/margins.ts` prints tables.
import { findRoute } from '../src/sim/place';
import { REMEMBER } from '../src/sim/balance';
import type { Action, Contract, Event, File, Id, Machine, Program, Sim, Want, World } from '../src/sim/types';

export interface Run { contract: Id; machine: Id; relays: number; watch: number; traceTime: number; used: number | null /* share of the trace, null: nobody looked */; seconds: number; end: 'cut' | 'traced' | 'shadow' | 'stuck'; clean: boolean; why?: string }
export interface Hand { /** at most */ relays?: number; /** seconds between two actions */ pace?: number; /** seconds to look round after signing in */ look?: number; greedy?: boolean; log?: (s: string) => void }

const files = (m: Machine | undefined): File[] => m?.folders.flatMap((f) => f.files) ?? [];
const own = (w: World, p: Program): File | undefined => w.gateway.memory.filter((f) => f.program === p && f.part_of === undefined).sort((a, b) => (b.v ?? 1) - (a.v ?? 1))[0];

export class Bot {
  readonly runs: Run[] = []; events: Event[] = [];
  constructor(readonly w: World, readonly sim: Sim, readonly hand: Hand = {}) {}
  act(a: Action): boolean { const no = this.sim.why(this.w, a); if (no) { this.hand.log?.(`${a.t}: ${no}`); return false; } this.events.push(...this.sim.act(this.w, a)); return true; }
  wait(s: number, until: () => boolean = () => false): void { for (let t = 0; t < s && !until() && !this.w.ending; t += 0.1) this.events.push(...this.sim.step(this.w, 0.1)); }
  /** Build a way by hand and dial it. */
  connect(to: Id, relays = this.hand.relays ?? 5): boolean {
    const { w, sim } = this, m = sim.machine(w, to); if (!m || !w.nodes.find((n) => n.id === m.node)?.known) return false;
    for (let i = 0; i < 400 && !w.ending; i++) {
      const r = findRoute(w, m.node, m.watch ? 'deep' : 'short', m.watch ? relays : 3);
      if (r && sim.route(w, r).left > 35 && (!m.watch || r.length - 2 >= Math.min(relays, 3) || i > 100) && this.act({ t: 'plan', route: r }) && this.act({ t: 'connect' })) { this.wait(25, () => !w.link || w.link.up === w.link.route.length - 1); if (w.link) return true; }
      this.wait(5);
    }
    return false;
  }
  private use(p: Program, on: Extract<Action, { t: 'use' }>['on']): boolean { const f = own(this.w, p); return !!f && this.act({ t: 'use', program: f.id, on }); }
  /** One visit: get in, do it, erase the line, cut. Copying and erasing side by side. */
  visit(c: Id, to: Id, wants: readonly Want[]): Run {
    const { w, sim, hand } = this, pace = hand.pace ?? 2, m = sim.machine(w, to)!, run: Run = { contract: c, machine: to, relays: 0, watch: m.watch, traceTime: 0, used: null, seconds: 0, end: 'stuck', clean: true }; this.runs.push(run);
    const since = w.now - Number(w.flags[`traceat:${to}`] ?? -1e9); if (since < REMEMBER && Number(w.flags[`trace:${to}`]) > 12) this.wait(REMEMBER - since + 1); // they are still awake
    if (!this.connect(to)) return { ...run, why: 'no way there' };
    const l = w.link!, start = w.now, alive = (): boolean => w.link === l; run.relays = l.route.length - 2; run.traceTime = l.traceTime; this.events = [];
    const idle = (n = 60): void => this.wait(n, () => !alive() || !w.running.some((r) => r.t !== 'mask' && r.t !== 'bypass')), stop = (y: string): void => { run.why ??= y; };
    if (m.watch && own(w, 'mask')) { this.use('mask', { t: 'machine' }); this.wait(pace); }
    if (l.rights !== 'admin') { const a = m.accounts.find((x) => x.rights === 'admin') ?? m.accounts[0], known = w.keys.filter((x) => x.machine === m.id), k = known.find((x) => x.user === a?.user) ?? (wants.every((x) => x.t === 'have' || x.t === 'told') ? known[0] : undefined); if (k) this.act({ t: 'signin', user: k.user, pass: k.pass }); else if (a) { if (!this.use('breaker', { t: 'password', user: a.user })) stop('cannot break in'); idle(); } }
    this.wait(hand.look ?? 5);
    const entry = l.entries?.[l.route.length - 1], wipe = (): void => { if (m.watch && entry && m.log.some((e) => e.id === entry) && !w.running.some((r) => r.t === 'wipe')) this.use('eraser', { t: 'entry', entry }); };
    if (m.lock && wants.some((x) => x.t !== 'have' && x.t !== 'told')) { if (!this.use('bypass', { t: 'machine' })) stop('no bypass'); this.wait(12, () => w.running.some((r) => r.t === 'bypass' && r.progress >= 1)); }
    for (const x of [...wants].sort((a, b) => Number(b.t === 'have') - Number(a.t === 'have'))) {
      if (!alive()) break; const f = 'file' in x ? files(m).find((y) => y.name === x.file) : undefined;
      if (x.t === 'have' && f) { if (!this.act({ t: 'copy', file: f.id })) stop(sim.why(w, { t: 'copy', file: f.id }) ?? 'copy'); }
      else if (x.t === 'gone' && f) this.use('eraser', { t: 'file', where: m.id, file: f.id });
      else if (x.t === 'present' && !f) { const y = w.gateway.memory.find((z) => z.name === x.file); if (!y || !this.act({ t: 'upload', file: y.id, folder: m.folders[0]!.name })) stop('cannot upload'); if (wants.some((z) => z.t === 'body')) idle(); }
      else if (x.t === 'line' && f) this.act({ t: 'edit', where: m.id, file: f.id, key: x.key, value: x.value });
      else if (x.t === 'body' && files(m).some((y) => y.name === 'arrival.sys')) { this.use('eraser', { t: 'file', where: m.id, file: files(m).find((y) => y.name === 'arrival.sys')!.id }); idle(); }
      else if (x.t === 'body' && m.body[x.key] !== x.value) { const id = ({ tumble: 'gyro', lights: 'lights', panels: 'panels', bay: 'bay', engine: 'engine', dockedTo: 'clamps' } as Record<string, string>)[x.key]; if (!id || !this.act({ t: 'command', id })) stop(`cannot ${x.key}`); if (id === 'gyro') this.wait(40, () => m.body.tumble === 0 || !alive()); }
      this.wait(pace);
    }
    wipe(); if (hand.greedy) for (const f of files(m).filter((y) => y.worth)) { this.act({ t: 'copy', file: f.id }); this.wait(pace); }
    this.wait(pace); idle(90); wipe(); idle();
    if (!alive()) { run.end = this.events.some((e) => e.t === 'link-lost' && e.why === 'traced') ? 'traced' : 'shadow'; run.used = run.end === 'traced' ? 1 : null; } else { run.used = l.trace === null ? null : l.trace / l.traceTime; run.end = 'cut'; if (!this.stay) this.act({ t: 'hangup' }); }
    run.clean = !w.trails.some((t) => t.machine === m.id && !t.faint); run.seconds = w.now - start; return run;
  }
  /** The things only the story knows: a burn, a copy of yourself, an end. */
  private flag(c: Contract, flag: string, end: 'send' | 'erase' | 'leave'): void {
    const { w } = this, to = flag === 'odessa-burn' ? 'odessa' : flag === 'housed' || flag === 'moved' ? 'kite1' : { send: 'dispatch', erase: 'halden', leave: 'tallow' }[end], op = w.gateway.memory.find((f) => f.inUse), m = this.sim.machine(w, to)!;
    if (flag === 'odessa-burn') this.visit(c.id, to, [{ t: 'body', machine: to, key: 'engine', value: 1 }]);
    else if (flag === 'end' && end === 'erase') this.visit(c.id, to, [{ t: 'gone', machine: to, file: 'operator.master' }]);
    else { this.stay = true; this.visit(c.id, to, [{ t: 'present', machine: to, file: op!.name }]); this.stay = false; if (w.link) { if (this.act({ t: 'command', id: 'wake' })) this.hand.log?.(`awake on ${m.name}`); else this.act({ t: 'hangup' }); } }
  }
  /** ODESSA in one visit: arrival.sys comes back once and takes the heading with it. */
  private odessa(c: Contract): void {
    const { w, sim } = this, m = sim.machine(w, 'odessa')!, pace = this.hand.pace ?? 2, get = (n: string): File | undefined => files(m).find((f) => f.name === n), x = c.wants.find((y) => y.t === 'line');
    this.stay = true; this.visit(c.id, 'odessa', c.wants.filter((y) => y.t !== 'flag')); this.stay = false; if (!w.link) return; this.wait(6, () => !!get('arrival.sys'));
    for (let i = 0; i < 3 && w.link && !m.body.engine; i++) {
      const s = get('arrival.sys'); if (s) { this.use('eraser', { t: 'file', where: m.id, file: s.id }); this.wait(20, () => !get('arrival.sys')); this.wait(pace); }
      if (x?.t === 'line') this.act({ t: 'edit', where: m.id, file: get(x.file)!.id, key: x.key, value: x.value }); this.wait(pace); this.act({ t: 'command', id: 'engine' });
    }
    this.wait(16, () => !w.link); if (w.link) this.act({ t: 'hangup' });
  }
  /** Leave the link up at the end of a visit. */ private stay = false;
  /** Everything one contract asks for. */
  contract(c: Contract, end: 'send' | 'erase' | 'leave' = 'leave'): boolean {
    const { w, sim } = this; if (c.state === 'offered' && !this.act({ t: 'take', contract: c.id })) return false;
    for (let round = 0; round < 4; round++) {
      if (c.story === 'c8' && !w.flags['odessa-lit']) { this.odessa(c); continue; }
      const ok = sim.met(w, c), open = c.wants.filter((_, i) => !ok[i]), by = new Map<Id, Want[]>(); if (!open.length) break;
      for (const x of open) {
        if (x.t === 'flag') { if (!w.flags[x.flag] && !c.wants.some((y, i) => y.t !== 'flag' && !ok[i])) this.flag(c, x.flag, end); continue; }
        const at = 'machine' in x ? x.machine : x.t === 'have' ? x.from : null; if (!at) continue; by.set(at, [...(by.get(at) ?? []), x]);
        if (x.t === 'present' && !w.gateway.memory.some((f) => f.name === x.file)) { const from = w.machines.find((m) => m.id !== at && files(m).some((f) => f.name === x.file) && (m.open || w.keys.some((k) => k.machine === m.id))); if (from) this.visit(c.id, from.id, [{ t: 'have', file: x.file, from: from.id }]); }
      }
      for (const [at, wants] of by) this.visit(c.id, at, wants);
    }
    const told = Object.fromEntries(c.wants.flatMap((x) => (x.t === 'told' ? [[x.key, x.value]] : []))); return this.act({ t: 'send', contract: c.id, told });
  }
}
const SHOP = ['eraser 2', 'breaker 2', 'bypass 1', 'bank 1', 'mask 1', 'decode 1', 'cpu 2', 'router', 'breaker 3', 'bypass 3', 'bank 2', 'mask 3', 'cpu 3'];
export interface Career extends Hand { /** contracts to try */ most?: number; end?: 'send' | 'erase' | 'leave'; each?: (c: Contract, paid: boolean) => void }
/** Plays the board: buys what helps, throws away what is in the way, main contracts first. Returns the visits. */
export const bot = (w: World, sim: Sim, hand: Career = {}): Run[] => {
  const b = new Bot(w, sim, hand), tried = new Map<Id, number>(); let n = 0;
  for (let i = 0; i < 1500 && n < (hand.most ?? 20) && !w.ending; i++) {
    for (const item of SHOP) { const x = sim.store(w).find((y) => y.id === item); if (!x || x.has || x.rating > w.rating) continue; if (!sim.why(w, { t: 'buy', item })) b.act({ t: 'buy', item }); break; }
    const junk = w.link ? undefined : w.gateway.memory.find((f) => !f.program && !f.inUse && !w.contracts.some((c) => c.state === 'taken' && c.gives?.files?.some((g) => g.name === f.name)));
    if (junk) { if (!b.act({ t: 'sell', file: junk.id })) { const e = own(w, 'eraser'); if (e && b.act({ t: 'use', program: e.id, on: { t: 'file', where: null, file: junk.id } })) b.wait(junk.size + 1); } }
    const can = (c: Contract): boolean => c.wants.every((x) => { if (x.t === 'flag') return x.flag !== 'end' || hand.end !== 'erase' || (own(w, 'bypass')?.v ?? 0) >= 2; const m = sim.machine(w, 'machine' in x ? x.machine : ''); return !m?.lock || x.t === 'have' || (own(w, 'bypass')?.v ?? 0) >= m.lock; });
    const c = w.contracts.filter((x) => (x.state === 'offered' || x.state === 'taken') && x.needs <= w.rating && (tried.get(x.id) ?? 0) < 2 && can(x)).sort((x, y) => Number(!!y.story) - Number(!!x.story))[0];
    if (!c) { b.wait(20); continue; } tried.set(c.id, (tried.get(c.id) ?? 0) + 1); n++; const paid = b.contract(c, hand.end ?? 'leave'); hand.each?.(c, paid); if (!paid && c.state === 'taken' && (tried.get(c.id) ?? 0) > 1 && !c.story) b.act({ t: 'drop', contract: c.id }); b.wait(15);
  }
  return b.runs;
};
export const table = (runs: readonly Run[]): string => ['contract     machine      relays watch  trace  used   secs  end', ...runs.map((r) => `${r.contract.padEnd(13)}${r.machine.padEnd(13)}${String(r.relays).padEnd(7)}${String(r.watch).padEnd(7)}${r.traceTime.toFixed(0).padEnd(7)}${(r.used === null ? '-' : `${Math.round(r.used * 100)}%`).padEnd(7)}${r.seconds.toFixed(0).padEnd(6)}${r.end}${r.clean ? '' : ', line left'}${r.why ? ` (${r.why})` : ''}`)].join('\n');
