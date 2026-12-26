// npx tsx three/dev/margins.ts [seed] [relays]: the bot's career on the real story, and how much of each trace it used.
import { sim } from '../src/sim';
import { bot, table } from './bot';
const seed = Number(process.argv[2] ?? 1), relays = Number(process.argv[3] ?? 5), w = sim.create(seed, 'bot'), t = Date.now();
const runs = bot(w, sim, { relays, most: 60, log: (s) => console.log(`      ${s}`), each: (c, paid) => console.log(`${paid ? 'paid' : 'NOT '} ${sim.date(w).slice(5, 16)}  ${c.id.padEnd(6)}${c.title.padEnd(34)}${w.credits} cr, rating ${w.rating}${w.hunt ? ', LOCATED' : ''}${w.trails.length ? `, ${w.trails.length} trails` : ''}${paid ? '' : `  ${c.words.filter((_, i) => !sim.met(w, c)[i]).join('; ')}`}`) });
console.log(table(runs)); const seen = runs.filter((r) => r.used !== null); console.log(`at most ${relays} relays: ${runs.length} visits, mean ${Math.round((100 * seen.reduce((s, r) => s + r.used!, 0)) / seen.length)}% of the trace, traced ${runs.filter((r) => r.end === 'traced').length}, end ${w.ending}, ${Date.now() - t} ms`);
