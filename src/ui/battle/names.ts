import { FILES } from '../../sim/files';
import { bodyById } from '../../sim/step';
import type { Body, State } from '../../sim/types';

// One name per body, the same in the window title, in the terminal and in what you type. Twins are numbered by age.

export function bodyTitle(s: State, b: Body): string {
  let twin = 1;
  for (const o of s.bodies) if (o.name === b.name && o.id < b.id) twin++;
  return twin === 1 ? b.name : `${b.name} ${twin}`;
}

export function bodySlug(s: State, b: Body): string {
  if (b.hull === 'loose') return 'space';
  return bodyTitle(s, b).toLowerCase().replace(/\s+/g, '-');
}

/** "missile/bomb.sys": looks in every folder, and in the beam. */
export function filePath(s: State, file: number): string {
  for (const b of s.bodies) {
    const f = b.files.find((q) => q.id === file);
    if (f) return `${bodySlug(s, b)}/${FILES[f.kind].name}`;
  }
  const lifted = s.act?.lifted;
  if (lifted?.id === file) {
    const from = bodyById(s, s.act?.from ?? null);
    return `${from ? bodySlug(s, from) : 'space'}/${FILES[lifted.kind].name}`;
  }
  return '?';
}
