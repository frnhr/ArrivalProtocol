// Decides what is heard of each event, by whom, from where. Knows the rules' idea of air and sound; makes no noise itself.
import type { Event, FolderRef, Sound, SoundCue, State, Tile, UiSound } from '../app/types';
import { gridOf } from '../sim/grid';
import { heardNow, soundZone } from '../sim/know';
import type { Unit } from '../sim/types';
import { DEAD_STEP, type Engine, type Play, type Scene } from './engine';

/** Seconds a tile, as src/view plays a walk (PACE in view/playback.ts). */
const OURS = 0.28, THEIRS = 0.35;
/** From the event of a file (the hand closes on it) to where it is seated. */
const CARRY = 0.42;

interface Spot { pan: number; far: number; dist: number; air: boolean }
type Listen = Parameters<Sound['listen']>[0];

export class Director {
  private at: Tile = [0, 0];
  private quarter = 0;
  private pressure = false;
  private seen = new Map<string, number>();
  private calls = -1;
  private hears = 0;
  private hearsAt = -9;
  private heat: { at: number; every: number; left: number; warm: boolean } | null = null;
  private clampAt = Infinity;
  private cutAt = Infinity;
  private walks = new Map<string, number>();
  constructor(private readonly e: Engine) {}

  scene(name: Scene): void {
    const m = this.e.mood;
    if (m.scene === name) return;
    if (name !== 'deck') { this.e.heard.clear(); this.heat = null; m.station = false; m.damp = false; }
    if (name === 'desk' || name === 'none') { m.burning = false; this.clampAt = this.cutAt = Infinity; }
    if (name === 'deck') { m.burning = false; this.calls = -1; this.clampAt = this.cutAt = Infinity; }
    this.e.stop('distant', 0.3);
    m.scene = name;
  }

  listen(o: Listen): void {
    const m = this.e.mood;
    this.at = o.at;
    this.quarter = ((Math.round(o.quarter ?? 0) % 4) + 4) % 4;
    this.pressure = o.air;
    m.air = o.air;
    m.dread = Number.isFinite(o.dread) ? o.dread : 0;
    m.breath = o.breath;
    m.person = o.person ?? true;
  }

  /** Room, station and burn are read from the state of every event; the `turn` that opens a mission is enough. */
  private read(s: State): void {
    const m = this.e.mood, g = gridOf(s.deck), here = g.room[this.at[1] * g.w + this.at[0]] ?? -1, def = s.deck.rooms[here];
    m.station = s.deck.rooms.some((r) => r.kind === 'office');
    if (def) {
      m.hall = def.kind === 'engine' ? 'engine' : def.kind === 'corridor' || def.kind === 'hold' ? 'long' : 'small';
      m.damp = def.kind === 'galley' || def.kind === 'cabins' || def.kind === 'ward' || def.kind === 'hold';
    }
    if (s.phase !== 'over') { m.burning = s.order === 'burn'; this.clampAt = this.cutAt = Infinity; }
    this.e.heard.clear();
    if (this.pressure) for (const [who, room] of heardNow(s)) this.e.heard.set(who, this.centre(s, room));
  }

  private spot(s: State, t: Tile): Spot {
    const g = gridOf(s.deck), dx = t[0] - this.at[0], dy = t[1] - this.at[1], dist = Math.hypot(dx, dy);
    const side = [dx, -dy, -dx, dy][this.quarter]!, here = g.room[this.at[1] * g.w + this.at[0]] ?? -1, there = g.room[t[1] * g.w + t[0]] ?? -1;
    const air = this.pressure && there >= 0 && (there === here || soundZone(s, here).has(there));
    return { pan: Math.max(-0.85, Math.min(0.85, side / (3 + Math.abs(side) * 0.7))), far: Math.min(1, dist / 14 + (there !== here ? 0.25 : 0)), dist, air };
  }
  private centre(s: State, room: number): Spot {
    const g = gridOf(s.deck), t = g.roomTiles[room] ?? [];
    let x = 0, y = 0;
    for (const i of t) { x += i % g.w; y += Math.floor(i / g.w); }
    return this.spot(s, [Math.round(x / Math.max(1, t.length)), Math.round(y / Math.max(1, t.length))]);
  }
  /** How something at a place reaches the ears: loud and clear near by, dull and full of echo far away. */
  private from(p: Spot, air: number, bone: number, o: Play = {}): Play {
    const near = 1 / (1 + (p.dist / 4) ** 1.25);
    return { ...o, air: p.air ? air * near : 0, bone: bone / (1 + p.dist / 3.5), pan: p.pan, dull: 700 + 14000 * (1 - p.far) ** 2.4, near: 0.35 + 0.2 * p.far, far: (0.1 + 0.8 * p.far) };
  }
  private unit(s: State, id: string): Unit | undefined { return s.units.find((u) => u.id === id); }
  private shown(s: State, t: Tile): boolean { return !!s.visible[t[1] * gridOf(s.deck).w + t[0]]; }
  private where(s: State, r: FolderRef, by: Unit | undefined): Tile {
    if ('unit' in r) return this.unit(s, r.unit)?.at ?? this.at;
    if ('room' in r && by) return by.at;
    if ('room' in r) { const g = gridOf(s.deck), i = g.roomIndex.get(r.room), t = i === undefined ? undefined : g.roomTiles[i]?.[0]; if (t !== undefined) return [t % g.w, Math.floor(t / g.w)]; }
    return by?.at ?? this.at;
  }

  event(ev: Event, s: State): void {
    const e = this.e, now = e.now;
    if (e.mood.scene !== 'deck') return;
    this.read(s);
    switch (ev.t) {
      case 'walk': {
        const u = this.unit(s, ev.who);
        if (!u || !ev.seen && u.kind !== 'crew' && u.kind !== 'survivor') return;
        const id = `walk:${ev.who}`, own = u.kind !== 'standing', path = ev.path;
        e.stop(id, 0.05);
        this.walks.set(ev.who, now);
        if (own) path.forEach((t, i) => {
          const p = this.spot(s, t), mine = p.dist < 0.5 || (path[path.length - 1]![0] === this.at[0] && path[path.length - 1]![1] === this.at[1]);
          const wait = (i + 0.75) * OURS + (i % 2) * 0.018, weight = i % 2 ? 0.86 : 1;
          const o = mine ? { air: e.air ? 0.09 : 0, bone: 0.2 * weight, suit: 0.055 * weight, near: 0.35, far: 0.12 } : this.from(p, 0.17 * weight, 0.12 * weight);
          e.play('boot', { ...o, wait, group: id });
          if (mine && i < path.length - 1) e.play('release', { bone: 0.14, suit: 0.05, air: e.air ? 0.05 : 0, wait: wait + 0.13, group: id });
        });
        else {
          const time = path.length * THEIRS, steps = Math.max(1, Math.round(time / 0.7));
          for (let i = 0; i < steps; i++) {
            const t = path[Math.min(path.length - 1, Math.floor(((i + 1) / steps) * path.length - 0.001))]!;
            e.play('dead-step', this.from(this.spot(s, t), 0.34, 0.26, { wait: Math.max(0, (i + 1) * (time / steps) - 0.55), take: i % 2, group: id }));
          }
        }
        return;
      }
      case 'door': {
        const d = s.deck.doors.find((q) => q.id === ev.door);
        if (d) e.play(ev.open ? 'door-open' : 'door-close', this.from(this.spot(s, d.a), 0.34, 0.26));
        return;
      }
      case 'lamp': {
        const u = this.unit(s, ev.who), p = this.spot(s, u?.at ?? this.at);
        e.play('lamp', p.dist < 0.5 ? { suit: 0.3, take: ev.on ? 0 : 1 } : { radio: 0.12, take: ev.on ? 0 : 1 });
        return;
      }
      case 'file': this.file(ev, s); return;
      case 'gone': e.play('shards', this.from(this.spot(s, this.where(s, ev.from, undefined)), 0.5, 0.12, { wait: 0.06 })); return;
      case 'shot': {
        const u = this.unit(s, ev.who), v = this.unit(s, ev.target), p = this.spot(s, u?.at ?? this.at), q = this.spot(s, v?.at ?? this.at), own = p.dist < 0.5;
        if (p.air) { e.play('shot-air', { ...this.from(p, 1.05, 0), near: 0.8, far: 1.1 }); e.dip(-9, 0.5, 2.4, 2600); }
        e.play('shot-bone', { bone: own ? 0.42 : 0.2 / (1 + p.dist / 6), suit: own ? 0.32 : 0.04, out: own ? 0.1 : 0.04 });
        if (ev.hit) e.play('impact', this.from(q, 0.75, 0.4, { wait: 0.03 + q.dist * 0.004 }));
        else e.play('knock', this.from(q, 0.5, 0.3, { wait: 0.05, speed: 1.25 }));
        return;
      }
      case 'fall': e.play('fall', this.from(this.spot(s, this.unit(s, ev.who)?.at ?? this.at), 0.55, 0.42, { wait: ev.why === 'shot' ? 0.1 : 0 })); return;
      case 'sign': {
        const u = this.unit(s, ev.who), p = this.spot(s, u?.at ?? this.at);
        if (!p.air && u && !this.shown(s, u.at)) return;
        e.play('stand', this.from(p, 0.55, 0.42));
        e.play('call', { radio: 0.05, wait: 0.2 });
        if (u?.ours) e.play('carrier', { radio: 0.3, wait: 0.35 });
        return;
      }
      case 'back': e.play('in-hard', { radio: 0.26, wait: 0.25, take: 2, speed: 0.8 }); e.play('out-hard', { radio: 0.22, wait: 1.5, take: 1, speed: 0.85 }); e.play('squelch', { radio: 0.3 }); return;
      case 'vent': {
        const g = gridOf(s.deck), i = g.roomIndex.get(ev.room) ?? -1, here = g.room[this.at[1] * g.w + this.at[0]] ?? -1, p = this.centre(s, i);
        if (i === here || e.air) { e.play('vent', { out: i === here ? 0.95 : 0.3, bone: i === here ? 0.5 : 0.2, pan: i === here ? 0 : p.pan }); e.mood.air = i === here ? false : e.mood.air; e.dip(-5, 0.7, 2); }
        else e.play('vent', { bone: 0.4 / (1 + p.dist / 8), speed: 0.8 });
        return;
      }
      case 'fill': {
        const g = gridOf(s.deck), i = g.roomIndex.get(ev.room) ?? -1, p = this.centre(s, i), here = i === g.room[this.at[1] * g.w + this.at[0]];
        e.play('fill', here ? { out: 0.4, bone: 0.3 } : { bone: 0.18 / (1 + p.dist / 8) });
        return;
      }
      case 'breath': {
        if (ev.left === null) { e.play('squelch', { radio: 0.2 }); return; }
        // As many pips as turns are left; each person's suit has its own pitch.
        const i = Math.max(0, s.units.findIndex((u) => u.id === ev.who)), mine = this.spot(s, this.unit(s, ev.who)?.at ?? this.at).dist < 0.5;
        for (let k = 0; k < Math.max(1, Math.min(4, ev.left)); k++) e.play('caution', { ...(mine ? { suit: 0.13 } : { radio: 0.1 }), wait: k * 0.27, speed: [1, 0.89, 1.122, 0.794][i % 4]! });
        return;
      }
      case 'dead': {
        const u = this.unit(s, ev.who), mine = this.spot(s, u?.at ?? this.at).dist < 0.5;
        if (ev.why === 'air') { if (mine) { e.gasp(5.5); e.play('last', { suit: 0.28 }); } else e.play('last', { radio: 0.45 }); }
        e.play('carrier', { radio: 0.42, wait: ev.why === 'air' ? 3.4 : 0.15 });
        e.dip(-6, 3.5, 4);
        return;
      }
      case 'see': {
        const u = this.unit(s, ev.who), last = this.seen.get(ev.who) ?? -99;
        this.seen.set(ev.who, now);
        if (!u) return;
        if (u.kind !== 'standing') { if (ev.first) e.play('squelch', { radio: 0.16 }); return; }
        if (ev.first) { e.play('pressure', { out: 0.46, group: 'pressure' }); e.dip(-10, 1.9, 4, 900); e.gasp(2.6); }
        else if (now - last > 6) { e.play('pressure', { out: 0.22, speed: 1.12 }); e.gasp(1.2); }
        return;
      }
      case 'lost': e.play('ui-tick', { out: 0.7, speed: 0.6 }); return;
      case 'hear': {
        const i = gridOf(s.deck).roomIndex.get(ev.room);
        if (i === undefined) return;
        if (now - this.hearsAt > 3) this.hears = 0;
        this.hearsAt = now;
        if (this.hears++ < 2) { const p = this.centre(s, i); if (p.air) e.distant(p, 3 - this.hears); }
        return;
      }
      case 'aware': {
        const u = this.unit(s, ev.who);
        if (!u) return;
        const p = this.spot(s, u.at);
        if (p.air || this.shown(s, u.at)) e.play('neck', this.from(p, 0.7, 0.4));
        return;
      }
      case 'called':
        if (this.calls !== s.turn) { this.calls = s.turn; e.play('call', { radio: e.mood.station ? 0.13 : 0.075, speed: 1 }); }
        return;
      case 'join': e.play('squelch', { radio: 0.25 }); e.play('out', { radio: 0.2, wait: 0.2, speed: 1.05 }); return;
      case 'hold': e.play('cock', { bone: 0.5, suit: 0.2, air: 0.25 }); return;
      case 'order':
        e.play('order', { out: 0.42, bone: 0.4, air: 0.2, far: 0.7 });
        if (ev.order === 'burn') { e.play('ignition', { bone: 0.45, out: 0.25, wait: 1.5 }); e.mood.burning = true; }
        else { e.play('puff', { bone: 0.4, out: 0.12, take: 0, wait: 2 }); e.play('puff', { bone: 0.34, out: 0.1, take: 1, wait: 3.1 }); }
        return;
      case 'sun': this.heat = { at: now + 0.3, every: ev.lit ? 0.13 : 0.3, left: ev.lit ? 26 : 11, warm: ev.lit }; return;
      case 'turn':
        if (ev.whose === 'theirs') { e.play('ui-tick', { ui: 0.8, speed: 0.5 }); e.dip(-3, 0.4, 1.4); }
        else if (ev.clock <= 3) for (let k = 0; k < ev.clock; k++) e.play('ui-key', { ui: 0.45, speed: 0.55, wait: k * 0.16 });
        else e.play('ui-tick', { ui: 0.8, speed: 0.75 });
        return;
      case 'over':
        e.stop('distant', 0.4);
        if (ev.result.end === 'docked') { e.play('puff', { bone: 0.4, out: 0.12, wait: 0.6, take: 1 }); this.clampAt = now + 3.2; }
        else if (ev.result.end === 'burned') { e.mood.burning = true; this.cutAt = now + 7; }
        else { e.play('carrier', { radio: 0.4, wait: 1.2 }); e.play('groan', { bone: 0.9, out: 0.35, take: 0, speed: 0.45 }); e.dip(-14, 6, 6, 500); }
        return;
    }
  }

  private file(ev: Extract<Event, { t: 'file' }>, s: State): void {
    const e = this.e, by = ev.by ? this.unit(s, ev.by) : undefined;
    const a = this.spot(s, this.where(s, ev.from, by)), b = this.spot(s, this.where(s, ev.to, by));
    if (ev.how === 'taken') {
      // A hand on your chest: through the suit, without any distance.
      const own = a.dist < 0.5;
      e.play('glove', own ? { suit: 0.4, bone: 0.36, air: 0.12 } : this.from(a, 0.45, 0.28, { suit: 0.05 }));
      e.play('seat', this.from(b, 0.3, 0.22, { wait: 1.6, speed: 0.8 }));
      if (own) e.gasp(1.7);
      return;
    }
    const lane = (p: Spot, level: number, o: Play): Play => p.dist < 0.5 ? { ...o, suit: level * 0.32, bone: level * 0.34, air: level * 0.2 } : this.from(p, level * 0.45, level * 0.2, { ...o, suit: level * 0.07 });
    if (ev.how === 'drop') { e.play('seat', this.from(b, 0.3, 0.2, { wait: 0.7, speed: 0.72 })); return; }
    e.play('pull', lane(a, ev.how === 'steal' ? 1 : 0.85, {}));
    if (!('cage' in ev.to)) e.play('seat', lane(b, 1, { wait: CARRY }));
    else { e.play('seat', { suit: 0.28, bone: 0.28, wait: CARRY, speed: 0.86 }); e.play('door-close', { bone: 0.12, wait: CARRY - 0.55, speed: 1.5 }); }
    if (ev.file.kind === 'guest') e.play('call', { radio: 0.06, wait: CARRY + 0.3, speed: 'cage' in ev.to ? 0.94 : 1 });
  }

  cue(name: SoundCue): void {
    const e = this.e;
    switch (name) {
      case 'puff': e.play('puff', { bone: 0.4, out: 0.12 }); return;
      case 'clamp': this.clampAt = Infinity; e.play('clamp', { bone: 0.4, out: 0.36 }); return;
      case 'burn': if (!e.mood.burning) { e.play('ignition', { bone: 0.45, out: 0.25 }); e.mood.burning = true; } this.cutAt = Infinity; return;
      case 'cutoff': this.cutAt = Infinity; e.mood.burning = false; e.play('cutoff', { bone: 0.34, out: 0.22 }); return;
      case 'call': e.play('call', { radio: 0.16 }); return;
      case 'still': e.stop('score', 3); e.gasp(3600); e.dip(-60, 3600, 1); return;
    }
  }
  ui(name: UiSound): void { this.e.play(`ui-${name}`, { ui: 0.62 }); }

  advance(now: number): void {
    const e = this.e;
    if (now > this.clampAt) this.cue('clamp');
    if (now > this.cutAt) this.cue('cutoff');
    const h = this.heat;
    if (h && now > h.at) {
      // Many at first, then fewer and fewer.
      h.left--;
      h.every *= h.warm ? 1.13 : 1.3;
      h.at = now + h.every * (0.4 + 1.3 * Math.random());
      e.play('thermal', { bone: h.warm ? 0.34 : 0.2, air: h.warm ? 0.3 : 0.18, suit: 0.05, pan: Math.random() * 1.6 - 0.8, dull: 7000, near: 0.4, far: 0.5, speed: (h.warm ? 0.8 : 0.55) + Math.random() * 0.4 });
      if (h.left <= 0) this.heat = null;
    }
    e.advance(now);
  }
}
export { DEAD_STEP };
