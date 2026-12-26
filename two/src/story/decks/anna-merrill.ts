import type { Deck } from '../../sim/types';
import { furnish, room, windows } from './furnish';

const map = [
  '     PPPPPPPPPPPPPPPPPPPPPPP    ',
  'AAAAAPPPPPPPPPPPPPPPPPPPPPPP    ',
  'AAAAABBBBBBMMMMMMMHHHHHHHGGGGGGG',
  'AAAAABBBBBBMMMMMMMHHHHHHHGGGGGGG',
  'AAAAABBBBBBMMMMMMMHHHHHHHGGGGGGG',
  'AAAAABBBBBBMMMMMMMHHHHHHHGGGGGGG',
  'AAAAASSSSSSSSSSSSSHHHHHHHGGGGGGG',
  '     SSSSSSSSSSSSSHHHHHHH       ',
  '     EEEEEEEEE    HHHHHHH       ',
  '     EEEEEEEEE    HHHHHHH       ',
  '     EEEEEEEEE                  ',
];
const furniture = {
  A: [
    'c....',
    't..d.',
    '.....',
    '...w.',
    'c..w.',
    '.....',
  ],
  P: [
    '......C....H..C.....x..',
    '...........l......a....',
  ],
  B: [
    'yu...y',
    '.....h',
    '..d..q',
    'y...uy',
  ],
  M: [
    'uo....u',
    '...qq..',
    '..hqq..',
    'uu....l',
  ],
  S: [
    '......x.H....',
    '..m.......C..',
  ],
  E: [
    't..d..R..',
    '.........',
    'E.k......',
  ],
  H: [
    'CC...t.',
    '...n...',
    'c..n.c.',
    '...n...',
    '.......',
    '.c..n.p',
    '....n..',
    'C.p..wC',
  ],
  G: [
    '...u..s',
    '......k',
    '.....hk',
    'u.q...k',
    'us....u',
  ],
};
export const ANNA_MERRILL: Deck = {
  id: 'anna-merrill', ship: 'ANNA MERRILL', map,
  rooms: [
    room('A', 'airlock', 'AIRLOCK', 'airlock'),
    room('P', 'gallery', 'PORT GALLERY', 'corridor'),
    room('B', 'cabins', 'CABINS', 'cabins'),
    room('M', 'galley', 'GALLEY', 'galley'),
    room('S', 'service', 'SERVICE CORRIDOR', 'corridor'),
    room('H', 'hold', 'ORE HOLD', 'hold'),
    room('E', 'engine', 'ENGINE ROOM', 'engine'),
    room('G', 'bridge', 'BRIDGE', 'bridge'),
  ],
  doors: [
    { id: 'airlock-gallery', a: [4, 1], b: [5, 1] },
    { id: 'airlock-service', a: [4, 6], b: [5, 6] },
    { id: 'gallery-cabins', a: [8, 1], b: [8, 2] },
    { id: 'gallery-galley', a: [14, 1], b: [14, 2] },
    { id: 'galley-service', a: [15, 5], b: [15, 6] },
    { id: 'service-engine', a: [9, 7], b: [9, 8] },
    { id: 'service-hold', a: [17, 6], b: [18, 6] },
    { id: 'hold-bridge', a: [24, 4], b: [25, 4] },
    { id: 'gallery-bridge', a: [26, 1], b: [26, 2] },
  ],
  windows: [
    ...windows(3, [[7, 0], [8, 0], [9, 0], [13, 0], [14, 0], [15, 0], [21, 0], [22, 0], [23, 0]]),
    ...windows(0, [[31, 2], [31, 3], [31, 4], [31, 5], [31, 6]]),
  ],
  props: furnish(map, furniture),
  helm: [31, 4],
};
