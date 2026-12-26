// Every word the game says outside the rules. Plain statements. The desk's own line is always empty, and nobody says why.
import type { Campaign, ShipBrief, UpgradeId } from '../app/types';
import type { FileKind, Order, Result } from '../sim/types';
import { SHIPS } from './setups';
import type { ShipId } from './setups';

// ---------------------------------------------------------------- the first minute

export const TITLE = {
  name: 'ARRIVAL PROTOCOL',
  place: 'THRESHOLD QUARANTINE STATION. LUNAR ORBIT.',
  item: 'ITEM 1. DUTY OFFICER ON POST.',
  confirm: 'CONFIRM',
  resume: 'CONTINUE',
  fresh: 'NEW WATCH',
  another: 'ANOTHER WATCH',
};
/** The station plan: what the desk is told about each module. The duty office stays like this until the last mission. */
export const STATION_PLAN: readonly { room: string; name: string; state: string }[] = [
  { room: 'airlock', name: 'DOCKING NODE', state: 'CLEAR.' },
  { room: 'spine', name: 'SPINE', state: 'CLEAR.' },
  { room: 'quarantine', name: 'QUARANTINE WARD', state: 'EMPTY.' },
  { room: 'cabins', name: 'CABINS', state: 'SIX BERTHS.' },
  { room: 'galley', name: 'GALLEY', state: 'CLEAR.' },
  { room: 'plant', name: 'PLANT', state: 'RUNNING.' },
  { room: 'office', name: 'DUTY OFFICE', state: 'SEALED. NO FEED.' },
];
export const STATION_SILENT: readonly { room: string; state: string }[] = [
  { room: 'airlock', state: 'NO ANSWER.' }, { room: 'spine', state: 'NO ANSWER.' }, { room: 'quarantine', state: 'NO ANSWER.' }, { room: 'cabins', state: 'NO ANSWER.' },
  { room: 'galley', state: 'NO ANSWER.' }, { room: 'plant', state: 'RUNNING.' }, { room: 'office', state: 'SEALED. NO FEED.' },
];

// ---------------------------------------------------------------- the ships

const BRIEFS: Record<ShipId, ShipBrief> = {
  kestrel: {
    id: 'kestrel', ship: 'KESTREL', kind: 'Ice tug', crew: 4, silent: 'Silent for 131 days', pass: 'She hits the Moon on this pass.',
    lines: [
      'Last message: a pressure alarm in the tank hold.',
      'Every processor aboard has the file guest.',
      'Four on the manifest. One cabin still holds air.',
      'Two suits are standing.',
      'Reach the helm. Dock her here, or burn and put her down.',
    ],
  },
  'anna-merrill': {
    id: 'anna-merrill', ship: 'ANNA MERRILL', kind: 'Ore carrier', crew: 6, silent: 'Silent for 204 days', pass: 'She hits the Moon on this pass.',
    lines: [
      'Last message: a storm warning, acknowledged.',
      'Two ways forward: the port gallery and the ore hold.',
      'The gallery has windows. The Sun comes round.',
      'Bodies near a guest do not stay down.',
      'Station: the tray outside the duty office was not collected.',
    ],
  },
  tallow: {
    id: 'tallow', ship: 'TALLOW', kind: 'Hospital tender', crew: 9, silent: 'Silent for 88 days', pass: 'She hits the Moon on this pass.',
    lines: [
      'Last message: a request for scrubbers.',
      'The ward is sealed from inside. Three people are breathing.',
      'The rest of the ship has almost no air.',
      'The three have suits. The suits are empty.',
      'Station: relief for the duty officer is overdue.',
    ],
  },
  threshold: {
    id: 'threshold', ship: 'THRESHOLD', kind: 'Quarantine station', crew: 7, silent: 'Silent for 6 hours', pass: 'She has stopped holding her orbit.',
    lines: [
      'No answer at the docking node.',
      'Everything that docked is aboard.',
      'The helm is in the duty office.',
      'Duty office: sealed. No feed.',
      'The desk is still sending.',
    ],
  },
};
/** `clock` comes from the mission set-up; a turn is 30 seconds. */
export function briefFor(c: Campaign, clock: number): ShipBrief {
  const b = BRIEFS[SHIPS[Math.min(c.ship, SHIPS.length - 1)]!], minutes = clock / 2;
  const more = c.ship === 3 && c.docked.length ? [`Guests let in by docking: ${c.docked.length}.`] : [];
  const lines = c.watch > 1 && c.ship < 3 ? [b.lines[0]!, `Watch ${c.watch}. One more standing. One turn less.`, ...b.lines.slice(2, 4)] : [...b.lines];
  return { ...b, crew: b.crew + (c.watch > 1 && c.ship < 3 ? 1 : 0), pass: `${b.pass} ${clock} turns, ${minutes} minutes.`, lines: [...lines, ...more] };
}

// ---------------------------------------------------------------- files, orders, changes

export const FILE_TEXT: Record<FileKind, { room: string; suit: string }> = {
  light: { room: 'The room is lit.', suit: 'Helmet lamp. It lights five tiles, and the one who wears it.' },
  air: { room: 'Pressure. People breathe. Sound travels.', suit: 'Breathes in vacuum.' },
  motor: { room: 'Does nothing here.', suit: 'Three more tiles for each walk.' },
  eye: { room: 'Camera. The room stays in sight and in reach.', suit: 'Sees suits in the dark, five tiles.' },
  lock: { room: 'The doors are sealed.', suit: 'The joints seal. It loses its next turn.' },
  guest: { room: 'The room is held.', suit: 'The suit is standing.' },
};
export const ORDER_TEXT: Record<Order, { name: string; does: string; costs: string }> = {
  dock: { name: 'DOCK', does: 'Threshold takes her. Everyone and everything aboard comes home.', costs: 'Every guest not in the cage walks onto the station.' },
  burn: { name: 'BURN', does: 'She goes down on the Moon. Get everyone to the airlock.', costs: 'Only what is in the airlock comes home. Aft is down.' },
};
export const HELM = { question: 'ONE ORDER. IT CANNOT BE CHANGED.', ride: 'RIDE IN', none: 'NO ORDER GIVEN.' };
export const UPGRADE_TEXT: Record<UpgradeId, { name: string; line: string }> = {
  round: { name: 'THIRD ROUND', line: 'Three rounds a mission each, not two.' },
  cage: { name: 'SECOND CAGE', line: 'The cage holds two guests.' },
  file: { name: 'SECOND FILE', line: 'Each person takes two files from the store.' },
  burn: { name: 'LONGER BURN', line: 'Seven turns to reach the airlock, not five.' },
  reach: { name: 'LONGER REACH', line: 'Files move over four tiles, not three.' },
  lamp: { name: 'BETTER LAMPS', line: 'Helmet lamps light seven tiles, not five.' },
};
export const MENU = { resume: 'RESUME', restart: 'RESTART THIS SHIP', quit: 'LEAVE THE DESK', hint: 'The watch is saved every turn.' };
export const PREPARE = { team: 'THREE GO ABOARD.', store: 'STORE', kit: 'Every suit has light, motor and air.', extra: 'One file each from the store.', extraTwo: 'Two files each from the store.', top: 'The top file is taken first.', go: 'BOARD', relief: 'DUTY OFFICER: ON POST. RELIEF: OVERDUE.' };

// ---------------------------------------------------------------- the Protocol

/** One line for each guest brought home in the cage, in this order. {confirmed} is the moment the player pressed the first button. */
export const READOUTS: readonly string[] = [
  'guest. TYPE: CHECKLIST. SIX ITEMS. RUNS UNTIL EVERY ITEM IS PASSED.',
  'ITEM 3. ALL CREW ON THE MANIFEST PRESENT AT THE AIRLOCK, STANDING.',
  'ITEM 3. NOTE: CREW WHO CANNOT STAND ARE TO BE HELPED TO STAND.',
  'ITEM 3. RESULT: NOT PASSED. ON THE MANIFEST: 6. PRESENT: 4. REPEATING.',
  'ITEM 3. NOTE: IF THE COUNT IS SHORT, ANYONE ABOARD MAY COMPLETE IT.',
  'SENT AHEAD TO ALL RETURNING SHIPS, TO SAVE TIME ON ARRIVAL. SENDER: THRESHOLD.',
  'ITEM 1. DUTY OFFICER ON POST. NOTE: AN EMPTY POST IS TO BE FILLED.',
  'ITEM 1. RESULT: PASSED. CONFIRMED FROM THE POST, {confirmed}.',
];
/** Shown once, when one of ours first stands at the helm of TALLOW. */
export const TALLOW_HELM: readonly string[] = [
  'ARRIVAL PROTOCOL. REVISION 9.',
  '1. DUTY OFFICER ON POST.',
  '2. SHIP ANSWERS THE ROLL.',
  '3. ALL CREW ON THE MANIFEST PRESENT AT THE AIRLOCK, STANDING.',
  '4. FILES ABOARD COUNTED AND SIGNED.',
  '5. NOBODY UNACCOUNTED FOR.',
  '6. SHIP RELEASED TO DOCK.',
  'STARTS BY ITSELF. REPEATS UNTIL PASSED.',
  'SENT AHEAD TO ALL RETURNING SHIPS, 2092-10-14.',
  'SIGNED: THRESHOLD, DUTY OFFICE.',
];
/** Shown when the duty office is first seen into. */
export const officeLines = (c: Campaign): string[] => [
  'DUTY OFFICE.',
  'ONE SUIT, SEATED. eye, light, guest.',
  'THE TAPE HAS NO NAME ON IT.',
  `ITEM 1. RESULT: PASSED. ${c.confirmedAt || '2092-10-14 03:10'}.`,
];
export const LAST_CHOICE = {
  black: 'Take guest out of this folder.',
  home: 'Put dock in the helm. Threshold goes to Earth.',
};

// ---------------------------------------------------------------- outcomes, endings, log

const list = (names: readonly string[]): string => names.map((n) => n.split(',')[0]).join(', ');
const count = (n: number, one: string, many: string): string => (n === 1 ? `One ${one}` : `${n} ${many}`);

/** light, light, eye: "2 light, eye". */
export const tally = (files: readonly FileKind[]): string => [...new Set(files)].map((k) => { const n = files.filter((f) => f === k).length; return n > 1 ? `${n} ${k}` : k; }).join(', ');

export function outcomeLines(brief: ShipBrief, r: Result, change: { home: string[]; dead: string[]; joined: string[]; files: FileKind[] }): string[] {
  const out: string[] = [];
  if (brief.id === 'threshold') out.push(r.end === 'lost' ? 'Contact with the team ended inside Threshold.' : 'The team is clear of Threshold.');
  else if (r.end === 'docked') out.push(`${brief.ship} is docked at Threshold.`);
  else if (r.end === 'burned') out.push(change.home.length ? `${brief.ship} went down on the night side. The shuttle was clear of her.` : `${brief.ship} went down on the night side.`);
  else out.push(change.dead.length ? `Contact with ${brief.ship} ended. Nobody called back.` : `${brief.ship} was lost.`);
  if (change.home.length) out.push(`Home: ${list(change.home)}.`);
  if (change.dead.length) out.push(`Not home: ${list(change.dead)}.`);
  if (change.joined.length) out.push(`Found alive: ${list(change.joined)}. ${change.joined.length === 1 ? 'Asks' : 'They ask'} to be put on the list.`);
  if (change.files.length) out.push(`To the store: ${tally(change.files)}.`);
  if (r.docked.length) out.push(`${count(r.docked.length, 'guest', 'guests')} came aboard with her. ${r.docked.length === 1 ? 'It is' : 'They are'} on the station.`);
  if (r.caged) out.push(`${count(r.caged, 'guest', 'guests')} in the cage.`);
  return out;
}
export const LOST_LINES: readonly string[] = ['Nobody is left on the list.', 'Four more ships are on approach.', 'The duty officer is on post.'];

export function endingLines(which: 'black' | 'home', c: Campaign): string[] {
  const who = c.roster.filter((p) => p.status === 'ready').map((p) => p.name.split(',')[0]!), a = who[0] ?? 'SHUTTLE', b = who[1] ?? a;
  return which === 'black'
    ? [
      `${a}: It let go. The suit just folded.`,
      `${b}: Cold. A year at least. Longer than the ships.`,
      `${a}: Then who was on the desk?`,
      'DESK:',
      `${a}: We are leaving. Shuttle is clear.`,
      'Threshold came down on the far side 52 minutes later.',
      'No ship has arrived standing since.',
    ]
    : [
      `${a}: We are in the shuttle. Desk, come out. There is room.`,
      'DESK:',
      `${b}: Desk.`,
      'DESK:',
      'Threshold left lunar orbit on time. Aboard: 1.',
      'ITEM 1. DUTY OFFICER ON POST. PASSED.',
      'The Protocol was sent ahead to Earth, to save time on arrival.',
      'ITEM 3. WAITING FOR THE MANIFEST.',
    ];
}

export function logLine(e: Campaign['log'][number]): string {
  const end = e.end === 'docked' ? 'DOCKED' : e.end === 'burned' ? 'PUT DOWN' : 'LOST';
  return `${e.ship}. ${end}.` + (e.home.length ? ` HOME: ${list(e.home)}.` : '') + (e.dead.length ? ` NOT HOME: ${list(e.dead)}.` : '') + (e.joined.length ? ` FOUND: ${list(e.joined)}.` : '');
}
/** Under a name on the crew list. */
export const personLine = (p: Campaign['roster'][number]): string =>
  p.status === 'ready' ? `${p.job}, ${p.missions === 0 ? 'no ships' : p.missions === 1 ? 'one ship' : `${p.missions} ships`}` : p.status === 'standing' ? `standing, ${p.since ?? ''}` : `dead, ${p.since ?? ''}`;
