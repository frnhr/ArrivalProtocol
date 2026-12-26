import { FILES } from '../../sim/files';
import { bodyById } from '../../sim/step';
import type { Body, State } from '../../sim/types';

// The sim numbers twins when they spawn and they keep it, so a name is the same in the window title, in the terminal and in
// what you type: a path you typed never points at another ship because its twin died.

/** A body as the terminal writes it. */
export function bodySlug(b: Body): string {
  return b.hull === 'loose' ? 'space' : b.name.toLowerCase().replace(/\s+/g, '-');
}

/** "missile/bomb.sys": looks in every folder, and in the beam. */
export function filePath(s: State, file: number): string {
  for (const b of s.bodies) {
    const f = b.files.find((q) => q.id === file);
    if (f) return `${bodySlug(b)}/${FILES[f.kind].name}`;
  }
  const lifted = s.act?.lifted;
  if (lifted?.id === file) {
    const from = bodyById(s, s.act?.from ?? null);
    return `${from ? bodySlug(from) : 'space'}/${FILES[lifted.kind].name}`;
  }
  return '?';
}
