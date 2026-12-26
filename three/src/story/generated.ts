// Work between the main contracts. Made from the world as it is: a real machine, a real file, a reason in one line.
import type { Contract, Id, Machine, Want, World } from '../sim/types';
import { chance, data, find, mach, pick, put, seen, sorted, text } from './kit';

interface Job { title: string; from: string; brief: string; wants: Want[]; words: string[]; base: number; gives?: NonNullable<Contract['gives']>; set?: (w: World) => void }
type Make = (w: World, m: Machine) => Job | null;
const DAY = '2093-06-11';
/** A file that is put aboard when the job is offered, so that it can be found before it is taken. */
const PAPERS: readonly [string, string, string, string][] = [
  ['A second opinion', 'hull-survey.txt', 'An insurer wants to read the survey she has not shown.', 'Hull survey: frame 14 cracked, 40 mm. Told the owner. Owner says it was always like that.'],
  ['The other half', 'wages.txt', 'The crew of another ship wants to know what this one pays.', 'Mate 4 100. Engines 3 900. Cook 4 300. The mate has not been told.'],
  ['Late delivery', 'arrival-times.txt', 'The receiver says nine days. The carrier says two.', 'Berthed on the 9th. Seals broken on the 16th. In between nobody signed for them.'],
  ['Spare parts', 'parts-bought.txt', 'The yard thinks its own parts are being sold back to it.', 'Pump, 2nd hand, from a man at PIER 9. It has our number on it. Paid anyway.'],
  ['A recipe', 'dough.txt', 'A bakery on THRESHOLD has asked twice and been told no.', 'Flour, water, salt. At one sixth of the weight: three rises, the last one cold. Do not cut it warm.'],
  ['The fourth man', 'watch-list.txt', 'A wife would like to know who had the night watch.', 'Night watch 3 to 9 June: Ferrer, all six nights. He asked for them.'],
  ['Clock error', 'time-check.txt', 'A relay office needs the readings before she is serviced.', 'Fast by 0.4 s a day. Since the last service: 31 s.'],
];
const SHAME: readonly [string, string, string, string][] = [
  ['One picture', 'party-0531.img', 'It was a good evening. It should not be on her computer.', 'A man on a table with a mop. He is somebody\'s captain now.'],
  ['Old debt', 'owed-2088.txt', 'It was paid in cash. The file never heard about it.', 'Owed since 2088: 640. Reminder sent. Reminder sent. Reminder sent.'],
  ['A resignation', 'leaving.txt', 'Written at night. Regretted at breakfast. Please, before the office opens.', 'I resign from the end of the month. You know why, Martin. I am not going to write it down.'],
  ['Wrong ship', 'complaint-77.txt', 'The complaint was about somebody else. We would like it gone.', 'They took our place at the pier. We had been waiting since Thursday.'],
];
const LINES: readonly [string, string, string, string, string, string][] = [
  ['A better berth', 'berth-plan.dat', 'berth', '7', '2', 'Berth 7 is next to the pumps. We have a small child aboard.'],
  ['Rounding', 'weights.dat', 'declared', '48.6', '46.0', 'The limit is 46. The difference is the crew\'s own furniture.'],
  ['Good conduct', 'incidents.dat', 'incidents', '3', '0', 'Three incidents in one year, all with the same door. It has been replaced.'],
  ['Three days late', 'licence.dat', 'days left', '-3', '30', 'The licence ran out on Tuesday. The new one is signed and somewhere in the post.'],
];
/** The same for stations, offices and satellites. */
const DESK_PAPERS: typeof PAPERS = [
  ['The asking price', 'bids.txt', 'We bid on Friday. We would like to know what the others have bid.', 'Bids for the south dish: 41 000, 38 500, 44 000. The lowest has never built one.'],
  ['Night calls', 'calls.txt', 'Our own number should not be on this list. We want to be sure.', 'Between 01:00 and 04:00: eleven calls, nine of them to the same ship, none longer than a minute.'],
  ['Water rights', 'draw-rates.txt', 'A lawyer needs the figures from both sides.', 'Drawn in May: 211 t. Agreed: 160 t. The meter was read by both parties.'],
  ['Who asked', 'requests.txt', 'Somebody has been asking for our orbit. We want the name.', 'Orbit requested on the 2nd, the 5th and the 9th, by HALDEN TRAFFIC, for planning.'],
];
const DESK_LINES: typeof LINES = [
  ['The queue', 'queue.dat', 'place', '214', '3', 'We have waited for a repair slot since February. The heater will not last until our turn.'],
  ['Rent', 'rent.dat', 'months owed', '4', '0', 'Four months were paid to a clerk who has since left. We are not going to pay them twice.'],
  ['A reading', 'readings.dat', 'dose', '61', '48', 'At fifty they send her home. She has two weeks left on her contract and wants to finish.'],
];
/** From 02:14 to 05:40, when the game begins. */
const NIGHT = 12360;
const CLIENTS = ['A LAWYER', 'SMALL ACCOUNTS', 'FAMILY MATTER', 'A MASTER, RETIRED', 'WHARF OFFICE', 'BOX 1140', 'BOX 77', 'A COMPETITOR', 'NIGHT CLERK'] as const;
const home = (m: Machine): string => (m.folders.find((f) => f.name !== '/sys') ?? m.folders[0])!.name;
const free = (m: Machine): number => m.capacity - m.folders.reduce((s, f) => s + f.files.reduce((n, x) => n + x.size, 0), 0);
const ship = (w: World, m: Machine): boolean => w.nodes.some((n) => n.id === m.node && n.kind === 'ship');
const open = (w: World, title: string): boolean => !w.contracts.some((c) => c.title === title);
const some = <T extends readonly string[]>(w: World, list: readonly T[]): T | null => { const left = list.filter((x) => open(w, x[0]!)); return left.length ? pick(w, left) : null; };

const KINDS: Make[] = [
  (w, m) => { const p = some(w, ship(w, m) ? PAPERS : DESK_PAPERS); return p && { title: p[0], from: pick(w, CLIENTS), base: 350, brief: `${p[2]}\nCopy ${p[1]} from ${m.name}, folder ${home(m)}.`, wants: [{ t: 'have', file: p[1], from: m.id }], words: [`Copy ${p[1]}`], set: () => put(m, home(m), text(p[1], 1, DAY, '', p[3])) }; },
  (w, m) => { const p = some(w, ship(w, m) ? SHAME : SHAME.slice(1)); return p && { title: p[0], from: pick(w, CLIENTS), base: 380, brief: `${p[2]}\nDelete ${p[1]} on ${m.name}, folder ${home(m)}.`, wants: [{ t: 'gone', machine: m.id, file: p[1] }], words: [`Delete ${p[1]}`], set: () => put(m, home(m), text(p[1], 1, DAY, '', p[3])) }; },
  (w, m) => { const p = some(w, ship(w, m) ? LINES : DESK_LINES); return p && { title: p[0], from: pick(w, CLIENTS), base: 450, brief: `${p[5]}\nOn ${m.name}, in ${p[1]}: change ${p[2]} from ${p[3]} to ${p[4]}.`, wants: [{ t: 'line', machine: m.id, file: p[1], key: p[2], value: p[4] }], words: [`Set ${p[2]} to ${p[4]}`], set: () => put(m, home(m), data(p[1], 1, DAY, 'office', [['for', ship(w, m) ? m.name : 'BOX 1140'], [p[2], p[3], 'number'], ['checked', 'no']])) }; },
  (w, m) => {
    const title = `${m.name} in the dark`; if (!m.body.lights || !(ship(w, m) || m.id === 'osprey' || m.id === 'brightwater') || !find(m, 'lights.drv') || w.contracts.some((c) => c.title.endsWith(' in the dark') && c.state !== 'gone')) return null;
    return { title, from: pick(w, ['AN OBSERVATORY', 'A PHOTOGRAPHER']), base: 320, brief: `Her lamps are in every picture we take.\n${m.name}, HELM: lights OFF. Ten minutes will do.`, wants: [{ t: 'body', machine: m.id, key: 'lights', value: false }], words: [`Turn the lights of ${m.name} off`] };
  },
  (w, m) => {
    const title = `A letter for ${m.name}`; if (!open(w, title) || free(m) < 3) return null; const file = text('from-home.txt', 1, DAY, 'a brother', pick(w, ['Dad is out of hospital and complains about everything, so he is well. Call when you can hear us.', 'We sold the boat. I kept the bell. It is on the kitchen shelf and everybody rings it.', 'It is a girl. We have not agreed on a name. You have until Sunday to say something useful.']));
    return { title, from: 'FAMILY MATTER', base: 360, brief: `The owner stops private mail. This should get through.\nUpload from-home.txt to ${home(m)} on ${m.name}.`, wants: [{ t: 'present', machine: m.id, file: 'from-home.txt' }], words: ['Put from-home.txt aboard'], gives: { files: [file] }, set: () => { for (const f of m.folders) f.files = f.files.filter((x) => x.name !== 'from-home.txt'); } };
  },
  (w, m) => {
    const title = `Who called ${m.name}`; if (!open(w, title)) return null; const from = pick(w, w.nodes.filter((n) => n.kind === 'relay' && n.known)), words = 'signed in, 02:14, no name given';
    return { title, from: 'OWNER\'S OFFICE', base: 420, brief: `Somebody was in ${m.name} at 02:14 and gave no name.\nRead her LOG. Tell us which relay they came from.`, wants: [{ t: 'told', key: 'relay', value: from.name, ask: 'Name of the relay' }], words: ['Name the relay'], set: () => { m.log = m.log.filter((l) => l.text !== words); m.log.push(seen(Math.floor((w.now + NIGHT) / 86400) * 86400 - NIGHT, from.id, words)); sorted(m); } };
  },
];
/** Who can be asked for, and from which rating on. */
const TARGETS: readonly [Id, number][] = [['gannet', 1], ['osprey', 1], ['brightwater', 1], ['olga', 1], ['marlene', 4], ['hammerfest', 6], ['paloma', 9], ['odessa', 9], ['lark', 14], ['threshold', 22], ['shackleton', 26], ['settlement', 40]];
const story = (w: World): Set<Id> => new Set(w.contracts.filter((c) => c.story && (c.state === 'offered' || c.state === 'taken')).flatMap((c) => c.places));

export const generate = (w: World): Contract | null => {
  const no = story(w), reach = w.rating + (chance(w) < 0.25 ? 8 : 0), late = w.flags.odessa !== undefined || w.contracts.some((c) => c.story === 'c8');
  const list = TARGETS.filter(([id, from]) => from <= reach && !no.has(id) && !(id === 'odessa' && late) && !mach(w, id)?.down && !w.contracts.some((c) => !c.story && c.state !== 'done' && c.state !== 'gone' && c.state !== 'failed' && c.places.includes(id)));
  if (!list.length) return null; const [id, from] = pick(w, list), m = mach(w, id); if (!m) return null;
  const j = pick(w, KINDS)(w, m); if (!j) return null; j.set?.(w);
  const pay = Math.round((j.base + 130 * m.watch + 200 * m.lock + 60 * m.breakLevel + from * 14) * (0.75 + chance(w) * 0.2) / 10) * 10;
  return { id: `g${w.nextId++}`, title: j.title, from: j.from, pay, rating: m.watch >= 2 || m.lock ? 2 : 1, brief: j.brief, wants: j.wants, words: j.words, until: w.now + 2400 + Math.floor(chance(w) * 2400), needs: from, state: 'offered', places: [id], ...(j.gives ? { gives: j.gives } : {}) };
};

/** The ladder: real work the board already has, one job for every step above yours. It waits, without a time limit, until you may take it. */
const STEPS: readonly (readonly [number, readonly Id[]])[] = [[1, ['osprey', 'gannet', 'brightwater']], [4, ['marlene', 'olga', 'gannet']], [9, ['paloma', 'hammerfest']], [16, ['lark']], [26, ['threshold', 'shackleton']], [40, ['settlement']]];
const QUIET = [0, 1, 2, 5] as const; // nothing here needs a part of the ship that the story may have taken by then
export const ladder = (w: World): void => {
  const keep = w.rng, no = story(w), busy = (id: Id): boolean => w.contracts.some((c) => (c.state === 'offered' || c.state === 'taken') && c.places.includes(id));
  for (const [needs, ids] of STEPS) {
    if (needs <= w.rating || w.contracts.some((c) => !c.story && c.state === 'offered' && c.needs === needs)) continue;
    const list = ids.filter((id) => !no.has(id) && !busy(id) && mach(w, id) && !mach(w, id)!.down); if (!list.length) continue;
    const id = pick(w, list), m = mach(w, id)!; let j: Job | null = null; for (let i = 0; i < 6 && !j; i++) j = KINDS[pick(w, QUIET)]!(w, m); if (!j) continue; j.set?.(w);
    const pay = Math.round((j.base + 130 * m.watch + 200 * m.lock + 60 * m.breakLevel + needs * 14) * 0.9 / 10) * 10, n = Number(w.flags.rung ?? 0) + 1; w.flags.rung = n;
    w.contracts.push({ id: `r${n}`, title: j.title, from: j.from, pay, rating: m.watch >= 2 || m.lock ? 2 : 1, brief: j.brief, wants: j.wants, words: j.words, until: null, needs, state: 'offered', places: [id] });
  }
  w.rng = keep;
};
/** Work that has come within reach: from now on it closes like any other, and its address is on the map. */
export const reached = (w: World): Contract[] => w.contracts.filter((c) => !c.story && c.state === 'offered' && c.until === null && c.needs <= w.rating);
