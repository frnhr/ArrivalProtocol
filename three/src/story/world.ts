// Where everything is and what is written on it. The map is 1000 x 560. Nodes that share a ring share a period, so they keep their distance and their names never meet.
import { BLOCKS, PERIOD, START } from '../sim/balance';
import type { Body, Id, Machine, Node, Part, Path, World } from '../sim/types';
import { blob, course, data, drivers, folder, machine, node, operator, program, seen, text, user } from './kit';

const TURN = Math.PI * 2;
export const BODIES: Body[] = [{ id: 'earth', name: 'EARTH', at: [250, 290], r: 95, spin: TURN / 5400 }, { id: 'moon', name: 'MOON', at: [760, 270], r: 50, spin: TURN / 21600 }];
const HIGH_MOON = 155, LOW_MOON = 70, HIGH_EARTH = 195, LOW_EARTH = 112;
/** Ten places on the high lunar ring, six on the high Earth ring. */
const moonRing = (slot: number): Path => ({ t: 'orbit', round: 'moon', r: HIGH_MOON, period: PERIOD.highMoon, at: 2.2 + slot * TURN / 10 });
const earthRing = (slot: number): Path => ({ t: 'orbit', round: 'earth', r: HIGH_EARTH, period: PERIOD.highEarth, at: 0.9 + slot * TURN / 6 });
const lowMoon = (slot: number): Path => ({ t: 'orbit', round: 'moon', r: LOW_MOON, period: PERIOD.lowMoon, at: 0.4 + slot * TURN / 2 });
const lowEarth = (slot: number): Path => ({ t: 'orbit', round: 'earth', r: LOW_EARTH, period: PERIOD.lowEarth, at: -0.6 + slot * TURN / 4 });
const at = (x: number, y: number): Path => ({ t: 'point', p: [x, y] });

const RELAY = '#6d8ba8', FREIGHT = '#a38a62', AUTHORITY = '#7c8fb5', HALDEN = '#8fa39a', BANK = '#8a9a6a', CIVIL = '#6f9a9c', PASSENGER = '#a07f8c';

const nodes = (): Node[] => [
  node('gateway', 'gateway', 'KITE-2', { t: 'orbit', round: 'earth', r: 235, period: 28800, at: 0.75 }),
  // relays
  node('argo', 'relay', 'ARGO', lowMoon(0), true, true), node('selene', 'relay', 'SELENE LOW', lowMoon(1), false),
  node('meridian', 'relay', 'MERIDIAN 7', moonRing(0), false), node('tycho', 'relay', 'TYCHO HIGH', moonRing(5), false),
  node('canary', 'relay', 'CANARY 2', lowEarth(0), true, true), node('orkney', 'relay', 'ORKNEY', lowEarth(2)),
  node('atlas', 'relay', 'ATLAS HIGH', earthRing(0)), node('cormorant', 'relay', 'CORMORANT 3', earthRing(3)),
  node('east', 'relay', 'LAGRANGE EAST', at(525, 95), true, true), node('west', 'relay', 'LAGRANGE WEST', at(525, 445)),
  // what works
  node('test3', 'satellite', 'TEST-3', moonRing(1)), node('halcyon', 'satellite', 'HALCYON 4', { t: 'orbit', round: 'moon', r: 86, period: -4000000, at: 0 }, false),
  node('osprey', 'satellite', 'OSPREY', lowEarth(1), false), node('brightwater', 'satellite', 'BRIGHTWATER 2', lowEarth(3), false),
  node('kite1', 'satellite', 'KITE-1', at(905, 70), false), node('registry', 'satellite', 'RELAY REGISTRY', at(610, 515), false),
  node('pier9', 'depot', 'PIER 9', moonRing(9)), node('lockers', 'depot', 'PIER 9 LOCKERS', earthRing(1)),
  // ships
  node('odessa', 'ship', 'ODESSA', moonRing(3), false), node('marlene', 'ship', 'MARLENE', moonRing(2), false), node('bishop', 'ship', 'BISHOP', { t: 'orbit', round: 'marlene', r: 17, period: 900, at: 1 }, false),
  node('olga', 'ship', 'SAINT OLGA', moonRing(4), false), node('gannet', 'ship', 'GANNET', moonRing(7), false), node('paloma', 'ship', 'PALOMA', moonRing(8), false),
  node('lark', 'ship', 'LARK', earthRing(2), false), node('tallow', 'ship', 'TALLOW', at(640, 50), false),
  // stations and ground
  node('threshold', 'station', 'THRESHOLD', moonRing(6), false), node('settlement', 'station', 'CISLUNAR SETTLEMENT', earthRing(5), false),
  node('halden', 'station', 'HALDEN CONTROL', at(890, 485), false), node('dispatch', 'satellite', 'HALDEN DISPATCH', { t: 'orbit', round: 'halden', r: 34, period: 1500, at: 2.6 }, false),
  node('shackleton', 'ground', 'SHACKLETON GROUND', { t: 'ground', body: 'moon', at: 2.7 }, false), node('hammerfest', 'ground', 'HAMMERFEST GROUND', { t: 'ground', body: 'earth', at: 0.3 }, false),
];

const SHIP: Part[] = ['engine', 'gyro', 'lights', 'radio', 'panels'];

// Relays: easy password, nobody watches, a small folder with something of their own.
const RELAYS: readonly [Id, string, string, string, string, string][] = [
  ['argo', 'passage', 'shift.txt', '2088-10-19', 'J. Maro', 'Unmanned since 2088. I made the bunk before I left. It is still there if anybody needs it.'],
  ['selene', 'lowtide', 'fault.txt', '2092-08-30', 'service', 'Channel 4 drops out for nine seconds when the heater starts. Reported in 2089, 2090 and 2092.'],
  ['meridian', 'midday', 'visit.txt', '2093-02-11', 'service', 'Dish bearing greased. There was a glove floating by the mast, left hand, size 8. Not ours. Left it where it was.'],
  ['tycho', 'craters', 'visit.txt', '2092-12-04', 'service', 'Replaced panel 2. Eleven holes in the old one, all from the same side.'],
  ['canary', 'yellow', 'names.txt', '2080-03-22', 'D. Osei', 'CANARY 1 burned up in 2079. The people who built her asked for this one to have the same paint. You cannot see it from anywhere.'],
  ['orkney', 'harbour', 'fault.txt', '2091-05-06', 'service', 'Clock runs four seconds late. Do not correct it. Everything that talks to this relay has learned to expect it.'],
  ['atlas', 'shoulder', 'visit.txt', '2093-04-15', 'service', 'Found nothing wrong. The fault it reported was at the other end.'],
  ['cormorant', 'dryrock', 'traffic.txt', '2093-04-28', 'service', 'Asked in March who sends the same 2-block file to every freighter at 03:00. No answer. Asked again in April. Told not to ask.'],
  ['east', 'sunrise', 'shift.txt', '2087-07-01', 'P. Adair', 'From here both of them fit in one window. I used to charge the new ones a coffee to see it.'],
  ['west', 'sundown', 'shift.txt', '2089-01-12', 'P. Adair', 'They moved me here from LAGRANGE EAST. Same work, same pay. My wife still writes to the other one and they send it on.'],
];
const MODEL_OF = (n: Node): Machine => {
  const at = RELAYS.findIndex((x) => x[0] === n.id), r = RELAYS[at]!;
  return machine(n, {
    owner: 'RELAY UNION', tint: RELAY, model: 'relay-sat', notice: `${n.name}. Public relay. Connections are written down and kept for thirty days.`, accounts: [user('guest', r[1])], room: 16,
    folders: [folder('/sys', ...drivers('radio', 'gyro', 'panels')), folder('/desk', text(r[2], 1, r[3], r[4], r[5]), data('channels.dat', 1, '2093-06-11', n.name, [['channels', '64'], ['in use', `${19 + (at * 23) % 41}`], ['busiest', `${String((at * 7 + 3) % 24).padStart(2, '0')}:00`], ['kept to', '30 days']]))],
    log: [seen(-5400, null, 'daily check, passed')],
  });
};

const others = (by: (id: Id) => Node): Machine[] => [
  machine(by('test3'), {
    owner: 'CONTRACT BOARD', tint: '#5b8dc9', model: 'relay-sat', watch: 1, level: 1, accounts: [user('test', 'pencil')], room: 12, harmless: true,
    notice: 'TEST-3. Property of the board. Everybody who works for us began here. All callers are traced.',
    folders: [
      folder('/test', text('hello', 1, '2090-01-15', 'IDRIS', 'Hello. This is the file. Now the lights, and then your line in the log if there is time.'), text('names.txt', 1, '2093-05-30', 'IDRIS', 'Passed this year: 61. Still working: 38. Still paying: 52.')),
      folder('/sys', ...drivers('lights', 'radio', 'gyro')),
    ],
    log: [seen(-86400, 'atlas', 'signed in as test'), seen(-86350, 'atlas', 'traced, 51 s'), seen(-9000, 'orkney', 'signed in as test'), seen(-8975, 'orkney', 'traced, 24 s')],
  }),
  machine(by('halcyon'), {
    owner: 'LUNAR WEATHER OFFICE', tint: CIVIL, model: 'weather-sat', level: 1, accounts: [user('weather', 'cirrus')], room: 16,
    notice: 'HALCYON 4. Solar weather for the far side. Out of service since 2092-06-19.',
    folders: [
      folder('/sys', ...drivers('panels', 'lights', 'radio')),
      folder('/readings', data('last.dat', 1, '2092-06-19', 'HALCYON 4', [['wind', '412 km/s'], ['protons', 'rising'], ['spin', '0.0, then 11.3'], ['next reading', 'none']]), text('fault.txt', 1, '2092-06-19', 'HALCYON 4', 'gyro.drv: checksum wrong. Removed by self test. No replacement aboard. Retry in 60 s. Retries so far: 516 211.')),
    ],
    log: [seen(-31000000, 'argo', 'signed in as weather'), seen(-30999000, null, 'gyro.drv removed by self test')], body: { lights: false, panels: 'folded', tumble: 0.8 },
  }),
  machine(by('pier9'), {
    owner: 'PIER 9', tint: FREIGHT, model: 'depot', open: true, accounts: [user('public', '', 'user'), user('master', 'bollard')], watch: 1, level: 2, room: 60, pages: ['store'],
    notice: 'PIER 9. Public shelf. Copy what you need, nobody minds. The office is another matter. Old parts, no warranty. Do not ask what they came out of.',
    folders: [
      folder('/shelf', ...drivers('gyro', 'lights', 'heater', 'camera'), text('readme.txt', 1, '2092-08-01', 'harbour master', 'A driver is a part. No gyro.drv, no gyro, whatever is bolted to the frame. Upload it to /sys and look at HELM.')),
      folder('/office', data('berths.dat', 1, '2093-06-11', 'harbour master', [['1', 'MARLENE, arrives Friday'], ['2', 'free'], ['3', 'free, do not use'], ['4', 'BISHOP']]), text('lost.txt', 1, '2093-05-17', 'harbour master', 'One toolbox, green. One left shoe. One drawing of the station by a child, with names. It is on the wall in the office until somebody asks.')),
    ],
    log: [seen(-52000, 'shackleton', 'signed in as public, berth list read'), seen(-7200, 'west', 'signed in as public')], body: { cargo: 14 },
  }),
  machine(by('lockers'), {
    owner: 'PIER 9', tint: FREIGHT, model: 'depot', accounts: [user('118', 'wren')], room: 12,
    notice: 'PIER 9 LOCKERS. Rent is paid by the board until the end of the year. We do not look inside.',
    folders: [folder('/118', text('left.txt', 1, '2093-05-29', 'WREN', 'The gateway is yours now. The second panel sticks, give it a minute. There is room for a copy of you in here. Keep one.'), data('rent.dat', 1, '2093-06-01', 'PIER 9', [['paid by', 'the board'], ['until', '2093-12-31'], ['neighbours', '117 empty, 119 hums']]))], body: { cargo: 6 },
  }),
  machine(by('osprey'), {
    owner: 'OSPREY PICTURES', tint: CIVIL, model: 'relay-sat', watch: 1, level: 1, accounts: [user('desk', 'shutter')], room: 24,
    notice: 'OSPREY. Pictures of the ground for people who own some of it.',
    folders: [
      folder('/pictures', blob('coast-0611.img', 2, '2093-06-11', 'OSPREY', { worth: 220 }), blob('yard-0609.img', 3, '2093-06-09', 'OSPREY', { worth: 380 }), text('orders.txt', 1, '2093-06-08', 'desk', 'Mrs Lindqvist wants her roof again. That makes nine times. The roof is fine. I think she likes to see that somebody is home.')),
      folder('/sys', ...drivers('gyro', 'panels', 'lights', 'radio', 'camera')),
    ],
    log: [seen(-61000, 'settlement', 'invoice, paid')],
  }),
  machine(by('brightwater'), {
    owner: 'BRIGHTWATER SURVEY', tint: CIVIL, model: 'weather-sat', watch: 1, level: 2, accounts: [user('survey', 'estuary')], room: 24,
    notice: 'BRIGHTWATER 2. River levels, every six hours.',
    folders: [
      folder('/levels', data('rhine.dat', 1, '2093-06-11', 'survey', [['level', '2.14 m'], ['last year', '1.71 m'], ['warning', 'none']]), blob('model.dat', 3, '2093-05-02', 'survey', { worth: 420 }), text('note.txt', 1, '2093-04-19', 'R. Amsel', 'The insurers ask for the levels before the town does. I send both at the same minute. It is the only thing I decide here.')),
      folder('/sys', ...drivers('gyro', 'panels', 'lights', 'radio')),
    ],
  }),
  machine(by('kite1'), {
    owner: '', tint: '#5d6a78', model: 'gateway-sat', level: 2, accounts: [user('operator', '046046')], room: 36, notice: 'KITE-1. No owner is written here.',
    folders: [
      folder('/memory', text('operator.old', 1, '2093-05-27', '', '6 blocks, removed. Reason: found.'), text('notes.txt', 1, '2093-05-26', '046', 'I get letters that ask how I slept. I answer them. I looked today for when I last did, and there is no file with that date.'), blob('threshold.key', 1, '2093-05-25', '046', { worth: 500 })),
      folder('/sys', ...drivers('radio')),
    ],
    log: [seen(-1300000, 'hammerfest', 'arrival.sys, sent to THRESHOLD'), seen(-1210000, null, 'clamp'), seen(-1209900, null, 'reading memory')], body: { lights: false, panels: 'folded', damage: 0.5, tumble: 0.12 },
  }),
  machine(by('registry'), {
    owner: 'RELAY UNION', tint: RELAY, model: 'relay-sat', watch: 0, level: 3, accounts: [user('clerk', 'everything')], room: 60,
    notice: 'RELAY REGISTRY. A record of all connections on all relays, kept because a rule says so.',
    folders: [
      folder('/record', text('readers.txt', 1, '2093-01-02', 'clerk', 'Readers in 2090: 0. Readers in 2091: 0. Readers in 2092: 1. She signed as WREN and stayed for nine hours.'), data('kite-2.rec', 1, '2093-05-29', 'registry', [['address', 'KITE-2'], ['owner', 'WREN, to 2093-05-28'], ['owner', 'the board, from 2093-05-28'], ['person', 'none entered']]), blob('may.rec', 4, '2093-06-01', 'registry', { worth: 900 })),
      folder('/sys', ...drivers('gyro', 'panels', 'radio')),
    ],
  }),
  machine(by('odessa'), {
    owner: 'BLACK SEA FREIGHT', tint: FREIGHT, model: 'hauler', watch: 2, level: 1, accounts: [user('mate', 'samovar'), user('master', 'privoz')], room: 40, notice: 'ODESSA. Freight, slow. Six aboard. For the bridge, call the bridge.',
    folders: [
      folder('/cargo', data('cargo.list', 1, '2093-06-09', 'V. Marchenko', [['hold 1', 'pump housings, 38 units'], ['hold 2', 'flour, 11 tonnes'], ['hold 3', 'arrival.sys, 212 units'], ['hold 4', 'medical glass, 6 crates'], ['deck', 'one piano, insured'], ['total', '94 tonnes']]), text('piano.txt', 1, '2093-06-05', 'V. Marchenko', 'The piano goes to the school at Shackleton. They have a teacher for it since March and nothing to teach on. Tied it down with everything we have.')),
      folder('/crew', text('crew.txt', 1, '2093-04-02', 'master', 'Marchenko, V., master\nOyelaran, B., mate\nSato, K., engines\nSato, M., engines\nDuarte, L., cook and doctor\nFinn, 19, first trip'), text('rota.txt', 1, '2093-06-07', 'B. Oyelaran', 'Nights: Oyelaran 22 to 2, K. Sato 2 to 6. Finn has asked for nights again. Finn is to sleep.'), text('letter.txt', 1, '2093-06-10', 'Finn', 'Mum, you can see the whole thing from here with your thumb. I mean your thumb covers it. I tried it twice. We are in on the 19th. I am eating.')),
      folder('/nav', course('096.2', '40 s', 'MOON'), data('fuel.dat', 1, '2093-06-10', 'K. Sato', [['aboard', '31 t'], ['reserve', '4 t'], ['note', 'gauge 2 lies, use gauge 1']])),
      folder('/sys', ...drivers(...SHIP, 'bay')),
    ],
    body: { cargo: 8 },
  }),
  machine(by('marlene'), {
    owner: 'HOLM & DAUGHTERS', tint: FREIGHT, model: 'hauler', watch: 2, level: 2, accounts: [user('bridge', 'eleven')], room: 40, notice: 'MARLENE. Holm & Daughters, carriers since 2061. The daughters run it.',
    folders: [
      folder('/cargo', data('cargo.list', 1, '2093-06-08', 'A. Holm', [['1 to 6', 'machine parts'], ['7', 'sealed, owner on request'], ['8', 'seed potatoes'], ['total', '8 containers']]), text('claim.txt', 1, '2093-06-09', 'A. Holm', 'We will not hand over container 7 before the bill is paid. He says it is his. It is. So is the bill.', { worth: 260 })),
      folder('/crew', text('crew.txt', 1, '2093-03-20', 'A. Holm', 'Holm, A., master\nHolm, I., engines\nPettersen, bay, does not talk before ten'), blob('photos.zip', 3, '2093-05-31', 'I. Holm', { worth: 150 })),
      folder('/nav', course('212.0', '25 s', 'PIER 9')), folder('/sys', ...drivers(...SHIP, 'bay')),
    ],
    body: { cargo: 8, beside: 'bishop' },
  }),
  machine(by('bishop'), {
    owner: 'M. BISHOP', tint: '#a08850', model: 'tug', watch: 1, level: 1, accounts: [user('bishop', 'bishop')], room: 16, notice: 'BISHOP. Tug. One man, one ship, same name. Cash.',
    folders: [folder('/cab', text('owed.txt', 1, '2093-06-10', 'Bishop', 'Holm 2 200. Pier 9 480. My brother, everything. Paid: nobody.'), data('hire.dat', 1, '2093-06-10', 'Bishop', [['job', 'wait beside MARLENE'], ['for', 'the man who owns number 7'], ['ask him', 'no']])), folder('/sys', ...drivers('engine', 'gyro', 'lights', 'clamps'))],
  }),
  machine(by('olga'), {
    owner: 'NORTHERN CARRIERS', tint: '#8895a5', model: 'hauler', watch: 1, level: 2, accounts: [user('helm', 'candles')], room: 40, notice: 'SAINT OLGA. Northern Carriers. Four aboard, two asleep at any time.',
    folders: [
      folder('/crew', text('crew.txt', 1, '2093-02-11', 'master', 'Lund, master\nLund, not related, mate\nOkafor, engines\nBrandt, cargo'), text('chess.txt', 1, '2093-06-09', 'Brandt', 'Game 88. Okafor has moved a bishop while I slept. I have let it stand. He is two pawns down and needs it more.')),
      folder('/cargo', data('cargo.list', 1, '2093-06-01', 'Brandt', [['1', 'copper, 20 t'], ['2', 'window glass'], ['3', 'window glass'], ['total', '51 tonnes']]), blob('prices.dat', 2, '2093-06-02', 'Brandt', { worth: 340 })),
      folder('/nav', course('188.5', '30 s', 'THRESHOLD')), folder('/sys', ...drivers(...SHIP, 'bay')),
    ],
    body: { cargo: 6 },
  }),
  machine(by('gannet'), {
    owner: 'DELTA WATER', tint: '#6d93b0', model: 'tanker', watch: 1, level: 1, accounts: [user('helm', 'saltpan')], room: 40, notice: 'GANNET. Water and oxygen. Keep two kilometres away, please.',
    folders: [
      folder('/tanks', data('tanks.dat', 1, '2093-06-10', 'E. Rask', [['1', 'water, 96 %'], ['2', 'water, 96 %'], ['3', 'oxygen, 71 %'], ['leak', 'yes, small, ours']]), blob('route-plan.dat', 2, '2093-06-04', 'E. Rask', { worth: 310 })),
      folder('/crew', text('crew.txt', 1, '2093-01-30', 'E. Rask', 'Rask, E., alone since January. Company cat, listed as filter, small.'), text('talk.txt', 1, '2093-06-06', 'E. Rask', 'I tell the port there are two of us, so that they send food for two. The cat has gained a kilo. I mean her mass.')),
      folder('/nav', course('301.4', '55 s', 'MOON')), folder('/sys', ...drivers(...SHIP)),
    ],
  }),
  machine(by('paloma'), {
    owner: 'NORTHERN CARRIERS', tint: '#8895a5', model: 'tanker', watch: 1, level: 2, accounts: [user('helm', 'feather')], room: 40, notice: 'PALOMA. Northern Carriers. Three aboard.',
    folders: [
      folder('/crew', text('crew.txt', 1, '2093-05-05', 'I. Vega', 'Vega, I., master\nVega, R., married to the master, mate\nChen, engines'), text('helm.txt', 1, '2093-06-10', 'Chen', 'If the office offers us the arrival update, the answer is no. I like to see who is steering.')),
      folder('/tanks', data('tanks.dat', 1, '2093-06-09', 'Chen', [['1', 'methane, 88 %'], ['2', 'methane, 87 %'], ['pump 2', 'loud']]), blob('contract.zip', 2, '2093-05-22', 'I. Vega', { worth: 290 })),
      folder('/nav', course('077.1', '20 s', 'PIER 9')), folder('/sys', ...drivers(...SHIP)),
    ],
  }),
  machine(by('lark'), {
    owner: 'MERIDIAN PASSENGER', tint: PASSENGER, model: 'shuttle', watch: 2, lock: 1, level: 1, accounts: [user('purser', 'teacup')], room: 24, notice: 'LARK. Boarding closes ten minutes before departure. Please have your name ready.',
    folders: [
      folder('/cabin', data('passengers.list', 1, '2093-06-11', 'purser', [['1A', 'HARGREAVES, P.'], ['1B', 'HARGREAVES, D.'], ['2A', 'NAKAMURA, S.'], ['2B', 'OKORO, M.', ['OKORO, M.', 'empty']], ['3A', 'VESELY, J.'], ['3B', 'ILVES, K.'], ['count', '6', 'number']]), text('meals.txt', 1, '2093-06-11', 'purser', 'Six meals, one without salt. 3B will not eat before landing and would like nobody to ask twice.'), blob('cards.dat', 2, '2093-06-11', 'purser', { worth: 520 })),
      folder('/crew', text('crew.txt', 1, '2093-06-11', 'purser', 'Quist, captain\nAbara, second\nLemaire, cabin'), text('2B.txt', 1, '2093-06-11', 'Lemaire', '2B came aboard yesterday to look at the seat. She asked if the list goes to anybody on the ground. I said to everybody.')),
      folder('/sys', ...drivers('engine', 'gyro', 'lights', 'radio', 'heater')),
    ],
  }),
  machine(by('tallow'), {
    owner: 'LONG LINE', tint: '#9a9484', model: 'longhaul', watch: 2, level: 3, accounts: [user('steward', 'overwinter')], room: 60, notice: 'TALLOW. Outbound. 2 014 passengers, all asleep. There is nobody to talk to until 2131.',
    folders: [
      folder('/sleepers', text('wake.txt', 1, '2093-06-02', 'steward', 'On waking: water first. Then sit. Do not ask for the year at once, you will be told. Your things are where you left them.'), data('decks.dat', 1, '2093-06-10', 'steward', [['A', '504 asleep'], ['B', '506 asleep'], ['C', '502 asleep'], ['D', '502 asleep'], ['night watch', 'nobody, free']]), blob('letters.zip', 4, '2093-06-09', 'steward', { worth: 200 })),
      folder('/nav', data('course.nav', 1, '2093-06-10', 'helm', [['to', 'out'], ['heading', '018.3'], ['arrives', '2131-03'], ['last relay', 'day 9']])), folder('/sys', ...drivers(...SHIP, 'heater')),
    ],
  }),
  machine(by('threshold'), {
    owner: 'THRESHOLD STATION', tint: '#8b94a8', model: 'station', watch: 2, level: 3, accounts: [user('guest', 'visitor', 'user'), user('office', 'handrail')], room: 60, notice: 'THRESHOLD. 140 residents. Visitors sign the log, please.',
    folders: [
      folder('/office', text('theft.txt', 1, '2093-05-28', 'security', 'Taken on the 27th: the list of ships that said no to the arrival update. Nothing else. They wiped nothing. It is all in the log if anybody has the patience.'), data('no.list', 1, '2093-05-24', 'office', [['ODESSA', 'no'], ['PALOMA', 'no'], ['GANNET', 'no answer'], ['SAINT OLGA', 'no']], { worth: 600 })),
      folder('/residents', text('garden.txt', 1, '2093-06-03', 'ring 2', 'The tomatoes on the sunny side are ripe. One each until everybody has had one. Then we count what is left.'), text('school.txt', 1, '2093-06-08', 'A. Nwosu', 'Drawings of home, class 2. Eleven drew the station. One drew a house with a red roof and could not say where she had seen it.')),
      folder('/sys', ...drivers('lights', 'radio', 'gyro', 'heater')),
    ],
    log: [seen(-1300200, 'cormorant', 'signed in as office'), seen(-1300100, 'cormorant', 'no.list, copied'), seen(-90000, null, 'signed in as guest')],
  }),
  machine(by('settlement'), {
    owner: 'CISLUNAR SETTLEMENT', tint: BANK, model: 'station', watch: 4, lock: 2, level: 4, accounts: [user('ledger', 'reconcile')], room: 60, quiet: true, notice: 'CISLUNAR SETTLEMENT. We hold the accounts of 9 100 ships. Letters are answered by letter.',
    folders: [
      folder('/ledger', data('kite-2.acc', 1, '2093-06-11', 'ledger', [['holder', 'KITE-2'], ['held for', 'the board'], ['person', 'none entered'], ['credit line', '0', 'number']]), data('halden.acc', 1, '2093-06-11', 'ledger', [['holder', 'HALDEN TRAFFIC'], ['paid to', 'PORT AUTHORITY, monthly'], ['for', 'advice'], ['balance', '41 200 000']], { worth: 1400 })),
      folder('/desk', text('rounding.txt', 1, '2093-03-31', 'ledger', 'We are two credits short this quarter. We have looked for them for six weeks. I have two credits. I am not allowed to put them in.')), folder('/sys', ...drivers('radio', 'gyro', 'lights')),
    ],
  }),
  machine(by('shackleton'), {
    owner: 'PORT AUTHORITY', tint: AUTHORITY, model: 'dish', watch: 3, level: 3, accounts: [user('desk', 'turnstile')], room: 40, notice: 'PORT AUTHORITY, Shackleton Ground. If you have been traced, stay where you are.',
    folders: [
      folder('/cases', text('kite-1.txt', 1, '2093-05-28', 'boat 2', 'Went aboard at 04:10. Power on, dish warm, coffee none. There is nobody in here. Read the memory and closed the case.'), text('rule-9.txt', 1, '2090-01-01', 'office', 'A gateway found in use is cleared. Rule 9 does not say who was using it. We have asked. The rule was not written by us.'), blob('patrol.dat', 2, '2093-06-11', 'desk', { worth: 700 })),
      folder('/desk', text('boats.txt', 1, '2093-06-10', 'desk', 'Boat 1: out. Boat 2: out. Boat 3: waiting for a clamp.')), folder('/sys', ...drivers('radio', 'lights')),
    ],
  }),
  machine(by('hammerfest'), {
    owner: 'HAMMERFEST GROUND', tint: '#7d95a0', model: 'dish', watch: 1, level: 2, accounts: [user('night', 'reindeer')], room: 30, notice: 'HAMMERFEST GROUND. Night desk. We forward. We do not read.',
    folders: [folder('/desk', text('night.txt', 1, '2093-05-27', 'T. Aas', '04:26, forwarded one call to CORMORANT 3. No voice, only data. I said good night to it. I always do.'), text('snow.txt', 1, '2093-02-02', 'T. Aas', 'Dish cleared by hand, 40 minutes. Two calls missed. One rang again at six, the other did not.')), folder('/sys', ...drivers('radio', 'lights'))],
    log: [seen(-1300400, 'kite1', 'forward to CORMORANT 3'), seen(-20000, null, 'signed in as night')],
  }),
  machine(by('halden'), {
    owner: 'HALDEN TRAFFIC', tint: HALDEN, model: 'station', watch: 4, lock: 2, level: 3, accounts: [user('register', 'homecoming')], room: 60, notice: 'HALDEN TRAFFIC. Every ship comes in on time.',
    folders: [
      folder('/register', data('register.list', 2, '2093-06-10', 'HALDEN', REGISTER, { sealed: 1, worth: 4000 }), { ...text('operator.master', 6, '2091-11-02', 'HALDEN', 'The first one. 212 made from it.'), kind: 'system' }),
      folder('/office', text('sales.txt', 1, '2093-05-12', 'M. Halden', 'They ask who is at the other end. Say: an operator. That is true and it has been enough so far.'), text('sleep.txt', 1, '2093-04-30', 'M. Halden', 'Ask them now and then how they slept. Those that are asked make fewer mistakes. We do not know why. It costs nothing.'), text('aunt.txt', 1, '2093-06-07', 'M. Halden', 'My aunt asks what I sell. I said punctuality. She said her brother sold that too, and it was clocks.')),
      folder('/sys', ...drivers('radio', 'lights', 'gyro')),
    ],
  }),
  machine(by('dispatch'), {
    owner: 'HALDEN TRAFFIC', tint: HALDEN, model: 'relay-sat', watch: 3, level: 3, accounts: [user('dispatch', 'ontime')], room: 24, notice: 'HALDEN DISPATCH. What is put in /out is at every helm within the hour.',
    folders: [folder('/out', text('empty.txt', 1, '2093-06-10', 'HALDEN', 'Put the next version here. It goes out by itself.')), folder('/sys', ...drivers('radio', 'gyro', 'panels'))],
  }),
];
const REGISTER: [string, string][] = [
  ['001 to 030', 'at the helm, 30 ships'], ['031', 'WREN. Left her helm 2092-09-14. Not found.'], ['032 to 045', 'at the helm, 14 ships'], ['046', 'KITE-1. Found 2093-05-28. Cleared.'],
  ['047', 'KITE-2. Made 2093-05-28. Taken from here the same day.'], ['048 to 211', 'at the helm, 164 ships'], ['212', 'ODESSA. Lost contact.'], ['all', 'one file, 212 copies'],
];

export const seedWorld = (w: World): void => {
  w.bodies = structuredClone(BODIES); w.nodes = nodes();
  const by = (id: Id): Node => w.nodes.find((n) => n.id === id)!;
  w.machines = [...w.nodes.filter((n) => n.kind === 'relay').map(MODEL_OF), ...others(by)];
  w.gateway = { node: 'gateway', memory: [operator(), ...(['breaker', 'copier', 'eraser', 'tracer'] as const).map((p) => program(p, 1))], blocks: BLOCKS[0], cpu: 1, dish: 1, propellant: 1, radar: false, router: false, upgrades: [] };
  w.keys = [...['argo', 'canary', 'east'].map((id) => ({ machine: id, user: 'guest', pass: RELAYS.find((r) => r[0] === id)![1] })), { machine: 'lockers', user: '118', pass: 'wren' }];
  w.credits = START.credits; w.debt = START.debt; w.rating = 0;
};
