import { FILES } from '../../sim/files';
import { bodyById, isWhite } from '../../sim/step';
import type { Action, Body, FileInst, State } from '../../sim/types';
import { bodySlug, filePath } from './names';

// The terminal's language. Everything the mouse can do has a command, and every action the mouse does is echoed as one.

const VERBS = ['mv', 'aim', 'fly', 'rm', 'sleep', 'jump'];
const VOID = new Set(['space', 'void', 'out', '/dev/null']);
const SELF = new Set(['me', 'you', 'home', 'self', '~', '.']);

/** An action the way a shell would say it. */
export function commandText(a: Action, s: State): string {
  const slug = (id: number): string => {
    const b = bodyById(s, id);
    return b ? bodySlug(s, b) : 'space';
  };
  switch (a.type) {
    case 'move': {
      const to = bodyById(s, a.to);
      // On a white ship a file always lands on top, so there is no slot to name.
      return `mv ${filePath(s, a.file)} ${slug(a.to)}/${to && !isWhite(to) && a.index > 0 ? a.index + 1 : ''}`;
    }
    case 'drop': return `mv ${filePath(s, a.file)} space/`;
    case 'aim': return `aim ${slug(a.body)} -> ${slug(a.target)}`;
    case 'fly': return `fly ${Math.round(a.x)} ${Math.round(a.z)}`;
    case 'rm': return `rm ${filePath(s, a.file)}`;
    case 'sleep': return `sleep.exe ${slug(a.body)}`;
    case 'wait': return `sleep ${a.beats}`;
    case 'jump': return 'jump';
  }
}

const squash = (text: string): string => text.toLowerCase().replace(/[\s_-]+/g, '');

/** Exact name first, then a beginning, then any part of it. */
function loose<T>(list: readonly T[], names: (item: T) => string[], typed: string): T | null {
  const want = squash(typed);
  if (!want) return null;
  const tests = [(n: string) => n === want, (n: string) => n.startsWith(want), (n: string) => n.includes(want)];
  for (const test of tests) {
    const hit = list.find((item) => names(item).some((n) => test(squash(n))));
    if (hit) return hit;
  }
  return null;
}

function findBody(s: State, typed: string): Body | null {
  const name = typed.replace(/\/+$/, '');
  if (SELF.has(name.toLowerCase())) return bodyById(s, s.youBody) ?? null;
  // What the window says comes first: VOODOO is a warden, but "warden" means the one called WARDEN.
  const named = s.bodies.filter((b) => b.hull !== 'loose');
  return loose(named, (b) => [bodySlug(s, b)], name) ?? loose(named, (b) => [b.hull], name);
}

/** By name, or by slot number: `lancer/2` is the second file from the top. */
const inFolder = (b: Body, typed: string): FileInst | null =>
  /^\d+$/.test(typed) ? b.files[Number(typed) - 1] ?? null : loose(b.files, (f) => [FILES[f.kind].name, f.kind], typed);

/** `lancer/gun`, or just `gun`: then yours, else the nearest one. */
function findPath(s: State, typed: string): { body: Body; file: FileInst } | null {
  const cut = typed.indexOf('/');
  if (cut >= 0) {
    const folder = typed.slice(0, cut), name = typed.slice(cut + 1);
    if (VOID.has(folder)) return nearest(s, name, s.bodies.filter((b) => b.hull === 'loose'));
    const body = findBody(s, folder);
    const file = body && inFolder(body, name);
    return body && file ? { body, file } : null;
  }
  return nearest(s, typed, s.bodies);
}

function nearest(s: State, name: string, among: readonly Body[]): { body: Body; file: FileInst } | null {
  const me = bodyById(s, s.youBody);
  if (!me) return null;
  const byDistance = among.slice().sort((p, q) => Math.hypot(p.x - me.x, p.z - me.z) - Math.hypot(q.x - me.x, q.z - me.z));
  for (const body of byDistance) {
    const file = inFolder(body, name);
    if (file) return { body, file };
  }
  return null;
}

function myTool(s: State, kind: 'rm' | 'sleep'): number | null {
  for (const b of s.bodies) {
    const exe = isWhite(b) ? undefined : b.files.find((f) => f.kind === kind);
    if (exe) return exe.id;
  }
  return null;
}

function parseMove(s: State, from: string, to: string): Action | null {
  const src = findPath(s, from);
  if (!src) return null;
  const cut = to.indexOf('/', 1);
  const folder = cut >= 0 ? to.slice(0, cut) : to, slot = cut >= 0 ? to.slice(cut + 1) : '';
  if (VOID.has(to) || VOID.has(folder)) {
    // Set it down beside the hull it came from, toward the middle of the field.
    const away = src.body.z > 0 ? -4 : 4;
    return { type: 'drop', file: src.file.id, x: src.body.x, z: src.body.z + away };
  }
  const target = findBody(s, folder);
  if (!target) return null;
  // The top, unless a slot or a file is named; you yourself go to the bottom, where it is safe.
  let index = src.file.kind === 'you' ? target.files.length : 0;
  if (/^\d+$/.test(slot)) index = Math.max(0, Number(slot) - 1);
  else if (slot) {
    const above = inFolder(target, slot);
    if (!above) return null;
    index = target.files.indexOf(above);
  }
  return { type: 'move', file: src.file.id, to: target.id, index };
}

/** What a typed line means, or null when it means nothing here. Whether it is allowed is the sim's business. */
export function parseCommand(text: string, s: State): Action | null {
  const [verb, ...args] = text.trim().replace(/->/g, ' ').split(/\s+/).filter(Boolean);
  const [a, b] = args;
  switch (verb?.toLowerCase()) {
    case 'mv': return a && b ? parseMove(s, a, b) : null;
    case 'aim': {
      const from = a ? findBody(s, a) : null, target = b ? findBody(s, b) : null;
      return from && target ? { type: 'aim', body: from.id, target: target.id } : null;
    }
    case 'fly': {
      if (a && b && !Number.isNaN(Number(a)) && !Number.isNaN(Number(b))) return { type: 'fly', x: Number(a), z: Number(b) };
      const to = a ? findBody(s, a) : null;
      return to ? { type: 'fly', x: to.x, z: to.z } : null;
    }
    case 'rm': case 'rm.exe': {
      const exe = myTool(s, 'rm'), victim = a ? findPath(s, a) : null;
      return exe !== null && victim ? { type: 'rm', exe, file: victim.file.id } : null;
    }
    case 'sleep': case 'sleep.exe': case 'wait': {
      if (!a || /^\d+$/.test(a)) return { type: 'wait', beats: Math.min(12, Math.max(1, Number(a ?? 1))) };
      const exe = myTool(s, 'sleep'), target = findBody(s, a);
      return exe !== null && target ? { type: 'sleep', exe, body: target.id } : null;
    }
    case 'jump': case 'exit': return { type: 'jump' };
    default: return null;
  }
}

/** Tab: the line with its last word completed, or the same line when nothing fits. */
export function completeCommand(text: string, s: State): string {
  const at = text.search(/\S*$/), head = text.slice(0, at), word = text.slice(at).toLowerCase();
  if (!head.trim()) {
    const verb = VERBS.find((v) => v.startsWith(word));
    return verb ? `${verb} ` : text;
  }
  const cut = word.indexOf('/');
  if (cut < 0) {
    const b = findBody(s, word || 'me');
    const verb = head.trim().split(/\s+/)[0];
    return b ? `${head}${bodySlug(s, b)}${verb === 'aim' || verb === 'fly' ? ' ' : '/'}` : text;
  }
  const body = findBody(s, word.slice(0, cut));
  const file = body && inFolder(body, word.slice(cut + 1));
  return body && file ? `${head}${bodySlug(s, body)}/${FILES[file.kind].name} ` : text;
}
