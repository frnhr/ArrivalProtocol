import { knownFolder } from '../../sim';
import type { Action, FolderRef, State } from '../../sim/types';
import { crew, folderFiles, folderName, has, near, short, unit } from './read';

export type Command = { action: Action } | { list: string } | { error: string };

const slug = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Every folder that can be named on the line: people, rooms seen, suits in reach, the cage. */
export function folderNames(s: State, who: string | null): { name: string; ref: FolderRef }[] {
  const me = unit(s, who);
  const out: { name: string; ref: FolderRef }[] = crew(s).map((u) => ({ name: slug(short(u.name)), ref: { unit: u.id } }));
  if (me) for (const n of near(s, me)) if (!('cage' in n.ref)) out.push({ name: slug(folderName(s, n.ref)), ref: n.ref });
  for (const r of s.deck.rooms) if (!out.some((x) => 'room' in x.ref && x.ref.room === r.id)) out.push({ name: slug(r.name), ref: { room: r.id } });
  out.push({ name: 'cage', ref: { cage: true } });
  return out;
}

/** "motor" is the first motor in your own folder, then in what you can reach; "okafor/motor" names the folder too. */
export function fileNames(s: State, who: string | null): { name: string; id: number }[] {
  const me = unit(s, who);
  const out: { name: string; id: number }[] = [];
  const add = (ref: FolderRef, bare: boolean) => {
    const f = folderFiles(s, ref);
    const files = 'unit' in ref && unit(s, ref.unit)?.kind === 'standing' ? f?.files.slice(0, has(f.files, 'guest') && f.files[0]?.kind !== 'guest' ? 1 : undefined) : f?.files;
    for (const x of files ?? []) {
      if (bare && !out.some((o) => o.name === x.kind)) out.push({ name: x.kind, id: x.id });
      const full = `${slug(folderName(s, ref))}/${x.kind}`;
      if (!out.some((o) => o.name === full)) out.push({ name: full, id: x.id });
    }
  };
  if (me) {
    add({ unit: me.id }, true);
    for (const n of near(s, me)) add(n.ref, true);
  }
  for (const u of crew(s)) if (u !== me) add({ unit: u.id }, false);
  return out;
}

const VERBS = ['mv', 'ls', 'lamp', 'end'] as const;

export function complete(s: State, who: string | null, line: string): string[] {
  const words = line.replace(/^\s+/, '').split(/\s+/);
  const last = (words[words.length - 1] ?? '').toLowerCase();
  const from = (list: string[]) => [...new Set(list)].filter((x) => x.startsWith(last) && x !== last).slice(0, 7);
  if (words.length === 1) return from([...VERBS]);
  if (words[0] === 'mv' && words.length === 2) return from(fileNames(s, who).map((f) => f.name));
  if (words[0] === 'mv' && words.length === 3) return from(folderNames(s, who).map((f) => f.name));
  if (words[0] === 'ls' && words.length === 2) return from(folderNames(s, who).map((f) => f.name));
  if (words[0] === 'lamp' && words.length === 2) return from(['on', 'off']);
  return [];
}

export function parse(s: State, who: string | null, line: string): Command {
  const [verb, a, b] = line.trim().toLowerCase().split(/\s+/);
  const me = unit(s, who);
  if (!verb) return { error: 'mv <file> <folder>, ls [folder], lamp [on|off], end' };
  if (verb === 'end') return { action: { t: 'end' } };
  if (!me) return { error: 'Nobody is selected.' };
  if (verb === 'lamp') return { action: { t: 'lamp', who: me.id, on: a ? a === 'on' : !me.lamp } };
  const folder = (name: string) => folderNames(s, who).find((f) => f.name === name) ?? folderNames(s, who).find((f) => f.name.startsWith(name));
  if (verb === 'ls') {
    const refs = a ? [folder(a)?.ref] : [{ unit: me.id }, ...near(s, me).map((n) => n.ref)];
    if (!refs[0]) return { error: `No folder ${a}.` };
    return {
      list: refs.flatMap((r) => {
        if (!r) return [];
        const f = folderFiles(s, r);
        return [`${slug(folderName(s, r))}: ${!knownFolder(s, r) ? 'not seen' : f?.files.length ? f.files.map((x) => x.kind).join(' ') : 'empty'}`];
      }).join('   '),
    };
  }
  if (verb === 'mv') {
    if (!a || !b) return { error: 'mv <file> <folder>' };
    const file = fileNames(s, who).find((f) => f.name === a);
    if (!file) return { error: `No file ${a} in reach.` };
    const to = folder(b);
    if (!to) return { error: `No folder ${b}.` };
    return { action: { t: 'file', who: me.id, file: file.id, to: to.ref } };
  }
  return { error: `${verb} is not a command. mv, ls, lamp, end.` };
}
