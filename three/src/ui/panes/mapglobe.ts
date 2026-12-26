// Earth and Moon as engraved discs: rings whose width follows the ground, a hard coast line, and a fixed shade with the terminator on top.
import { EARTH, GLOBE, MOON, TOWNS } from './globes';

export interface Disc { ground: HTMLCanvasElement; shade: HTMLCanvasElement; size: number }
const bytes = (s: string): Uint8Array => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
let earth: Uint8Array | null = null, moon: Uint8Array | null = null;
const clamp = (v: number, a = 0, b = 1): number => v < a ? a : v > b ? b : v;
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const step = (a: number, b: number, v: number): number => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
/** Where the sun stands: left, a little up, and above the plane, so that more than half is lit. */
export const SUN = (() => { const v = [-0.74, -0.42, 0.5], l = Math.hypot(...v); return v.map((c) => c / l) as [number, number, number]; })();

const kept = new Map<string, Disc>();
/** r in device pixels. */
export function disc(body: 'earth' | 'moon', r: number, dpr: number): Disc {
  r = Math.max(8, Math.round(r)); const key = `${body} ${r} ${dpr}`, had = kept.get(key); if (had) return had;
  const src = body === 'earth' ? earth ??= bytes(EARTH) : moon ??= bytes(MOON), isEarth = body === 'earth';
  const pad = Math.ceil(5 * dpr), size = 2 * (r + pad), make = (): [HTMLCanvasElement, CanvasRenderingContext2D, ImageData] => { const c = document.createElement('canvas'); c.width = c.height = size; const g = c.getContext('2d')!; return [c, g, g.createImageData(size, size)]; };
  const [ground, gg, gi] = make(), [shade, sg, si] = make();
  const hi = new Float32Array(size * size), lo = new Float32Array(size * size), mid = size / 2;
  for (let y = 0, i = 0; y < size; y++) for (let x = 0; x < size; x++, i++) {
    const u = clamp((x + 0.5 - mid) / r / 1.02 * 0.5 + 0.5) * GLOBE - 0.5, v = clamp((y + 0.5 - mid) / r / 1.02 * 0.5 + 0.5) * GLOBE - 0.5;
    const a = clamp(Math.floor(u), 0, GLOBE - 2), b = clamp(Math.floor(v), 0, GLOBE - 2), fx = clamp(u - a), fy = clamp(v - b), j = b * GLOBE + a;
    const p = src[j]!, q = src[j + 1]!, s = src[j + GLOBE]!, t = src[j + GLOBE + 1]!, w0 = (1 - fx) * (1 - fy), w1 = fx * (1 - fy), w2 = (1 - fx) * fy, w3 = fx * fy;
    hi[i] = ((p >> 4) * w0 + (q >> 4) * w1 + (s >> 4) * w2 + (t >> 4) * w3) / 15; lo[i] = ((p & 15) * w0 + (q & 15) * w1 + (s & 15) * w2 + (t & 15) * w3) / 15;
  }
  const gap = Math.max(2 * dpr, Math.min(3 * dpr, r / 36)), G = gi.data, S = si.data;
  for (let y = 0, i = 0; y < size; y++) for (let x = 0; x < size; x++, i++) {
    const dx = x + 0.5 - mid, dy = y + 0.5 - mid, d = Math.hypot(dx, dy), o = i * 4, rho = Math.min(1, d / r), z = Math.sqrt(1 - rho * rho), edge = clamp(r - d + 0.5);
    if (edge > 0) {
      const land = hi[i]!, tone = lo[i]!, gx = x > 0 && x < size - 1 ? hi[i + 1]! - hi[i - 1]! : 0, gy = y > 0 && y < size - 1 ? hi[i + size]! - hi[i - size]! : 0;
      const off = Math.abs(((d / gap) % 1) - 0.5) * gap; // distance to the middle of a ring, px
      let R, Gr, B;
      if (isEarth) {
        const on = step(0.42, 0.58, land), coast = clamp(1.15 * dpr - Math.abs(land - 0.5) / (Math.hypot(gx, gy) / 2 + 1e-4)) * (Math.hypot(gx, gy) > 0.012 ? 1 : 0);
        const w = (on ? 0.2 + 0.36 * Math.sqrt(tone) : 0.1) * gap, ink = clamp(w - off + 0.5) * (on ? 0.45 + 0.55 * tone : 0.2);
        R = 13 + on * 22 + ink * (on ? 128 : 60); Gr = 30 + on * 26 + ink * (on ? 138 : 92); B = 54 + on * 24 + ink * (on ? 138 : 130);
        R += (205 - R) * coast * 0.85; Gr += (226 - Gr) * coast * 0.85; B += (242 - B) * coast * 0.85;
      } else {
        const t = clamp(land * 0.8 + (tone - 0.5) * 1.1 + 0.12), w = (0.16 + 0.4 * t) * gap, ink = mix(0.62 * t, clamp(w - off + 0.5) * (0.35 + 0.65 * t), 0.62 * step(2, 9, d / gap)); // calm in the middle, or it looks like a target
        R = 30 + 62 * t + ink * 136; Gr = 36 + 64 * t + ink * 138; B = 47 + 65 * t + ink * 136;
      }
      G[o] = R; G[o + 1] = Gr; G[o + 2] = B; G[o + 3] = 255 * edge;
      // the shade: night, and strokes that thicken toward it
      const lit = (dx * SUN[0] + dy * SUN[1]) / r + z * SUN[2], day = step(-0.04, isEarth ? 0.42 : 0.3, lit), stroke = Math.abs((((dx * 0.42 - dy * 0.9) / gap / 1.1) % 1 + 1) % 1 - 0.5) * 2;
      const cut = step(-0.12, 0.12, (1 - day) * 1.15 - stroke), a = clamp((isEarth ? 0.86 : 0.9) * (1 - step(-0.12, 0.2, lit)) + cut * 0.55 * (1 - day) + 0.3 * rho ** 6 * (1 - day), 0, 0.95);
      S[o] = 3; S[o + 1] = 6; S[o + 2] = 12; S[o + 3] = 255 * a * edge;
    }
    // the limb: a hairline, bright toward the sun; Earth has some air
    const toSun = clamp((dx * SUN[0] + dy * SUN[1]) / (d || 1) * 0.75 + 0.42), line = clamp(1 - Math.abs(d - r) / (0.75 * dpr)), air = isEarth && d > r ? Math.exp(-(d - r) / (1.7 * dpr)) * 0.4 : 0, e = Math.max(line * (0.22 + 0.78 * toSun), air * toSun);
    if (e > 0.01) { const k = S[o + 3]! / 255, n = e + k * (1 - e), c = isEarth ? [150, 200, 245] : [206, 216, 226]; for (let q = 0; q < 3; q++) S[o + q] = (c[q]! * e + S[o + q]! * k * (1 - e)) / n; S[o + 3] = 255 * n; }
  }
  gg.putImageData(gi, 0, 0); sg.putImageData(si, 0, 0);
  if (kept.size > 7) kept.delete(kept.keys().next().value!); const out = { ground, shade, size }; kept.set(key, out); return out;
}

const towns = (() => { const b = bytes(TOWNS), out: [number, number, number][] = []; for (let i = 0; i + 2 < b.length; i += 3) out.push([((b[i]! + 0.5) / GLOBE * 2 - 1) * 1.02, ((b[i + 1]! + 0.5) / GLOBE * 2 - 1) * 1.02, b[i + 2]! / 255]); return out; })();
/** Lights of towns on the dark half. The drawing is centred on Earth and not turned. */
export function lights(g: CanvasRenderingContext2D, r: number, turn: number): void {
  const c = Math.cos(turn), s = Math.sin(turn), d = r > 60 ? 1.2 : 0.9;
  for (const [x, y, v] of towns) { const X = x * c - y * s, Y = x * s + y * c, z = Math.sqrt(Math.max(0, 1 - X * X - Y * Y)), lit = X * SUN[0] + Y * SUN[1] + z * SUN[2]; if (lit > 0.03) continue; g.fillStyle = `rgba(255,214,150,${(0.25 + 0.7 * v) * clamp((0.03 - lit) * 7)})`; g.fillRect(X * r - d / 2, Y * r - d / 2, d, d); }
}
