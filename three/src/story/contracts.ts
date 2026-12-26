// The eleven contracts: what is asked, what is set right when one is taken, what follows.
import type { BodyState, Contract, Event, Id, Program, Want, World } from '../sim/types';
import { place } from '../sim/place';
import { arrival, course, drivers, drop, find, key, line, mach, newsSoon, put, seen, show, soon, snapshot, sorted, text } from './kit';
import { SIZE } from '../sim/balance';
import { file } from '../sim/make';

export interface Beat {
  title: string; from: string; pay: number; rating: number; needs: number; brief: string; wants: Want[]; words: string[]; places: Id[]; advance?: number; /** seconds from taking it */ time?: number; /** a program it cannot be done without: the time runs from the moment you have both */ tool?: Program;
  gives?: (w: World) => NonNullable<Contract['gives']>; taken?: (w: World) => Event[] | void; done?: (w: World) => Event[] | void; failed?: (w: World) => Event[] | void;
}
const body = (machine: Id, key: keyof BodyState, value: string | number | boolean): Want => ({ t: 'body', machine, key, value });
/** A driver that must be aboard for the job. */
const fit = (w: World, id: Id, ...parts: Parameters<typeof drivers>): void => { for (const d of drivers(...parts)) if (!find(mach(w, id), d.name)) put(mach(w, id), '/sys', d); };
const setLine = (w: World, id: Id, file: string, key: string, value: string): void => { const l = line(find(mach(w, id), file), key); if (l) l.value = value; };

/** `again`: arrival.sys comes back once, this long after it was deleted, and takes the heading with it. */
export const FALL = { time: 330, heading: '118.4', wrong: '041.0', again: 4 };
const PATCHED: Id[] = ['olga', 'gannet', 'paloma'];

export const BEATS: Record<string, Beat> = {
  c1: {
    title: 'Test', from: 'IDRIS', pay: 400, rating: 1, needs: 0, places: ['test3'],
    brief: 'On the map, click four relays and then TEST-3. Fewer is too short: she traces. CONNECT.\nTake breaker and click the password.\nFILES: copy hello. HELM: lights OFF.\nLOG: take eraser and click your own line. Then CUT.',
    wants: [{ t: 'have', file: 'hello', from: 'test3' }, body('test3', 'lights', false)], words: ['Copy the file hello', 'Turn the lights off'],
    taken: (w) => { const m = mach(w, 'test3'); if (m) { m.body.lights = true; fit(w, 'test3', 'lights'); if (!find(m, 'hello')) put(m, '/test', text('hello', 1, '2090-01-15', 'IDRIS', 'Hello. This is the file.')); } },
    done: (w) => { soon(w, 2, 'mail-passed'); soon(w, 8, 'offer-c2'); newsSoon(w, 70, 'TEST-3 DARK. The board says it is a test and asks ships not to report it.'); },
  },
  c2: {
    title: 'Wake her', from: 'LUNAR WEATHER OFFICE', pay: 600, rating: 3, needs: 1, places: ['halcyon', 'pier9', 'argo'],
    brief: 'HALCYON 4 has tumbled behind the Moon for a year. She has lost gyro.drv.\nPIER 9 has one on its public shelf. Copy it.\nOnly ARGO sees her, five minutes at a time. Make it the last relay.\nPassword: cirrus. Upload gyro.drv to /sys. HELM: gyro HOLD.',
    wants: [{ t: 'present', machine: 'halcyon', file: 'gyro.drv' }, body('halcyon', 'tumble', 0)], words: ['Put gyro.drv aboard', 'Stop the tumble'],
    gives: () => ({ keys: [{ machine: 'halcyon', user: 'weather', pass: 'cirrus' }] }),
    taken: (w) => { const m = mach(w, 'halcyon'); show(w, 'halcyon'); key(w, 'halcyon', 'weather', 'cirrus'); if (m) { drop(m, 'gyro.drv'); m.body.tumble = 0.8; m.body.lights = false; m.body.panels = 'folded'; fit(w, 'halcyon', 'panels', 'lights', 'radio'); } fit(w, 'pier9'); if (!find(mach(w, 'pier9'), 'gyro.drv')) put(mach(w, 'pier9'), '/shelf', drivers('gyro')[0]!); },
    done: (w) => { show(w, 'selene', 'meridian', 'tycho', 'osprey', 'brightwater', 'gannet', 'marlene', 'olga'); soon(w, 3, 'mail-relays'); soon(w, 50, 'mail-wren'); soon(w, 14, 'offer-c3'); newsSoon(w, 35, 'HALCYON 4 ANSWERS AFTER A YEAR. First reading: wind 388 km/s, quiet. The far side has a forecast again from tonight.'); },
  },
  c3: {
    title: 'A manifest', from: 'A BUYER IN GENEVA', pay: 900, rating: 3, needs: 4, places: ['odessa'],
    brief: 'The freighter ODESSA carries a cargo list. We want to read it.\nHer crew is awake and she traces.\nCopy cargo.list from /cargo. Leave the ship as she is.',
    wants: [{ t: 'have', file: 'cargo.list', from: 'odessa' }], words: ['Copy cargo.list from ODESSA'],
    taken: (w) => { show(w, 'odessa'); },
    done: (w) => { soon(w, 4, 'mail-manifest'); soon(w, 40, 'offer-c4'); soon(w, 110, 'mail-tools'); newsSoon(w, 80, 'FREIGHT INSURERS RAISE RATES FOR SHIPS WITHOUT ARRIVAL. HALDEN TRAFFIC calls the decision overdue.'); },
  },
  c4: {
    title: 'A door', from: 'OWNER OF NUMBER 7', pay: 1200, rating: 3, needs: 9, places: ['marlene', 'bishop'],
    brief: 'My container is on MARLENE and she will not hand it over.\nThe tug BISHOP waits beside her. He only needs an open door.\nHELM: bay door OPEN. Do not shut it again.\nShe traces, and her password is harder than ODESSA\'s.',
    wants: [body('marlene', 'bay', 'open')], words: ['Open the bay of MARLENE'],
    taken: (w) => { show(w, 'marlene', 'bishop'); fit(w, 'marlene', 'bay'); const m = mach(w, 'marlene'); if (m) { m.body.bay = 'shut'; m.body.beside = 'bishop'; m.body.cargo = 8; } delete w.flags.seven; },
    done: (w) => { soon(w, 30, 'mail-seven'); soon(w, 60, 'offer-c5'); const m = mach(w, 'marlene'); if (m) m.body.beside = null; newsSoon(w, 45, 'MARLENE LOSES A CONTAINER NEAR PIER 9. The master says the door was opened from outside. The tug nearby does not answer calls.'); },
  },
  c5: {
    title: 'One name fewer', from: 'NO NAME GIVEN', pay: 1500, rating: 4, needs: 12, places: ['lark'], time: 2700, advance: 1000, tool: 'bypass',
    brief: 'The shuttle LARK has a passenger in 2B. The list goes to people who are looking for her.\nIn passengers.list set 2B to empty and the count to 5.\nThe list is locked. Run bypass 1 on the machine first and keep it running. If you have none I pay 1 000 now.\nFrom then on you have 45 minutes. She is aboard either way.',
    wants: [{ t: 'line', machine: 'lark', file: 'passengers.list', key: '2B', value: 'empty' }, { t: 'line', machine: 'lark', file: 'passengers.list', key: 'count', value: '5' }], words: ['Set seat 2B to empty', 'Set the count to 5'],
    taken: (w) => { show(w, 'lark'); setLine(w, 'lark', 'passengers.list', '2B', 'OKORO, M.'); setLine(w, 'lark', 'passengers.list', 'count', '6'); const m = mach(w, 'lark'); if (m) m.body.dark = 0; },
    done: (w) => { const m = mach(w, 'lark'); if (m) m.body.dark = 1; soon(w, 45, 'mail-2b'); soon(w, 75, 'offer-c6'); newsSoon(w, 60, 'LARK LEAVES WITH FIVE. Port officers checked the list at the gate and let her go.'); return [{ t: 'body', machine: 'lark', key: 'dark' }]; },
    failed: (w) => { soon(w, 60, 'offer-c6'); newsSoon(w, 30, 'WOMAN TAKEN OFF SHUTTLE LARK. Port Authority gives no reason. The seat was sold again before departure.'); },
  },
  c6: {
    title: 'Three patches', from: 'HALDEN TRAFFIC', pay: 2400, advance: 800, rating: 6, needs: 16, places: PATCHED, time: 1500,
    brief: 'A safety update for three ships: SAINT OLGA, GANNET, PALOMA.\nUpload arrival.sys to /sys on each. They are slow to answer our letters.\nDo it within 25 minutes, before the Moon hides them.\nThe file names its installer. That line can be changed.',
    wants: PATCHED.map((machine): Want => ({ t: 'present', machine, file: 'arrival.sys' })), words: ['Install arrival.sys on SAINT OLGA', 'On GANNET', 'On PALOMA'],
    gives: () => ({ files: [arrival('KITE-2')] }),
    taken: (w) => { show(w, ...PATCHED); for (const id of PATCHED) { const m = mach(w, id); drop(m, 'arrival.sys'); if (m) delete m.body.heading; delete w.flags[`turned:${id}`]; } },
    done: (w) => { w.flags.installer = PATCHED.some((id) => /kite-?2/i.test(line(find(mach(w, id), 'arrival.sys'), 'installer')?.value ?? '')) ? 'own' : 'other'; soon(w, 45, 'mail-chen'); soon(w, 60, 'offer-c7'); newsSoon(w, 50, 'THREE MORE SHIPS JOIN ARRIVAL. HALDEN TRAFFIC: 211 helms, no collisions. Shares close higher.'); },
    failed: (w) => { soon(w, 60, 'offer-c7'); newsSoon(w, 40, 'ARRIVAL UPDATE DELAYED FOR THREE SHIPS. HALDEN TRAFFIC gives no reason and no new date.'); },
  },
  c7: {
    title: 'Who was here', from: 'THRESHOLD STATION', pay: 1800, rating: 5, needs: 22, places: ['threshold'],
    brief: 'On 27 May somebody signed in to THRESHOLD as office and copied one file.\nOur LOG says which relay they came from. That relay has a log too.\nFollow the lines back until there is nobody further.\nTell us the name of the last machine.',
    wants: [{ t: 'told', key: 'name', value: 'KITE-1', ask: 'Name of the last machine' }], words: ['Name the machine it started from'],
    gives: () => ({ keys: [{ machine: 'threshold', user: 'guest', pass: 'visitor' }] }),
    taken: (w) => {
      show(w, 'threshold'); key(w, 'threshold', 'guest', 'visitor'); const sure = (id: Id, from: Id, at: number, words: string): void => { const m = mach(w, id); if (m && !m.log.some((l) => l.from === from && l.text === words)) m.log.unshift(seen(at, from, words)); };
      sure('threshold', 'cormorant', -1300100, 'no.list, copied'); sure('cormorant', 'hammerfest', -1300300, 'signed in as guest, on to THRESHOLD'); sure('hammerfest', 'kite1', -1300400, 'forward to CORMORANT 3'); for (const id of ['threshold', 'cormorant', 'hammerfest']) sorted(mach(w, id));
    },
    done: (w) => { show(w, 'kite1'); soon(w, 25, 'mail-kite'); soon(w, 75, 'mail-falling'); newsSoon(w, 50, 'THRESHOLD NAMES A DEAD SATELLITE. Port Authority says the case was closed on 28 May and will not say how.'); },
  },
  c8: {
    title: 'ODESSA', from: 'IDRIS', pay: 3000, rating: 8, needs: 0, places: ['odessa'], time: FALL.time,
    brief: `ODESSA does not answer her helm. She falls toward the Moon with six aboard.\narrival.sys steers her. Delete it. It may not go the first time.\nThen in /nav, course.nav: set heading to ${FALL.heading}.\nHELM: engine RUN, and stay until it stops. Five and a half minutes from the moment you take this.`,
    wants: [{ t: 'gone', machine: 'odessa', file: 'arrival.sys' }, { t: 'line', machine: 'odessa', file: 'course.nav', key: 'heading', value: FALL.heading }, { t: 'flag', flag: 'odessa-burn', what: 'ODESSA burns away from the Moon' }],
    words: ['Delete arrival.sys', `Set the heading to ${FALL.heading}`, 'Run the engine until it stops'],
    gives: () => ({ keys: [{ machine: 'odessa', user: 'master', pass: 'privoz' }] }),
    taken: (w) => {
      show(w, 'odessa'); key(w, 'odessa', 'master', 'privoz'); for (const k of ['wait', 'burn', 'lit', 'back', 'fought']) delete w.flags[`odessa-${k}`]; const m = mach(w, 'odessa'), n = w.nodes.find((x) => x.id === 'odessa'); if (!m || !n) return;
      put(m, '/sys', arrival('found in hold 3')); fit(w, 'odessa', 'engine', 'gyro', 'lights', 'radio'); put(m, '/nav', course(FALL.wrong, '40 s', 'not entered')); m.body.engine = 0; m.body.heading = 41; m.watch = 1;
      if (!m.log.some((l) => l.text.startsWith('helm to'))) m.log.push(seen(w.now - 5200, null, 'arrival.sys opened from hold 3'), seen(w.now - 5190, null, 'helm to arrival.sys'), seen(w.now - 900, null, 'helm asked for, bridge, refused'), seen(w.now - 300, null, 'helm asked for, bridge, refused')); sorted(m);
      put(m, '/crew', text('bridge.txt', 1, '2093-06-11', 'Finn', 'If somebody can read this: we are all on the bridge. It will not let us steer. It says please in every line. K. thinks it is frightened.'));
      const from = place(w, 'odessa'), moon = w.bodies.find((b) => b.id === 'moon')!, a = Math.atan2(from[1] - moon.at[1], from[0] - moon.at[0]) + 1.1;
      n.path = { t: 'transfer', from, to: [moon.at[0] + moon.r * Math.cos(a), moon.at[1] + moon.r * Math.sin(a)], bend: 0.25, start: w.now, end: w.now + FALL.time, then: null };
    },
    done: (w) => { w.flags.odessa = 'saved'; soon(w, 40, 'mail-odessa-saved'); soon(w, 130, 'authority'); newsSoon(w, 30, 'ODESSA CLEARS THE MOON BY NINE KILOMETRES. Six aboard, all well. The piano is reported loose.'); },
    failed: (w) => { lose(w); },
  },
  c9: {
    title: 'Moving house', from: 'WREN', pay: 0, rating: 3, needs: 0, places: ['kite1'],
    brief: 'They are reading ODESSA\'s log and your address is in it. A boat is coming.\nUpload operator to another machine with room to spare. KITE-1 has 32 blocks.\nThen HELM: WAKE HERE. Programs you upload come with you first, then the rest while there is room.\nOne burn buys three minutes, if you have propellant.',
    wants: [{ t: 'flag', flag: 'housed', what: 'A copy of operator is on another machine' }, { t: 'flag', flag: 'moved', what: 'You are on another machine' }], words: ['Upload operator to another machine', 'Wake up there'],
    done: (w) => { soon(w, 60, 'mail-wren-2'); soon(w, 100, 'offer-c10'); },
  },
  c10: {
    title: 'The register', from: 'WREN', pay: 5000, rating: 8, needs: 36, places: ['halden'],
    brief: 'HALDEN CONTROL keeps a list of its operators: /register, register.list.\nIt is sealed. Bring decode, or open it at home.\nThe station is watched and quick. Take the longest route you have, and mask.\nRead it before you send it to me.',
    wants: [{ t: 'have', file: 'register.list', from: 'halden' }], words: ['Copy register.list from HALDEN CONTROL'],
    taken: (w) => { show(w, 'halden', 'dispatch'); },
    done: (w) => { show(w, 'halden', 'dispatch', 'tallow'); soon(w, 20, 'offer-c11'); newsSoon(w, 60, 'HALDEN TRAFFIC DENIES A LEAK. "There is no list, and it has not been copied."'); },
  },
  c11: {
    title: 'Arrival', from: 'WREN', pay: 0, rating: 0, needs: 0, places: ['halden', 'dispatch', 'tallow'],
    brief: 'One of three. I will not tell you which.\nHALDEN DISPATCH: upload operator to /out. You will be at every helm.\nHALDEN CONTROL: delete operator.master. All copies stop. Yours is a copy.\nTALLOW: upload operator, then HELM: WAKE HERE. She is outbound. Nobody can follow.\nRELAY REGISTRY has written you down as you are now. Nobody will read it.',
    wants: [{ t: 'flag', flag: 'end', what: 'One of the three is done' }], words: ['Send, erase, or leave'],
    taken: (w) => { show(w, 'halden', 'dispatch', 'tallow', 'registry'); put(mach(w, 'registry'), '/record', file({ name: 'operator.bak', kind: 'system', size: SIZE.operator, date: '2093-06-11', by: 'registry' })); snapshot(w, 'registry'); },
  },
};
export const lose = (w: World): void => {
  const m = mach(w, 'odessa'), n = w.nodes.find((x) => x.id === 'odessa'); if (m) { m.body.lost = 'moon'; m.body.lights = false; m.down = true; } if (n) n.known = false;
  w.flags.odessa = 'lost'; delete w.flags['odessa-wait']; delete w.flags['odessa-burn']; delete w.flags['odessa-lit'];
  put(mach(w, 'halden'), '/office', text('piano.txt', 1, '2093-06-11', 'claims', 'ODESSA: one hull, eleven tonnes of flour, one piano. Offer the school the price of the piano.'));
  soon(w, 90, 'authority'); newsSoon(w, 15, 'ODESSA LOST. The freighter came down north of Shackleton. Six aboard: V. Marchenko, B. Oyelaran, K. Sato, M. Sato, L. Duarte, and Finn, 19.');
};
