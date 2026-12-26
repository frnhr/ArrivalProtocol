import type { Event, State } from '../../sim/types';
import { folderName, nameOf, roomIdAt, roomName, short, unit } from './read';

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
