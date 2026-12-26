// The map: Earth, Moon and everything that moves between them, and the hand work of building a route.
import './map.css';
import { COPY, RELAYS_MAX, SETTING, TRAIL } from '../../sim/balance';
import type { Body, Event, Id, Machine, Node as Place, RouteInfo, V2, World } from '../../sim/types';
import { clock, cls, h, rows, text } from '../kit/dom';
import type { Pane, Ui } from '../types';
import { disc, lights, SUN } from './mapglobe';

const TAU = Math.PI * 2;
const C = { text: '#a9c4dc', dim: '#5f7c99', faint: '#34506d', white: '#eef6ff', act: '#3d8bff', act2: '#86b8ff', warn: '#f0a83c', red: '#ff3b30', back: '#03060c' };
const KIND: Record<Place['kind'], string> = { relay: 'relay', satellite: 'satellite', ship: 'ship', station: 'station', depot: 'depot', ground: 'ground station', gateway: 'your gateway', interceptor: 'interceptor' };
const PARTS = [[1, -1], [1, 1], [-1, -1], [-1, 1], [0, -1], [0, 1], [1, 0], [-1, 0]] as const; // where a label may stand
type P = [number, number];
interface Spot { n: Place; x: number; y: number; hx: number; hy: number /* heading, unit */; v: number }
interface Tag { slot: number; x: number; y: number; a: number; w: number; h: number; name: string; want: boolean; rank: number; tone: string; size: number; gap: number }
const mix = (a: number, b: number, t: number): number => a + (b - a) * t, clamp = (v: number, a = 0, b = 1): number => Math.max(a, Math.min(b, v));
const secs = (s: number): string => s < 60 ? `${Math.ceil(s)} s` : s >= 5999 ? 'always' : clock(s);
const lasts = (s: number): string => !(s < 5999) ? 'stays in sight' : `${secs(s)} in sight`;

/** LAGRANGE EAST -> L. EAST where there is no room for more. */
const brief = (s: string, room: number): string => { const i = s.indexOf(' '); return s.length <= room || i < 0 ? s : s.length - i < 4 ? `${s.slice(0, 3)}. ${s.slice(i + 1)}` : `${s[0]}. ${s.slice(i + 1)}`; };

/** The part of a-b inside a circle, as two shares of the way; null when it passes. */
function through(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, r: number): P | null {
  const dx = bx - ax, dy = by - ay, fx = ax - cx, fy = ay - cy, a = dx * dx + dy * dy; if (a < 1e-6) return null;
  const b = 2 * (fx * dx + fy * dy), c = fx * fx + fy * fy - r * r, q = b * b - 4 * a * c; if (q <= 0) return null;
  const s = Math.sqrt(q), t0 = (-b - s) / (2 * a), t1 = (-b + s) / (2 * a); return t1 < 0.004 || t0 > 0.996 ? null : [clamp(t0), clamp(t1)];
}

export const makeMap = (ui: Ui): Pane & { where(id: Id): [number, number] | null } => {
  const { host } = ui, { sim } = host, w = (): World => host.w;
  const back = h('canvas'), top = h('canvas'), sky = h('div', { class: 'map-sky' }, back, top), bg = back.getContext('2d')!, g = top.getContext('2d')!;
  let cw = 0, ch = 0, dpr = 1, k = 1, ox = 0, oy = 0, small = false, visible = true, fs = 11, time = 0, staticKey = '', calm = false;
  let mouse: P | null = null, over: Id | null = null, spots: Spot[] = [], at = new Map<Id, Spot>(), nextTags = 0, ways = new Map<Id, { key: string; pts: V2[]; start: number; end: number }>();
  let ghost: { route: Id[]; a: number; color: string } | null = null, lastLink: Id[] = [], info: RouteInfo | null = null, infoFor = '', infoAt = -1, grow = 1, lastPlan = '', cost = 0;
  const tags = new Map<Id, Tag>(), shown = { trace: 0, speed: 1, delay: 0, hops: 0 };
  /** Where you live now. The hull you were made in stays on the map as what it is. */ const home = (id: Id): boolean => id === w().gateway.node;
  let since = 0 /* the page came up at this moment: a click meant for what stood here before is not for CONNECT */;
  const px = (x: number): number => ox + x * k, py = (y: number): number => oy + y * k;

  // ---------------------------------------------------------------- the dock
  const who = h('b'), kind = h('span', { class: 'dim' }), sub = h('div', { class: 'sub' }), facts = h('div', { class: 'map-facts' }), factOf = new Map<string, HTMLElement>();
  for (const f of ['Password', 'Watched', 'Lock', 'Known']) { const v = h('span'); factOf.set(f, v); facts.append(h('span', {}, f), v); }
  const sum = (label: string): [HTMLElement, HTMLElement] => { const b = h('b'); return [h('div', { class: 'map-sum' }, h('i', {}, label), b), b]; };
  const [s1, vTrace] = sum('TRACED IN'), [s2, vSpeed] = sum('COPIES'), [s3, vDelay] = sum('DELAY'), [s4, vLeft] = sum('HOLDS FOR'), [s5, vHops] = sum('RELAYS');
  const sums = h('div', { class: 'map-sums' }, s1, s2, s3, s4, s5), hops = h('div', { class: 'map-hops' }), ask = h('div', { class: 'map-ask' });
  const say = h('span', { class: 'say grow' });
  const key = (label: string, cl: string, tip: () => string, run: () => void): HTMLButtonElement => h('button', { class: `btn ${cl}`, on: { click: (e) => { e.stopPropagation(); if (!(e.currentTarget as HTMLElement).classList.contains('off')) { host.sound.ui('click'); run(); } else host.sound.ui('no'); }, mouseenter: () => ui.hint(tip()), mouseleave: () => ui.hint(null) } }, label);
  const target = (): Id | null => { const p = w().plan, l = p.at(-1); return p.length > 1 && l && nodeOf(l)?.kind !== 'relay' ? l : null; };
  const reason = (why: string | null, yes: string): string => why ?? yes;
  const bShort = key('SHORTEST', 'extra', () => target() ? reason(host.why({ t: 'auto', to: target()!, how: 'short' }), 'The fewest relays. Fast to copy over, and the quickest to trace.') : 'Choose a target first.', () => host.act({ t: 'auto', to: target()!, how: 'short' }));
  const bLast = key('LAST ROUTE', 'extra', () => reason(host.why({ t: 'last' }), 'The route you used last. It still stands.'), () => host.act({ t: 'last' }));
  const bDeep = key('DEEPEST', 'extra', () => target() ? reason(host.why({ t: 'auto', to: target()!, how: 'deep' }), 'The route that takes longest to trace.') : 'Choose a target first.', () => host.act({ t: 'auto', to: target()!, how: 'deep' }));
  const bClear = key('CLEAR', '', () => 'Take the route away.', () => host.act({ t: 'plan', route: [w().gateway.node] }));
  const bGo = key('CONNECT', 'go', () => reason(host.why({ t: 'connect' }), `Dial ${target() ? name(target()!) : name(w().plan.at(-1) ?? '')}, hop by hop.`), () => { if (performance.now() - since > 700) host.act({ t: 'connect' }); });
  const dock = h('div', { class: 'map-dock' }, h('div', { class: 'map-card' }, h('div', { class: 'who' }, who, kind), sub, facts), h('div', { class: 'map-way' }, sums, hops, ask), h('div', { class: 'map-keys' }, bShort, bLast, bDeep, bClear, say, bGo));
  const el = h('div', { class: 'map' }, sky, dock);

  const nodeOf = (id: Id): Place | undefined => w().nodes.find((n) => n.id === id);
  const machineAt = (id: Id): Machine | undefined => w().machines.find((m) => m.node === id);
  const name = (id: Id): string => nodeOf(id)?.name ?? 'unknown';

  // ---------------------------------------------------------------- hand work
  /** The route after a click on this node. */
  const after = (id: Id): Id[] => {
    const p = w().plan.length ? w().plan : [w().gateway.node], n = nodeOf(id);
    if (id === p[0]) return [p[0]!]; if (p.includes(id)) return p.filter((x) => x !== id);
    const t = target(); if (!t) return [...p, id];
    return n?.kind === 'relay' ? [...p.slice(0, -1), id, t] : nodeOf(t)?.mine ? [...p, id] : [...p.slice(0, -1), id]; // a machine of yours passes calls on too
  };
  const valid = (id: Id): boolean => host.why({ t: 'patch', relay: id }) === null;
  const find = (x: number, y: number): Id | null => { let best: Id | null = null, d = small ? 13 : 17; for (const s of spots) { const q = Math.hypot(s.x - x, s.y - y) - (s.n.kind === 'relay' ? 1 : 0); if (q < d) { d = q; best = s.n.id; } } if (!best) for (const [id, t] of tags) if (t.a > 0.5 && x > t.x - 2 && x < t.x + t.w + 2 && y > t.y - 1 && y < t.y + t.h + 1) return id; return best; };
  const hover = (id: Id | null): void => {
    if (id === over) return; over = id; top.style.cursor = id ? 'pointer' : 'default'; if (id) host.sound.ui('hover'); ui.hint(null); if (id) tell(id);
  };
  const tell = (id: Id): void => {
    const L = w().link, n = nodeOf(id); if (!n) return;
    if (L) { if (L.hanging) { const no = host.why({ t: 'patch', relay: id }); ui.hint(no ?? `Click: patch the link over ${n.name}. The trace jumps on by a quarter.`, no ? 'no' : 'plain'); } else ui.hint(`${n.name}, ${ui.address(id)}`); return; }
    if (home(id)) { ui.hint(w().plan.length > 1 ? 'You are here. Click: clear the route.' : 'You are here. Every route begins here.'); return; }
    const was = w().plan, r = after(id), no = host.why({ t: 'plan', route: r }); if (no) { ui.hint(no, 'no'); return; }
    if (was.includes(id)) { ui.hint(`Click: take ${n.name} off the route.`); return; }
    const i = r.indexOf(id), t = sim.route(w(), r), hop = t.hops[i - 1], end = r.length > 1 && Number.isFinite(t.traceTime) ? ` Traced in ${Math.round(t.traceTime)} s.` : '';
    ui.hint(`Click: ${n.kind === 'relay' ? 'over' : 'to'} ${n.name}. ${hop?.ok ? `From ${name(hop.from)}: ${lasts(hop.left)}.` : `Not in sight of ${hop ? name(hop.from) : 'the route'}${hop?.blocked ? `, ${hop.blocked === 'moon' ? 'the Moon' : 'Earth'} is in the way` : ''}.`}${end}`);
  };
  const click = (id: Id): void => {
    const L = w().link;
    if (L) { if (L.hanging && valid(id)) { host.sound.ui('pick'); host.act({ t: 'patch', relay: id }); } else { ui.mark(id); host.sound.ui(L.hanging ? 'no' : 'click'); } return; }
    const r = after(id); if (host.why({ t: 'plan', route: r })) { host.sound.ui('no'); ui.mark(id); return; }
    host.sound.ui(r.length > w().plan.length ? 'pick' : 'drop'); if (nodeOf(id)?.kind !== 'relay') ui.mark(null); host.act({ t: 'plan', route: r }); tell(id);
  };
  top.addEventListener('pointermove', (e) => { const b = top.getBoundingClientRect(), z = b.width / (cw || 1) || 1; mouse = [(e.clientX - b.left) / z, (e.clientY - b.top) / z]; hover(find(mouse[0], mouse[1])); });
  top.addEventListener('pointerleave', () => { mouse = null; hover(null); });
  top.addEventListener('pointerdown', (e) => { if (e.button === 0 && mouse) { const id = find(mouse[0], mouse[1]); if (id) click(id); } });
  top.addEventListener('contextmenu', (e) => { e.preventDefault(); const p = w().plan; if (!w().link && p.length > 1 && !ui.held) { host.sound.ui('drop'); host.act({ t: 'plan', route: p.slice(0, -1) }); } });

  // ---------------------------------------------------------------- the still layer: stars, contours, orbits
  const captions: { x: number; y: number; w: number; h: number }[] = []; // EARTH and MOON, for what looks for a free place
  const still = (): void => {
    back.width = top.width = Math.round(cw * dpr); back.height = top.height = Math.round(ch * dpr); bg.setTransform(dpr, 0, 0, dpr, 0, 0); bg.fillStyle = C.back; bg.fillRect(0, 0, cw, ch);
    let s = 77; const rnd = (): number => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0, n = cw * ch / 620; i < n; i++) { const a = rnd() ** 5, d = rnd() < 0.5; bg.fillStyle = `rgba(${d ? '190,210,235' : '215,215,210'},${0.1 + a * 0.6})`; const z = a > 0.5 ? 1.4 : 1 / dpr * (a > 0.12 ? 1.5 : 1); bg.fillRect(rnd() * cw, rnd() * ch, z, z); }
    contours();
    const bodies = w().bodies;
    for (const b of bodies) { // the sun's shadow, a long dim wedge
      const x = px(b.at[0]), y = py(b.at[1]), r = b.r * k, l = Math.hypot(SUN[0], SUN[1]), dx = -SUN[0] / l, dy = -SUN[1] / l, f = bg.createLinearGradient(x, y, x + dx * r * 5, y + dy * r * 5); f.addColorStop(0, 'rgba(0,1,4,.8)'); f.addColorStop(1, 'rgba(0,1,4,0)');
      bg.fillStyle = f; bg.beginPath(); bg.moveTo(x - dy * r, y + dx * r); bg.lineTo(x + dx * r * 5 - dy * r * 0.7, y + dy * r * 5 + dx * r * 0.7); bg.lineTo(x + dx * r * 5 + dy * r * 0.7, y + dy * r * 5 - dx * r * 0.7); bg.lineTo(x + dy * r, y - dx * r); bg.fill();
    }
    const seen = new Set<string>();
    for (const n of w().nodes) if (n.known && n.path.t === 'orbit') { const p = n.path, b = bodies.find((q) => q.id === p.round), id = `${p.round} ${p.r}`; if (!b || seen.has(id)) continue; seen.add(id); ring(px(b.at[0]), py(b.at[1]), p.r * k, w().nodes.some((m) => m.kind === 'relay' && m.path.t === 'orbit' && m.path.round === p.round && m.path.r === p.r)); }
    for (const b of bodies) { const x = px(b.at[0]), y = py(b.at[1]), r = b.r * k + 5; bg.strokeStyle = 'rgba(134,170,210,.35)'; bg.lineWidth = 1; bg.beginPath(); for (let i = 0; i < 72; i++) { const a = i / 72 * TAU, l = i % 18 === 0 ? 6 : i % 6 === 0 ? 4 : 2; bg.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r); bg.lineTo(x + Math.cos(a) * (r + l), y + Math.sin(a) * (r + l)); } bg.stroke(); }
    captions.length = 0; if (!small) for (const b of bodies) { const R = Math.max(b.r, ...w().nodes.map((n) => n.known && n.path.t === 'orbit' && n.path.round === b.id ? n.path.r : 0)) * k; bg.font = `${fs}px B612, sans-serif`; bg.fillStyle = 'rgba(134,170,210,.6)'; bg.textAlign = 'center'; bg.textBaseline = 'top'; const y = py(b.at[1]) + R + 11; if (y + fs < ch) { bg.fillText([...b.name.toUpperCase()].join('\u2009\u2009'), px(b.at[0]), y); captions.push({ x: px(b.at[0]) - fs * 3, y, w: fs * 6, h: fs }); } }
    const e = bodies.find((b) => b.id === 'earth'), m = bodies.find((b) => b.id === 'moon');
    if (e && m) { // the line between them, with its marks
      const x0 = px(e.at[0]) + e.r * k + 14, x1 = px(m.at[0]) - m.r * k - 14, y0 = py(e.at[1]), y1 = py(m.at[1]); bg.strokeStyle = 'rgba(110,150,200,.13)'; bg.setLineDash([1, 5]); bg.beginPath(); bg.moveTo(x0, y0); bg.lineTo(x1, y1); bg.stroke(); bg.setLineDash([]);
    }
    bg.font = `${fs - 1}px B612, sans-serif`; bg.fillStyle = C.faint; bg.textAlign = 'right'; bg.textBaseline = 'alphabetic'; bg.fillText('not to scale', cw - 9, ch - 8);
  };
  const ring = (x: number, y: number, r: number, main: boolean): void => {
    bg.lineWidth = 1; bg.strokeStyle = main ? 'rgba(96,142,200,.36)' : 'rgba(96,142,200,.2)'; if (!main) bg.setLineDash([2, 4]); bg.beginPath(); bg.arc(x, y, r, 0, TAU); bg.stroke(); bg.setLineDash([]);
    bg.beginPath(); const n = r > 90 ? 72 : 36; for (let i = 0; i < n; i++) { const a = i / n * TAU, l = i % (n / 12) === 0 ? 3 : 1.4; bg.moveTo(x + Math.cos(a) * (r - l), y + Math.sin(a) * (r - l)); bg.lineTo(x + Math.cos(a) * (r + l), y + Math.sin(a) * (r + l)); } bg.strokeStyle = 'rgba(110,155,210,.3)'; bg.stroke();
  };
  /** Lines of equal pull round the two bodies: what a ship's course is cut from. */
  const contours = (): void => {
    const b = w().bodies; if (b.length < 2) return; const q = small ? 7 : 10, nx = Math.ceil(cw / q) + 1, ny = Math.ceil(ch / q) + 1, f = new Float32Array(nx * ny), e = b.find((v) => v.id === 'earth')!, m = b.find((v) => v.id === 'moon')!; if (!e || !m) return;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const x = (i * q - ox) / k, y = (j * q - oy) / k; f[j * nx + i] = Math.log(170 / Math.max(20, Math.hypot(x - e.at[0], y - e.at[1])) + 92 / Math.max(20, Math.hypot(x - m.at[0], y - m.at[1]))); }
    bg.lineWidth = 1;
    for (let n = -14; n < 7; n++) { const v = n * 0.115 + 0.02; bg.strokeStyle = n % 4 === 0 ? 'rgba(84,124,180,.24)' : 'rgba(84,124,180,.12)'; bg.beginPath();
      for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) { const a = f[j * nx + i]! - v, c = f[j * nx + i + 1]! - v, d = f[(j + 1) * nx + i + 1]! - v, o = f[(j + 1) * nx + i]! - v; const p: number[] = [];
        if (a * c < 0) p.push(i + a / (a - c), j); if (c * d < 0) p.push(i + 1, j + c / (c - d)); if (d * o < 0) p.push(i + o / (o - d), j + 1); if (o * a < 0) p.push(i, j + a / (a - o));
        for (let z = 0; z + 3 < p.length; z += 4) { bg.moveTo(p[z]! * q, p[z + 1]! * q); bg.lineTo(p[z + 2]! * q, p[z + 3]! * q); } }
      bg.stroke(); }
  };

  // ---------------------------------------------------------------- the moving layer
  const line = (x0: number, y0: number, x1: number, y1: number): void => { g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); };
  const bodies = (): void => { for (const b of w().bodies) { const r = b.r * k, d = disc(b.id, r * dpr, dpr), s = d.size / dpr, x = px(b.at[0]), y = py(b.at[1]); g.save(); g.translate(x, y); g.save(); g.rotate((b.spin * w().now) % TAU); g.drawImage(d.ground, -s / 2, -s / 2, s, s); g.restore(); g.drawImage(d.shade, -s / 2, -s / 2, s, s); if (b.id === 'earth') lights(g, r, (b.spin * w().now) % TAU); g.restore(); } };
  const symbol = (s: Spot, color: string, big = 1): void => {
    const { x, y, n } = s, z = (small ? 0.85 : 1) * big; g.save(); g.translate(x, y); g.strokeStyle = color; g.fillStyle = C.back; g.lineWidth = 1.2; g.beginPath();
    switch (n.kind !== 'interceptor' && home(n.id) ? 'gateway' : n.kind === 'gateway' ? 'satellite' : n.kind) {
      case 'relay': g.arc(0, 0, 3.6 * z, 0, TAU); g.fill(); g.stroke(); g.fillStyle = color; g.beginPath(); g.arc(0, 0, n.mine ? 2.2 * z : 1.1, 0, TAU); g.fill(); g.beginPath(); g.moveTo(-6.6 * z, 0); g.lineTo(-3.6 * z, 0); g.moveTo(3.6 * z, 0); g.lineTo(6.6 * z, 0); g.stroke(); break;
      case 'satellite': g.rotate(-0.6); g.rect(-2.2 * z, -2.8 * z, 4.4 * z, 5.6 * z); g.fill(); g.stroke(); g.beginPath(); for (const q of [-1, 1]) { g.rect(q > 0 ? 3.6 * z : -8.6 * z, -1.8 * z, 5 * z, 3.6 * z); } g.stroke(); break;
      case 'ship': g.rotate(Math.atan2(s.hy, s.hx)); g.moveTo(7.5 * z, 0); g.lineTo(-4.5 * z, 3.6 * z); g.lineTo(-2.6 * z, 0); g.lineTo(-4.5 * z, -3.6 * z); g.closePath(); g.fillStyle = color; g.fill(); break;
      case 'interceptor': g.rotate(Math.atan2(s.hy, s.hx)); g.moveTo(9 * z, 0); g.lineTo(-4 * z, 5 * z); g.lineTo(-4 * z, -5 * z); g.closePath(); g.fill(); g.stroke(); g.beginPath(); g.moveTo(-7 * z, 5 * z); g.lineTo(-7 * z, -5 * z); g.moveTo(-1.5 * z, 0); g.lineTo(3.5 * z, 0); g.stroke(); break;
      case 'station': g.arc(0, 0, 6 * z, 0, TAU); g.fill(); g.stroke(); g.beginPath(); g.arc(0, 0, 2 * z, 0, TAU); for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + time * 0.05; g.moveTo(Math.cos(a) * 2 * z, Math.sin(a) * 2 * z); g.lineTo(Math.cos(a) * 6 * z, Math.sin(a) * 6 * z); } g.stroke(); break;
      case 'depot': for (let i = 0; i < 6; i++) { const a = i / 6 * TAU; g.lineTo(Math.cos(a) * 5.4 * z, Math.sin(a) * 5.4 * z); } g.closePath(); g.fill(); g.stroke(); g.fillStyle = color; g.fillRect(-1.5, -1.5, 3, 3); break;
      case 'ground': { const b = n.path.t === 'ground' ? w().bodies.find((q) => q.id === (n.path as { body: string }).body) : null; if (b) g.rotate(Math.atan2(y - py(b.at[1]), x - px(b.at[0])) + Math.PI / 2); g.arc(0, 0, 4.6 * z, Math.PI, TAU); g.closePath(); g.fill(); g.stroke(); g.beginPath(); g.moveTo(0, -4.6 * z); g.lineTo(0, -8 * z); g.stroke(); break; }
      case 'gateway': g.moveTo(0, -5.4 * z); g.lineTo(5.4 * z, 0); g.lineTo(0, 5.4 * z); g.lineTo(-5.4 * z, 0); g.closePath(); g.fillStyle = color; g.fill(); g.lineWidth = 1; g.globalAlpha = 0.55; g.beginPath(); g.arc(0, 0, 9 * z, 0, TAU); g.stroke(); break;
    }
    g.restore();
  };
  const corners = (x: number, y: number, r: number, color: string): void => { g.strokeStyle = color; g.lineWidth = 1.2; g.beginPath(); for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) { g.moveTo(x + a * r, y + b * (r - 4)); g.lineTo(x + a * r, y + b * r); g.lineTo(x + a * (r - 4), y + b * r); } g.stroke(); };
  /** Everybody else: specks on their way that have no name here. Never clickable, always there. */
  const traffic = (): void => {
    const [e, m] = w().bodies; if (!e || !m) return; const now = w().now, n = small ? 14 : 34; let s = 911; const rnd = (): number => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < n; i++) { const a = rnd(), b = rnd(), c = rnd(), T = 260 + rnd() * 420, lane = i % 3 !== 0, out = i % 2 === 0, body = a < 0.6 ? e : m; let lx = 0, ly = 0;
      for (let j = 0; j < 5; j++) { const t = now - j * 3.2; let x, y, fade = 1; if (lane) { let f = (t / T + c) % 1; if (f < 0) f++; fade = Math.min(1, f * 9, (1 - f) * 9); if (!out) f = 1 - f; const x0 = e.at[0] + Math.cos((a - 0.5) * 2.4) * e.r * 1.3, y0 = e.at[1] + Math.sin((a - 0.5) * 2.4) * e.r * 1.3, x1 = m.at[0] - Math.cos((b - 0.5) * 2.6) * m.r * 1.4, y1 = m.at[1] + Math.sin((b - 0.5) * 2.6) * m.r * 1.4, u = 4 * f * (1 - f) * (a - 0.5) * 170; x = mix(x0, x1, f); y = mix(y0, y1, f) + u; } else { const q = (out ? 1 : -1) * t / (T * 1.4) * TAU + b * TAU, R = body.r * (1.12 + c * 0.7); x = body.at[0] + Math.cos(q) * R; y = body.at[1] + Math.sin(q) * R; }
        x = px(x); y = py(y); if (!j) { g.fillStyle = `rgba(170,196,226,${0.6 * fade})`; g.fillRect(x - 0.7, y - 0.7, 1.4, 1.4); } else { g.strokeStyle = `rgba(140,172,210,${0.3 * fade * (1 - j / 5)})`; g.lineWidth = 1; line(lx, ly, x, y); } lx = x; ly = y; } }
  };
  const tails = (): void => {
    const now = w().now, N = 10, span = 20; g.lineCap = 'butt';
    for (const s of spots) { if (s.n.path.t === 'ground' || s.n.path.t === 'point') continue; const rgb = home(s.n.id) ? '134,184,255' : s.n.kind === 'interceptor' ? '240,168,60' : '140,176,214'; let a: V2 = [s.x, s.y];
      for (let i = 1; i <= N; i++) { const q = sim.place(w(), s.n.id, now - i * span / N), b: V2 = [px(q[0]), py(q[1])]; g.strokeStyle = `rgba(${rgb},${0.95 * (1 - (i - 1) / N) ** 1.3})`; g.lineWidth = 2.6 * (1 - i / N * 0.65); line(a[0], a[1], b[0], b[1]); a = b; } }
  };
  /** Courses of what is under way: ahead of it dashed, with a mark where it ends. */
  const courses = (): void => {
    const now = w().now;
    for (const s of spots) { const p = s.n.path; if (p.t !== 'transfer' || s.n.kind === 'interceptor') continue; const id = `${p.start} ${p.end} ${p.to[0]} ${p.to[1]} ${p.bend}`; let c = ways.get(s.n.id); if (c?.key !== id) { c = { key: id, start: p.start, end: p.end, pts: Array.from({ length: 41 }, (_, i) => sim.place(w(), s.n.id, mix(p.start, p.end - 0.01, i / 40))) }; ways.set(s.n.id, c); }
      const f = clamp((now - c.start) / (c.end - c.start)) * 40, on = s.n.id === over || s.n.id === ui.marked || w().plan.includes(s.n.id); g.lineWidth = 1; g.strokeStyle = on ? 'rgba(170,200,232,.75)' : 'rgba(120,156,198,.34)'; g.setLineDash([5, 4]); g.beginPath(); g.moveTo(s.x, s.y); for (let i = Math.floor(f) + 1; i <= 40; i++) { const q = c.pts[i]!; g.lineTo(px(q[0]), py(q[1])); } g.stroke(); g.setLineDash([]);
      const z = c.pts[40]!, x = px(z[0]), y = py(z[1]); g.beginPath(); g.moveTo(x - 3, y - 3); g.lineTo(x + 3, y + 3); g.moveTo(x + 3, y - 3); g.lineTo(x - 3, y + 3); g.stroke(); }
  };
  /** What a relay under the pointer sees now: hair lines, and the hatched shadows it cannot see into. */
  const sees = (): void => {
    const s = over ? at.get(over) : undefined; if (!s || (s.n.kind !== 'relay' && !home(s.n.id))) return; const far = cw + ch;
    g.save(); g.beginPath();
    for (const b of w().bodies) { const x = px(b.at[0]), y = py(b.at[1]), r = b.r * k, d = Math.hypot(x - s.x, y - s.y); if (d < r + 1) continue; const a = Math.atan2(y - s.y, x - s.x), q = Math.asin(r / d), t = Math.sqrt(d * d - r * r); g.moveTo(s.x + Math.cos(a - q) * t, s.y + Math.sin(a - q) * t); g.lineTo(s.x + Math.cos(a - q) * far, s.y + Math.sin(a - q) * far); g.lineTo(s.x + Math.cos(a + q) * far, s.y + Math.sin(a + q) * far); g.lineTo(s.x + Math.cos(a + q) * t, s.y + Math.sin(a + q) * t); g.arc(x, y, r, a + q + Math.PI / 2, a - q - Math.PI / 2, true); g.closePath(); }
    g.fillStyle = 'rgba(2,4,9,.45)'; g.fill(); g.clip(); g.strokeStyle = 'rgba(120,150,185,.2)'; g.lineWidth = 1; g.beginPath(); for (let i = -ch; i < cw; i += 7) { g.moveTo(i, ch); g.lineTo(i + ch, 0); } g.stroke(); g.restore();
    g.lineWidth = 1; for (const o of spots) if (o !== s && o.n.kind !== 'interceptor') { const v = sim.sight(w(), s.n.id, o.n.id); if (v.ok) { g.strokeStyle = o.n.kind === 'relay' ? 'rgba(134,184,255,.42)' : 'rgba(134,184,255,.2)'; line(s.x, s.y, o.x, o.y); } }
  };
  /** One hop. Solid in sight; broken with the crossing marked when a body is in the way. */
  const hop = (a: Spot, x1: number, y1: number, ok: boolean, color: string, width: number, part = 1, fade = 1): void => {
    const x = mix(a.x, x1, part), y = mix(a.y, y1, part); g.globalAlpha = fade; g.lineWidth = width;
    if (ok) { g.strokeStyle = color; line(a.x, a.y, x, y); g.globalAlpha = 1; return; }
    g.strokeStyle = C.warn; g.setLineDash([6, 5]); line(a.x, a.y, x, y); g.setLineDash([]);
    for (const b of w().bodies) { const c = through(a.x, a.y, x1, y1, px(b.at[0]), py(b.at[1]), b.r * k); if (!c) continue; const X0 = mix(a.x, x1, c[0]), Y0 = mix(a.y, y1, c[0]), X1 = mix(a.x, x1, c[1]), Y1 = mix(a.y, y1, c[1]), l = Math.hypot(X1 - X0, Y1 - Y0) || 1, nx = -(Y1 - Y0) / l * 5, ny = (X1 - X0) / l * 5;
      g.strokeStyle = 'rgba(3,6,12,.55)'; g.lineWidth = width + 1.5; line(X0, Y0, X1, Y1); g.strokeStyle = 'rgba(240,168,60,.7)'; g.lineWidth = 1; g.setLineDash([1.5, 3]); line(X0, Y0, X1, Y1); g.setLineDash([]); g.strokeStyle = C.warn; g.lineWidth = 1.6; line(X0 - nx, Y0 - ny, X0 + nx, Y0 + ny); line(X1 - nx, Y1 - ny, X1 + nx, Y1 + ny); }
    g.globalAlpha = 1;
  };
  const chipAt = new Map<string, number>(), chips: { x: number; y: number; w: number; h: number }[] = [];
  const chip = (s: string, x: number, y: number, color: string): void => { g.font = `${fs}px B612, sans-serif`; const wd = Math.ceil(g.measureText(s).width) + 8, ht = fs + 5; x = Math.round(clamp(x - wd / 2, 2, cw - wd - 2)); y = Math.round(clamp(y - ht / 2, 2, ch - ht - 2)); g.fillStyle = 'rgba(3,6,12,.86)'; g.fillRect(x, y, wd, ht); g.fillStyle = color; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(s, x + 4, y + ht / 2 + 0.5); chips.push({ x, y, w: wd, h: ht }); };
  const mid = (a: Spot, b: { x: number; y: number }, s: string, color: string): void => { const l = Math.hypot(b.x - a.x, b.y - a.y), wd = s.length * fs * 0.62 + 8; if (l < wd + 24) return; // on the line, off the bodies
    const id = `${a.n.id}>${'n' in b ? (b as Spot).n.id : ''}`, was = chipAt.get(id); let t = -1; for (const q of [...(was === undefined ? [] : [was]), 0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74]) { const x = mix(a.x, b.x, q), y = mix(a.y, b.y, q); if (w().bodies.every((c) => Math.hypot(x - px(c.at[0]), y - py(c.at[1])) > c.r * k + 14) && spots.every((c) => Math.abs(c.x - x) > wd / 2 + 7 || Math.abs(c.y - y) > 14) && chips.every((c) => x + wd / 2 < c.x || x - wd / 2 > c.x + c.w || y + 9 < c.y || y - 9 > c.y + c.h)) { t = q; break; } }
    if (t < 0) { t = was ?? 0.5; const x = mix(a.x, b.x, t), y = mix(a.y, b.y, t); if (chips.some((c) => x + wd / 2 > c.x && x - wd / 2 < c.x + c.w && y + 9 > c.y && y - 9 < c.y + c.h)) return; } // no free place on this line: the dock has the number
    chipAt.set(id, t); chip(s, mix(a.x, b.x, t), mix(a.y, b.y, t), color); };

  const planned = (): void => {
    const p = w().plan, r = info; if (p.length < 2 || !r) { if (mouse && over && over !== p[0]) reach(p[0] ?? w().gateway.node); return; }
    r.hops.forEach((q, i) => { const a = at.get(q.from), b = at.get(q.to); if (!a || !b) return; const newest = i >= r.hops.length - 2; hop(a, b.x, b.y, q.ok, C.act, 2, newest ? grow : 1); });
    r.hops.forEach((q) => { const a = at.get(q.from), b = at.get(q.to); if (a && b && grow > 0.7) mid(a, b, q.ok ? secs(q.left) : q.blocked === 'moon' ? 'BEHIND MOON' : q.blocked === 'earth' ? 'BEHIND EARTH' : 'NO SIGHT', q.ok && q.left > SETTING.amber ? C.act2 : C.warn); });
    if (!target() && mouse && (!over || !p.includes(over))) reach(p.at(-1)!); else if (target() && over && !p.includes(over)) { reach(p.at(-2)!); const o = at.get(over), t = at.get(target()!); if (o && t && o.n.kind === 'relay') { const v = sim.sight(w(), over, target()!); hop(o, t.x, t.y, v.ok, C.act2, 1, 1, 0.7); } }
  };
  /** From the end of the route to the pointer. */
  const reach = (from: Id): void => {
    const a = at.get(from); if (!a || !mouse) return; const o = over ? at.get(over) : undefined, x = o?.x ?? mouse[0], y = o?.y ?? mouse[1];
    const v = o ? sim.sight(w(), from, o.n.id) : null, ok = v ? v.ok : !w().bodies.some((b) => through(a.x, a.y, x, y, px(b.at[0]), py(b.at[1]), b.r * k)); hop(a, x, y, ok, C.act2, 1.2, 1, o ? 0.95 : 0.4); if (o && v) mid(a, o, v.ok ? secs(v.left) : 'NO SIGHT', v.ok && v.left > SETTING.amber ? C.act2 : C.warn);
  };
  const linked = (): void => {
    const L = w().link; if (!L) return; const pts = L.route.map((id) => at.get(id)), n = L.route.length - 1, blink = calm || time % 0.5 < 0.28, up = L.up >= n;
    const known = w().gateway.memory.some((f) => f.program === 'tracer'), eaten = known && L.trace !== null && Number.isFinite(L.traceTime) && L.traceTime > 0 ? clamp(L.trace / L.traceTime) * n : 0;
    for (let i = 0; i < n; i++) { const a = pts[i], b = pts[i + 1]; if (!a || !b) continue; const done = i < L.up ? 1 : i === L.up ? clamp(L.dialling) : 0, q = info?.hops[i], hang = L.hanging?.hop === i, red = clamp(eaten - (n - 1 - i));
      if (done < 1) { g.setLineDash([2, 5]); g.strokeStyle = 'rgba(120,156,198,.45)'; g.lineWidth = 1; line(a.x, a.y, b.x, b.y); g.setLineDash([]); if (done <= 0) continue; }
      if (hang) { g.strokeStyle = C.warn; g.globalAlpha = blink ? 1 : 0.25; g.lineWidth = 2.4; g.setLineDash([7, 6]); line(a.x, a.y, b.x, b.y); g.setLineDash([]); g.globalAlpha = 1; mid(a, b, `PATCH ${L.hanging!.left.toFixed(1)}`, C.warn); continue; }
      const x = mix(a.x, b.x, done), y = mix(a.y, b.y, done), rx = mix(b.x, a.x, red), ry = mix(b.y, a.y, red);
      g.strokeStyle = 'rgba(61,139,255,.2)'; g.lineWidth = 6; line(a.x, a.y, x, y); g.strokeStyle = '#5b9dff'; g.lineWidth = 2; line(a.x, a.y, x, y);
      if (red > 0) { g.strokeStyle = 'rgba(255,59,48,.24)'; g.lineWidth = 7; line(b.x, b.y, rx, ry); g.strokeStyle = C.red; g.lineWidth = 2.4; line(b.x, b.y, rx, ry); if (red < 1) { g.fillStyle = '#ffd9d6'; g.fillRect(rx - 2, ry - 2, 4, 4); } }
      if (done < 1) { g.fillStyle = C.white; g.fillRect(x - 2, y - 2, 4, 4); }
      else if (!calm) { const l = Math.hypot(b.x - a.x, b.y - a.y) || 1, ux = (b.x - a.x) / l, uy = (b.y - a.y) / l, sx = -uy * 2.2, sy = ux * 2.2; for (const dir of [1, -1]) for (let d = ((dir * time * (dir > 0 ? 150 : 110)) % 54 + 54) % 54; d < l; d += 54) { if (dir < 0 && !up) continue; const X = a.x + ux * d + sx * dir * 0.5, Y = a.y + uy * d + sy * dir * 0.5; g.strokeStyle = dir > 0 ? 'rgba(238,246,255,.95)' : 'rgba(150,195,255,.8)'; g.lineWidth = 1.6; line(X, Y, X - ux * dir * 7, Y - uy * dir * 7); } }
      if (q && done >= 1 && (q.left < SETTING.amber || (!small && !eaten && q.left < 120))) mid(a, b, secs(q.left), q.left < SETTING.amber ? (q.left < SETTING.tick && !blink ? '#8a6226' : C.warn) : C.dim); }
    if (L.hanging) for (const s of spots) if (s.n.kind === 'relay' && valid(s.n.id)) { const z = 11 + (calm ? 0 : Math.sin(time * 7) * 1.5); g.strokeStyle = C.act2; g.lineWidth = 1.6; g.beginPath(); g.arc(s.x, s.y, z, 0, TAU); g.stroke(); const a = at.get(L.route[L.hanging.hop]!), b = at.get(L.route[L.hanging.hop + 1]!); g.setLineDash([3, 4]); g.lineWidth = 1; g.globalAlpha = over === s.n.id ? 1 : 0.28; if (a) line(a.x, a.y, s.x, s.y); if (b) line(b.x, b.y, s.x, s.y); g.setLineDash([]); g.globalAlpha = 1; }
  };
  /** The line that was up, going out: from the end that broke it, red if it was a trace. */
  const ghosted = (dt: number): void => { if (!ghost || (ghost.a -= dt / 1.4) <= 0) { ghost = null; return; } g.setLineDash([3, 5]); for (let i = 0; i + 1 < ghost.route.length; i++) { const a = at.get(ghost.route[i]!), b = at.get(ghost.route[i + 1]!); if (a && b) { g.globalAlpha = ghost.a; g.strokeStyle = ghost.color; g.lineWidth = 1 + ghost.a; line(a.x, a.y, b.x, b.y); } } g.setLineDash([]); g.globalAlpha = 1; };
  const trailed = (): void => {
    for (const t of w().trails) { const now = w().now, left = Math.max(0, t.next - now); g.lineWidth = 1; g.strokeStyle = 'rgba(255,59,48,.42)';
      for (let i = 0; i < t.at && i + 1 < t.route.length; i++) { const a = at.get(t.route[i]!), b = at.get(t.route[i + 1]!); if (a && b) { g.setLineDash([2, 4]); line(a.x, a.y, b.x, b.y); g.setLineDash([]); } }
      t.route.forEach((id, i) => { const s = at.get(id); if (s && t.entries[i] && i <= t.at) { g.strokeStyle = C.white; g.lineWidth = 1; g.strokeRect(s.x + 5.5, s.y - 9.5, 4, 4); } }); // our line is still in that log
      const a = at.get(t.route[t.at] ?? ''), b = at.get(t.route[t.at - 1] ?? ''); if (!a) continue; const f = b ? clamp(1 - left / TRAIL.hop) : 0, x = b ? mix(a.x, b.x, f) : a.x, y = b ? mix(a.y, b.y, f) : a.y; g.strokeStyle = C.red; g.lineWidth = 1.8; if (f > 0) line(a.x, a.y, x, y); g.fillStyle = C.red; g.beginPath(); g.arc(x, y, 3.6, 0, TAU); g.fill();
      if (!f) { g.beginPath(); g.arc(x, y, 11, -Math.PI / 2, -Math.PI / 2 + TAU * clamp((left - TRAIL.hop) / ((t.faint ? TRAIL.faint : TRAIL.read) - TRAIL.hop))); g.stroke(); } chip(clock(left), x, y + 20, C.red); }
  };
  const hunted = (): void => {
    const H0 = w().hunt; if (!H0) return; const me = at.get(w().gateway.node); if (!me) return; const now = w().now, s = spots.find((q) => q.n.kind === 'interceptor'), f = clamp((now - H0.start) / Math.max(1, H0.arrival - H0.start)), x = s?.x ?? mix(px(H0.from[0]), me.x, f), y = s?.y ?? mix(py(H0.from[1]), me.y, f), end = sim.place(w(), w().gateway.node, H0.arrival), ex = px(end[0]), ey = py(end[1]);
    g.strokeStyle = C.warn; g.lineWidth = 1.2; g.setLineDash([7, 4]); g.lineDashOffset = calm ? 0 : -time * 9; g.beginPath(); g.moveTo(x, y); if (s?.n.path.t === 'transfer') for (let i = 1; i <= 16; i++) { const q = sim.place(w(), s.n.id, mix(now, s.n.path.end - 0.01, i / 16)); g.lineTo(px(q[0]), py(q[1])); } else g.lineTo(ex, ey); g.stroke(); g.setLineDash([]); g.lineDashOffset = 0;
    g.beginPath(); g.arc(me.x, me.y, 14, 0, TAU); g.moveTo(ex - 4, ey - 4); g.lineTo(ex + 4, ey + 4); g.moveTo(ex + 4, ey - 4); g.lineTo(ex - 4, ey + 4); g.stroke(); if (!s) { const l = Math.hypot(ex - x, ey - y) || 1; symbol({ n: { id: '', kind: 'interceptor', name: '', path: { t: 'point', p: [0, 0] }, known: true }, x, y, hx: (ex - x) / l, hy: (ey - y) / l, v: 0 }, C.warn); } chip(`ARRIVAL ${clock(H0.arrival - now)}`, x, y + 18, C.warn);
  };

  // ---------------------------------------------------------------- labels: they stay where they are until they really must move
  const layTags = (): void => {
    const W0 = w(), L = W0.link, route = new Set(L ? L.route : W0.plan), taken: { x: number; y: number; w: number; h: number }[] = [...chips], places = contractPlaces(), list: [number, Spot][] = [];
    for (const s of spots) { const id = s.n.id, tgt = id === (L ? L.route.at(-1) : W0.plan.length > 1 ? W0.plan.at(-1) : null), r = tgt ? 9 : id === over ? 8 : home(s.n.id) ? 7.5 : L?.hanging && s.n.kind === 'relay' && valid(id) ? 7 : id === ui.marked || places.has(id) ? 6 : route.has(id) ? 5 : s.n.kind === 'interceptor' ? 0 : small ? 0 : s.n.kind === 'relay' ? 3 : 2; if (r) list.push([r, s]); }
    list.sort((a, b) => b[0] - a[0] || (a[1].n.id < b[1].n.id ? -1 : 1)); const live = new Set<Id>();
    for (const [rank, s] of list) { const id = s.n.id, main = rank === 9, size = rank >= 7 ? fs + 0.5 : fs - (small ? 1 : 0.5); live.add(id);
      let t = tags.get(id); if (!t) tags.set(id, t = { slot: -1, x: s.x, y: s.y, a: 0, w: 0, h: 0, name: '', want: false, rank, tone: C.dim, size, gap: 9 });
      t.name = home(s.n.id) ? 'YOU' : s.n.name; t.rank = rank; t.size = size; t.tone = main || id === over ? C.white : home(s.n.id) ? C.act2 : rank === 6 ? C.white : route.has(id) ? C.text : s.n.kind === 'relay' ? '#7f9dbc' : C.dim;
      g.font = `${size}px B612, sans-serif`; t.w = Math.ceil(g.measureText(t.name).width); t.h = size + 2;
      const gap = t.gap = rank === 7 || main ? 14 : 9, box = (i: number): { x: number; y: number; w: number; h: number } => { const [ax, ay] = PARTS[i]!; return { x: ax > 0 ? s.x + gap : ax < 0 ? s.x - gap - t.w : s.x - t.w / 2, y: ay < 0 ? s.y - (ax ? 3 : 11) - t.h : ay > 0 ? s.y + (ax ? 3 : 11) : s.y - t.h / 2, w: t.w, h: t.h }; };
      const bad = (i: number): number => { const b = box(i); let c = i * 0.4; if (b.x < 4 || b.y < 3 || b.x + b.w > cw - 4 || b.y + b.h > ch - 3) c += 200; for (const o of taken) { const ox1 = Math.min(b.x + b.w + 4, o.x + o.w) - Math.max(b.x - 4, o.x), oy1 = Math.min(b.y + b.h + 1, o.y + o.h) - Math.max(b.y - 1, o.y); if (ox1 > 0 && oy1 > 0) c += 60 + ox1 * oy1 * 0.2; }
        for (const o of spots) if (o !== s && o.x > b.x - 6 && o.x < b.x + b.w + 6 && o.y > b.y - 6 && o.y < b.y + b.h + 6) c += 30; for (const q of W0.bodies) { const dx = clamp(px(q.at[0]), b.x, b.x + b.w) - px(q.at[0]), dy = clamp(py(q.at[1]), b.y, b.y + b.h) - py(q.at[1]); if (Math.hypot(dx, dy) < q.r * k + 4) c += 28; }
        { const r = L ? L.route : W0.plan; for (let z = 0; z + 1 < r.length; z++) { const p = at.get(r[z]!), q = at.get(r[z + 1]!); if (p && q && crosses(p, q, b)) c += 14; } } return c; };
      const costs = PARTS.map((_, i) => bad(i)); let best = 0; costs.forEach((c, i) => { if (c < costs[best]!) best = i; }); if (t.slot < 0) { t.slot = best; const b = box(best); t.x = b.x - s.x; t.y = b.y - s.y; } else if (costs[t.slot]! > costs[best]! + 13) t.slot = best;
      const b = box(t.slot); t.want = costs[t.slot]! < 55 || rank >= 7; if (t.want) taken.push(b); }
    for (const [id, t] of tags) if (!live.has(id)) t.want = false; layFig(taken);
  };
  /** What the route is worth, written where the sky is empty: a box with a hair line to the target. It stays put until something runs into it. */
  let fig: { on: boolean; ang: number; rad: number; x: number; y: number; a: number; w: number; h: number } | null = null;
  const RADII = [30, 52, 78, 108, 140, 176] as const;
  const layFig = (taken: readonly { x: number; y: number; w: number; h: number }[]): void => {
    const p = w().plan, s = !small && !w().link && info && p.length > 1 && target() ? at.get(target()!) : undefined; if (!s) { if (fig) fig.on = false; return; }
    const W = Math.ceil(fs * 11.4), H = (fs + 4) * 3 + 8, bs = w().bodies, cost = (ang: number, rad: number): number => {
      const x = s.x + Math.cos(ang) * (rad + W / 2) - W / 2, y = s.y + Math.sin(ang) * (rad + H / 2) - H / 2, b = { x, y, w: W, h: H }; if (x < 6 || y < 6 || x + W > cw - 6 || y + H > ch - 6) return 1e4; let c = rad * 0.35;
      for (const o of [...taken, ...captions]) if (x - 6 < o.x + o.w && x + W + 6 > o.x && y - 4 < o.y + o.h && y + H + 4 > o.y) c += 90; for (const o of spots) if (o !== s && o.x > x - 14 && o.x < x + W + 14 && o.y > y - 12 && o.y < y + H + 12) c += 60;
      for (const q of bs) { const X = px(q.at[0]), Y = py(q.at[1]), d = Math.hypot(clamp(X, x, x + W) - X, clamp(Y, y, y + H) - Y); if (d < q.r * k + 14) c += 160; if (through(s.x, s.y, x + W / 2, y + H / 2, X, Y, q.r * k + 4)) c += 60; }
      for (let i = 0; i + 1 < p.length; i++) { const u = at.get(p[i]!), v = at.get(p[i + 1]!); if (u && v && crosses(u, v, b)) c += 80; } return c; };
    let best = { c: 1e9, ang: -1, rad: 52 }; for (const rad of RADII) for (let i = 0; i < 16; i++) { const ang = i / 16 * TAU, c = cost(ang, rad); if (c < best.c) best = { c, ang, rad }; }
    if (!fig || !fig.on || cost(fig.ang, fig.rad) > best.c + 40) fig = { on: true, ang: best.ang, rad: best.rad, x: fig?.on ? fig.x : NaN, y: fig?.on ? fig.y : NaN, a: fig?.on ? fig.a : 0, w: W, h: H };
  };
  const drawFig = (dt: number): void => {
    if (!fig) return; const s = target() ? at.get(target()!) : undefined; fig.a = clamp(fig.a + (fig.on && s ? dt : -dt) * 7); if (!s || fig.a <= 0 && !fig.on) { fig = null; return; }
    const wx = Math.cos(fig.ang) * (fig.rad + fig.w / 2) - fig.w / 2, wy = Math.sin(fig.ang) * (fig.rad + fig.h / 2) - fig.h / 2, e = 1 - Math.exp(-dt * 10); fig.x = Number.isNaN(fig.x) ? wx : mix(fig.x, wx, e); fig.y = Number.isNaN(fig.y) ? wy : mix(fig.y, wy, e);
    const x = Math.round(s.x + fig.x), y = Math.round(s.y + fig.y), ex = clamp(s.x, x, x + fig.w), ey = clamp(s.y, y + 1, y + fig.h - 1), l = Math.hypot(ex - s.x, ey - s.y), r = info; if (!r) return; g.globalAlpha = fig.a;
    if (l > 20) { g.strokeStyle = 'rgba(134,184,255,.5)'; g.lineWidth = 1; line(s.x + (ex - s.x) / l * 16, s.y + (ey - s.y) / l * 16, ex, ey); }
    g.fillStyle = 'rgba(5,12,24,.88)'; g.fillRect(x, y, fig.w, fig.h); g.fillStyle = r.ok ? C.act : C.warn; g.fillRect(x, y, 2, fig.h); g.textBaseline = 'middle';
    const list: [string, string, string][] = [[r.awake ? 'STILL AWAKE' : 'TRACED IN', Number.isFinite(r.traceTime) ? `${Math.round(shown.trace)} s` : 'never', r.awake ? C.warn : C.white], ['COPIES', `x${shown.speed.toFixed(2)}`, C.text], r.ok ? ['DELAY', `${shown.delay.toFixed(1)} s`, C.text] : ['LINK', 'blocked', C.warn]];
    list.forEach(([a, b, tone], i) => { const Y = y + 5 + (i + 0.5) * (fs + 4); g.font = `${fs - 1}px B612, sans-serif`; g.textAlign = 'left'; g.fillStyle = C.dim; g.fillText(a, x + 9, Y); g.font = `${fs}px B612, sans-serif`; g.textAlign = 'right'; g.fillStyle = tone; g.fillText(b, x + fig!.w - 7, Y); });
    g.globalAlpha = 1; g.textAlign = 'left';
  };
  const crosses = (p: Spot, q: Spot, b: { x: number; y: number; w: number; h: number }): boolean => { for (let i = 1; i < 16; i++) { const x = mix(p.x, q.x, i / 16), y = mix(p.y, q.y, i / 16); if (x > b.x - 2 && x < b.x + b.w + 2 && y > b.y - 2 && y < b.y + b.h + 2) return true; } return false; };
  const drawTags = (dt: number): void => {
    g.textBaseline = 'top'; g.textAlign = 'left'; const e = 1 - Math.exp(-dt * 9);
    for (const [id, t] of tags) { const s = at.get(id); t.a = clamp(t.a + (t.want && s ? dt : -dt) * 5); if (!s) { if (t.a <= 0) tags.delete(id); continue; } const [ax, ay] = PARTS[Math.max(0, t.slot)]!, gap = t.gap; // offsets from the node, eased
      const wx = ax > 0 ? gap : ax < 0 ? -gap - t.w : -t.w / 2, wy = ay < 0 ? -(ax ? 3 : 11) - t.h : ay > 0 ? (ax ? 3 : 11) : -t.h / 2; const o = t as Tag & { dx?: number; dy?: number }; o.dx = o.dx === undefined ? wx : mix(o.dx, wx, e); o.dy = o.dy === undefined ? wy : mix(o.dy, wy, e); t.x = s.x + o.dx; t.y = s.y + o.dy; if (t.a <= 0) continue;
      g.globalAlpha = t.a; g.font = `${t.size}px B612, sans-serif`; g.lineWidth = 3; g.strokeStyle = 'rgba(3,6,12,.8)'; g.lineJoin = 'round'; g.strokeText(t.name, t.x, t.y); g.fillStyle = t.tone; g.fillText(t.name, t.x, t.y);
    }
    g.globalAlpha = 1;
  };
  const sumLines = (): [string, string][] => { const r = info; if (!r) return []; const seen = r.ok; return [[Number.isFinite(r.traceTime) ? `TRACED IN ${Math.round(shown.trace)} s` : 'NOT TRACED', C.act2], [`COPIES x${shown.speed.toFixed(2)}`, C.text], seen ? [`DELAY ${shown.delay.toFixed(1)} s`, C.text] : ['NO LINK YET', C.warn]]; };
  const contractPlaces = (): Set<Id> => { const s = new Set<Id>(); for (const c of w().contracts) if (c.state === 'taken') for (const p of c.places) { const m = w().machines.find((q) => q.id === p); s.add(m?.node ?? p); } return s; };

  // ---------------------------------------------------------------- the dock, a few times a second
  let dockAt = 0;
  const drawDock = (): void => {
    const W0 = w(), L = W0.link; cls(el, 'linked', !!L); const p = L ? L.route : W0.plan, t = L ? L.route.at(-1)! : target(), focus = !L && over && over !== W0.gateway.node ? over : t ?? ui.marked ?? (p.length > 1 ? p.at(-1)! : null), n = focus ? nodeOf(focus) : undefined, m = focus ? machineAt(focus) : undefined;
    text(who, n ? n.name : 'No target'); text(kind, n ? home(n.id) ? 'your gateway' : n.id === 'gateway' ? 'your old hull' : n.kind === 'ground' && n.name.length > 14 ? 'ground' : KIND[n.kind] : ''); text(sub, n ? `${ui.address(n.id)}${m?.owner ? `   ${m.owner}` : ''}` : 'Point at anything on the map.');
    const has = m && W0.keys.some((q) => q.machine === m.id), mine = m?.log.some((e) => e.mine && e.text !== '[line removed]'), wiped = !mine && m?.log.some((e) => e.mine), f = (q: string, v: string, tone = ''): void => { const e = factOf.get(q)!; text(e, v); if (e.className !== tone) e.className = tone; };
    facts.style.visibility = m ? 'visible' : 'hidden';
    if (m) { f('Password', m.open ? 'none, open to all' : has ? 'known' : `level ${m.breakLevel}`, m.open || has ? 'white' : ''); f('Watched', m.watch ? `level ${m.watch}, will trace` : 'nobody watches', m.watch ? '' : 'white'); f('Lock', m.lock ? `needs bypass ${m.lock}` : 'none', m.lock ? '' : 'white'); f('Known', !L && info?.awake && focus === t ? `remembers you, ${clock(info.awake.calm)}` : m.down ? 'does not answer' : mine ? 'your line is in its log' : wiped ? 'your line, removed' : n?.mine ? 'you have an account here' : contractPlaces().has(n!.id) ? 'part of your contract' : n?.kind === 'relay' ? 'passes calls on' : 'nothing more', m.down || mine || !L && info?.awake && focus === t ? 'warn' : ''); }
    const r = info, on = p.length > 1 && !!r; sums.style.display = hops.style.display = on ? '' : 'none'; ask.style.display = on ? 'none' : '';
    if (on) { const inf = !Number.isFinite(r.traceTime), run = L && L.trace !== null && W0.gateway.memory.some((q) => q.program === 'tracer') && L.traceTime > 0, n0 = r.hops.length, eaten = run ? clamp(L.trace! / L.traceTime) * n0 : 0; text(vTrace, run ? `${Math.max(0, L.traceTime - L.trace!).toFixed(1)} s` : inf ? 'never' : `${Math.round(shown.trace)} s`); vTrace.className = run ? 'red' : ''; text(vSpeed, `x${shown.speed.toFixed(2)}`); text(vDelay, `${shown.delay.toFixed(1)} s`); text(vLeft, r.ok ? r.left < 5999 ? secs(r.left) : 'always' : 'no link'); vLeft.className = !r.ok || r.left < SETTING.amber ? 'warn' : ''; text(vHops, `${Math.max(0, p.length - 2)} of ${RELAYS_MAX}`);
      const hopWide = hops.clientWidth / n0 / (6.9 * host.settings.scale); rows(hops, r.hops, (q) => `${q.from}>${q.to}`, () => h('div', { class: 'map-hop' }, h('b'), h('span')), (e, q) => { cls(e, 'bad', !q.ok); cls(e, 'soon', q.ok && q.left < SETTING.amber); const i = r.hops.indexOf(q), red = clamp(eaten - (n0 - 1 - i)); cls(e, 'wait', !!L && i >= L.up); e.style.borderImage = red > 0 ? `linear-gradient(90deg, var(--act) ${100 - red * 100}%, var(--red) ${100 - red * 100}%) 3 0 0 0` : ''; text(e.children[0]!, q.ok ? secs(q.left) : 'blocked'); text(e.children[1]!, brief(name(q.to), hopWide)); }); }
    else text(ask, 'Build a route by hand: click relays one after another, then the target. More relays take longer to trace and copy more slowly. A hop drops when Earth or the Moon comes between.');
    const off = (b: HTMLElement, v: boolean): void => cls(b, 'off', v), no = host.why({ t: 'connect' });
    bDeep.style.display = W0.gateway.router ? '' : 'none'; off(bShort, !!L || !t || host.why({ t: 'auto', to: t, how: 'short' }) !== null); off(bDeep, !!L || !t || host.why({ t: 'auto', to: t, how: 'deep' }) !== null); off(bLast, !!L || host.why({ t: 'last' }) !== null); off(bClear, !!L || p.length < 2); off(bGo, !!L || p.length < 2 || no !== null); bGo.style.display = L ? 'none' : ''; for (const b of small ? [bClear] : [bShort, bLast, bClear]) b.style.display = L ? 'none' : ''; if (L) bDeep.style.display = 'none';
    text(say, L ? L.hanging ? `The link hangs. Click a ringed relay: ${L.hanging.left.toFixed(1)} s.` : L.up < p.length - 1 ? `Dialling ${name(p[L.up + 1]!)}, hop ${L.up + 1} of ${p.length - 1}` : small ? '' : `Connected to ${name(t!)}, ${p.length === 2 ? '1 hop' : `${p.length - 1} hops`}` : p.length < 2 ? '' : info?.awake && !small && !no ? `Still awake from the last trace: ${Math.round(info.traceTime)} s left. Forgets you in ${clock(info.awake.calm)}.` : small ? sumLines().slice(0, 2).map((v) => v[0].toLowerCase()).join(', ') : no ?? ''); say.className = `say grow${L?.hanging ? ' warn' : ''}`;
  };

  // ---------------------------------------------------------------- a frame
  /** All that will ever have a fixed place, known or not, so that the map never changes its scale. */
  const extent = (): [number, number, number, number] => { const b: [number, number, number, number] = [1e9, 1e9, -1e9, -1e9], put = (x: number, y: number, r: number): void => { b[0] = Math.min(b[0], x - r); b[1] = Math.min(b[1], y - r); b[2] = Math.max(b[2], x + r); b[3] = Math.max(b[3], y + r); };
    const of = (id: string): Body | undefined => w().bodies.find((q) => q.id === id); for (const q of w().bodies) put(q.at[0], q.at[1], q.r * 1.2); for (const { path: p, kind: t } of w().nodes) if (t !== 'interceptor') { if (p.t === 'orbit') { const q = of(p.round); if (q) put(q.at[0], q.at[1], p.r); } else if (p.t === 'point') put(p.p[0], p.p[1], 6); } return b[0] > b[2] ? [0, 0, 1000, 560] : b; };
  const measure = (): void => {
    const s = host.settings.scale, tw = el.clientWidth, th = el.clientHeight, sm = tw < 480 * s || th < 330 * s; if (sm !== small) { small = sm; cls(el, 'small', sm); tags.clear(); staticKey = ''; } calm = host.settings.calm;
    const nw = sky.clientWidth, nh = sky.clientHeight, d = Math.min(2.5, devicePixelRatio || 1); if (nw === cw && nh === ch && d === dpr && staticKey) return; cw = nw; ch = nh; dpr = d; staticKey = '';
    const m = small ? 8 : 16, [x0, y0, x1, y1] = extent(); k = Math.max(0.05, Math.min((cw - 2 * m) / (x1 - x0), (ch - 2 * m) / (y1 - y0))); ox = (cw - (x0 + x1) * k) / 2; oy = (ch - (y0 + y1) * k) / 2; fs = (small ? 10 : 11) * s;
  };
  const update = (dt: number): void => {
    if (!visible || !el.isConnected) return; measure(); if (cw < 20 || ch < 20) return; const t0 = performance.now(); time += dt; const W0 = w(), now = W0.now;
    let sk = `${cw} ${ch} ${dpr} ${k}`; for (const n of W0.nodes) if (n.known && n.path.t === 'orbit') sk += ` ${n.path.round}${n.path.r}${n.kind[0]}`; if (sk !== staticKey) { still(); staticKey = sk; }
    spots = []; at = new Map(); for (const n of W0.nodes) if (n.known) { const p = sim.place(W0, n.id), q = sim.place(W0, n.id, now + 1), dx = q[0] - p[0], dy = q[1] - p[1], v = Math.hypot(dx, dy), s: Spot = { n, x: px(p[0]), y: py(p[1]), hx: v > 1e-6 ? dx / v : 1, hy: v > 1e-6 ? dy / v : 0, v }; spots.push(s); at.set(n.id, s); }
    const L = W0.link, plan = L ? L.route : W0.plan, id = plan.join(); if (id !== lastPlan) { if (plan.length > lastPlan.split(',').length) grow = 0; lastPlan = id; nextTags = 0; } grow = Math.min(1, grow + dt * 5);
    if (plan.length > 1 && (id !== infoFor || Math.abs(now - infoAt) > 0.2)) { info = sim.route(W0, plan); infoFor = id; infoAt = now; } else if (plan.length < 2) info = null;
    if (info) { const e = 1 - Math.exp(-dt * 11), z = (q: 'trace' | 'speed' | 'delay', v: number): void => { shown[q] = Math.abs(shown[q] - v) < 0.02 ? v : mix(shown[q], v, e); }; if (Number.isFinite(info.traceTime)) z('trace', info.traceTime); z('speed', info.speed / COPY.rate); z('delay', info.delay); } else { shown.trace = 0; shown.delay = 0; }
    if (mouse) hover(find(mouse[0], mouse[1]));
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, cw, ch); chips.length = 0;
    traffic(); courses(); bodies(); sees(); tails(); if (L) { linked(); lastLink = L.route; } else planned(); ghosted(dt); trailed(); hunted();
    const places = contractPlaces(), end = L ? L.route.at(-1) : target();
    for (const s of spots) { const q = s.n.id, inPlan = plan.includes(q), color = s.n.kind === 'interceptor' ? C.warn : q === over || q === end ? C.white : home(s.n.id) ? C.act2 : inPlan && plan.length > 1 ? '#b9d5ff' : s.n.kind === 'relay' ? '#8fb2d8' : '#7893b0'; symbol(s, color, q === over ? 1.2 : 1); if (inPlan && s.n.kind === 'relay') { g.strokeStyle = C.act; g.lineWidth = 1; g.beginPath(); g.arc(s.x, s.y, 8, 0, TAU); g.stroke(); } if (q === end) corners(s.x, s.y, 12, C.act2); else if (places.has(q)) corners(s.x, s.y, 11, '#9fb6cc'); if (q === ui.marked && q !== end) corners(s.x, s.y, 14 + (calm ? 0 : Math.max(0, 5 - (time % 1.6) * 9)), C.white); }
    if ((nextTags -= dt) <= 0) { layTags(); nextTags = 0.2; } drawTags(dt); drawFig(dt);
    if ((dockAt -= dt) <= 0 || grow < 1 || info && Math.abs(shown.trace - info.traceTime) > 0.5) { drawDock(); dockAt = 0.1; }
    cost = mix(cost, performance.now() - t0, 0.05); el.dataset.ms = cost.toFixed(2);
  };
  void document.fonts?.load('11px B612').then(() => { staticKey = ''; });
  /** For tests: where a node stands in this pane, in px of the page. */
  const where = (id: Id): P | null => { const p = at.get(id), b = top.getBoundingClientRect(); return p ? [b.left + p.x, b.top + p.y] : null; };
  Object.assign(el, { where });
  return Object.assign({ where }, { el, title: () => w().link ? `MAP  ${name(w().link!.route.at(-1)!)}` : 'MAP', update, event: (e: Event) => { dockAt = 0; infoAt = -1; if ((e.t === 'link-lost' || e.t === 'hung-up') && lastLink.length > 1) { ghost = { route: [...lastLink], a: 1, color: e.t === 'hung-up' ? C.act2 : e.why === 'traced' ? C.red : C.warn }; lastLink = []; } }, shown: (on: boolean) => { visible = on; if (on) since = performance.now(); if (!on) { mouse = null; hover(null); } } });
};
