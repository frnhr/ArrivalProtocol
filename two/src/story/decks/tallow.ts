import type { Deck } from '../../sim/types';
import { furnish, room, windows } from './furnish';

const map = [
  '       TTTTTTTTT             ',
  '       TTTTTTTTT             ',
  '       TTTTTTTTT             ',
  '     CCCCCCCCCCCCCCCCCC      ',
  'AAAAACCCCCCCCCCCCCCCCCCGGGGGG',
  'AAAAAWWWWWWWWWLLLLLLLLLGGGGGG',
  'AAAAAWWWWWWWWWLLLLLLLLLGGGGGG',
  'AAAAAWWWWWWWWWLLLLLLLLLGGGGGG',
  'AAAAAWWWWWWWWWLLLLLLLLLGGGGGG',
  'AAAAADDDDDDDDDDDDDDDDDDGGGGGG',
  '     DDDDDDDDDDDDDDDDDD      ',
  '             EEEEEEEEE       ',
  '             EEEEEEEEE       ',
  '             EEEEEEEEE       ',
];
const furniture = {
  A: [
    'c..t.',
    '...t.',
    'x....',
    '..l..',
    '....w',
    'b....',
  ],
  T: [
    'uu..b...s',
    '....h...s',
    't.x...q..',
  ],
  C: [
    '....x....H....u...',
    '.........d........',
  ],
  W: [
    'b.b..b.bu',
    '.......hq',
    '.........',
    'b.b..b.b.',
  ],
  L: [
    'uy.yu..ss',
    '....u....',
    '.q.....y.',
    'uq..u..yu',
  ],
  D: [
    '..............x...',
    '...b...u..H......u',
  ],
  E: [
    'tt....E..',
    'm.....d..',
    'm.o..tt.u',
  ],
  G: [
    '...u.s',
    '.....k',
    '....hk',
    '..q..k',
    'u....u',
    '.....u',
  ],
};
export const TALLOW: Deck = {
  id: 'tallow', ship: 'TALLOW', map,
  rooms: [
    room('A', 'airlock', 'AIRLOCK', 'airlock'),
    room('C', 'port', 'PORT CORRIDOR', 'corridor'),
    room('D', 'starboard', 'STARBOARD CORRIDOR', 'corridor'),
    room('T', 'theatre', 'OPERATING THEATRE', 'ward'),
    room('W', 'ward', 'WARD', 'ward'),
    room('L', 'isolation', 'ISOLATION', 'ward'),
    room('E', 'plant', 'AIR PLANT', 'engine'),
    room('G', 'bridge', 'BRIDGE', 'bridge'),
  ],
  doors: [
    { id: 'airlock-port', a: [4, 4], b: [5, 4] },
    { id: 'airlock-starboard', a: [4, 9], b: [5, 9] },
    { id: 'port-theatre', a: [10, 3], b: [10, 2] },
    { id: 'port-ward', a: [9, 4], b: [9, 5] },
    { id: 'ward-starboard', a: [9, 8], b: [9, 9] },
    { id: 'port-isolation', a: [19, 4], b: [19, 5] },
    { id: 'isolation-starboard', a: [17, 8], b: [17, 9] },
    { id: 'starboard-plant', a: [16, 10], b: [16, 11] },
    { id: 'port-bridge', a: [22, 4], b: [23, 4] },
    { id: 'starboard-bridge', a: [22, 9], b: [23, 9] },
  ],
  windows: [
    ...windows(3, [[17, 3], [18, 3], [20, 3], [21, 3]]),
    ...windows(1, [[6, 10], [7, 10], [10, 10], [11, 10]]),
    ...windows(0, [[28, 5], [28, 6], [28, 7], [28, 8]]),
  ],
  props: furnish(map, furniture),
  helm: [28, 6],
};
