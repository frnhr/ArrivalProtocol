import * as THREE from 'three';
import { createPost, type HazeSource } from '../../gfx/post';
import type { PostView } from './post';

/** The real finishing chain. Its depth picture is found from inside the render, so that the marks can hide behind things. */
export function realPost(r: THREE.WebGLRenderer): PostView | null {
  const p = createPost(r, 'medium'), base = p.look.exposure;
  let coarse = false, depth: THREE.Texture | null = null;
  return {
    render(scene, cam, dt) {
      const before = scene.onBeforeRender;
      scene.onBeforeRender = () => { depth = r.getRenderTarget()?.depthTexture ?? null; };
      p.render(scene, cam, dt);
      scene.onBeforeRender = before;
    },
    get depth() { return depth; },
    size(w, h) { p.setSize(w, h, 1); },
    quality(q) { p.setQuality(q); coarse = q === 'low'; if (p.haze) p.haze.coarse = coarse; },
    haze(k) { p.look.exposure = base * (1 + k * 0.8); },
    air(h: HazeSource | null) { p.haze = h; if (h) h.coarse = coarse; },
    dispose() { p.dispose(); },
  };
}
