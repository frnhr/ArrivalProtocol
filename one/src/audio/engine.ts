import { BEAT } from '../sim/files';
import type { Event, State } from '../sim/types';
import type { Frame, Sound } from '../game/contracts';
import { Effects } from './effects';
import { Band } from './instruments';
import { Mixer } from './mixer';
import type { SampleBank } from './samples';
import { Score, TEMPO, type Mood } from './score';
import { Tension } from './tension';
import type { SceneName } from './theory';

// Joins the parts on any BaseAudioContext, live or offline. It never reads a clock but the context's own.
//
// The music has no tempo of its own in a battle. Its position is the sim's: beat = tick / 10. So a gun that fires on the beat
// fires on the kick, a frozen world holds its chord, and every move you make plays the next piece of the tune.

/** Music sounds this long after the sim says so: enough to hide a late frame, too short to hear. */
const LATENCY = 0.022;
/** How far ahead notes are handed to the audio thread. */
const LOOKAHEAD = 0.13;
const FOLLOWS_SIM: ReadonlySet<SceneName> = new Set(['battle', 'boss', 'entry']);
const FIRST_GUESS = 0.56;          // seconds a beat until the real pace has been measured
/** Seconds of nothing before a scene's music. After a death the silence is the point, and it is what makes the muzak funny. */
const HUSH: Partial<Record<SceneName, number>> = { dead: 1.5 };

export class Engine {
  private readonly mixer: Mixer;
  private readonly band: Band;
  private readonly score: Score;
  private readonly effects: Effects;
  private readonly tension: Tension;

  private scene: SceneName | null = null;
  private region = 0;
  private beatSeconds = FIRST_GUESS;

  // Where the song is: at context time `anchorTime` it is on beat `anchorBeat`.
  private anchorTime = 0;
  private anchorBeat = 0;
  private nextStep = 0;            // sixteenth
  private stopBeat = Infinity;     // the act ends here, so nothing beyond it may be scheduled yet
  private running = false;
  private runFrom: { time: number; beat: number } | null = null;

  private open = true;
  private closedAt = 0;
  private lastFlow = 0;
  private lastFrame = -1;
  private lastTick = 0;
  private beginAt = Infinity;      // the scene's music starts here: it has been announced and still holds its breath
  private asleep = false;          // all volumes are down: nothing is followed
  private introUntil = 0;
  private over = false;
  private readonly mood: Mood = { threat: 0, gateLit: false, heatAt: Infinity };

  constructor(private readonly ctx: BaseAudioContext, bank: SampleBank) {
    this.mixer = new Mixer(ctx);
    this.band = new Band(ctx, this.mixer, bank);
    this.score = new Score(this.band, this.mixer);
    this.effects = new Effects(ctx, this.mixer, bank, this.band);
    this.tension = new Tension(ctx, this.mixer, bank, this.band);
  }

  enter(name: SceneName, region: number): void {
    const now = this.ctx.currentTime, follows = FOLLOWS_SIM.has(name);
    // Menus may announce themselves every time they redraw; a battle announced twice is a new battle.
    if (!follows && name === this.scene && region === this.region) return;
    this.scene = name;
    this.region = region;
    this.tension.release(now);
    this.running = false;
    const hush = HUSH[name] ?? 0;
    this.beginAt = now + hush;
    if (hush) this.score.hush(now); else this.begin(name, now);
  }

  private begin(name: SceneName, now: number): void {
    const tempo = TEMPO[name], follows = FOLLOWS_SIM.has(name);
    this.beginAt = Infinity;
    this.beatSeconds = tempo ? 60 / tempo : FIRST_GUESS;
    this.score.enter(name, this.region, now + 0.05, this.beatSeconds);
    this.effects.enter(name, this.region, this.score.tonic);
    this.anchorTime = now + 0.12;
    this.anchorBeat = 0;
    this.nextStep = 0;
    this.lastTick = 0;
    this.runFrom = null;
    this.over = false;
    this.running = !follows;
    this.stopBeat = follows ? 0 : Infinity;
    this.mood.threat = 0;
    this.mood.gateLit = false;
    this.mood.heatAt = Infinity;
    this.setOpen(true, now);
    if (follows) {
      if (this.mixer.musicUp) this.score.sting(now + 0.12, this.beatSeconds);
      this.introUntil = now + 0.12 + this.beatSeconds * 3.4;
    }
  }

  events(list: readonly Event[], state: State): void {
    if (this.mixer.effectsUp) this.effects.events(list, state, this.timeOf(state.tick / BEAT));
  }

  ui(name: Parameters<Sound['ui']>[0]): void { if (this.mixer.effectsUp) this.effects.ui(name, this.ctx.currentTime); }

  setVolume(music: number, effects: number): void { this.mixer.setVolume(music, effects, this.ctx.currentTime); }

  /** Every volume is down and the last fade is over: the context's clock may stop. */
  get silent(): boolean { return this.mixer.silent; }

  /** When a song beat sounds: on the grid while time runs, at once while it does not. */
  private timeOf(beat: number): number {
    const now = this.ctx.currentTime;
    if (!this.running) return now;
    const at = this.anchorTime + (beat - this.anchorBeat) * this.beatSeconds;
    return Math.max(now, Math.min(now + 2 * LATENCY, at));
  }

  private songBeat(now: number): number { return this.anchorBeat + (now - this.anchorTime) / this.beatSeconds; }

  private setOpen(open: boolean, at: number): void {
    if (open === this.open) return;
    this.open = open;
    this.mixer.setOpen(open, at);
    if (!open) this.closedAt = at;
  }

  frame(f: Frame): void {
    const now = this.ctx.currentTime, s = f.state;
    this.lastFrame = now;
    this.over = s.over !== null;
    if (!this.scene || !FOLLOWS_SIM.has(this.scene)) return;
    if (this.mixer.silent) { this.asleep = true; return; }
    const paused = f.dt === 0, moving = s.act !== null && !paused;

    const undone = s.tick < this.lastTick;                // the song goes back with the world
    if (undone || this.asleep) {
      this.asleep = false;
      this.running = false;
      this.runFrom = null;
      this.nextStep = Math.ceil(s.tick / BEAT * 4 - 1e-6);
      this.score.holdChord(this.nextStep, now);
    }
    if (undone) {
      if (this.mixer.effectsUp) this.effects.rewind(now);
      this.mixer.unduck(now);
      this.score.wake(now);
    }
    this.lastTick = s.tick;

    this.followSim(s, f.alpha, moving, now);

    const rising = f.flow > this.lastFlow;
    this.lastFlow = f.flow;
    // The end of a battle, won or lost, is always heard in the open.
    const open = this.over || (!paused && (moving || (rising ? f.flow > 0.04 : f.flow > 0.75)));
    if (open !== this.open && (open || now >= this.introUntil)) {
      const deep = open ? 1 - Math.exp(-(now - this.closedAt) / 0.45) : 0;
      this.setOpen(open, now);
      if (open) this.score.stir();
      // The longer it was held under, the harder it breaks the surface.
      if (this.mixer.musicUp) {
        if (open && moving) { this.band.hit('slam', now, 0.25 + 0.6 * deep); if (deep > 0.9) this.band.hit('openHat', now, 0.4); }
        if (!open && !paused) this.band.hit('gulp', now + 0.03, 0.5);
      }
    }

    if (this.over) {
      this.tension.release(now);
      if (s.over === 'dead') this.score.hush(now);
      return;
    }
    const p = this.tension.read(s);
    this.mood.threat = p.threat;
    this.mood.gateLit = s.tick >= s.gateAt;
    this.mood.heatAt = s.entry ? s.entry.next / BEAT : Infinity;
    this.tension.frame(s, f.alpha, moving, this.score.tonic, now);
    if (this.mixer.effectsUp) this.effects.frame(s, this.timeOf(s.tick / BEAT));
  }

  /** Keep the song glued to tick + alpha, measuring how long a beat really takes on this machine. */
  private followSim(s: State, alpha: number, moving: boolean, now: number): void {
    if (!moving || !s.act) { this.running = false; this.runFrom = null; return; }
    const beat = (s.tick + alpha) / BEAT;
    this.stopBeat = (s.tick + s.act.dig + s.act.left) / BEAT;
    const expected = this.songBeat(now + LATENCY);
    if (!this.running || !this.runFrom || Math.abs(beat - expected) > 0.2) {
      this.running = true;
      this.anchorBeat = beat;
      this.anchorTime = now + LATENCY;
      this.runFrom = { time: now, beat };
      this.nextStep = Math.max(this.nextStep, Math.ceil(beat * 4 - 0.6));
      return;
    }
    const measured = beat - this.runFrom.beat;
    if (measured > 0.8) {
      const pace = Math.min(1.2, Math.max(0.3, (now - this.runFrom.time) / measured));
      this.beatSeconds += (pace - this.beatSeconds) * 0.04;
    }
    // Re-anchor here and lean a little toward what the sim says; a jump would be heard as a stumble.
    this.anchorTime = now + LATENCY;
    this.anchorBeat = expected + (beat - expected) * 0.12;
  }

  /** Hand the audio thread everything that sounds within the lookahead. Call it every 25 ms or so. */
  pump(): void {
    const now = this.ctx.currentTime, scene = this.scene;
    this.mixer.sweep(now);
    if (!scene || this.mixer.silent) return;
    if (now >= this.beginAt) this.begin(scene, now);
    const follows = FOLLOWS_SIM.has(scene);
    if (follows && now - this.lastFrame > 0.3 && this.running) {
      // The battle stopped sending frames: a cut scene has the picture now.
      this.running = false;
      this.runFrom = null;
      this.tension.release(now);
    }
    if (this.running) {
      const until = now + LOOKAHEAD;
      for (;;) {
        const beat = this.nextStep / 4;
        const at = this.anchorTime + (beat - this.anchorBeat) * this.beatSeconds;
        if (at >= until || beat >= this.stopBeat - 1e-6) break;
        // After a stall, drop what is long past instead of firing it all at once.
        // With the music down only the harmony is kept, so that it comes back in the right place.
        if (!this.mixer.musicUp) { if (this.nextStep % 16 === 0) this.score.holdChord(this.nextStep, now); }
        else if (at > now - 0.09) this.score.play(this.nextStep, Math.max(at, now), this.beatSeconds, this.mood);
        this.nextStep++;
      }
    }
    if (!follows || this.over || !this.mixer.musicUp || now < this.introUntil) return;
    this.tension.heart(now, now + LOOKAHEAD, this.open ? -1 : now - this.closedAt);
    if (!this.open) this.score.still(Math.max(0, this.nextStep - 1), now, now + LOOKAHEAD);
  }
}

