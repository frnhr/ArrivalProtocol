import type { PropDef, RoomDef, Side, Tile } from '../../sim/types';

type Piece = Pick<PropDef, 'kind' | 'blocks'> & { size?: readonly [number, number] };

/** One character per tile; '.' is bare deck. `kind` is the name of the piece in the interior kit (src/interior/map.ts, PROPS). */
export const PIECES: Record<string, Piece> = {
  c: { kind: 'crates', blocks: 'walk' },
  p: { kind: 'pallet', blocks: 'walk' },
  k: { kind: 'console', blocks: 'walk' },
  m: { kind: 'machine', blocks: 'walk' },
  b: { kind: 'bed', blocks: 'walk' },
  y: { kind: 'cryo', blocks: 'walk' },
  T: { kind: 'tank_h', blocks: 'walk' },
  q: { kind: 'table', blocks: 'walk' },
  g: { kind: 'ph_portable_generator', blocks: 'walk' },
  o: { kind: 'ph_old_military_compressor', blocks: 'walk' },
  x: { kind: 'ph_industrial_storage_cart', blocks: 'walk' },
  l: { kind: 'barrier', blocks: 'walk' },
  B: { kind: 'ph_barrel_03', blocks: 'walk' },
  C: { kind: 'crates_tall', blocks: 'all' },
  t: { kind: 'tank', blocks: 'all' },
  s: { kind: 'server', blocks: 'all' },
  n: { kind: 'net', blocks: 'all' },
  u: { kind: 'ph_utility_box_02', blocks: 'all' },
  U: { kind: 'ph_utility_box_01', blocks: 'all' },
  w: { kind: 'ph_worn_metal_rack', blocks: 'all' },
  /** The two big ones are drawn at their low corner. */
  R: { kind: 'reactor', blocks: 'all', size: [3, 3] },
  E: { kind: 'engine', blocks: 'all', size: [2, 1] },
  h: { kind: 'seat', blocks: 'none' },
  a: { kind: 'debris_a', blocks: 'none' },
  d: { kind: 'debris_b', blocks: 'none' },
  H: { kind: 'hang', blocks: 'none' },
};
const STEP: readonly Tile[] = [[1, 0], [0, 1], [-1, 0], [0, -1]];

/** The low corner and size of the box around a room. */
export function box(map: string[], key: string): { x: number; y: number; w: number; h: number } {
  let x0 = 99, y0 = 99, x1 = -1, y1 = -1;
  map.forEach((row, y) => [...row].forEach((ch, x) => {
    if (ch !== key) return;
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }));
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}

/**
 * Turns one furniture drawing per room into props. A drawing covers the box around its room exactly. A prop's front looks away
 * from the nearest wall; `faces` ("x,y" to Side) overrides. `size` is always the footprint on the map, growing to +x and +y
 * from `at`, whatever the turn.
 */
export function furnish(map: string[], rooms: Record<string, string[]>, faces: Record<string, Side> = {}): PropDef[] {
  const key = (x: number, y: number): string => map[y]?.[x] ?? ' ';
  const out: PropDef[] = [];
  for (const [id, rows] of Object.entries(rooms)) {
    const b = box(map, id);
    if (rows.length !== b.h || rows.some((r) => r.length !== b.w)) throw new Error(`room ${id} is ${b.w} x ${b.h}, its furniture is not`);
    rows.forEach((row, j) => [...row].forEach((ch, i) => {
      if (ch === '.') return;
      const piece = PIECES[ch], x = b.x + i, y = b.y + j;
      if (!piece) throw new Error(`room ${id}: no piece '${ch}'`);
      const back = ([3, 1, 0, 2] as const).find((s) => key(x + STEP[s]![0], y + STEP[s]![1]) !== id);
      const turn = faces[`${x},${y}`] ?? (back === undefined ? 1 : ((back + 2) % 4) as Side);
      out.push({ kind: piece.kind, at: [x, y], turn, blocks: piece.blocks, ...(piece.size ? { size: piece.size } : {}) });
    }));
  }
  return out;
}

export const room = (key: string, id: string, name: string, kind: RoomDef['kind']): RoomDef => ({ key, id, name, kind });
/** A row of windows in one wall. */
export const windows = (side: Side, tiles: readonly Tile[]): { at: Tile; side: Side }[] => tiles.map((at) => ({ at, side }));
