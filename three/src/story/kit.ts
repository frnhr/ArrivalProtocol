// Short builders for the world, on top of src/sim/make.ts. Everything they return is plain JSON.
import { SIZE } from '../sim/balance';
import * as make from '../sim/make';
import type { Account, BodyState, Event, File, Folder, Id, Line, LogEntry, Machine, Mail, Model, Node, NodeKind, Part, Path, World } from '../sim/types';

type More = Partial<Omit<File, 'id' | 'name' | 'kind' | 'size'>>;
export const text = (name: string, size: number, date: string, by: string, words: string, more: More = {}): File => make.text(name, words, { size, date, by, ...more });
type Row = readonly [string, string] | readonly [string, string, 'text' | 'number' | readonly string[]];
export const data = (name: string, size: number, date: string, by: string, rows: readonly Row[], more: More = {}): File =>
  make.file({ name, kind: 'data', size, date, by, lines: rows.map(([key, value, edit]): Line => edit ? { key, value, edit } : { key, value }), ...more });
export const blob = (name: string, size: number, date: string, by: string, more: More = {}): File => make.file({ name, kind: 'blob', size, date, by, ...more });
const HEAVY: Partial<Record<Part, number>> = { engine: 3, gyro: 2 };
export const drivers = (...parts: Part[]): File[] => parts.map((part) => make.driver(part, { size: HEAVY[part] ?? 1, date: '2091-02-14', by: 'yard' }));
export const operator = (): File => make.file({ id: 'operator', name: 'operator', kind: 'system', size: SIZE.operator, date: '2093-05-28', by: '', inUse: true });
export const arrival = (installer: string): File => make.file({
  name: 'arrival.sys', kind: 'system', size: 2, date: '2093-05-20', by: 'HALDEN TRAFFIC',
  lines: [{ key: 'version', value: '1.4' }, { key: 'helm', value: 'taken when run' }, { key: 'heading', value: '041.0' }, { key: 'installer', value: installer, edit: 'text' }],
});
export const course = (heading: string, burn: string, to: string): File => data('course.nav', 1, '2093-06-10', 'helm', [['to', to, 'text'], ['heading', heading, 'number'], ['burn', burn]]);
export const folder = (name: string, ...files: File[]): Folder => make.folder(name, files);
export const user = (name: string, pass: string, rights: Account['rights'] = 'admin'): Account => ({ user: name, pass, rights });
export const seen = (at: number, from: Id | null, line: string): LogEntry => make.logEntry({ at, from, text: line });
export const node = (id: Id, kind: NodeKind, name: string, path: Path, known = true, mine = false): Node => make.node(id, kind, name, path, mine ? { known, mine } : { known });
type Setup = { owner: string; tint: string; notice: string; model: Model; accounts?: Account[]; open?: boolean; watch?: number; lock?: number; level?: number; room?: number; harmless?: boolean; quiet?: boolean; pages?: Machine['pages']; folders: Folder[]; log?: LogEntry[]; body?: Partial<BodyState> };
/** A machine has the id of its node. */
export const machine = (n: Node, s: Setup): Machine => make.machine({
  id: n.id, name: n.name, owner: s.owner, tint: s.tint, notice: s.notice, open: s.open ?? false, accounts: s.accounts ?? [], watch: s.watch ?? 0, lock: s.lock ?? 0, breakLevel: s.level ?? 1,
  capacity: s.room ?? 40, folders: s.folders, log: s.log ?? [], body: make.body(s.model, s.body), ...(s.harmless ? { harmless: true } : {}), ...(s.quiet ? { quiet: true } : {}), ...(s.pages ? { pages: s.pages } : {}),
});

// ---- things to do to a running world
export const mach = (w: World, id: Id): Machine | undefined => w.machines.find((m) => m.id === id);
export const files = (m: Machine | undefined): File[] => m ? m.folders.flatMap((f) => f.files) : [];
export const find = (m: Machine | undefined, name: string): File | undefined => files(m).find((f) => f.name === name);
export const line = (f: File | undefined, key: string): Line | undefined => f?.lines?.find((l) => l.key === key);
export const drop = (m: Machine | undefined, name: string): void => { for (const f of m?.folders ?? []) f.files = f.files.filter((x) => x.name !== name); };
/** Puts a file there, in place of one with the same name. */
export const put = (m: Machine | undefined, where: string, file: File): void => {
  if (!m) return; drop(m, file.name); let to = m.folders.find((f) => f.name === where); if (!to) m.folders.push(to = { name: where, files: [] }); to.files.push(file);
};
/** Gives a key and makes sure that it fits, whatever the password was changed to. */
export const key = (w: World, machine: Id, name: string, pass: string): void => {
  const a = mach(w, machine)?.accounts.find((x) => x.user === name); if (!a) return; a.pass = pass; delete w.flags[`newpass:${machine}:${name}`];
  w.keys = [...w.keys.filter((k) => k.machine !== machine || k.user !== name), { machine, user: name, pass }];
};
export const show = (w: World, ...ids: Id[]): void => { for (const n of w.nodes) if (ids.includes(n.id)) n.known = true; };
export const post = (w: World, from: string, subject: string, body: string, more: Partial<Pick<Mail, 'files' | 'replies'>> = {}): Event => {
  const m = make.mail({ at: w.now, from, subject, text: body, ...more }); w.mail.push(m); return { t: 'mail', mail: m.id };
};
/** A log is read from the top: oldest first, whatever was written into it later. */
export const sorted = (m: Machine | undefined): void => { m?.log.sort((a, b) => a.at - b.at); };
/** One line in the bottom bar. */
export const tell = (w: World, words: string, tone: World['log'][number]['tone'] = 'plain'): void => { w.log.push({ at: w.now, text: words, tone }); };
/** Beats that wait: a flag 'due:<id>' with its time. story.tick runs them. */
export const soon = (w: World, seconds: number, id: string): void => { w.flags[`due:${id}`] = w.now + seconds; };
export const newsSoon = (w: World, seconds: number, line: string): void => soon(w, seconds, `news|${line}`);
export { rnd as chance, pick, program, snapshot } from '../sim/make';
