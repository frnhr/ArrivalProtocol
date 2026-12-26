import * as THREE from 'three';
import { BEAT, HULLS } from '../../sim/files';
import type { Preview } from '../../sim/preview';
import { bodyById, flyPoint, isWhite } from '../../sim/step';
import type { Body, Event, State } from '../../sim/types';
import type { Frame } from '../../game/contracts';
import type { RenderCtx } from '../types';
import { MARK } from './decals';
import { PartShelf, type Kit } from './kit';
import { AMBER, BONE, CYAN, RED, REFUSED, WHITE } from './palette';
import { RIBBON } from './ribbons';

// While you hold something (the hull layer itself reddens every machine that will burn): the hand, and the next few beats of the future drawn thin on the plane. Only what will hit,
// be hit or change is drawn; everything sooner is stronger than everything later.

const from = new THREE.Vector3(), hand = new THREE.Vector3(), a = new THREE.Vector3(), b = new THREE.Vector3(), bend = new THREE.Vector3();
const STREAK = 0.2;

export class Forecast {
  private readonly shelf: PartShelf;
  private readonly swing = new THREE.Vector3();
  private readonly lastHand = new THREE.Vector3();
  private holding = false;

  constructor(private readonly kit: Kit, group: THREE.Group, private readonly ctx: RenderCtx) {
    this.shelf = new PartShelf(kit.hulls, group);
  }

  clear(): void { this.shelf.hide(); this.holding = false; }

  frame(f: Frame): void {
    const s = f.state;
    // The state may already have moved on: a preview is only true for the moment it was made in.
    const p = s.act ? null : f.preview;
    if (f.hand.kind === 'file') this.held(f, f.hand.file, p);
    else { this.shelf.hide(); this.holding = false; }
    if (!p?.ok) return;
    this.landing(s, p);
    this.future(s, p);
  }

  private held(f: Frame, file: number, p: Preview | null): void {
    const { kit } = this, s = f.state;
    const inst = s.bodies.flatMap((o) => o.files).find((o) => o.id === file);
    if (!inst || !kit.partAt(file, from)) { this.shelf.hide(); return; }
    const color = p && !p.ok ? REFUSED : inst.kind === 'update' ? WHITE : CYAN;
    hand.set(f.plane.x, 0, f.plane.z);
    if (!this.holding) { this.lastHand.copy(hand); this.swing.set(0, 0, 0); this.holding = true; }
    // It swings behind the pointer like something heavy on a string.
    b.subVectors(hand, this.lastHand);
    this.lastHand.copy(hand);
    this.swing.addScaledVector(b, 0.35).multiplyScalar(Math.exp(-f.dt * 7));
    this.swing.clampLength(0, 1.2);
    // Lifted along the line to the camera: in front of every hull, yet exactly under the pointer.
    a.copy(hand).lerp(this.ctx.camera.position, 0.16);
    const model = this.shelf.show(inst.kind);
    model.position.copy(a);
    model.scale.setScalar(1.35 * 0.84);
    model.rotation.set(0.35 + this.swing.z * 0.9, f.time * 0.5, -this.swing.x * 0.9);
    bend.addVectors(from, hand).multiplyScalar(0.5); bend.y += 0.8 + from.distanceTo(hand) * 0.12;
    a.copy(hand); a.y = 0.4;
    kit.ribbons.curve(RIBBON.line, from, bend, a, 0.075, color, 0.8, 0, 0, 1, 0, 1);
    kit.ribbons.curve(RIBBON.dots, from, bend, a, 0.13, color, 0.9, 0.7, 0, 1, (kit.live * 2.4) % 0.7, 1);
    kit.decals.add(MARK.clamp, from.x, from.y, from.z, 1.15, color, 0.85, false, 0.05, 0.4 + 0.2 * Math.sin(kit.live * 5), 0, 1.5);
    kit.decals.add(MARK.glow, hand.x, 0.3, hand.z, 3.4, color, 1.7, false, 0, 0, 0, 4);
  }

  /** Where it will land, and on whom. */
  private landing(s: State, p: Preview): void {
    const { kit } = this, act = p.action, breathe = 1 + 0.03 * Math.sin(kit.live * 4);
    const frame = (body: Body | undefined, color: THREE.Color): void => {
      if (!body || !kit.bodyAt(body.id, a)) return;
      kit.decals.add(MARK.brackets, a.x, 0.1, a.z, (HULLS[body.hull].r + 0.95) * breathe, color, 1, true, 0.08, 0, 0, 3);
    };
    if (act.type === 'move') {
      const to = bodyById(s, act.to);
      frame(to, CYAN);
      if (to) {
        kit.slotAt(to, isWhite(to) ? 0 : act.index, a);
        kit.decals.add(MARK.pad, a.x, a.y, a.z, 0.75, CYAN, 0.9, false, 0.05, 0, 0, 2);
      }
    } else if (act.type === 'drop') {
      kit.decals.add(MARK.pad, act.x, 0.05, act.z, 1.1, CYAN, 1, true, 0.055);
    } else if (act.type === 'aim') frame(bodyById(s, act.target), CYAN);
    else if (act.type === 'sleep') frame(bodyById(s, act.body), CYAN);
    else if (act.type === 'rm' && kit.partAt(act.file, a)) {
      kit.decals.add(MARK.crosshair, a.x, a.y, a.z, 0.9, CYAN, 1, false, 0.06, 0, 0, 2);
    } else if (act.type === 'fly') {
      const to = flyPoint(s, act.x, act.z), me = bodyById(s, s.youBody);
      if (!me || !kit.bodyAt(me.id, a)) return;
      a.y = 0.12; b.set(to.x, 0.12, to.z);
      const r = HULLS[me.hull].r;
      kit.ribbons.line(RIBBON.dots, a, b, 0.17, CYAN, 1, 0.62, Math.min(0.9, r / Math.max(r, to.dist)), 1, (kit.live * 1.6) % 0.62);
      kit.decals.add(MARK.ring, to.x, 0.06, to.z, r * 1.08 * breathe, CYAN, 1, true, 0.06);
      kit.decals.add(MARK.dashes, to.x, 0.06, to.z, r * 1.35, CYAN, 0.55, true, 0.04, 14);
      kit.decals.add(MARK.glow, to.x, 0.05, to.z, r * 1.2, CYAN, 0.4, true);
    }
  }

  private future(s: State, p: Preview): void {
    const { kit } = this;
    const soon = (at: number): number => 1 - 0.55 * (at / Math.max(1, p.horizon));
    for (const [id, track] of p.tracks) {
      const body = bodyById(s, id);
      if (id === s.youBody && p.action.type === 'fly') continue;        // its path is the landing marker's
      const color = !body || body.target === s.youBody ? RED : body.freed ? AMBER : id === s.youBody ? CYAN : BONE;
      const strong = color === BONE ? 0.5 : 0.9;
      let phase = 0;
      for (let i = 1; i < track.length; i++) {
        const u = track[i - 1]!, v = track[i]!;
        a.set(u.x, 0.12, u.z); b.set(v.x, 0.12, v.z);
        kit.ribbons.line(RIBBON.dots, a, b, 0.085, color, strong * (1 - (0.5 * i) / track.length), 0.42, 0, 1, -phase);
        phase = (phase + a.distanceTo(b)) % 0.42;
      }
      const end = track[track.length - 1]!, r = body ? HULLS[body.hull].r : HULLS.missile.r;
      if (!p.deaths.has(id)) kit.decals.add(MARK.ring, end.x, 0.1, end.z, r, color, strong * 0.8, true, 0.035);
    }
    for (const { at, event: e } of p.events) {
      if (e.k === 'steal') this.taken(s, p, at, e);
      else if (e.k === 'hop') {
        // You are where your file is: this is the ship you would wake up in.
        const body = bodyById(s, e.to);
        this.place(s, p, e.to, at, a);
        if (body) {
          const r = HULLS[body.hull].r;
          kit.decals.add(MARK.ring, a.x, 0.08, a.z, (r * 1.2) / 0.9, CYAN, 1, true, 0.08);
          kit.decals.add(MARK.glow, a.x, 0.05, a.z, r * 1.5, CYAN, 0.5, true);
        }
      } else if (e.k === 'shot') {
        if (p.events.some((o) => o.at === at && o.event.k === 'steal' && !o.event.scoop && o.event.to === e.from)) continue;    // a claw: see taken()
        const shooter = bodyById(s, e.from);
        const color = e.from === s.youBody ? CYAN : shooter?.freed ? AMBER : RED;
        this.place(s, p, e.from, at, a);
        const span = Math.max(0.1, a.distanceTo(b.set(e.x, a.y, e.z)));
        const target = bodyById(s, e.to), onYou = e.to === s.youBody;
        const skip = Math.min(0.7, (shooter ? HULLS[shooter.hull].r : 0.5) / span);
        // A rail goes through; anything else stops at the skin of what it meets.
        const hits = e.rail ? 1 : Math.max(skip + 0.1, 1 - ((target ? HULLS[target.hull].r : 0) * 0.8) / span);
        kit.ribbons.line(RIBBON.line, a, b, STREAK * (onYou ? 1.1 : 0.75), color, soon(at) * (onYou ? 1.15 : 0.85), 0, skip, hits, 0, 0.4);
        a.lerp(b, hits);
        kit.decals.add(MARK.cross, a.x, 0.6, a.z, 0.42, color, soon(at), false, 0.055, 0, 0, 2.5);
      } else if (e.k === 'boom') {
        kit.decals.add(MARK.dashes, e.x, 0.08, e.z, e.r / 0.9, RED, soon(at), true, 0.065, 26, 0, 0.3);
      } else if (e.k === 'shatter') {
        kit.decals.add(MARK.crosshair, e.x, 0.5, e.z, Math.max(0.95, HULLS[e.hull].r * 0.85), RED, soon(at), false, 0.06, 0, 0, 3);
      } else if (e.k === 'freed') {
        this.place(s, p, e.body, at, a);
        const body = bodyById(s, e.body);
        if (body) kit.decals.add(MARK.ring, a.x, 0.08, a.z, HULLS[body.hull].r * 1.3, AMBER, 0.9, true, 0.075);
      }
    }
  }

  /** A file changes hands without yours on it: a hook reaches for it, or your ship picks it up in passing. */
  private taken(s: State, p: Preview, at: number, e: Extract<Event, { k: 'steal' }>): void {
    const { kit } = this;
    this.place(s, p, e.to, at, a);
    // What you are only about to mount has no place yet; it is taken from where that ship will be.
    if (!kit.partAt(e.file, b)) this.place(s, p, e.from, at, b);
    const thief = bodyById(s, e.to), color = e.scoop ? CYAN : thief?.freed ? AMBER : RED, soon = 1 - 0.4 * (at / Math.max(1, p.horizon));
    a.y = Math.max(a.y, 0.5); b.y = Math.max(b.y, 0.5);
    const span = Math.max(0.1, a.distanceTo(b));
    bend.addVectors(a, b).multiplyScalar(0.5); bend.y += 0.5 + span * 0.08;
    if (e.scoop) {
      kit.ribbons.curve(RIBBON.dots, b, bend, a, 0.09, CYAN, soon, 0.45, 0, 1, (kit.live * 2) % 0.45, 1);
      kit.decals.add(MARK.ring, b.x, b.y, b.z, 1.05 + 0.05 * Math.sin(kit.live * 5), CYAN, 1, false, 0.07, 0, 0, 2.5);
      kit.decals.add(MARK.glow, b.x, b.y, b.z, 1.5, CYAN, 0.7, false, 0, 0, 0, 2);
      return;
    }
    const skip = Math.min(0.6, ((thief ? HULLS[thief.hull].r : 0.5) * 0.9) / span), reach = Math.max(skip + 0.1, 1 - 0.75 / span);
    // Its cable, running home to the thief.
    kit.ribbons.curve(RIBBON.line, a, bend, b, STREAK * 0.8, color, soon, 0, skip, reach, 0, 0.8);
    kit.ribbons.curve(RIBBON.dots, a, bend, b, 0.15, color, soon, 0.7, skip, reach, -((kit.live * 2) % 0.7), 0.9);
    kit.decals.add(MARK.clamp, b.x, b.y, b.z, 1.05, color, 1.2, false, 0.09, 0.35 + 0.25 * Math.sin(kit.live * 5), 0, 2.5);
  }

  /** Where a body will be `at` ticks from now, by its track. */
  private place(s: State, p: Preview, id: number, at: number, out: THREE.Vector3): void {
    const track = p.tracks.get(id);
    if (track) {
      const i = Math.min(track.length - 1, at / (BEAT / 2)), j = Math.floor(i), k = i - j;
      const u = track[j]!, v = track[Math.min(track.length - 1, j + 1)]!;
      out.set(u.x + (v.x - u.x) * k, 0.3, u.z + (v.z - u.z) * k);
      return;
    }
    if (!this.kit.bodyAt(id, out)) { const o = bodyById(s, id); if (o) out.set(o.x, 0, o.z); }
    out.y = 0.3;
  }
}
