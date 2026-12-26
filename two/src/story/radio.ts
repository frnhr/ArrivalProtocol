import type { Event, State, Unit } from '../sim/types';
import { mix } from './random';

/** `from` is a surname, or DESK with an empty text: the desk's line opens and nothing is on it. */
export interface RadioLine { from: string; text: string }
/** Keep one per mission (it is plain data and may be saved). */
export interface RadioMemory { used: string[]; lastTurn: number; asked: boolean }
export const newRadio = (): RadioMemory => ({ used: [], lastTurn: 0, asked: false });

const LINES = {
  boardkestrel: ['Inner door is shut. We can open it from here.', 'We are in. It is quiet.'],
  'boardanna-merrill': ['Two doors forward. Your call, desk.'],
  boardtallow: ['No pressure past this door. Suits only.'],
  boardthreshold: ['Node is lit. Nobody came to the door.'],
  body: ['{name} is on the tape. Dead a while.', 'Found {name}. Sitting against the wall.', '{name}. Frost on the inside of the visor.', 'This is {name}. No movement. No guest.'],
  first: ['One standing. Far end.', 'I have a suit on its feet. It is not moving.', 'There. Upright. Lamp on.'],
  see: ['Another one. {name}.', '{name} is standing.', 'I see {name}. On their feet.'],
  aware: ['It turned its head.', 'It knows.', 'It is looking at me.', 'Head came round. Just the head.'],
  taken: ['It took my {file}.', 'My {file} is gone. It just reached in.', 'Lost {file}. I am all right.', 'It has my {file}.'],
  takenlight: ['Lamp is out. It took the light.', 'I am dark.'],
  takenair: ['It has my air.', 'Air is gone. Counting.'],
  steal: ['Got it.', 'Took its {file}. It did not mind.', '{file}. Mine now.'],
  shothit: ['Hit. It is still up.', 'Two files gone. It did not even step back.'],
  shotfall: ['Down. {name} is down.', 'It folded. Boots are still holding.'],
  shotmiss: ['Missed.', 'Missed. One less.'],
  heard: ['They heard that.', 'That went through the whole deck.'],
  pulled: ['guest is out. {name} just stopped.', 'It let go of {name}.', 'I have it. It stopped with one foot up.'],
  signours: ['{name}, stop. Stop walking.', 'It is in {name}. We have three turns.'],
  signbody: ['{name} just stood up.', 'The body is moving. {name}. Moving.'],
  back: ['I am back. How long was that?', 'I could hear all of you. I could not stop.'],
  breath3: ['No air. I have three turns.', 'Suit is empty. Hurry, please.'],
  breath1: ['Last of it now.', 'Desk. Now.'],
  deadair: ['{name} is gone. No air.'],
  deadguest: ['We lost {name}. The suit is still walking.'],
  deadleft: ['{name} did not make the door.'],
  vent: ['Pressure is gone. Everything stopped for a second.', 'Vented. My ears.'],
  hear: ['Footsteps. {room}.', 'Something is walking in {room}.', 'I can hear boots. {room}.'],
  lost: ['Lost sight of it.', 'It was right there.'],
  called: ['One of them is walking to the airlock.', 'That one is going aft. As if it was called.'],
  join: ['{name}. I can walk. Which way?', 'I am {name}. Is it over?', '{name}. I have been listening to them for weeks.'],
  dock: ['Threshold has her. We ride in.', 'Docking. Everyone comes, then.'],
  burn: ['Engines are lit. Aft is down. Move.', 'She is going down. Airlock, now.'],
  sun: ['Sun is on the windows. I can see all of it.', 'Light. We are in the open here.'],
  clock3: ['Three turns, desk. Where do you want us?', 'She is getting close. I can see craters.'],
  office: ['There is somebody in the chair.', 'One in the chair. Sitting down. They never sit.'],
} as const;
type Key = keyof typeof LINES;

/** Asked once a mission in a quiet moment. The answer line opens and stays empty. */
const ASK: readonly (readonly [string, string])[] = [
  ['How are you holding up, desk?', 'Copy. Moving.'],
  ['Desk, have you eaten today?', 'Right. Back to it.'],
  ['You have been on since we left the node, desk. Is someone relieving you?', 'All right.'],
  ['Desk, when this is done, come down to the galley. I have never seen you.', 'Think about it.'],
];

const surname = (n: string): string => n.split(',')[0]!;
/** Words from your people for what just happened: at most two lines, often none. `mission` counts from 0 over the campaign. */
export function radio(s: State, events: readonly Event[], memory: RadioMemory, mission = 0): { lines: RadioLine[]; memory: RadioMemory } {
  const m: RadioMemory = { used: [...memory.used], lastTurn: memory.lastTurn, asked: memory.asked };
  const unit = (id: string | null | undefined): Unit | undefined => s.units.find((u) => u.id === id);
  const crew = s.units.filter((u) => u.kind === 'crew');
  const roll = (n: number, salt: number): number => mix(s.seed, s.turn, m.used.length, salt) % n;
  const speaker = (not?: string): string | null => { const c = crew.filter((u) => u.id !== not); return c.length ? surname(c[roll(c.length, 5)]!.name) : null; };
  const found: { weight: number; line: RadioLine }[] = [];
  const say = (weight: number, key: Key, from: string | null | undefined, o: { name?: string | undefined; file?: string; room?: string } = {}): void => {
    if (!from) return;
    const fresh = LINES[key].filter((_, i) => !m.used.includes(key + i));
    if (!fresh.length) return;
    const raw: string = fresh[roll(fresh.length, weight)]!;
    m.used.push(key + (LINES[key] as readonly string[]).indexOf(raw));
    const name = o.name ? surname(o.name) : 'It';
    const text = raw.replaceAll('{name}', name).replaceAll('{file}', o.file ?? '').replaceAll('{room}', o.room ?? '');
    found.push({ weight, line: { from, text: text[0]!.toUpperCase() === text[0] || raw.startsWith('guest') || raw.startsWith('{file}') ? text : text[0]!.toUpperCase() + text.slice(1) } });
  };
  const nameOf = (id: string): string | undefined => { const u = unit(id); return u?.name ? u.name : undefined; };
  const by = (id: string | null): string | null => { const u = unit(id); return u?.kind === 'crew' ? surname(u.name) : speaker(); };

  if (s.turn === 1 && !m.used.some((k) => k.startsWith('board'))) {
    const key = `board${s.deck.id}`;
    if (key in LINES) say(3, key as Key, crew[0] ? surname(crew[0].name) : null);
  }
  for (const e of events) {
    if (e.t === 'see' && e.first) {
      const u = unit(e.who);
      if (u?.still) say(20, 'office', by(e.by));
      else if (u?.kind === 'body') say(4, 'body', by(e.by), { name: u.name });
      else if (u?.kind === 'standing') say(9, m.used.some((k) => k.startsWith('first')) ? 'see' : 'first', by(e.by), { name: u.name });
    } else if (e.t === 'aware') say(8, 'aware', by(e.of));
    else if (e.t === 'file' && e.how === 'taken' && 'unit' in e.from) {
      const who = unit(e.from.unit), k = e.file.kind;
      say(12, k === 'light' ? 'takenlight' : k === 'air' ? 'takenair' : 'taken', who ? surname(who.name) : null, { file: k });
    } else if (e.t === 'file' && e.how === 'steal') { if (e.file.kind !== 'guest') say(2, 'steal', by(e.by), { file: e.file.kind }); }
    else if (e.t === 'shot') {
      const down = events.some((x) => x.t === 'fall' && x.who === e.target);
      if (e.hit && !down) say(7, 'shothit', by(e.who));
      if (e.hit && down) say(10, 'shotfall', by(e.who), { name: nameOf(e.target) });
      if (!e.hit) say(7, 'shotmiss', by(e.who));
      if (e.heard.length > 1) say(6, 'heard', speaker(e.who));
    } else if (e.t === 'fall' && e.why === 'pulled') say(10, 'pulled', speaker(), { name: nameOf(e.who) });
    else if (e.t === 'sign') { const u = unit(e.who); say(15, u?.alive != null ? 'signours' : 'signbody', speaker(e.who), { name: u?.name }); }
    else if (e.t === 'back') say(14, 'back', by(e.who));
    else if (e.t === 'breath' && e.left !== null) { if (e.left >= 3) say(13, 'breath3', by(e.who)); else if (e.left <= 1) say(16, 'breath1', by(e.who)); }
    else if (e.t === 'dead' && unit(e.who)?.ours) say(18, `dead${e.why}` as Key, speaker(e.who), { name: nameOf(e.who) });
    else if (e.t === 'vent') say(6, 'vent', speaker());
    else if (e.t === 'hear') say(3, 'hear', speaker(), { room: s.deck.rooms.find((r) => r.id === e.room)?.name.toLowerCase().replace(/^/, 'the ') ?? 'the next room' });
    else if (e.t === 'lost') say(3, 'lost', speaker());
    else if (e.t === 'called' && unit(e.who)?.found) say(5, 'called', speaker());
    else if (e.t === 'join') { const u = unit(e.who); say(13, 'join', u ? surname(u.name) : null, { name: u?.name }); }
    else if (e.t === 'order') say(17, e.order, speaker());
    else if (e.t === 'sun' && e.lit) say(4, 'sun', speaker());
    else if (e.t === 'turn' && e.whose === 'ours' && e.clock === 3 && s.order === null) say(11, 'clock3', speaker());
  }
  found.sort((a, b) => b.weight - a.weight);
  const near = s.turn === m.lastTurn;
  const lines = found.filter((f) => f.weight >= (near ? 7 : 3)).slice(0, near ? 1 : 2).map((f) => f.line);
  const quiet = !lines.length && !found.length && events.some((e) => e.t === 'turn' && e.whose === 'ours') && s.turn >= 3
    && crew.length > 0 && crew.every((c) => c.breath === null) && !s.units.some((u) => u.kind === 'standing' && u.aware && u.found);
  if (quiet && !m.asked) {
    const [q, after] = ASK[mission % ASK.length]!, from = speaker()!;
    m.asked = true;
    lines.push({ from, text: q }, { from: 'DESK', text: '' }, { from, text: after });
  }
  if (lines.length) m.lastTurn = s.turn;
  return { lines, memory: m };
}
