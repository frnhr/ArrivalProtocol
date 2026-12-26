import type { State } from '../../sim/types';
import { airSpaces, roomName, type AirSpace } from './read';

interface Blip { room: string; age: number; size: number; label: string }

/** One flat line for each body of air: steps and shots move it. Where there is no air there is no line. */
export class SoundTrace {
  private ctx: CanvasRenderingContext2D;
  private blips: Blip[] = [];
  private spaces: AirSpace[] = [];
  private unseen: string[] = [];
  private names = new Map<string, string>();
  private heard = new Set<string>();
  private steps: string[] = [];
  private dirty = true;

  constructor(readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
  }

  /** `now`: a room for every unseen suit that is heard at this moment. */
  sync(s: State, now: string[]): void {
    this.steps = now;
    for (const r of now) this.heard.add(r);
    const r = airSpaces(s, (id) => !!s.rooms.find((x) => x.id === id)?.seen || this.heard.has(id));
    this.spaces = r.spaces;
    this.unseen = r.unseen;
    for (const d of s.deck.rooms) this.names.set(d.id, roomName(s, d.id));
    this.dirty = true;
  }

  hear(rooms: string[], size: number, label = ''): void {
    for (const room of rooms) {
      this.heard.add(room);
      this.blips = this.blips.filter((b) => b.room !== room || b.age < 0.4);
      this.blips.push({ room, age: 0, size, label });
    }
    this.dirty = true;
  }

  /** What was heard stays on the paper until the next turn begins. */
  clear(): void { this.blips = []; this.dirty = true; }

  private label(room: string): string {
    const n = this.steps.filter((r) => r === room).length;
    return [this.blips.find((b) => b.room === room && b.label)?.label, n ? (n > 1 ? `${n} walking` : 'steps') : ''].filter(Boolean).join(', ');
  }

  text(): string {
    return this.spaces.map((p) => (p.air ? p.rooms.map((r) => `${this.names.get(r)}: ${this.label(r) || 'quiet'}`).join('. ') : `${p.rooms.map((r) => this.names.get(r)).join(', ')}: no air`)).join('. ');
  }

  update(dt: number): void {
    const moving = this.blips.some((b) => b.age < 2.4);
    for (const b of this.blips) b.age += dt;
    if (moving || this.dirty) this.draw();
  }

  private draw(): void {
    const c = this.canvas;
    const k = Math.min(2, devicePixelRatio || 1);
    const [w, h] = [c.clientWidth, c.clientHeight];
    if (!w || !h) return;
    if (c.width !== Math.round(w * k) || c.height !== Math.round(h * k)) { c.width = Math.round(w * k); c.height = Math.round(h * k); }
    this.dirty = false;
    const g = this.ctx;
    g.setTransform(k, 0, 0, k, 0, 0);
    g.clearRect(0, 0, w, h);
    g.font = '400 11px "JetBrains Mono", monospace';
    g.textBaseline = 'alphabetic';
    const parts: { rooms: string[]; kind: 'air' | 'dry' | 'unseen'; filling: number }[] = [
      ...this.spaces.map((p) => ({ rooms: p.rooms, kind: p.air ? 'air' as const : 'dry' as const, filling: p.filling })),
      ...(this.unseen.length ? [{ rooms: this.unseen, kind: 'unseen' as const, filling: 0 }] : []),
    ];
    const gap = 14;
    const weights = parts.map((p) => (p.kind === 'air' ? 1 + 0.55 * (p.rooms.length - 1) : p.kind === 'dry' ? 1 : 0.62));
    const sum = weights.reduce((a, b) => a + b, 0) || 1;
    const line = h - 9.5;
    let x = 0;
    parts.forEach((p, i) => {
      const pw = Math.floor(((w - gap * (parts.length - 1)) * (weights[i] ?? 1)) / sum);
      const fit = (t: string, room: number) => {
        if (g.measureText(t).width <= room) return t;
        while (t.length > 1 && g.measureText(`${t}…`).width > room) t = t.slice(0, -1);
        return `${t}…`;
      };
      if (p.kind === 'air') {
        const cell = pw / p.rooms.length;
        g.strokeStyle = 'rgba(216,218,211,.75)';
        g.lineWidth = 1;
        g.beginPath();
        for (let px = 0; px <= pw; px += 1) {
          let y = 0;
          p.rooms.forEach((r, n) => {
            const still = this.steps.includes(r) && !this.blips.some((b) => b.room === r) ? [{ age: 9, size: 0.62 }] : [];
            for (const b of [...this.blips.filter((q) => q.room === r), ...still]) {
              const d = (px - cell * (n + 0.5)) / Math.min(26, cell * 0.36);
              if (Math.abs(d) > 1) continue;
              const settle = b.age < 1.6 ? 1 : Math.max(0.55, 1 - (b.age - 1.6) * 0.5);
              y += Math.sin(px * 1.9 + Math.min(b.age, 1.6) * 21) * (1 - Math.abs(d)) ** 1.4 * b.size * 8 * settle;
            }
          });
          if (px === 0) g.moveTo(x, line + y); else g.lineTo(x + px, line + y);
        }
        g.stroke();
        p.rooms.forEach((r, n) => {
          const label = this.label(r);
          g.fillStyle = label ? '#D8DAD3' : '#7C827B';
          const tail = label ? `: ${label}` : '';
          g.fillText(fit(this.names.get(r) ?? r, cell - 8 - g.measureText(tail).width) + tail, x + cell * n, 11);
          g.fillStyle = 'rgba(216,218,211,.4)';
          if (n) g.fillRect(Math.round(x + cell * n) - 4, line - 3, 1, 7);
        });
      } else {
        const names = p.rooms.map((r) => this.names.get(r) ?? r).join(', ');
        g.fillStyle = '#7C827B';
        g.fillText(fit(names, pw), x, 11);
        g.fillStyle = p.kind === 'dry' ? '#D8DAD3' : '#7C827B';
        g.fillText(p.kind === 'dry' ? (p.filling ? `FILLING, ${p.filling}` : 'NO AIR') : 'NOT SEEN', x, line + 4);
      }
      x += pw + gap;
    });
  }
}
