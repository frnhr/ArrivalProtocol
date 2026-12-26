// Plays the whole story with real actions, then looks for loose ends in the world.
import assert from 'node:assert/strict';
import { sim } from '../src/sim';
import { program } from '../src/sim/make';
import { findRoute } from '../src/sim/place';
import type { Contract, Event, Id, World } from '../src/sim/types';

const times: string[] = [];
const wait = (w: World, s: number, until?: () => boolean): Event[] => { const es: Event[] = []; for (let t = 0; t < s && !until?.(); t += 0.25) es.push(...sim.step(w, 0.25)); return es; };
const act = (w: World, a: Parameters<typeof sim.act>[1]): Event[] => { const no = sim.why(w, a); assert.equal(no, null, `${JSON.stringify(a)}: ${no}`); return sim.act(w, a); };
const contract = (w: World, id: string): Contract => { const c = w.contracts.find((x) => x.id === id); assert.ok(c, `no contract ${id}`); return c; };
const tool = (w: World, name: string): Id => { const f = w.gateway.memory.find((x) => x.name === name); assert.ok(f, `no ${name}`); return f.id; };
const fileOn = (w: World, m: Id, name: string): Id => { const f = sim.machine(w, m)!.folders.flatMap((x) => x.files).find((x) => x.name === name); assert.ok(f, `${name} not on ${m}`); return f.id; };
const idle = (w: World): void => { wait(w, 90, () => !w.running.some((r) => r.t !== 'mask' && r.t !== 'bypass')); assert.ok(w.link, `the link went: ${w.log.at(-1)?.text}`); };
const HUMAN = 1.5; // seconds a person needs between two things
/** Connects over the longest route and signs in. */
const enter = (w: World, id: Id): void => {
  let r: Id[] | null = null; wait(w, 1500, () => !!(r = findRoute(w, id, 'deep'))); assert.ok(r, `no way to ${id}`);
  act(w, { t: 'plan', route: r }); act(w, { t: 'connect' }); wait(w, 60, () => !w.link || w.link.up === w.link.route.length - 1); assert.ok(w.link, `no link to ${id}`); wait(w, HUMAN);
  const m = sim.machine(w, id)!; if (w.link.rights === 'admin' || m.open) return;
  const key = w.keys.find((k) => k.machine === id); if (key) act(w, { t: 'signin', user: key.user, pass: key.pass }); else { act(w, { t: 'use', program: tool(w, 'breaker'), on: { t: 'password', user: m.accounts.at(-1)!.user } }); idle(w); } wait(w, HUMAN);
};
const leave = (w: World, id: string): void => {
  const l = w.link!, m = sim.machine(w, l.machine)!; if (m.watch && l.trace !== null) { const e = m.log.find((x) => x.mine && x.id === l.entries?.at(-1)); if (e && l.rights === 'admin') { act(w, { t: 'use', program: tool(w, 'eraser'), on: { t: 'entry', entry: e.id } }); idle(w); } }
  wait(w, HUMAN); times.push(`${id.padEnd(4)} ${m.name.padEnd(20)} ${l.route.length - 2} relays  ${l.trace === null ? 'no trace' : `${l.trace.toFixed(0)} of ${l.traceTime.toFixed(0)} s, ${Math.round((l.trace / l.traceTime) * 100)} %`}`); act(w, { t: 'hangup' });
};
const take = (w: World, id: string): Contract => { wait(w, 300, () => w.contracts.some((c) => c.id === id)); const c = contract(w, id); times.push(`-- ${c.title}: rating ${w.rating}, needs ${c.needs}, credits ${w.credits}, day ${sim.date(w).slice(11, 16)}`); w.rating = Math.max(w.rating, c.needs); act(w, { t: 'take', contract: id }); return c; };
const send = (w: World, id: string, told?: Record<string, string>): void => { act(w, told ? { t: 'send', contract: id, told } : { t: 'send', contract: id }); assert.equal(contract(w, id).state, 'done', id); };
const copy = (w: World, name: string): void => { act(w, { t: 'copy', file: fileOn(w, w.link!.machine, name) }); idle(w); wait(w, HUMAN); };
const upload = (w: World, name: string, folder: string): void => { act(w, { t: 'upload', file: tool(w, name), folder }); idle(w); wait(w, HUMAN); };
const command = (w: World, id: string): void => { act(w, { t: 'command', id }); wait(w, HUMAN); };
const buy = (w: World, ...ids: string[]): void => { for (const id of ids) { w.credits = Math.max(w.credits, 20000); act(w, { t: 'buy', item: id }); } };
const erase = (w: World, name: string): void => { act(w, { t: 'use', program: tool(w, 'eraser'), on: { t: 'file', where: w.link!.machine, file: fileOn(w, w.link!.machine, name) } }); idle(w); wait(w, HUMAN); };

const play = (seed: number, c8: 'save' | 'fail', end: 'send' | 'erase' | 'leave'): World => {
  const w = sim.create(seed, 'operator'); assert.equal(w.mail.length, 1); assert.equal(w.contracts.filter((c) => c.story).length, 1); assert.ok(w.contracts.filter((c) => c.needs > w.rating).length >= 5, "a ladder of coming work");
  // the shortest way to TEST-3 is too short, four relays are enough
  const short = findRoute(w, 'test3', 'short')!; assert.ok(sim.route(w, short).traceTime < 24, `short: ${sim.route(w, short).traceTime}`);
  take(w, 'c1'); enter(w, 'test3'); copy(w, 'hello'); command(w, 'lights'); leave(w, 'c1'); assert.equal(w.trails.length, 0); send(w, 'c1');
  take(w, 'c2'); enter(w, 'pier9'); copy(w, 'gyro.drv'); leave(w, 'c2'); enter(w, 'halcyon'); upload(w, 'gyro.drv', '/sys'); command(w, 'gyro'); wait(w, 60, () => sim.machine(w, 'halcyon')!.body.tumble === 0); leave(w, 'c2'); send(w, 'c2');
  buy(w, 'bank 1', 'eraser 2');
  take(w, 'c3'); enter(w, 'odessa'); copy(w, 'cargo.list'); leave(w, 'c3'); send(w, 'c3');
  take(w, 'c4'); enter(w, 'marlene'); command(w, 'bay'); leave(w, 'c4'); assert.equal(sim.machine(w, 'marlene')!.body.cargo, 7); send(w, 'c4');
  buy(w, 'bypass 1', 'bank 2', 'cpu 2', 'dish 2');
  take(w, 'c5'); enter(w, 'lark'); act(w, { t: 'use', program: tool(w, 'bypass'), on: { t: 'machine' } }); wait(w, 6);
  for (const [key, value] of [['2B', 'empty'], ['count', '5']] as const) { act(w, { t: 'edit', where: 'lark', file: fileOn(w, 'lark', 'passengers.list'), key, value }); wait(w, HUMAN); } leave(w, 'c5'); send(w, 'c5');
  take(w, 'c6'); if (c8 === 'save') act(w, { t: 'edit', where: null, file: tool(w, 'arrival.sys'), key: 'installer', value: 'nobody' });
  for (const id of ['olga', 'gannet', 'paloma']) { enter(w, id); upload(w, 'arrival.sys', '/sys'); leave(w, 'c6'); assert.equal(sim.machine(w, id)!.body.heading, 41); } send(w, 'c6'); act(w, { t: 'use', program: tool(w, 'eraser'), on: { t: 'file', where: null, file: tool(w, 'arrival.sys') } }); wait(w, 5);
  take(w, 'c7'); for (const [id, next] of [['threshold', 'cormorant'], ['cormorant', 'hammerfest'], ['hammerfest', 'kite1']] as const) { enter(w, id); act(w, { t: 'page', page: 'log' }); wait(w, 1); assert.ok(sim.machine(w, id)!.log.some((l) => l.from === next), `${id} does not lead to ${next}`); assert.ok(w.nodes.find((n) => n.id === next)!.known, `${next} not found`); leave(w, 'c7'); } send(w, 'c7', { name: 'kite-1' });
  wait(w, 200, () => w.contracts.some((c) => c.id === 'c8'));
  if (c8 === 'save') { take(w, 'c8'); enter(w, 'odessa'); erase(w, 'arrival.sys'); act(w, { t: 'edit', where: 'odessa', file: fileOn(w, 'odessa', 'course.nav'), key: 'heading', value: '118.4' }); wait(w, 5); assert.ok(sim.machine(w, 'odessa')!.folders.some((f) => f.files.some((x) => x.name === 'arrival.sys')), 'it comes back'); assert.ok(sim.why(w, { t: 'command', id: 'engine' })); erase(w, 'arrival.sys'); act(w, { t: 'edit', where: 'odessa', file: fileOn(w, 'odessa', 'course.nav'), key: 'heading', value: '118.4' }); command(w, 'engine'); assert.ok(sim.why(w, { t: 'send', contract: 'c8' }), 'not before the burn has ended'); wait(w, 14); const spare = w.nodes.find((n) => n.id === 'odessa')!.path; assert.ok(spare.t === 'transfer' && spare.then); leave(w, 'c8'); times.push(`   ${Math.round(480 - (w.now - 0))}`); times.pop(); send(w, 'c8'); wait(w, 600); assert.ok(!sim.machine(w, 'odessa')!.body.lost); assert.equal(w.flags.odessa, 'saved'); }
  else { act(w, { t: 'take', contract: 'c8' }); wait(w, 490); assert.equal(sim.machine(w, 'odessa')!.body.lost, 'moon'); assert.equal(contract(w, 'c8').state, 'failed'); assert.equal(w.flags.odessa, 'lost'); assert.ok(w.news.some((n) => n.text.startsWith('ODESSA LOST')) || wait(w, 30).some((e) => e.t === 'news')); }
  wait(w, 900, () => w.contracts.some((c) => c.id === 'c9')); if (!w.contracts.some((c) => c.id === 'c9')) assert.fail('c9 never came');
  if (contract(w, 'c9').state === 'offered') take(w, 'c9'); wait(w, 700, () => !!w.hunt); assert.ok(w.hunt, 'nobody came'); enter(w, 'kite1'); upload(w, 'operator', '/memory'); command(w, 'wake'); assert.equal(w.gateway.node, 'kite1'); assert.equal(w.hunt, null); send(w, 'c9');
  buy(w, 'bank 1'); buy(w, 'cpu 2', 'dish 2'); w.rating = 45; buy(w, 'bank 2', 'mask 3', 'breaker 3', 'eraser 3', 'bypass 3');
  take(w, 'c10'); enter(w, 'halden'); copy(w, 'register.list'); leave(w, 'c10'); send(w, 'c10'); take(w, 'c11');
  if (end === 'erase') { enter(w, 'halden'); act(w, { t: 'use', program: tool(w, 'bypass'), on: { t: 'machine' } }); wait(w, 6); erase2(w, 'operator.master'); }
  else { const id = end === 'send' ? 'dispatch' : 'tallow'; enter(w, id); act(w, { t: 'upload', file: tool(w, 'operator'), folder: end === 'send' ? '/out' : '/sleepers' }); wait(w, 60, () => !w.running.length || !!w.ending); if (end === 'leave') act(w, { t: 'command', id: 'wake' }); }
  assert.equal(w.ending, end); return w;
};
const erase2 = (w: World, name: string): void => { act(w, { t: 'use', program: tool(w, 'eraser'), on: { t: 'file', where: w.link!.machine, file: fileOn(w, w.link!.machine, name) } }); wait(w, 60, () => !!w.ending); };

/** No id that points at nothing, no name twice, every want can be checked. */
const sound = (w: World): void => {
  const nodes = new Set(w.nodes.map((n) => n.id)), twice = (l: string[], what: string): void => { const d = l.filter((x, i) => l.indexOf(x) !== i); assert.deepEqual(d, [], `${what} twice`); };
  twice(w.nodes.map((n) => n.name), 'name'); twice(w.nodes.map((n) => n.id), 'node'); twice([...w.machines.flatMap((m) => m.folders.flatMap((f) => f.files.map((x) => x.id))), ...w.gateway.memory.map((f) => f.id)], 'file id'); twice(w.contracts.map((c) => c.id), 'contract');
  for (const m of w.machines) {
    assert.ok(nodes.has(m.node), m.id); for (const l of m.log) assert.ok(!l.from || nodes.has(l.from), `${m.id} log: ${l.from}`); for (const id of [m.body.dockedTo, m.body.beside]) assert.ok(!id || nodes.has(id));
    const files = m.folders.flatMap((f) => f.files); assert.ok(files.length >= 2 && files.length <= 17, `${m.id}: ${files.length} files`); assert.ok(files.reduce((s, f) => s + f.size, 0) <= m.capacity, `${m.id} is full`); assert.ok(m.accounts.length > 0 && m.notice, m.id);
    for (const f of m.folders) twice(f.files.map((x) => x.name), `${m.id}${f.name}`);
  }
  for (const k of w.keys) assert.ok(sim.machine(w, k.machine)?.accounts.some((a) => a.user === k.user && a.pass === k.pass), `key ${k.machine}`);
  for (const c of w.contracts) { assert.equal(c.wants.length, c.words.length, c.title); for (const p of c.places) assert.ok(nodes.has(p), `${c.id}: ${p}`); for (const x of c.wants) if ('machine' in x) assert.ok(sim.machine(w, x.machine)); if (c.state === 'offered') assert.ok(!sim.met(w, c).every(Boolean), `${c.title} is done before it is taken`); }
  assert.ok(!JSON.stringify(w).includes('undefined'));
};

const first = sim.create(1, 'operator'); sound(first);
for (const [seed, c8, end] of [[1, 'save', 'send'], [2, 'fail', 'erase'], [3, 'save', 'leave']] as const) { const w = play(seed, c8, end); sound(w); if (seed === 1) { console.log(times.join('\n')); const g = w.contracts.filter((c) => !c.story); console.log(g.map((c) => `${c.title} | ${c.pay} | ${c.needs} | ${c.state}`).join('\n')); } }
// what is late, dropped or never taken: the story goes on
const at = (id: string): World => { const x = sim.create(4, 'operator'); x.rating = 30; x.contracts = []; x.flags[`due:${id}`] = 0; sim.step(x, 0.25); return x; };
for (const [id, next] of [['c5', 'c6'], ['c6', 'c7']] as const) { const x = at(`offer-${id}`); x.gateway.blocks = 36; x.gateway.memory.push(program('bypass')); act(x, { t: 'take', contract: id }); wait(x, 2900); assert.equal(contract(x, id).state, 'failed'); assert.ok(x.contracts.some((c) => c.id === next), `${next} after a failed ${id}`); sound(x); }
{ const x = at('offer-c4'); act(x, { t: 'take', contract: 'c4' }); act(x, { t: 'drop', contract: 'c4' }); wait(x, 100); assert.equal(contract(x, 'c4').state, 'offered'); }
for (const how of ['never', 'dropped']) { const x = at('mail-falling'); if (how === 'dropped') { act(x, { t: 'take', contract: 'c8' }); act(x, { t: 'drop', contract: 'c8' }); } wait(x, 2000); assert.equal(x.flags.odessa, 'lost', how); assert.ok(x.contracts.some((c) => c.id === 'c9'), how); assert.equal(x.news.filter((n) => n.text.startsWith('ODESSA LOST')).length, 1); sound(x); }
// two hours without playing: generated work comes and goes, nothing breaks
const w = sim.create(9, 'operator'); w.rating = 30; const kinds = new Set<string>(); for (let i = 0; i < 7200; i++) { sim.step(w, 1); if (i % 200 === 0) sound(w); for (const c of w.contracts) if (!c.story) kinds.add(c.title); }
assert.ok(kinds.size > 8, `${kinds.size} generated`); console.log(`${kinds.size} generated titles in two hours`);
// waking in a copy: told once what was missed; the registry keeps the last one before the end
{ const x = sim.create(5, 'operator'); x.rating = 30; x.link = null; const enterLocker = (): void => { enter(x, 'lockers'); upload(x, 'operator', '/118'); act(x, { t: 'hangup' }); }; enterLocker(); x.flags.done = 2; x.contracts = []; x.debt = 3000;
  x.hunt = { arrival: x.now + 5, from: [0, 0], start: x.now, found: 'x' }; x.nodes.push({ id: 'pa', kind: 'interceptor', name: 'PA-1', path: { t: 'point', p: [500, 100] }, known: true }); x.machines.push({ ...structuredClone(sim.machine(x, 'bishop')!), id: 'pa', node: 'pa' }); wait(x, 10); assert.equal(x.ending, 'taken');
  const y = JSON.parse(x.copies.at(-1)!.world) as World; wait(y, 10); const m = y.mail.find((k) => k.subject === 'Good morning'); assert.ok(m && m.text.includes('2 contracts'), 'the copy is told'); assert.ok(!y.flags.asleep); }
{ const x = at('offer-c11'); act(x, { t: 'take', contract: 'c11' }); assert.equal(x.copies.at(-1)?.machine, 'registry'); x.keys.push({ machine: 'dispatch', user: 'dispatch', pass: 'ontime' }); enter(x, 'dispatch'); act(x, { t: 'upload', file: tool(x, 'operator'), folder: '/out' }); wait(x, 60, () => !!x.ending); assert.equal(x.ending, 'send'); assert.equal(x.copies.at(-1)?.machine, 'registry'); const y = JSON.parse(x.copies.at(-1)!.world) as World; wait(y, 5); assert.equal(y.ending, null); assert.equal(contract(y, 'c11').state, 'taken'); }
// being found the first time says what is at stake
{ const x = sim.create(6, 'operator'); act(x, { t: 'plan', route: findRoute(x, 'pier9', 'short')! }); act(x, { t: 'connect' }); wait(x, 20, () => x.link?.up === x.link!.route.length - 1); act(x, { t: 'signin', user: 'master', pass: 'no' }); wait(x, 90, () => !!x.hunt); assert.ok(x.hunt); wait(x, 6); assert.ok(x.mail.at(-1)!.text.includes('no copy of you anywhere')); }
// a clock never runs on work you cannot do yet
{ const x = at('offer-c5'); x.credits = 1300; act(x, { t: 'take', contract: 'c5' }); wait(x, 60); assert.equal(contract(x, 'c5').until, null); act(x, { t: 'buy', item: 'bypass 1' }); wait(x, 1); assert.ok(contract(x, 'c5').until! > x.now + 2600); }
// an answer gets its own answer
for (const r of ['r0', 'r1', 'r2']) for (const id of ['mail-manifest', 'mail-kite', 'mail-chen', 'mail-odessa-saved']) { const x = at(id), m = x.mail.at(-1)!; act(x, { t: 'reply', mail: m.id, reply: r }); const n = x.mail.length; wait(x, 27); assert.ok(x.mail.length > n, `${id} ${r}`); }
// a log never runs backwards
for (const m of w.machines) for (let i = 1; i < m.log.length; i++) assert.ok(m.log[i]!.at >= m.log[i - 1]!.at, `${m.id}: ${m.log[i]!.text}`);
console.log('story ok');
