import { BEAT, FILES, HULLS } from '../sim/files';
import type { Body, Event, FileKind, HullKind, State } from '../sim/types';

// Little scenes played on the battle plane while no battle is on: the title's ship at work, and the convoy of the opening
// film. Each has a State of its own that the ship and effect layers draw like any other, and says what happens in it with
// the events a battle would send. No rules run here: these are puppets, and the hand that moves them is in this file.

/** Where events go. Called while the bodies they name are still in the state. */
export type Say = (e: Event) => void;

export const blank = (): State => ({
  tick: 0, nextId: 1, bodies: [], youBody: 0, act: null, trace: 0, traceMax: 1, traceFrom: null, gateAt: 0, waves: [], flare: null, entry: null,
  mods: { lowOrbit: false, patches: [] }, over: null, events: [], combos: [], shake: [], lost: 0, killer: null,
});

/** Add a body the way a battle numbers them: the body first, then its files from the top down. */
function place(s: State, hull: HullKind, files: readonly FileKind[], x: number, z: number, crew = 0): Body {
  const body: Body = {
    id: s.nextId++, hull, name: HULLS[hull].name, x, z, slots: Math.max(HULLS[hull].slots, files.length), files: [], target: null, crew, freed: crew > 0, ttl: null,
    bubbleDown: 0, asleep: 0, owner: null, age: 0, bounce: 0, turned: false,
  };
  for (const kind of files) body.files.push({ id: s.nextId++, kind, t: 3 * BEAT, n: FILES[kind].charges ?? 0 });
  s.bodies.push(body);
  return body;
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

// ---------------------------------------------------------------- the title

/** One visit, in seconds from the moment the missile leaves for you. */
const CUES = { seen: 3.4, beam: 3.0, land: 4.9, dive: 5.7, drop: 7.6, next: 12 };
const FIRST_VISIT = 1.6;           // seconds the ship is alone when the title comes up
/** Where missiles come from, where they are caught, and where the bomb is let go. All to the lower left, clear of the title's windows. */
const VISITS: readonly { from: [number, number]; at: [number, number]; to: [number, number] }[] = [
  { from: [-12, 5.0], at: [-4.9, 2.3], to: [-0.9, 3.0] },
  { from: [-13, 0.5], at: [-5.3, 0.4], to: [-1.8, 3.1] },
  { from: [-10, 9.0], at: [-4.0, 3.4], to: [0.6, 3.1] },
];
const FAR_AWAY = 34;               // units: well past the right edge on any screen

/** Your ship (body 1) at rest. Now and then a missile glides in, loses its bomb to the beam and has no idea what to do next. */
export class Vignette {
  readonly state = blank();
  private readonly ship: Body;
  private missile: Body | null = null;
  private bomb: Body | null = null;
  private clock = CUES.next - FIRST_VISIT;
  private visit = -1;
  private leaving = -1;            // seconds since it fired up; below 0 it stays

  constructor(ship: { hull: HullKind; files: readonly FileKind[] }, private readonly say: Say) {
    this.ship = place(this.state, ship.hull, ship.files, 0, 0);
    this.state.youBody = this.ship.id;
  }

  get hull(): HullKind { return this.ship.hull; }

  /** `calm`: nothing comes by, the ship only bobs. */
  play(dt: number, calm: boolean): void {
    if (this.leaving >= 0) this.fly(dt);
    if (calm && !this.missile && !this.bomb) return;
    const before = this.clock, now = this.clock += dt, spot = VISITS[Math.max(0, this.visit) % VISITS.length]!;
    const passes = (at: number): boolean => before < at && now >= at;
    if (now >= CUES.next && this.leaving < 0) { this.arrive(); return; }
    if (this.missile) {
      // It comes in fast and brakes, as if it had to make up its mind.
      const t = 1 - (1 - clamp01(now / CUES.seen)) ** 2.6, creep = Math.max(0, now - CUES.seen) * 0.12;
      this.missile.x = mix(spot.from[0], spot.at[0], t) + creep;
      this.missile.z = mix(spot.from[1], spot.at[1], t) - Math.sin(Math.PI * t) * 0.8;
    }
    if (passes(CUES.beam) && this.leaving < 0) this.lift(spot.to);
    const { act } = this.state;
    if (act?.lifted) {
      act.left = act.total * (1 - clamp01((now - CUES.beam) / (CUES.land - CUES.beam))) + 1;       // the effects read it one tick ahead
      if (now >= CUES.land) this.letGo(spot.to);
    }
    if (passes(CUES.dive)) this.missile = this.fall(this.missile);
    if (passes(CUES.drop)) this.bomb = this.fall(this.bomb);
  }

  private arrive(): void {
    this.clock = 0;
    const spot = VISITS[++this.visit % VISITS.length]!;
    this.missile = place(this.state, 'missile', ['bomb', 'engine'], ...spot.from);
    this.missile.target = this.ship.id;
  }

  private lift([x, z]: [number, number]): void {
    const { missile, state } = this, bomb = missile?.files.shift();
    if (!missile || !bomb) return;
    const total = Math.round((CUES.land - CUES.beam) * BEAT);
    state.act = { action: { type: 'drop', file: bomb.id, x, z }, dig: 0, left: total, total, lifted: bomb, from: missile.id, touching: null, scooped: [] };
    this.say({ k: 'lift', file: bomb.id, kind: 'bomb', from: missile.id });
    missile.target = null;                                  // without a bomb it is nobody's enemy
  }

  private letGo([x, z]: [number, number]): void {
    const { state } = this, file = state.act?.lifted;
    if (!file) return;
    this.bomb = place(state, 'loose', [], x, z);
    this.bomb.files.push(file);
    state.act = null;
    this.say({ k: 'spawn', body: this.bomb.id, from: this.ship.id });
  }

  private fall(body: Body | null): null {
    if (!body) return null;
    this.say({ k: 'fall', body: body.id });
    this.state.bodies = this.state.bodies.filter((b) => b !== body);
    return null;
  }

  /** Fire up and go, to the right. It takes `seconds`; the State keeps going without the ship. */
  leave(): void {
    if (this.leaving >= 0) return;
    const { act } = this.state;
    if (act?.action.type === 'drop') this.letGo([act.action.x, act.action.z]);
    this.leaving = 0;
    this.state.act = { action: { type: 'fly', x: FAR_AWAY, z: 0 }, dig: 0, left: 1, total: 1, lifted: null, from: null, touching: null, scooped: [] };
  }

  private fly(dt: number): void {
    this.leaving += dt;
    const t = this.leaving;
    // It settles back on its engine for a moment, then it is gone.
    this.ship.x = -0.55 * Math.sin(Math.PI * clamp01(t / 0.34)) + FAR_AWAY * clamp01((t - 0.2) / 0.7) ** 2.6;
  }
}

// ---------------------------------------------------------------- the opening film

type Part = [hull: HullKind, x: number, z: number, crew: number, files: FileKind[]];
/** The convoy, in the order the update takes it: from far away toward you. */
const CONVOY: readonly Part[] = [
  ['needle', 26, -46, 140, ['gun', 'engine']],
  ['barge', -22, -40, 320, ['plate', 'mass', 'engine']],
  ['lancer', 8, -34, 180, ['plate', 'gun', 'engine']],
  ['station', 23, -25, 420, ['plate', 'shield', 'forge']],
  ['liner', -16, -21, 900, ['plate', 'plate', 'engine']],
  ['needle', 4, -17, 120, ['hook', 'engine']],
  ['warden', 17, -10, 260, ['plate', 'shield', 'engine']],
  ['barge', -12.5, -7, 380, ['plate', 'plate', 'engine']],
  ['liner', 6.5, -4, 1100, ['plate', 'plate', 'plate', 'engine']],
];
const YOU_AT: [number, number] = [-3.5, 5];
const DARK_AFTER = 0.55;           // seconds from the wipe to the moment the bleached windows go out, too

/** Lit ships as far as you can see, and you among them. */
export class Convoy {
  readonly state = blank();
  readonly you: Body;
  readonly ships: Body[];
  private readonly fading: { body: Body; left: number }[] = [];

  constructor(private readonly say: Say) {
    this.you = place(this.state, 'tug', ['plate', 'plate', 'engine', 'you'], ...YOU_AT);
    this.state.youBody = this.you.id;
    this.ships = CONVOY.map(([hull, x, z, crew, files]) => place(this.state, hull, files, x, z, crew));
  }

  play(dt: number): void {
    for (const f of this.fading) if ((f.left -= dt) <= 0) f.body.crew = 0;
    while (this.fading.length && this.fading[0]!.left <= 0) this.fading.shift();
  }

  take(i: number): void {
    const body = this.ships[i];
    if (!body) throw new Error(`the film has ${this.ships.length} ships, no number ${i}`);
    if (!body.freed) return;
    body.freed = false;
    body.files.unshift({ id: this.state.nextId++, kind: 'update', t: FILES.update.period! * BEAT, n: 0 });
    this.say({ k: 'infected', body: body.id });
    this.fading.push({ body, left: DARK_AFTER });
  }
}
