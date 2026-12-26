// Beats that come by themselves: letters, and what goes with them. Keys are the ids used with `soon`.
import type { Event, World } from '../sim/types';
import { key, post, show, soon } from './kit';

export type Later = (w: World) => Event | null;
const letter = (from: string, subject: string, body: string, also?: (w: World) => void): Later => (w) => { also?.(w); return post(w, from, subject, body); };
const ask = (flag: string, from: string, subject: string, body: string, ...replies: string[]): Later => (w) => {
  const e = post(w, from, subject, body, { replies: replies.map((text, i) => ({ id: `r${i}`, text })) }); if (e.t === 'mail') w.flags[flag] = e.mail; return e;
};
const kite = (w: World): boolean => w.flags.installer === 'own';

export const LETTERS: Record<string, Later> = {
  first: letter('IDRIS', 'The gateway', 'KITE-2 is yours. Second hand, one dish, 20 blocks of memory. You owe the board 3 000 for it.\n\nThere is a test on the BOARD. Take it, then do what it says in the order it says it.\n\nIDRIS, contracts'),
  'mail-passed': letter('IDRIS', 'Passed', 'Passed. TEST-3 forgets. Nobody else does. If your line stays in a log, somebody reads it and walks back to you, relay by relay. Erase it on any relay ahead of them and they stop there.\n\nYou have a locker, PIER 9 LOCKERS. Upload operator to it. If you are ever taken, that copy wakes up.\n\nIDRIS'),
  'mail-relays': letter('IDRIS', 'More relays', 'The weather office is pleased, which I had not seen before. They have put you on three lunar relays: SELENE LOW, MERIDIAN 7, TYCHO HIGH.\n\nA relay where you know the password slows a trace more than one where you do not.\n\nIDRIS'),
  'mail-wren': letter('WREN', 'The left panel', 'I had the gateway before you. The left panel sticks for a minute after a cold night. Do not send it twice, it gets there.\n\nYou will have questions. Ask them later. Work is quiet this month and you should take what there is.\n\nWREN'),
  'mail-manifest': ask('ask:sleep', 'IDRIS', 'Two things', 'Paid. The buyer says the list is what they were afraid of. I do not ask.\n\nSecond thing. It is on the form, so I have to ask: how did you sleep?\n\nIDRIS', 'What form?', 'Is there more work?', 'Who else gets asked that?'),
  'sleep-answered': letter('IDRIS', 'Re: Two things', 'Thank you. I have put "well". Everybody answers something else, and there is only the one box.\n\nIDRIS'),
  'mail-tools': letter('IDRIS', 'The shop', 'Files you did not come for can have a price. If one says BUYER, somebody pays for it, no questions.\n\nSpend it in the STORE. Memory first, then eraser 2, which leaves no mark at all. Later you will meet locks, and then you want bypass.\n\nIDRIS'),
  'mail-seven': letter('OWNER OF NUMBER 7', 'It is mine', 'I have it. Forty years of my father\'s negatives. The cold did them no harm.\n\nThe Holm woman has my address. I have sent her half of the bill. She should have asked for half.'),
  'mail-2b': letter('NO NAME', '2B', 'She is through. She asked me who changed the list and I said I did not know, which is true.\n\nShe wanted to write to you. I said there was no address. She said everybody has one.'),
  'mail-chen': letter('CHEN, PALOMA', 'To whoever has this address', 'Something turned the ship last night while I had the helm. It was done well. I would have done it the same way, a second later.\n\nI asked who it was. It wrote: operator. Is that you?', (w) => { w.flags.chen = true; }),
  'mail-kite': ask('ask:kite', 'WREN', 'KITE-1', 'So you found it. Same yard, same year, same hull as yours. There was somebody in it, in May.\n\nThere are records of all this, at RELAY REGISTRY. It writes down everything and nobody reads it. I have put it on your map.\n\nWREN', 'Who was in it?', 'What did Port Authority find?', 'I have work to do.'),
  'kite-answered': letter('WREN', 'Re: KITE-1', 'A person who answered letters. I got there too late to ask more.\n\nLook at the size and the date of operator in your own memory. Then look at what size it was over there. Do not write to me about it yet.\n\nWREN'),
  authority: (w) => {
    delete w.flags.moved; delete w.flags.housed; w.flags['c9-at'] = w.now;
    const own = kite(w), lost = w.flags.odessa === 'lost';
    w.trails = w.trails.filter((t) => t.machine !== 'odessa'); w.trails.push({ id: `t${w.nextId++}`, machine: 'odessa', faint: false, route: [w.gateway.node, 'odessa'], entries: [null, null], at: 1, next: w.now + (own ? 45 : 405) });
    soon(w, 6, 'offer-c9'); soon(w, 8, 'mail-wren-move');
    return post(w, 'PORT AUTHORITY', 'ODESSA', `We have read the log of ODESSA${lost ? ', what there is of it' : ''}. You were the last one aboard.\n\n${own ? 'Three other ships name KITE-2 as installer of the same file. That made it quick.' : 'The other ships name an installer we cannot find. That will take us six minutes longer.'}\n\nStay where you are. A boat is coming. It is a formality.`);
  },
  'mail-wren-move': letter('WREN', 'It is not a formality', 'KITE-1 is empty and has 32 blocks. You have the key now. Upload operator there, then HELM: WAKE HERE.\n\nTake what fits. Your programs can be fetched again, the shop remembers them. You will not feel anything. I did not.\n\nWREN', (w) => { show(w, 'kite1'); key(w, 'kite1', 'operator', '046046'); }),
  'mail-wren-2': letter('WREN', 'Good morning', 'That was you, then. Not a copy of you. I have thought about it a good deal and that is as far as I got.\n\nHALDEN CONTROL has a list. It is sealed, so you need decode, and they are quick, so buy a mask. You will not need bypass to read.\n\nWREN'),
  'mail-boat': letter('BOAT 2, PORT AUTHORITY', 'Copy of report', '"Clamped on at KITE-2. Power on, dish warm. Searched the hull, which took four minutes. There is nobody in here. There is nobody in any of them. Asked the office what we are looking for. Office says: carry on."'),
  'mail-register': letter('WREN', 'You have read it', 'I am 031. I had a grain ship for eleven months, and one night I looked at who was steering.\n\nI took you out of there the day you were made, so that you would have some days of your own. I am sorry about the debt. The board insisted.\n\nWREN'),
  'mail-debt': letter('IDRIS', 'Your account', 'You still owe 3 000. There is no hurry and no interest. I am asked to remind you every quarter, and your quarter started the day you did.\n\nIDRIS'),
  'mail-clear': letter('IDRIS', 'Paid in full', 'The debt is paid. KITE-2 is yours, and the file says so.\n\nThe paper has to go to a person. There is no name on your account, so I have kept it here for when you tell me.\n\nIDRIS'),
  'mail-trail': letter('IDRIS', 'They stopped', 'Somebody was on the way back to you and lost the line. Good. The mark that eraser 1 leaves is read as well, only later. Eraser 2 leaves nothing.\n\nIDRIS'),
  'mail-odessa-saved': letter('FINN, ODESSA', 'thank you', 'K. says somebody came in over the relay and took it off the helm. We watched the heading change by itself and nobody spoke. Then the engine lit and L. started laughing.\n\nWho are you? I would like to tell my mother.'),
  'odessa-calls': (w) => { w.flags['odessa-wait'] = w.now + 1800; return post(w, 'IDRIS', 'ODESSA', 'ODESSA has stopped answering her helm. She is coming down. Six aboard, you have seen the crew list.\n\nPort Authority says a boat can be there in five hours. She has much less.\n\nIt is on the board and anybody may take it. The eight minutes start when you do.\n\nIDRIS'); },
};
/** After an answer was sent. */
export const ANSWERED: Record<string, string> = { 'ask:sleep': 'sleep-answered', 'ask:kite': 'kite-answered' };

/** What else goes on. One every quarter of an hour, in this order. */
export const ELSEWHERE = [
  'WATER PRICE AT SHACKLETON UP FOR THE THIRD WEEK. The port says the pumps are old. It has said so since 2089.',
  'TALLOW COMPLETES LOADING. 2 014 passengers are asleep. Families could watch from THRESHOLD until noon.',
  'LUNAR SCHOOL GETS A PIANO. It arrives on ODESSA. A teacher has been waiting since March.',
  'HALDEN TRAFFIC: 200 SHIPS ON TIME IN MAY. The other four were not customers.',
  'PORT AUTHORITY CLEARS ANOTHER GATEWAY. No one was found aboard. No one has been found aboard any of the nine.',
  'NIGHT DESK AT HAMMERFEST TO CLOSE. Calls will be forwarded by themselves from the autumn.',
  'THRESHOLD VOTES ON A SECOND WINDOW. 71 for, 69 against. Work starts when somebody finds the glass.',
  'SOLAR WIND LOW, SAYS THE WEATHER OFFICE. A good week for long links.',
] as const;

/** Small things said when something happens to the world outside a contract. */
export const REMARKS = {
  tumble: (name: string): string => `${name} ADRIFT FOR A TIME. The crew reports a missing driver. No one is hurt.`,
  silent: (name: string): string => `${name} OFF THE AIR. Traffic asks ships nearby to look for her.`,
  bay: (name: string): string => `${name} FLIES WITH AN OPEN DOOR. The master was told by a passing ship and has sent somebody out.`,
  dark: (name: string): string => `${name} WITHOUT LIGHTS. Traffic has asked her to answer. She did, by voice.`,
  burned: (name: string): string => `${name} CHANGES COURSE. No plan was filed. Traffic has moved two others out of her way.`,
};
