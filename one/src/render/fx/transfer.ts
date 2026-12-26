import * as THREE from 'three';
import { BEAT, FILES } from '../../sim/files';
import { bodyById } from '../../sim/step';
import type { Act, Event, FileKind, State } from '../../sim/types';
import { boltPops, sprayAlong, sprayOut, statics } from './bursts';
import { MARK } from './decals';
import { PartShelf, type Kit } from './kit';
import { CYAN, SPARK, WHITE } from './palette';
import { SPARK_SHAPE } from './particles';
import { along, RIBBON } from './ribbons';

// The signature moment: a machine is torn off a hull and rides a beam of light to its new home, bolt by bolt, beat by
// beat, while everybody shoots.

const FLIGHT_SCALE = 1.85;         // a stolen machine is the subject of the shot: a little larger than on a hull
const SNAPPED = new THREE.Color('#6a4a3c');
const here = new THREE.Vector3(), before = new THREE.Vector3(), push = new THREE.Vector3(), loop = new THREE.Vector3();

const sneak = (t: number): number => 0.5 - Math.cos(Math.PI * t) / 2;
const dash = (t: number): number => (t < 0.5 ? 8 * t ** 4 : 1 - (-2 * t + 2) ** 4 / 2);

export class Transfer {
  private kind: FileKind | null = null;
  private file = 0;
  private lifted = false;
  private transit = 1;             // ticks in the beam, without the digging
  private bolts = 0;
  private shed = 0;                // units flown since the last trail particle
  private readonly from = new THREE.Vector3();
  private readonly to = new THREE.Vector3();
  private readonly bend = new THREE.Vector3();
  private readonly shelf: PartShelf;

  constructor(private readonly kit: Kit, group: THREE.Group) {
    this.shelf = new PartShelf(kit.hulls, group);
  }

  dig(e: Extract<Event, { k: 'dig' }>, s: State): void {
    const kind = s.bodies.find((b) => b.id === e.body)?.files.find((f) => f.id === e.file)?.kind;
    if (!s.act || !kind) return;
    this.begin(e.file, kind, s.act.left);
    this.bolts = Math.ceil(s.act.dig / BEAT);
  }

  lift(e: Extract<Event, { k: 'lift' }>, s: State): void {
    // A file at your fingertips (or on top) skips the dig, so its whole action is transit.
    if (this.kind === null || this.file !== e.file) this.begin(e.file, e.kind, s.act?.total ?? BEAT);
    const kit = this.kit;
    this.lifted = true;
    kit.partAt(e.file, this.from) ?? kit.bodyAt(e.from, this.from);
    if (s.act) this.aimAt(s.act, s);
    push.subVectors(this.to, this.from).setY(1.2).normalize();
    sprayOut(kit, this.from, 26, SPARK, 9, 0.065, 0.8);
    sprayAlong(kit, this.from, push, 16, this.color(), 9, 0.06, 0.6, 0.45);
    kit.ring({ style: MARK.star, at: this.from, from: 2.1, to: 0.6, life: 0.2, color: this.color(), alpha: 1.6, flat: false, pull: 2 });
    for (let i = 0; i < 2; i++) {
      const end = here.copy(this.from).addScaledVector(push, 1.2 + i * 0.7);
      end.x += i - 0.5; end.y += 0.6;
      kit.streak('whip', this.from, end, 0.9 + i * 0.3, SNAPPED, 0.07, 0.4);
    }
    if (e.kind === 'update') statics(kit, this.from, 40, 1, 1);
    kit.ctx.shake(0.14);
  }

  /** The file has landed, floated free or been refused. */
  end(): void {
    this.kind = null;
    this.shelf.hide();
  }

  private begin(file: number, kind: FileKind, transit: number): void {
    this.end();
    this.file = file;
    this.kind = kind;
    this.lifted = false;
    this.transit = Math.max(1, transit);
    this.shed = 0;
  }

  private color(): THREE.Color { return this.kind === 'update' ? WHITE : CYAN; }

  private aimAt(act: Act, s: State): void {
    const a = act.action, kit = this.kit;
    if (a.type === 'drop') this.to.set(a.x, 0.3, a.z);
    else if (a.type === 'move') { const b = bodyById(s, a.to); if (b) kit.slotAt(b, a.index, this.to); }
    else if (a.type === 'rm') kit.partAt(a.file, this.to);
    else if (a.type === 'sleep') kit.bodyAt(a.body, this.to);
    const span = this.from.distanceTo(this.to);
    this.bend.addVectors(this.from, this.to).multiplyScalar(0.5);
    this.bend.y += 1.6 + span * 0.32;
  }

  frame(s: State, alpha: number): void {
    const act = s.act, kit = this.kit;
    if (!act || this.kind === null) {
      // rm.exe and sleep.exe are spent in the act: nothing lands, so the action simply runs out.
      if (this.kind !== null) this.end();
      return;
    }
    if (!this.lifted) { this.strain(act, s, alpha); return; }
    this.aimAt(act, s);
    const t = Math.min(1, Math.max(0, 1 - (act.left - alpha) / this.transit));
    const you = this.kind === 'you';
    const k = you ? dash(t) : sneak(t);
    along(this.from, this.bend, this.to, k, here);
    along(this.from, this.bend, this.to, Math.max(0, k - 0.03), before);
    const color = this.color();
    const swell = Math.min(1, t * 8) * (1 + 0.08 * Math.sin(kit.live * 21));
    kit.ribbons.curve(RIBBON.beam, this.from, this.bend, this.to, (you ? 0.42 : 0.62) * swell, color, 1, k);
    this.strands(color, k);
    const cling = 0.5 + 0.5 * Math.sin(kit.live * 9);
    kit.decals.add(MARK.ring, this.to.x, 0.06, this.to.z, 1.1 + (1 - t) * 1.6, color, 0.35 + t * 0.5, true, 0.05);
    if (you) this.comet(k, color);
    else {
      const model = this.shelf.show(this.kind);
      model.position.copy(here);
      const grow = Math.min(1, 0.75 + t * 3) * (1 - 0.25 * Math.max(0, t - 0.85) / 0.15);
      model.scale.setScalar(FLIGHT_SCALE * grow);
      const tumble = k * Math.PI * (1 + FILES[this.kind].size * 0.6);
      model.rotation.set(tumble * 0.7, tumble, tumble * 0.35);
      // Light behind it: dark machines must stand out as a shape.
      kit.decals.add(MARK.glow, here.x, here.y, here.z, 3.1, color, 1.5 + cling * 0.3, false, 0, 0, 0, -1.5);
      kit.decals.add(MARK.clamp, here.x, here.y, here.z, 1.7, color, 0.9, false, 0.055, 0.5 + cling * 0.3, kit.live * 1.1, 1);
    }
    this.trail(color, you);
  }

  /** Two thin threads wound around the beam. */
  private strands(color: THREE.Color, k: number): void {
    const { kit } = this;
    for (let i = 0; i < 2; i++) {
      const swing = Math.sin(kit.live * 3.1 + i * Math.PI) * 0.9;
      loop.copy(this.bend); loop.y += swing; loop.z += Math.cos(kit.live * 2.3 + i * Math.PI) * 0.9;
      kit.ribbons.curve(RIBBON.line, this.from, loop, this.to, 0.07, color, 0.55, 0, 0, Math.min(1, k + 0.25));
    }
  }

  private comet(k: number, color: THREE.Color): void {
    const { kit } = this;
    kit.ribbons.curve(RIBBON.tracer, this.from, this.bend, this.to, 0.95, color, 1.8, 0, Math.max(0, k - 0.42), Math.max(0.002, k));
    kit.ribbons.curve(RIBBON.tracer, this.from, this.bend, this.to, 0.4, WHITE, 1.6, 0, Math.max(0, k - 0.22), Math.max(0.002, k), 0, 0.1);
    kit.decals.add(MARK.star, here.x, here.y, here.z, 2.3 + 0.3 * Math.sin(kit.live * 30), color, 1.5, false, 0, 0, kit.live * 2, 0.6);
    kit.decals.add(MARK.glow, here.x, here.y, here.z, 3.4, color, 0.8, false);
  }

  private trail(color: THREE.Color, you: boolean): void {
    const { kit } = this;
    this.shed += here.distanceTo(before) + kit.step * 4;
    const gap = you ? 0.16 : 0.4;
    while (this.shed > gap) {
      this.shed -= gap;
      const j = you ? 1.8 : 1;
      kit.sparks.emit(0, 0.5 + Math.random() * 0.7, here.x, here.y, here.z, (Math.random() - 0.5) * j, (Math.random() - 0.2) * j, (Math.random() - 0.5) * j,
        color, this.kind === 'update' ? SPARK_SHAPE.square : SPARK_SHAPE.mote, this.kind === 'update' ? 0.08 : 0.1, 1.5, 0.4);
    }
  }

  /** The machine is still bolted on, and still working. The beam has it by the throat. */
  private strain(act: Act, s: State, alpha: number): void {
    const { kit } = this;
    if (!kit.partAt(this.file, this.from)) return;
    this.aimAt(act, s);
    const bolts = Math.ceil(act.dig / BEAT);
    if (bolts < this.bolts) { boltPops(kit, this.from); kit.ctx.shake(0.07); }
    this.bolts = bolts;
    const left = Math.max(0, act.dig - alpha);
    const beat = 1 - (left % BEAT) / BEAT;            // 0 when a bolt has just gone, 1 when the next is about to
    const jitter = kit.ctx.reducedMotion ? 0 : 0.05 + beat * 0.08;
    here.copy(this.from);
    here.x += (Math.random() - 0.5) * jitter; here.z += (Math.random() - 0.5) * jitter;
    const color = this.color();
    kit.ribbons.curve(RIBBON.beam, here, this.bend, this.to, 0.2 + beat * 0.22, color, 0.5 + beat * 0.3, 0);
    kit.decals.add(MARK.clamp, here.x, here.y, here.z, 1.55 - beat * 0.3, color, 1, false, 0.07, beat, 0, 1.5);
    kit.decals.add(MARK.glow, here.x, here.y, here.z, 1.6, color, 0.35 + beat * 0.5, false, 0, 0, 0, 1);
    // One pip for every bolt still holding.
    for (let i = 0; i < bolts; i++) {
      const a = -Math.PI / 2 + (i - (bolts - 1) / 2) * 0.42;
      kit.decals.add(MARK.dot, here.x + Math.cos(a) * 1.5, here.y, here.z + Math.sin(a) * 1.5, 0.12, i === bolts - 1 && beat > 0.6 ? WHITE : SPARK, 1, false, 0, 0, 0, 2);
    }
    if (Math.random() < kit.step * 26 * (0.4 + beat)) sprayOut(kit, here, 2, SPARK, 4, 0.045, 0.4, SPARK_SHAPE.streak, 0, 4);
  }
}
