// A small world for the tests of the rules, so that they do not depend on the story.
import * as make from '../src/sim/make';
import { PERIOD } from '../src/sim/balance';
import { makeSim } from '../src/sim/core';
import type { Contract, File, Id, Machine, Node, Sim, Story, Want, World } from '../src/sim/types';

const relay = (id: Id, round: 'earth' | 'moon', r: number, period: number, at: number): Node => make.node(id, 'relay', id.toUpperCase(), { t: 'orbit', round, r, period, at });
export const target = (id: Id, name: string, watch: number, p: Partial<Machine> = {}): Machine => make.machine({
  id, name, watch, breakLevel: Math.max(1, watch - 1), accounts: [{ user: 'admin', pass: 'lantern', rights: 'admin' }], body: make.body('hauler', { cargo: 6, beside: 'tug' }),
  folders: [make.folder('/sys', [make.driver('gyro'), make.driver('engine', { size: 3 }), make.driver('bay'), make.driver('lights', { size: 1 }), make.driver('panels'), make.driver('radio')]),
    make.folder('/nav', [make.file({ name: 'course.nav', kind: 'data', lines: [{ key: 'to', value: 'moon', edit: 'text' }, { key: 'burn', value: '40', edit: 'number' }] })]),
    make.folder('/cargo', [make.file({ name: 'manifest.dat', kind: 'data', size: 3 }), make.file({ name: 'letters.txt', kind: 'text', size: 2, worth: 300, text: 'Dear' })])], ...p,
});
export const contract = (id: Id, wants: Want[], places: Id[], pay = 500, p: Partial<Contract> = {}): Contract => ({ id, title: id, from: 'IDRIS', pay, rating: 2, brief: '', wants, words: wants.map((w) => w.t), until: null, needs: 0, state: 'offered', places, ...p });
export const story: Story = {
  items: [],
  seed(w: World): void {
    w.bodies.push({ id: 'earth', name: 'Earth', at: [215, 290], r: 95, spin: 0.002 }, { id: 'moon', name: 'Moon', at: [790, 260], r: 62, spin: 0.0008 });
    w.nodes.push(make.node('gateway', 'gateway', 'GATEWAY', { t: 'orbit', round: 'moon', r: 165, period: PERIOD.highMoon * 2, at: 2.6 }));
    for (let i = 0; i < 4; i++) w.nodes.push(relay(`lo${i}`, 'moon', 95, PERIOD.lowMoon, i * 1.57), relay(`le${i}`, 'earth', 135, PERIOD.lowEarth, i * 1.57 + 0.4));
    for (let i = 0; i < 3; i++) w.nodes.push(relay(`hm${i}`, 'moon', 140, PERIOD.highMoon, i * 2.1), relay(`he${i}`, 'earth', 180, PERIOD.highEarth, i * 2.1 + 1));
    for (const n of w.nodes) if (n.kind === 'relay') w.machines.push(make.machine({ id: n.id, name: n.name, accounts: [{ user: 'service', pass: 'relay', rights: 'admin' }] }));
    const put = (m: Machine, kind: Node['kind'], round: 'earth' | 'moon', r: number, period: number, at: number): void => { w.nodes.push(make.node(m.id, kind, m.name, { t: 'orbit', round, r, period, at })); w.machines.push(m); };
    put(target('test3', 'TEST-3', 1, { harmless: true, crew: false }), 'satellite', 'moon', 120, 900, 1); put(target('odessa', 'ODESSA', 2), 'ship', 'moon', 118, 800, 3); put(target('hauler', 'KESTREL', 3), 'ship', 'earth', 150, 1000, 0.5);
    put(target('halden', 'HALDEN', 4, { lock: 1 }), 'station', 'earth', 165, 1400, 4); put(target('locker', 'LOCKER', 0, { capacity: 60 }), 'depot', 'moon', 150, 1300, 5); w.keys.push({ machine: 'locker', user: 'admin', pass: 'lantern' });
    const depot = make.machine({ id: 'depot', name: 'DEPOT', open: true, folders: [make.folder('/public', [make.driver('gyro', { size: 2 })])] }); put(depot, 'depot', 'moon', 128, 1100, 2);
    put(make.machine({ id: 'halcyon', name: 'HALCYON 4', crew: false, body: make.body('weather-sat', { tumble: 0.8, lights: false, panels: 'folded' }), folders: [make.folder('/sys', [make.driver('lights', { size: 1 }), make.driver('panels')])] }), 'satellite', 'moon', 110, 700, 4);
    w.contracts.push(
      contract('test', [{ t: 'have', file: 'manifest.dat', from: 'test3' }, { t: 'body', machine: 'test3', key: 'lights', value: false }], ['test3'], 400),
      contract('wake', [{ t: 'present', machine: 'halcyon', file: 'gyro.drv' }, { t: 'body', machine: 'halcyon', key: 'tumble', value: 0 }], ['halcyon']),
      contract('manifest', [{ t: 'have', file: 'manifest.dat', from: 'odessa' }], ['odessa']),
      contract('door', [{ t: 'body', machine: 'hauler', key: 'bay', value: 'open' }], ['hauler']),
      contract('course', [{ t: 'line', machine: 'hauler', file: 'course.nav', key: 'burn', value: '70' }, { t: 'have', file: 'manifest.dat', from: 'hauler' }], ['hauler']));
  },
  after: () => [], tick: () => [],
};
export const sim: Sim = makeSim(story);
/** Give a file to the gateway without a job. */
export const give = (w: World, ...f: File[]): void => { make.using(w); w.gateway.memory.push(...f.map((x) => ({ ...x, id: make.newId('f') }))); };
