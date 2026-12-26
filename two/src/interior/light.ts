import * as THREE from 'three';
/**
 * Pre-traced light. Fixtures (tubes, beacons, screens, sun patches) are ray-traced once against a height field of the deck into a
 * 4-texel-per-metre map: colour plus mean direction. Each (room, mode) keeps its own contribution so rooms switch, fail and flicker
 * for the price of a small texture upload, with no real light sources.
 */
export const TPT = 6; // texels per tile
export interface Fixture { group: number; pts: THREE.Vector3[]; power: number; radius: number; down: boolean; dir?: THREE.Vector3 }
interface Group { color: THREE.Color; gain: number; x0: number; y0: number; w: number; h: number; d: Float32Array; fixtures: Fixture[] }
export class LightGrid {
  readonly w: number; readonly h: number; readonly height: Float32Array; readonly irr: THREE.DataTexture; readonly dir: THREE.DataTexture;
  private groups: Group[] = []; private sum: Float32Array; private a: Float32Array; private b: Float32Array; private dirty = true; private occl: Float32Array;
  constructor(readonly tw: number, readonly th: number, readonly tile: number) {
    this.w = tw * TPT; this.h = th * TPT; const n = this.w * this.h; this.height = new Float32Array(n); this.sum = new Float32Array(n * 6); this.occl = new Float32Array(n).fill(1);
    const mk = (d: Float32Array) => { const t = new THREE.DataTexture(d, this.w, this.h, THREE.RGBAFormat, THREE.FloatType); t.minFilter = t.magFilter = THREE.LinearFilter; return t; };
    this.a = new Float32Array(n * 4); this.b = new Float32Array(n * 4); this.irr = mk(this.a); this.dir = mk(this.b);
  }
  addGroup(color: THREE.ColorRepresentation, gain = 1): number { this.groups.push({ color: new THREE.Color(color), gain, x0: 0, y0: 0, w: 0, h: 0, d: new Float32Array(0), fixtures: [] }); return this.groups.length - 1; }
  addFixture(f: Fixture): void { this.groups[f.group]!.fixtures.push(f); }
  setGain(g: number, v: number): void { const q = this.groups[g]!; if (Math.abs(q.gain - v) > 0.004) { q.gain = v; this.dirty = true; } }
  /** height splat for occlusion, world metres */
  splat(x: number, z: number, y: number): void { const i = Math.floor(x / this.tile * TPT), j = Math.floor(z / this.tile * TPT); if (i >= 0 && j >= 0 && i < this.w && j < this.h) { const k = j * this.w + i; if (this.height[k]! < y) this.height[k] = y; } }
  fillTile(x: number, y: number, h: number): void { for (let j = 0; j < TPT; j++) for (let i = 0; i < TPT; i++) this.height[(y * TPT + j) * this.w + x * TPT + i] = h; }
  /** contact darkening of the deck from everything standing on it */
  bakeContact(): void {
    const { w, h, height } = this;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const h0 = height[y * w + x]!; let o = 0, n = 0;
      for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) { const r = Math.hypot(dx, dy); if (r > 3.3 || r === 0) continue; const X = x + dx, Y = y + dy, e = (X < 0 || Y < 0 || X >= w || Y >= h ? 2.7 : height[Y * w + X]!) - h0, k = 1 / r; n += k; o += k * Math.max(0, Math.min(1, e / (r * 0.25 + e * 0.6 + 0.01))) * (e > 0.05 ? 1 : 0); }
      this.occl[y * w + x] = 1 - 0.8 * (o / n);
    }
    this.dirty = true;
  }
  bake(): void { for (const g of this.groups) this.bakeGroup(g); }
  /** re-trace the groups with a matching fixture, one group per update() so a moving door never stalls a frame */
  rebake(only: (f: Fixture) => boolean): void { for (const g of this.groups) if (g.fixtures.some(only) && !this.queue.includes(g)) this.queue.push(g); this.queue.sort((a, b) => b.gain - a.gain); }
  private queue: Group[] = [];
  private bakeGroup(g: Group): void {
    const cell = this.tile / TPT, W = this.w, H = this.h;
    {
      if (!g.fixtures.length) return;
      let x0 = W, y0 = H, x1 = 0, y1 = 0;
      for (const f of g.fixtures) for (const p of f.pts) { const r = f.radius / cell; x0 = Math.min(x0, p.x / cell - r); x1 = Math.max(x1, p.x / cell + r); y0 = Math.min(y0, p.z / cell - r); y1 = Math.max(y1, p.z / cell + r); }
      x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0)); x1 = Math.min(W, Math.ceil(x1)); y1 = Math.min(H, Math.ceil(y1));
      g.x0 = x0; g.y0 = y0; g.w = x1 - x0; g.h = y1 - y0; const d = g.d = new Float32Array(g.w * g.h * 4); let total = 0;
      for (const f of g.fixtures) for (const p of f.pts) {
        const lx = p.x / cell, ly = p.z / cell, R = f.radius / cell, pw = f.power / f.pts.length;
        for (let y = Math.max(y0, Math.floor(ly - R)); y < Math.min(y1, ly + R); y++) for (let x = Math.max(x0, Math.floor(lx - R)); x < Math.min(x1, lx + R); x++) {
          const hz = Math.min(this.height[y * W + x]!, 2.0), dx = lx - x - 0.5, dy = ly - y - 0.5, L = Math.hypot(dx, dy); if (L > R) continue;
          const dz = p.y - hz, D = Math.hypot(L * cell, dz) + 0.05; let vis = 1; const n = Math.ceil(L * 1.1);
          for (let k = 1; k < n; k++) { const t = k / n, hh = this.height[(Math.floor(y + 0.5 + dy * t)) * W + Math.floor(x + 0.5 + dx * t)]!, ray = hz + 0.03 + dz * t; if (hh > ray && t < 0.97) { vis -= Math.min(1, (hh - ray) * 5) * 0.7; if (vis <= 0.02) break; } }
          if (vis <= 0.02) continue;
          const fall = (1 - (L / R) ** 4) ** 2, ux = dx * cell / D, uy = dz / D, uz = dy * cell / D; let e = pw * vis * fall / (D * D + 0.35);
          if (f.down) e *= 0.25 + 0.75 * Math.max(0, uy); if (f.dir) e *= Math.max(0.03, -(ux * f.dir.x + uy * f.dir.y + uz * f.dir.z));
          const i = ((y - y0) * g.w + x - x0) * 4; d[i]! += e; d[i + 1]! += e * ux; d[i + 2]! += e * uy; d[i + 3]! += e * uz; total += e;
        }
      }
      // one diffuse bounce: blurred copy added without direction
      const B = 5, src = new Float32Array(g.w * g.h), tmp = new Float32Array(g.w * g.h); for (let i = 0; i < src.length; i++) src[i] = d[i * 4]!;
      for (let pass = 0; pass < 2; pass++) for (const [sx, sy] of [[1, 0], [0, 1]] as const) {
        for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) { const c0 = this.height[(y + y0) * W + x + x0]! >= 2.6; let s = 0, n = 0; for (let k = -B; k <= B; k++) { const X = x + sx * k, Y = y + sy * k; if (X < 0 || Y < 0 || X >= g.w || Y >= g.h) continue; const c = this.height[(Y + y0) * W + X + x0]! >= 2.6; if (c !== c0) continue; s += src[Y * g.w + X]!; n++; } tmp[y * g.w + x] = s / Math.max(n, 1); }
        src.set(tmp);
      }
      for (let i = 0; i < src.length; i++) d[i * 4]! += src[i]! * 0.3;
    }
    this.dirty = true;
  }
  update(): void {
    const q = this.queue.shift(); if (q) this.bakeGroup(q); if (!this.dirty) return; this.dirty = false; const { sum, a, b, w } = this; sum.fill(0);
    for (const g of this.groups) {
      if (g.gain <= 0.001 || !g.d.length) continue; const r = g.color.r * g.gain, gr = g.color.g * g.gain, bl = g.color.b * g.gain, l = 0.3 * r + 0.59 * gr + 0.11 * bl;
      for (let y = 0; y < g.h; y++) for (let x = 0, i = y * g.w * 4, o = ((y + g.y0) * w + g.x0) * 6; x < g.w; x++, i += 4, o += 6) { const e = g.d[i]!; if (e < 1e-5) continue; sum[o]! += e * r; sum[o + 1]! += e * gr; sum[o + 2]! += e * bl; sum[o + 3]! += g.d[i + 1]! * l; sum[o + 4]! += g.d[i + 2]! * l; sum[o + 5]! += g.d[i + 3]! * l; }
    }
    for (let i = 0, n = w * this.h; i < n; i++) { const o = i * 6, q = i * 4, l = 0.3 * sum[o]! + 0.59 * sum[o + 1]! + 0.11 * sum[o + 2]! + 1e-5; a[q] = sum[o]!; a[q + 1] = sum[o + 1]!; a[q + 2] = sum[o + 2]!; a[q + 3] = this.occl[i]!; b[q] = sum[o + 3]! / l; b[q + 1] = sum[o + 4]! / l; b[q + 2] = sum[o + 5]! / l; b[q + 3] = this.height[i]!; }
    this.irr.needsUpdate = this.dir.needsUpdate = true;
  }
  /** luminance at a world point, for AI or UI use */
  sample(x: number, z: number): number { const i = Math.floor(x / this.tile * TPT), j = Math.floor(z / this.tile * TPT), q = (j * this.w + i) * 4; return i < 0 || j < 0 || i >= this.w || j >= this.h ? 0 : 0.3 * this.a[q]! + 0.59 * this.a[q + 1]! + 0.11 * this.a[q + 2]!; }
  dispose(): void { this.irr.dispose(); this.dir.dispose(); }
}
