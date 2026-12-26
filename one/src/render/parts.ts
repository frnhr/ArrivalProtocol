import * as THREE from 'three';
import type { FileKind } from '../sim/types';
import { ANIM, FACTION, INK, Kit, Pool, ROLE, flameGeometry, flameMaterial, machineMaterial, type P2, type Work } from './materials';

// The files as machines. Each is about 1 unit long (x), 1.5 wide (z) and stands on y = 0, its business end toward +x.
// From the fixed camera a machine is some 30 pixels, so every one is a single bold idea with a little detail on it.

const TAU = Math.PI * 2;
type Recipe = (k: Kit) => Kit;

const circle = (r: number, n: number, y = 0): [number, number, number][] =>
  Array.from({ length: n }, (_, i) => [Math.cos((i / n) * TAU) * r, y, Math.sin((i / n) * TAU) * r]);

/** A row of timer pips across the back of a machine, one per beat. */
function gauge(k: Kit, beats: number, x: number, y: number, tilt = 0): Kit {
  for (let i = 0; i < beats; i++) {
    k.coat(INK.white, ROLE.gauge, (i + 0.5) / beats).at(x, y, (i - (beats - 1) / 2) * 0.17, 0, 0, tilt).box(0.09, 0.05, 0.11, 0);
  }
  return k;
}

function cog(teeth: number, r: number, depth: number): P2[] {
  const out: P2[] = [];
  for (let i = 0; i < teeth; i++) {
    const a = (i / teeth) * TAU, w = TAU / teeth;
    for (const [f, rr] of [[0, r - depth], [0.18, r], [0.5, r], [0.68, r - depth]] as P2[]) out.push([Math.cos(a + f * w) * rr, Math.sin(a + f * w) * rr]);
  }
  return out;
}

const RECIPES: Record<FileKind, Recipe> = {
  // Two eyes in a glass ball, in a padded seat with a brass collar. The hero.
  you: (k) => {
    k.coat(INK.coal).at(0, 0, 0).drum(0.62, 0.16, 18);
    k.coat(INK.bone).at(0, 0.14, 0).lathe([[0.6, 0], [0.66, 0.06], [0.64, 0.16], [0.5, 0.2]], 18);
    k.coat(INK.cyan, ROLE.tint).at(0, 0.24, 0).ring(0.635, 0.035, 24, 6);
    k.coat(INK.cyan, ROLE.core).at(0, 0.70, 0).ball(0.60, 28);
    k.coat(INK.bone);
    for (const s of [1, -1]) k.at(0, 0.66, s * 0.62, s * Math.PI / 2, 0, 0).drum(0.18, 0.1, 14);      // ear pads
    k.coat(INK.graphite).at(-0.42, 0.5, 0, 0, 0, 0.5).box(0.12, 0.7, 0.3);
    k.moving(ANIM.pulse, -0.34, 1.52, 0).coat(INK.cyan, ROLE.glow).at(-0.34, 1.52, 0).ball(0.10, 10);
    return k.moving(ANIM.none).coat(INK.bone).at(0, 0, 0).pipe([[-0.46, 0.75, 0], [-0.40, 1.2, 0], [-0.34, 1.46, 0]], 0.035, 6);
  },

  // A sterile cube on a black cradle, with an installer's ring turning round it for ever.
  update: (k) => {
    k.coat(INK.coal).at(0, 0, 0).drum(0.66, 0.12, 20);
    k.coat(INK.rubber).at(0, 0.1, 0).lathe([[0.5, 0], [0.38, 0.12], [0.34, 0.2], [0, 0.2]], 20);
    k.coat(INK.white).at(0, 0.70, 0).box(0.80, 0.80, 0.80, 0.10);
    k.coat(INK.rubber).at(0, 0.70, 0).box(0.82, 0.10, 0.82, 0.02);
    k.coat(INK.white, ROLE.glow).at(0, 0.70, 0).box(0.83, 0.03, 0.83, 0);
    // A download arrow on its lid.
    k.coat(INK.coal).at(-0.12, 1.11, 0).box(0.26, 0.02, 0.13, 0).at(0.1, 1.11, 0, -Math.PI / 2, 0, 0).slab([[-0.12, -0.2], [0.14, 0], [-0.12, 0.2]], 0.02);
    k.moving(ANIM.spinY, 0, 0, 0);
    k.coat(INK.white, ROLE.glow).at(0, 0.34, 0).ring(0.74, 0.085, 22, 7, TAU * 0.66);
    return k.moving(ANIM.none).coat(INK.graphite).at(0, 0.34, 0).ring(0.74, 0.05, 24, 6);
  },

  // One rib of an armadillo: an arched, bolted scale whose front lip rides over the next one.
  plate: (k) => {
    const arch: P2[] = [[-0.86, 0.02], [-0.72, 0.42], [-0.40, 0.70], [0.40, 0.70], [0.72, 0.42], [0.86, 0.02]];
    const lay = (x0: number, x1: number, grow0: number, grow1: number, thick: number): void => {
      for (let i = 0; i < 5; i++) {
        const [a, b] = [arch[i]!, arch[i + 1]!];
        const mz = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const lean = Math.atan2(b[1] - a[1], b[0] - a[0]);
        const lift = (grow0 + grow1) / 2;
        k.at((x0 + x1) / 2, my + Math.cos(lean) * lift, mz - Math.sin(lean) * lift, -lean, 0, Math.atan2(grow1 - grow0, x1 - x0)).box(x1 - x0, thick, len * (1 + lift * 0.9), 0.035);
      }
    };
    k.coat(INK.coal); lay(-0.5, 0.1, -0.08, -0.06, 0.08);
    k.coat(INK.rust, ROLE.plain); lay(-0.42, 0.46, 0.0, 0.13, 0.13);
    k.coat(INK.bone); lay(0.33, 0.52, 0.14, 0.16, 0.13);
    k.coat(INK.steel);
    for (const [z, y] of [[-0.24, 0.80], [0.24, 0.80], [-0.60, 0.65], [0.60, 0.65]] as P2[]) {
      const lean = Math.abs(z) > 0.4 ? -Math.sign(z) * -0.72 : 0;
      k.at(-0.18, y - 0.03, z, lean, 0, 0).drum(0.075, 0.07, 6, 0.065, 0.02);
    }
    return k;
  },

  // Two bells straddling the spine, so their flames clear whatever stands behind.
  engine: (k) => {
    k.coat(INK.graphite).at(0, 0.24, 0).box(0.8, 0.48, 0.7, 0.1);
    k.coat(INK.rust).at(0.05, 0.52, 0).box(0.5, 0.14, 0.5, 0.05);
    for (const s of [1, -1]) {
      k.coat(INK.steel).at(0.42, 0.40, s * 0.62, 0, 0, Math.PI / 2).lathe([[0, 0], [0.16, 0.0], [0.25, 0.14], [0.25, 0.42], [0.17, 0.52]], 14);
      k.coat(INK.bone).at(0.12, 0.40, s * 0.62, 0, 0, Math.PI / 2).lathe([[0.262, 0], [0.262, 0.1]], 14);
      k.coat(INK.coal).at(-0.08, 0.40, s * 0.62, 0, 0, Math.PI / 2).lathe([[0.15, 0], [0.18, 0.12], [0.30, 0.46]], 14);
      k.coat(INK.graphite).at(-0.08, 0.40, s * 0.62, 0, 0, Math.PI / 2).lathe([[0.27, 0.46], [0.13, 0.10], [0, 0.08]], 14);
      k.coat(INK.steel).at(-0.52, 0.40, s * 0.62, 0, 0, Math.PI / 2).ring(0.29, 0.03, 14, 6);
      k.coat(INK.bronze).at(0, 0, 0).pipe([[0.1, 0.58, s * 0.2], [0.16, 0.78, s * 0.36], [0.16, 0.66, s * 0.62]], 0.045, 6);
    }
    return k;
  },

  // A fat single barrel on a turntable.
  gun: (k) => {
    k.coat(INK.coal).at(0, 0, 0).drum(0.56, 0.14, 16);
    k.coat(INK.graphite).at(0, 0.12, 0).drum(0.34, 0.3, 14);
    k.coat(INK.graphite).at(0, 0.38, 0).drum(0.40, 0.18, 16, 0.36);
    k.coat(INK.slate).at(-0.1, 0.78, 0).slab([[-0.42, -0.24], [0.34, -0.24], [0.46, 0.0], [0.24, 0.24], [-0.3, 0.24], [-0.42, 0.08]], 0.78);
    k.coat(INK.bone);
    for (const s of [1, -1]) k.at(-0.12, 0.8, s * 0.43).slab([[-0.3, -0.18], [0.24, -0.18], [0.36, 0.02], [0.16, 0.18], [-0.3, 0.18]], 0.09);
    gauge(k, 4, -0.36, 1.04);
    k.moving(ANIM.recoil);
    k.coat(INK.steel).at(0.1, 0.82, 0, 0, 0, -Math.PI / 2 + 0.05).drum(0.17, 0.42, 12);
    k.coat(INK.graphite).at(0.4, 0.835, 0, 0, 0, -Math.PI / 2 + 0.05).drum(0.12, 0.64, 12);
    k.coat(INK.steel).at(0.9, 0.86, 0, 0, 0, -Math.PI / 2 + 0.05).lathe([[0, 0], [0.18, 0], [0.18, 0.24], [0.10, 0.25]], 12);
    k.coat(INK.white, ROLE.charge).at(1.15, 0.873, 0, 0, 0, -Math.PI / 2 + 0.05).lathe([[0.1, 0], [0, 0.03]], 12);
    for (const x of [0.5, 0.64, 0.78]) k.at(x, 0.84 + (x - 0.4) * 0.05, 0, 0, 0, -Math.PI / 2 + 0.05).lathe([[0.135, 0], [0.135, 0.07]], 12);
    return k.moving(ANIM.none);
  },

  // Two long rails with the shot glowing between them.
  rail: (k) => {
    k.coat(INK.coal).at(-0.15, 0.15, 0).box(0.9, 0.3, 0.9, 0.07);
    k.coat(INK.graphite).at(-0.3, 0.42, 0).box(0.4, 0.3, 0.5, 0.05);
    k.coat(INK.slate).at(-0.36, 0.73, 0).box(0.42, 0.42, 0.92, 0.09);
    gauge(k, 6, -0.4, 0.97);
    k.moving(ANIM.recoil);
    for (const s of [1, -1]) {
      k.coat(INK.bone).at(0.42, 0.8, s * 0.22).box(1.5, 0.2, 0.13, 0.04);
      k.coat(INK.graphite);
      for (const x of [0.05, 0.4, 0.75]) k.at(x, 0.78, s * 0.25).box(0.13, 0.36, 0.2, 0.03);
      k.coat(INK.steel).at(1.14, 0.8, s * 0.2, 0, s * 0.2, 0).box(0.26, 0.15, 0.1, 0.03);
    }
    k.coat(INK.white, ROLE.charge).at(0.42, 0.78, 0).box(1.4, 0.10, 0.18, 0.03);
    return k.moving(ANIM.none);
  },

  // A tilted rack of two fat tubes; the next missile rises in them as it is built.
  launcher: (k) => {
    const tilt = 0.30;
    k.coat(INK.coal).at(0, 0.13, 0).box(0.9, 0.26, 1.1, 0.06);
    k.coat(INK.graphite).at(-0.18, 0.36, 0).box(0.34, 0.42, 0.7, 0.06);
    for (const s of [1, -1]) {
      const z = s * 0.35, lie = -Math.PI / 2 + tilt;
      k.coat(INK.bone).at(-0.42, 0.36, z, 0, 0, lie).lathe([[0, 0], [0.24, 0], [0.32, 0.08], [0.32, 1.0], [0.27, 1.0], [0.27, 0.35], [0, 0.35]], 14);
      k.coat(INK.rust).at(-0.2, 0.43, z, 0, 0, lie).lathe([[0.332, 0], [0.332, 0.16]], 14);
      k.coat(INK.coal).at(0.42, 0.62, z, 0, 0, lie).lathe([[0.335, 0], [0.335, 0.08]], 14);
      k.moving(ANIM.load);
      k.coat(INK.white).at(0.0, 0.49, z, 0, 0, lie).lathe([[0, 0], [0.19, 0], [0.19, 0.42], [0.16, 0.50]], 12);
      k.coat(INK.red, ROLE.hot).at(0.48, 0.638, z, 0, 0, lie).lathe([[0.165, 0], [0.11, 0.14], [0, 0.22]], 12);
      k.moving(ANIM.none);
    }
    return gauge(k, 7, -0.44, 0.74, 0.3);
  },

  // A knuckle and three talons, always flexing.
  hook: (k) => {
    k.coat(INK.coal).at(-0.1, 0, 0).drum(0.5, 0.16, 14);
    k.coat(INK.slate).at(-0.18, 0.38, 0).box(0.55, 0.46, 0.6, 0.1);
    k.coat(INK.bronze).at(-0.18, 0.62, 0).drum(0.2, 0.1, 12);
    gauge(k, 5, -0.44, 0.63);
    for (const s of [1, -1]) {
      k.moving(s > 0 ? ANIM.jawL : ANIM.jawR, 0.05, 0.4, s * 0.24);
      k.coat(INK.bone).at(0, 0, 0).pipe([[0.0, 0.42, s * 0.24], [0.3, 0.46, s * 0.62], [0.68, 0.46, s * 0.66]], 0.12, 7);
      k.coat(INK.steel).pipe([[0.62, 0.46, s * 0.67], [0.96, 0.44, s * 0.46], [1.1, 0.40, s * 0.14]], 0.09, 6);
      k.coat(INK.bronze).at(0.66, 0.38, s * 0.66).drum(0.14, 0.18, 10);
    }
    k.moving(ANIM.recoil).coat(INK.bone).at(0, 0, 0).pipe([[0.0, 0.62, 0], [0.4, 0.86, 0], [0.82, 0.66, 0]], 0.09, 7);
    k.coat(INK.white, ROLE.charge).at(0.14, 0.42, 0).ball(0.15, 10);
    return k.moving(ANIM.none);
  },

  // Everyone knows what a caged red ball means.
  bomb: (k) => {
    k.coat(INK.coal).at(0, 0, 0).drum(0.5, 0.14, 12);
    k.moving(ANIM.pulse, 0, 0.55, 0).coat(INK.red, ROLE.hot).at(0, 0.55, 0).ball(0.42, 18);
    k.moving(ANIM.none).coat(INK.graphite);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI;
      k.at(0, 0.55, 0, Math.PI / 2, a + 0.3, 0).ring(0.52, 0.05, 18, 6);
    }
    k.at(0, 0.55, 0).ring(0.53, 0.06, 18, 6);
    k.coat(INK.bone).at(0, 1.03, 0).drum(0.16, 0.1, 10);
    return k.coat(INK.steel).at(0, 0, 0).pipe([[0, 1.1, 0], [-0.1, 1.24, 0.05], [-0.24, 1.24, 0.1]], 0.03, 6);
  },

  // An open dish with the bubble's seed hovering in it.
  shield: (k) => {
    k.coat(INK.coal).at(0, 0, 0).drum(0.44, 0.14, 12);
    k.coat(INK.graphite).at(0, 0.12, 0).drum(0.2, 0.26, 10);
    k.coat(INK.bone).at(0, 0.32, 0).lathe([[0.12, 0], [0.42, 0.10], [0.70, 0.36]], 20);
    k.coat(INK.plum).at(0, 0.34, 0).lathe([[0.66, 0.36], [0.40, 0.13], [0.0, 0.05]], 20);
    k.coat(INK.steel).at(0, 0.69, 0).ring(0.69, 0.045, 24, 6);
    k.coat(INK.white, ROLE.tint);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU; k.at(Math.cos(a) * 0.44, 0.54, Math.sin(a) * 0.44, 0, -a, 0.55).box(0.26, 0.03, 0.05, 0); }
    return k.moving(ANIM.pulse, 0, 0.78, 0).at(0, 0.78, 0).ball(0.17, 12).moving(ANIM.none);
  },

  // A press: two pillars, a hammer, and a slab of molten plate.
  forge: (k) => {
    k.coat(INK.graphite).at(0, 0.14, 0).box(1.0, 0.28, 1.2, 0.07);
    k.coat(INK.molten, ROLE.glow).at(0.05, 0.31, 0).box(0.62, 0.09, 0.66, 0.03);
    k.coat(INK.brick);
    for (const s of [1, -1]) k.at(-0.05, 0.52, s * 0.52).box(0.5, 0.66, 0.18, 0.05);
    k.coat(INK.slate).at(-0.05, 0.9, 0).box(0.46, 0.18, 1.24, 0.06);
    k.moving(ANIM.press).coat(INK.steel).at(-0.05, 0.62, 0).box(0.44, 0.16, 0.72, 0.03);
    k.coat(INK.coal).at(-0.05, 0.66, 0).drum(0.12, 0.42, 10).moving(ANIM.none);
    k.coat(INK.molten, ROLE.glow).at(0.42, 0.18, 0).box(0.2, 0.1, 0.5, 0.02);
    return gauge(k, 6, -0.05, 1.01);
  },

  // A hole with a halo, held at arm's length by three prongs.
  mass: (k) => {
    k.coat(INK.coal).at(0, 0, 0).drum(0.5, 0.14, 12);
    k.coat(INK.steel);
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * TAU + 0.5, c = Math.cos(a), s = Math.sin(a);
      k.at(0, 0, 0).pipe([[c * 0.4, 0.1, s * 0.4], [c * 0.6, 0.3, s * 0.6], [c * 0.5, 0.52, s * 0.5]], 0.05, 6);
    }
    k.coat(0x000000, ROLE.void).at(0, 0.62, 0).ball(0.34, 20);
    k.moving(ANIM.spinY);
    k.coat(INK.violet, ROLE.glow).at(0, 0.62, 0).ring(0.60, 0.10, 28, 6, TAU, 0, 0.18);
    k.coat(0xf2dcff, ROLE.glow, 0.4).at(0, 0.62, 0).ring(0.46, 0.05, 26, 6, TAU, 0, 0.3);
    for (const a of [0.3, 2.2, 4.4]) k.at(0, 0.64, 0).ring(0.70, 0.045, 6, 5, 0.9, a, 0.4);
    return k.moving(ANIM.none);
  },

  // Programs wear mint: small instruments, not machinery.
  clock: (k) => {
    k.coat(INK.coal).at(0, 0, 0).drum(0.6, 0.16, 18);
    k.coat(INK.moss).at(0, 0.14, 0).drum(0.52, 0.08, 18);
    k.moving(ANIM.spinY, 0, 0, 0).coat(INK.bronze).at(0, 0.34, 0, Math.PI / 2, 0, 0).slab(cog(10, 0.66, 0.15), 0.18);
    k.coat(INK.coal).at(0, 0.43, 0).drum(0.34, 0.05, 14);
    k.coat(INK.mint, ROLE.glow).at(0.13, 0.50, 0).box(0.36, 0.05, 0.08, 0).at(0, 0.50, -0.08).box(0.08, 0.05, 0.24, 0);
    return k.moving(ANIM.none).coat(INK.bone).at(0, 0.42, 0).drum(0.1, 0.18, 10);
  },
  // The copy icon, in the metal: a frame, and the same frame again.
  copy: (k) => {
    k.coat(INK.coal).at(0, 0.09, 0).box(0.9, 0.18, 1.1, 0.05);
    const frame = (x: number, y: number, z: number, color: number, role: 0 | 5): void => {
      k.coat(color, role);
      const [w, d, b] = [0.62, 0.76, 0.12];
      k.at(x + w / 2, y, z).box(b, 0.14, d + b, 0.03).at(x - w / 2, y, z).box(b, 0.14, d + b, 0.03);
      k.at(x, y, z + d / 2).box(w, 0.14, b, 0.03).at(x, y, z - d / 2).box(w, 0.14, b, 0.03);
    };
    frame(-0.12, 0.30, -0.16, INK.bone, ROLE.plain);
    k.coat(INK.steel).at(-0.12, 0.27, -0.16).box(0.56, 0.05, 0.7, 0);
    frame(0.14, 0.56, 0.16, INK.mint, ROLE.glow);
    return k.coat(INK.moss, ROLE.glass).at(0.14, 0.55, 0.16).box(0.54, 0.05, 0.68, 0);
  },
  // Two toothed jaws, biting.
  zip: (k) => {
    k.coat(INK.coal).at(0, 0.09, 0).box(0.9, 0.18, 1.2, 0.05);
    k.coat(INK.mint, ROLE.glow).at(0, 0.36, 0).box(0.62, 0.3, 0.22, 0.03);
    for (const s of [1, -1]) {
      k.coat(INK.bone).at(0, 0.40, s * 0.50).box(0.86, 0.5, 0.26, 0.07);
      k.coat(INK.steel);
      for (let i = 0; i < 3; i++) k.at((i - 1) * 0.28 + s * 0.07, 0.40, s * 0.30).box(0.13, 0.42, 0.24, 0.03);
      k.coat(INK.moss).at(0, 0.67, s * 0.50).box(0.5, 0.06, 0.12, 0.02);
    }
    return k;
  },
  // One beam in, three out.
  fan: (k) => {
    k.coat(INK.coal).at(0, 0.09, 0).box(0.9, 0.18, 1.1, 0.05);
    k.coat(INK.mint, ROLE.glass).at(-0.08, 0.46, 0, -Math.PI / 2, 0, 0).slab([[-0.42, -0.0], [0.26, -0.44], [0.26, 0.44]], 0.52);
    k.coat(INK.bone);
    for (const y of [0.18, 0.74]) k.at(-0.08, y, 0, -Math.PI / 2, 0, 0).slab([[-0.5, 0.0], [0.32, -0.54], [0.32, 0.54]], 0.07);
    for (const a of [-0.55, 0, 0.55]) {
      k.coat(INK.mint, ROLE.glow).at(0.42 * Math.cos(a) + 0.1, 0.46, -Math.sin(a) * 0.62, 0, a, 0).box(0.42, 0.09, 0.09, 0.02);
    }
    return k.coat(INK.mint, ROLE.glow).at(-0.52, 0.46, 0).box(0.22, 0.09, 0.09, 0.02);
  },
  // Two links of a chain.
  link: (k) => {
    k.coat(INK.coal).at(0, 0.07, 0).box(0.8, 0.14, 1.0, 0.05);
    const oval = (x: number): [number, number, number][] => circle(0.26, 16).map(([a, , c]) => [x + a + Math.sign(a) * 0.12, 0, c]);
    k.coat(INK.bone).at(0, 0.42, 0, 0.45, 0, 0).pipe(oval(-0.26), 0.10, 8, true);
    return k.coat(INK.mint, ROLE.glow).at(0, 0.44, 0, -0.55, 0, 0).pipe(oval(0.26), 0.085, 8, true);
  },
  // A padlock lying on its back.
  lock: (k) => {
    k.coat(INK.coal).at(0, 0.07, 0).box(0.9, 0.14, 1.1, 0.05);
    k.coat(INK.steel).at(0, 0.40, 0).pipe([[0.0, 0, -0.33], [0.32, 0, -0.33], [0.54, 0, -0.18], [0.60, 0, 0], [0.54, 0, 0.18], [0.32, 0, 0.33], [0.0, 0, 0.33]], 0.095, 8);
    k.coat(INK.bronze).at(-0.18, 0.40, 0).box(0.66, 0.44, 1.0, 0.10);
    k.coat(INK.coal).at(-0.18, 0.61, 0).drum(0.22, 0.03, 14);
    return k.coat(INK.mint, ROLE.glow).at(-0.12, 0.65, 0).drum(0.09, 0.02, 12).at(-0.27, 0.655, 0).box(0.24, 0.025, 0.08, 0);
  },
  // A little radar that never stops looking round.
  proxy: (k) => {
    k.coat(INK.coal).at(0, 0, 0).drum(0.44, 0.14, 12);
    k.coat(INK.graphite).at(0, 0.12, 0).drum(0.13, 0.4, 10);
    k.moving(ANIM.spinY, 0, 0, 0);
    k.coat(INK.bone).at(-0.02, 0.62, 0, 0, 0, -1.1).lathe([[0.05, -0.1], [0.36, 0.02], [0.52, 0.2]], 16);
    k.coat(INK.moss).at(-0.02, 0.62, 0, 0, 0, -1.1).lathe([[0.49, 0.2], [0.33, 0.05], [0, -0.02]], 16);
    k.coat(INK.steel).at(0, 0, 0).pipe([[0.0, 0.62, 0], [0.38, 0.82, 0]], 0.035, 6);
    return k.coat(INK.mint, ROLE.glow).at(0.40, 0.83, 0).ball(0.10, 10).moving(ANIM.none);
  },

  // Tools: soft things for a hand, in candy colours nothing else uses.
  rm: (k) => {
    k.coat(INK.pink).at(0.22, 0.30, 0).slab([[-0.2, -0.24], [0.36, -0.24], [0.20, 0.24], [-0.2, 0.24]], 0.74);
    k.coat(INK.plum).at(-0.22, 0.30, 0).box(0.56, 0.54, 0.80, 0.05);
    return k.coat(INK.bone).at(-0.30, 0.30, 0).box(0.12, 0.56, 0.82, 0.05).at(-0.12, 0.30, 0).box(0.06, 0.56, 0.82, 0.03);
  },
  sleep: (k) => {
    const moon: P2[] = [];
    for (let i = 0; i <= 14; i++) { const a = 0.75 + (i / 14) * (TAU - 1.5); moon.push([Math.cos(a) * 0.58, Math.sin(a) * 0.58]); }
    for (let i = 14; i >= 0; i--) { const a = 0.98 + (i / 14) * (TAU - 1.96); moon.push([Math.cos(a) * 0.45 + 0.17, Math.sin(a) * 0.45]); }
    k.coat(INK.plum).at(0, 0, 0).drum(0.5, 0.14, 14);
    k.coat(INK.lilac, ROLE.glow).at(0, 0.42, 0, -Math.PI / 2 + 0.25, 0, 0).slab(moon, 0.22);
    return k.moving(ANIM.pulse, 0.26, 0.6, 0).coat(INK.bone, ROLE.glow).at(0.26, 0.55, -0.05).ball(0.09, 6).moving(ANIM.none);
  },
  undo: (k) => {
    k.coat(INK.plum).at(0, 0, 0).drum(0.56, 0.14, 16);
    const arc = Array.from({ length: 15 }, (_, i): [number, number, number] => { const a = -1.9 + (i / 14) * 4.3; return [Math.cos(a) * 0.40, 0, Math.sin(a) * 0.40]; });
    k.coat(INK.lilac, ROLE.glow).at(0, 0.36, 0).pipe(arc, 0.10, 8);
    return k.at(-0.30, 0.36, -0.42, -Math.PI / 2, 0, 0).slab([[-0.30, -0.10], [0.16, -0.24], [0.14, 0.26]], 0.2);
  },
};

export function partGeometry(kind: FileKind): Work<THREE.BufferGeometry> {
  return RECIPES[kind](new Kit()).build({ chunks: 9, reach: 0.5, floor: true, maxEdge: 0.6 });
}

/** Height of a machine's middle above the deck it stands on. */
export const PART_MIDDLE = 0.42;
/** Where an engine's flames start, in part space. */
export const FLAMES: readonly (readonly [number, number, number])[] = [[-0.42, 0.40, 0.62], [-0.42, 0.40, -0.62]];

/** Machines that turn on their own: radians per second. */
export const SPIN: Partial<Record<FileKind, number>> = { update: 0.9, mass: 2.6, clock: 1.1, proxy: 1.4 };

/** One machine by itself, centred on the origin: for the beam, the hand and the map. Not tied to any file's timers. */
export function standalone(kind: FileKind, geometry: THREE.BufferGeometry): THREE.Object3D {
  const group = new THREE.Group();
  const place = new THREE.Matrix4().makeTranslation(0, -PART_MIDDLE, 0);
  const pool = new Pool(geometry, machineMaterial(), 1);
  pool.push(place, new THREE.Vector4(kind === 'bomb' ? 0.2 : 0, 0, 0, 1), new THREE.Vector4(0, 0, 0, 0), new THREE.Vector4(99, FACTION.you, FACTION.you, 1), new THREE.Vector4(0, 0, 0.5, SPIN[kind] ?? 0));
  pool.end();
  group.add(pool.mesh);
  if (kind === 'engine') {
    const flames = new Pool(flameGeometry(), flameMaterial(), 2, ['iFlame']);
    for (const [x, y, z] of FLAMES) flames.push(new THREE.Matrix4().makeTranslation(x, y - PART_MIDDLE, z), new THREE.Vector4(FACTION.you, 0.3, z, 0));
    flames.end();
    group.add(flames.mesh);
  }
  return group;
}
