import * as THREE from 'three';
import type { Hover } from '../app/types';
import type { FolderRef, State, Tile } from '../sim/types';
import { Grid, TILE } from './grid';
import { LineBatch, lineEnv, type Ink } from './lines';
import type { Units } from './units';

const PALE = 0xc8d0ce, DULL = 0xa34b3a, PLAN = 0x7f97a6, AMBER = 0xb99a62;
const Y = 0.045;

/** Everything drawn on the floor by the desk, after exposure: thin, flat, no glow. */
export class Marks {
  readonly scene = new THREE.Scene();
  readonly env = lineEnv();
  private readonly plan = new LineBatch(this.env, 256);
  private readonly hatch = new LineBatch(this.env, 512);
  private readonly reach = new LineBatch(this.env, 1024);
  private readonly threat = new LineBatch(this.env, 64);
  private readonly live = new LineBatch(this.env, 128);
  private readonly all = [this.plan, this.hatch, this.reach, this.threat, this.live];
  hover: Hover = { who: null, walk: null, over: null, link: null, aim: null, forecast: null };
  selected: string | null = null;
  quiet = 0;
  /** A file on its way, and the thin line it follows. */
  tether: [THREE.Vector3, THREE.Vector3] | null = null;
  private time = 0;
  constructor() { for (const b of this.all) this.scene.add(b.mesh); }

  private bracket(b: LineBatch, t: Tile, ink: Ink, inset = 0.1, arm = 0.2, y = Y): void {
    const x0 = t[0] * TILE + inset, z0 = t[1] * TILE + inset, x1 = (t[0] + 1) * TILE - inset, z1 = (t[1] + 1) * TILE - inset;
    for (const [x, z, sx, sz] of [[x0, z0, 1, 1], [x1, z0, -1, 1], [x1, z1, -1, -1], [x0, z1, 1, -1]] as const) {
      b.line([x, y, z], [x + sx * arm, y, z], ink); b.line([x, y, z], [x, y, z + sz * arm], ink);
    }
  }

  state(s: State, g: Grid): void {
    const known = (x: number, y: number): boolean => g.inside(x, y) && !!s.explored[y * g.w + x];
    this.plan.clear();
    const ink: Ink = { color: PLAN, alpha: 0.6, px: 1.2 };
    for (const [x0, y0, x1, y1] of g.wallRuns((ax, ay, bx, by) => !known(ax, ay) && !known(bx, by))) this.plan.line([x0 * TILE, 0, y0 * TILE], [x1 * TILE, 0, y1 * TILE], ink);
    for (const d of s.deck.doors) {
      if (known(d.a[0], d.a[1]) || known(d.b[0], d.b[1])) continue;
      const p = g.doorPos(d.id)!, along = d.a[0] !== d.b[0], e = TILE / 2;
      for (const k of [-1, 1]) this.plan.line([p.x + (along ? -0.14 : k * e), 0, p.z + (along ? k * e : -0.14)], [p.x + (along ? 0.14 : k * e), 0, p.z + (along ? k * e : 0.14)], ink);
      this.plan.line([p.x - (along ? 0 : e), 0, p.z - (along ? e : 0)], [p.x + (along ? 0 : e), 0, p.z + (along ? e : 0)], { ...ink, alpha: 0.28 });
    }
    this.plan.done();
    this.hatch.clear();
    const could = new Set<number>();
    for (const l of s.lost) for (const i of l.could) could.add(i);
    for (const i of could) {
      const [x, y] = g.tile(i), X = x * TILE, Z = y * TILE;
      for (let k = 0; k < 4; k++) {
        const c = (k + 0.5) * TILE / 2, a = Math.max(0, c - TILE), b = Math.min(TILE, c);
        this.hatch.line([X + a, Y, Z + c - a], [X + b, Y, Z + c - b], { color: DULL, alpha: 0.5, px: 1.2 });
      }
      for (const [dx, dy, x0, z0, x1, z1] of [[1, 0, TILE, 0, TILE, TILE], [-1, 0, 0, 0, 0, TILE], [0, 1, 0, TILE, TILE, TILE], [0, -1, 0, 0, TILE, 0]] as const)
        if (!could.has(g.index([x + dx, y + dy])) || !g.inside(x + dx, y + dy)) this.hatch.line([X + x0, Y, Z + z0], [X + x1, Y, Z + z1], { color: DULL, alpha: 0.65, px: 1.2 });
    }
    for (const l of s.lost) {
      const p = g.pos(l.at, Y);
      this.hatch.line([p.x - 0.16, Y, p.z - 0.16], [p.x + 0.16, Y, p.z + 0.16], { color: DULL, alpha: 0.8, px: 1.4 });
      this.hatch.line([p.x - 0.16, Y, p.z + 0.16], [p.x + 0.16, Y, p.z - 0.16], { color: DULL, alpha: 0.8, px: 1.4 });
    }
    this.hatch.done();
  }

  setHover(h: Hover, g: Grid): void {
    this.hover = h;
    this.reach.clear();
    if (h.walk) {
      for (const t of h.walk.tiles) this.bracket(this.reach, t, { color: PALE, alpha: 0.55, px: 1.2 }, 0.13, 0.17);
      if (h.walk.path?.length) this.reach.poly(h.walk.path.map((t) => g.pos(t, Y)), { color: PALE, alpha: 0.9, px: 1.6 });
    }
    this.reach.done();
    this.threat.clear();
    for (const t of h.forecast?.threats ?? []) {
      if (t.path.length > 1) this.threat.poly(t.path.map((p) => g.pos(p, Y + 0.01)), { color: DULL, alpha: 0.95, px: 1.5, dash: 0.34 });
    }
    this.threat.done();
  }

  private end(ref: FolderRef, from: THREE.Vector3, g: Grid, units: Units): THREE.Vector3 | null {
    if ('unit' in ref) { const v = units.get(ref.unit); return v ? v.actor.chest(new THREE.Vector3()) : null; }
    return 'room' in ref ? g.panel(ref.room, from) : null;
  }

  update(dt: number, g: Grid, units: Units): void {
    this.time += dt;
    const b = this.live.clear(), h = this.hover, sel = units.get(this.selected);
    const at = (p: THREE.Vector3): Tile => [p.x / TILE - 0.5, p.z / TILE - 0.5];
    if (sel) this.bracket(b, at(sel.pos), { color: 0xe6ebe8, alpha: 0.95, px: 1.8 }, 0.16, 0.26);
    for (const v of units.all()) {
      if (v === sel || !v.shown) continue;
      if (v.u.kind === 'crew') this.bracket(b, at(v.pos), { color: PALE, alpha: 0.32, px: 1.2 }, 0.2, 0.18);
      else if (v.u.kind === 'standing') this.bracket(b, at(v.pos), { color: DULL, alpha: v.u.aware ? 0.8 : 0.4, px: 1.2 }, 0.2, 0.18);
    }
    if (h.over?.t === 'tile') this.bracket(b, h.over.at, { color: PALE, alpha: 0.85, px: 1.4 }, 0.08, 0.3);
    if (h.over?.t === 'unit') { const v = units.get(h.over.id); if (v) this.bracket(b, at(v.pos), { color: v.u.kind === 'standing' ? 0xc96a55 : 0xe6ebe8, alpha: 0.95, px: 1.6 }, 0.1, 0.32); }
    if (h.over?.t === 'helm') this.bracket(b, g.deck.helm, { color: AMBER, alpha: 0.9, px: 1.4 }, 0.08, 0.3);
    if (h.over?.t === 'door') {
      const d = g.deck.doors.find((q) => q.id === (h.over as { id: string }).id);
      if (d) { const p = g.doorPos(d.id, Y)!, al = d.a[0] !== d.b[0]; for (const k of [-0.24, 0.24]) b.line([p.x + (al ? k : -0.75), Y, p.z + (al ? -0.75 : k)], [p.x + (al ? k : 0.75), Y, p.z + (al ? 0.75 : k)], { color: PALE, alpha: 0.85, px: 1.4 }); }
    }
    if (h.link) {
      const v = units.get(h.link.from), p = v?.actor.chest(new THREE.Vector3()), q = p && this.end(h.link.to, p, g, units);
      if (p && q) { b.line(p, q, { color: PALE, alpha: 0.75, px: 1 }); for (const [x, y, z] of [[0.09, 0, 0], [0, 0.09, 0], [0, 0, 0.09]] as const) b.line([q.x - x, q.y - y, q.z - z], [q.x + x, q.y + y, q.z + z], { color: PALE, alpha: 0.9, px: 1.2 }); }
    }
    if (h.aim) {
      const p = units.get(h.aim.from)?.actor.chest(new THREE.Vector3()), q = units.get(h.aim.to)?.actor.chest(new THREE.Vector3());
      if (p && q) b.line(p, q, { color: h.aim.odds >= 60 ? PALE : AMBER, alpha: 0.85, px: 1.2, dash: 0.5 }, -this.time * 0.4);
    }
    if (this.tether) b.line(this.tether[0], this.tether[1], { color: PALE, alpha: 0.55, px: 1 });
    b.done();
    for (const k of this.all) k.fade.value = 1 - this.quiet;
    this.threat.fade.value = (1 - this.quiet) * 0.95;
  }
  dispose(): void { for (const b of this.all) b.dispose(); }
}
