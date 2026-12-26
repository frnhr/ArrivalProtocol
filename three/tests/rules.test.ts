// The rules, one by one and in whole jobs, on the small world of standin.ts.
import assert from 'node:assert/strict';
import { Bot, bot } from '../dev/bot';
import * as make from '../src/sim/make';
import { HUNT, PATCH, TRAIL } from '../src/sim/balance';
import type { Action, Event, World } from '../src/sim/types';
import { contract, give, sim } from './standin';

const test = (name: string, f: () => void): void => { try { f(); console.log(`  ok   ${name}`); } catch (e) { process.exitCode = 1; console.log(`  FAIL ${name}\n${(e as Error).stack}`); } };
const fresh = (): World => sim.create(7, 'x');
const go = (w: World, s: number, dt = 0.1): Event[] => { const es: Event[] = []; for (let t = 0; t < s - 1e-9; t += dt) es.push(...sim.step(w, dt)); return es; };
const must = (w: World, a: Action): Event[] => { assert.equal(sim.why(w, a), null, `${a.t} should be allowed`); return sim.act(w, a); };
const prog = (w: World, name: string): string => w.gateway.memory.find((f) => f.program === name)!.id;
const inside = (w: World, id: string, relays = 4): Bot => { const b = new Bot(w, sim); assert.ok(b.connect(id, relays), `reach ${id}`); return b; };
const known = (w: World, id: string): void => { w.keys.push({ machine: id, user: 'admin', pass: 'lantern' }); };
const signin = (w: World): Event[] => must(w, { t: 'signin', user: 'admin', pass: 'lantern' });
const own = (w: World, id: string): string => w.machines.find((m) => m.id === id)!.log.filter((e) => e.mine).at(-1)!.id;

test('line of sight: found change is the real change, and cached answers agree with fresh ones', () => {
  const w = fresh(); for (const n of w.nodes.slice(0, 12)) for (const m of w.nodes.slice(0, 12)) if (n !== m) { const s = sim.sight(w, n.id, m.id), v = JSON.parse(JSON.stringify(w)) as World; if (s.left < 1700) { assert.equal(sim.sight(v, n.id, m.id, s.left - 1).ok, s.ok); assert.equal(sim.sight(v, n.id, m.id, s.left + 0.5).ok, !s.ok); } }
  const t = performance.now(); for (let i = 0; i < 2000; i++) { w.now += 0.05; sim.route(w, ['gateway', 'lo1', 'hm1', 'test3']); } assert.ok(performance.now() - t < 400, 'cheap');
});
test('routes: deeper is longer and slower; a planned route is checked', () => {
  const w = fresh(), a = sim.route(w, ['gateway', 'lo0', 'odessa']), b = sim.route(w, ['gateway', 'lo0', 'lo1', 'hm0', 'hm1', 'odessa']); assert.ok(b.traceTime > a.traceTime * 1.4); assert.ok(b.speed < a.speed);
  assert.equal(sim.why(w, { t: 'plan', route: ['gateway', 'lo0', 'lo0'] }), 'Already on the route'); assert.equal(sim.why(w, { t: 'auto', to: 'odessa', how: 'deep' }), 'Needs router'); must(w, { t: 'auto', to: 'odessa' }); assert.equal(w.plan.at(-1), 'odessa');
});
test('dialling logs every hop, each names the one before; speed falls to 1', () => {
  const w = fresh(); must(w, { t: 'speed', speed: 60 }); const b = inside(w, 'odessa'), r = w.link!.route; assert.equal(w.speed, 1); assert.ok(b.events.filter((e) => e.t === 'hop').length === r.length - 1);
  r.slice(1).forEach((id, i) => assert.equal(w.machines.find((m) => m.node === id)!.log.at(-1)!.from, r[i])); assert.equal(sim.why(w, { t: 'speed', speed: 8 }), 'Not while a link is up');
});
test('break: letters lock in, the trace runs, notices come, the end is a hunt', () => {
  const w = fresh(); inside(w, 'odessa'); assert.equal(w.link!.trace, null); must(w, { t: 'use', program: prog(w, 'breaker'), on: { t: 'password', user: 'admin' } }); assert.equal(w.link!.trace, 0);
  const es = go(w, 14); assert.equal(es.filter((e) => e.t === 'letter').length, 7); assert.ok(es.some((e) => e.t === 'opened')); assert.equal(w.link!.rights, 'admin'); assert.ok(w.keys.some((k) => k.machine === 'odessa'));
  const rest = go(w, 90); assert.deepEqual(rest.filter((e) => e.t === 'noticed').map((e) => (e as { at: number }).at), [0.5, 0.25]); assert.ok(rest.some((e) => e.t === 'link-lost' && e.why === 'traced')); assert.ok(w.hunt); assert.equal(w.link, null); assert.equal(w.trails.length, 0);
});
test('a harmless machine sends nobody', () => { const w = fresh(); inside(w, 'test3'); sim.act(w, { t: 'signin', user: 'admin', pass: 'no' }); assert.equal(w.link!.trace, 0); go(w, 130); assert.equal(w.link, null); assert.equal(w.hunt, null); });
test('cut in the middle leaves broken copies; they do not count', () => {
  const w = fresh(); known(w, 'odessa'); inside(w, 'odessa'); signin(w); const f = w.machines.find((m) => m.id === 'odessa')!.folders[2]!.files[0]!; must(w, { t: 'copy', file: f.id }); assert.equal(sim.used(w), 13 + 3); go(w, 2);
  const es = sim.act(w, { t: 'hangup' }); assert.ok(es.some((e) => e.t === 'hung-up' && e.lineLeft && e.left! > 0)); const c = w.gateway.memory.at(-1)!; assert.ok(c.part_of! > 0.1 && c.part_of! < 1);
  const k = contract('k', [{ t: 'have', file: 'manifest.dat', from: 'odessa' }], ['odessa']); assert.deepEqual(sim.met(w, k), [false]);
});
test('trace remembered on return', () => { const w = fresh(); known(w, 'odessa'); inside(w, 'odessa'); signin(w); must(w, { t: 'command', id: 'lights' }); go(w, 9); must(w, { t: 'hangup' }); inside(w, 'odessa'); assert.ok(w.link!.trace! > 8, String(w.link!.trace)); });
test('trail: read after three minutes, walks a hop a minute, ends in a hunt', () => {
  const w = fresh(); known(w, 'odessa'); const b = inside(w, 'odessa', 3); signin(w); must(w, { t: 'command', id: 'lights' }); b.wait(1); must(w, { t: 'hangup' }); assert.equal(w.trails.length, 1); const hops = w.lastRoute.length - 1;
  go(w, TRAIL.read - 5, 0.25); assert.equal(w.trails[0]!.at, hops); const es = go(w, 10 + TRAIL.hop * (hops - 1), 0.25); assert.equal(es.filter((e) => e.t === 'trail').length, hops); assert.ok(es.some((e) => e.t === 'located' && e.how === 'trail'));
});
test('trail: erased on a relay ahead of it, with eraser 2, it goes cold; with eraser 1 it is read slower', () => {
  for (const v of [1, 2]) {
    const w = fresh(); known(w, 'odessa'); const b = inside(w, 'odessa', 3); signin(w); must(w, { t: 'command', id: 'lights' }); b.wait(1); must(w, { t: 'hangup' }); if (v === 2) give(w, make.program('eraser', 2));
    const relay = w.lastRoute[1]!, line = w.trails[0]!.entries[1]!; assert.ok(b.connect(relay, 0)); must(w, { t: 'signin', user: 'service', pass: 'relay' }); must(w, { t: 'use', program: w.gateway.memory.filter((f) => f.program === 'eraser').at(-1)!.id, on: { t: 'entry', entry: line } }); go(w, 4); assert.equal(w.link!.trace, null); must(w, { t: 'hangup' });
    const es = go(w, 900, 0.25); const end = es.findIndex((e) => e.t === 'located' || e.t === 'trail-cold'); assert.ok(end >= 0); if (v === 2) assert.equal(es[end]!.t, 'trail-cold');
  }
});
test('wipe with eraser 1 at the target: a removed line is read after six minutes', () => {
  const w = fresh(); known(w, 'odessa'); inside(w, 'odessa'); signin(w); must(w, { t: 'use', program: prog(w, 'eraser'), on: { t: 'entry', entry: own(w, 'odessa') } }); go(w, 4); assert.equal(w.machines.find((m) => m.id === 'odessa')!.log.at(-1)!.text, '[line removed]'); must(w, { t: 'hangup' }); assert.ok(w.trails[0]!.faint); assert.ok(w.trails[0]!.next - w.now > 350);
});
test('a hop that sets: the link hangs, a relay patches it, the trace jumps; without a patch it is lost', () => {
  for (const patch of [true, false]) {
    const w = fresh(); known(w, 'odessa'); w.nodes.push(make.node('far', 'relay', 'FAR', { t: 'point', p: [600, 60] }), make.node('near', 'relay', 'NEAR', { t: 'point', p: [560, 90] }), make.node('t', 'ship', 'T', { t: 'point', p: [500, 60] })); const m = w.machines.find((x) => x.id === 'odessa')!; m.node = 't'; const g = w.nodes.find((n) => n.id === 'gateway')!; g.path = { t: 'point', p: [500, 280] };
    must(w, { t: 'plan', route: ['gateway', 'far', 't'] }); must(w, { t: 'connect' }); go(w, 4); signin(w); must(w, { t: 'command', id: 'lights' }); go(w, 1); const n = w.nodes.find((x) => x.id === 'far')!; n.path = { t: 'point', p: [1000, 260] }; const es = go(w, 0.2); assert.ok(es.some((e) => e.t === 'hanging')); assert.ok(w.link!.hanging!.left <= PATCH.time);
    if (patch) { const was = w.link!.trace!; must(w, { t: 'patch', relay: 'near' }); assert.equal(w.link!.hanging, null); assert.ok(w.link!.trace! >= was + w.link!.traceTime * 0.24); assert.deepEqual(w.link!.route, ['gateway', 'near', 't']); }
    else assert.ok(go(w, 6).some((e) => e.t === 'link-lost' && e.why === 'shadow'));
  }
});
test('mask covers, bypass takes four seconds and holds the lock', () => {
  const w = fresh(); w.gateway.blocks = 48; give(w, make.program('mask'), make.program('bypass')); known(w, 'halden'); inside(w, 'halden', 5); signin(w); assert.equal(sim.why(w, { t: 'command', id: 'lights' }), 'Locked. Run bypass 1 on it');
  must(w, { t: 'use', program: prog(w, 'mask'), on: { t: 'machine' } }); const cover = w.link!.masked; assert.ok(cover > 5); must(w, { t: 'use', program: prog(w, 'bypass'), on: { t: 'machine' } }); go(w, 4.2); assert.equal(w.link!.trace, null); must(w, { t: 'command', id: 'lights' }); go(w, cover); assert.ok(w.link!.trace !== null);
});
test('take gyro.drv from a ship: she tumbles; the crew puts it back and she steadies', () => {
  const w = fresh(); known(w, 'odessa'); inside(w, 'odessa', 7); signin(w); const m = w.machines.find((x) => x.id === 'odessa')!, f = m.folders[0]!.files[0]!; must(w, { t: 'use', program: prog(w, 'eraser'), on: { t: 'file', where: 'odessa', file: f.id } }); go(w, 25); assert.ok(m.body.tumble > 0.9); assert.ok(!sim.commands(w, m).some((c) => c.id === 'gyro')); sim.act(w, { t: 'hangup' }); go(w, 400, 0.25); assert.equal(m.body.tumble, 0); assert.ok(m.log.some((e) => e.text.includes('put back')));
});
test('arrival.sys has the helm until it is deleted; engine RUN flies the course', () => {
  const w = fresh(); w.hunt = null; known(w, 'hauler'); give(w, make.file({ name: 'arrival.sys', kind: 'system', size: 2 })); const m = w.machines.find((x) => x.id === 'hauler')!; m.watch = 0; inside(w, 'hauler', 2); signin(w); must(w, { t: 'upload', file: w.gateway.memory.at(-1)!.id, folder: '/sys' }); go(w, 9);
  assert.equal(sim.why(w, { t: 'command', id: 'bay' }), 'arrival.sys has the helm'); must(w, { t: 'use', program: prog(w, 'eraser'), on: { t: 'file', where: 'hauler', file: m.folders[0]!.files.find((f) => f.name === 'arrival.sys')!.id } }); go(w, 2); must(w, { t: 'command', id: 'bay' }); assert.equal(m.body.cargo, 5); must(w, { t: 'command', id: 'engine' }); assert.equal(m.body.engine, 1); assert.equal(w.nodes.find((n) => n.id === 'hauler')!.path.t, 'transfer');
});
test('hunt: comes to the gateway; a burn gives three minutes; without gyro she is late; then it is over', () => {
  const w = fresh(); inside(w, 'odessa', 1); sim.act(w, { t: 'signin', user: 'admin', pass: 'no' }); go(w, 60); assert.ok(w.hunt); const pa = w.machines.at(-1)!; assert.equal(w.nodes.at(-1)!.kind, 'interceptor'); const at = w.hunt!.arrival; assert.ok(at - w.now <= HUNT.time); must(w, { t: 'burn' }); assert.equal(w.hunt!.arrival, at + HUNT.burn);
  w.keys.push({ machine: pa.id, user: 'pilot', pass: pa.accounts[0]!.pass }); inside(w, pa.id, 2); assert.equal(w.link!.traceTime, HUNT.interceptorTrace); must(w, { t: 'signin', user: 'pilot', pass: pa.accounts[0]!.pass }); must(w, { t: 'use', program: prog(w, 'eraser'), on: { t: 'file', where: pa.id, file: pa.folders[0]!.files[0]!.id } }); go(w, 2); sim.act(w, { t: 'hangup' }); assert.ok(pa.body.tumble > 0); assert.equal(w.hunt!.arrival, at + HUNT.burn + HUNT.tumble);
  const es = go(w, w.hunt!.arrival - w.now + 100, 0.25); assert.ok(es.some((e) => e.t === 'arrived')); assert.equal(w.ending, 'taken'); assert.equal(sim.why(w, { t: 'hangup' }), 'It is over'); const p = sim.place(w, pa.node), g = sim.place(w, 'gateway'); assert.ok(Math.hypot(p[0] - g[0], p[1] - g[1]) < 9);
});
test('operator: a copy is a saved world; WAKE HERE moves you there and the hunt is off', () => {
  const w = fresh(); inside(w, 'locker', 1); signin(w); const op = w.gateway.memory.find((f) => f.name === 'operator')!; assert.equal(sim.why(w, { t: 'use', program: prog(w, 'eraser'), on: { t: 'file', where: null, file: op.id } }), 'In use'); must(w, { t: 'upload', file: op.id, folder: '/sys' }); go(w, 25); const m = w.machines.find((x) => x.id === 'locker')!; assert.ok(m.folders[0]!.files.some((f) => f.name === 'operator.bak' && f.date)); assert.equal(w.copies.length, 1); const back = JSON.parse(w.copies[0]!.world) as World; assert.equal(back.link, null); assert.equal(sim.step(back, 1).length, 0);
  assert.equal(sim.commands(w, m).at(-1)!.id, 'wake'); w.hunt = { arrival: 9999, from: [0, 0], start: 0, found: 'x' }; const es = must(w, { t: 'command', id: 'wake' }); assert.ok(es.some((e) => e.t === 'moved')); assert.equal(w.gateway.node, 'locker'); assert.equal(w.hunt, null); assert.ok(w.gateway.memory.some((f) => f.name === 'operator' && f.inUse)); assert.ok(sim.used(w) <= w.gateway.blocks); assert.equal(w.link, null);
  go(w, 5);
});
test('store: room, price, better version takes the old place, a lost program is free', () => {
  const w = fresh(); assert.match(sim.why(w, { t: 'buy', item: 'eraser 2' })!, /short/); w.credits = 9000; must(w, { t: 'buy', item: 'eraser 2' }); assert.equal(w.gateway.memory.filter((f) => f.program === 'eraser').length, 1); assert.equal(w.credits, 8100);
  must(w, { t: 'use', program: prog(w, 'eraser'), on: { t: 'file', where: null, file: prog(w, 'breaker') } }); go(w, 3); must(w, { t: 'buy', item: 'breaker 1' }); assert.equal(w.credits, 8100); assert.match(sim.why(w, { t: 'buy', item: 'bank 2' })!, /bank 1/); must(w, { t: 'buy', item: 'bank 1' }); assert.equal(w.gateway.blocks, 28); must(w, { t: 'buy', item: 'cpu 2' }); assert.equal(w.gateway.cpu, 2); assert.equal(sim.store(w).find((i) => i.id === 'cpu 2')!.has, true);
});
test('worth files are sold once; debt; haggling once; deadlines', () => {
  const w = fresh(); give(w, make.file({ name: 'letters.txt', kind: 'text', size: 2, worth: 300 })); must(w, { t: 'sell', file: w.gateway.memory.at(-1)!.id }); assert.equal(w.credits, 900); must(w, { t: 'pay', amount: 500 }); assert.equal(w.debt, 2500); must(w, { t: 'haggle', contract: 'test' }); assert.equal(sim.why(w, { t: 'haggle', contract: 'test' }), 'You have asked');
  w.contracts[2]!.until = 50; must(w, { t: 'take', contract: 'manifest' }); w.speed = 60; const es = go(w, 60); assert.ok(es.some((e) => e.t === 'contract' && e.state === 'failed')); assert.equal(w.speed, 1);
});
test('told answers are checked', () => { const w = fresh(); w.contracts.push(contract('q', [{ t: 'told', key: 'who', value: 'Tallow', ask: 'Who?' }], [])); must(w, { t: 'take', contract: 'q' }); assert.equal(sim.why(w, { t: 'send', contract: 'q' }), 'An answer is missing'); sim.act(w, { t: 'send', contract: 'q', told: { who: 'x' } }); assert.equal(w.contracts.at(-1)!.state, 'taken'); sim.act(w, { t: 'send', contract: 'q', told: { who: ' tallow ' } }); assert.equal(w.contracts.at(-1)!.state, 'done'); });
test('nothing the player sends can throw, and a saved world goes on the same', () => {
  const w = fresh(), junk = ['speed', 'plan', 'auto', 'connect', 'hangup', 'patch', 'last', 'sell', 'pay', 'haggle', 'page', 'folder', 'open', 'signin', 'copy', 'upload', 'edit', 'command', 'share', 'stop', 'take', 'drop', 'send', 'read', 'reply', 'save-file', 'buy', 'burn', 'order'], err = console.error; let thrown = 0; console.error = () => { thrown++; };
  for (const t of junk) for (const more of [{}, { route: [], to: 'x', file: 'x', relay: 'x', contract: 'x', task: 'x', mail: 'x', item: 'x', id: 'x' }]) assert.doesNotThrow(() => { sim.act(w, { t, ...more } as unknown as Action); sim.why(w, { t, ...more } as unknown as Action); }); console.error = err; void thrown;
  inside(w, 'odessa'); must(w, { t: 'use', program: prog(w, 'breaker'), on: { t: 'password', user: 'admin' } }); go(w, 3); const v = JSON.parse(JSON.stringify(w)) as World; go(w, 20); go(v, 20); assert.equal(JSON.stringify(v), JSON.stringify(w));
});
test('tracer 2 gives every trace 15 % more; a machine that still looks for you says so before you dial', () => {
  const w = fresh(), r = ['gateway', 'lo0', 'odessa'], a = sim.route(w, r).traceTime; w.gateway.memory = w.gateway.memory.filter((f) => f.program !== 'tracer'); give(w, make.program('tracer', 2)); assert.ok(Math.abs(sim.route(w, r).traceTime / a - 1.15) < 1e-6);
  known(w, 'odessa'); inside(w, 'odessa'); signin(w); must(w, { t: 'command', id: 'lights' }); go(w, 9); const route = [...w.link!.route]; must(w, { t: 'hangup' }); const i = sim.route(w, route); assert.ok(i.awake && i.awake.gone > 8.9 && i.awake.calm > 290); assert.ok(Math.abs(i.full! - i.traceTime - i.awake.gone) < 1e-6); go(w, 301, 0.25); assert.equal(sim.route(w, route).awake, undefined);
});
test('fast time: plain news does not end it, mail does and says so, and so does a planned route that opens', () => {
  const w = fresh(); w.speed = 60; w.later.push({ at: 5, e: { t: 'news', text: 'Water.' } }); go(w, 6); assert.equal(w.speed, 60); assert.equal(w.news.at(-1)!.text, 'Water.'); const m = make.mail({ from: 'IDRIS', subject: 'x', text: 'x' }); w.mail.push(m); w.later.push({ at: 8, e: { t: 'mail', mail: m.id } }); go(w, 6); assert.equal(w.speed, 1); assert.equal(w.log.at(-1)!.text, 'Speed 1: mail from IDRIS');
  w.nodes.push(make.node('hid', 'satellite', 'HID', { t: 'point', p: [1000, 260] }), make.node('near', 'relay', 'NEAR', { t: 'point', p: [560, 270] })); w.plan = ['near', 'hid']; if (sim.sight(w, 'near', 'hid').ok) return assert.fail('it should be hidden'); w.speed = 8; go(w, 2); assert.equal(w.speed, 8); w.nodes.find((n) => n.id === 'hid')!.path = { t: 'transfer', from: [1000, 260], to: [1000, 540], bend: 0, start: w.now, end: w.now + 60, then: null }; go(w, 62); assert.equal(w.speed, 1); assert.equal(w.log.at(-1)!.text, 'Speed 1: NEAR sees HID');
});
test('moving: the programs you sent ahead come first, nothing is doubled, what stays is named', () => {
  const w = fresh(); w.gateway.blocks = 48; give(w, make.program('decode'), make.program('mask'), make.program('bypass')); const m = w.machines.find((x) => x.id === 'locker')!; m.capacity = 60; inside(w, 'locker', 1); signin(w); const send = (n: string): void => { must(w, { t: 'upload', file: w.gateway.memory.find((f) => f.name === n)!.id, folder: '/sys' }); go(w, 25); }; send('operator'); send('bypass'); m.capacity = 0;
  must(w, { t: 'command', id: 'wake' }); const have = w.gateway.memory.map((f) => f.name); assert.equal(have.filter((x) => x === 'bypass').length, 1); assert.equal(have[1], 'bypass'); assert.ok(!have.includes('mask')); assert.match(w.log.at(-1)!.text, /Left behind: .*mask/); assert.ok(sim.used(w) <= w.gateway.blocks); assert.ok(!m.folders.some((f) => f.files.some((x) => x.kind === 'program'))); assert.equal(w.nodes.filter((n) => n.kind === 'gateway').length, 1);
});
test('the bot does all five jobs, cut in time, and is paid', () => { const w = fresh(), runs = bot(w, sim, { relays: 7, pace: 1.2, look: 3, most: 5 }); assert.ok(runs.every((r) => r.end === 'cut'), JSON.stringify(runs.find((r) => r.end !== 'cut'))); assert.ok(w.contracts.every((c) => c.state === 'done')); assert.ok(w.rating === 10); });
