// The whole story by actions only, to each end; then a player who presses everything.
import assert from 'node:assert/strict';
import { bot } from '../dev/bot';
import { sim } from '../src/sim';
import type { Action, Id, World } from '../src/sim/types';

const errors: string[] = []; const err = console.error; console.error = (...a: unknown[]): void => { errors.push(a.map(String).join(' ')); };
const test = (name: string, f: () => void): void => { const t = Date.now(); try { f(); assert.deepEqual(errors, []); console.log(`  ok   ${name} (${Date.now() - t} ms)`); } catch (e) { process.exitCode = 1; console.log(`  FAIL ${name}\n${(e as Error).stack}`); } errors.length = 0; };

for (const [seed, end] of [[1, 'send'], [2, 'erase'], [3, 'leave']] as const) test(`the story from the first contract to "${end}"`, () => {
  const w = sim.create(seed, 'x'), first: string[] = [], runs = bot(w, sim, { relays: 6, most: 70, end, each: (c, paid) => { if (c.story && paid) first.push(c.story); } });
  assert.equal(w.ending, end, `reached ${first.join(' ')}, now ${JSON.stringify(w.contracts.filter((c) => c.story).map((c) => `${c.id} ${c.state}`))}`);
  for (const id of ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8', 'c9', 'c10']) assert.ok(first.includes(id), `${id} paid`);
  const broke = runs.filter((r) => ['c1', 'c3', 'c4', 'c5'].includes(r.contract) && r.used !== null), mean = broke.reduce((s, r) => s + r.used!, 0) / broke.length; assert.ok(mean > 0.35 && mean < 0.75, `a clean run used ${mean.toFixed(2)}`);
});
test('the shortest way is too short, four relays are enough', () => {
  const used = (relays: number): number => { const w = sim.create(5, 'x'), runs = bot(w, sim, { relays, most: 3 }).filter((r) => r.contract === 'c3'); return runs[0]?.used ?? 1; }; const a = used(1), b = used(4); assert.ok(a > 0.9, `one relay ${a}`); assert.ok(b > 0.45 && b < 0.75, `four relays ${b}`);
});
test('a player who presses everything: nothing breaks, the world stays plain JSON', () => {
  for (let seed = 1; seed <= 6; seed++) {
    let s = seed * 7919; const r = (): number => (s = (s * 48271) % 2147483647) / 2147483647, of = <T,>(l: readonly T[]): T | undefined => l[Math.floor(r() * l.length)];
    let w: World = sim.create(seed, 'x'); w.credits = 20000; w.rating = 30; w.gateway.blocks = 36; for (const n of w.nodes) n.known = true;
    for (const m of w.machines) for (const a of m.accounts) if (r() < 0.7) w.keys.push({ machine: m.id, user: a.user, pass: a.pass });
    for (let i = 0; i < 4000 && !w.ending; i++) {
      const m = w.link ? sim.machine(w, w.link.machine) : undefined, files = m?.folders.flatMap((f) => f.files) ?? [], f = of(files)?.id ?? 'x', p = of(w.gateway.memory)?.id ?? 'x', key = m && w.keys.find((k) => k.machine === m.id), node = of(w.nodes)?.id as Id;
      const a = of<Action>([{ t: 'auto', to: node }, { t: 'connect' }, { t: 'connect' }, ...(r() < 0.1 ? [{ t: 'hangup' } as const] : []), { t: 'patch', relay: node }, { t: 'last' }, { t: 'signin', user: key?.user ?? 'a', pass: key?.pass ?? 'b' }, { t: 'copy', file: f }, { t: 'upload', file: p, folder: of(m?.folders ?? [])?.name ?? '' }, { t: 'use', program: p, on: { t: 'file', where: m?.id ?? null, file: f } }, { t: 'use', program: p, on: { t: 'file', where: null, file: of(w.gateway.memory)?.id ?? 'x' } },
        { t: 'use', program: p, on: { t: 'machine' } }, { t: 'use', program: p, on: { t: 'password', user: m?.accounts[0]?.user ?? 'a' } }, { t: 'use', program: p, on: { t: 'entry', entry: of(m?.log ?? [])?.id ?? 'x' } }, { t: 'command', id: (m && of(sim.commands(w, m))?.id) ?? 'x' }, { t: 'buy', item: of(sim.store(w))!.id }, { t: 'burn' }, { t: 'take', contract: of(w.contracts)?.id ?? 'x' }, { t: 'send', contract: of(w.contracts)?.id ?? 'x' }, { t: 'sell', file: p }, { t: 'share', task: of(w.running)?.id ?? 'x', share: Math.floor(r() * 3) }, { t: 'speed', speed: of([0, 1, 8, 60] as const)! }, { t: 'order', from: 1, to: 3 }])!;
      const no = sim.why(w, a), es = sim.act(w, a); if (no) assert.equal(es.length, 0, `${a.t}: ${no}`); for (let k = 0; k < 8; k++) sim.step(w, 0.25);
      assert.ok(Number.isFinite(w.credits) && Number.isFinite(w.now)); assert.ok(sim.used(w) <= w.gateway.blocks, `memory ${sim.used(w)} of ${w.gateway.blocks} after ${a.t}`); assert.ok(w.gateway.memory.some((x) => x.inUse)); for (const x of w.machines) assert.ok(x.body.tumble >= 0 && x.body.tumble <= 1);
      if (i % 500 === 0) { const j = JSON.stringify(w); assert.ok(!/NaN/.test(j)); assert.ok(j.length < 2.5e6, `${j.length} bytes`); w = JSON.parse(j) as World; }
    }
  }
});
console.error = err;
