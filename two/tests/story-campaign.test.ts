// Whole campaigns, played by the careful hand: every result settles, every next ship can be boarded, two watches long.
import assert from 'node:assert/strict';
import type { Campaign } from '../src/app/types';
import type { FileKind, State } from '../src/sim';
import { anotherWatch, applyResult, checkSetup, chooseUpgrade, confirmPost, end, endingLines, KIT, load, logLine, newCampaign, nextStep, openGuest, outcomeLines, briefFor, ready, save, setup, whyNotBoard } from '../src/story';
import { playOut } from './story-bots';

const m = new Map<string, string>(), disk = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } };
const print = process.argv.includes('--print');
let ships = 0, ends = 0;
for (const seed of [11, 12]) {
  let c: Campaign = confirmPost(newCampaign(seed), new Date(2026, 11, 26, 9, 5));
  for (let i = 0; i < 9 && c.watch < 3; i++) {
    if (nextStep(c) === 'lost') { ends++; break; }
    const store = [...c.store], team = ready(c).slice(0, 3).map((p) => {
      const at = store.findIndex((k) => k === 'motor' || k === 'light' || k === 'eye'), extra: FileKind[] = at >= 0 ? store.splice(at, 1) : [];
      return { person: p.id, files: [...extra, ...KIT] };
    });
    assert.equal(whyNotBoard(c, team, store), null);
    c = { ...c, store };
    const plan = setup(c, team);
    assert.deepEqual(checkSetup(plan), []);
    let last: State | null = null;
    playOut(plan, 'careful', (s) => { if (s.turn === 3) { assert.ok(save({ ...c, mission: s }, disk)); assert.deepEqual(load(disk)?.mission?.units, s.units); } }, (s) => { last = s; });
    const brief = briefFor(c, plan.clock), r = applyResult(c, last!), result = (last as unknown as State).result!, wasLast = c.ship === 3;
    if (print) console.log(['', brief.ship, ...outcomeLines(brief, result, r.change)].join('\n  '), '\n ', logLine(r.campaign.log.at(-1)!));
    c = r.campaign;
    for (let g = 0; g < r.guests; g++) { const o = openGuest(c); c = chooseUpgrade(o.campaign, o.choice[0] ?? null); if (print) console.log('  >', o.lines.at(-1)); }
    ships++;
    if (wasLast && result.end !== 'lost') { c = end(c, 'black'); assert.ok(endingLines('black', c).every((l) => !l.includes('undefined'))); c = anotherWatch(c); ends++; }
  }
}
assert.ok(ships > 6);
console.log(`${ships} ships in two campaigns, ${ends} ends reached`);
