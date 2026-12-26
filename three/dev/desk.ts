// The desk with a small made-up world: just enough to see and touch every pane. Not the game.
import '@fontsource/b612/400.css'; import '@fontsource/b612/700.css'; import '@fontsource/b612-mono/400.css'; import '@fontsource/b612-mono/700.css';
import '../src/ui/desk.css';
import { createDesk } from '../src/ui';
import type { Host } from '../src/app/types';
import type { Action, Event, File, Link, Machine, Node, Running, Sim, V2, World } from '../src/sim/types';

const q = new URLSearchParams(location.search);
const prog = (p: File['program'] & string, size: number, v = 1): File => ({ id: `p-${p}`, name: p, kind: 'program', program: p, size, v, date: '2093-05-30' });
const body: Machine['body'] = { model: 'hauler', lights: true, panels: 'open', tumble: 0, bay: 'shut', engine: 0, dish: true, damage: 0, cargo: 8, dockedTo: null, beside: null };
const node = (id: string, kind: Node['kind'], name: string, path: Node['path']): Node => ({ id, kind, name, path, known: true });
const orbit = (round: 'earth' | 'moon', r: number, period: number, at: number): Node['path'] => ({ t: 'orbit', round, r, period, at });
const odessa: Machine = {
  id: 'm-odessa', node: 'odessa', name: 'ODESSA', owner: 'Sable Line, freighter', tint: '#a0703c', notice: 'Freighter ODESSA. Crew systems. Authorised users only.', open: false, accounts: [{ user: 'captain', pass: 'meridian', rights: 'admin' }, { user: 'cargo', pass: 'stow11', rights: 'user' }], watch: 2, lock: 1, breakLevel: 1, capacity: 60, depth: 8, body,
  folders: [
    { name: '/nav', files: [{ id: 'f1', name: 'course.nav', kind: 'data', size: 1, date: '2093-06-10 22:14', by: 'captain', lines: [{ key: 'to', value: 'GATEWAY SOUTH', edit: 'text' }, { key: 'burn', value: '412', edit: 'number' }, { key: 'heading', value: '087.4', edit: 'number' }, { key: 'mode', value: 'crewed', edit: ['crewed', 'automatic'] }, { key: 'checked by', value: 'J. Marsh' }] }, { id: 'f2', name: 'charts.dat', kind: 'blob', size: 6, date: '2093-02-01' }] },
    { name: '/sys', files: [['gyro.drv', 'gyro'], ['engine.drv', 'engine'], ['bay.drv', 'bay'], ['lights.drv', 'lights']].map(([n, p], i) => ({ id: `d${i}`, name: n!, kind: 'driver' as const, part: p as 'gyro', size: 2, date: '2092-11-03' })) },
    { name: '/cargo', files: [{ id: 'f3', name: 'manifest.lst', kind: 'data', size: 2, worth: 300, date: '2093-06-09', by: 'cargo', lines: [{ key: 'arrival.sys', value: '212 units' }] }, { id: 'f4', name: 'insurance.doc', kind: 'text', size: 1, sealed: 2, date: '2093-01-20' }] }, { name: '/crew', files: [{ id: 'f5', name: 'letters.txt', kind: 'text', size: 1, date: '2093-06-11', text: 'Tell her we are four days late again.' }] }],
  log: [{ id: 'l1', at: -4000, from: null, text: 'captain signed in' }, { id: 'l2', at: -2600, from: 'r3', text: 'cargo signed in' }, { id: 'l3', at: -900, from: 'depot', text: 'read /cargo/manifest.lst' }, { id: 'l4', at: 20, from: 'r2', text: 'captain signed in', mine: true }],
};
const w: World = {
  v: 1, seed: 1, rng: 1, now: 90, speed: 1, name: 'operator', credits: 1240, debt: 3000, rating: 4, lastRoute: [], copies: [],
  bodies: [{ id: 'earth', name: 'Earth', at: [190, 280], r: 92, spin: 900 }, { id: 'moon', name: 'Moon', at: [800, 280], r: 58, spin: 2400 }],
  nodes: [node('me', 'gateway', 'GATEWAY', orbit('earth', 150, 1500, 0.3)), node('r1', 'relay', 'EARTH RELAY 2', orbit('earth', 175, 1500, -0.7)), node('r2', 'relay', 'MIDWAY', { t: 'point', p: [500, 120] }), node('r3', 'relay', 'LUNAR RELAY 3', orbit('moon', 130, 480, 3.9)), node('r4', 'relay', 'LUNAR RELAY 5', orbit('moon', 105, 480, 2.4)), node('depot', 'depot', 'DEPOT 9', orbit('moon', 150, 1200, 1.6)), node('odessa', 'ship', 'ODESSA', orbit('moon', 95, 480, 3.2))],
  machines: [odessa], gateway: { node: 'me', memory: [{ id: 'op', name: 'operator', kind: 'system', size: 6, inUse: true, date: '2093-05-28' }, prog('breaker', 3), prog('copier', 1), prog('eraser', 2), prog('tracer', 1), prog('decode', 3), { id: 'g1', name: 'keys.txt', kind: 'text', size: 1, text: 'TEST-3  board  hello' }, { id: 'g2', name: 'hello', kind: 'data', size: 1, worth: 40, lines: [{ key: 'text', value: 'hello', edit: 'text' }] }], blocks: 20, cpu: 1, dish: 1, propellant: 1, radar: false, router: false, upgrades: [] },
  keys: [], running: [], link: null, plan: ['me'], trails: [], hunt: null,
  contracts: [{ id: 'c1', title: 'A manifest', from: 'IDRIS', pay: 900, rating: 2, brief: 'Copy the cargo list of the freighter ODESSA.\nThe crew is awake.', wants: [{ t: 'have', file: 'manifest.lst', from: 'm-odessa' }], words: ['Copy of manifest.lst'], until: 900, needs: 0, state: 'taken', places: ['odessa'] }],
  mail: [{ id: 'a1', at: 10, from: 'IDRIS', subject: 'Your locker', text: 'You have a locker with us. Room for one file.', read: true }, { id: 'a2', at: 70, from: 'WREN', subject: 'The satellite', text: 'She drifts a little to port. You get used to it.\nHow did you sleep?', read: false, replies: [{ id: 'x', text: 'Fine.' }] }],
  news: [{ at: 40, text: 'ODESSA four days late\nSable Line gives no reason.' }], later: [], log: [{ at: 12, text: 'Board: contract taken, A manifest', tone: 'plain' }], flags: {}, ending: null, nextId: 100,
};
let n = 1, traced = false;
const m = (id: string): Machine | undefined => w.machines.find((x) => x.id === id || x.node === id), all = (): File[] => [...w.gateway.memory, ...w.machines.flatMap((x) => x.folders.flatMap((d) => d.files))];
const used = (): number => w.gateway.memory.reduce((s, f) => s + f.size, 0);
const run = (t: object, left: number): void => { w.running.push({ ...t, id: `t${n++}`, progress: 0, share: 1, left } as Running); };
const place = (id: string, at = w.now): V2 => { const p = w.nodes.find((x) => x.id === id)!.path; if (p.t === 'point') return p.p; if (p.t !== 'orbit') return [0, 0]; const b = w.bodies.find((x) => x.id === p.round)!, a = p.at + at / p.period * Math.PI * 2; return [b.at[0] + Math.cos(a) * p.r, b.at[1] + Math.sin(a) * p.r]; };
const sim: Sim = {
  create: () => w, place: (_, id, at) => place(id, at), sight: () => ({ ok: true, left: 300 }), machine: (_, id) => m(id), used, store: () => [], met: (_, c) => c.wants.map((x) => x.t === 'have' && w.gateway.memory.some((f) => f.name === x.file)),
  route: (_, r) => ({ hops: r.slice(1).map((to, i) => ({ from: r[i]!, to, ok: true, left: Math.max(0, [900, 412, 131, 38, 260][i % 5]! - w.now % 300), delay: 0.4 })), ok: true, left: 38, traceTime: 14 + 8 * (r.length - 2), speed: 0.4, delay: 1.7 }),
  date: (_, at = w.now) => new Date(Date.UTC(2093, 5, 11, 5, 40) + at * 1000).toISOString().slice(0, 19).replace('T', ' '),
  commands: (_, x) => [{ id: 'bay', label: `bay door ${x.body.bay === 'shut' ? 'OPEN' : 'SHUT'}`, note: 'A tug waits beside her. Whatever is loose will drift out.', ok: true, part: 'bay' }, { id: 'eng', label: 'engine RUN course.nav', note: 'Burn 412 to GATEWAY SOUTH.', ok: true, part: 'engine' }, { id: 'li', label: `lights ${x.body.lights ? 'OFF' : 'ON'}`, note: 'Running lights and cabin.', ok: true, part: 'lights' }, { id: 'gy', label: 'gyro HOLD', note: 'She is not turning.', ok: false, part: 'gyro' }],
  why(_, a) {
    const l = w.link;
    if (a.t === 'page') return !l ? 'No link' : (a.page === 'store' || a.page === 'board') ? 'Not here' : a.page === 'notice' || a.page === 'signin' || l.rights !== 'none' ? null : 'Sign in first';
    if (a.t === 'copy') { const f = all().find((x) => x.id === a.file)!; return used() + f.size > w.gateway.blocks ? `Needs ${f.size} blocks, ${w.gateway.blocks - used()} free` : null; }
    if (a.t === 'use' && a.on.t === 'file' && a.on.file === 'op') return 'In use. It cannot be deleted'; if (a.t === 'speed' && l && a.speed !== 1) return 'Time runs at 1 while a link is up'; if (a.t === 'edit' && l?.rights !== 'admin') return 'You may only read here'; return null;
  },
  act(_, a: Action): Event[] {
    const l = w.link;
    if (a.t === 'connect' || a.t === 'auto') { w.link = { route: ['me', 'r1', 'r2', 'r3', 'r4', 'odessa'], up: 0, dialling: 0, machine: 'm-odessa', page: 'signin', hanging: null, folder: '/nav', openFile: null, user: null, rights: 'none', trace: null, traceTime: 46, masked: 0 }; }
    if (a.t === 'speed') w.speed = a.speed; if (!l) return [];
    if (a.t === 'hangup') { const left = l.trace === null ? null : l.traceTime - l.trace; w.link = null; w.running = []; return [{ t: 'hung-up', left, lineLeft: true }]; }
    if (a.t === 'page') l.page = a.page; if (a.t === 'folder') { l.folder = a.folder; l.openFile = null; } if (a.t === 'open') l.openFile = a.file; if (a.t === 'share') { const r = w.running.find((x) => x.id === a.task); if (r) r.share = a.share; } if (a.t === 'stop') w.running = w.running.filter((x) => x.id !== a.task);
    if (a.t === 'use') { const p = a.program; if (a.on.t === 'password') { run({ t: 'break', machine: l.machine, user: a.on.user, letters: '________', program: p }, 10); if (!traced) l.trace = 0; traced = true; return [{ t: 'trace', machine: l.machine }]; } if (a.on.t === 'entry') run({ t: 'wipe', machine: l.machine, entry: a.on.entry, program: p }, 3); if (a.on.t === 'file') run({ t: 'delete', machine: a.on.where, file: a.on.file, program: p }, 1.5); }
    if (a.t === 'copy') run({ t: 'copy', machine: l.machine, file: a.file, program: 'p-copier' }, 4); if (a.t === 'upload') run({ t: 'upload', machine: l.machine, file: a.file, folder: a.folder, program: 'p-copier' }, 3);
    if (a.t === 'edit') { const x = all().find((f) => f.id === a.file)?.lines?.find((k) => k.key === a.key); if (x) x.value = a.value; } if (a.t === 'command' && a.id === 'bay') { odessa.body.bay = 'open'; return [{ t: 'body', machine: 'm-odessa', key: 'bay' }]; } return [];
  },
  step(_, dt): Event[] {
    const es: Event[] = [], l = w.link; w.now += dt; if (!l) return es;
    if (l.up < 5 && (l.dialling += dt / 0.6) >= 1) { l.dialling = 0; l.up++; es.push(l.up === 5 ? { t: 'connected', machine: l.machine } : { t: 'hop', n: l.up, of: 5 }); }
    if (l.trace !== null && (l.trace += dt) > l.traceTime) { w.link = null; w.running = []; return [{ t: 'link-lost', why: 'traced', at: 'odessa' }]; } if (l.hanging && (l.hanging.left -= dt) <= 0) l.hanging = null;
    for (const r of [...w.running]) {
      const total = r.t === 'break' ? 10 : r.t === 'copy' ? 4 : 3, k = r.share / (w.running.some((x) => x.share > r.share) ? 2 : 1); r.progress += dt * k / total; r.left = (1 - r.progress) * total / k;
      if (r.t === 'break') { const kn = Math.floor(r.progress * 8), order = [2, 5, 0, 7, 3, 1, 6, 4].slice(0, kn), s = [...'meridian'].map((c, i) => order.includes(i) ? c : '_').join(''); if (s !== r.letters) { r.letters = s; es.push({ t: 'letter', n: kn }); } }
      if (r.progress < 1) continue; w.running = w.running.filter((x) => x !== r); es.push({ t: 'done', task: r });
      if (r.t === 'break') { l.user = r.user; l.rights = 'admin'; l.page = 'files'; w.keys.push({ machine: l.machine, user: r.user, pass: 'meridian' }); } if (r.t === 'copy') w.gateway.memory.push({ ...all().find((f) => f.id === r.file)!, id: `c${n++}` }); if (r.t === 'wipe') odessa.log = odessa.log.filter((x) => x.id !== r.entry);
      if (r.t === 'delete') { w.gateway.memory = w.gateway.memory.filter((f) => f.id !== r.file); for (const d of odessa.folders) d.files = d.files.filter((f) => f.id !== r.file); } if (r.t === 'upload') odessa.folders.find((d) => d.name === r.folder)?.files.push({ ...all().find((f) => f.id === r.file)!, id: `u${n++}` });
    }
    return es;
  },
};
const canvas = document.createElement('canvas'), hear = (es: readonly Event[]): void => { if (es.length) desk.events(es); }, no = (): void => {};
const real = q.has('real') ? (await import('../src/sim')).sim : null, W = real ? real.create(+(q.get('seed') ?? 7), 'operator') : w, S = real ?? sim;
const host: Host & { canvas: HTMLCanvasElement } = {
  w: W, sim: S, canvas, settings: { all: 1, music: 1, quality: 'high', scale: +(q.get('scale') ?? 1) as 1, calm: false }, saveSettings: no, restart: no, restore: no, why: (a) => S.why(W, a), act: (a) => { const es = S.act(W, a); hear(es); return es; },
  sound: { unlock: no, ui: no, event: no, update: no, mood: no, volume: no }, feed: { look: no, update: no, event: no, scene: async () => {}, caption: () => W.link ? ['HULL CAMERA 2', 'range 0 m', 'delay 1.7 s'] : ['LONG LENS', 'GATEWAY', 'delay 0.0 s'], quality: no, drawn: 0 },
};
const desk = createDesk(document.getElementById('desk')!, host);
let last = performance.now(); const tick = (dt: number): void => { for (let l = dt * W.speed; l > 0; l -= 0.25) hear(S.step(W, Math.min(l, 0.25))); desk.update(dt); };
const frame = (t: number): void => { const dt = Math.min(0.1, (t - last) / 1000); last = t; tick(dt); const g = canvas.getContext('2d')!; canvas.width = canvas.clientWidth; canvas.height = canvas.clientHeight; const s = g.createLinearGradient(0, 0, canvas.width, canvas.height); s.addColorStop(0, '#1c242c'); s.addColorStop(0.6, '#0a0d11'); g.fillStyle = s; g.fillRect(0, 0, 9999, 9999); requestAnimationFrame(frame); };
requestAnimationFrame(frame); Object.assign(window, { host, tick, desk, w: W });
export type { Link };
