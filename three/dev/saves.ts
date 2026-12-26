// npx tsx three/dev/saves.ts DIR [seed]: plays the story with the bot and writes the world just before each story contract is taken (c2.json ... c11.json).
// Load one with SAVE=DIR/c5.json node three/dev/hands.mjs ..., or put it in localStorage under 'arrival-three'.
import { mkdirSync, writeFileSync } from 'node:fs';
import { sim } from '../src/sim';
import { bot } from './bot';
const dir = process.argv[2] ?? '.', w = sim.create(Number(process.argv[3] ?? 1), 'operator'), act = sim.act, made = new Set<string>();
mkdirSync(dir, { recursive: true });
sim.act = (x, a) => { if (a.t === 'take') { const c = x.contracts.find((y) => y.id === a.contract); if (c?.story && !made.has(c.id)) { made.add(c.id); writeFileSync(`${dir}/${c.id}.json`, JSON.stringify(x)); console.log(c.id, c.title, `${x.credits} cr`, `rating ${x.rating}`, x.gateway.memory.map((f) => f.name + (f.v ?? '')).join(' ')); } } return act(x, a); };
bot(w, sim, { relays: 6, most: 70, end: 'leave' }); console.log('end:', w.ending);
