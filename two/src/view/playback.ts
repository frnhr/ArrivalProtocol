import * as THREE from 'three';
import type { Event, File, FolderRef, State, Tile } from '../sim/types';
import type { Rig, Shot } from './camera';
import type { Fx } from './fx';
import { Grid, TILE, hasFile, refKey, yawTo } from './grid';
import type { Know } from './know';
import { awayShot, grabShot, gunShot, handShot, riseShot, sightShot, ventShot, type Set as Scene } from './shots';
import { Timeline, ease, span } from './timeline';
import type { UnitView, Units } from './units';

const PACE = 0.28, V1 = new THREE.Vector3();
export interface Stage {
  grid: Grid; units: Units; fx: Fx; rig: Rig; know: Know;
  door(id: string, open: boolean): void;
  /** Room lights and air follow the files as they move. */
  rooms(s: State): void;
  sun(lit: boolean): void;
  haze(k: number): void;
  /** Somebody has hands on this person: their helmet picture suffers. */
  seize?(who: string, secs: number): void;
}

/** Acts a list of events. Things that have nothing to do with each other overlap; nothing starts before what came earlier. */
export class Playback {
  readonly time = new Timeline();
  private used = new Set<string>();
  private busy = new Map<string, Promise<void>>();
  private now: State;
  private after: State;
  playing = false;
  /** No shots: everything is played in the tactical view. */
  calm = false;
  /** The long first sight has been shown. */
  private met = false;
  /** People who were just taken, until they have walked away. */
  private taken = new Set<string>();
  constructor(private readonly s: Stage, state: State) { this.now = structuredClone(state); this.after = state; }

  reset(state: State): void { this.now = structuredClone(state); this.after = state; this.busy.clear(); }

  /** One click ends a camera shot; the next one, or one without a shot, ends everything. */
  skip(): void {
    if (!this.playing) return;
    if (this.s.rig.acting) { this.s.rig.cut(); this.time.flush(); return; }
    this.time.skip();
  }

  async play(events: Event[], after: State, on: (e: Event) => void): Promise<void> {
    this.after = after;
    this.time.hurry = false;
    this.playing = true;
    this.busy.clear();
    const running: Promise<void>[] = [];
    try {
      for (let i = 0; i < events.length; i++) {
        const e = events[i]!, keys = this.keys(e), all = keys.includes('*');
        await Promise.all(all ? [...this.busy.values()] : [...keys.map((k) => this.busy.get(k)), this.busy.get('*')]);
        const p = this.act(e, events, i, on);
        running.push(p);
        for (const k of keys) this.busy.set(k, p);
        const next = events[i + 1];
        if (next && e.t === 'walk' && next.t === 'walk' && next.who !== e.who) await this.time.wait(0.2);
      }
      await Promise.all(running);
      await this.reel;
    } finally { this.playing = false; this.s.haze(0); }
  }

  private keys(e: Event): string[] {
    const ref = (r: FolderRef): string => refKey(r);
    switch (e.t) {
      case 'walk': case 'lamp': case 'called': case 'join': case 'hold': case 'breath': return [`u:${e.who}`];
      case 'door': return [`d:${e.door}`];
      case 'file': return [ref(e.from), ref(e.to), ...(e.by ? [`u:${e.by}`] : [])];
      case 'gone': return [ref(e.from)];
      case 'aware': return [`u:${e.who}`];
      case 'fill': return [`r:${e.room}`];
      case 'hear': return ['hear'];
      case 'lost': return [`u:${e.who}`];
      default: return ['*'];
    }
  }

  private folder(r: FolderRef): File[] | undefined {
    if ('unit' in r) return this.s.units.get(r.unit)?.u.files;
    if ('room' in r) return this.now.rooms.find((q) => q.id === r.room)?.files;
    return this.now.cage;
  }
  private moveFile(f: File, from: FolderRef, to: FolderRef | null): void {
    const a = this.folder(from), i = a?.findIndex((q) => q.id === f.id) ?? -1;
    if (a && i >= 0) a.splice(i, 1);
    if (to) this.folder(to)?.unshift(f);
    if ('room' in from || (to && 'room' in to)) this.s.rooms(this.now);
  }

  private film(shot: Shot | null): Promise<void> | null {
    if (!shot || this.calm || this.time.hurry || this.s.rig.acting || this.used.has(shot.kind)) return null;
    this.used.add(shot.kind);
    const hid = shot.hide ? this.s.units.get(shot.hide) : undefined;
    if (hid) hid.hidden = true;
    return this.reel = this.s.rig.act(shot).then(() => { if (hid) hid.hidden = false; });
  }
  private get scene(): Scene { return { s: this.now, g: this.s.grid, units: this.s.units.all(), aspect: this.s.rig.cam.aspect }; }
  /** The camera shot that is running, if any. */
  private reel: Promise<void> = Promise.resolve();
  private face(v: UnitView, at: THREE.Vector3): void { v.yawTo = yawTo(v.pos, at); }
  /** Keeps the one who acts in the picture together with the nearest one from the other side. */
  private follow(v: UnitView): boolean {
    const foe = v.u.kind !== 'standing';
    return this.s.rig.follow(v.pos, this.s.units.all().filter((o) => o !== v && this.onScreen(o) && (o.u.kind === 'standing') === foe && o.u.kind !== 'body').map((o) => o.pos));
  }
  private onScreen(v: UnitView | undefined): boolean { return !!v && (v.shown || v.forced); }

  private async act(e: Event, all: Event[], i: number, on: (e: Event) => void): Promise<void> {
    const { units, grid, fx, rig, know } = this.s, T = this.time;
    switch (e.t) {
      case 'turn': this.used.clear(); on(e); await T.wait(0.25); return;
      case 'walk': on(e); await this.walk(e.who, e.path, e.seen); return;
      case 'door': {
        const d = this.now.doors.find((q) => q.id === e.door);
        if (d) d.open = e.open;
        this.s.door(e.door, e.open);
        // One of ours looks in: what the open door shows is there at once.
        if (e.open && this.now.phase === 'ours') { const p = grid.doorPos(e.door); if (p) this.reveal(p, false, 7.5); }
        on(e);
        await T.wait(e.open ? 0.22 : 0.05);
        return;
      }
      case 'lamp': { const v = units.get(e.who); if (v) { v.u.lamp = e.on; v.actor.act('use', 0.6); } on(e); await T.wait(0.25); return; }
      case 'file': await this.file(e, on); return;
      case 'gone': this.moveFile(e.file, e.from, null); on(e); await T.wait(0.12); return;
      case 'shot': await this.shot(e, all, i, on); return;
      case 'fall': {
        const v = units.get(e.who);
        on(e);
        if (!v) return;
        v.actor.look(null);
        const filmed = rig.acting?.kind === 'shot';
        v.twist = 0;
        v.actor.act('fall', filmed ? 2.3 : 1.9);
        await T.wait(filmed ? 0.7 : 0.35);
        v.u.kind = 'body'; v.u.wrecked = e.why === 'shot'; v.u.lamp = v.u.lamp && hasFile(v.u, 'light');
        await (filmed ? this.reel : T.wait(1.1));
        return;
      }
      case 'sign': {
        const v = units.get(e.who), by = units.get(e.by), rises = v?.u.kind === 'body' && !v.u.wrecked;
        if (!v) { on(e); return; }
        const seen = this.onScreen(v);
        if (seen) rig.follow(v.pos);
        if (by) { this.face(by, v.pos); by.actor.act('take', 1); }
        await T.wait(seen ? 0.45 : 0.05);
        on(e);
        v.u.kind = 'standing';
        if (!rises) { this.s.seize?.(e.who, 3.2); this.taken.add(e.who); }
        const film = seen ? this.film(rises ? riseShot(this.scene, v, by) : grabShot(this.scene, v, by)) : null;
        v.actor.act(rises ? 'stand_up' : 'grabbed', film ? (rises ? 2.7 : 2.4) : 1.5);
        await (film ?? T.wait(seen ? 1.2 : 0.05));
        return;
      }
      case 'back': { const v = units.get(e.who); on(e); if (v) { v.u.kind = v.u.kind === 'standing' ? 'crew' : v.u.kind; v.actor.act('taken', 0.8); } await T.wait(0.6); return; }
      case 'vent': {
        const tiles = grid.roomTiles(e.room).map((t) => grid.pos(t)), c = grid.roomCentre(e.room), exit = this.vent(e.room, c);
        const film = tiles.some((p) => know.visible(grid.index(grid.at(p.x, p.z)))) ? this.film(ventShot(this.scene, e.room, exit)) : null;
        on(e);
        if (!film) rig.follow(c);
        await T.wait(film ? 0.35 : 0.05);
        if (!T.hurry) fx.vent(tiles, exit);
        this.s.rooms(this.now);
        for (const v of units.all()) if (tiles.some((p) => p.distanceTo(v.pos) < 0.8)) v.actor.act('taken', 0.9);
        const white = T.run(1.1, (k) => this.s.haze(Math.sin(Math.min(1, k * 1.25) * Math.PI) ** 2 * 0.12));
        await (film ?? white);
        return;
      }
      case 'fill': on(e); this.s.rooms(this.now); await T.wait(0.2); return;
      case 'dead': {
        const v = units.get(e.who);
        on(e);
        if (v && v.u.kind !== 'standing') { v.actor.act('fall', 1.8); await T.wait(0.4); v.u.kind = 'body'; v.u.lamp = false; }
        await T.wait(0.9);
        return;
      }
      case 'see': {
        const v = units.get(e.who), by = units.get(e.by);
        if (v) { const u = this.after.units.find((q) => q.id === e.who); if (u && v.u.kind !== 'standing') v.u.found = true; v.shown = v.forced = true; }
        on(e);
        if (!v) return;
        const lone = v.u.kind === 'standing', film = e.first && lone && by && by !== v && !this.calm ? this.meet(by, v) : null;
        if (by && by !== v) { this.face(by, v.pos); by.actor.look(v.pos.clone().setY(1.6)); }
        if (!film) { this.follow(v); await T.wait(e.first ? 0.45 : 0.15); return; }
        await film;
        if (!this.after.units.find((q) => q.id === e.who)?.aware) v.actor.look(null);
        return;
      }
      case 'aware': {
        const v = units.get(e.who), of = units.get(e.of);
        if (v) { v.u.aware = true; if (of) v.actor.look(of.pos.clone().setY(1.6)); if (this.onScreen(v)) v.actor.act('turn_head', 0.7); }
        on(e);
        await T.wait(v && this.onScreen(v) ? 0.4 : 0);
        return;
      }
      case 'lost': on(e); await T.wait(0.1); return;
      case 'hold': { const v = units.get(e.who); if (v) v.u.hold = true; on(e); await T.wait(0.2); return; }
      case 'join': { const v = units.get(e.who); if (v) { v.u.kind = 'crew'; v.shown = true; } on(e); await T.wait(0.4); return; }
      case 'order': on(e); await T.wait(0.8); return;
      case 'sun': this.s.sun(e.lit); on(e); await T.wait(0.2); return;
      default: on(e);
    }
  }

  /** First sight. For the time of the shot it stands with its back or its side to us: the rules do not care which way it faces. */
  private meet(by: UnitView, v: UnitView): Promise<void> | null {
    const was = v.yaw, wasTo = v.yawTo, mine = by.yaw, to = yawTo(v.pos, by.pos), off = Math.atan2(Math.sin(v.yaw - to), Math.cos(v.yaw - to));
    // Never square on: the helmet has to have some way to go.
    const at = Math.sign(off || 1) * THREE.MathUtils.clamp(Math.abs(off), 1.6, 1.95);
    // The place where it stands is seen together with it.
    this.reveal(by.pos, false, 7.5); this.reveal(v.pos, false, 2.5);
    by.yaw = by.yawTo;
    v.yaw = v.yawTo = to + at;
    v.actor.look(null); by.actor.look(null);
    const shot = sightShot(this.scene, by, v, !this.met), end = shot?.end;
    if (shot) shot.end = () => { end?.(); v.yaw = was; v.yawTo = wasTo; };
    const film = this.film(shot);
    if (!film) { v.yaw = was; v.yawTo = wasTo; by.yaw = mine; by.actor.look(v.pos.clone().setY(1.6)); return null; }
    this.met = true;
    return film;
  }

  /** Air leaves through the hull in the airlock, otherwise away through the nearest door, an open one first. */
  private vent(room: string, c: THREE.Vector3): THREE.Vector3 {
    const g = this.s.grid, def = g.deck.rooms.find((r) => r.id === room);
    if (def?.kind === 'airlock') return c.clone().setX(Math.min(...g.roomTiles(room).map((t) => t[0])) * TILE).setY(1);
    const doors = g.deck.doors.filter((d) => g.roomId(d.a) === room || g.roomId(d.b) === room).map((d) => ({ p: g.doorPos(d.id, 1)!, shut: this.now.doors.find((q) => q.id === d.id)?.open ? 0 : 1 }));
    return doors.sort((a, b) => a.shut - b.shut || a.p.distanceTo(c) - b.p.distanceTo(c))[0]?.p ?? g.panel(room, c).setY(1);
  }

  private async walk(who: string, path: Tile[], seen: boolean): Promise<void> {
    const { units, grid, know } = this.s, v = units.get(who), T = this.time;
    if (!v || path.length === 0) return;
    const pts = path.map((t) => grid.pos(t)), last = path[path.length - 1]!, ours = v.u.kind === 'crew';
    if (v.pos.distanceTo(pts[0]!) > 0.05) pts.unshift(v.pos.clone());
    const len: number[] = [0];
    for (let i = 1; i < pts.length; i++) len.push(len[i - 1]! + pts[i]!.distanceTo(pts[i - 1]!));
    const total = len[len.length - 1]!;
    if (!seen && !this.onScreen(v)) { v.pos.copy(pts[pts.length - 1]!); v.u.at = last; await T.wait(0.02); return; }
    v.actor.look(null);
    // On their turn the camera is there before the boots move.
    if (!ours && !T.hurry && !this.s.rig.acting) {
      const from = path.findIndex((t) => know.visible(grid.index(t)) || this.after.visible[grid.index(t)]);
      if (from >= 0 && this.s.rig.follow(grid.pos(path[from]!))) await T.wait(0.4);
    }
    // Somebody we knew: the first steps are watched from where they were taken.
    let slow = 0, part = 0;
    if (this.taken.delete(who) && seen) {
      let n = 0;
      while (n + 1 < path.length && (know.visible(grid.index(path[n + 1]!)) || this.after.visible[grid.index(path[n + 1]!)])) n++;
      const way = Math.min(total, 3.6), upto = pts[Math.min(n, pts.length - 1)]!;
      if (this.film(awayShot(this.scene, v, upto, way / 1.15))) { slow = way / 1.15; part = way / total; v.yaw = v.yawTo = yawTo(pts[0]!, pts[1] ?? pts[0]!); v.actor.gait?.(2.4); }
    }
    v.walking = true;
    let step = -1;
    const quick = total * (1 - part) / TILE * PACE * (ours ? 1 : 1.25), len2 = slow + quick;
    await T.run(len2, (q) => {
      const t = q * len2, k = q >= 1 || !slow ? q : t < slow ? t / slow * part : part + (t - slow) / quick * (1 - part);
      if (slow && t >= slow) v.actor.gait?.(0);
      const d = k * total;
      let i = 1;
      while (i < len.length - 1 && len[i]! < d) i++;
      const a = pts[i - 1]!, b = pts[i]!, s = len[i]! - len[i - 1]!;
      v.pos.lerpVectors(a, b, s ? Math.min(1, (d - len[i - 1]!) / s) : 1);
      if (s) v.yawTo = yawTo(a, b);
      const at = grid.at(v.pos.x, v.pos.z), n = grid.index(at);
      if (!ours) v.forced = seen && (know.visible(n) || !!this.after.visible[n]);
      if (step === n) return;
      step = n;
      if (ours) this.reveal(v.pos, k >= 1);
      if (!this.time.hurry && (ours || v.forced)) this.follow(v);
    });
    v.u.at = last;
    if (slow) v.actor.gait?.(0);
    v.walking = false;
    v.rest = 0.16;
    if (!ours) v.shown = v.forced;
  }

  /** What the walker's lamp opens up is uncovered as they come near, not before. */
  private reveal(p: THREE.Vector3, done: boolean, tiles = 5.2): void {
    const g = this.s.grid, n = this.now, q = new THREE.Vector3();
    let any = false;
    for (let i = 0; i < n.visible.length; i++) {
      if (n.visible[i] || !this.after.visible[i]) continue;
      if (!done && g.pos(g.tile(i), 0, q).distanceTo(p) > tiles * TILE) continue;
      n.visible[i] = n.explored[i] = true;
      any = true;
    }
    if (any) this.s.rooms(n);
  }

  private spot(r: FolderRef, near: THREE.Vector3): THREE.Vector3 {
    if ('unit' in r) { const v = this.s.units.get(r.unit); if (v) return v.actor.chest(new THREE.Vector3()); }
    if ('room' in r) return this.s.grid.panel(r.room, near);
    return near.clone().setY(0.95);
  }

  private async file(e: Extract<Event, { t: 'file' }>, on: (e: Event) => void): Promise<void> {
    const { units, fx, rig, grid } = this.s, T = this.time;
    const by = units.get(e.by), src = 'unit' in e.from ? units.get(e.from.unit) : undefined, dst = 'unit' in e.to ? units.get(e.to.unit) : undefined;
    const visible = this.onScreen(by) || this.onScreen(src) || this.onScreen(dst) || (!by && 'room' in e.from);
    if (!visible || T.hurry) { this.moveFile(e.file, e.from, e.to); on(e); await T.wait(0.02); return; }
    const base = by ?? src ?? dst, near = base ? base.pos : new THREE.Vector3();
    if (e.how === 'drop' && src) {
      const a = src.actor.chest(new THREE.Vector3()), c = fx.card(e.file.kind), out = a.clone().add(new THREE.Vector3(Math.sin(src.yaw) * 0.7, -0.35, Math.cos(src.yaw) * 0.7));
      this.moveFile(e.file, e.from, e.to); on(e);
      await T.run(1.1, (k) => { c.position.lerpVectors(a, out, ease(k)); c.rotation.set(k * 3, k * 2, k); c.scale.setScalar(1.5 * (1 - span(k, 0.85, 1))); });
      fx.dropCard(c);
      return;
    }
    const hand = by && by !== src ? by : null, victim = src && src !== by ? src : null;
    const touch = !!hand && !!victim && hand.pos.distanceTo(victim.pos) < TILE * 1.6;
    if (by && src && by !== src) this.face(by, src.pos);
    else if (by && 'room' in e.from) this.face(by, grid.panel(e.from.room, near));
    else if (by && dst && dst !== by) this.face(by, dst.pos);
    if (touch && e.how === 'taken') this.face(victim!, hand!.pos);
    if (base) rig.follow(base.pos);
    const film = touch && (e.how === 'steal' || e.how === 'taken') ? this.film(handShot(this.scene, hand!, victim!, e.how === 'steal')) : null;
    const slow = film ? (e.how === 'taken' ? 2.2 : 1.35) : e.how === 'move' ? 0.75 : 0.95;
    if (film) { by!.yaw = by!.yawTo; if (e.how === 'taken') victim!.yaw = victim!.yawTo; }
    by?.actor.act(touch ? 'take' : 'use', slow);
    let card: THREE.Group | null = null, told = false;
    const p = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3();
    const grab = 0.43, home = 0.76;
    // An arm is shorter than a tile: whoever takes leans in and steps back.
    const from = hand?.pos.clone(), lean = touch ? hand!.pos.clone().lerp(victim!.pos, Math.max(0, 1 - 1.02 / hand!.pos.distanceTo(victim!.pos))) : null;
    await T.run(slow, (k) => {
      if (lean) hand!.pos.lerpVectors(from!, lean, ease(span(k, 0, grab * 0.9)) - ease(span(k, 0.68, 0.98)));
      if (k < grab) return;
      if (!told) { told = true; if (victim) victim.actor.act('taken', film ? 1 : 0.7);
        if (e.how === 'taken' && victim) this.s.seize?.(victim.u.id, 0.9);
        this.moveFile(e.file, e.from, e.to);
        if (victim && e.file.kind === 'light' && !hasFile(victim.u, 'light')) victim.blackout();
        on(e); }
      if (k >= 1) return;
      card ??= fx.card(e.file.kind);
      a.copy(this.spot(e.from, near));
      const carrier = by ?? dst ?? src;
      if (k < home && carrier) {
        carrier.actor.hand(b);
        // Between the fingertips, the painted edge towards us.
        if (touch) p.copy(b).addScaledVector(V1.copy(a).sub(b).setY(0).normalize(), 0.1 * (1 - span(k, 0.55, home))); else p.lerpVectors(a, b, ease(span(k, grab, home)));
      } else { if (carrier) carrier.actor.hand(a); p.lerpVectors(a, this.spot(e.to, near), ease(span(k, home, 0.98))); }
      card.position.copy(p);
      if (touch) card.rotation.set(0.5, hand!.yaw + 0.9 + k * 0.5, 0.35 + k * 0.4); else card.rotation.set(0.4 + k, k * 2.2, 0.3);
      if (k > 0.96) card.scale.setScalar(1.5 * (1 - span(k, 0.96, 1)));
      this.tether = !touch || k >= home ? [k < home ? a.clone() : p.clone(), k < home ? p.clone() : this.spot(e.to, near)] : null;
    });
    this.tether = null;
    if (card) fx.dropCard(card);
    if (film) await film;
  }
  /** A thin line along which a file is drawn when nobody carries it. */
  tether: [THREE.Vector3, THREE.Vector3] | null = null;

  private async shot(e: Extract<Event, { t: 'shot' }>, all: Event[], i: number, on: (e: Event) => void): Promise<void> {
    const { units, fx, rig } = this.s, by = units.get(e.who), at = units.get(e.target), T = this.time;
    if (!by || !at) { on(e); return; }
    this.face(by, at.pos);
    by.aiming = true;
    const falls = e.hit && all.slice(i + 1, i + 6).some((q) => q.t === 'fall' && q.who === e.target), film = this.film(gunShot(this.scene, by, at, falls));
    if (film) by.yaw = by.yawTo; else this.follow(by);
    await T.wait(film ? 0.95 : 0.5);
    const from = by.actor.muzzle(new THREE.Vector3()), to = at.actor.chest(new THREE.Vector3()), dir = to.clone().sub(from).normalize();
    by.actor.act('fire', 0.45);
    if (!T.hurry) {
      fx.shot(from, dir);
      if (e.hit) fx.hit(to, dir, true, this.airAt(at)); else fx.spark(to.clone().addScaledVector(new THREE.Vector3(-dir.z, 0.2, dir.x), 0.5).addScaledVector(dir, 0.8), dir);
    }
    on(e);
    const lit = hasFile(at.u, 'light');
    for (const f of e.burned) this.moveFile(f, { unit: e.target }, null);
    if (lit && !hasFile(at.u, 'light')) at.blackout();
    if (film) rig.kick(0.05);
    // Nothing weighs anything: both are pushed apart, and the boots pull them back.
    const mine = by.pos.clone(), theirs = at.pos.clone(), push = dir.clone().setY(0).normalize();
    void T.run(1.1, (k) => {
      const w = Math.sin(Math.min(1, k * 3) * Math.PI / 2) * (1 - ease(span(k, 0.3, 1)));
      by.pos.copy(mine).addScaledVector(push, -0.11 * w);
      if (e.hit) at.pos.copy(theirs).addScaledVector(push, 0.16 * w);
    });
    if (e.hit && !falls) at.actor.act('taken', 0.8);
    if (falls) { by.aiming = false; await T.wait(0.12); return; }
    await (film ?? T.wait(0.55));
    by.aiming = false;
  }
  private airAt(v: UnitView): boolean { const r = this.now.rooms.find((q) => q.id === this.s.grid.roomId(v.u.at)); return !!r && r.filling === 0 && hasFile(r, 'air'); }
}
