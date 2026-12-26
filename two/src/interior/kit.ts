import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { decalAtlas, lampCookie, screenAtlas } from './atlas';

export const LAYERS = 16;
/** [layer, metres per texture repeat (0 = UVs are final), tint, roughness scale, metal scale, normal scale, dirt, wearable paint, emissive kind, emissive strength] */
type M = [number, number, number, number, number, number, number, number, number, number];
export const EM = { none: 0, tube: 1, beacon: 2, led: 3, screen: 4, reactor: 5, lamp: 6, status: 7 } as const;
export const MATS: Record<string, M> = {
  paintA: [0, 1.7, 0xb4b1a3, 1, 1, 0.8, 1, 1, 0, 0], paintB: [0, 1.9, 0x6c7770, 1, 1, 0.8, 1, 1, 0, 0], accent: [0, 1.2, 0xa3642c, 1, 1, 0.8, 1, 1, 0, 0],
  hazard: [0, 1.2, 0xb08a34, 1, 1, 0.8, 1.2, 1, 0, 0], crateA: [1, 1.4, 0x7e8468, 1, 1, 1, 1, 1, 0, 0], crateB: [1, 1.5, 0xa09c90, 1, 1, 1, 1, 1, 0, 0],
  plate: [2, 1.0, 0xb6b6b0, 1, 0.35, 1.2, 1.3, 0, 0, 0], walk: [3, 0.75, 0xccccc4, 1, 0.45, 1.2, 0.7, 0, 0, 0], deck: [5, 1.6, 0xc4c2ba, 1.25, 0.55, 1, 1.1, 0, 0, 0],
  steel: [4, 0.8, 0xb4b4b0, 1, 1, 0.8, 0.9, 0, 0, 0], dark: [5, 1.4, 0x5c5d5d, 1.1, 0.7, 1, 0.8, 0, 0, 0], galv: [10, 1.3, 0x9fa3a3, 1, 1, 1, 1, 0, 0, 0], rust: [11, 1.2, 0x9a8f88, 1.1, 0.7, 1, 0.8, 0, 0, 0],
  rubber: [6, 0.6, 0x77777a, 1, 0, 0.7, 0.8, 0, 0, 0], cable: [6, 0.6, 0xb08c6c, 0.8, 0, 0.6, 0.8, 0, 0, 0], strap: [7, 0.3, 0x8a6a3a, 1, 0, 1, 0.5, 0, 0, 0],
  cloth: [7, 0.45, 0xc2beb2, 1, 0, 1, 1, 0, 0, 0], cloth2: [7, 0.4, 0x5e5a4e, 1, 0, 1, 1, 0, 0, 0], plastic: [8, 1.0, 0xa8a598, 1.1, 0, 0.8, 1, 0, 0, 0],
  foil: [9, 0.8, 0xffffff, 1.1, 1, 1.4, 0.7, 0, 0, 0], black: [6, 0.6, 0x0c0c0c, 1.2, 0, 0.2, 0, 0, 0, 0], ice: [8, 0.8, 0x8fa3ab, 0.35, 0, 0.5, 0, 0, 0, 0],
  tube: [8, 1, 0xdfe6e2, 1, 0, 0, 0, 0, EM.tube, 9], beacon: [8, 1, 0xff7a3a, 1, 0, 0, 0, 0, EM.beacon, 7], reactor: [8, 1, 0x9cc4ff, 1, 0, 0, 0, 0, EM.reactor, 1.2], lampcold: [8, 1, 0xdfe8f0, 1, 0, 0, 0, 0, EM.tube, 5],
  led_g: [8, 1, 0x6fd08c, 1, 0, 0, 0, 0, EM.led, 2.6], led_a: [8, 1, 0xffa040, 1, 0, 0, 0, 0, EM.led, 3], led_b: [8, 1, 0x90b8ff, 1, 0, 0, 0, 0, EM.led, 2.6],
  screen: [8, 0, 0xffffff, 0.5, 0, 0, 0, 0, EM.screen, 1.5], decal: [8, 0, 0xffffff, 1, 0, 0, 0.6, 0, 0, 0], glass: [8, 1, 0x101214, 0.1, 0, 0, 0, 0, 0, 0],
  L12: [12, 0, 0xffffff, 1, 1, 1, 0.5, 0, 0, 0], L13: [13, 0, 0xd8d8d8, 1, 1, 1, 0.6, 0, 0, 0], L14: [14, 0, 0xffffff, 1, 1, 1, 0.6, 0, 0, 0], L15: [15, 0, 0xffffff, 1, 1, 1, 0.6, 0, 0, 0],
  cap: [5, 0, 0x101112, 1.3, 0.2, 0.6, 0.4, 0, 0, 0], status: [8, 1, 0xffffff, 1, 0, 0, 0, 0, EM.status, 5],
  hull: [2, 1.6, 0x4a4d50, 1.1, 0.6, 1, 0.8, 0, 0, 0],
};
export const MAT_IDS = Object.fromEntries(Object.keys(MATS).map((k, i) => [k, i])) as Record<string, number>;
/** `near`: fewer triangles over the same vertices, for the view from above. */
export interface Prim { near?: Uint32Array; /** Fewer still, for the lowest quality and the helmet picture. */ mid?: Uint32Array; mat: string; pos: Float32Array; nrm: Float32Array; uv: Float32Array; col: Float32Array; idx: Uint32Array }
export interface Kit { pieces: Map<string, Prim[]>; /** Coarse whole pieces for shadow maps; indices run through the solid materials of a piece one after another. */ far: Map<string, Uint32Array>; texA: THREE.DataArrayTexture; texB: THREE.DataArrayTexture; grunge: THREE.Texture; screens: THREE.Texture; decals: THREE.Texture; cookie: THREE.Texture; env: THREE.Texture | null; dispose(): void }

async function bitmap(url: string): Promise<ImageBitmap> {
  const r = await fetch(url); if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
}
async function layers(base: string, n: number): Promise<[THREE.DataArrayTexture, THREE.DataArrayTexture]> {
  const A = new Uint8Array(n * n * 4 * LAYERS), B = new Uint8Array(n * n * 4 * LAYERS);
  const c = new OffscreenCanvas(n, n * 4), g = c.getContext('2d', { willReadFrequently: true })!;
  const im = await Promise.all(Array.from({ length: LAYERS }, (_, i) => { const k = String(i).padStart(2, '0'); return Promise.all([bitmap(`${base}/${k}_c.webp`), bitmap(`${base}/${k}_d.webp`)]); }));
  im.forEach(([a, b], l) => {
    const o = l * n * n * 4;
    g.save(); g.translate(0, n); g.scale(1, -1); g.drawImage(a, 0, 0, n, n); g.restore(); const p = g.getImageData(0, 0, n, n).data;
    g.drawImage(b, 0, 0, n, n * 4); const q = g.getImageData(0, 0, n, n * 4).data;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const i = o + (y * n + x) * 4, s = (y * n + x) * 4, d = (k: number) => q[((k * n + (n - 1 - y)) * n + x) * 4]!;
      A[i] = p[s]!; A[i + 1] = p[s + 1]!; A[i + 2] = p[s + 2]!; A[i + 3] = d(3); B[i] = d(0); B[i + 1] = d(1); B[i + 2] = d(2); B[i + 3] = 255;
    }
    a.close(); b.close();
  });
  return [A, B].map((d, i) => { const t = new THREE.DataArrayTexture(d, n, n, LAYERS); t.format = THREE.RGBAFormat; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 4; if (!i) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t; }) as [THREE.DataArrayTexture, THREE.DataArrayTexture];
}
/** Neutral reflection room: a few soft strips in the dark. Scaled by local light in the shader. */
export function makeEnv(r: THREE.WebGLRenderer): THREE.Texture {
  const s = new THREE.Scene(), box = new THREE.BoxGeometry(), add = (v: number, p: [number, number, number], d: [number, number, number]) => { const m = new THREE.Mesh(box, new THREE.MeshBasicMaterial({ color: new THREE.Color(v, v, v), side: THREE.DoubleSide })); m.position.set(...p); m.scale.set(...d); s.add(m); };
  add(0.35, [0, 0, 0], [12, 5, 12]); for (const x of [-3.4, 0, 3.4]) { add(9, [x, 2.4, -1.5], [0.35, 0.05, 2.6]); add(7, [x, 2.4, 2.8], [0.35, 0.05, 1.8]); } add(1.6, [5.8, 0.2, 1], [0.1, 1.2, 1.6]); add(1.2, [-5.8, 0.4, -2], [0.1, 1.0, 2.2]); add(0.08, [0, -2.4, 0], [11, 0.1, 11]); add(0.12, [2, -1, -4], [2, 2.6, 1]); add(0.1, [-3, -1, 4], [2, 3, 1]);
  const g = new THREE.PMREMGenerator(r), t = g.fromScene(s, 0.02).texture; g.dispose(); box.dispose(); return t;
}
export async function loadKit(base = 'assets/interior', texSize = 1024): Promise<Kit> {
  const l = new GLTFLoader(); l.setMeshoptDecoder(MeshoptDecoder);
  const [gltf, [texA, texB], gb] = await Promise.all([l.loadAsync(`${base}/kit.glb`), layers(`${base}/tex`, texSize), new THREE.TextureLoader().loadAsync(`${base}/tex/grunge.webp`)]);
  gb.wrapS = gb.wrapT = THREE.RepeatWrapping; gb.anisotropy = 4;
  const pieces = new Map<string, Prim[]>(); gltf.scene.updateMatrixWorld(true); const v = new THREE.Vector3();
  gltf.scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return; let name = o.name; const par = o.parent; if (par && par !== gltf.scene && par.name) name = par.name;
    const g = o.geometry as THREE.BufferGeometry, P = g.getAttribute('position'), N = g.getAttribute('normal'), U = g.getAttribute('uv'), C = g.getAttribute('color'), n = P.count, nm = new THREE.Matrix3().getNormalMatrix(o.matrixWorld);
    const pr: Prim = { mat: (o.material as THREE.Material).name, pos: new Float32Array(n * 3), nrm: new Float32Array(n * 3), uv: new Float32Array(n * 2), col: new Float32Array(n * 2), idx: Uint32Array.from(g.index!.array) };
    for (let i = 0; i < n; i++) { v.fromBufferAttribute(P, i).applyMatrix4(o.matrixWorld).toArray(pr.pos, i * 3); v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize().toArray(pr.nrm, i * 3); pr.uv[i * 2] = U.getX(i); pr.uv[i * 2 + 1] = U.getY(i); pr.col[i * 2] = C.getX(i); pr.col[i * 2 + 1] = C.getY(i); }
    const a = pieces.get(name); if (a) a.push(pr); else pieces.set(name, [pr]); g.dispose();
  });
  const far = new Map<string, Uint32Array>();
  try {
    const r = await fetch(`${base}/kit_lod.bin`), b = r.ok ? await r.arrayBuffer() : null;
    if (b) {
      const n = new DataView(b).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n))) as Record<string, { near: [number, number][]; mid: [number, number][]; far: [number, number] }>, all = new Uint16Array(b, 4 + n);
      const cut = ([at, len]: [number, number]): Uint32Array => Uint32Array.from(all.subarray(at, at + len));
      for (const [name, h] of Object.entries(head)) { const p = pieces.get(name); if (p?.length !== h.near.length) continue; p.forEach((q, i) => { q.near = cut(h.near[i]!); q.mid = cut(h.mid[i]!); }); far.set(name, cut(h.far)); }
    }
  } catch (e) { console.warn('interior: no light meshes', e); }
  const screens = screenAtlas(), decals = decalAtlas(), cookie = lampCookie();
  const kit: Kit = { pieces, far, texA, texB, grunge: gb, screens, decals, cookie, env: null, dispose() { for (const t of [texA, texB, gb, screens, decals, cookie, kit.env]) t?.dispose(); } }; return kit;
}
