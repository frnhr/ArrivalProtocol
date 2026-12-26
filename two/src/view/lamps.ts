import * as THREE from 'three';
import { MAX_SPILL, type Know } from './know';

export interface LampPose { id: string; pos: THREE.Vector3; dir: THREE.Vector3; power: number; air: number; own: boolean }

/** A fixed pool of spots, so that no shader is rebuilt when a lamp goes on. The nearest `shadows` cast shadows. */
export class Lamps {
  readonly group = new THREE.Group();
  readonly spots: THREE.SpotLight[] = [];
  readonly live: LampPose[] = [];
  private readonly who: (string | null)[] = [];
  constructor(private shadows: number, cheap: number, size: number, cookie: THREE.Texture | null) {
    for (let i = 0; i < shadows + cheap; i++) {
      const l = new THREE.SpotLight(0xfff1dc, 0, 15, 0.52, 0.75, 1.2);
      l.castShadow = i < shadows;
      if (l.castShadow) {
        l.shadow.mapSize.set(size, size);
        l.shadow.camera.near = 0.16;
        l.shadow.camera.far = 15;
        l.shadow.bias = -0.0004;
        l.shadow.normalBias = 0.02;
        l.shadow.radius = 2.5;
        l.shadow.autoUpdate = false;
        // An unused lamp still needs a real (empty) shadow picture bound.
        l.shadow.needsUpdate = true;
        if (cookie) l.map = cookie;
      }
      this.group.add(l, l.target);
      this.spots.push(l);
      this.who.push(null);
    }
  }

  /** `stir`: something moved, so shadows have to be drawn again. */
  update(all: LampPose[], look: THREE.Vector3, stir: boolean, know: Know): void {
    const near = [...all].sort((a, b) => a.pos.distanceToSquared(look) - (a.own ? 30 : 0) - b.pos.distanceToSquared(look) + (b.own ? 30 : 0)).slice(0, this.spots.length);
    this.live.length = 0;
    this.live.push(...near);
    const strong = new Set(near.slice(0, this.shadows).map((n) => n.id)), ids = new Set(near.map((n) => n.id));
    for (let i = 0; i < this.spots.length; i++) {
      const w = this.who[i], shadow = i < this.shadows;
      if (w && (!ids.has(w) || strong.has(w) !== shadow)) this.who[i] = null;
    }
    for (const n of near) {
      if (this.who.includes(n.id)) continue;
      const shadow = strong.has(n.id);
      const i = this.who.findIndex((w, k) => !w && (k < this.shadows) === shadow);
      const j = i >= 0 ? i : this.who.indexOf(null);
      if (j >= 0) this.who[j] = n.id;
    }
    this.spots.forEach((l, i) => {
      const n = near.find((q) => q.id === this.who[i]);
      if (!n) { l.intensity = 0; return; }
      const moved = l.position.distanceToSquared(n.pos) > 1e-6 || l.target.position.distanceToSquared(TMP.copy(n.pos).addScaledVector(n.dir, 4)) > 1e-5;
      l.position.copy(n.pos);
      l.target.position.copy(TMP);
      l.intensity = 21 * n.power;
      if (l.castShadow && (moved || stir)) l.shadow.needsUpdate = true;
    });
    const p = know.uniforms.kLampPos.value;
    for (let i = 0; i < MAX_SPILL; i++) {
      const n = near[i];
      if (n) p[i]!.set(n.pos.x + n.dir.x * 0.5, n.pos.y + 0.1, n.pos.z + n.dir.z * 0.5, n.power * 0.16);
      else p[i]!.set(0, -99, 0, 0);
    }
  }
  dispose(): void { for (const l of this.spots) l.dispose(); }
}
const TMP = new THREE.Vector3();
