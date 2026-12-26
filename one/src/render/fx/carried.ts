import * as THREE from 'three';
import type { FileKind } from '../../sim/types';
import { MARK } from './decals';
import type { Kit } from './kit';
import { CYAN } from './palette';
import { SPARK_SHAPE } from './particles';
import { RIBBON, along } from './ribbons';
import { CLAW_FLIGHT, CLAW_OUT, SCOOP_FLIGHT } from './timing';

interface Flight { file: number; model: THREE.Object3D; kind: FileKind; birth: number; scoop: boolean; from: THREE.Vector3; turn: number }

const here = new THREE.Vector3(), end = new THREE.Vector3(), bend = new THREE.Vector3(), tail = new THREE.Vector3(), last = new THREE.Vector3();
const SIZE = 0.84;
const smooth = (k: number): number => k * k * (3 - 2 * k);

/**
 * Files on their way through the air without your hand on them: hauled home by a claw, or drawn aboard in a cyan swirl
 * because your ship flew past. The hull layer leaves their place empty until they land: see timing.ts.
 */
export class Carried {
  private readonly flights: Flight[] = [];
  private readonly spare: { kind: FileKind; model: THREE.Object3D }[] = [];

  constructor(private readonly kit: Kit, private readonly group: THREE.Group) {}

  add(file: number, kind: FileKind, from: THREE.Vector3, scoop: boolean): void {
    const at = this.spare.findIndex((o) => o.kind === kind);
    // A holder, so the model's own offset survives being tumbled here.
    const model = at < 0 ? new THREE.Group().add(this.kit.hulls.partModel(kind)) : this.spare.splice(at, 1)[0]!.model;
    this.group.add(model);
    this.flights.push({ file, kind, model, scoop, from: from.clone(), birth: this.kit.live, turn: Math.random() * 6.283 });
  }

  frame(): void {
    const { kit } = this;
    for (let i = this.flights.length - 1; i >= 0; i--) {
      const f = this.flights[i]!, k = (kit.live - f.birth) / (f.scoop ? SCOOP_FLIGHT : CLAW_FLIGHT);
      // Its place aboard moves: the ship that takes it may still be flying.
      if (k >= 1 || !kit.partAt(f.file, end)) { this.land(i); continue; }
      if (f.scoop) this.swirl(f, k); else this.haul(f, k);
      f.model.position.copy(here);
    }
  }

  private haul(f: Flight, k: number): void {
    const back = k < CLAW_OUT ? 0 : ((k - CLAW_OUT) / (1 - CLAW_OUT)) ** 2;
    bend.addVectors(f.from, end).multiplyScalar(0.5); bend.y += 0.6;
    along(f.from, bend, end, back, here);
    f.model.scale.setScalar(SIZE);
    f.model.rotation.set(Math.sin(k * 19) * 0.35, f.turn + back * 2, Math.sin(k * 23) * 0.3);
  }

  private swirl(f: Flight, k: number): void {
    const { kit } = this;
    this.spiral(f, k, here);
    f.model.scale.setScalar(SIZE * (1 - 0.15 * Math.sin(k * Math.PI)));
    f.model.rotation.set(k * 5, f.turn + k * 9, 0);
    // Two threads wind round each other behind it.
    for (let strand = 0; strand < 2; strand++) {
      last.copy(here);
      for (let i = 1; i <= 9; i++) {
        const back = k - i * 0.045;
        if (back < 0) break;
        this.spiral(f, back, tail);
        const a = back * 26 + strand * Math.PI;
        tail.x += Math.cos(a) * 0.34; tail.y += Math.sin(a) * 0.34;
        kit.ribbons.line(RIBBON.line, tail, last, 0.17 - i * 0.012, CYAN, 1.1 - i * 0.11, 0, 0, 1, 0, 0.6);
        last.copy(tail);
      }
    }
    kit.decals.add(MARK.glow, here.x, here.y, here.z, 1.7, CYAN, 0.9, false, 0, 0, 0, 0.8);
    kit.sparks.emit(0, 0.5, here.x, here.y, here.z, Math.random() - 0.5, Math.random(), Math.random() - 0.5, CYAN, SPARK_SHAPE.mote, 0.08, 2, 0);
  }

  /** Round and in, higher in the middle. */
  private spiral(f: Flight, k: number, out: THREE.Vector3): void {
    const u = smooth(k), a = f.turn + k * 7, wide = Math.sin(k * Math.PI) * 1.1;
    out.lerpVectors(f.from, end, u);
    out.x += Math.cos(a) * wide; out.z += Math.sin(a) * wide; out.y += Math.sin(k * Math.PI) * 1.5;
  }

  private land(i: number): void {
    const { kit } = this, f = this.flights.splice(i, 1)[0]!;
    this.group.remove(f.model);
    this.spare.push({ kind: f.kind, model: f.model });
    if (f.scoop && kit.partAt(f.file, here)) kit.ring({ style: MARK.star, at: here, from: 1.6, to: 0.6, life: 0.22, color: CYAN, alpha: 1.2, flat: false, pull: 2 });
  }

  clear(): void {
    for (const f of this.flights) { this.group.remove(f.model); this.spare.push({ kind: f.kind, model: f.model }); }
    this.flights.length = 0;
  }
}
