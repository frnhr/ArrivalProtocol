import type * as THREE from 'three';
import type { Event, FileKind, State } from '../sim/types';
import type { Frame } from '../game/contracts';

/** What stage.ts hands every layer. The battle plane is y = 0; +x right, +z toward the camera, +y up. */
export interface RenderCtx {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  renderer: THREE.WebGLRenderer;
  /** Unit vector toward the sun. Layers read it every frame; the world layer sets it. */
  sun: THREE.Vector3;
  quality: 'low' | 'high';
  reducedMotion: boolean;
  /** Add camera shake, 0..1. Decays by itself. */
  shake(amount: number): void;
  /** Freeze the picture's motion for a moment (hit-stop), in real ms. */
  hitStop(ms: number): void;
  /** Slow-moving exposure flash, 0..1. */
  flash(amount: number, color?: THREE.ColorRepresentation): void;
}

export interface Layer {
  readonly group: THREE.Group;
  open(state: State): void;
  events(list: Event[], state: State, before: State): void;
  frame(f: Frame): void;
  dispose(): void;
}

/** Ships, rocks, missiles and the machines on them. */
export interface HullLayer extends Layer {
  /** World position of a mounted part's centre, or null if that file is not on a hull. */
  partAt(file: number, out: THREE.Vector3): THREE.Vector3 | null;
  /** World position of a body as drawn (interpolated), or null when it is gone. */
  bodyAt(body: number, out: THREE.Vector3): THREE.Vector3 | null;
  /** Unit vector the nose points along, as drawn. */
  noseOf(body: number, out: THREE.Vector3): THREE.Vector3 | null;
  /** The body and part under a ray. Generous: a part's hit box is a little bigger than the part. */
  pick(ray: THREE.Raycaster): { body: number; file: number | null } | null;
  /** A fresh, unlit-by-status model of a file, about 1 unit long, for the beam, the hand and the map. */
  partModel(kind: FileKind): THREE.Object3D;
  /** Build models that are not built yet for about this long. True when nothing is left to build. */
  warm(budgetMs: number): boolean;
}

/** Beams, shots, arrows, ghosts, trace, explosions, debris and dust. */
export interface FxLayer extends Layer {
  /** World position of a ship's arrowhead, or null when it has no arrow. */
  arrowTip(body: number, out: THREE.Vector3): THREE.Vector3 | null;
}

/** Planet, sky, sun, gate, weather. */
export interface WorldLayer extends Layer {
  /** `film`: a menu's calm over a battle's ground, for the opening convoy. `world`: which of the region's planets. */
  setRegion(region: number, opts?: { entry?: boolean; idle?: boolean; film?: boolean; lights?: number; world?: { seed: number; dead: boolean } }): void;
  readonly gate: THREE.Vector3;
}
