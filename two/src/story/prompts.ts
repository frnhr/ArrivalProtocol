import { forecast } from '../sim';
import { rideIn } from '../sim';
import type { Event, State, Tile, Unit } from '../sim/types';

export interface Prompt { id: string; text: string }
type Rule = { id: string; when: (s: State, e: readonly Event[]) => boolean; text: (s: State, e: readonly Event[]) => string };

const gap = (a: Tile, b: Tile): number => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
const short = (u: Unit | undefined): string => u?.name.split(',')[0] ?? 'them';
const crew = (s: State): Unit[] => s.units.filter((u) => u.kind === 'crew');
const seen = (s: State, u: Unit): boolean => !!s.visible[u.at[1] * s.deck.map[0]!.length + u.at[0]];
const standing = (s: State): Unit[] => s.units.filter((u) => u.kind === 'standing' && seen(s, u));
const by = (s: State, u: Unit, far: number): Unit[] => crew(s).filter((c) => gap(c.at, u.at) <= far);
const body = (s: State): Unit | undefined => s.units.find((u) => u.kind === 'body' && u.files.some((f) => f.kind === 'motor') && seen(s, u) && by(s, u, 3).length > 0);
const has = <T extends Event['t']>(e: readonly Event[], t: T): Extract<Event, { t: T }> | undefined => e.find((x): x is Extract<Event, { t: T }> => x.t === t);
const roomFiles = (s: State, id: string): string[] => s.rooms.find((r) => r.id === id)?.files.map((f) => f.kind) ?? [];
const lockedDoor = (s: State): boolean => s.deck.doors.some((d) => [d.a, d.b].some((t) => {
  const r = s.deck.rooms.find((x) => x.key === s.deck.map[t[1]]?.[t[0]]);
  return !!r && roomFiles(s, r.id).includes('lock') && crew(s).some((c) => gap(c.at, d.a) <= 1 || gap(c.at, d.b) <= 1);
}));
const helmNear = (s: State): boolean => crew(s).some((c) => gap(c.at, s.deck.helm) <= 1);

const grab = (s: State) => (standing(s).length && s.phase === 'ours' ? forecast(s, null).threats.find((t) => t.victim && t.takes.length) : undefined);

const signing = (s: State) => (standing(s).length && s.phase === 'ours' ? forecast(s, null).threats.find((t) => t.victim && t.signs) : undefined);

/** Most pressing first. Eight words at most. */
const RULES: readonly Rule[] = [
  { id: 'end', when: (s) => s.phase === 'ours' && crew(s).length > 0 && crew(s).every((c) => c.ap === 0), text: () => 'No actions left. End the turn.' },
  { id: 'signs', when: (s) => !!signing(s), text: (s) => `It will copy guest into ${short(s.units.find((u) => u.id === signing(s)!.victim))}. Move them.` },
  { id: 'taken', when: (_, e) => e.some((x) => x.t === 'file' && x.how === 'taken'), text: () => 'It took the top file. Take it back.' },
  { id: 'signed', when: (s, e) => !!has(e, 'sign') && s.units.some((u) => u.alive !== null), text: () => 'Still alive. Pull guest out within three turns.' },
  { id: 'air', when: (s) => crew(s).some((c) => c.breath !== null), text: (s) => `${short(crew(s).find((c) => c.breath !== null))} has no air. Drag air to them.` },
  { id: 'burn', when: (s) => s.order === 'burn', text: () => 'Everyone to the airlock. Aft is down.' },
  { id: 'dock', when: (s) => s.order === 'dock', text: (s) => (rideIn(s) > 0 ? `Lining up. Hold out ${rideIn(s)} more ${rideIn(s) === 1 ? 'turn' : 'turns'}.` : 'Take more files, or ride in now.') },
  { id: 'guest', when: (s) => standing(s).some((u) => u.files[0]?.kind === 'guest' && by(s, u, 3).length > 0), text: () => 'Stand beside it. Drag guest to the cage.' },
  { id: 'fell', when: (_, e) => !!has(e, 'fall'), text: () => 'It is only a body now. Search it.' },
  { id: 'helm', when: (s) => s.order === null && helmNear(s), text: () => 'Press HELM. Dock or burn. It is final.' },
  { id: 'reach', when: (s) => standing(s).some((u) => by(s, u, 3).some((c) => !c.took && c.ap > 0)), text: () => 'Drag its top file away. Once each.' },
  { id: 'door', when: (s) => s.turn === 1 && !s.doors.some((d) => d.open) && crew(s).every((c) => !c.acted), text: () => 'Click the door. Opening it costs nothing.' },
  { id: 'drag', when: (s) => !!body(s), text: (s) => { const b = body(s)!; return `Drag motor from ${short(b)} to ${short(by(s, b, 3)[0])}.`; } },
  { id: 'lock', when: lockedDoor, text: () => 'Drag lock out of the room. It opens.' },
  { id: 'shot', when: (s) => standing(s).some((u) => u.aware && by(s, u, 2).some((c) => c.rounds > 0 && c.ap > 0)), text: () => 'A shot destroys the top file. One round.' },
  { id: 'back', when: (s) => standing(s).some((u) => !u.aware), text: () => 'Its back is turned. Your lamp shows you.' },
  { id: 'free', when: (s) => crew(s).some((c) => c.free >= 1), text: () => 'Stopped at first sight. The rest is free.' },
  { id: 'red', when: (s) => !!grab(s), text: (s) => { const t = grab(s)!; return `Red: ${short(s.units.find((u) => u.id === t.by))} takes ${t.takes[0]!.kind} if you end.`; } },
  { id: 'squares', when: (s) => s.turn === 1 && crew(s).some((c) => c.ap === 1), text: () => 'White squares are actions. Each has two.' },
  { id: 'walk', when: (s, e) => s.turn === 1 && !!has(e, 'file') && crew(s).some((c) => c.acted && c.ap > 0), text: () => 'Now walk. More motors, longer steps.' },
  { id: 'join', when: (_, e) => !!has(e, 'join'), text: (s, e) => `${short(s.units.find((u) => u.id === has(e, 'join')?.who))} is yours now. Bring them home.` },
  { id: 'heard', when: (_, e) => !!has(e, 'hear'), text: () => 'The room is known. The tile is not.' },
  { id: 'clock', when: (s) => s.order === null && s.clock <= 4, text: (s) => `${s.clock} turns left. Reach the helm.` },
  { id: 'lamp', when: (s) => s.turn >= 3 && crew(s).some((c) => c.lamp && !c.acted), text: () => 'Lamps switch only before the first action.' },
];

/** The next line of help on the first ship, or null. `seenPrompts` holds the ids already shown; each is shown once. */
export function nextPrompt(state: State, lastEvents: readonly Event[], seenPrompts: ReadonlySet<string> | readonly string[]): Prompt | null {
  if (state.phase === 'over') return null;
  const old = new Set(seenPrompts), rule = RULES.find((r) => !old.has(r.id) && r.when(state, lastEvents));
  return rule ? { id: rule.id, text: rule.text(state, lastEvents) } : null;
}
export const PROMPT_IDS: readonly string[] = RULES.map((r) => r.id);
