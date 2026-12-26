// Turns what happens in the world into sound. It only listens: nothing here changes the world.
import type { Mood, UiSound } from '../app/types';
import { SETTING, beep } from '../sim/balance';
import { route } from '../sim/place';
import type { Event, World } from '../sim/types';
import type { Engine } from './engine';
import type { PieceName } from './score';
import { unit, white } from './dsp';

/** The beep and the red ticks need the tracer: without it you are blind, and deaf. */
export const traced = (w: World): number | null => { const l = w.link; return l && l.trace !== null && Number.isFinite(l.traceTime) && w.gateway.memory.some((f) => f.program === 'tracer') ? Math.max(0, l.traceTime - l.trace) : null; };

const UI: Record<UiSound, [Parameters<Engine['play']>[0], number]> = { key: ['ui-key', 0.48], click: ['ui-click', 0.42], open: ['ui-open', 0.56], close: ['ui-close', 0.59], pick: ['ui-pick', 0.50], drop: ['ui-drop', 0.56], no: ['ui-no', 0.50], mail: ['mail', 0.48], done: ['done', 0.48], money: ['counter', 0.56], hover: ['ui-hover', 0.42] };

export class Director {
  private readonly dice = white(47);
  private pinned: Mood | null = null;
  private beeped = -9; private red = 0;
  private hop = -1; private linked = '';
  private due = { disk: 0, rattle: 0, relay: 6, look: 0, tick: 0, alarm: 0 };
  private setting = Infinity;
  private burns = -1; private burnUntil = 0; private credits = NaN;
  /** When the last beeps were planned, for tests. */
  readonly beeps: number[] = [];
  constructor(readonly e: Engine) {}
  private readonly said = new Map<UiSound, number>();
  private r(): number { return unit(this.dice); }

  /** The same sound twice at once is one: a pane may ask for what an event has already played. */
  ui(name: UiSound): void {
    const [s, g] = UI[name], t = this.e.now; if (t - (this.said.get(name) ?? -1) < (name === 'key' ? 0.02 : 0.09)) return; this.said.set(name, t);
    if (name === 'money') this.count(6); else this.e.play(s, { lane: 'ui', gain: g * (0.92 + 0.16 * this.r()), speed: name === 'key' || name === 'hover' ? 0.96 + 0.08 * this.r() : 1 });
  }
  private count(n: number): void { for (let i = 0; i < n; i++) this.e.play('counter', { gain: 0.6 * (0.6 + 0.4 * this.r()), wait: i * 0.046 + 0.06 * (i / n) ** 3, take: i % 4, group: 'count' }); }
  /** 'off', 'boot', 'fall' and 'end' hold until another one is asked for; 'desk', 'job' and 'trace' leave it to the state of the link. */
  mood(m: Mood): void { this.pinned = m === 'off' || m === 'boot' || m === 'fall' || m === 'end' ? m : null; }

  private piece(w: World): PieceName | null {
    const ending = w.ending;
    if (ending) return ending;
    if (this.pinned === 'off' || this.pinned === 'boot') return null;
    if (this.pinned === 'end') return 'taken';
    if (this.pinned === 'fall' || w.contracts.some((c) => c.state === 'taken' && c.title.toUpperCase() === 'ODESSA')) return 'fall';
    if (!w.link || w.link.up < w.link.route.length - 1) return w.link ? this.e.piece ?? 'desk' : w.hunt ? 'job' : 'desk';
    return traced(w) !== null ? 'trace' : 'job';
  }

  update(_dt: number, w: World): void {
    const e = this.e, t = e.now, l = w.link, d = this.due, off = this.pinned === 'off', up = !!l && l.up >= l.route.length - 1;
    e.score(this.piece(w));
    e.heat = l && l.trace !== null && l.traceTime > 0 ? Math.min(1, l.trace / l.traceTime) : 0;
    e.bed('fan', off ? 0 : 0.17, 1.2);
    e.bed('carrier', up && !l.hanging && !off ? 0.026 : 0, up ? 1.5 : 0.03);
    const m = up ? w.machines.find((x) => x.id === l.machine) : undefined;
    e.bed('rumble', (m?.body.engine ? 0.34 : 0) || (t < this.burnUntil ? 0.3 : 0), m?.body.engine || t < this.burnUntil ? 1.1 : 0.12);
    if (this.burns > w.gateway.propellant && !off) { this.burnUntil = t + 7; e.play('ignition', { lane: 'hull', gain: 0.6 }); }
    this.burns = w.gateway.propellant;
    if (t > d.relay) { d.relay = t + 14 + 30 * this.r(); if (!off) e.play('relay', { gain: 0.045 + 0.03 * this.r(), pan: this.r() - 0.3, speed: 0.72 + 0.15 * this.r() }); }
    if (!off && Number.isFinite(this.credits) && w.credits !== this.credits) this.count(Math.min(18, 5 + Math.round(Math.log2(1 + Math.abs(w.credits - this.credits)))));
    this.credits = w.credits;
    this.dial(w); this.work(w); this.trace(w); this.geometry(w);
  }

  /** Each hop has its own number to call. */
  private dial(w: World): void {
    const l = w.link, id = l ? `${l.machine}${w.lastRoute.length}` : '';
    if (!l) { this.hop = -1; this.linked = ''; this.red = 0; return; }
    if (id !== this.linked) { this.linked = id; this.hop = -1; }
    if (l.up < l.route.length - 1 && l.up > this.hop) { this.hop = l.up; let h = 0; for (const c of l.route[l.up + 1] ?? '') h = (h * 31 + c.charCodeAt(0)) >>> 0; this.e.play('dial', { lane: 'line', gain: 0.62, take: (h + l.up) % 8, pan: -0.15 + 0.05 * l.up, group: 'line' }); }
  }
  /** The disk and the breaker, as long as they have something to do. */
  private work(w: World): void {
    const e = this.e, d = this.due, runs = w.running.filter((r) => r.share > 0 && !r.held), t = e.now;
    const files = runs.filter((r) => r.t === 'copy' || r.t === 'upload' || r.t === 'delete' || r.t === 'wipe' || r.t === 'decode').length;
    if (w.speed > 1 || (w.link && w.link.hanging)) return;
    if (files && t > d.disk) { const rush = this.r() < 0.6; d.disk = t + (rush ? 0.045 + 0.04 * this.r() : 0.14 + 0.26 * this.r()) / Math.min(1.6, 0.8 + files * 0.2); e.play('disk', { gain: 0.24 + 0.12 * this.r(), pan: -0.3, speed: 0.93 + 0.14 * this.r() }); }
    if (runs.some((r) => r.t === 'break') && t > d.rattle) { d.rattle = t + 0.055 + 0.012 * this.r(); e.play('rattle', { gain: 0.24 + 0.1 * this.r(), pan: 0.08 }); }
  }
  private trace(w: World): void {
    const e = this.e, l = w.link, left = traced(w);
    if (left === null || !l) { e.bed('tone', 0, 0.006); this.beeped = -9; return; }
    if (left < 2) { e.bed('tone', left > 0 ? 0.2 : 0, 0.008); }
    else {
      e.bed('tone', 0, 0.006);
      // Planned a moment ahead at the exact time, so that a slow frame does not make it stumble.
      let at = this.beeped < 0 ? e.now : Math.max(e.now, this.beeped + beep(left));
      while (at < e.now + 0.05 && left - (at - e.now) >= 2) { e.play('beep', { lane: 'over', gain: 0.32 + 0.16 * (1 - Math.min(1, left / 40)), wait: at - e.now, group: 'beep' }); this.beeped = at; this.beeps.push(at); if (this.beeps.length > 400) this.beeps.shift(); at += beep(left - (at - e.now)); }
    }
    const n = l.route.length - 1, red = Math.min(n, Math.floor((1 - left / l.traceTime) * n + 1e-6));
    if (red > this.red) e.play('red', { gain: 0.42, speed: 1 + 0.06 * red });
    this.red = red;
  }
  /** Hops about to set, and the line that hangs. */
  private geometry(w: World): void {
    const e = this.e, l = w.link, d = this.due, t = e.now;
    if (!l) { this.setting = Infinity; return; }
    if (l.hanging) { if (t > d.alarm) { d.alarm = t + (l.hanging.left < 2 ? 0.5 : 0.8); e.play('alarm', { gain: 0.3, lane: 'over', group: 'alarm' }); } return; }
    d.alarm = 0;
    if (t > d.look && l.up >= l.route.length - 1) { d.look = t + 0.5; const was = this.setting; this.setting = route(w, l.route).left; if (was > SETTING.amber && this.setting <= SETTING.amber && was !== Infinity) e.play('amber', { gain: 0.5, speed: 0.8 }); }
    if (this.setting <= SETTING.tick && t > d.tick) { d.tick = t + 1; e.play('amber', { gain: 0.42 }); }
  }

  event(x: Event, w: World): void {
    const e = this.e, body = (id: string) => w.machines.find((m) => m.id === id)?.body;
    switch (x.t) {
      case 'hop': return e.play('relay', { gain: 0.15, lane: 'line', speed: 1.25 });
      case 'connected': e.play('handshake', { lane: 'line', gain: 0.5, group: 'line' }); return e.play('tune', { lane: 'line', gain: 0.24, wait: 1.45, pan: 0.3, group: 'line' });
      case 'hung-up': for (const g of ['line', 'beep', 'alarm', 'hull']) e.stop(g, 0.03); e.bed('tone', 0, 0.004); e.play('cut', { lane: 'over', gain: 0.8 }); return e.hush(2, 2.4);
      case 'link-lost': for (const g of ['line', 'beep', 'alarm', 'hull']) e.stop(g, 0.03); e.bed('tone', 0, 0.004); e.play('lost', { lane: 'over', gain: 0.5 }); if (x.why === 'traced') e.play('cut', { lane: 'over', gain: 0.6, wait: 0.9 }); return e.hush(x.why === 'traced' ? 2.6 : 1.8, 2.4);
      case 'hanging': return;
      case 'patched': e.stop('alarm', 0.03); e.play('dial', { lane: 'line', gain: 0.4 }); return e.play('relay', { wait: 0.42, gain: 0.4 });
      case 'noticed': return traced(w) !== null ? e.play('red', { gain: 0.4, speed: 0.75 }) : e.play('lamp', { lane: 'hull', gain: 0.3 });
      case 'letter': return e.play('lock', { gain: 0.62, speed: 0.95 + 0.012 * x.n, pan: 0.08 });
      case 'opened': return e.play('opened', { gain: 0.42, wait: 0.12 });
      case 'denied': return this.ui('no');
      case 'trace': return traced(w) !== null ? e.play('red', { gain: 0.6, speed: 0.6 }) : undefined;
      case 'done': return x.task.t === 'break' || x.task.t === 'mask' || x.task.t === 'bypass' ? undefined : this.ui('done');
      case 'stopped': return e.play('ui-no', { gain: 0.24 });
      case 'body': {
        const b = body(x.machine);
        if (x.key === 'lights') return e.play('lamp', { lane: 'hull', gain: 0.55, take: b?.lights ? 0 : 1, group: 'hull' }), e.play('lamp', { lane: 'line', gain: 0.1, take: b?.lights ? 0 : 1 });
        if (x.key === 'bay' || x.key === 'panels') return e.play('bay', { lane: 'hull', gain: x.key === 'bay' ? 0.62 : 0.36, speed: x.key === 'bay' ? 1 : 1.3, group: 'hull' });
        if (x.key === 'engine') return e.play(b?.engine ? 'ignition' : 'cutoff', { lane: 'hull', gain: 0.6, group: 'hull' });
        if (x.key === 'tumble' && (b?.tumble ?? 1) < 0.05) return e.play('gyro', { lane: 'hull', gain: 0.5, group: 'hull' });
        if (x.key === 'dockedTo') return e.play('clamp', { lane: 'hull', gain: 0.4, group: 'hull' });
        return;
      }
      case 'command': return e.play('relay', { gain: 0.26 });
      case 'edited': return e.play('ui-key', { gain: 0.3 });
      case 'located': return e.play('located', { lane: 'over', gain: 0.6, wait: x.how === 'trace' ? 3 : 0 });
      case 'trail': return e.play('trail', { gain: 0.5 });
      case 'trail-cold': return e.play('done', { gain: 0.24, speed: 0.75 });
      case 'arrived': return e.play('clamp', { lane: 'over', gain: 0.8 });
      case 'moved': return e.play('handshake', { lane: 'line', gain: 0.45, speed: 0.75 });
      case 'mail': return this.ui('mail');
      case 'contract': return x.state === 'taken' || x.state === 'done' ? e.play('contract', { gain: 0.4, wait: 0.15 }) : x.state === 'failed' ? e.play('sad', { gain: 0.34 }) : undefined;
      case 'news': { let at = 0; for (let i = 0; i < Math.min(26, x.text.length * 0.4); i++) { e.play('teletype', { gain: 0.17 + 0.07 * this.r(), wait: at, pan: 0.35 }); at += 0.05 + (this.r() < 0.16 ? 0.1 : 0.015 * this.r()); } return; }
      case 'bought': return e.play('ui-close', { gain: 0.4 });
    }
  }
}
