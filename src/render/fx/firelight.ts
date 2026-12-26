import type * as THREE from 'three';
import { light } from '../materials';
import { FIRE } from './palette';

interface Fire { birth: number; x: number; z: number; reach: number; strength: number }

const LIFE = 0.9;
const places = light.uFireAt.value as THREE.Vector4[], colors = light.uFireColor.value as THREE.Color[];

/**
 * An explosion throws its light on the ships around it. The machine shader has room for two such fires: a chain of bombs
 * keeps the two youngest, which are also the brightest.
 */
export class Firelight {
  private readonly fires: Fire[] = places.map(() => ({ birth: -Infinity, x: 0, z: 0, reach: 1, strength: 0 }));
  private next = 0;

  add(clock: number, x: number, z: number, r: number, strength: number, delay: number): void {
    const f = this.fires[this.next]!;
    this.next = (this.next + 1) % this.fires.length;
    f.birth = clock + delay; f.x = x; f.z = z; f.reach = r * 4; f.strength = strength;
  }

  frame(clock: number): void {
    for (let i = 0; i < this.fires.length; i++) {
      const f = this.fires[i]!, k = (clock - f.birth) / LIFE, burns = k >= 0 && k < 1;
      places[i]!.set(f.x, 1.2, f.z, burns ? f.reach : 0);
      if (burns) colors[i]!.copy(FIRE).multiplyScalar(f.strength * (1 - k) ** 2);
    }
  }

  clear(): void {
    for (const f of this.fires) f.birth = -Infinity;
    this.frame(0);
  }
}
