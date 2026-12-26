/**
 * Text map format, one character per 1.5 m tile.
 *
 *   #  wall / structure        W  window in an outer wall      (space) nothing
 *   D  door, closed            O  door, open                   X  door, sealed
 *   .  deck                    ~  open trench with pipes       ,  small wreckage
 *   a  torn panels on deck     H  hanging cables
 *   half cover (about 1 m):    c crates  p pallet  k console  m pump  b med bed  y cryo berth  q bench
 *                              T tank bundle  g generator  o compressor  x cart  | barrier  B drums
 *   full cover (about 2 m):    C crate stack  t tank  s server rack  n netted cargo  u, U cabinets  w shelf  z gas cart
 *   machinery:                 R reactor centre, r the 8 tiles around it   E engine, e the tile to its right
 *   h  seat (no cover)
 *
 * Rooms are found by flood fill between walls and doors; each RoomDef names one tile inside.
 */
export type LightMode = 'on' | 'emergency' | 'failing' | 'off';
export type DoorState = 'open' | 'closed' | 'sealed';
export type Visibility = 'dark' | 'seen' | 'visible';
export type RoomKind = 'corridor' | 'bridge' | 'hold' | 'engine' | 'med' | 'computer' | 'quarters' | 'workshop' | 'airlock';
export type Facing = 'n' | 'e' | 's' | 'w';
export interface RoomDef { id: string; kind: RoomKind; at: [number, number]; light?: LightMode; frost?: number }
export interface LevelMap {
  name: string; rows: string[]; rooms: RoomDef[];
  /** prop direction overrides, key "x,y" */
  facing?: Record<string, Facing>;
  /** direction sunlight travels (world, y down) and its strength; omit for none */
  sun?: { dir: [number, number, number]; intensity?: number };
  seed?: number;
}
export type Cover = 0 | 1 | 2;
export interface PropDef { piece: string; cover: Cover; blocks: boolean; scale?: number; y?: number; jitter?: number; turn?: number; extra?: { piece: string; at: [number, number, number]; turn?: number; scale?: number }[] }
const P = (piece: string, cover: Cover, o: Partial<PropDef> = {}): PropDef => ({ piece, cover, blocks: cover > 0, ...o });
export const PROPS: Record<string, PropDef> = {
  c: P('crates', 1, { jitter: 8 }), p: P('pallet', 1, { jitter: 5 }), k: P('console', 1), m: P('machine', 1), b: P('bed', 1), y: P('cryo', 1), T: P('tank_h', 1),
  q: P('table', 1, { extra: [{ piece: 'ph_vintage_spacecraft_instrument', at: [-0.42, 0.91, -0.1], turn: 15 }, { piece: 'ph_medical_box', at: [0.05, 0.905, 0.12], turn: -20, scale: 0.7 }] }),
  g: P('ph_portable_generator', 1, { scale: 1.45, jitter: 12 }), o: P('ph_old_military_compressor', 1, { scale: 0.85, turn: 90 }), x: P('ph_industrial_storage_cart', 1, { scale: 0.72 }),
  '|': P('barrier', 1), B: P('ph_barrel_03', 1, { extra: [{ piece: 'ph_barrel_03', at: [0.62, 0, 0.1], turn: 70 }, { piece: 'ph_barrel_03', at: [0.28, 0, -0.55], turn: 200 }], jitter: 20 }),
  C: P('crates_tall', 2, { jitter: 5 }), t: P('tank', 2), s: P('server', 2), n: P('net', 2, { jitter: 6 }), u: P('ph_utility_box_02', 2, { scale: 1.45 }), U: P('ph_utility_box_01', 2, { scale: 1.5 }),
  w: P('ph_worn_metal_rack', 2, { extra: [{ piece: 'ph_metal_tool_chest', at: [0, 1.32, 0], scale: 0.7 }, { piece: 'ph_industrial_pastic_container', at: [-0.12, 0.76, 0], turn: 90, scale: 0.8 }, { piece: 'ph_ammo_box', at: [0.25, 0.2, 0.05], turn: 80 }, { piece: 'ph_ammo_box', at: [0.05, 0.2, 0], turn: 95 }] }),
  z: P('ph_portable_welding_cart', 2, { scale: 1.1 }), R: P('reactor', 2), E: P('engine', 2), h: P('seat', 0),
  a: P('debris_a', 0, { jitter: 180 }), ',': P('debris_b', 0, { jitter: 180 }), H: P('hang', 0, { jitter: 180 }),
};
export interface Tile { x: number; y: number; ch: string; wall: boolean; door: number; room: number; cover: Cover; blocked: boolean }
export interface ParsedMap { w: number; h: number; tiles: Tile[]; at(x: number, y: number): Tile | undefined; rooms: (RoomDef & { tiles: Tile[] })[]; doors: { id: number; x: number; y: number; state: DoorState; alongX: boolean }[] }

export function parseMap(m: LevelMap): ParsedMap {
  const h = m.rows.length, w = m.rows[0]?.length ?? 0;
  m.rows.forEach((r, i) => { if (r.length !== w) throw new Error(`${m.name}: row ${i} is ${r.length} wide, expected ${w}`); });
  const tiles: Tile[] = [], doors: ParsedMap['doors'] = [];
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? undefined : tiles[y * w + x]);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const ch = m.rows[y]![x]!, p = PROPS[ch], isDoor = 'DOX'.includes(ch), wall = '#W '.includes(ch);
    if (!p && !isDoor && !wall && !'.~re'.includes(ch)) throw new Error(`${m.name}: unknown tile '${ch}' at ${x},${y}`);
    tiles.push({ x, y, ch, wall, door: isDoor ? doors.length : -1, room: -1, cover: p?.cover ?? ('re'.includes(ch) ? 2 : 0), blocked: wall || (p?.blocks ?? false) || 're'.includes(ch) });
    if (isDoor) doors.push({ id: doors.length, x, y, state: ch === 'O' ? 'open' : ch === 'X' ? 'sealed' : 'closed', alongX: false });
  }
  for (const d of doors) { const a = at(d.x - 1, d.y), b = at(d.x + 1, d.y); d.alongX = !(a?.wall ?? true) || !(b?.wall ?? true); }
  const rooms = m.rooms.map((r) => ({ ...r, tiles: [] as Tile[] }));
  rooms.forEach((r, i) => {
    const s = at(...r.at); if (!s || s.wall || s.door >= 0) throw new Error(`${m.name}: room ${r.id} seed is not deck`);
    if (s.room >= 0) throw new Error(`${m.name}: room ${r.id} overlaps ${rooms[s.room]!.id}`);
    const q = [s]; s.room = i;
    while (q.length) { const t = q.pop()!; r.tiles.push(t); for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) { const n = at(t.x + dx, t.y + dy); if (n && !n.wall && n.door < 0 && n.room < 0) { n.room = i; q.push(n); } } }
  });
  for (const t of tiles) if (!t.wall && t.door < 0 && t.room < 0) throw new Error(`${m.name}: tile ${t.x},${t.y} belongs to no room`);
  return { w, h, tiles, at, rooms, doors };
}

export const DECK_CUTTER: LevelMap = {
  name: 'Cutter, main deck', seed: 7,
  rows: [
    '######WW########WWWW####',
    '#y.y.y..#s.s.s.#.....qu#',
    '#.......#......#.k.k...#',
    '#......,#s.s.s.#.h.h..k#',
    '#b..b...D......D.......#',
    '####D####D#########D####',
    '#......................#',
    '#..~~~......a...~~~....#',
    '###D######D###########D#',
    '#u....g#C..C...n.#.rrr.#',
    '#q....B#....c....#.rRr.#',
    '#.....o#.C......n#.rrr.#',
    '#.|....D....cc...#....m#',
    '#.....w#p......,.D.....#',
    '#t.x.T.#..C..C..n#EeT.z#',
    '###WW######WWW##########',
  ],
  rooms: [
    { id: 'med', kind: 'med', at: [1, 2], light: 'emergency', frost: 0.55 }, { id: 'core', kind: 'computer', at: [9, 2], light: 'off' }, { id: 'bridge', kind: 'bridge', at: [18, 3], light: 'failing' },
    { id: 'corridor', kind: 'corridor', at: [1, 6], light: 'emergency' }, { id: 'shop', kind: 'workshop', at: [2, 12], light: 'off' }, { id: 'hold', kind: 'hold', at: [10, 10], light: 'off' }, { id: 'reactor', kind: 'engine', at: [22, 9], light: 'on' },
  ],
  facing: { '1,1': 's', '3,1': 's', '5,1': 's', '17,2': 's', '19,2': 's', '17,3': 'n', '19,3': 'n' },
  sun: { dir: [0.62, -0.6, 0.78], intensity: 60 },
};
export const DECK_LINER: LevelMap = {
  name: 'Liner, lower deck', seed: 23,
  rows: [
    '#########WWWW###########',
    '#C..n...#........#s.s.s#',
    '#.C....n#.q.h..q.#.....#',
    '#....c..D........#s.s.s#',
    '#.n.....#..|.....D.....#',
    '#....C.C####D#######D###',
    '#n......#..............#',
    '#....p..D..a....~~..,..#',
    '#.C.....#..............#',
    '#....C.n####D#####D#####',
    '#..c....#y.y.y.#..t..m.#',
    '#C....n.#......#m.....T#',
    '#.......#y.y.y.#..Ee...#',
    '####D####......D.....u.#',
    '#......,#b..b.q#g.o.B.w#',
    '###X####################',
  ],
  rooms: [
    { id: 'hold', kind: 'hold', at: [3, 4], light: 'off' }, { id: 'lounge', kind: 'quarters', at: [10, 3], light: 'off' }, { id: 'core', kind: 'computer', at: [19, 2], light: 'emergency' },
    { id: 'corridor', kind: 'corridor', at: [9, 6], light: 'failing' }, { id: 'cryo', kind: 'med', at: [9, 11], light: 'emergency', frost: 0.8 }, { id: 'engine', kind: 'engine', at: [17, 11], light: 'on' }, { id: 'airlock', kind: 'airlock', at: [2, 14], light: 'emergency' },
  ],
  sun: { dir: [0.55, -0.6, 0.8], intensity: 60 },
};
