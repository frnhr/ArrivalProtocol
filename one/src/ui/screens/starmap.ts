import { hashSeed, makeRng } from '../../sim/rng';
import { COLS, REGION_OF, REGIONS, type MapNode, type Run } from '../../sim/run';

// The painted parts of the map: where systems sit, the planets, the sky behind them, and the white field of 2.0.

export interface Spot { x: number; y: number; r: number }
export interface Chart { w: number; h: number; spots: Spot[]; home: Spot; names: number; colX(col: number): number }   // names: the line the region names stand on

type Rgb = [number, number, number];
/** Free colours only: none of these may be mistaken for cyan, amber, white or red. */
export const TINTS = ['#4fc3a1', '#e0855a', '#a898f5', '#86dd7f'] as const;

/** Systems wander off the grid so the chart reads as a sky, not a flow diagram. The same run always looks the same. */
export function layout(run: Run, w: number, h: number, short = false): Chart {
  const left = short ? 92 : 146, right = w - (short ? 64 : 104), top = short ? 92 : 124, bottom = h - (short ? 30 : 34);
  // The last leg is longer: Arrival stands apart.
  const last = COLS - 1, step = (right - left) / (last + 0.5);
  const colX = (col: number): number => left + col * step + Math.max(0, col - last + 1) * step * 0.5;
  const mid = (top + bottom) / 2, spread = Math.min(190, (bottom - top) / 3.1);
  const wave = (x: number): number => Math.sin(x / w * 7.2 + 0.7) * spread * 0.24;
  const spots = run.nodes.map((n): Spot => {
    const rng = makeRng(n.spec.seed ^ 0x51);
    const big = n.spec.kind === 'boss' || n.spec.kind === 'entry';
    const x = colX(n.col) + (big ? 0 : (rng.next() - 0.5) * step * 0.42);
    const y = mid + (n.row - (n.rows - 1) / 2) * spread * (n.rows === 2 ? 1.35 : 1) + wave(x) + (big ? 0 : (rng.next() - 0.5) * spread * 0.3);
    const r = n.spec.kind === 'entry' ? 62 : n.spec.kind === 'boss' ? 40 : n.spec.kind === 'derelict' ? 14 : rng.int(18, 26);
    return { x, y, r: r * Math.min(1, step / 92) };
  });
  return { w, h, spots, home: { x: 46, y: mid + wave(46) + 26, r: 0 }, names: short ? 72 : 92, colX };
}

/** A lane bows a little, always the same way. Writes into `out` because it runs for every pulse every frame. */
export function laneAt(a: Spot, b: Spot, t: number, out: { x: number; y: number }): void {
  const bow = (((a.x * 7 + b.y * 13) % 2) - 1) * 0.1 + (b.y - a.y) * 0.0004;
  const mx = (a.x + b.x) / 2 - (b.y - a.y) * bow, my = (a.y + b.y) / 2 + (b.x - a.x) * bow;
  const u = 1 - t;
  out.x = u * u * a.x + 2 * u * t * mx + t * t * b.x;
  out.y = u * u * a.y + 2 * u * t * my + t * t * b.y;
}

// --- noise ---------------------------------------------------------------------------------------------------------

function lattice(seed: number): (x: number, y: number, z: number) => number {
  const hash = (x: number, y: number, z: number): number => {
    let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647) ^ seed;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  };
  const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
  return (x, y, z) => {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    const fx = x - xi, fy = y - yi, fz = z - zi;
    const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
    return mix(
      mix(mix(hash(xi, yi, zi), hash(xi + 1, yi, zi), u), mix(hash(xi, yi + 1, zi), hash(xi + 1, yi + 1, zi), u), v),
      mix(mix(hash(xi, yi, zi + 1), hash(xi + 1, yi, zi + 1), u), mix(hash(xi, yi + 1, zi + 1), hash(xi + 1, yi + 1, zi + 1), u), v), w);
  };
}
function fbm(noise: (x: number, y: number, z: number) => number, x: number, y: number, z: number, octaves: number): number {
  let sum = 0, amp = 0.5, f = 1;
  for (let i = 0; i < octaves; i++) { sum += amp * noise(x * f, y * f, z * f); amp *= 0.5; f *= 2.03; }
  return sum;
}
const clamp01 = (t: number): number => (t < 0 ? 0 : t > 1 ? 1 : t);
const smooth = (a: number, b: number, t: number): number => { const u = clamp01((t - a) / (b - a)); return u * u * (3 - 2 * u); };
const blend = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const hex = (s: string): Rgb => [parseInt(s.slice(1, 3), 16), parseInt(s.slice(3, 5), 16), parseInt(s.slice(5, 7), 16)];

// --- planets -------------------------------------------------------------------------------------------------------

interface World { sea: Rgb; land: Rgb; high: Rgb; cloud: Rgb; air: Rgb; bands: number; clouds: number; shore: number }
const world = (sea: string, land: string, high: string, cloud: string, air: string, bands: number, clouds: number, shore = 0.5): World =>
  ({ sea: hex(sea), land: hex(land), high: hex(high), cloud: hex(cloud), air: hex(air), bands, clouds, shore });
const WORLDS: World[][] = [
  [ // TIDEWATER
    world('#0f6f7d', '#2f9a78', '#d9c98a', '#d8efe6', '#6fe0c0', 0, 0.55, 0.52), world('#155a86', '#3aa58f', '#8fd3a4', '#dcefe9', '#6cc9d0', 0, 0.75, 0.58),
    world('#1c8a83', '#e6cf8f', '#c79a5c', '#e2f1e6', '#9be7c5', 0, 0.4, 0.55), world('#2a6f8f', '#59b7a8', '#a9e0c8', '#e4f2ee', '#8fdccb', 5, 0.3),
  ],
  [ // CINDER REACH
    world('#5a1d14', '#a8431f', '#e08a4e', '#e6b48c', '#e8875a', 0, 0.15, 0.45), world('#3a1a1c', '#7c2f22', '#d0632f', '#c99a80', '#d9704a', 0, 0.1, 0.5),
    world('#8c3f22', '#c9713c', '#eeb27a', '#f0cfa6', '#efa06c', 6, 0.2), world('#4b2a2a', '#8e5a44', '#c78d64', '#dcb698', '#d08a68', 0, 0.35, 0.5),
  ],
  [ // THE LONG COLD
    world('#4b4798', '#8d86d9', '#d6d0f7', '#e9e4fb', '#b9adff', 7, 0.3), world('#2d3a7c', '#6a7cc9', '#c1cdf4', '#dfe5f8', '#9fb0ff', 0, 0.5, 0.48),
    world('#6a5aa8', '#b3a2e2', '#efe4f7', '#efe9fa', '#cdb8ff', 4, 0.4), world('#3c3370', '#7a5fb0', '#c79fdc', '#e6d8f2', '#b48cf0', 0, 0.2, 0.5),
  ],
  [world('#1d6fb0', '#3f9d4b', '#8fc65a', '#f0f6ee', '#9ff0b0', 0, 0.8, 0.5)], // ARRIVAL
];

/** Paint a sunlit planet (light from the upper left, like the chart's sky) into a square canvas. */
export function paintPlanet(canvas: HTMLCanvasElement, size: number, region: number, seed: number, dead = false): void {
  const pick = WORLDS[region];
  if (!pick) throw new Error(`no region ${region}`);
  const w = pick[seed % pick.length]!;
  const noise = lattice(seed | 1);
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d')!;
  const img = g.createImageData(size, size);
  const R = size / 2 * 0.86;                       // leaves room for the air glow
  const tilt = ((seed >> 4) % 100) / 100 - 0.5;
  for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
    const x = (px + 0.5 - size / 2) / R, y = (py + 0.5 - size / 2) / R;
    const d2 = x * x + y * y, d = Math.sqrt(d2);
    const at = (py * size + px) * 4;
    const sunward = clamp01(0.55 - (x * 0.62 + y * 0.6) * 0.6);
    if (d >= 1) {
      const glow = Math.max(0, 1 - (d - 1) / 0.16) ** 2 * sunward * 0.85;
      img.data[at] = w.air[0]; img.data[at + 1] = w.air[1]; img.data[at + 2] = w.air[2]; img.data[at + 3] = glow * 255;
      continue;
    }
    const z = Math.sqrt(1 - d2);
    const lat = y * Math.cos(tilt) + x * Math.sin(tilt);
    const warp = fbm(noise, x * 1.7 + 9, y * 1.7, z * 1.7, 3) - 0.5;
    const n = w.bands
      ? 0.5 + 0.34 * Math.sin((lat + warp * 0.35) * w.bands * 2.6) + (fbm(noise, x * 1.4, lat * 9, z * 1.4, 3) - 0.45) * 0.5
      : fbm(noise, x * 2.1 + warp, y * 2.1 + warp, z * 2.1 + 4, 5) * 1.08;
    let c = blend(w.sea, w.land, smooth(w.shore - 0.03, w.shore + 0.03, n));
    c = blend(c, w.high, smooth(w.shore + 0.08, w.shore + 0.26, n));
    const cloud = smooth(0.52, 0.72, fbm(noise, x * 2.4 + 20 + warp * 2, y * 4.2, z * 2.4, 4) + w.clouds * 0.12) * w.clouds;
    c = blend(c, w.cloud, cloud);
    if (dead) c = blend(c, [120, 112, 104], 0.75);
    const lambert = -x * 0.6 - y * 0.55 + z * 0.58;
    const day = smooth(-0.12, 0.75, lambert);
    const rim = (1 - z) ** 2.2 * day;
    const edge = clamp01((1 - d) * R);             // one pixel of anti-aliasing
    for (let i = 0; i < 3; i++) {
      const lit = c[i]! * (0.07 + 1.12 * day) + w.air[i]! * (rim * 0.85 + (1 - z) * 0.06);
      img.data[at + i] = Math.min(255, lit);
    }
    img.data[at + 3] = 255 * edge;
  }
  g.putImageData(img, 0, 0);
}

// --- sky -----------------------------------------------------------------------------------------------------------

const DEEP: Rgb[] = [hex('#06262f'), hex('#2a0f12'), hex('#18143f'), hex('#06281a')];
const GAS: Rgb[] = [hex('#17919a'), hex('#c9502f'), hex('#7562dc'), hex('#38ad62')];
const HOT: Rgb[] = [hex('#93ecc4'), hex('#ffb184'), hex('#d9beff'), hex('#c9f7a8')];

/** Region weights along the chart, softly blended at the borders. */
function ramp(list: Rgb[], col: number): Rgb {
  let c = list[0]!;
  c = blend(c, list[1]!, smooth(2.7, 4.3, col));
  c = blend(c, list[2]!, smooth(6.7, 8.3, col));
  return blend(c, list[3]!, smooth(10.9, 12.2, col));
}

/** The dark chart: three nebulas, stars, survey lines and the region names. Painted once. */
export function paintSky(canvas: HTMLCanvasElement, run: Run, chart: Chart, dpr: number): void {
  const { w, h } = chart;
  canvas.width = w * dpr; canvas.height = h * dpr;
  const g = canvas.getContext('2d')!;
  const lw = 360, lh = Math.round(lw * h / w);
  const low = document.createElement('canvas');
  low.width = lw; low.height = lh;
  const lg = low.getContext('2d')!;
  const img = lg.createImageData(lw, lh);
  const noise = lattice(run.seed | 1);
  const colOf = (x: number): number => (x - chart.colX(0)) / (chart.colX(1) - chart.colX(0));
  for (let py = 0; py < lh; py++) for (let px = 0; px < lw; px++) {
    const u = px / lw * 7, v = py / lw * 7;
    const wx = fbm(noise, u + 3, v, 1, 4), wy = fbm(noise, u, v + 7, 5, 4);
    const f = fbm(noise, u * 1.2 + wx * 3.2, v * 1.6 + wy * 3.2, 2, 5);
    const lane = Math.exp(-(((py / lh - 0.5) / 0.42) ** 2));        // the gas follows the road of systems
    const col = colOf(px / lw * w) + (wx - 0.5) * 2.4;
    const gas = smooth(0.26, 0.7, f) * (0.45 + 0.55 * lane);
    const hot = smooth(0.52, 0.78, f) * lane;
    let c = blend(ramp(DEEP, col), ramp(GAS, col), gas * 0.85);
    c = blend(c, ramp(HOT, col), hot * 0.62);
    const dust = smooth(0.5, 0.7, fbm(noise, u * 2.6 + 40, v * 3 + wx * 2, 8, 4)) * 0.4;
    const at = (py * lw + px) * 4;
    img.data[at] = c[0] * (1 - dust); img.data[at + 1] = c[1] * (1 - dust); img.data[at + 2] = c[2] * (1 - dust); img.data[at + 3] = 255;
  }
  lg.putImageData(img, 0, 0);
  g.scale(dpr, dpr);
  g.imageSmoothingQuality = 'high';
  g.drawImage(low, 0, 0, w, h);

  // Survey lines: one per column, a few across, ticks where they meet.
  g.lineWidth = 1;
  for (let c = 0; c < COLS; c++) {
    const x = Math.round(chart.colX(c)) + 0.5;
    g.strokeStyle = 'rgba(214,226,214,0.07)';
    g.beginPath(); g.moveTo(x, 60); g.lineTo(x, h); g.stroke();
  }
  for (let y = 90; y < h; y += 90) {
    g.strokeStyle = 'rgba(214,226,214,0.05)';
    g.beginPath(); g.moveTo(0, y + 0.5); g.lineTo(w, y + 0.5); g.stroke();
    g.strokeStyle = 'rgba(214,226,214,0.28)';
    for (let c = 0; c < COLS; c++) {
      const x = Math.round(chart.colX(c)) + 0.5;
      g.beginPath(); g.moveTo(x - 3, y + 0.5); g.lineTo(x + 3, y + 0.5); g.moveTo(x, y - 2.5); g.lineTo(x, y + 3.5); g.stroke();
    }
  }
  const rng = makeRng(run.seed ^ hashSeed('stars'));
  for (let i = 0; i < 760; i++) {
    const x = rng.next() * w, y = rng.next() * h, m = rng.next() ** 5;
    const tint = HOT[REGION_OF(Math.max(0, Math.min(12, Math.round(colOf(x)))))]!;
    const c = blend([236, 232, 220], tint, rng.next() * 0.6);
    g.fillStyle = `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${0.25 + m * 0.75})`;
    const r = 0.5 + m * 1.3;
    g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
    if (m > 0.86) {
      g.fillRect(x - r * 5, y - 0.4, r * 10, 0.8); g.fillRect(x - 0.4, y - r * 5, 0.8, r * 10);
    }
  }
  regionNames(g, chart);
}

function regionNames(g: CanvasRenderingContext2D, chart: Chart): void {
  const half = (chart.colX(1) - chart.colX(0)) / 2;
  const size = Math.min(30, half * 0.62);
  REGIONS.forEach((name, i) => {
    const from = i === 3 ? chart.colX(12) - half * 1.55 : chart.colX(i * 4) - (i === 0 ? 110 : half) + 14;
    const to = i === 3 ? chart.w - 20 : chart.colX(i * 4 + 3) + half - 14;
    g.fillStyle = g.strokeStyle = TINTS[i]!;
    g.font = `700 ${i === 3 ? size * 0.8 : size}px "Chakra Petch"`;
    g.letterSpacing = `${size * (i === 3 ? 0.1 : 0.23)}px`;
    g.textAlign = 'left'; g.textBaseline = 'alphabetic';
    g.globalAlpha = 0.95;
    g.fillText(name, from, chart.names);
    const width = g.measureText(name).width;
    g.globalAlpha = 0.5;
    g.beginPath(); g.moveTo(from + width + 8, chart.names - 9.5); g.lineTo(to, chart.names - 9.5); g.lineTo(to, chart.names - 1.5); g.stroke();
    g.globalAlpha = 1;
  });
  g.letterSpacing = '0px';
}

/**
 * The white field: everything 2.0 has installed on. Its edge is a boil of square cells, like a progress bar eating the
 * chart. The settled part is painted once; only the edge band is redrawn.
 */
export class WhiteField {
  private readonly g: CanvasRenderingContext2D;
  private readonly settled = document.createElement('canvas');
  private static readonly CELL = 15;
  private static readonly BAND = 7;                // cells of noise ahead of the edge
  private readonly salt: Float32Array;
  private readonly rows: number;

  constructor(readonly canvas: HTMLCanvasElement, run: Run, private readonly chart: Chart, private readonly dpr: number) {
    canvas.width = chart.w * dpr; canvas.height = chart.h * dpr;
    this.g = canvas.getContext('2d')!;
    this.g.scale(dpr, dpr);
    this.rows = Math.ceil(chart.h / WhiteField.CELL);
    const rng = makeRng(run.seed ^ 0xf00d);
    this.salt = Float32Array.from({ length: 1024 }, () => rng.next());
    const s = this.settled.getContext('2d')!;
    this.settled.width = canvas.width; this.settled.height = canvas.height;
    s.scale(dpr, dpr);
    s.fillStyle = '#f4f8ff'; s.fillRect(0, 0, chart.w, chart.h);
    s.strokeStyle = '#e3eaf5'; s.lineWidth = 1;
    s.beginPath();
    for (let x = 0; x < chart.w; x += WhiteField.CELL * 4) { s.moveTo(x + 0.5, 0); s.lineTo(x + 0.5, chart.h); }
    for (let y = 0; y < chart.h; y += WhiteField.CELL * 4) { s.moveTo(0, y + 0.5); s.lineTo(chart.w, y + 0.5); }
    s.stroke();
  }

  /** `x` is where the field ends, in chart px; `time` boils the edge. */
  draw(x: number, time: number): void {
    const { g, chart, salt, rows } = this;
    const C = WhiteField.CELL, B = WhiteField.BAND;
    g.clearRect(0, 0, chart.w, chart.h);
    const edge = Math.floor(x / C) - B;
    if (edge > 0) g.drawImage(this.settled, 0, 0, edge * C * this.dpr, chart.h * this.dpr, 0, 0, edge * C, chart.h);
    const beat = time * 2.2;
    for (let c = Math.max(0, edge); c < edge + B * 2.2; c++) for (let r = 0; r < rows; r++) {
      const s = salt[(c * 37 + r * 101) & 1023]!;
      const reach = (x - c * C) / (B * C);                          // 1 deep inside, 0 at the edge, below 0 ahead of it
      const flick = Math.sin(beat + s * 40) * 0.14;
      const on = reach + flick - s * 0.95 + 0.12;
      if (on <= 0) continue;
      g.globalAlpha = Math.min(1, 0.25 + on * 3);
      g.fillStyle = on < 0.1 ? '#c9d6ea' : '#f4f8ff';
      const gap = on < 0.25 ? 1.5 : 0;
      g.fillRect(c * C + gap, r * C + gap, C - gap * 2, C - gap * 2);
    }
    g.globalAlpha = 1;
  }
}

/** Fewest jumps from where you are to a system, as node ids; empty when it is behind you. */
export function route(run: Run, to: MapNode, from: readonly MapNode[]): number[] {
  const queue: number[][] = from.map((n) => [n.id]);
  const seen = new Set<number>();
  for (let path = queue.shift(); path; path = queue.shift()) {
    const id = path[path.length - 1]!;
    if (id === to.id) return path;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const n of run.nodes[id]!.next) queue.push([...path, n]);
  }
  return [];
}
