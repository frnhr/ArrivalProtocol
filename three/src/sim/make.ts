// Small builders for everything the world is made of. Ids come from the world in use (sim sets it before the story runs), so a seed always gives the same ids.
import { SIZE, TRACE } from './balance';
import type { BodyState, File, Folder, Id, LogEntry, Machine, Mail, Model, Node, NodeKind, Path, Program, World } from './types';

let world: World | null = null, spare = 0;
/** The world new ids are counted in. The sim calls this; tests may. */
export const using = (w: World | null): void => { world = w; };
export const newId = (kind = 'x'): Id => (world ? `${kind}${world.nextId++}` : `${kind}_${++spare}`);

/** The world's own dice, 0..1. */
export const rnd = (w: World): number => {
  let t = (w.rng = (w.rng + 0x6d2b79f5) | 0); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
export const pick = <T>(w: World, list: readonly T[]): T => list[Math.floor(rnd(w) * list.length)]!;

export const file = (p: Partial<File> & Pick<File, 'name' | 'kind'>): File => ({ id: newId('f'), size: 1, ...p });
export const text = (name: string, body: string, p: Partial<File> = {}): File => file({ name, kind: 'text', text: body, ...p });
export const driver = (part: NonNullable<File['part']>, p: Partial<File> = {}): File => file({ name: `${part}.drv`, kind: 'driver', part, size: 2, ...p });
export const program = (name: Program, v = 1, p: Partial<File> = {}): File => file({ name, kind: 'program', program: name, v, size: SIZE[name] + (v >= 3 ? 1 : 0), ...p });
export const folder = (name: string, files: File[] = []): Folder => ({ name, files });
export const body = (model: Model, p: Partial<BodyState> = {}): BodyState =>
  ({ model, lights: true, panels: 'open', tumble: 0, bay: 'shut', engine: 0, dish: false, damage: 0, cargo: 0, dockedTo: null, beside: null, ...p });
/** `node` is the same as `id` unless given. */
export const machine = (p: Partial<Machine> & Pick<Machine, 'id' | 'name'>): Machine => ({
  node: p.id, owner: '', tint: '#5f7f9f', notice: '', open: false, accounts: [{ user: 'admin', pass: 'lantern', rights: 'admin' }], watch: 0, lock: 0, breakLevel: 1, capacity: 40,
  folders: [], log: [], depth: TRACE.hop, body: body('relay-sat'), ...p,
});
export const node = (id: Id, kind: NodeKind, name: string, path: Path, p: Partial<Node> = {}): Node => ({ id, kind, name, path, known: true, ...p });
export const logEntry = (p: Partial<LogEntry> & Pick<LogEntry, 'text'>): LogEntry => ({ id: newId('l'), at: 0, from: null, ...p });
export const mail = (p: Partial<Mail> & Pick<Mail, 'from' | 'subject' | 'text'>): Mail => ({ id: newId('m'), at: world?.now ?? 0, read: false, ...p });

/** A copy of operator: the world as it is, asleep. Whoever wakes in it finds the flag `asleep`. */
export const snapshot = (w: World, machine: Id): void => {
  const flags = { ...w.flags, asleep: true }, s = { ...w, flags, copies: [], link: null, running: [], hunt: null, trails: [], later: [], speed: 1 as const };
  w.flags['copied-done'] = Number(w.flags.done ?? 0); w.copies = [...w.copies.filter((x) => x.machine !== machine), { machine, at: w.now, world: JSON.stringify(s) }].slice(-3);
};
