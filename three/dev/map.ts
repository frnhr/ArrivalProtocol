// The map alone. ?s=idle|route|blocked|dial|on|trace|hang|trail|hunt  &w=680&h=790  &small  &real (the game's own world)
import '@fontsource/b612/400.css'; import '@fontsource/b612/700.css'; import '@fontsource/b612-mono/400.css'; import '../src/ui/desk.css';
import { findRoute, place, route, sight } from '../src/sim/place';
import { PERIOD } from '../src/sim/balance';
import type { Host } from '../src/app/types';
import type { Action, Machine, Node, NodeKind, Path, World } from '../src/sim/types';
import type { Ui } from '../src/ui/types';
import { h } from '../src/ui/kit/dom';
import { makeMap } from '../src/ui/panes/map';

const q = new URLSearchParams(location.search), scene = q.get('s') ?? 'idle', nodes: Node[] = [], machines: Machine[] = [];
const add = (id: string, kind: NodeKind, name: string, path: Path, more: Partial<Machine> = {}, mine = false): void => { nodes.push({ id, kind, name, path, known: true, mine }); if (kind !== 'gateway') machines.push({ id, node: id, name, owner: 'Tern Line', tint: '#8ab', notice: '', open: kind === 'relay', accounts: [], watch: kind === 'relay' ? 0 : 2, lock: 0, breakLevel: 2, capacity: 20, folders: [], log: [], depth: 8, body: {} as Machine['body'], ...more }); };
const orb = (round: string, r: number, period: number, at: number): Path => ({ t: 'orbit', round, r, period, at });
add('gw', 'gateway', 'gateway', orb('earth', 178, PERIOD.highEarth, -0.9));
['HALE', 'CORRAN', 'TIDE', 'MERE'].forEach((n, i) => add(`e${i}`, 'relay', n, orb('earth', 140, PERIOD.lowEarth, i * 1.57 + 0.3), {}, i === 1));
['SABLE', 'ANSON', 'KITE'].forEach((n, i) => add(`E${i}`, 'relay', n, orb('earth', 205, -PERIOD.highEarth, i * 2.1 + 0.5)));
['LARK', 'TARN', 'VESPER'].forEach((n, i) => add(`m${i}`, 'relay', n, orb('moon', 92, PERIOD.lowMoon, i * 2.1)));
['BRANDT', 'OSTLER', 'PELL', 'WICK'].forEach((n, i) => add(`M${i}`, 'relay', n, orb('moon', 142, PERIOD.highMoon, i * 1.57 + 0.9)));
add('odessa', 'ship', 'ODESSA', { t: 'transfer', from: [310, 200], to: [760, 170], bend: 0.16, start: -200, end: 900, then: null }); add('hal', 'satellite', 'HALCYON 4', orb('moon', 118, 900, 3.6), { watch: 0 });
add('tallow', 'ship', 'TALLOW', { t: 'transfer', from: [700, 420], to: [300, 430], bend: 0.12, start: -500, end: 700, then: null }); add('dep', 'depot', 'LUNA DEPOT', orb('moon', 118, 900, 1.1), { open: true, watch: 0 }); add('tug', 'ship', 'TUG 11', orb('st', 14, 90, 0));
add('st', 'station', 'HALDEN STATION', { t: 'point', p: [505, 235] }, { watch: 4, lock: 2, breakLevel: 4, owner: 'Halden Traffic' }); add('gr', 'ground', 'QUITO', { t: 'ground', body: 'earth', at: 0.4 }); add('gm', 'ground', 'RIPHEUS', { t: 'ground', body: 'moon', at: 3.3 }); add('gn', 'ground', 'DAKAR', { t: 'ground', body: 'earth', at: 2.6 });
let w = { v: 1, seed: 1, rng: 1, now: 60, speed: 1, credits: 600, debt: 0, rating: 0, lastRoute: [], copies: [], bodies: [{ id: 'earth', name: 'Earth', at: [225, 285], r: 112, spin: -0.0016 }, { id: 'moon', name: 'Moon', at: [800, 270], r: 64, spin: -0.0006 }], nodes, machines, name: '', gateway: { node: 'gw', memory: [{ id: 't', name: 'tracer', kind: 'program', program: 'tracer', size: 1 }], blocks: 20, cpu: 1, dish: 1, propellant: 0, radar: false, router: q.has('router'), upgrades: [] }, keys: [], running: [], link: null, plan: ['gw'], trails: [], hunt: null, contracts: [{ state: 'taken', places: ['hal'] }], mail: [], news: [], later: [], log: [], flags: {}, ending: null, nextId: 1 } as unknown as World;
const real = q.has('real') ? await (async () => { const at = (...x: string[]): string => ['..', 'src', ...x].join('/'); try { return (await import(/* @vite-ignore */ at('sim', 'index.ts'))).sim; } catch { const [c, s] = [await import(/* @vite-ignore */ at('sim', 'core.ts')), await import(/* @vite-ignore */ at('story', 'world.ts'))]; return c.makeSim({ seed: s.seedWorld, after: () => [], tick: () => [], items: [] }); } })() : null; if (real) w = real.create(7, 'operator') as World; if (q.has('all')) for (const n of w.nodes) n.known = true;
const act = (a: Action): never[] => {
  if (a.t === 'plan') w.plan = [...a.route]; else if (a.t === 'auto') w.plan = findRoute(w, a.to, a.how ?? 'short') ?? w.plan; else if (a.t === 'last') w.plan = [...w.lastRoute];
  else if (a.t === 'connect') w.link = { route: [...w.plan], up: 0, dialling: 0, machine: w.plan.at(-1)!, page: 'signin', hanging: null, trace: null, traceTime: route(w, w.plan).traceTime, masked: 0 } as unknown as World['link'];
  else if (a.t === 'patch' && w.link?.hanging) { w.link.route.splice(w.link.hanging.hop + 1, 0, a.relay); w.link.up++; w.link.hanging = null; } return [];
};
const no = (a: Action): string | null => a.t === 'plan' && a.route.length > 9 ? 'No more than 7 relays in a route.' : a.t === 'last' && !w.lastRoute.length ? 'No route used yet.' : a.t === 'connect' && !route(w, w.plan).ok ? 'A hop is not in sight.' : a.t === 'patch' && !(w.link?.hanging && !w.link.route.includes(a.relay) && sight(w, w.link.route[w.link.hanging.hop]!, a.relay).ok && sight(w, a.relay, w.link.route[w.link.hanging.hop + 1]!).ok) ? 'It does not see both ends.' : null;
const sim = real ?? { place, sight, route }, host = { get w() { return w; }, sim, act: real ? (a: Action) => real.act(w, a) : act, why: real ? (a: Action) => real.why(w, a) : no, sound: { ui() {} }, settings: { scale: Number(q.get('scale') ?? 1), calm: q.has('calm') } } as unknown as Host;
const hint = h('div', { id: 'hint' }); let marked: string | null = null;
const ui: Ui = { host, held: null, hold() {}, go() {}, page: 'map', mark(n) { marked = n; }, aim(n) { marked = n; }, grow() {}, watch() {}, get marked() { return marked; }, hint(s) { hint.textContent = s ?? ''; }, address: (n) => `LU ${17 + n.length}.${(n.charCodeAt(0) * 7) % 900}.${n.charCodeAt(1) % 9}` };
const desk = document.getElementById('desk')!; desk.style.setProperty('--scale', String(host.settings.scale)); const panes = [makeMap(ui)], big = h('div', { style: { position: 'absolute', left: '0', top: '0', width: `${q.get('w') ?? 1100}px`, height: `${q.get('h') ?? 700}px` } }, panes[0]!.el); desk.append(big, hint);
if (q.has('small')) { const p = makeMap(ui); panes.push(p); desk.append(h('div', { style: { position: 'absolute', right: '0', top: '0', width: '440px', height: '270px', borderLeft: '1px solid #1a2b44' } }, p.el)); const p2 = makeMap(ui); panes.push(p2); desk.append(h('div', { style: { position: 'absolute', right: '0', top: '300px', width: '380px', height: '260px', borderLeft: '1px solid #1a2b44' } }, p2.el)); }
const goal = q.get('to') ?? (real ? 'test3' : 'hal'), deep = (): string[] => findRoute(w, goal, 'deep') ?? ['gw'];
if (scene === 'route' || scene === 'on' || scene === 'trace' || scene === 'hang' || scene === 'dial') w.plan = deep().length > 6 ? [...deep()] : deep();
if (scene === 'blocked') w.plan = ['gw', 'e2', 'M0', 'hal'];
if (['dial', 'on', 'trace', 'hang'].includes(scene)) { act({ t: 'connect' }); const L = w.link!; L.up = scene === 'dial' ? 2 : L.route.length - 1; L.dialling = 0.5; if (scene === 'trace' || scene === 'hang') { L.traceTime ||= 50; L.trace = L.traceTime * 0.4; } if (scene === 'hang') L.hanging = { hop: 2, left: 4.2 }; }
if (scene === 'trail') { const r = deep(); w.trails = [{ id: 't', machine: goal, faint: false, route: r, entries: r.map((_, i) => i ? 'x' : null), at: r.length - 2, next: w.now + 25 }]; }
if (scene === 'hunt') w.hunt = { arrival: w.now + 190, from: [500, 520], start: w.now - 50, found: '' };
let last = performance.now(); const frame = (t: number): void => { const dt = Math.min(0.1, (t - last) / 1000); last = t; if (real) { for (const e of real.step(w, dt * Number(q.get('speed') ?? 1))) for (const p of panes) p.event?.(e); } else if (!q.has('hold')) { w.now += dt * Number(q.get('speed') ?? 1); const L = w.link; if (L && L.up < L.route.length - 1 && (L.dialling += dt) > 1) { L.dialling = 0; L.up++; } if (L?.trace != null) L.trace += dt; } for (const p of panes) p.update(dt); requestAnimationFrame(frame); }; requestAnimationFrame(frame);
Object.assign(window, { ui, w, panes });
