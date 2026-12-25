import type { NodeKind } from '../../sim/encounters';
import { HULLS } from '../../sim/files';
import type { MapNode } from '../../sim/run';
import { isShip, isWhite } from '../../sim/step';
import type { Body, State } from '../../sim/types';
import { icon } from '../icons';
import { tileClass } from './fleet';
import { hullSvg } from './hulls';
import { el, peopleTag, svg, win } from './kit';

/** What the weather of a system looks like as a badge. */
export const KIND_BADGE: Record<NodeKind, { label: string; glyph: string } | null> = {
  fight: null,
  swarm: { label: 'SWARM', glyph: '<path d="M4 5l4 2-4 2zM10 2l4 2-4 2zM11 9l4 2-4 2zM5 12l4 2-4 2z" fill="currentColor"/>' },
  low: { label: 'LOW ORBIT', glyph: '<path d="M1 13c4-3 10-3 14 0M8 1v7M5 5.500l3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.8"/>' },
  flare: { label: 'FLARE', glyph: '<circle cx="8" cy="8" r="3.2" fill="currentColor"/><path d="M8 0v3M8 13v3M0 8h3M13 8h3M2.3 2.300l2 2M11.7 11.700l2 2M13.7 2.300l-2 2M4.3 11.700l-2 2" stroke="currentColor" stroke-width="1.6"/>' },
  derelict: { label: 'DERELICT', glyph: '<path d="M1 9l6-4 1 3 2-4 5 5-3 4-3-3-2 4z" fill="currentColor"/>' },
  boss: { label: 'BOSS', glyph: '<path d="M2 13V5l3 3 3-6 3 6 3-3v8z" fill="currentColor"/>' },
  entry: { label: 'NO SIGNAL', glyph: '<path d="M8 14V8M4 10a5 5 0 0 1 0-6M12 10a5 5 0 0 0 0-6M1 1l14 14" fill="none" stroke="currentColor" stroke-width="1.6"/>' },
};
export function badge(kind: NodeKind): HTMLElement | null {
  const b = KIND_BADGE[kind];
  return b && el('span', `badge badge-${kind}`, svg(`<svg viewBox="0 0 16 16" aria-hidden="true">${b.glyph}</svg>`), b.label);
}

/** Identical ships share a line: seven drones are one line with "x7". */
function grouped(bodies: Body[]): { body: Body; n: number }[] {
  const out = new Map<string, { body: Body; n: number }>();
  for (const b of bodies) {
    const key = `${b.name}/${b.files.map((f) => f.kind).join()}`;
    const g = out.get(key);
    if (g) g.n++; else out.set(key, { body: b, n: 1 });
  }
  return [...out.values()];
}

function line(body: Body, n: number): HTMLElement {
  const white = isWhite(body);
  const files = el('span', 'mf-files', ...body.files.map((f) => svg(icon(f.kind), `chip chip-${tileClass(f.kind)}`)));
  return el('div', `mf-line${white ? ' white' : ''}`,
    svg(hullSvg(body.hull, white ? 'rival' : 'neutral', 'left'), 'mf-hull'),
    el('span', 'mf-name', body.name, ...(n > 1 ? [el('em', '', `x${n}`)] : [])),
    files,
    ...(body.crew > 0 ? [peopleTag(body.crew)] : []));
}

/** The real board, read off before you go: who is there, what they carry, who is aboard. Null while it is still loading. */
export function manifest(node: MapNode, state: State | null, behind: boolean): HTMLElement {
  const w = win(node.name, 'manifest');
  const kind = badge(node.spec.kind);
  if (kind) w.bar.append(kind);
  if (behind) w.bar.append(el('span', 'badge badge-2', '2.0'));
  if (!state) {
    w.body.append(el('div', 'mf-scan'));
    return w.root;
  }
  // Your own convoy travels with you: it is not news.
  const there = state.bodies.filter((b) => b.id !== state.youBody && !b.freed);
  const hulls = there.filter((b) => isWhite(b) || isShip(b) || b.hull === 'drone');
  hulls.sort((a, b) => Number(isWhite(b)) - Number(isWhite(a)) || HULLS[b.hull].slots - HULLS[a.hull].slots);
  for (const g of grouped(hulls)) w.body.append(line(g.body, g.n));
  const cover = grouped(there.filter((b) => !hulls.includes(b)));
  if (cover.length) {
    w.body.append(el('div', 'mf-cover', ...cover.map((g) => el('span', '',
      svg(hullSvg(g.body.hull, 'neutral'), 'mf-rock'), ...g.body.files.map((f) => svg(icon(f.kind), `chip chip-${tileClass(f.kind)}`)),
      ...(g.n > 1 ? [el('em', '', `x${g.n}`)] : [])))));
  }
  const crew = there.reduce((n, b) => n + b.crew, 0);
  if (crew > 0) w.bar.append(peopleTag(crew));
  return w.root;
}

/** A system too far away to read. */
export function farLabel(node: MapNode): HTMLElement {
  const w = win(node.name, 'manifest far');
  const kind = badge(node.spec.kind);
  if (kind) w.bar.append(kind);
  return w.root;
}
