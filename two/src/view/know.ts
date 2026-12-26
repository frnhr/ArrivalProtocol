import * as THREE from 'three';
import type { State } from '../sim/types';
import { Grid, TILE, hasFile, roomAir } from './grid';

const SUB = 4;
export const MAX_SPILL = 8;

/**
 * What the desk knows, as a small picture of the deck: R visible, G explored, B room light, A air.
 * Every material of the deck samples it, so a room out of sight turns into a grey still without touching the art.
 */
export class Know {
  readonly uniforms = {
    kMask: { value: null as unknown as THREE.DataTexture },
    kSize: { value: new THREE.Vector2(1, 1) },
    kLampPos: { value: Array.from({ length: MAX_SPILL }, () => new THREE.Vector4(0, -99, 0, 0)) },
    kSpill: { value: 1 },
    kGrey: { value: 1 },
    /** Plain room light, for a level without its own. */
    kRoom: { value: 1 },
  };
  private data = new Uint8Array(4);
  private cur = new Float32Array(4);
  private want = new Float32Array(4);
  private solid: Uint8Array = new Uint8Array(1);
  private grid: Grid | null = null;
  private dirty = true;

  constructor() { this.make(1, 1); }

  private make(w: number, h: number): void {
    this.uniforms.kMask.value?.dispose();
    this.data = new Uint8Array(w * h * SUB * SUB * 4);
    const t = new THREE.DataTexture(this.data, w * SUB, h * SUB, THREE.RGBAFormat);
    t.minFilter = t.magFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    this.uniforms.kMask.value = t;
    this.uniforms.kSize.value.set(w * TILE, h * TILE);
  }

  load(grid: Grid): void {
    this.grid = grid;
    this.make(grid.w, grid.h);
    const n = grid.w * grid.h;
    this.cur = new Float32Array(n * 4);
    this.want = new Float32Array(n * 4);
    this.solid = new Uint8Array(n * 4);
    this.dirty = true;
  }

  /** `also` keeps tiles seen during a playback until it ends. */
  set(s: State, snap: boolean, also?: boolean[]): void {
    const g = this.grid;
    if (!g) return;
    for (let i = 0; i < g.w * g.h; i++) {
      const t = g.tile(i), room = g.roomId(t), r = room ? s.rooms.find((q) => q.id === room) : undefined;
      this.want[i * 4] = s.visible[i] || also?.[i] ? 1 : 0;
      this.want[i * 4 + 1] = s.explored[i] || s.visible[i] || also?.[i] ? 1 : 0;
      this.want[i * 4 + 2] = r && hasFile(r, 'light') ? 1 : 0;
      this.want[i * 4 + 3] = roomAir(s, room) ? 1 : 0;
      for (let k = 0; k < 4; k++) {
        const nx = t[0] + [1, 0, -1, 0][k]!, ny = t[1] + [0, 1, 0, -1][k]!;
        const door = g.doorBetween(t[0], t[1], nx, ny);
        const open = door ? (s.doors.find((d) => d.id === door)?.open ?? false) : !g.wallBetween(t[0], t[1], nx, ny);
        this.solid[i * 4 + k] = open ? 0 : 1;
      }
    }
    if (snap) this.cur.set(this.want);
    this.dirty = true;
  }

  update(dt: number): void {
    let moved = this.dirty;
    const k = 1 - Math.exp(-dt * 7);
    for (let i = 0; i < this.cur.length; i++) {
      const d = this.want[i]! - this.cur[i]!;
      if (d === 0) continue;
      moved = true;
      this.cur[i] = Math.abs(d) < 0.01 ? this.want[i]! : this.cur[i]! + d * k;
    }
    if (moved) this.paint();
  }

  private paint(): void {
    const g = this.grid;
    if (!g) return;
    this.dirty = false;
    const W = g.w * SUB;
    for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
      const i = y * g.w + x;
      for (let v = 0; v < SUB; v++) for (let u = 0; u < SUB; u++) {
        // Soft between open tiles, hard at walls and closed doors.
        const fx = (u + 0.5) / SUB - 0.5, fy = (v + 0.5) / SUB - 0.5;
        const sx = fx > 0 ? 0 : 2, sy = fy > 0 ? 1 : 3;
        const ax = this.solid[i * 4 + sx] ? 0 : Math.abs(fx), ay = this.solid[i * 4 + sy] ? 0 : Math.abs(fy);
        const ix = ax ? i + (sx === 0 ? 1 : -1) : i, iy = ay ? i + (sy === 1 ? g.w : -g.w) : i;
        const o = ((y * SUB + v) * W + x * SUB + u) * 4;
        for (let c = 0; c < 4; c++) {
          const own = this.cur[i * 4 + c]!;
          const val = own + (this.cur[ix * 4 + c]! - own) * ax + (this.cur[iy * 4 + c]! - own) * ay;
          this.data[o + c] = Math.max(0, Math.min(255, val * 255));
        }
      }
    }
    this.uniforms.kMask.value.needsUpdate = true;
  }

  visible(i: number): boolean { return this.want[i * 4] === 1; }

  /** Makes a lit material obey the mask. `whole`: judge the object by where it stands, not each point of it (suits). */
  patch(m: THREE.Material, whole = false): void {
    if (m.userData.know || m instanceof THREE.ShaderMaterial) return;
    m.userData.know = true;
    const before = m.onBeforeCompile, key = m.customProgramCacheKey;
    m.customProgramCacheKey = () => `${key.call(m)}|know${whole ? 1 : 0}`;
    m.onBeforeCompile = (sh, r) => {
      before.call(m, sh, r);
      Object.assign(sh.uniforms, this.uniforms);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 kPos; varying vec3 kAt;')
        .replace('#include <project_vertex>', `#include <project_vertex>
          { vec4 kw = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            kw = instanceMatrix * kw;
          #endif
          #ifdef USE_BATCHING
            kw = batchingMatrix * kw;
          #endif
          kPos = (modelMatrix * kw).xyz; kAt = ${whole ? '(modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz' : 'kPos'}; }`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec3 kPos; varying vec3 kAt;
          uniform sampler2D kMask; uniform vec2 kSize; uniform vec4 kLampPos[${MAX_SPILL}]; uniform float kSpill; uniform float kGrey; uniform float kRoom;`)
        .replace('#include <opaque_fragment>', `#include <opaque_fragment>
          {
            vec3 kn = normalize(cross(dFdx(kPos), dFdy(kPos)));
            vec4 k = texture2D(kMask, (kAt.xz + ${whole ? 'vec2(0.0)' : 'kn.xz * 0.28'}) / kSize);
            float grey = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
            float form = 0.35 + 0.45 * max(kn.y, 0.0) + 0.2 * abs(kn.x);
            vec3 still = vec3(0.82, 0.93, 1.0) * grey * form * kGrey;
            vec3 spill = vec3(0.0);
            for (int i = 0; i < ${MAX_SPILL}; i++) {
              vec4 l = kLampPos[i];
              if (l.w <= 0.0) continue;
              vec3 d = l.xyz - kPos; float q = dot(d, d);
              float a = max(0.0, 1.0 - q / 72.0);
              spill += (0.3 + 0.7 * max(dot(kn, d) * inversesqrt(q + 0.01), 0.0)) * a * a / (1.0 + q * 0.35) * l.w;
            }
            vec3 lit = gl_FragColor.rgb + diffuseColor.rgb * spill * vec3(1.0, 0.965, 0.9) * kSpill + diffuseColor.rgb * k.b * kRoom * (0.12 + 0.3 * max(kn.y, 0.0) + 0.1 * abs(kn.z)) + still * ${whole ? '0.05' : '0.016'};
            gl_FragColor.rgb = mix((still * 0.13 + gl_FragColor.rgb * (1.0 - kRoom) * 0.8) * k.g, lit, k.r);
          }`);
    };
    m.needsUpdate = true;
  }

  patchAll(root: THREE.Object3D, whole = false): void {
    root.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      if (!m) return;
      for (const q of Array.isArray(m) ? m : [m]) this.patch(q, whole);
    });
  }

  dispose(): void { this.uniforms.kMask.value.dispose(); }
}
