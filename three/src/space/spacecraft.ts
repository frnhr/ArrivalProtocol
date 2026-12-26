import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { SpaceView } from './SpaceView';

/** Forward is +X, up is +Y, metres. */
export type CraftName = 'hauler' | 'tanker' | 'longhaul' | 'tug' | 'station' | 'shuttle' | 'gateway' | 'relay' | 'weather' | 'depot' | 'dish' | 'bay';
const FILE: Record<CraftName, string> = { hauler: 'ship_hauler', tanker: 'ship_tanker', longhaul: 'ship_longhaul', tug: 'ship_tug', station: 'station', shuttle: 'ship_shuttle', gateway: 'sat_gateway', relay: 'sat_relay', weather: 'sat_weather', depot: 'depot', dish: 'ground_dish', bay: 'bay' };
export interface Craft {
  root: THREE.Group; name: CraftName; radius: number; /** middle of the hull */ centre: THREE.Vector3; /** maps of its hull */ textures(): THREE.Texture[]; /** frees graphics memory; it comes back when drawn */ release(): void;
  /** named places: dock_main (local +X points out of the port), dock_*, flood_*, engine_*, nav_*, strobe_*, tip_* */
  nodes: Map<string, THREE.Object3D>;
  /** call every frame: strobes and steady lights */ update(time: number): void;
  /** 0..1: how many of the lamps and windows are lit, one after another */ lights: number;
  /** cabin windows, radiance */ windows: number; /** wear of the hull, 0 as built .. 1 burnt */ age: number;
  /** work lamps that wash the hull: real spot lights at the flood_ places, no shadows. 0 removes them from the lighting. */ floods: number;
}
interface GwMat { c: string; r: string; n?: string; mask: boolean }

/** x: burnt (soot blown along the hull, dark blotches), y: dust and yellowed paint. Metres of the hull. */
const AGE = /* glsl */ `#include <common>
precision highp sampler3D; varying vec3 vHull; uniform float uAge; uniform sampler3D tNoise;
float cloud(vec3 p) { return (texture(tNoise, p).r * 0.52 + texture(tNoise, p * 2.13 + 0.31).r * 0.29 + texture(tNoise, p * 4.7 + 0.73).r * 0.19); }
vec2 wear(vec3 p, float ao) {
  float a = cloud(p * 0.0065), s = cloud(p * vec3(0.004, 0.05, 0.05) + 0.17), f = cloud(p * 0.037 + 0.4);
  float burn = smoothstep(0.52, 0.72, a * 0.62 + s * 0.38 + (f - 0.5) * 0.35), pit = smoothstep(0.70, 0.78, f) * 0.6;
  return vec2(burn * 0.85 + pit * (0.35 + 0.65 * burn), 0.35 + 0.9 * smoothstep(0.38, 0.66, s * 0.6 + f * 0.4) + 0.5 * (1.0 - ao)); }`;

/** Cloudy noise, one small block that repeats: scorch marks and dust without any tiling. */
function noiseBlock(): THREE.Data3DTexture {
  const N = 32, d = new Uint8Array(N * N * N); let s = 77; for (let i = 0; i < d.length; i++) { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; d[i] = s >>> 24; }
  const t = new THREE.Data3DTexture(d, N, N, N); t.format = THREE.RedFormat; t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = t.wrapR = THREE.RepeatWrapping; t.unpackAlignment = 1; t.needsUpdate = true; return t;
}

/** Shared hull materials: one set of textures for every ship. */
export class HullMaterials {
  private cache = new Map<string, Promise<THREE.Material>>(); private tex = new Map<string, Promise<THREE.Texture>>(); private gw: Promise<Record<string, GwMat>> | null = null; private tl = new THREE.TextureLoader(); private noise = noiseBlock();
  /** `max`: larger pictures are halved until they fit (512 is still finer than a screen pixel from 40 m). Painted names keep their size. */
  constructor(private base: string, private aniso = 8, private max = 4096) {}
  private fit(t: THREE.Texture, n: string): void {
    const i = t.image as HTMLImageElement; if (i.width <= this.max || n.startsWith('sc_decal')) return;
    const c = document.createElement('canvas'), k = this.max / i.width; c.width = this.max; c.height = Math.round(i.height * k); const x = c.getContext('2d')!; x.imageSmoothingQuality = 'high'; x.drawImage(i, 0, 0, c.width, c.height); t.image = c;
  }
  private t(n: string, colour = false): Promise<THREE.Texture> {
    let p = this.tex.get(n); if (!p) { p = this.tl.loadAsync(`${this.base}mat/${n}.webp`).then((t) => { this.fit(t, n); t.flipY = false; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = this.aniso; if (colour) t.colorSpace = THREE.SRGBColorSpace; if (n.startsWith('sc_') && !n.startsWith('sc_decal')) t.repeat.set(64, 64); /* hull coordinates are stored divided by 64 */ return t; }); this.tex.set(n, p); } return p;
  }
  /** Vertex colour: red = ambient occlusion (dims only reflected light), green = grime and soot (darkens the paint). */
  private patch(m: THREE.MeshStandardMaterial, age: THREE.IUniform<number>): THREE.MeshStandardMaterial {
    m.vertexColors = true; m.onBeforeCompile = (s) => {
      s.uniforms.uAge = age; s.uniforms.tNoise = { value: this.noise };
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vHull;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvHull = position * length(modelMatrix[0].xyz);');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', AGE).replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n metalnessFactor *= 1.0 - 0.75 * vBurn; roughnessFactor = min(1.0, roughnessFactor + 0.35 * vBurn);')
        .replace('#include <color_fragment>', 'float vAo = vColor.r; diffuseColor.rgb *= vColor.g * mix(vec3(0.93, 0.86, 0.76), vec3(1.0), clamp(vColor.g, 0.0, 1.0)); float vBurn = 0.0; if (uAge > 0.0) { vec2 w = wear(vHull, vAo) * uAge; vBurn = w.x; diffuseColor.rgb *= mix(vec3(1.0), vec3(0.76, 0.70, 0.62), clamp(w.y, 0.0, 1.0)) * mix(vec3(1.0), vec3(0.20, 0.175, 0.155), clamp(w.x, 0.0, 1.0)); }')
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = clamp(roughnessFactor + (1.0 - vColor.g) * 0.35, 0.05, 1.0);')
        .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= vAo; reflectedLight.indirectSpecular *= clamp(vAo * vAo + 0.1, 0.0, 1.0); reflectedLight.directSpecular *= 0.35 + 0.65 * vAo;');
    }; m.customProgramCacheKey = () => 'hull2'; return m;
  }
  /** One set for each craft (`who`), so that she can grow old alone: `age` 0 = as built, 1 = scorched, dusty and burnt. */
  get(name: string, age: THREE.IUniform<number>, who: string): Promise<THREE.Material> { const k = `${name}|${who}`; let p = this.cache.get(k); if (!p) { p = this.make(name, age); this.cache.set(k, p); } return p; }
  private async make(name: string, age: THREE.IUniform<number>): Promise<THREE.Material> {
    const M = (o: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial => { const m = this.patch(new THREE.MeshStandardMaterial(o), age); m.name = name; return m; };
    if (name.startsWith('gw_')) {
      this.gw ??= fetch(`${this.base}mat/gateway.json`).then((r) => r.json() as Promise<Record<string, GwMat>>); const g = (await this.gw)[name]; if (!g) return M({ color: 0x9a978f, roughness: 0.6 });
      const [c, r, n] = await Promise.all([this.t(g.c, true), this.t(g.r), g.n ? this.t(g.n) : null]); return M({ map: c, roughnessMap: r, metalnessMap: r, roughness: 1, metalness: 1, side: THREE.DoubleSide, ...(n ? { normalMap: n } : {}), ...(g.mask ? { alphaTest: 0.5 } : {}) });
    }
    if (name === 'sc_window') return new THREE.MeshStandardMaterial({ name, color: 0x050505, roughness: 0.12, emissive: new THREE.Color(1, 0.72, 0.42), emissiveIntensity: 0.6 });
    if (name === 'sc_yellow') return M({ color: 0x8a6a22, roughness: 0.55 });
    if (name === 'sc_decal') { const c = await this.t('sc_decal_c', true); return M({ map: c, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, roughness: 0.6 }); }
    const hasN = name !== 'sc_solar'; const [c, r, n] = await Promise.all([this.t(`${name}_c`, true), this.t(`${name}_r`), hasN ? this.t(`${name}_n`) : null]);
    const k = name === 'sc_foil' ? 0.95 : name === 'sc_mli' ? 0.8 : 0.9;
    return M({ map: c, roughnessMap: r, metalnessMap: r, roughness: 1, metalness: name === 'sc_foil' ? 0.72 : name === 'sc_mli' ? 0.6 : 0.9, ...(n ? { normalMap: n, normalScale: new THREE.Vector2(k, k) } : {}) });
  }
}

/** Windows go on one after another: each has its own moment, from its place in the hull. */
const lit = (m: THREE.MeshStandardMaterial, on: THREE.IUniform<number>): THREE.MeshStandardMaterial => {
  const c = m.clone(); c.onBeforeCompile = (s) => { s.uniforms.uLit = on; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position * length(modelMatrix[0].xyz);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vAt; uniform float uLit;').replace('#include <emissivemap_fragment>', 'vec3 cell = floor(vAt / 1.1); float own = fract(sin(dot(cell, vec3(12.9, 78.2, 37.7))) * 43758.5); totalEmissiveRadiance *= smoothstep(own * 0.93, own * 0.93 + 0.05, uLit) * (0.35 + 0.9 * fract(own * 7.3));'); };
  c.customProgramCacheKey = () => 'lit'; return c; };

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
/** Loads one craft. Materials are shared through `lib`; add the result with `view.add(craft.root, position)`. */
export async function loadCraft(view: SpaceView, lib: HullMaterials, name: CraftName, assets = './assets/space/', age = 0): Promise<Craft> {
  const g = await loader.loadAsync(`${assets}${FILE[name]}.glb`); const root = new THREE.Group(); root.name = name; root.add(g.scene); root.updateMatrixWorld(true);
  const wear = { value: age }, nodes = new Map<string, THREE.Object3D>(), windows: THREE.MeshStandardMaterial[] = [], on = { value: 1 }; const jobs: Promise<void>[] = [];
  g.scene.traverse((o) => { if (o instanceof THREE.Mesh) { const src = (o.material as THREE.Material).name; o.castShadow = o.receiveShadow = src !== 'sc_decal' && src !== 'sc_window'; if (src === 'sc_decal') o.receiveShadow = true; jobs.push(lib.get(src, wear, name).then((m) => { if (src === 'sc_window') { m = lit(m as THREE.MeshStandardMaterial, on); windows.push(m as THREE.MeshStandardMaterial); } o.material = m; })); } if (/^(dock|flood|engine|nav|strobe|tip|cam|track|wing|dish|door|up|container|spin)(_|$)/.test(o.name) && !nodes.has(o.name)) nodes.set(o.name, o); });
  await Promise.all(jobs);
  const box = new THREE.Box3().setFromObject(g.scene), tiny = box.getSize(new THREE.Vector3()).length() < 24 ? 0.3 : 1;
  const steady: Parameters<SpaceView['lamps']>[0][number][] = [], flash: typeof steady = [], at = (o: THREE.Object3D): THREE.Vector3 => root.worldToLocal(o.getWorldPosition(new THREE.Vector3())), dir = (o: THREE.Object3D): THREE.Vector3 => new THREE.Vector3(1, 0, 0).applyQuaternion(o.getWorldQuaternion(new THREE.Quaternion()));
  for (const [k, o] of nodes) {
    const f = dir(o), p = at(o).addScaledVector(f, 0.15);
    if (/red$/.test(k)) steady.push({ p, face: f, color: new THREE.Color(1, 0.05, 0.02), power: 5, size: 0.10 * tiny }); else if (/green$/.test(k)) steady.push({ p, face: f, color: new THREE.Color(0.05, 1, 0.28), power: 4, size: 0.10 * tiny });
    else if (k === 'nav_white') steady.push({ p, face: f, color: new THREE.Color(1, 0.9, 0.75), power: 4, size: 0.10 * tiny }); else if (k.startsWith('strobe')) flash.push({ p, color: new THREE.Color(0.95, 0.97, 1), power: 60, size: 0.14 * tiny }); else if (k.startsWith('flood')) steady.push({ p, face: f, color: new THREE.Color(1, 0.93, 0.8), power: 10, size: 0.16 * tiny });
  }
  const spots: THREE.SpotLight[] = []; for (const [k, o] of nodes) if (k.startsWith('flood') && spots.length < 2) { const l = new THREE.SpotLight(0xffe2b8, 0, 0, 0.85, 0.7, 1.4), f = dir(o); l.position.copy(at(o)).addScaledVector(f, 0.05); l.target.position.copy(l.position).add(f); root.add(l, l.target); spots.push(l); }
  const a = view.lamps(steady), b = view.lamps(flash); root.add(a, b); const s = new THREE.Box3().setFromObject(g.scene).getBoundingSphere(new THREE.Sphere());
  const base = [a, b].map((q) => (q.geometry.getAttribute('power').array as Float32Array).slice()); const setP = (q: THREE.Points, src: Float32Array, k: number): void => { const at2 = q.geometry.getAttribute('power') as THREE.BufferAttribute; for (let i = 0; i < src.length; i++) at2.setX(i, src[i]! * Math.min(1, Math.max(0, k * (src.length + 0.6) - i) * 6)); at2.needsUpdate = true; };
  const meshes: THREE.Mesh[] = []; g.scene.traverse((o) => { if (o instanceof THREE.Mesh) meshes.push(o); });
  const textures = (): THREE.Texture[] => [...new Set(meshes.flatMap((m) => { const q = m.material as THREE.MeshStandardMaterial; return [q.map, q.roughnessMap, q.normalMap].filter((t): t is THREE.Texture => !!t); }))];
  const release = (): void => { for (const m of meshes) (m.geometry as THREE.BufferGeometry).dispose(); for (const t of textures()) t.dispose(); };
  const small = Math.min(1, s.radius / 30);
  const c: Craft = { root, name, age, radius: s.radius + s.center.length(), centre: s.center.clone(), textures, release, nodes, lights: 1, windows: 0.6, floods: 0, update(t) {
    for (const l of spots) l.intensity = 22 * small ** 1.4 * c.floods; on.value = c.lights; wear.value = c.age;
    setP(a, base[0]!, c.lights); const ph = ((t % 1.6) + 1.6) % 1.6, flash1 = Math.exp(-((ph - 0.05) ** 2) / 0.0012) + 0.7 * Math.exp(-((ph - 0.22) ** 2) / 0.0012); b.visible = flash1 > 0.01; setP(b, base[1]!, flash1 * c.lights); for (const w of windows) w.emissiveIntensity = c.windows;
  } }; c.update(0.05); return c;
}
/** Places `craft` so that its port meets `target`'s port, `gap` metres apart along the port axis. Returns the world position for view.add. */
export function dock(craft: Craft, target: Craft, targetPos: THREE.Vector3, gap = 0, roll = 0, myPort = 'dock_main', itsPort = 'dock_main'): THREE.Vector3 {
  const A = target.nodes.get(itsPort), B = craft.nodes.get(myPort); if (!A || !B) throw new Error('no such port'); target.root.updateMatrixWorld(true); craft.root.updateMatrixWorld(true);
  const rel = (o: THREE.Object3D, r: THREE.Object3D): THREE.Matrix4 => r.matrixWorld.clone().invert().multiply(o.matrixWorld);
  const a = new THREE.Matrix4().makeRotationFromQuaternion(target.root.quaternion).multiply(rel(A, target.root)), face = new THREE.Matrix4().makeTranslation(gap, 0, 0).multiply(new THREE.Matrix4().makeRotationX(roll)).multiply(new THREE.Matrix4().makeRotationY(Math.PI));
  const m = a.multiply(face).multiply(rel(B, craft.root).invert()); const p = new THREE.Vector3(), s = new THREE.Vector3(); m.decompose(p, craft.root.quaternion, s); return p.add(targetPos);
}
