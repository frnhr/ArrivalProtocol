import type { Deck, MissionSetup, PropDef, Side, Tile } from '../sim/types';

const STEP: readonly Tile[] = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const id = (x: number, y: number): string => `${x},${y}`;
export const keyAt = (deck: Deck, x: number, y: number): string => deck.map[y]?.[x] ?? ' ';
export const roomAt = (deck: Deck, at: Tile): string | null => deck.rooms.find((r) => r.key === keyAt(deck, at[0], at[1]))?.id ?? null;

export function footprint(p: PropDef): Tile[] {
  const [w, h] = p.size ?? [1, 1], out: Tile[] = [];
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) out.push([p.at[0] + i, p.at[1] + j]);
  return out;
}

/** Tiles nobody can stand on. */
export function blocked(deck: Deck): Set<string> {
  return new Set(deck.props.filter((p) => p.blocks !== 'none').flatMap(footprint).map(([x, y]) => id(x, y)));
}

/** Steps from a tile to every tile that can be reached (straight steps, doors opened, `shut` rooms closed off). */
export function flood(deck: Deck, from: Tile, shut: readonly string[] = [], without: readonly string[] = []): Map<string, number> {
  const no = blocked(deck);
  const doors = new Set(deck.doors.filter((d) => !without.includes(d.id)).flatMap((d) => [`${id(...d.a)}|${id(...d.b)}`, `${id(...d.b)}|${id(...d.a)}`]));
  const seen = new Map([[id(...from), 0]]), queue: Tile[] = [from];
  for (let q = queue.shift(); q; q = queue.shift()) {
    for (const [dx, dy] of STEP) {
      const x = q[0] + dx, y = q[1] + dy, k = keyAt(deck, x, y);
      if (k === ' ' || no.has(id(x, y)) || seen.has(id(x, y))) continue;
      if (k !== keyAt(deck, q[0], q[1]) && (!doors.has(`${id(...q)}|${id(x, y)}`) || shut.includes(roomAt(deck, [x, y]) ?? ''))) continue;
      seen.set(id(x, y), seen.get(id(...q))! + 1);
      queue.push([x, y]);
    }
  }
  return seen;
}

/** Everything wrong with a deck, in words. An empty list is a good deck. */
export function checkDeck(deck: Deck): string[] {
  const bad: string[] = [], say = (s: string): void => { bad.push(`${deck.ship}: ${s}`); };
  const width = deck.map[0]?.length ?? 0;
  if (deck.map.some((r) => r.length !== width)) say('rows differ in length');
  if (width > 34 || deck.map.length > 14) say(`too large: ${width} x ${deck.map.length}`);
  const keys = new Set(deck.map.join('').replaceAll(' ', ''));
  for (const k of keys) if (!deck.rooms.some((r) => r.key === k)) say(`letter ${k} has no room`);
  for (const r of deck.rooms) if (!keys.has(r.key)) say(`room ${r.id} is not on the map`);
  const no = blocked(deck);
  for (const p of deck.props) {
    const home = keyAt(deck, ...p.at);
    if (footprint(p).some(([x, y]) => keyAt(deck, x, y) !== home) || home === ' ') say(`${p.kind} at ${p.at} leaves its room`);
  }
  const taken = deck.props.flatMap(footprint).map(([x, y]) => id(x, y));
  if (new Set(taken).size !== taken.length) say('two props share a tile');
  for (const d of deck.doors) {
    if (Math.abs(d.a[0] - d.b[0]) + Math.abs(d.a[1] - d.b[1]) !== 1) say(`door ${d.id} is not on an edge`);
    if (keyAt(deck, ...d.a) === keyAt(deck, ...d.b) || [d.a, d.b].some((t) => keyAt(deck, ...t) === ' ')) say(`door ${d.id} is not in a wall`);
    if ([d.a, d.b].some((t) => no.has(id(...t)))) say(`door ${d.id} is blocked`);
  }
  for (const w of deck.windows) {
    const [dx, dy] = STEP[w.side as Side]!;
    if (keyAt(deck, ...w.at) === ' ' || keyAt(deck, w.at[0] + dx, w.at[1] + dy) !== ' ') say(`window at ${w.at} is not in the hull`);
  }
  const start = deck.doors[0]!.a, reach = flood(deck, start);
  deck.map.forEach((row, y) => [...row].forEach((k, x) => {
    if (k !== ' ' && !no.has(id(x, y)) && !reach.has(id(x, y))) say(`tile ${x},${y} in ${roomAt(deck, [x, y])} cannot be reached`);
  }));
  if (![deck.helm, ...STEP.map(([dx, dy]): Tile => [deck.helm[0] + dx, deck.helm[1] + dy])].some((t) => reach.has(id(...t)))) say('the helm cannot be reached');
  return bad;
}

/** No single door is on every way to the helm, the airlock's own aside. False on a deck with one route. */
export function twoRoutes(deck: Deck): boolean {
  const start = deck.doors[0]!.a, near = STEP.map(([dx, dy]) => id(deck.helm[0] + dx, deck.helm[1] + dy));
  const own = deck.doors.filter((d) => [d.a, d.b].some((t) => roomAt(deck, t) === 'airlock'));
  return deck.doors.every((d) => {
    if (own.length === 1 && own[0] === d) return true;
    const r = flood(deck, start, [], [d.id]); return near.some((n) => r.has(n)); });
}

export function checkSetup(m: MissionSetup): string[] {
  const bad = checkDeck(m.deck), say = (s: string): void => { bad.push(`${m.deck.ship} seed ${m.seed}: ${s}`); };
  const no = blocked(m.deck), used = new Set<string>(), ids = new Set<string>();
  for (const u of [...m.team, ...m.units]) {
    if (keyAt(m.deck, ...u.at) === ' ' || no.has(id(...u.at))) say(`${u.name} stands on nothing at ${u.at}`);
    if (used.has(id(...u.at))) say(`two people at ${u.at}`);
    if (m.deck.doors.some((d) => m.units.includes(u as never) && [d.a, d.b].some((t) => id(...t) === id(...u.at)))) say(`${u.name} stands in a door`);
    if (ids.has(u.id)) say(`id ${u.id} twice`);
    if (u.files.length > 5) say(`${u.name} carries ${u.files.length} files`);
    used.add(id(...u.at)); ids.add(u.id);
  }
  for (const t of m.team) if (roomAt(m.deck, t.at) !== 'airlock') say(`${t.name} does not start in the airlock`);
  for (const u of m.units) if ((u.kind === 'standing') !== u.files.includes('guest')) say(`${u.name} is ${u.kind} with files ${u.files}`);
  for (const r of m.deck.rooms) if (!m.rooms[r.id]) say(`no folder for ${r.id}`);
  for (const [r, files] of Object.entries(m.rooms)) {
    if (!m.deck.rooms.some((d) => d.id === r)) say(`folder for unknown room ${r}`);
    if (files.length > 6) say(`${r} holds ${files.length} files`);
  }
  return bad;
}

/** The deck as text: rooms small, props as #  (tall) and + (low), doors as |. For people who lay out decks. */
export function drawDeck(deck: Deck, marks: Record<string, string> = {}): string {
  const tall = new Set(deck.props.filter((p) => p.blocks === 'all').flatMap(footprint).map((t) => id(...t))), low = blocked(deck);
  const doors = new Set(deck.doors.flatMap((d) => [id(...d.a), id(...d.b)]));
  return `${deck.ship}\n` + deck.map.map((row, y) => [...row].map((k, x) =>
    marks[id(x, y)] ?? (tall.has(id(x, y)) ? '#' : low.has(id(x, y)) ? '+' : doors.has(id(x, y)) ? '|' : k === ' ' ? ' ' : k.toLowerCase())).join('')).join('\n') + '\n';
}
