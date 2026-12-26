import type { Deck } from '../../sim/types';
import { furnish, room, windows } from './furnish';

const map = [
  '       BBBBBB                 ',
  '       BBBBBB   HHHHHHHH      ',
  '       BBBBBB   HHHHHHHH      ',
  'AAAA   BBBBBB   HHHHHHHHGGGGGG',
  'AAAACCCCCCCCCCCCHHHHHHHHGGGGGG',
  'AAAACCCCCCCCCCCCHHHHHHHHGGGGGG',
  'AAAA            HHHHHHHHGGGGGG',
  '                HHHHHHHH      ',
];
const furniture = {
  A: [
    'c..H',
    '....',
    '....',
    't..w',
  ],
  C: [
    '....H....d..',
    '.......H..x.',
  ],
  B: [
    'y.y..u',
    '.....u',
    '....hq',
    'y.d...',
  ],
  H: [
    'n..C..tt',
    'n..C....',
    '....x...',
    '........',
    'wn...c..',
    '....n..u',
    'p.T.n..C',
  ],
  G: [
    's..H.k',
    '....hk',
    '..d..k',
    'u.q..u',
  ],
};
export const KESTREL: Deck = {
  id: 'kestrel', ship: 'KESTREL', map,
  rooms: [
    room('A', 'airlock', 'AIRLOCK', 'airlock'),
    room('C', 'corridor', 'MAIN CORRIDOR', 'corridor'),
    room('B', 'cabins', 'CABINS', 'cabins'),
    room('H', 'hold', 'TANK HOLD', 'hold'),
    room('G', 'bridge', 'BRIDGE', 'bridge'),
  ],
  doors: [
    { id: 'airlock-corridor', a: [3, 5], b: [4, 5] },
    { id: 'corridor-cabins', a: [10, 4], b: [10, 3] },
    { id: 'corridor-hold', a: [15, 4], b: [16, 4] },
    { id: 'hold-bridge', a: [23, 5], b: [24, 5] },
  ],
  windows: [...windows(0, [[29, 3], [29, 4], [29, 5], [29, 6]]), ...windows(3, [[9, 0], [10, 0]])],
  props: furnish(map, furniture),
  helm: [29, 4],
};
