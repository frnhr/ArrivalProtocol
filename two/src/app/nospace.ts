import type * as THREE from 'three';
import type { SpaceShots } from './types';
export const createSpaceShots = (r: THREE.WebGLRenderer): SpaceShots => ({ shot: async () => {}, playing: () => false, update() {}, render() { r.setRenderTarget(null); r.clear(); }, hide() {} });
