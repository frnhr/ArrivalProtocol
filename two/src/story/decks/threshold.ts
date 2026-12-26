import type { Deck } from '../../sim/types';
import { furnish, room, windows } from './furnish';

const map = [
  '          WWWWWWWW               ',
  '          WWWWWWWW  NNNNNN       ',
  '          WWWWWWWW  NNNNNN       ',
  'AAAAAA    WWWWWWWW  NNNNNN       ',
  'AAAAAA    WWWWWWWW  NNNNNN OOOOO ',
  'AAAAAASSSSSSSSSSSSSSSSSSSSSOOOOO ',
  'AAAAAASSSSSSSSSSSSSSSSSSSSSOOOOO ',
  'AAAAAA  RRRRRRRRPPPPPPPPPPPOOOOO ',
  '        RRRRRRRRPPPPPPPPPPPOOOOO ',
  '        RRRRRRRRPPPPPPPPPPP      ',
  '        RRRRRRRRPPPPPPPPPPP      ',
];
const furniture = {
  A: [
    'c....w',
    'l....w',
    '......',
    '...l..',
    't....c',
  ],
  S: [
    '......u.......x...H..',
    '..........c..........',
  ],
  W: [
    'b.b.b..b',
    '.......h',
    '........',
    '...l...x',
    'b.....ub',
  ],
  N: [
    'yuy.uy',
    '......',
    '.....q',
    'y...uy',
  ],
  R: [
    'u......u',
    '..qq....',
    '..qq..o.',
    'uu.....c',
  ],
  P: [
    's.s..t....u',
    '.....t.....',
    's.s....m...',
    's.....g...t',
  ],
  O: [
    'u...s',
    '.....',
    '...hk',
    '....k',
    '....u',
  ],
};
export const THRESHOLD: Deck = {
  id: 'threshold', ship: 'THRESHOLD', map,
  rooms: [
    room('A', 'airlock', 'DOCKING NODE', 'airlock'),
    room('S', 'spine', 'SPINE', 'corridor'),
    room('W', 'quarantine', 'QUARANTINE WARD', 'ward'),
    room('N', 'cabins', 'CABINS', 'cabins'),
    room('R', 'galley', 'GALLEY', 'galley'),
    room('P', 'plant', 'PLANT', 'engine'),
    room('O', 'office', 'DUTY OFFICE', 'office'),
  ],
  doors: [
    { id: 'node-spine', a: [5, 5], b: [6, 5] },
    { id: 'spine-quarantine', a: [14, 5], b: [14, 4] },
    { id: 'spine-cabins', a: [22, 5], b: [22, 4] },
    { id: 'spine-galley', a: [10, 6], b: [10, 7] },
    { id: 'galley-plant', a: [15, 8], b: [16, 8] },
    { id: 'spine-plant', a: [19, 6], b: [19, 7] },
    { id: 'spine-office', a: [26, 5], b: [27, 5] },
    { id: 'plant-office', a: [26, 8], b: [27, 8] },
  ],
  windows: [
    ...windows(3, [[7, 5], [8, 5], [18, 5], [19, 5]]),
    ...windows(2, [[0, 4], [0, 5], [0, 6]]),
    ...windows(3, [[12, 0], [13, 0], [15, 0], [16, 0]]),
  ],
  props: furnish(map, furniture),
  helm: [31, 6],
};
