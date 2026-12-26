// Labels of the instruments on the screens outside the deck. Everything the desk or a person says is in src/story/text.ts.
import type { Campaign, FileKind, UpgradeId } from '../../app/types';
import { extraFiles, KIT } from '../../story/campaign';
import { FILE_TEXT, LOST_LINES, MENU, PREPARE, READOUTS, STATION_PLAN, STATION_SILENT, TITLE, UPGRADE_TEXT } from '../../story/text';

export { THRESHOLD as STATION_DECK } from '../../story/decks/threshold';
export { endingLines, outcomeLines, personLine } from '../../story/text';
export { extraFiles, KIT };

export const W = {
  desk: 'THRESHOLD, DUTY DESK',
  title: { ...TITLE, confirmed: 'CONFIRMED', sure: 'ERASE THIS WATCH', back: 'KEEP IT' },
  approach: {
    contact: 'CONTACT', crew: 'ON THE MANIFEST', answer: 'ANSWERS', none: 'NONE',
    track: 'TRACK', surface: 'HEIGHT', speed: 'SPEED', climb: 'FALLING AT', hit: 'IMPACT IN', closest: 'CLOSEST APPROACH IN', last: 'LAST ORDER IN', window: 'TIME ABOARD',
    camera: 'CAMERA', telescope: 'TELESCOPE', from: 'FROM THE SHUTTLE', lens: 'FROM THE STATION, 1200 mm', lensShuttle: 'FROM THE SHUTTLE, 1200 mm', board: 'PREPARE TO BOARD', moon: 'MOON', station: 'THRESHOLD', lastMark: 'LAST ORDER', hitMark: 'IMPACT', lowMark: 'CLOSEST', turns: (n: number): string => `${n} TURNS`,
  },
  prepare: {
    ...PREPARE,
    roster: 'CREW LIST', plan: 'STATION PLAN', upgrades: 'CHANGES', none: 'None.', berth: 'EMPTY', emptyStore: 'Nothing left.',
    help: `Drag files into the suits. ${PREPARE.top}`, limit: (c: Campaign): string => (extraFiles(c) === 1 ? PREPARE.extra : PREPARE.extraTwo),
    full: 'This suit has what it may take.', stays: 'This file stays with the suit.', short: 'Three can go. Choose from the crew list.',
    dead: 'DEAD', standing: 'STANDING', suit: 'SUIT', ready: 'READY', topMark: 'TOP',
    walk: 'WALK', lamp: 'LAMP', air: 'AIR', yes: 'YES', no: 'NO', rounds: 'ROUNDS', officer: 'DUTY OFFICER', post: 'ON POST', overdue: PREPARE.relief.split('. ').pop() ?? '', aboard: 'GUESTS ABOARD',
  },
  outcome: {
    docking: 'BERTHING', home: 'HOME', dead: 'NOT HOME', joined: 'FOUND ALIVE', people: 'PEOPLE', files: 'TO THE STORE', noFiles: 'Nothing.', noOne: 'Nobody.', guests: 'GUESTS', walked: 'On the station now:', noGuests: 'None known.', caged: 'In the cage:', on: 'CONTINUE',
    docked: 'DOCKED', burned: 'PUT DOWN', lost: 'LOST', log: 'LOG',
  },
  protocol: { cage: 'CAGE', reading: 'READING guest', line: (n: number): string => `LINE ${n} OF ${READOUTS.length}`, choice: 'ONE CHANGE CAN BE MADE. IT IS PERMANENT.', close: 'CLOSE' },
  black: { folder: 'DUTY OFFICE', again: TITLE.another },
  lost: { lines: LOST_LINES, again: TITLE.fresh },
  menu: { ...MENU, head: 'DESK', volume: 'VOLUME', quality: 'PICTURE', brightness: 'BRIGHTNESS', calm: 'REDUCED MOTION', full: 'FULL SCREEN', on: 'ON', off: 'OFF', q: { low: 'LOW', medium: 'MEDIUM', high: 'HIGH' }, sureRestart: 'START THIS SHIP OVER', sureQuit: 'LEAVE NOW', scale: 'The third step from the left should just be visible.' },
};
export const fileText = (k: FileKind): string => FILE_TEXT[k].suit;
export const upgradeText = (id: UpgradeId): readonly [string, string] => [UPGRADE_TEXT[id].name, UPGRADE_TEXT[id].line];
/** What the plan says about each module. */
export function planState(c: Campaign): (room: string) => string {
  const silent = c.ship >= 3 ? STATION_SILENT : STATION_PLAN;
  return (room) => silent.find((r) => r.room === room)?.state ?? '';
}
