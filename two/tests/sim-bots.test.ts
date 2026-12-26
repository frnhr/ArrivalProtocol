// The first ship can be won by thinking one turn ahead, and never for free.
import strict from 'node:assert/strict';
import { run, shipSetup, table } from './bots';

const games = [0, 1, 2, 3].map((k) => run({ ...shipSetup(0, 1000 + k), seed: 77 + k }, 'sensible', 'kestrel'));
console.log(table(games));
strict.ok(games.filter((g) => g.won).length >= 3, 'a sensible player wins the first ship');
strict.ok(games.filter((g) => g.taken > 0).length >= 3, 'and loses at least one file');
