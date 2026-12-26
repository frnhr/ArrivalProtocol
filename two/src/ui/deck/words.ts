import { rideIn, why } from '../../sim';
import type { Pick } from '../../app/types';
import type { Event, Result, State, Tile } from '../../sim/types';
import { count, crew, folderName, nameOf, roomIdAt, roomName, short, unit } from './read';

/** One event as one line of the log; null when it is not worth a line. */
export function eventLine(s: State, e: Event): { text: string; harm?: boolean } | null {
  const who = (id: string) => short(nameOf(s, id));
  const ours = (id: string) => unit(s, id)?.ours || unit(s, id)?.kind === 'crew';
  switch (e.t) {
    case 'file': {
      const [from, to] = [folderName(s, e.from), folderName(s, e.to)];
      if (e.how === 'taken') return { text: `${e.by ? who(e.by) : 'Someone'} takes ${e.file.kind} from ${from}.`, harm: true };
      if (e.how === 'drop') return { text: `${e.file.kind} falls to ${to}.` };
      return { text: `${e.by ? `${who(e.by)}: ` : ''}${e.file.kind}, ${from} to ${to}.` };
    }
    case 'gone': return { text: `${e.file.kind} destroyed.` };
    case 'shot': return { text: `${who(e.who)} fires at ${who(e.target)}, ${e.odds}%: ${e.hit ? 'hit' : 'missed'}.${e.heard.length ? ` Heard by ${e.heard.map(who).join(', ')}.` : ''}` };
    case 'fall': return { text: `${who(e.who)} is down.` };
    case 'sign': return { text: `guest is copied into ${who(e.who)} by ${who(e.by)}. Standing.`, harm: ours(e.who) ?? false };
    case 'back': return { text: `${who(e.who)} answers.` };
    case 'vent': return { text: `${roomName(s, e.room)}: venting.` };
    case 'fill': return { text: `${roomName(s, e.room)}: the air is coming up.` };
    case 'breath': return e.left === null ? { text: `${who(e.who)} has air.` } : { text: `${who(e.who)} has no air. ${e.left} turn${e.left === 1 ? '' : 's'} left.`, harm: true };
    case 'dead': return { text: `${who(e.who)} is dead.`, harm: true };
    case 'see': {
      const u = unit(s, e.who);
      return { text: `${who(e.by)} sees ${who(e.who)}${u ? `, ${roomName(s, roomIdAt(s, u.at))}` : ''}.${e.first && u ? ` ${u.kind === 'standing' ? 'Standing.' : u.kind === 'body' ? 'Dead.' : 'Alive.'}` : ''}` };
    }
    case 'lost': return { text: `${who(e.who)} is out of sight.` };
    case 'hear': return { text: `Steps in ${roomName(s, e.room)}.` };
    case 'aware': return { text: `${who(e.who)} turns to ${who(e.of)}.`, harm: true };
    case 'called': return { text: `${who(e.who)} is called to the airlock.` };
    case 'join': return { text: `${who(e.who)} joins the team.` };
    case 'order': return { text: `${e.order} is in the helm.` };
    case 'sun': return { text: e.lit ? 'Sunlight through the windows.' : 'The windows are dark.' };
    case 'walk': case 'door': case 'lamp': case 'hold': case 'turn': case 'over': return null;
  }
}

export interface Goal { lead: string; rest: string; /** Where it is, for the camera and the mark on the picture. */ at: Pick; mark: string }

/** What has to be done now, true at every moment. */
export function goalOf(s: State): Goal {
  const c = count(s), turns = `${s.clock} TURN${s.clock === 1 ? '' : 'S'}.`;
  const office = s.deck.rooms.some((r) => r.kind === 'office');
  if (s.result) { const x = overText(s, s.result); return { ...x, at: null, mark: '' }; }
  if (s.order === 'burn') {
    const team = crew(s), id = s.deck.rooms.find((r) => r.kind === 'airlock')?.id, inside = team.filter((u) => roomIdAt(s, u.at) === id).length;
    return { lead: 'BURN. EVERYONE TO THE AIRLOCK.', rest: `${inside} OF ${team.length} IN IT. ${turns}`, at: airlockAt(s), mark: 'AIRLOCK' };
  }
  if (s.order === 'dock') return { lead: 'DOCK IS ORDERED.', rest: why(s, { t: 'ride' }) === null ? 'RIDE IN WHEN YOU ARE READY.' : `STAY ALIVE. RIDE IN AFTER ${rideIn(s)} TURN${rideIn(s) === 1 ? '' : 'S'}.`, at: null, mark: '' };
  const [x, y] = s.deck.helm, there = crew(s).some((u) => Math.max(Math.abs(u.at[0] - x), Math.abs(u.at[1] - y)) <= 1 && roomIdAt(s, u.at) === roomIdAt(s, s.deck.helm));
  const open = c.unaccounted ? `ACCOUNT FOR ${c.unaccounted}.` : 'ALL ACCOUNTED FOR.';
  if (office) return { lead: there ? 'YOU ARE IN THE DUTY OFFICE.' : 'REACH THE DUTY OFFICE.', rest: turns, at: { t: 'helm' }, mark: 'DUTY OFFICE' };
  return there ? { lead: 'GIVE THE ORDER AT THE HELM.', rest: `DOCK OR BURN. ${turns}`, at: { t: 'helm' }, mark: 'HELM' } : { lead: 'REACH THE HELM.', rest: `${open} ${turns}`, at: { t: 'helm' }, mark: 'HELM' };
}
function airlockAt(s: State): Pick {
  const id = s.deck.rooms.find((r) => r.kind === 'airlock')?.id, tiles: Tile[] = [];
  s.deck.map.forEach((row, y) => [...row].forEach((_, x) => { if (roomIdAt(s, [x, y]) === id) tiles.push([x, y]); }));
  const at = tiles[Math.floor(tiles.length / 2)];
  return at ? { t: 'tile', at } : null;
}

export function overText(s: State, r: Result): { lead: string; rest: string } {
  const n = (k: number, one: string, more: string): string => `${k === 0 ? 'NOBODY' : k} ${k === 1 || k === 0 ? one : more}`;
  const dead = r.dead.map((id) => short(nameOf(s, id)));
  const guests = r.docked.length ? ` ${r.docked.length} STANDING ${r.docked.length === 1 ? 'COMES' : 'COME'} WITH THEM.` : '';
  if (r.end === 'lost') return { lead: `${s.deck.ship} IS LOST.`, rest: 'NOBODY COMES HOME.' };
  return { lead: r.end === 'docked' ? `${s.deck.ship} IS DOCKED.` : `${s.deck.ship} BURNS.`, rest: `${n(r.home.length, 'COMES HOME', 'COME HOME')}.${dead.length > 2 ? ` ${dead.length} DO NOT.` : dead.length ? ` ${dead.join(' AND ')} ${dead.length > 1 ? 'DO' : 'DOES'} NOT.` : ''}${guests}` };
}
