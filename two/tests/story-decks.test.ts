import assert from 'node:assert/strict';
import { ANNA_MERRILL, KESTREL, TALLOW, THRESHOLD } from '../src/story/decks';
import { PROPS } from '../src/interior/map';
import { checkDeck, drawDeck, twoRoutes } from '../src/story/validate';

const bad: string[] = [];
for (const deck of [KESTREL, ANNA_MERRILL, TALLOW, THRESHOLD]) {
  if (process.argv.includes('--draw')) console.log(drawDeck(deck));
  bad.push(...checkDeck(deck));
}
assert.deepEqual(bad, []);
const kit = new Map(Object.values(PROPS).map((p) => [p.piece, p.cover]));
for (const p of [KESTREL, ANNA_MERRILL, TALLOW, THRESHOLD].flatMap((d) => d.props)) {
  assert.ok(kit.has(p.kind), `the kit has no ${p.kind}`);
  assert.equal(p.blocks, (['none', 'walk', 'all'] as const)[kit.get(p.kind)!], `${p.kind}: the kit and the deck disagree on what it hides`);
}
for (const d of [ANNA_MERRILL, TALLOW, THRESHOLD]) assert.ok(twoRoutes(d), `${d.ship}: one door is on every way`);
console.log('four decks: rows, rooms, doors, windows, props and ways are sound');
