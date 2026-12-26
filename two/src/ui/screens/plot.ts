// The lunar plot: one canvas, true scale, thin lines. Seen from above the plane of the pass; the Sun is to the left.
import { falls, MOON_R, STATION, fix, km, path, period, type Fix, type Track } from './orbit';
import { W } from './words';

export function createPlot(track: Track, name: string): { el: HTMLCanvasElement; draw(before: number): void } {
  const el = document.createElement('canvas');
  el.className = 'plot';
  const g = el.getContext('2d')!;
  const hits = track.end > 0, whole = Math.min(track.open * 1.5, period(track.orbit) / 2 - track.end);
  const line = path(track.orbit, -track.end - whole, hits ? -track.end : track.open * 0.85, 240);
  const home = path(STATION, -period(STATION) / 2, period(STATION) / 2, 200);
  const c = { ink: '#D8DAD3', dim: '#7C827B' };

  return {
    el,
    draw(before) {
      const w = el.clientWidth, ht = el.clientHeight, d = Math.min(2, devicePixelRatio || 1);
      if (!w || !ht) return;
      if (el.width !== Math.round(w * d) || el.height !== Math.round(ht * d)) { el.width = Math.round(w * d); el.height = Math.round(ht * d); }
      g.setTransform(d, 0, 0, d, 0, 0);
      g.clearRect(0, 0, w, ht);
      const ship = falls(track, before), last = falls(track, track.last), low = falls(track, 0);
      // The frame holds the Moon, the ship and the closest point, and moves in as she falls.
      const xs = [ship.x, low.x, -MOON_R * 1.2, MOON_R * 1.2], ys = [ship.y, low.y, -MOON_R * 1.2, MOON_R * 1.2];
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      const s = Math.min((w - 90) / (x1 - x0), (ht - 74) / (y1 - y0)), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
      const X = (v: number): number => w / 2 + (v - cx) * s, Y = (v: number): number => ht / 2 - (v - cy) * s;
      const trace = (pts: Fix[]): void => { g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(X(p.x), Y(p.y)) : g.moveTo(X(p.x), Y(p.y)))); g.stroke(); };
      const fs = Math.max(9.5, Math.min(12, w / 34));
      g.font = `${fs}px 'JetBrains Mono', monospace`;
      g.lineWidth = 1;

      // Rings every 2000 km of height.
      g.strokeStyle = 'rgba(216,218,211,.06)';
      for (let r = MOON_R + 2000; r * s < Math.hypot(w, ht); r += 2000) { g.beginPath(); g.arc(X(0), Y(0), r * s, 0, 7); g.stroke(); }

      const R = MOON_R * s;
      g.fillStyle = '#0c0e0e'; g.beginPath(); g.arc(X(0), Y(0), R, 0, 7); g.fill();
      g.fillStyle = 'rgba(216,218,211,.13)'; g.beginPath(); g.arc(X(0), Y(0), R, Math.PI / 2, Math.PI * 1.5); g.fill();
      g.strokeStyle = 'rgba(216,218,211,.55)'; g.beginPath(); g.arc(X(0), Y(0), R, 0, 7); g.stroke();
      g.fillStyle = c.dim; g.textAlign = 'center'; g.textBaseline = 'middle';
      if (R > 34) g.fillText(W.approach.moon, X(0), Y(0));

      const hull = (p: Fix, label: string, colour: string, mark: 'ship' | 'tick' | 'station' | 'hit'): void => {
        const x = X(p.x), y = Y(p.y), out = Math.atan2(y - Y(0), x - X(0));
        g.strokeStyle = g.fillStyle = colour;
        if (mark === 'ship') { g.strokeRect(Math.round(x) - 4.5, Math.round(y) - 4.5, 9, 9); g.fillRect(Math.round(x) - 1, Math.round(y) - 1, 2, 2); }
        else if (mark === 'hit') { g.beginPath(); g.moveTo(x - 4, y - 4); g.lineTo(x + 4, y + 4); g.moveTo(x + 4, y - 4); g.lineTo(x - 4, y + 4); g.stroke(); }
        else if (mark === 'tick') { g.beginPath(); g.moveTo(x - Math.cos(out) * 5, y - Math.sin(out) * 5); g.lineTo(x + Math.cos(out) * 9, y + Math.sin(out) * 9); g.stroke(); }
        else { g.beginPath(); g.moveTo(x, y - 4); g.lineTo(x + 4, y); g.lineTo(x, y + 4); g.lineTo(x - 4, y); g.closePath(); g.stroke(); }
        if (mark === 'station') { g.textAlign = 'center'; g.fillText(label, Math.max(x, 6 + g.measureText(label).width / 2), y + 14); return; }
        const wide = g.measureText(label).width, side = x + 14 + wide > w - 4 ? -1 : x - 14 - wide < 4 ? 1 : Math.cos(out) < -0.15 ? -1 : 1;
        g.textAlign = side > 0 ? 'left' : 'right';
        g.fillText(label, x + side * 13, Math.min(ht - 10, Math.max(10, y + (mark === 'tick' ? (Math.sin(out) >= 0 ? 11 : -11) : 0))));
      };

      {
        g.strokeStyle = 'rgba(216,218,211,.34)'; g.setLineDash([1.5, 4.5]); trace(home); g.setLineDash([]);
        const st = fix(STATION, -track.open * 0.4 - before + 9000), sx = X(st.x), sy = Y(st.y);
        if (sx > 8 && sx < w - 8 && sy > 8 && sy < ht - 8) hull(st, W.approach.station, c.dim, 'station');
      }
      const k = line.findIndex((p) => Math.hypot(p.x - ship.x, p.y - ship.y) < 1) , cut = k >= 0 ? k : nearest(line, ship);
      g.strokeStyle = 'rgba(216,218,211,.3)'; trace([...line.slice(0, cut), ship]);
      g.strokeStyle = c.ink; g.setLineDash([7, 4]); trace([ship, ...line.slice(cut + 1)]); g.setLineDash([]);
      if (hits) hull(low, W.approach.hitMark, '#D0786C', 'hit'); else hull(low, `${W.approach.lowMark} ${km(low.alt)} km`, c.dim, 'tick');
      if (before > track.last) hull(last, W.approach.lastMark, '#C9973F', 'tick');
      hull(ship, name, c.ink, 'ship');

      // Scale bar: the largest round length that fits a quarter of the width.
      const unit = [500, 1000, 2000, 5000, 10000].filter((u) => u * s < w * 0.3).pop() ?? 500, by = ht - 9.5;
      g.strokeStyle = c.dim; g.fillStyle = c.dim; g.textAlign = 'left';
      g.beginPath(); g.moveTo(10.5, by - 4); g.lineTo(10.5, by); g.lineTo(10.5 + unit * s, by); g.lineTo(10.5 + unit * s, by - 4); g.stroke();
      g.fillText(`${km(unit)} km`, 17 + unit * s, by - 3);
    },
  };
}
function nearest(line: Fix[], p: Fix): number {
  let best = 0, d = Infinity;
  line.forEach((q, i) => { const v = Math.hypot(q.x - p.x, q.y - p.y); if (v < d) { d = v; best = i; } });
  return best;
}
