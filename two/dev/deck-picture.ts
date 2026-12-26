import type { Hover, Pick } from '../src/app/types';
import { litAt } from '../src/sim/know';
import { gridOf, idx } from '../src/sim/grid';
import type { State, Tile } from '../src/sim/types';

/** A stand-in for the 3D deck: dark plates, light where the rules say so, and somebody to point at. */
export class Picture {
  private g: CanvasRenderingContext2D;
  private noise: HTMLCanvasElement;
  x = 0; y = 0; k = 62; quarter = 0;
  hover: Partial<Hover> = {};
  constructor(readonly canvas: HTMLCanvasElement) {
    this.g = canvas.getContext('2d')!;
    this.noise = document.createElement('canvas');
    this.noise.width = this.noise.height = 256;
    const n = this.noise.getContext('2d')!;
    const d = n.createImageData(256, 256);
    for (let i = 0; i < d.data.length; i += 4) { const v = Math.random() * 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = 18; }
    n.putImageData(d, 0, 0);
  }
  at(t: readonly [number, number]): { x: number; y: number } {
    const [x, y] = this.quarter % 2 ? [t[1], -t[0]] : [t[0], t[1]];
    return { x: innerWidth / 2 + (x - this.x) * this.k + (y - this.y) * this.k * 0.22, y: innerHeight / 2 + (y - this.y) * this.k * 0.72 - 20 };
  }
  tile(px: number, py: number): Tile {
    const y = (py - innerHeight / 2 + 20) / (this.k * 0.72) + this.y;
    const x = (px - innerWidth / 2 - (y - this.y) * this.k * 0.22) / this.k + this.x;
    return (this.quarter % 2 ? [Math.round(-y), Math.round(x)] : [Math.round(x), Math.round(y)]) as Tile;
  }
  pick(s: State, px: number, py: number): Pick {
    for (const u of s.units) {
      if (!u.inSight) continue;
      const p = this.at(u.at);
      const tall = u.kind === 'body' ? 30 : 104;
      if (Math.abs(px - p.x) < 22 && py < p.y + 12 && py > p.y - tall) return { t: 'unit', id: u.id };
    }
    for (const d of s.deck.doors) {
      const [a, b] = [this.at(d.a), this.at(d.b)];
      if (Math.hypot(px - (a.x + b.x) / 2, py - (a.y + b.y) / 2) < 16) return { t: 'door', id: d.id };
    }
    const t = this.tile(px, py);
    if (t[0] === s.deck.helm[0] && t[1] === s.deck.helm[1]) return { t: 'helm' };
    return (s.deck.map[t[1]]?.[t[0]] ?? ' ') !== ' ' ? { t: 'tile', at: t } : null;
  }
  project(s: State, of: Pick): { x: number; y: number; behind: boolean } | null {
    if (!of) return null;
    if (of.t === 'tile') return { ...this.at(of.at), behind: false };
    if (of.t === 'helm') return { ...this.at(s.deck.helm), behind: false };
    if (of.t === 'door') { const d = s.deck.doors.find((x) => x.id === of.id); if (!d) return null; const [a, b] = [this.at(d.a), this.at(d.b)]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, behind: false }; }
    const u = s.units.find((x) => x.id === of.id);
    if (!u) return null;
    const p = this.at(u.at);
    return { x: p.x, y: p.y - (u.kind === 'body' ? 18 : 106), behind: false };
  }
  draw(s: State): void {
    const { g, canvas: c } = this;
    c.width = innerWidth; c.height = innerHeight;
    g.fillStyle = '#040505'; g.fillRect(0, 0, c.width, c.height);
    const grid = gridOf(s.deck);
    const quad = (t: Tile, m = 0.5) => { g.beginPath(); ([[-m, -m], [m, -m], [m, m], [-m, m]] as const).forEach(([a, b], i) => { const p = this.at([t[0] + a, t[1] + b]); if (i) g.lineTo(p.x, p.y); else g.moveTo(p.x, p.y); }); g.closePath(); };
    s.deck.map.forEach((row, y) => [...row].forEach((ch, x) => {
      if (ch === ' ') return;
      const i = idx(grid, [x, y]);
      const lit = litAt(s, i);
      const v = s.visible[i] ? (lit ? 62 : 20) : s.explored[i] ? 11 : 6;
      const grain = ((x * 37 + y * 91) % 7) - 3;
      g.fillStyle = `rgb(${v + grain},${v + grain + 1},${v + grain})`;
      quad([x, y], 0.485); g.fill();
      for (const [dx, dy] of [[0, -1], [1, 0], [-1, 0]] as const) {
        if ((s.deck.map[y + dy]?.[x + dx] ?? ' ') === ch) continue;
        const a = this.at([x + (dx || -0.5) * (dx ? 0.5 : 1), y + (dy ? -0.5 : -0.5)]), b = this.at([x + (dx ? dx * 0.5 : 0.5), y + (dy ? -0.5 : 0.5)]);
        g.fillStyle = `rgba(${v * 0.8},${v * 0.8},${v * 0.76},${dy ? 0.9 : 0.45})`;
        g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.lineTo(b.x, b.y - (dy ? 60 : 16)); g.lineTo(a.x, a.y - (dy ? 60 : 16)); g.fill();
      }
    }));
    for (const t of this.hover.walk?.tiles ?? []) { quad(t, 0.4); g.strokeStyle = 'rgba(216,218,211,.16)'; g.stroke(); }
    if (this.hover.walk?.path) { g.beginPath(); this.hover.walk.path.forEach((t, i) => { const p = this.at(t); if (i) g.lineTo(p.x, p.y); else g.moveTo(p.x, p.y); }); g.strokeStyle = 'rgba(216,218,211,.8)'; g.stroke(); }
    if (this.hover.aim) { const [a, b] = [this.hover.aim.from, this.hover.aim.to].map((id) => this.at(s.units.find((u) => u.id === id)!.at)); g.beginPath(); g.moveTo(a!.x, a!.y - 60); g.lineTo(b!.x, b!.y - 60); g.strokeStyle = '#C9973F'; g.stroke(); }
    for (const d of s.deck.doors) { const p = this.project(s, { t: 'door', id: d.id })!; g.fillStyle = s.doors.find((x) => x.id === d.id)?.open ? '#151716' : '#3a3d3a'; g.fillRect(p.x - 6, p.y - 40, 12, 44); }
    for (const u of [...s.units].sort((a, b) => a.at[1] - b.at[1])) {
      if (!u.inSight) continue;
      const p = this.at(u.at);
      const lit = litAt(s, idx(grid, u.at));
      const tone = lit ? 128 : 40;
      const body = g.createLinearGradient(p.x - 18, 0, p.x + 18, 0);
      body.addColorStop(0, `rgb(${tone},${tone},${tone - 6})`); body.addColorStop(1, `rgb(${tone * 0.25},${tone * 0.26},${tone * 0.26})`);
      g.fillStyle = body;
      if (u.kind === 'body') { g.beginPath(); g.ellipse(p.x, p.y, 40, 10, 0, 0, 7); g.fill(); continue; }
      g.beginPath(); g.roundRect(p.x - 15, p.y - 76, 30, 48, 9); g.roundRect(p.x - 13, p.y - 34, 11, 38, 4); g.roundRect(p.x + 2, p.y - 34, 11, 38, 4); g.fill();
      g.beginPath(); g.arc(p.x, p.y - 88, 13, 0, 7); g.fill();
      g.fillStyle = '#070808'; g.beginPath(); g.ellipse(p.x + (u.face === 2 ? -4 : 4), p.y - 87, 7, 8, 0, 0, 7); g.fill();
      if (u.lamp && u.files.some((f) => f.kind === 'light')) { const l = g.createRadialGradient(p.x, p.y - 90, 0, p.x, p.y - 60, 190); l.addColorStop(0, 'rgba(230,226,208,.42)'); l.addColorStop(1, 'rgba(230,226,208,0)'); g.fillStyle = l; g.fillRect(p.x - 200, p.y - 260, 400, 400); }
    }
    g.fillStyle = g.createPattern(this.noise, 'repeat')!; g.fillRect(0, 0, c.width, c.height);
    const v = g.createRadialGradient(c.width / 2, c.height / 2, c.height * 0.3, c.width / 2, c.height / 2, c.width * 0.62);
    v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,.75)');
    g.fillStyle = v; g.fillRect(0, 0, c.width, c.height);
  }
}
