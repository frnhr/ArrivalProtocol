import { SHIPS, turnsAboard } from '../../story/setups';
// Two-body motion about the Moon, in km and seconds. The numbers on the approach screen all come from here.
export const MU = 4902.8, MOON_R = 1737.4;

/** A conic about the Moon: `rp` closest distance to the centre, `e` eccentricity, `turn` direction of the closest point in the plot. */
export interface Orbit { rp: number; e: number; turn: number }
export interface Fix { x: number; y: number; r: number; alt: number; speed: number; /** along the line from the Moon: negative while falling */ climb: number }

/** A pass with `vInf` km/s left far from the Moon and its closest point `alt` km above the surface. */
export function hyperbola(alt: number, vInf: number, turn: number): Orbit {
  const rp = MOON_R + alt;
  return { rp, e: 1 + (rp * vInf * vInf) / MU, turn };
}
export function ellipse(altLow: number, altHigh: number, turn: number): Orbit {
  const rp = MOON_R + altLow, ra = MOON_R + altHigh;
  return { rp, e: (ra - rp) / (ra + rp), turn };
}
export const period = (o: Orbit): number => (o.e >= 1 ? Infinity : 2 * Math.PI * Math.sqrt((o.rp / (1 - o.e)) ** 3 / MU));

/** Angle from the closest point, `t` seconds after it (negative = before). */
export function anomaly(o: Orbit, t: number): number {
  const a = o.rp / Math.abs(1 - o.e), n = Math.sqrt(MU / a ** 3);
  if (o.e > 1) {
    const m = n * t;
    let h = Math.asinh(m / o.e);
    for (let i = 0; i < 40; i++) { const d = (o.e * Math.sinh(h) - h - m) / (o.e * Math.cosh(h) - 1); h -= d; if (Math.abs(d) < 1e-12) break; }
    return 2 * Math.atan(Math.sqrt((o.e + 1) / (o.e - 1)) * Math.tanh(h / 2));
  }
  let m = (n * t) % (2 * Math.PI);
  if (m > Math.PI) m -= 2 * Math.PI; else if (m < -Math.PI) m += 2 * Math.PI;
  let q = o.e < 0.8 ? m : Math.PI * Math.sign(m || 1);
  for (let i = 0; i < 60; i++) { const d = (q - o.e * Math.sin(q) - m) / (1 - o.e * Math.cos(q)); q -= d; if (Math.abs(d) < 1e-12) break; }
  return 2 * Math.atan2(Math.sqrt(1 + o.e) * Math.sin(q / 2), Math.sqrt(1 - o.e) * Math.cos(q / 2));
}

export function at(o: Orbit, nu: number): Fix {
  const p = o.rp * (1 + o.e), r = p / (1 + o.e * Math.cos(nu));
  const k = Math.sqrt(MU / p), climb = k * o.e * Math.sin(nu), side = k * (1 + o.e * Math.cos(nu));
  return { x: r * Math.cos(nu + o.turn), y: r * Math.sin(nu + o.turn), r, alt: r - MOON_R, speed: Math.hypot(climb, side), climb };
}
export const fix = (o: Orbit, t: number): Fix => at(o, anomaly(o, t));

/** Points of the path between two times, evenly spaced in angle so that the bend near the Moon stays smooth. */
export function path(o: Orbit, from: number, to: number, n = 160): Fix[] {
  const a = anomaly(o, from);
  let b = anomaly(o, to);
  if (o.e < 1) while (b <= a + 1e-6) b += 2 * Math.PI;
  return Array.from({ length: n + 1 }, (_, i) => at(o, a + ((b - a) * i) / n));
}

/** Seconds before the closest point at which she meets the ground; 0 when she passes clear. */
export function groundTime(o: Orbit): number {
  if (o.rp >= MOON_R) return 0;
  let near = 0, far = 40000;
  for (let i = 0; i < 60; i++) { const m = (near + far) / 2; if (fix(o, -m).r < MOON_R) near = m; else far = m; }
  return near;
}

/** What the desk knows about each contact when its card opens. Times are seconds before the end of the fall: the ground, or the closest point. */
export interface Track { orbit: Orbit; /** end of the fall, seconds before the closest point */ end: number; /** when the card opens */ open: number; /** the last moment an order at the helm still changes where she goes */ last: number; turns: number; designation: string }
const falling = (orbit: Orbit, open: number, last: number, designation: string): Omit<Track, 'turns'> => ({ orbit, end: groundTime(orbit), open, last, designation });
const TRACKS: Record<string, Omit<Track, 'turns'>> = {
  kestrel: falling(hyperbola(-410, 1.12, 0.52), 3720, 1870, 'LX-0417'),
  merrill: falling(hyperbola(-690, 1.31, 1.66), 4210, 1990, 'LX-0431'),
  tallow: falling(hyperbola(-240, 0.94, 0.52), 4630, 2280, 'LX-0452'),
  threshold: falling(ellipse(-520, 5210, 1.05), 3460, 1310, 'LX-0001'),
};
/** Threshold's own frozen orbit, drawn on every plot. */
export const STATION: Orbit = ellipse(1130, 7480, 1.9);

export function track(id: string, watch = 1): Track {
  const key = Object.keys(TRACKS).find((k) => id.toLowerCase().includes(k)), t = TRACKS[key ?? 'kestrel']!;
  return { ...t, turns: turnsAboard((SHIPS.find((s) => s === id) ?? 'kestrel'), watch) };
}
/** Where she is, `before` seconds from the end of the fall. */
export const falls = (t: Track, before: number): Fix => fix(t.orbit, -t.end - before);

/** 4310 -> "01:11:50" */
export function clock(s: number): string {
  const n = Math.max(0, Math.floor(s)), p = (v: number): string => String(v).padStart(2, '0');
  return `${p(Math.floor(n / 3600))}:${p(Math.floor(n / 60) % 60)}:${p(n % 60)}`;
}
/** Thin space between thousands: 12 480 */
export const km = (v: number, digits = 0): string => v.toFixed(digits).replace(/\B(?=(\d{3})+(?!\d))/g, '\u2009');
