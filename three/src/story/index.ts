// What happens when. Beats wait as flags 'due:<id>' = time; everything else reacts to events.
import { PRICE } from '../sim/balance';
import { place } from '../sim/place';
import type { Contract, Event, Id, Item, Story, World } from '../sim/types';
import { BEATS, FALL, lose } from './contracts';
import { generate } from './generated';
import { files, find, line, mach, newsSoon, post, seen, show, soon } from './kit';
import { ANSWERED, ELSEWHERE, LETTERS, REMARKS } from './mail';
import { seedWorld } from './world';

const offer = (w: World, id: string): Event[] => {
  const b = BEATS[id]; if (!b || w.contracts.some((c) => c.story === id && c.state !== 'gone' && c.state !== 'failed')) return [];
  w.contracts = w.contracts.filter((c) => c.story !== id);
  const c: Contract = { id, story: id, title: b.title, from: b.from, pay: b.pay, rating: b.rating, brief: b.brief, wants: structuredClone(b.wants), words: [...b.words], until: null, needs: b.needs, state: 'offered', places: [...b.places] };
  if (b.advance) c.advance = b.advance; if (b.gives) c.gives = b.gives(w); w.contracts.unshift(c); return [{ t: 'contract', contract: id, state: 'offered' }];
};
const run = (w: World, id: string): Event[] => {
  if (id.startsWith('offer-')) return offer(w, id.slice(6)); if (id.startsWith('news|')) return [{ t: 'news', text: id.slice(5) }];
  if (id === 'mail-falling') { const e = LETTERS['odessa-calls']!(w); return [...(e ? [e] : []), ...offer(w, 'c8')]; }
  const e = LETTERS[id]?.(w); if (id === 'mail-kite') show(w, 'registry'); return e ? [e] : [];
};
const finish = (w: World, which: NonNullable<World['ending']>): Event[] => {
  if (w.ending) return []; w.flags.end = which; w.ending = which; const c = w.contracts.find((x) => x.story === 'c11'); if (c) c.state = 'done'; return [{ t: 'ending', which }];
};
const taken = (w: World, id: string): Contract | undefined => w.contracts.find((c) => c.story === id && c.state === 'taken');

/** Main contracts whose state changes outside `send`: ships that turn, ODESSA's burn, the ends. */
const watch = (w: World): Event[] => {
  const es: Event[] = [];
  for (const m of w.machines) if (m.id !== 'odessa' && m.body.heading === undefined && find(m, 'arrival.sys') && !find(m, 'arrival.sys')!.part_of && m.body.model !== 'dish') {
    m.body.heading = Number(line(find(m, 'arrival.sys'), 'heading')?.value ?? 41); m.log.push(seen(w.now, null, 'helm to arrival.sys'), seen(w.now, null, 'turning to 041.0')); es.push({ t: 'body', machine: m.id, key: 'heading' });
  }
  const c5 = taken(w, 'c5'), list = find(mach(w, 'lark'), 'passengers.list'); if (c5?.until && line(list, '2B')?.value === 'empty' && line(list, 'count')?.value === '5') c5.until = null;
  const c6 = taken(w, 'c6'); if (c6?.until && c6.places.every((id) => { const f = find(mach(w, id), 'arrival.sys'); return f && !f.part_of; })) c6.until = null;
  const o = mach(w, 'odessa'), node = w.nodes.find((n) => n.id === 'odessa'), c8 = w.contracts.find((c) => c.story === 'c8');
  if (o && node && c8 && !w.flags.odessa && c8.state !== 'offered' && !w.flags['odessa-burn'] && o.body.engine === 1 && !find(o, 'arrival.sys')) {
    const right = Number(line(find(o, 'course.nav'), 'heading')?.value) === Number(FALL.heading), away = node.path.t === 'transfer' && node.path.then !== null;
    if (right || away) {
      w.flags['odessa-burn'] = true; c8.until = null; delete o.body.heading; o.body.heading = Number(FALL.heading); es.push({ t: 'body', machine: 'odessa', key: 'heading' }, { t: 'story', id: 'odessa-burn' });
      if (!away && node.path.t === 'transfer') { // she lifts to the high ring and stays there
        const now = place(w, 'odessa'), moon = w.bodies.find((b) => b.id === 'moon')!, a = Math.atan2(now[1] - moon.at[1], now[0] - moon.at[0]) + 0.9, end = w.now + 260;
        node.path = { t: 'transfer', from: now, to: [moon.at[0] + 186 * Math.cos(a), moon.at[1] + 186 * Math.sin(a)], bend: -0.2, start: w.now, end, then: { t: 'orbit', round: 'moon', r: 186, period: 1200, at: a - (Math.PI * 2 * end) / 1200 } };
      }
      if (c8.state !== 'taken') { w.flags.odessa = 'saved'; soon(w, 40, 'mail-odessa-saved'); soon(w, 130, 'authority'); }
    } else if (!w.flags['odessa-wrong']) { w.flags['odessa-wrong'] = true; es.push(post(w, 'IDRIS', 'ODESSA', `She burned the wrong way. The heading in course.nav has to be ${FALL.heading}, and arrival.sys has to be gone. Then run the engine again.`)); }
  }
  if (typeof w.flags['odessa-wait'] === 'number' && w.now > w.flags['odessa-wait'] && c8?.state === 'offered') { c8.state = 'failed'; lose(w); es.push({ t: 'contract', contract: c8.id, state: 'failed' }); }
  if (c8 && o?.body.lost && !w.flags.odessa) lose(w);
  if (w.flags.odessa === 'lost' && !w.flags['odessa-told']) { w.flags['odessa-told'] = true; es.push({ t: 'story', id: 'odessa-lost' }); }
  if (files(mach(w, 'dispatch')).some((f) => /^operator/.test(f.name) && !f.part_of)) es.push(...finish(w, 'send'));
  else if (!find(mach(w, 'halden'), 'operator.master')) es.push(...finish(w, 'erase'));
  else if (w.gateway.node === 'tallow') es.push(...finish(w, 'leave'));
  if (typeof w.flags['c9-at'] === 'number' && w.copies.some((c) => c.at >= Number(w.flags['c9-at'] ?? 0))) w.flags.housed = true;
  return es;
};

const WHAT: Record<string, [string, string, number]> = {
  'eraser 2': ['ERASER 2', 'Removes a log line and leaves no mark', 4], 'eraser 3': ['ERASER 3', 'The same, in half the time', 16], 'breaker 2': ['BREAKER 2', 'Passwords in two thirds of the time', 4], 'breaker 3': ['BREAKER 3', 'For stations and banks', 16],
  'tracer 2': ['TRACER 2', 'Shows the seconds that are left', 1], 'copier 2': ['COPIER 2', 'Copies 40 % faster', 4], 'copier 3': ['COPIER 3', 'Copies almost twice as fast', 16], 'decode 1': ['DECODE 1', 'Opens sealed files', 4], 'decode 3': ['DECODE 3', 'Opens files with a level 3 seal', 26],
  'mask 1': ['MASK 1', 'A watched machine notices you 20 s later', 9], 'mask 3': ['MASK 3', 'Up to 45 s later', 26], 'bypass 1': ['BYPASS 1', 'Holds a level 1 lock open while it runs', 9], 'bypass 3': ['BYPASS 3', 'Holds locks up to level 3', 26], 'trail 1': ['TRAIL', 'Puts the addresses in a log on your map', 4],
  'bank 1': ['MEMORY BANK 1', '28 blocks in all', 1], 'bank 2': ['MEMORY BANK 2', '36 blocks in all', 9], 'bank 3': ['MEMORY BANK 3', '48 blocks in all', 26], 'cpu 2': ['PROCESSOR 2', 'Twice the speed for everything that runs', 4], 'cpu 3': ['PROCESSOR 3', 'Three times the speed', 16],
  'dish 2': ['DISH 2', 'Twice the speed on a link', 4], 'dish 3': ['DISH 3', 'Three times the speed on a link', 16], router: ['ROUTER', 'Finds the route with the longest trace', 9], radar: ['RADAR', 'Sees a boat one minute earlier', 9], propellant: ['PROPELLANT', 'One more burn. Room for two', 9],
};
const items: Item[] = Object.entries(PRICE).map(([id, price]) => { const [name, what, rating] = WHAT[id] ?? [id.toUpperCase(), '', 0]; return { id, name, what, price, rating, kind: /^(eraser|breaker|tracer|copier|decode|mask|bypass|trail|router)/.test(id) ? 'program' : 'hardware' }; });

const LOUD_BODY: Partial<Record<string, (name: string) => string>> = { tumble: REMARKS.tumble, bay: REMARKS.bay, lights: REMARKS.dark, engine: REMARKS.burned };
export const story: Story = {
  items,
  seed(w) { seedWorld(w); LETTERS.first!(w); offer(w, 'c1'); w.flags['next-job'] = 200; soon(w, 5400, 'mail-debt'); },
  after(w, events) {
    const es: Event[] = [];
    for (const e of events) {
      if (e.t === 'contract') {
        const c = w.contracts.find((x) => x.id === e.contract), b = c?.story ? BEATS[c.story] : undefined; if (!c) continue;
        if (e.state === 'taken') { if (b?.time) c.until = w.now + b.time; es.push(...(b?.taken?.(w) ?? [])); }
        if (e.state === 'done') { es.push(...(b?.done?.(w) ?? [])); if (!c.story) w.flags.jobs = Number(w.flags.jobs ?? 0) + 1; if (c.story === 'c10') soon(w, 8, 'mail-register'); }
        if (e.state === 'failed') { if (c.story === 'c8') { if (!w.flags.odessa) lose(w); } else if (b?.failed) es.push(...(b.failed(w) ?? [])); }
        if (e.state === 'gone' && c.story && c.story !== 'c8') soon(w, 90, `offer-${c.story}`);
      }
      if ((e.t === 'hung-up' || e.t === 'link-lost') && w.trails.some((t) => t.machine === 'test3')) w.trails = w.trails.filter((t) => t.machine !== 'test3');
      if (e.t === 'trail-cold' && !w.flags['told-trail']) { w.flags['told-trail'] = true; soon(w, 12, 'mail-trail'); }
      if (e.t === 'moved') { w.flags.moved = true; w.flags.housed = true; const m = mach(w, e.to); if (m) { m.body.lights = true; m.body.panels = 'open'; m.body.tumble = 0; } if (e.to !== 'tallow') soon(w, 150, 'mail-boat'); }
      if (e.t === 'body' && !(e.machine in { test3: 1, odessa: 1, halcyon: 1, kite1: 1 })) {
        const m = mach(w, e.machine), words = LOUD_BODY[e.key], bad = m && (e.key === 'tumble' ? m.body.tumble > 0 : e.key === 'bay' ? m.body.bay === 'open' : e.key === 'lights' ? !m.body.lights : e.key === 'engine' ? m.body.engine === 1 : false), k = `said:${e.machine}:${e.key}`;
        if (m && words && bad && m.id !== w.gateway.node && !taken(w, 'c4')?.places.includes(m.id) && w.nodes.find((n) => n.id === m.node)?.kind === 'ship' && !(Number(w.flags[k] ?? -1e9) > w.now - 1800)) { w.flags[k] = w.now; newsSoon(w, 30, words(m.name)); }
      }
    }
    es.push(...watch(w)); return es;
  },
  tick(w) {
    const es: Event[] = [];
    for (const [k, v] of Object.entries(w.flags)) if (k.startsWith('due:') && typeof v === 'number' && v <= w.now) { delete w.flags[k]; es.push(...run(w, k.slice(4))); }
    for (const [flag, next] of Object.entries(ANSWERED)) { const id = w.flags[flag]; if (id && w.mail.find((m) => m.id === id)?.answered) { delete w.flags[flag]; soon(w, 25, next); } }
    if (w.debt <= 0 && !w.flags['told-clear']) { w.flags['told-clear'] = true; delete w.flags['due:mail-debt']; soon(w, 20, 'mail-clear'); }
    if (taken(w, 'c7') && w.link?.page === 'log' && w.link.rights !== 'none') for (const l of mach(w, w.link.machine)?.log ?? []) if (l.from && ['hammerfest', 'kite1'].includes(l.from)) show(w, l.from as Id);
    if (w.rating >= 1 && w.now >= Number(w.flags['next-job'] ?? 0)) {
      const open = w.contracts.filter((c) => !c.story && c.state === 'offered').length; w.flags['next-job'] = w.now + (open < 2 ? 25 : 240);
      if (open < 5) { const c = generate(w); if (c) { w.contracts.push(c); show(w, ...c.places); es.push({ t: 'contract', contract: c.id, state: 'offered' }); } }
      const old = w.contracts.filter((c) => !c.story && c.state !== 'offered' && c.state !== 'taken'); if (old.length > 12) w.contracts = w.contracts.filter((c) => c !== old[0]);
    }
    const n = Number(w.flags.elsewhere ?? 0); if (n < ELSEWHERE.length && w.now > 900 * (n + 1) - 300) { w.flags.elsewhere = n + 1; if (!(n === 2 && w.flags.odessa)) es.push({ t: 'news', text: ELSEWHERE[n]! }); }
    es.push(...watch(w)); return es;
  },
};
