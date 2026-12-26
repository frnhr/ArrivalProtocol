import * as THREE from 'three';
import type { SpaceShotName } from '../src/app/types';
import { COMPS, createSpaceShots, windowSky } from '../src/space';

/** ?shot=approach&ship=kestrel&clamped=1&q=high&rect=x,y,w,h  or  ?windows=1&turns=5. `play()` runs it live; `at(t)` steps to a time and paints one frame. */
const q = new URLSearchParams(location.search), num = (k: string, d: number): number => Number(q.get(k) ?? d);
const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('c') as HTMLCanvasElement, antialias: false, powerPreference: 'high-performance', stencil: false }); renderer.setPixelRatio(1); renderer.setSize(innerWidth, innerHeight, false);
const bytes = (list: Iterable<THREE.Texture>): number => { let n = 0; for (const t of new Set(list)) { const i = t.image as { width: number; height: number } | null; if (i) n += i.width * i.height * (t.format === THREE.RedFormat ? 1 : 4) * 1.33; } return n; };
async function main(): Promise<void> {
  if (q.has('windows')) {
    const sky = await windowSky(renderer, { assets: '../assets/space/' }), scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(num('fov', 50), innerWidth / innerHeight, 0.1, 100); scene.add(sky.mesh); if (q.has('tex')) { sky.mesh.visible = false; scene.background = sky.texture; }
    const wall = new THREE.Mesh(new THREE.BoxGeometry(1.2, 3, 0.2), new THREE.MeshBasicMaterial({ color: 0x181818 })), d = sky.toward; wall.position.copy(d).multiplyScalar(4).add(new THREE.Vector3(-2.4, 0, 0)); wall.lookAt(0, 0, 0); scene.add(wall); cam.lookAt(d); renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 2.2;
    const sd = q.get('sun')?.split(',').map(Number); if (sd) sky.set(5, new THREE.Vector3(...(sd as [number, number, number]))); const at = (n: number): void => { sky.set(n); renderer.render(scene, cam); }; at(num('turns', 5)); Object.assign(window, { at, sky, __ready: true }); return;
  }
  const S = createSpaceShots(renderer, { assets: '../assets/space/', quality: (q.get('q') ?? 'high') as 'high' }), cues: string[] = []; let t = 0; S.onCue = (c) => cues.push(`${c}@${t.toFixed(2)}`);
  if (q.has('rect')) { const [x, y, w, h] = q.get('rect')!.split(',').map(Number) as [number, number, number, number]; S.frame!({ x, y, w, h }); const e = document.getElementById('r')!; e.style.cssText = `display:block;left:${x}px;top:${y}px;width:${w}px;height:${h}px`; }
  const state = (): string => { const c = renderer.getClearColor(new THREE.Color()); return JSON.stringify([renderer.toneMapping, renderer.shadowMap.enabled, renderer.shadowMap.type, renderer.shadowMap.autoUpdate, c.getHex(), renderer.getClearAlpha(), renderer.getRenderTarget() === null, renderer.autoClear, renderer.getPixelRatio(), renderer.outputColorSpace]); };
  renderer.toneMapping = THREE.CineonToneMapping; renderer.shadowMap.type = THREE.BasicShadowMap; renderer.setClearColor(0x123456, 0.5); const before = state(), t0 = performance.now();
  if (q.has('set')) Object.assign(COMPS[q.get('shot') === 'approach' ? q.get('ship')! : q.get('shot')!]!, JSON.parse(q.get('set')!));
  await S.shot((q.get('shot') ?? 'title') as SpaceShotName, { ship: q.get('ship') ?? 'kestrel', clamped: q.has('clamped') }); const load = performance.now() - t0;
  const at = (n: number): string => { while (t < n) { const d = Math.min(1 / 30, n - t); t += d; S.update(d); } S.render(); const V = S.view()!, tx = V.textures(); for (const o of V.objects) o.object.traverse((m) => { if (m instanceof THREE.Mesh) { const k = m.material as THREE.MeshStandardMaterial; for (const x of [k.map, k.roughnessMap, k.normalMap]) if (x) tx.push(x); } });
    return JSON.stringify({ t, cues, playing: S.playing(), mapsMB: Math.round(bytes(tx) / 1e6), load: Math.round(load), same: before === state(), tris: renderer.info.render.triangles, tex: renderer.info.memory.textures }); };
  Object.assign(window, { at, S, renderer, THREE, __ready: true });
  if (q.has('live')) { let last = performance.now(); renderer.setAnimationLoop((n) => { const d = Math.min(0.1, (n - last) / 1000); last = n; t += d; S.update(d); S.render(); }); }
}
void main().catch((e: unknown) => { Object.assign(window, { __error: String(e), __ready: true }); console.error(e); });
