import type * as THREE from 'three';
import type { Portrait } from '../game/contracts';

/** Pictures of single ships for the screens, taken with the battle's own models, light and tilt. */
export function createPortraits(_renderer: THREE.WebGLRenderer): { portrait: Portrait; dispose(): void } {
  return { portrait: () => Promise.reject(new Error('not built yet')), dispose() { /* nothing yet */ } };
}
