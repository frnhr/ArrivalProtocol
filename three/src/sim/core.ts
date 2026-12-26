// The rules. `create`, `step` and `act` change the world they are given; everything else only reads it.
import { BLOCKS, BYPASS, COPY, CREDIT_LINE, CREW_FIX, DECODE, DELETE, DIAL, HAGGLE, HOLD, HUNT, LETTER, MASK, MASK_LEAST, MASK_WATCH, NEW_PASSWORD, NOTICE, PATCH, PRICE, RATINGS, RELAYS_MAX, REMEMBER, START, TRAIL, WIPE, ratingName } from './balance';
import { body, driver, file as makeFile, folder as makeFolder, logEntry, machine as makeMachine, mail as makeMail, newId, node as makeNode, program as makeProgram, rnd, snapshot, using } from './make';
import { dist, findRoute, machineOf, mayRelay, nodeOf, place, route, sight } from './place';
import type { Action, Command, Contract, Event, File, Folder, Id, Item, Link, LogEntry, Machine, Program, RouteInfo, Running, Sim, Story, Task, Trail, V2, World } from './types';

const START_DATE = Date.UTC(2093, 5, 11, 5, 40);
export const date = (w: World, at = w.now): string => new Date(START_DATE + Math.floor(at) * 1000).toISOString().slice(0, 19).replace('T', ' ');
const ONCE = 1e-6, HOLD_TIME = 12, ENGINE_TIME = 14, SLIP = 20;
const secs = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// ------------------------------------------------------------------ reading the world

export const whole = (f: File): boolean => f.part_of === undefined;
export const filesOf = (m: Machine): File[] => m.folders.flatMap((f) => f.files);
const findFile = (m: Machine | undefined, id: Id): { file: File; folder: Folder } | null => { for (const folder of m?.folders ?? []) { const file = folder.files.find((f) => f.id === id); if (file) return { file, folder }; } return null; };
const mem = (w: World, id: Id): File | undefined => w.gateway.memory.find((f) => f.id === id);
const linked = (w: World): Machine | undefined => (w.link && w.link.up >= w.link.route.length - 1 ? machineOf(w, w.link.machine) : undefined);
const full = (m: Machine): number => filesOf(m).reduce((s, f) => s + f.size, 0);
/** Blocks taken, counting files that are still arriving. */
export const used = (w: World): number => w.gateway.memory.reduce((s, f) => s + f.size, 0) + w.running.reduce((s, r) => s + (r.t === 'copy' ? findFile(machineOf(w, r.machine), r.file)?.file.size ?? 0 : 0), 0);
const coming = (w: World, m: Machine): number => w.running.reduce((s, r) => s + (r.t === 'upload' && r.machine === m.id ? mem(w, r.file)?.size ?? 0 : 0), 0);
const mine = (w: World, m: Machine): boolean => !!nodeOf(w, m.node)?.mine;
const hasDriver = (m: Machine, part: File['part']): boolean => filesOf(m).some((f) => f.kind === 'driver' && f.part === part && whole(f));
const helmTaken = (m: Machine): boolean => filesOf(m).some((f) => f.name === 'arrival.sys' && whole(f));
const isBody = (m: Machine): boolean => m.body.model !== 'dish' && m.body.model !== 'depot' && m.body.model !== 'station';
const crewed = (w: World, m: Machine): boolean => m.crew ?? ['ship', 'station', 'interceptor'].includes(nodeOf(w, m.node)?.kind ?? '');
const lockHeld = (w: World, m: Machine): boolean => m.lock === 0 || w.running.some((r) => r.t === 'bypass' && r.machine === m.id && r.progress >= 1);
const watched = (w: World, m: Machine): boolean => m.watch > 0 && !mine(w, m);
export const mineLeft = (w: World, l: Link): LogEntry | undefined => { const id = l.entries?.[l.route.length - 1]; return machineOf(w, l.machine)?.log.find((e) => e.id === id); };
const leavesTrail = (w: World, l: Link): boolean => { const m = machineOf(w, l.machine); return !!m && watched(w, m) && !m.harmless && !!l.acted && !!mineLeft(w, l); };
const sameFile = (a: File, b: File): boolean => a.name === b.name && a.v === b.v && a.size === b.size && a.sealed === b.sealed && a.text === b.text && JSON.stringify(a.lines) === JSON.stringify(b.lines);
const courses = (m: Machine): File[] => filesOf(m).filter((f) => f.name.endsWith('.nav') && f.kind === 'data' && whole(f) && !f.sealed);
/** What a course file aims at: a line whose value is the name or id of a node or a body. */
const aim = (w: World, f: File): { id: Id; at: (t: number) => V2; r: number } | null => {
  for (const l of f.lines ?? []) {
    if (!/^(course|to|dest|destination|target|port)$/i.test(l.key.trim())) continue; const v = l.value.trim().toLowerCase();
    const b = w.bodies.find((x) => x.id === v || x.name.toLowerCase() === v); if (b) return { id: b.id, at: () => b.at, r: b.r * 1.45 };
    const n = w.nodes.find((x) => x.id.toLowerCase() === v || x.name.toLowerCase() === v) ?? (v.length > 3 ? w.nodes.find((x) => x.name.toLowerCase().startsWith(v)) : undefined), g = n?.path.t === 'ground' ? n.path.body : null, under = g && w.bodies.find((x) => x.id === g);
    if (under) return { id: under.id, at: () => under.at, r: under.r * 1.45 }; if (n) return { id: n.id, at: (t) => place(w, n.id, t), r: 9 };
  }
  return null;
};

/** Blocks a machine gives you when you move in: what is free there, and never less than a small gateway needs. */
const roomAt = (m: Machine): number => Math.max(BLOCKS[0] - 4, m.capacity - filesOf(m).filter((f) => f.name !== 'operator.bak' && f.kind !== 'program').reduce((s, f) => s + f.size, 0));
/** Who comes along: you, then the programs you uploaded, then the rest of your memory as it is ordered, while there is room. */
const packing = (w: World, m: Machine): { take: File[]; stay: File[] } => {
  const room = roomAt(m), sent = filesOf(m).filter((f) => f.kind === 'program' && whole(f)), old = [...w.gateway.memory].sort((a, b) => Number(!!b.inUse) - Number(!!a.inUse)), take: File[] = [], stay: File[] = []; let n = 0;
  for (const f of [...old.filter((x) => x.inUse), ...sent, ...old.filter((x) => !x.inUse)]) {
    if (f.program && whole(f) && take.some((x) => x.program === f.program && (x.v ?? 1) >= (f.v ?? 1))) continue; // twice the same
    if (n + f.size <= room) { take.push(f); n += f.size; } else if (!stay.some((x) => x.name === f.name)) stay.push(f);
  }
  return { take, stay };
};
const names = (fs: readonly File[]): string => (fs.length > 3 ? `${fs.slice(0, 3).map((f) => f.name).join(', ')} and ${fs.length - 3} more` : fs.map((f) => f.name).join(', '));

export const commands = (w: World, m: Machine): Command[] => {
  const out: Command[] = [], b = m.body, taken = helmTaken(m) ? 'arrival.sys has the helm' : null;
  const add = (part: NonNullable<File['part']>, id: string, label: string, note: string, no: string | null = null): void => { out.push({ id, label, part, ok: !taken && !no, note: taken ?? no ?? note }); };
  const still = m.holding ? 'Wait until she is steady' : 'Tumbling. Hold her first';
  if (hasDriver(m, 'gyro')) add('gyro', 'gyro', 'gyro HOLD', 'Stops the tumble in about 12 s', m.holding ? 'Holding' : b.tumble <= 0.01 ? 'Already steady' : null);
  if (hasDriver(m, 'engine')) {
    const no = b.engine ? 'Engine is running' : b.tumble > 0.15 ? still : null, list = courses(m);
    for (const f of list) add('engine', `engine:${f.id}`, `engine RUN ${f.name}`, `Burns for ${aim(w, f) ? f.lines!.find((l) => /^(course|to|dest|destination|target|port)$/i.test(l.key.trim()))!.value : 'the course in this file'}`, no);
    if (!list.length) add('engine', 'engine', 'engine RUN', '', 'No course file aboard');
  }
  if (hasDriver(m, 'bay')) add('bay', 'bay', b.bay === 'open' ? 'bay door SHUT' : 'bay door OPEN', b.bay === 'open' ? 'Shuts the bay' : b.cargo ? `${b.cargo} containers aboard` : 'The bay is empty');
  if (hasDriver(m, 'lights')) add('lights', 'lights', b.lights ? 'lights OFF' : 'lights ON', b.lights ? 'All lamps off' : 'All lamps on');
  if (hasDriver(m, 'panels')) add('panels', 'panels', b.panels === 'open' ? 'panels FOLD' : 'panels OPEN', b.panels === 'open' ? 'Folds the solar panels' : 'Opens the solar panels', b.tumble > 0.15 ? still : null);
  if (hasDriver(m, 'clamps')) add('clamps', 'clamps', 'clamps RELEASE', 'Lets go of what is docked', b.dockedTo ? null : 'Nothing is docked');
  if (hasDriver(m, 'radio')) add('radio', 'radio', 'transmitter OFF', 'Silences her. Your link goes too');
  const copy = w.copies.find((c) => c.machine === m.id) && filesOf(m).find((f) => f.name === 'operator.bak' && whole(f));
  const stay = copy ? packing(w, m).stay : [];
  if (copy) out.push({ id: 'wake', label: 'WAKE HERE', part: 'radio', ok: m.node !== w.gateway.node, note: `You move here. ${roomAt(m)} blocks for you. ${stay.length ? `No room for ${names(stay)}` : 'All your files fit'}` });
  return out;
};

const owns = (w: World, id: string): boolean => !!w.flags[`own:${id}`];
export const store = (story: Story, w: World): Item[] => {
  const list = [...story.items];
  for (const id of ['breaker 1', 'copier 1', 'eraser 1', 'tracer 1']) if (owns(w, id) && !list.some((i) => i.id === id)) list.push({ id, name: id, what: 'Came with the gateway', price: 0, rating: 0, kind: 'program' });
  if (!story.items.length) for (const [id, price] of Object.entries(PRICE)) list.push({ id, name: id, what: '', price, rating: 0, kind: /^(eraser|breaker|tracer|copier|decode|mask|bypass|trail) /.test(id) ? 'program' : 'hardware' });
  return list.map((i) => {
    const g = w.gateway, [name, n] = i.id.split(' '), here = i.kind === 'program' ? g.memory.some((f) => whole(f) && f.program === name && (f.v ?? 1) >= Number(n ?? 1)) || (i.id === 'router' && g.router) : false;
    const has = i.kind === 'program' ? here : name === 'cpu' ? g.cpu >= Number(n) : name === 'dish' ? g.dish >= Number(n) : name === 'propellant' ? g.propellant >= 2 : i.id === 'router' ? g.router : i.id === 'radar' ? g.radar : g.upgrades.includes(i.id);
    return { ...i, has, price: i.kind === 'program' && owns(w, i.id) ? 0 : i.price };
  });
};

const told = (c: Contract, key: string): string => `told:${c.id}:${key}`;
const same = (a: unknown, b: unknown): boolean => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
export const met = (w: World, c: Contract): boolean[] => c.wants.map((x) => {
  switch (x.t) {
    case 'have': return w.gateway.memory.some((f) => f.name === x.file && whole(f) && (!f.origin || f.origin === x.from || machineOf(w, x.from)?.id === f.origin));
    case 'gone': { const m = machineOf(w, x.machine); return !!m && !filesOf(m).some((f) => f.name === x.file); }
    case 'present': { const m = machineOf(w, x.machine); return !!m && filesOf(m).some((f) => f.name === x.file && whole(f)); }
    case 'line': { const m = machineOf(w, x.machine); return !!m && filesOf(m).some((f) => f.name === x.file && !!f.lines?.some((l) => l.key === x.key && same(l.value, x.value))); }
    case 'body': return machineOf(w, x.machine)?.body[x.key] === x.value;
    case 'told': return same(w.flags[told(c, x.key)] ?? '', x.value);
    case 'flag': return !!w.flags[x.flag];
  }
});

// ------------------------------------------------------------------ why not

const access = (w: World, m: Machine, right: 'user' | 'admin'): string | null => {
  const l = w.link!; if (l.hanging) return 'The link hangs. Click a relay to patch it';
  if (l.rights === 'none') return 'Sign in first'; return right === 'admin' && l.rights !== 'admin' && !mine(w, m) ? 'Only admin may do that' : null;
};
const change = (w: World, m: Machine): string | null => access(w, m, 'admin') ?? (lockHeld(w, m) ? null : `Locked. Run bypass ${m.lock} on it`);
const best = (w: World, p: Program): File | undefined => w.gateway.memory.filter((f) => f.program === p && whole(f)).sort((a, b) => (b.v ?? 1) - (a.v ?? 1))[0];
const busy = (w: World, id: Id): boolean => w.running.some((r) => r.program === id || ('file' in r && r.file === id));
const targetFolder = (m: Machine, name: string, f: File): Folder | undefined =>
  m.folders.find((x) => x.name === name) ?? (name ? undefined : m.folders.find((x) => x.files.some((y) => y.kind === f.kind)) ?? m.folders[0]);
const copyWhy = (w: World, id: Id): string | null => {
  const m = linked(w); if (!m) return 'No link'; const no = access(w, m, 'user'); if (no) return no;
  const f = findFile(m, id)?.file; if (!f) return 'No such file'; if (!best(w, 'copier')) return 'Needs copier in memory';
  if (w.running.some((r) => r.t === 'copy' && r.file === id)) return 'Already copying'; if (f.kind === 'system' && f.inUse) return 'In use';
  if (w.gateway.memory.some((x) => sameFile(x, f) && whole(x))) return 'You have this file'; const free = w.gateway.blocks - used(w);
  return f.size > free ? `Needs ${f.size} blocks, ${free} free` : null;
};
const uploadWhy = (w: World, id: Id, to: string): string | null => {
  const m = linked(w); if (!m) return 'No link'; const no = change(w, m); if (no) return no;
  const f = mem(w, id); if (!f) return 'No such file'; if (!best(w, 'copier')) return 'Needs copier in memory'; if (!whole(f)) return 'This copy is broken';
  if (w.running.some((r) => r.t === 'upload' && r.file === id)) return 'Already uploading'; const d = targetFolder(m, to, f); if (!d) return 'No such folder';
  const old = d.files.find((x) => x.name === (f.name === 'operator' ? 'operator.bak' : f.name)), free = m.capacity - full(m) - coming(w, m) + (old?.size ?? 0); return f.size > free ? `Needs ${f.size} blocks, ${free} free there` : null;
};
const useWhy = (w: World, a: Extract<Action, { t: 'use' }>): string | null => {
  const p = mem(w, a.program); if (!p) return 'Not in memory'; if (p.kind !== 'program' || !p.program) return 'Not a program'; if (!whole(p)) return 'This copy is broken'; const v = p.v ?? 1, on = a.on;
  if (on.t === 'file' && on.where === null) {
    const f = mem(w, on.file); if (!f) return 'No such file';
    if (p.program === 'eraser') return f.inUse ? 'In use' : w.running.some((r) => r.program === f.id) ? 'It is running' : busy(w, f.id) ? 'Busy' : null;
    if (p.program === 'decode') return !f.sealed ? 'Not sealed' : f.sealed > v ? `Needs decode ${f.sealed}` : busy(w, f.id) ? 'Busy' : null;
    return `${p.name} does nothing here`;
  }
  const m = linked(w); if (!m) return 'No link'; if (w.link!.hanging) return 'The link hangs. Click a relay to patch it';
  if (on.t === 'password') {
    if (p.program !== 'breaker') return `${p.name} does nothing here`; if (!m.accounts.some((x) => x.user === on.user)) return 'No such name';
    if (w.keys.some((k) => k.machine === m.id && k.user === on.user)) return 'You know this password'; return w.running.some((r) => r.t === 'break' && r.machine === m.id) ? 'Already breaking' : null;
  }
  if (on.t === 'machine') {
    if (p.program === 'mask') return m.watch === 0 ? 'Nobody watches here' : (w.link!.trace ?? w.link!.quiet) != null ? 'Too late. They are tracing' : w.link!.masked > 0 ? 'Already on' : null;
    if (p.program === 'bypass') return m.lock === 0 ? 'Nothing is locked' : m.lock > v ? `Needs bypass ${m.lock}` : w.running.some((r) => r.t === 'bypass') ? 'Already on' : null;
    if (p.program === 'tracer') return 'Works by itself while in memory'; if (p.program === 'trail') return access(w, m, 'user'); return `${p.name} does nothing here`;
  }
  if (on.t === 'entry') {
    const e = m.log.find((x) => x.id === on.entry); if (!e) return 'No such line'; if (p.program === 'trail') return e.from ? access(w, m, 'user') : 'No address in this line';
    if (p.program !== 'eraser') return `${p.name} does nothing here`; if (e.text === '[line removed]' && v < 2) return 'Needs eraser 2';
    return access(w, m, 'admin') ?? (w.running.some((r) => r.t === 'wipe' && r.entry === e.id) ? 'Already erasing' : null);
  }
  const f = findFile(m, on.file)?.file; if (!f) return 'No such file'; if (busy(w, f.id)) return 'Busy';
  if (p.program === 'eraser') return change(w, m) ?? (f.inUse ? 'In use' : null);
  if (p.program === 'decode') return access(w, m, 'user') ?? (!f.sealed ? 'Not sealed' : f.sealed > v ? `Needs decode ${f.sealed}` : null);
  if (p.program === 'copier') return copyWhy(w, f.id); return `${p.name} does nothing here`;
};
const planWhy = (w: World, r: readonly Id[], dial = false): string | null => {
  if (!r.length) return dial ? 'No route' : null; if (r[0] !== w.gateway.node) return 'A route starts at your gateway'; if (new Set(r).size !== r.length) return 'Already on the route';
  if (r.length - 2 > RELAYS_MAX) return `At most ${RELAYS_MAX} relays`;
  for (const id of r.slice(1, -1)) { const n = nodeOf(w, id); if (!n) return 'No such address'; if (!mayRelay(w, n)) return `${n.name} does not relay`; }
  const last = nodeOf(w, r.at(-1)); if (!last || (!last.known && r.length > 1)) return 'No such address'; if (!dial) return null;
  if (r.length < 2) return 'No target'; const m = machineOf(w, last.id); if (!m) return 'Nothing answers there'; if (m.down) return `${last.name} does not answer`;
  const bad = route(w, r).hops.find((h) => !h.ok); return bad ? `${nodeOf(w, bad.to)?.name ?? 'It'} is behind the ${bad.blocked === 'earth' ? 'Earth' : 'Moon'}, ${secs(bad.left)}` : null;
};
/** Every way to put a relay into a broken hop: between, or in place of either end. */
const patches = (w: World, l: Link, relay: Id): Id[] | null => {
  const h = l.hanging!.hop, r = l.route, ways: Id[][] = [];
  if (r.length - 2 < RELAYS_MAX) ways.push([...r.slice(0, h + 1), relay, ...r.slice(h + 1)]); if (h + 1 < r.length - 1) ways.push([...r.slice(0, h + 1), relay, ...r.slice(h + 2)]); if (h > 0) ways.push([...r.slice(0, h), relay, ...r.slice(h + 1)]);
  let bestWay: Id[] | null = null, left = 0; for (const x of ways) { const i = route(w, x); if (i.ok && i.left > left) { left = i.left; bestWay = x; } } return bestWay;
};

export const makeSim = (story: Story): Sim => {
const why = (w: World, a: Action): string | null => { try { return reason(w, a) ?? null; } catch { return 'Not possible'; } };
const reason = (w: World, a: Action): string | null => {
  const l = w.link, m = linked(w);
  if (w.ending) return 'It is over';
  switch (a.t) {
    case 'speed': return l && a.speed > 1 ? 'Not while a link is up' : null;
    case 'plan': return l ? 'A link is up' : planWhy(w, a.route);
    case 'auto': return l ? 'A link is up' : a.how === 'deep' && !w.gateway.router ? 'Needs router' : a.to === w.gateway.node ? 'That is you' : !nodeOf(w, a.to)?.known ? 'No such address' : findRoute(w, a.to, a.how ?? 'short') ? null : 'No way there now';
    case 'last': return l ? 'A link is up' : !w.lastRoute.length ? 'No last route' : planWhy(w, w.lastRoute, true);
    case 'connect': return l ? 'A link is up' : planWhy(w, w.plan, true);
    case 'hangup': return l ? null : 'No link';
    case 'patch': { if (!l?.hanging) return 'Nothing to patch'; const n = nodeOf(w, a.relay); return !n || !mayRelay(w, n) ? 'Not a relay' : l.route.includes(a.relay) ? 'Already on the route' : patches(w, l, a.relay) ? null : 'Not in sight of both ends'; }
    case 'sell': { const f = mem(w, a.file); return !f ? 'No such file' : !whole(f) ? 'This copy is broken' : !f.worth ? 'Nobody pays for it' : w.flags[`sold:${f.origin ?? ''}:${f.name}`] ? 'Sold already' : busy(w, f.id) ? 'Busy' : null; }
    case 'pay': return w.debt <= 0 ? 'No debt' : !(a.amount > 0) ? 'No amount' : w.credits < 1 ? 'No credits' : null;
    case 'haggle': { const c = w.contracts.find((x) => x.id === a.contract); return !c || c.state !== 'offered' ? 'Not on offer' : c.haggled ? 'You have asked' : c.needs > w.rating ? `Needs ${ratingName(c.needs)}` : null; }
    case 'page': return !m ? 'No link' : a.page === 'helm' || a.page === 'files' || a.page === 'log' ? (l!.rights === 'none' ? 'Sign in first' : null) : null;
    case 'folder': return !m ? 'No link' : access(w, m, 'user') ?? (m.folders.some((f) => f.name === a.folder) ? null : 'No such folder');
    case 'open': { if (!a.file) return null; if (mem(w, a.file)) return mem(w, a.file)!.sealed ? 'Sealed. Use decode' : null; if (!m) return 'No link'; const f = findFile(m, a.file)?.file; return access(w, m, 'user') ?? (!f ? 'No such file' : f.sealed ? 'Sealed. Use decode' : null); }
    case 'signin': return !m ? 'No link' : l!.hanging ? 'The link hangs. Click a relay to patch it' : null;
    case 'use': return useWhy(w, a);
    case 'copy': return copyWhy(w, a.file);
    case 'upload': return uploadWhy(w, a.file, a.folder);
    case 'edit': {
      const f = a.where === null ? mem(w, a.file) : m && findFile(m, a.file)?.file; if (a.where !== null) { if (!m) return 'No link'; const no = change(w, m); if (no) return no; }
      const n = f?.lines?.find((x) => x.key === a.key); if (!f || !n) return 'No such line'; if (f.sealed) return 'Sealed. Use decode'; if (!n.edit) return 'This line cannot be changed';
      return n.edit === 'number' && !/^-?\d+(\.\d+)?$/.test(a.value.trim()) ? 'A number, please' : Array.isArray(n.edit) && !n.edit.includes(a.value) ? 'Not one of the choices' : a.value.length > 60 ? 'Too long' : null;
    }
    case 'command': { if (!m) return 'No link'; const no = a.id === 'wake' ? access(w, m, 'admin') : change(w, m); if (no) return no; const c = commands(w, m).find((x) => x.id === a.id || x.id.split(':')[0] === a.id); return !c ? 'No driver for that' : c.ok ? null : c.note; }
    case 'share': case 'stop': return w.running.some((r) => r.id === a.task) ? null : 'Not running';
    case 'take': { const c = w.contracts.find((x) => x.id === a.contract); return !c || c.state !== 'offered' ? 'Not on offer' : c.needs > w.rating ? `Needs ${ratingName(c.needs)}` : w.contracts.filter((x) => x.state === 'taken').length >= 3 ? 'Three in hand already' : null; }
    case 'drop': return w.contracts.some((x) => x.id === a.contract && x.state === 'taken') ? null : 'Not in hand';
    case 'send': {
      const c = w.contracts.find((x) => x.id === a.contract); if (!c || c.state !== 'taken') return 'Not in hand'; const ok = met(w, c);
      const i = c.wants.findIndex((x, k) => !ok[k] && !(x.t === 'told' && a.told?.[x.key] !== undefined)); return i < 0 ? null : c.wants[i]!.t === 'told' ? 'An answer is missing' : `Not done: ${c.words[i] ?? 'something is missing'}`;
    }
    case 'read': return w.mail.some((x) => x.id === a.mail) ? null : 'No such mail';
    case 'reply': { const x = w.mail.find((y) => y.id === a.mail); return !x?.replies?.some((r) => r.id === a.reply) ? 'No such reply' : x.answered ? 'Answered' : null; }
    case 'save-file': { const f = w.mail.find((x) => x.id === a.mail)?.files?.find((x) => x.id === a.file), free = w.gateway.blocks - used(w); return !f ? 'No such file' : w.gateway.memory.some((x) => sameFile(x, f) && whole(x)) ? 'You have this file' : f.size > free ? `Needs ${f.size} blocks, ${free} free` : null; }
    case 'buy': {
      const i = store(story, w).find((x) => x.id === a.item); if (!i) return 'Not sold here'; if (i.has) return i.id === 'propellant' ? 'Tanks are full' : 'You have this'; if (i.rating > w.rating) return `Needs ${ratingName(i.rating)}`; if (i.price > w.credits) return `${i.price - w.credits} credits short`;
      const [name, n] = i.id.split(' '); if (name === 'bank' && Number(n) > 1 && !w.gateway.upgrades.includes(`bank ${Number(n) - 1}`)) return `Needs bank ${Number(n) - 1} first`;
      if (i.kind === 'program' && i.id !== 'router') { if (i.price === 0 && l) return 'Not while a link is up'; const f = itemFile(i), old = w.gateway.memory.find((x) => x.program === f.program), free = w.gateway.blocks - used(w) + (old?.size ?? 0); if (old && busy(w, old.id)) return `${old.name} is running`; if (f.size > free) return `Needs ${f.size} blocks, ${free} free`; }
      return null;
    }
    case 'burn': return w.gateway.propellant < 1 ? 'No propellant' : !w.hunt ? 'Nobody is coming' : l ? 'Not while a link is up' : null;
    case 'order': return w.gateway.memory[a.from] && a.to >= 0 && a.to < w.gateway.memory.length ? null : 'No such place';
  }
};
const itemFile = (i: Item): File => { if (i.file) return i.file; const [name, n] = i.id.split(' '); return makeProgram(name as Program, Number(n ?? 1), { id: 'store' }); };

// ------------------------------------------------------------------ changes

const say = (w: World, text: string, tone: 'plain' | 'good' | 'bad' = 'plain'): void => { w.log.push({ at: w.now, text, tone }); if (w.log.length > 60) w.log.splice(0, w.log.length - 60); };
const addLog = (m: Machine, e: LogEntry): void => { m.log.push(e); while (m.log.length > 40) m.log.splice(m.log.findIndex((x) => !x.mine) < 0 ? 0 : m.log.findIndex((x) => !x.mine), 1); };
const setBody = <K extends keyof Machine['body']>(m: Machine, key: K, v: Machine['body'][K], es: Event[]): void => { if (m.body[key] === v) return; m.body[key] = v; es.push({ t: 'body', machine: m.id, key }); };
/** Something forbidden: where somebody watches, the trace begins, unless a mask covers it. */
const provoke = (w: World, m: Machine, es: Event[]): void => { const l = w.link; if (!l || !watched(w, m)) return; l.acted = true; if (l.masked <= 0) startTrace(w, l, m, es); };
const startTrace = (w: World, l: Link, m: Machine, es: Event[], from = 0): void => {
  if (l.trace !== null || l.quiet !== undefined || l.traceTime <= 0) return;
  if (m.quiet) { l.quiet = from; return; } l.trace = from; es.push({ t: 'trace', machine: m.id }); say(w, `${m.name} is tracing you`, 'bad');
};
const removed = (w: World, m: Machine, f: File, folder: string, es: Event[]): void => {
  if (f.name === 'operator.bak') w.copies = w.copies.filter((c) => c.machine !== m.id);
  if (f.kind !== 'driver' || !f.part || !whole(f) || hasDriver(m, f.part)) return;
  if (f.part === 'gyro' && isBody(m)) { m.loose = true; m.holding = false; }
  if (f.part === 'lights') setBody(m, 'lights', false, es); if (f.part === 'engine') setBody(m, 'engine', 0, es);
  if (crewed(w, m)) (m.missing ??= []).push({ file: f, folder, at: w.now + CREW_FIX });
  if (f.part === 'radio') silence(w, m, es);
};
const silence = (w: World, m: Machine, es: Event[]): void => { m.down = true; if (crewed(w, m)) m.upAt = w.now + CREW_FIX; es.push({ t: 'body', machine: m.id, key: 'dish' }); if (w.link?.machine === m.id) lose(w, 'down', m.node, es); };
const arrivedFile = (m: Machine, f: File): void => { if (f.kind === 'driver' && f.part) { m.missing = (m.missing ?? []).filter((x) => x.file.part !== f.part); if (f.part === 'gyro') m.loose = false; } };

const endLink = (w: World, es: Event[]): void => {
  const l = w.link!; for (const r of w.running) {
    if (r.t === 'copy' && r.progress > 0) { const f = findFile(machineOf(w, r.machine), r.file)?.file; if (f) w.gateway.memory.push({ ...structuredClone(f), id: newId('f'), part_of: r.progress, origin: r.machine }); }
    if (r.t === 'upload' && r.progress > 0) { const m = machineOf(w, r.machine), f = mem(w, r.file), d = f && m && targetFolder(m, r.folder, f); if (f && d) d.files.push({ ...structuredClone(f), id: newId('f'), name: f.name === 'operator' ? 'operator.bak' : f.name, inUse: false, part_of: r.progress }); }
  }
  for (const r of w.running.filter(remote)) if (r.t !== 'mask' && r.t !== 'bypass') es.push({ t: 'stopped', task: r, why: 'The link ended' });
  w.running = w.running.filter((r) => !remote(r)); const m = machineOf(w, l.machine); if (m) m.body.dish = false; const t = l.trace ?? l.quiet;
  if (t != null) { w.flags[`trace:${l.machine}`] = t; w.flags[`traceat:${l.machine}`] = w.now; }
  if (leavesTrail(w, l)) { const faint = mineLeft(w, l)!.text === '[line removed]'; w.trails.push({ id: newId('t'), machine: l.machine, faint, route: [...l.route], entries: [...(l.entries ?? [])], at: l.route.length - 1, next: w.now + (faint ? TRAIL.faint : TRAIL.read) }); }
  if (l.up >= l.route.length - 1) w.lastRoute = [...l.route]; w.link = null;
};
const remote = (r: Running): boolean => !('machine' in r) || r.machine !== null;
const lose = (w: World, reason: 'shadow' | 'traced' | 'down', at: Id, es: Event[]): void => { endLink(w, es); es.push({ t: 'link-lost', why: reason, at }); say(w, reason === 'shadow' ? `Link lost. ${nodeOf(w, at)?.name ?? 'A relay'} has set` : reason === 'traced' ? 'Traced. The link was cut from the other side' : 'Link lost. No answer', 'bad'); };

const fly = (w: World, id: Id, arrival: number): void => { const n = nodeOf(w, id)!, from = place(w, id), then = { t: 'orbit', round: w.gateway.node, r: 7, period: 90, at: 0 } as const,
    g = place(w, w.gateway.node, arrival), a = (2 * Math.PI * arrival) / 90; n.path = { t: 'transfer', from, to: [g[0] + 7 * Math.cos(a), g[1] + 7 * Math.sin(a)], bend: 0.12, start: w.now, end: arrival, then }; };
const hunter = (w: World): Machine | undefined => w.machines.find((m) => nodeOf(w, m.node)?.kind === 'interceptor' && !m.body.lost);
const locate = (w: World, how: 'trace' | 'trail', found: string, es: Event[]): void => {
  if (w.hunt) return; const time = HUNT.time + (w.gateway.radar ? 60 : 0);
  const old = w.machines.filter((m) => nodeOf(w, m.node)?.kind === 'interceptor').map((m) => m.node); w.nodes = w.nodes.filter((n) => !old.includes(n.id)); w.machines = w.machines.filter((m) => !old.includes(m.node));
  const port = w.nodes.find((n) => /port/i.test(n.id + n.name) && ['station', 'depot', 'ship'].includes(n.kind)) ?? w.nodes.find((n) => n.kind === 'station') ?? w.nodes.find((n) => n.kind === 'depot'), from: V2 = port ? place(w, port.id) : [w.bodies.at(-1)?.at[0] ?? 800, 40];
  const id = newId('pa'), name = `PA-${10 + Math.floor(rnd(w) * 80)}`; w.nodes.push(makeNode(id, 'interceptor', name, { t: 'point', p: from }));
  w.machines.push(makeMachine({
    id, name: `${name}, PORT AUTHORITY`, owner: 'PORT AUTHORITY', tint: '#8f9aa6', notice: 'Port Authority vessel. All access is recorded.', watch: 3, breakLevel: 2, capacity: 24, accounts: [{ user: 'pilot', pass: ['cordon', 'marlin', 'tether', 'anchor'][Math.floor(rnd(w) * 4)]!, rights: 'admin' }], body: body('tug', { lights: true }),
    folders: [makeFolder('/sys', [driver('gyro'), driver('engine'), driver('clamps'), driver('lights', { size: 1 }), driver('radio')]), makeFolder('/orders', [makeFile({ name: 'order.txt', kind: 'text', size: 1, text: `Satellite, no registered owner.\nHold it. Read its memory. Report.\nFound by: ${found}` })])],
  }));
  w.hunt = { arrival: w.now + time, from, start: w.now, found }; fly(w, id, w.hunt.arrival); es.push({ t: 'located', how }); say(w, `Located. ${name} arrives in ${secs(time)}`, 'bad');
};

const finish = (w: World, r: Running, es: Event[]): void => {
  const m = 'machine' in r && r.machine ? machineOf(w, r.machine) : undefined, p = mem(w, r.program);
  switch (r.t) {
    case 'break': { const a = m?.accounts.find((x) => x.user === r.user); if (!m || !a) break; if (!w.keys.some((k) => k.machine === m.id && k.user === a.user)) w.keys.push({ machine: m.id, user: a.user, pass: a.pass }); if (watched(w, m)) w.flags[`newpass:${m.id}:${a.user}`] = w.now + NEW_PASSWORD; enter(w, m, a.user, es); break; }
    case 'copy': { const f = findFile(m, r.file)?.file; if (!f || !m) break; w.gateway.memory = w.gateway.memory.filter((x) => !(x.name === f.name && !whole(x))); const c: File = { ...structuredClone(f), id: newId('f'), origin: f.origin ?? m.id }; c.origin = m.id; delete c.inUse; w.gateway.memory.push(c); say(w, `${f.name} copied`); break; }
    case 'upload': {
      const f = mem(w, r.file), d = f && m && targetFolder(m, r.folder, f); if (!f || !m || !d) break; const self = f.name === 'operator' && f.inUse, c: File = { ...structuredClone(f), id: newId('f') }; delete c.inUse;
      if (self) { c.name = 'operator.bak'; c.date = date(w).slice(0, 16); } d.files = d.files.filter((x) => x.name !== c.name); d.files.push(c); arrivedFile(m, c); say(w, `${c.name} is on ${m.name}`);
      if (self) snapshot(w, m.id); break;
    }
    case 'delete': {
      if (r.machine === null) { const f = mem(w, r.file); w.gateway.memory = w.gateway.memory.filter((x) => x.id !== r.file); if (f) say(w, `${f.name} deleted`); break; }
      const f = findFile(m, r.file); if (!f || !m) break; f.folder.files = f.folder.files.filter((x) => x.id !== r.file); if (w.link?.openFile === r.file) w.link.openFile = null; say(w, `${f.file.name} deleted on ${m.name}`); removed(w, m, f.file, f.folder.name, es); break;
    }
    case 'wipe': { const e = m?.log.find((x) => x.id === r.entry); if (!m || !e) break; if ((p?.v ?? 1) >= 2) m.log = m.log.filter((x) => x.id !== e.id); else { e.text = '[line removed]'; e.from = null; } break; }
    case 'decode': { const f = r.machine === null ? mem(w, r.file) : findFile(m, r.file)?.file; if (f) { delete f.sealed; say(w, `${f.name} is open`); } break; }
    case 'mask': case 'bypass': break;
  }
  es.push({ t: 'done', task: r });
};
const enter = (w: World, m: Machine, user: string, es: Event[]): void => {
  const l = w.link!, a = m.accounts.find((x) => x.user === user)!; l.user = user; l.rights = a.rights; const e = mineLeft(w, l); if (e && e.text !== '[line removed]') { e.text = `Signed in as ${user}`; e.at = w.now; } if (l.page === 'signin' || l.page === 'notice') { l.page = 'files'; l.folder ??= m.folders[0]?.name ?? null; } es.push({ t: 'opened', machine: m.id });
};

const run = (w: World, t: Task): Running => { const r = { ...t, id: newId('r'), progress: 0, share: 1, left: 0 } as Running; w.running.push(r); r.left = left(w, r); return r; };
/** Seconds of the whole processor, or blocks for a copy. */
const work = (w: World, r: Running): number => {
  const m = 'machine' in r && r.machine ? machineOf(w, r.machine) : undefined, v = Math.min(5, mem(w, r.program)?.v ?? 1);
  switch (r.t) {
    case 'break': return r.letters.length * LETTER[v as 1] * (1 + 0.25 * Math.max(0, (m?.breakLevel ?? 1) - v));
    case 'copy': return (findFile(m, r.file)?.file.size ?? 1) / COPY.version[v as 1]; case 'upload': return (mem(w, r.file)?.size ?? 1) / COPY.version[v as 1];
    case 'delete': return DELETE * ((r.machine === null ? mem(w, r.file) : findFile(m, r.file)?.file)?.size ?? 1); case 'wipe': return WIPE[v as 1];
    case 'decode': return DECODE[v as 1] * ((r.machine === null ? mem(w, r.file) : findFile(m, r.file)?.file)?.size ?? 1); case 'bypass': return BYPASS; case 'mask': return 1;
  }
};
const holds = (r: Running): boolean => r.t === 'mask' || r.t === 'bypass';
const overLink = (r: Running): boolean => r.t === 'copy' || r.t === 'upload';
const rate = (w: World, r: Running, still = true): number => {
  if (r.t === 'bypass') return 1; if (r.t === 'mask') return 0; if (still && w.link?.hanging && remote(r)) return 0;
  const like = w.running.filter((x) => !holds(x) && overLink(x) === overLink(r)), sum = like.reduce((s, x) => s + x.share, 0); if (!sum) return 0;
  const all = overLink(r) ? (w.link ? route(w, w.link.route).speed : 0) : w.gateway.cpu * (1 - w.running.reduce((s, x) => s + (x.t === 'mask' ? HOLD.mask : x.t === 'bypass' ? HOLD.bypass : 0), 0)); return (all * r.share) / sum;
};
const left = (w: World, r: Running): number => { if (r.t === 'mask') return w.link?.masked ?? 0; const k = rate(w, r, false); return k > 0 ? ((1 - r.progress) * work(w, r)) / k : 9999; };

const stepTasks = (w: World, dt: number, es: Event[]): void => {
  const m = linked(w), rates = new Map(w.running.map((r) => [r.id, rate(w, r) / Math.max(ONCE, work(w, r))]));
  for (const r of [...w.running]) {
    if (!w.running.includes(r)) continue; // the link may have ended on the way
    if (r.t === 'mask') { r.progress = 1; continue; } const was = r.progress; r.progress = Math.min(1, was + rates.get(r.id)! * dt);
    if (r.t === 'bypass') { if (r.progress >= 1 && was < 1) { r.held = true; es.push({ t: 'done', task: r }); } continue; }
    if ((r.t === 'delete' || r.t === 'upload') && m && r.machine === m.id && !lockHeld(w, m)) { w.running = w.running.filter((x) => x !== r); es.push({ t: 'stopped', task: r, why: 'The lock closed' }); continue; }
    if (r.t === 'break') {
      const pass = machineOf(w, r.machine)?.accounts.find((a) => a.user === r.user)?.pass ?? '', n = Math.floor(r.progress * pass.length + ONCE), known = [...r.letters].filter((c) => c !== '_').length;
      for (let i = known; i < n; i++) { const open = [...r.letters].flatMap((c, k) => (c === '_' ? [k] : [])), k = open[Math.floor(rnd(w) * open.length)]!; r.letters = r.letters.slice(0, k) + pass[k] + r.letters.slice(k + 1); es.push({ t: 'letter', n: k }); }
    }
    if (r.progress >= 1 - ONCE) { r.progress = 1; w.running = w.running.filter((x) => x !== r); finish(w, r, es); }
  }
  for (const r of w.running) r.left = left(w, r);
};

const stepLink = (w: World, dt: number, es: Event[]): void => {
  const l = w.link; if (!l) return; const n = l.route.length - 1, m = machineOf(w, l.machine); if (!m || m.down) return lose(w, 'down', l.route[n]!, es);
  if (l.up < n) {
    const hop = route(w, l.route).hops[l.up]!; if (!hop.ok) return lose(w, 'shadow', hop.to, es); l.dialling += dt / (DIAL + hop.delay); if (l.dialling < 1) return;
    l.dialling = 0; l.up++; const at = machineOf(w, l.route[l.up]!); if (at) { const e = logEntry({ at: w.now, from: l.route[l.up - 1]!, text: 'Connection', mine: true }); addLog(at, e); l.entries![l.up] = e.id; } es.push({ t: 'hop', n: l.up, of: n });
    if (l.up === n) {
      const all = machineOf(w, 'registry'); if (all && all !== m) addLog(all, logEntry({ at: w.now, from: l.route[n - 1]!, text: `${nodeOf(w, l.route[0])?.name} to ${nodeOf(w, l.route[n])?.name}` })); // nobody reads it
      m.body.dish = true; l.rights = mine(w, m) ? 'admin' : m.open ? 'user' : 'none'; l.page = l.rights === 'none' ? 'signin' : m.folders.length ? 'files' : 'notice'; l.folder = m.folders[0]?.name ?? null; es.push({ t: 'connected', machine: m.id }); say(w, `Connected to ${m.name}`);
      const t = w.flags[`trace:${m.id}`], since = w.now - Number(w.flags[`traceat:${m.id}`] ?? -1e9); if (typeof t === 'number' && since < REMEMBER && watched(w, m)) { startTrace(w, l, m, es, Math.min(t, l.traceTime * 0.9)); if (l.trace !== null) say(w, `${m.name} still looks for you. ${(l.traceTime - l.trace).toFixed(0)} s left`, 'bad'); }
    }
    return;
  }
  const info = route(w, l.route), bad = info.hops.findIndex((h) => !h.ok);
  if (l.hanging) { if (bad < 0) l.hanging = null; else if ((l.hanging.left -= dt) <= 0) return lose(w, 'shadow', l.route[l.hanging.hop + (l.hanging.hop + 1 < n ? 1 : 0)]!, es); }
  else if (bad >= 0) { l.hanging = { hop: bad, left: PATCH.time }; es.push({ t: 'hanging', hop: bad }); say(w, 'The link hangs. Patch it with another relay, it costs a quarter of the trace', 'bad'); }
  if (l.masked > 0 && (l.masked -= dt) <= 0) { l.masked = 0; w.running = w.running.filter((r) => { if (r.t === 'mask') es.push({ t: 'stopped', task: r, why: 'The mask is used up' }); return r.t !== 'mask'; }); if (l.acted) startTrace(w, l, m, es); }
  if (l.quiet !== undefined) { l.quiet += dt; if (l.quiet >= l.traceTime) caught(w, m, es); return; }
  if (l.trace === null) return; const was = 1 - l.trace / l.traceTime; l.trace += dt; const now = 1 - l.trace / l.traceTime; for (const at of NOTICE) if (was > at && now <= at) es.push({ t: 'noticed', at }); if (now <= 0) caught(w, m, es);
};
const caught = (w: World, m: Machine, es: Event[]): void => { const l = w.link!; if (l.trace !== null) l.trace = l.traceTime; l.acted = false; lose(w, 'traced', l.route.at(-1)!, es); delete w.flags[`trace:${m.id}`]; if (!m.harmless) locate(w, 'trace', m.name, es); };

const stepTrails = (w: World, es: Event[]): void => {
  for (const t of [...w.trails]) {
    if (!w.trails.includes(t) || w.now < t.next) continue; const end = (): void => { w.trails = w.trails.filter((x) => x !== t); }, m = machineOf(w, t.route[t.at]!), id = t.entries[t.at], e = id ? m?.log.find((x) => x.id === id) : undefined;
    if (id && (!e || (e.text === '[line removed]' && rnd(w) < TRAIL.lost))) { end(); es.push({ t: 'trail-cold' }); say(w, `The trail ends at ${nodeOf(w, t.route[t.at]!)?.name ?? 'a relay'}`, 'good'); continue; }
    es.push({ t: 'trail', at: t.route[t.at]! }); t.at--;
    if (t.at <= 0) { end(); if (t.route[0] === w.gateway.node) locate(w, 'trail', machineOf(w, t.machine)?.name ?? 'a log', es); else es.push({ t: 'trail-cold' }); continue; }
    const next = machineOf(w, t.route[t.at]!)?.log.find((x) => x.id === t.entries[t.at]); t.next = w.now + TRAIL.hop * (next?.text === '[line removed]' ? 2 : 1);
  }
};
const WORDS = 'almanac,anvil,barley,bellows,cardigan,cedar,chimney,cinder,compass,copper,cutlery,drizzle,ember,fathom,ferry,gravel,hazel,kettle,ladder,lattice,magnet,marble,mitten,nutmeg,orchard,paddle,pepper,plaster,quarry,ribbon,saddle,satchel,shingle,spindle,thimble,timber,trellis,velvet,walnut,willow'.split(',');
/** Somebody broke in: the owner thinks of a new word, though not while you are there, still wanted there, or somebody is reading the log. */
const stepPasswords = (w: World): void => {
  for (const [k, at] of Object.entries(w.flags)) {
    if (!k.startsWith('newpass:') || Number(at) > w.now) continue; const [, id, user] = k.split(':'), m = machineOf(w, id), a = m?.accounts.find((x) => x.user === user);
    if (w.link?.machine === id || w.trails.some((t) => t.machine === id) || w.contracts.some((c) => c.state === 'taken' && c.places.includes(id!))) continue;
    delete w.flags[k]; if (!m || !a) continue; a.pass = WORDS[Math.floor(rnd(w) * WORDS.length)]!; w.keys = w.keys.filter((x) => !(x.machine === id && x.user === user)); addLog(m, logEntry({ at: w.now, text: `Password of ${user} changed` }));
  }
};
const stepBodies = (w: World, dt: number, es: Event[]): void => {
  for (const m of w.machines) {
    const b = m.body, n = nodeOf(w, m.node);
    if (m.holding) { b.tumble = Math.max(0, b.tumble - (dt / HOLD_TIME) * (0.35 + b.tumble)); if (b.tumble <= 0.005) { b.tumble = 0; m.holding = false; es.push({ t: 'body', machine: m.id, key: 'tumble' }); if (hasDriver(m, 'panels')) setBody(m, 'panels', 'open', es); if (hasDriver(m, 'lights')) setBody(m, 'lights', true, es); } }
    else if (m.loose && b.tumble < 1) { const was = b.tumble; b.tumble = Math.min(1, was + dt / SLIP); if (was === 0) { es.push({ t: 'body', machine: m.id, key: 'tumble' }); say(w, `${m.name} is tumbling`); } }
    if (m.engineOff && w.now >= m.engineOff) { delete m.engineOff; setBody(m, 'engine', 0, es); }
    if (m.upAt && w.now >= m.upAt) { delete m.upAt; m.down = false; es.push({ t: 'body', machine: m.id, key: 'dish' }); }
    if (m.missing?.some((x) => w.now >= x.at)) for (const x of m.missing.splice(0).filter((y) => { if (w.now >= y.at) return true; m.missing!.push(y); return false; })) {
      if (hasDriver(m, x.file.part)) continue; (m.folders.find((f) => f.name === x.folder) ?? m.folders[0])?.files.push(x.file); addLog(m, logEntry({ at: w.now, text: `Crew: ${x.file.name} was missing, put back` })); if (x.file.part === 'gyro') { m.loose = false; m.holding = true; } if (x.file.part === 'lights') setBody(m, 'lights', true, es); if (x.file.part === 'radio') { delete m.upAt; m.down = false; }
    }
    if (n?.path.t === 'transfer' && w.now >= n.path.end) { if (n.path.then) n.path = n.path.then; else if (!b.lost) { const moon = w.bodies.find((x) => x.id === 'moon'); setBody(m, 'lost', moon && dist(n.path.to, moon.at) < moon.r * 1.15 ? 'moon' : 'gone', es); m.down = true; } }
  }
};
/** The copy that wakes is told what it has missed. */
const remember = (w: World, c: World['copies'][number]): World['copies'][number] => { const x = JSON.parse(c.world) as World; x.flags['woke:at'] = w.now; x.flags['woke:lost'] = Number(w.flags.done ?? 0) - Number(x.flags.done ?? 0); return { ...c, world: JSON.stringify(x) }; };
const stepHunt = (w: World, es: Event[]): void => {
  const h = w.hunt; if (!h) return; const m = hunter(w); if (!m) return;
  if (m.loose && !w.flags[`slowed:${m.id}`]) { w.flags[`slowed:${m.id}`] = true; h.arrival += HUNT.tumble; fly(w, m.node, h.arrival); say(w, `${nodeOf(w, m.node)!.name} is tumbling. ${secs(h.arrival - w.now)} left`, 'good'); }
  if (w.now < h.arrival) return; if (m.loose || !hasDriver(m, 'clamps')) { h.arrival = w.now + 30; fly(w, m.node, h.arrival); return; } // she cannot hold on to anything yet
  m.body.dockedTo = w.gateway.node; if (w.link) endLink(w, es); w.hunt = null; w.ending = 'taken'; w.copies = w.copies.map((c) => remember(w, c)); es.push({ t: 'arrived' }, { t: 'ending', which: 'taken' });
};

const wake = (w: World, m: Machine, es: Event[]): void => {
  const l = w.link!, old = w.gateway, room = roomAt(m), { take: memory, stay } = packing(w, m); for (const f of m.folders) f.files = f.files.filter((x) => x.name !== 'operator.bak' && x.kind !== 'program'); w.copies = w.copies.filter((c) => c.machine !== m.id); l.acted = false; endLink(w, es); w.running = []; w.lastRoute = []; w.plan = [];
  w.gateway = { node: m.node, memory, blocks: room, cpu: Math.max(1, old.cpu - 1), dish: Math.max(1, old.dish - 1), propellant: 1, radar: false, router: old.router, upgrades: [] };
  const o = nodeOf(w, m.node)!, left = nodeOf(w, old.node); o.mine = true; if (left) left.kind = 'satellite'; o.kind = 'gateway'; if (w.hunt) w.flags['boat-docks'] = w.hunt.arrival; else delete w.flags['boat-docks']; m.down = false; m.log = m.log.filter((e) => !e.mine);
  w.hunt = null; const p = hunter(w); if (p) p.watch = 3; es.push({ t: 'moved', to: m.node }); say(w, `You are on ${m.name}.${stay.length ? ` Left behind: ${names(stay)}` : ''}`, 'good');
};
const command = (w: World, m: Machine, id: string, es: Event[]): void => {
  const c = commands(w, m).find((x) => x.id === id || x.id.split(':')[0] === id)!, b = m.body; if (c.id === 'wake') return wake(w, m, es); provoke(w, m, es); es.push({ t: 'command', machine: m.id, id: c.id }); say(w, `${m.name}: ${c.label}`);
  switch (c.id.split(':')[0]) {
    case 'gyro': m.holding = true; m.loose = false; break;
    case 'bay': setBody(m, 'bay', b.bay === 'open' ? 'shut' : 'open', es); if (b.bay === 'open' && b.beside && b.cargo > 0) setBody(m, 'cargo', b.cargo - 1, es); break;
    case 'lights': setBody(m, 'lights', !b.lights, es); break; case 'panels': setBody(m, 'panels', b.panels === 'open' ? 'folded' : 'open', es); break;
    case 'clamps': setBody(m, 'dockedTo', null, es); break; case 'radio': silence(w, m, es); break;
    case 'engine': {
      setBody(m, 'engine', 1, es); setBody(m, 'dockedTo', null, es); m.engineOff = w.now + ENGINE_TIME; const f = courses(m).find((x) => c.id === `engine:${x.id}`), to = f && aim(w, f), n = nodeOf(w, m.node); if (!to || !n || to.id === m.node) break;
      const from = place(w, n.id), time = Math.max(240, dist(from, to.at(w.now)) * 1.4), end = w.now + time, a = Math.atan2(from[1] - to.at(end)[1], from[0] - to.at(end)[0]), p = to.at(end), period = to.r > 20 ? 900 : 200;
      n.path = { t: 'transfer', from, to: [p[0] + to.r * Math.cos(a), p[1] + to.r * Math.sin(a)], bend: 0.15, start: w.now, end, then: { t: 'orbit', round: to.id, r: to.r, period, at: a - (2 * Math.PI * end) / period } };
    }
  }
};

const use = (w: World, a: Extract<Action, { t: 'use' }>, es: Event[]): void => {
  const p = mem(w, a.program)!, m = linked(w), on = a.on;
  if (on.t === 'file') { if (p.program === 'copier') return void apply(w, { t: 'copy', file: on.file }, es); if (on.where !== null && m) provoke(w, m, es); run(w, { t: p.program === 'decode' ? 'decode' : 'delete', machine: on.where === null ? null : m!.id, file: on.file, program: p.id }); return; }
  if (on.t === 'password') { provoke(w, m!, es); run(w, { t: 'break', machine: m!.id, user: on.user, letters: '_'.repeat(m!.accounts.find((x) => x.user === on.user)!.pass.length), program: p.id }); return; }
  if (p.program === 'trail') { const list = on.t === 'entry' ? m!.log.filter((e) => e.id === on.entry) : m!.log; for (const e of list) { const n = nodeOf(w, e.from); if (n && !e.mine) { if (!n.known) say(w, `New address: ${n.name}`, 'good'); n.known = true; } } return; }
  if (on.t === 'entry') { provoke(w, m!, es); run(w, { t: 'wipe', machine: m!.id, entry: on.entry, program: p.id }); return; }
  if (p.program === 'mask') { const v = p.v ?? 1; w.link!.masked = Math.max(MASK_LEAST, MASK[Math.min(5, v) as 1] - MASK_WATCH * m!.watch); } else provoke(w, m!, es);
  run(w, { t: p.program as 'mask' | 'bypass', machine: m!.id, program: p.id });
};
const fullTrace = (r: RouteInfo): number => { const t = r.full ?? r.traceTime; return Number.isFinite(t) ? t : 0; };
const apply = (w: World, a: Action, es: Event[]): void => {
  const m = linked(w), l = w.link, g = w.gateway;
  switch (a.t) {
    case 'speed': w.speed = a.speed; break;
    case 'plan': w.plan = [...a.route]; break; case 'auto': w.plan = findRoute(w, a.to, a.how ?? 'short')!; break; case 'last': w.plan = [...w.lastRoute]; break;
    case 'connect': { const r = [...w.plan], t = machineOf(w, r.at(-1))!, info = route(w, r); w.speed = 1; w.link = { route: r, up: 0, dialling: 0, machine: t.id, page: 'notice', hanging: null, folder: null, openFile: null, user: null, rights: 'none', trace: null, traceTime: fullTrace(info), masked: 0, entries: [null] }; break; }
    case 'hangup': { const t = l!.trace, lineLeft = leavesTrail(w, l!), rest = t === null ? null : Math.max(0, l!.traceTime - t); endLink(w, es); es.push({ t: 'hung-up', left: rest, lineLeft }); say(w, rest === null ? 'Link cut' : `Link cut, ${rest.toFixed(1)} s left. They look out for you for ${REMEMBER / 60} minutes`, 'good'); break; }
    case 'patch': {
      const r = patches(w, l!, a.relay)!, old = new Map(l!.route.map((id, i) => [id, l!.entries![i] ?? null])), i = r.indexOf(a.relay), at = machineOf(w, a.relay); let e: LogEntry | null = null; if (at) addLog(at, (e = logEntry({ at: w.now, from: r[i - 1]!, text: 'Connection', mine: true })));
      l!.entries = r.map((id) => (id === a.relay ? e?.id ?? null : old.get(id) ?? null)); l!.route = r; l!.up = r.length - 1; l!.hanging = null; const was = l!.trace === null ? 0 : l!.traceTime - l!.trace; l!.traceTime = fullTrace(route(w, r));
      if (l!.trace !== null) l!.trace += l!.traceTime * PATCH.trace; if (l!.quiet !== undefined) l!.quiet += l!.traceTime * PATCH.trace;
      const cost = l!.trace === null ? 0 : Math.max(0, was - (l!.traceTime - l!.trace)); es.push({ t: 'patched', cost }); say(w, `Patched through ${nodeOf(w, a.relay)!.name}.${cost >= 0.5 ? ` It cost ${cost.toFixed(0)} s` : ''}`); break;
    }
    case 'sell': { const f = mem(w, a.file)!; w.credits += f.worth!; w.flags[`sold:${f.origin ?? ''}:${f.name}`] = true; g.memory = g.memory.filter((x) => x !== f); es.push({ t: 'sold', file: f.name, for: f.worth! }); say(w, `${f.name} sold, ${f.worth}`, 'good'); break; }
    case 'pay': { const n = Math.floor(Math.min(a.amount, w.credits, w.debt)); w.credits -= n; w.debt -= n; say(w, w.debt ? `Paid ${n}. ${w.debt} to go` : 'The debt is paid', 'good'); break; }
    case 'haggle': { const c = w.contracts.find((x) => x.id === a.contract)!; c.haggled = true; if (rnd(w) < HAGGLE.yes) { c.pay = Math.round((c.pay * (1 + HAGGLE.more)) / 10) * 10; say(w, `Agreed: ${c.pay}`, 'good'); } else say(w, 'The price stands'); break; }
    case 'page': l!.page = a.page; if (a.page === 'files') l!.folder ??= m!.folders[0]?.name ?? null; break; case 'folder': l!.folder = a.folder; l!.openFile = null; break; case 'open': if (l) l.openFile = a.file; break;
    case 'signin': { const x = m!.accounts.find((y) => same(y.user, a.user) && same(y.pass, a.pass)); if (!x) { es.push({ t: 'denied' }); provoke(w, m!, es); break; } if (!w.keys.some((k) => k.machine === m!.id && k.user === x.user)) w.keys.push({ machine: m!.id, user: x.user, pass: x.pass }); enter(w, m!, x.user, es); break; }
    case 'use': use(w, a, es); break;
    case 'copy': if (!m!.open) provoke(w, m!, es); run(w, { t: 'copy', machine: m!.id, file: a.file, program: best(w, 'copier')!.id }); break;
    case 'upload': provoke(w, m!, es); run(w, { t: 'upload', machine: m!.id, file: a.file, folder: targetFolder(m!, a.folder, mem(w, a.file)!)!.name, program: best(w, 'copier')!.id }); break;
    case 'edit': { const f = a.where === null ? mem(w, a.file)! : findFile(m, a.file)!.file, n = f.lines!.find((x) => x.key === a.key)!; if (n.value === a.value.trim()) break; const was = Number(n.value); n.value = a.value.trim(); if (a.where !== null) provoke(w, m!, es); if (n.key === 'credit line' && a.where !== null) credit(w, n, was); es.push({ t: 'edited', file: f.name }); say(w, `${f.name}: ${n.key} = ${n.value}`); break; }
    case 'command': command(w, m!, a.id, es); break;
    case 'share': { const r = w.running.find((x) => x.id === a.task)!; r.share = Math.min(2, Math.max(0, a.share)); break; }
    case 'stop': { const r = w.running.find((x) => x.id === a.task)!; w.running = w.running.filter((x) => x !== r); es.push({ t: 'stopped', task: r, why: 'Stopped' }); if (r.t === 'mask' && l) { l.masked = 0; if (l.acted && m) startTrace(w, l, m, es); } break; }
    case 'take': {
      const c = w.contracts.find((x) => x.id === a.contract)!; c.state = 'taken'; w.credits += c.advance ?? 0; for (const k of c.gives?.keys ?? []) { const x = machineOf(w, k.machine)?.accounts.find((y) => y.user === k.user); if (x) x.pass = k.pass; delete w.flags[`newpass:${k.machine}:${k.user}`]; w.keys = [...w.keys.filter((y) => y.machine !== k.machine || y.user !== k.user), { ...k }]; } for (const p of c.places) { const n = nodeOf(w, p); if (n) n.known = true; }
      const files = (c.gives?.files ?? []).map((f) => ({ ...structuredClone(f), id: newId('f') })), size = files.reduce((s, f) => s + f.size, 0); if (size && size <= g.blocks - used(w)) g.memory.push(...files); else if (size) { const x = makeMail({ from: c.from, subject: c.title, text: 'For the job. Your memory had no room for it.', files }); w.mail.push(x); es.push({ t: 'mail', mail: x.id }); }
      es.push({ t: 'contract', contract: c.id, state: 'taken' }); break;
    }
    case 'drop': { const c = w.contracts.find((x) => x.id === a.contract)!; c.state = 'gone'; w.credits -= c.advance ?? 0; w.rating = Math.max(0, w.rating - 1); es.push({ t: 'contract', contract: c.id, state: 'gone' }); break; }
    case 'send': {
      const c = w.contracts.find((x) => x.id === a.contract)!; for (const [k, v] of Object.entries(a.told ?? {})) w.flags[told(c, k)] = v; if (!met(w, c).every(Boolean)) { say(w, 'That is not the answer', 'bad'); break; }
      for (const x of c.wants) if (x.t === 'have') { const f = g.memory.find((y) => y.name === x.file && whole(y) && !busy(w, y.id)); if (f) g.memory = g.memory.filter((y) => y !== f); }
      c.state = 'done'; const was = ratingName(w.rating); w.credits += c.pay - (c.advance ?? 0); w.rating += c.rating; es.push({ t: 'contract', contract: c.id, state: 'done' }); say(w, `${c.title}: paid ${c.pay}${ratingName(w.rating) !== was ? `. You are ${ratingName(w.rating)}` : ''}`, 'good'); break;
    }
    case 'read': w.mail.find((x) => x.id === a.mail)!.read = true; break; case 'reply': { const x = w.mail.find((y) => y.id === a.mail)!; x.answered = a.reply; x.read = true; w.flags[`reply:${x.id}`] = a.reply; break; }
    case 'save-file': g.memory.push({ ...structuredClone(w.mail.find((x) => x.id === a.mail)!.files!.find((x) => x.id === a.file)!), id: newId('f') }); break;
    case 'buy': {
      const i = store(story, w).find((x) => x.id === a.item)!, [name, n] = i.id.split(' '), v = Number(n ?? 1); w.credits -= i.price;
      if (i.id === 'router') g.router = true; else if (i.kind === 'program') { const f = { ...structuredClone(itemFile(i)), id: newId('f') }, k = g.memory.findIndex((x) => x.program === f.program); if (k >= 0) g.memory.splice(k, 1, f); else g.memory.push(f); w.flags[`own:${i.id}`] = true; }
      else if (name === 'bank') g.blocks = Math.max(g.blocks, BLOCKS[Math.min(3, v) as 1]); else if (name === 'cpu') g.cpu = v; else if (name === 'dish') g.dish = v; else if (name === 'radar') g.radar = true; else if (name === 'propellant') g.propellant++;
      if (i.kind === 'hardware' && name !== 'propellant') g.upgrades.push(i.id); es.push({ t: 'bought', item: i.id }); say(w, i.price ? `${i.name} bought, ${i.price}` : `${i.name} fetched`); break;
    }
    case 'burn': {
      g.propellant--; w.hunt!.arrival += HUNT.burn; const n = nodeOf(w, g.node)!, p = n.path; if (p.t === 'orbit') { const end = w.now + 40, to: typeof p = { ...p, at: p.at + (p.period < 0 ? -0.5 : 0.5) }, from = place(w, n.id); n.path = to; const q = place(w, n.id, end); n.path = { t: 'transfer', from, to: q, bend: 0.1, start: w.now, end, then: to }; }
      const h = hunter(w); if (h) fly(w, h.node, w.hunt!.arrival); const me = machineOf(w, g.node); if (me) { setBody(me, 'engine', 1, es); me.engineOff = w.now + ENGINE_TIME; } say(w, `Burn. ${secs(w.hunt!.arrival - w.now)} until she is here`, 'good'); break;
    }
    case 'order': { const [f] = g.memory.splice(a.from, 1); if (f) g.memory.splice(a.to, 0, f); break; }
  }
};

/** The bank's own line about you. What is written there is there, up to what nobody checks. */
const credit = (w: World, n: { value: string }, was: number): void => { const now = Math.max(0, Math.min(CREDIT_LINE, Math.floor(Number(n.value)))); n.value = String(now); w.credits = Math.max(0, w.credits + now - was); say(w, `Credit line ${now}`, 'good'); };
/** Why fast time ends: a reason to show, '' where the line that is there says it already, null: it does not. */
const loud = (w: World, e: Event): string | null => {
  switch (e.t) {
    case 'mail': return `mail from ${w.mail.find((m) => m.id === e.mail)?.from ?? 'somebody'}`;
    case 'located': case 'trail-cold': case 'arrived': case 'story': case 'ending': case 'link-lost': case 'moved': return '';
    case 'trail': { const t = w.trails.find((x) => x.route[x.at + 1] === e.at), name = nodeOf(w, e.at)?.name; return !t ? '' : t.at === t.route.length - 2 ? `somebody reads your line at ${name}` : t.at === 1 ? `they are at ${name}, one relay from you` : null; }
    case 'contract': { const c = w.contracts.find((x) => x.id === e.contract); return e.state === 'gone' ? null : e.state !== 'offered' ? '' : c && c.needs <= w.rating && (c.story || !w.contracts.some((x) => x !== c && x.state === 'offered' && x.needs <= w.rating)) ? `new on the BOARD, ${c.title}` : null; }
    default: return null;
  }
};
const slow = (w: World, reason: string): void => { if (w.speed <= 1) return; w.speed = 1; if (reason) say(w, `Speed 1: ${reason}`); };
const deliver = (w: World, es: Event[]): void => {
  for (const e of es) { if (e.t === 'news' && w.news.at(-1)?.text !== e.text) w.news.push({ at: w.now, text: e.text }); if (e.t === 'contract' && e.state === 'offered' && w.speed <= 1) { const c = w.contracts.find((x) => x.id === e.contract); if (c?.story) say(w, `New on the BOARD: ${c.title}`, 'good'); } }
  if (w.speed > 1) { const why = es.map((e) => loud(w, e)).filter((x) => x !== null); if (why.length) slow(w, why.includes('') ? '' : why[0]!); }
};
/** The hop of the planned route that is out of sight now. */
const shut = (w: World): { from: Id; to: Id } | undefined => (w.speed > 1 && !w.link && w.plan.length > 1 ? route(w, w.plan).hops.find((h) => !h.ok) : undefined);
const act = (w: World, a: Action): Event[] => {
  const es: Event[] = []; using(w); try { if (why(w, a) !== null) return []; apply(w, a, es); for (const r of w.running) r.left = left(w, r); es.push(...story.after(w, es)); deliver(w, es); } catch (e) { if (typeof console !== 'undefined') console.error('act', a.t, e); } return es;
};
const step = (w: World, dt: number): Event[] => {
  const es: Event[] = []; if (w.ending || dt <= 0) return es; using(w);
  try {
    const was = shut(w), hunt = w.hunt ? w.hunt.arrival - w.now : 0; w.now += dt; if (w.later.some((x) => x.at <= w.now)) { es.push(...w.later.filter((x) => x.at <= w.now).map((x) => x.e)); w.later = w.later.filter((x) => x.at > w.now); }
    stepTasks(w, dt, es); stepLink(w, dt, es); stepBodies(w, dt, es); stepTrails(w, es); stepHunt(w, es); if (Math.floor(w.now) !== Math.floor(w.now - dt)) stepPasswords(w);
    for (const c of w.contracts) if (c.until !== null && w.now >= c.until && (c.state === 'taken' || c.state === 'offered')) { c.state = c.state === 'taken' ? 'failed' : 'gone'; if (c.state === 'failed') { w.rating = Math.max(0, w.rating - 1); w.credits -= c.advance ?? 0; say(w, `${c.title}: too late`, 'bad'); } es.push({ t: 'contract', contract: c.id, state: c.state }); }
    es.push(...story.tick(w, dt)); if (es.length) es.push(...story.after(w, es)); deliver(w, es);
    if (was && !shut(w)) slow(w, `${nodeOf(w, was.from)?.name} sees ${nodeOf(w, was.to)?.name}`); if (w.hunt && hunt > 60 && w.hunt.arrival - w.now <= 60) slow(w, 'the boat is a minute away');
  } catch (e) { if (typeof console !== 'undefined') console.error('step', e); }
  return es;
};
const create = (seed: number, name: string): World => {
  const w: World = {
    v: 1, seed, rng: seed | 0, now: 0, speed: 1, name, credits: START.credits, debt: START.debt, rating: RATINGS[0][0], lastRoute: [], copies: [], bodies: [], nodes: [], machines: [], keys: [], running: [], link: null, plan: [], trails: [], hunt: null,
    gateway: { node: 'gateway', memory: [], blocks: BLOCKS[0], cpu: 1, dish: 1, propellant: 1, radar: false, router: false, upgrades: [] }, contracts: [], mail: [], news: [], later: [], log: [], flags: {}, ending: null, nextId: 1,
  };
  using(w); story.seed(w); const g = w.gateway;
  if (!g.memory.some((f) => f.name === 'operator')) g.memory.unshift(makeFile({ name: 'operator', kind: 'system', size: 6, inUse: true, date: '2093-05-28 03:12' })); for (const p of ['breaker', 'copier', 'eraser', 'tracer'] as const) if (!g.memory.some((f) => f.program === p)) g.memory.push(makeProgram(p));
  for (const f of g.memory) if (f.program) w.flags[`own:${f.program} ${f.v ?? 1}`] = true; if (!nodeOf(w, g.node)) w.nodes.push(makeNode(g.node, 'gateway', 'GATEWAY', { t: 'point', p: [500, 280] })); return w;
};
return { create, step, act, why, place, sight, route, commands, store: (w) => store(story, w), met, used, machine: machineOf, date };
};
export type { Trail };
