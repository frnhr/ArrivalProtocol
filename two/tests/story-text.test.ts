import assert from 'node:assert/strict';
import type { Campaign } from '../src/app/types';
import { apply, createMission, why } from '../src/sim';
import type { Action, Event, State } from '../src/sim';
import { briefFor, confirmPost, KIT, newCampaign, newRadio, nextPrompt, officeLines, PROMPT_IDS, radio, READOUTS, readouts, ready, setup, TALLOW_HELM } from '../src/story';

const start = (c: Campaign): State => createMission(setup(c, ready(c).slice(0, 3).map((p) => ({ person: p.id, files: [...KIT] }))));
const words = (t: string): number => t.split(/\s+/).filter(Boolean).length;

// the first three minutes, played as the prompts ask
const c = newCampaign(7), shown: string[] = [], said: string[] = [];
let s = start(c), mem = newRadio();
const step = (a: Action): Event[] => { assert.equal(why(s, a), null, JSON.stringify(a)); const r = apply(s, a); s = r.state; tell(r.events); return r.events; };
const tell = (e: Event[]): void => {
  const p = nextPrompt(s, e, shown);
  if (p) { shown.push(p.id); assert.ok(words(p.text) <= 8, p.text); assert.ok(!p.text.includes('undefined'), p.text); }
  const r = radio(s, e, mem);
  mem = r.memory;
  for (const l of r.lines) { said.push(`${l.from}: ${l.text}`); assert.ok(!/[{}]|undefined/.test(l.text), l.text); if (l.from === 'DESK') assert.equal(l.text, ''); }
};
tell([]);
assert.deepEqual(shown, ['door']);
const lead = s.units[0]!.id, body = s.units.find((u) => u.kind === 'body')!;
step({ t: 'door', who: lead, door: 'airlock-corridor' });
assert.ok(s.units.filter((u) => u.kind === 'standing').some((u) => u.inSight), 'the first standing suit is seen as the door opens');
assert.deepEqual(shown, ['door', 'drag']);
step({ t: 'file', who: lead, file: body.files[0]!.id, to: { unit: lead } });
step({ t: 'walk', who: lead, to: [7, 5] });
let taken = 0;
for (let i = 0; i < 2; i++) taken += step({ t: 'end' }).filter((e) => e.t === 'file' && e.how === 'taken').length;
assert.ok(taken >= 1 && shown.includes('taken'), 'it takes a file by turn 2');
assert.ok(s.units.slice(0, 3).every((u) => u.kind === 'crew'), 'and nobody is lost by it');
assert.equal(new Set(shown).size, shown.length);
assert.ok(said.length > 1);

// every line of the Protocol, the briefs and the checklist
for (let n = 0; n <= READOUTS.length; n++) assert.equal(readouts({ ...c, read: n }).length, n);
const d = confirmPost(c, new Date(2026, 0, 2, 3, 4));
assert.ok(readouts({ ...d, read: 8 })[7]!.includes('2093-01-02 03:04') && officeLines(d)[3]!.includes('2093-01-02 03:04'));
assert.ok(TALLOW_HELM.includes(`3. ${READOUTS[1]!.slice(8)}`), 'the checklist at the helm is the same text');
for (let ship = 0; ship < 4; ship++) for (const watch of [1, 2]) { const b = briefFor({ ...c, ship, watch }, 10); assert.ok(b.lines.length >= 4 && b.lines.every((l) => l.length < 80)); }
assert.ok(PROMPT_IDS.length > 10);
if (process.argv.includes('--print')) console.log(said.join('\n'));
console.log(`first minutes: prompts ${shown.join(', ')}; ${said.length} radio lines`);
