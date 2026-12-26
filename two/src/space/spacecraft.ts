import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import type { SpaceView } from './SpaceView';

/** Forward is +X, up is +Y, metres. */
export type CraftName = 'hauler' | 'tanker' | 'longhaul' | 'tug' | 'station';
export interface Craft {
  root: THREE.Group; name: CraftName; radius: number;
  /** named places: dock_main (local +X points out of the port), dock_*, flood_*, engine_*, nav_*, strobe_*, tip_* */
  nodes: Map<string, THREE.Object3D>;
  /** call every frame: strobes and steady lights */ update(time: number): void;
  /** 0..1: navigation lights and strobes */ lights: number;
  /** cabin windows, radiance */ windows: number;
  /** work lamps that wash the hull: real spot lights at the flood_ places, no shadows. 0 removes them from the lighting. */ floods: number;
}
interface GwMat { c: string; r: string; n?: string; mask: boolean }

/** Shared hull materials: one set of textures for every ship. */
export class HullMaterials {
  private cache = new Map<string, Promise<THREE.Material>>(); private tex = new Map<string, Promise<THREE.Texture>>(); private gw: Promise<Record<string, GwMat>> | null = null; private tl = new THREE.TextureLoader();
  constructor(private base: string, private aniso = 8) {}
  private t(n: string, colour = false): Promise<THREE.Texture> {
    let p = this.tex.get(n); if (!p) { p = this.tl.loadAsync(`${this.base}mat/${n}.webp`).then((t) => { t.flipY = false; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = this.aniso; if (colour) t.colorSpace = THREE.SRGBColorSpace; if (n.startsWith('sc_') && !n.startsWith('sc_decal')) t.repeat.set(64, 64); /* hull coordinates are stored divided by 64 */ return t; }); this.tex.set(n, p); } return p;
  }
  /** Vertex colour: red = ambient occlusion (dims only reflected light), green = grime and soot (darkens the paint). */
  private patch(m: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
    m.vertexColors = true; m.onBeforeCompile = (s) => {
      s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', 'float vAo = vColor.r; diffuseColor.rgb *= vColor.g * mix(vec3(0.93, 0.86, 0.76), vec3(1.0), clamp(vColor.g, 0.0, 1.0));')
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = clamp(roughnessFactor + (1.0 - vColor.g) * 0.35, 0.05, 1.0);')
        .replace('#include <aomap_fragment>', 'reflectedLight.indirectDiffuse *= vAo; reflectedLight.indirectSpecular *= clamp(vAo * vAo + 0.1, 0.0, 1.0); reflectedLight.directSpecular *= 0.35 + 0.65 * vAo;');
    }; m.customProgramCacheKey = () => 'hull'; return m;
  }
  get(name: string): Promise<THREE.Material> { let p = this.cache.get(name); if (!p) { p = this.make(name); this.cache.set(name, p); } return p; }
  private async make(name: string): Promise<THREE.Material> {
    const M = (o: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial => { const m = this.patch(new THREE.MeshStandardMaterial(o)); m.name = name; return m; };
    if (name.startsWith('gw_')) {
      this.gw ??= fetch(`${this.base}mat/gateway.json`).then((r) => r.json() as Promise<Record<string, GwMat>>); const g = (await this.gw)[name]; if (!g) return M({ color: 0x9a978f, roughness: 0.6 });
      const [c, r, n] = await Promise.all([this.t(g.c, true), this.t(g.r), g.n ? this.t(g.n) : null]); return M({ map: c, roughnessMap: r, metalnessMap: r, roughness: 1, metalness: 1, side: THREE.DoubleSide, ...(n ? { normalMap: n } : {}), ...(g.mask ? { alphaTest: 0.5 } : {}) });
    }
    if (name === 'sc_window') return new THREE.MeshStandardMaterial({ name, color: 0x050505, roughness: 0.12, emissive: new THREE.Color(1, 0.72, 0.42), emissiveIntensity: 0.6 });
    if (name === 'sc_yellow') return M({ color: 0x8a6a22, roughness: 0.55 });
    if (name === 'sc_decal') { const c = await this.t('sc_decal_c', true); return M({ map: c, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, roughness: 0.6 }); }
    const hasN = name !== 'sc_solar'; const [c, r, n] = await Promise.all([this.t(`${name}_c`, true), this.t(`${name}_r`), hasN ? this.t(`${name}_n`) : null]);
    const k = name === 'sc_foil' ? 0.95 : name === 'sc_mli' ? 0.8 : 0.9;
    return M({ map: c, roughnessMap: r, metalnessMap: r, roughness: 1, metalness: 1, ...(n ? { normalMap: n, normalScale: new THREE.Vector2(k, k) } : {}) });
  }
}

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
/** Loads one craft. Materials are shared through `lib`; add the result with `view.add(craft.root, position)`. */
export async function loadCraft(view: SpaceView, lib: HullMaterials, name: CraftName, assets = './assets/space/'): Promise<Craft> {
  const g = await loader.loadAsync(`${assets}${name === 'station' ? 'station' : `ship_${name}`}.glb`); const root = new THREE.Group(); root.name = name; root.add(g.scene); root.updateMatrixWorld(true);
  const nodes = new Map<string, THREE.Object3D>(), windows: THREE.MeshStandardMaterial[] = []; const jobs: Promise<void>[] = [];
  g.scene.traverse((o) => { if (o instanceof THREE.Mesh) { const src = (o.material as THREE.Material).name; o.castShadow = o.receiveShadow = src !== 'sc_decal' && src !== 'sc_window'; if (src === 'sc_decal') o.receiveShadow = true; jobs.push(lib.get(src).then((m) => { if (src === 'sc_window') { m = m.clone(); windows.push(m as THREE.MeshStandardMaterial); } o.material = m; })); } else if (/^(dock|flood|engine|nav|strobe|tip)_/.test(o.name)) nodes.set(o.name, o); });
  await Promise.all(jobs);
  const steady: Parameters<SpaceView['lamps']>[0][number][] = [], flash: typeof steady = [], at = (o: THREE.Object3D): THREE.Vector3 => root.worldToLocal(o.getWorldPosition(new THREE.Vector3())), dir = (o: THREE.Object3D): THREE.Vector3 => new THREE.Vector3(1, 0, 0).applyQuaternion(o.getWorldQuaternion(new THREE.Quaternion()));
  for (const [k, o] of nodes) {
    const f = dir(o), p = at(o).addScaledVector(f, 0.15);
    if (/red$/.test(k)) steady.push({ p, face: f, color: new THREE.Color(1, 0.05, 0.02), power: 5, size: 0.10 }); else if (/green$/.test(k)) steady.push({ p, face: f, color: new THREE.Color(0.05, 1, 0.28), power: 4, size: 0.10 });
    else if (k === 'nav_white') steady.push({ p, face: f, color: new THREE.Color(1, 0.9, 0.75), power: 4, size: 0.10 }); else if (k.startsWith('strobe')) flash.push({ p, color: new THREE.Color(0.95, 0.97, 1), power: 60, size: 0.14 }); else if (k.startsWith('flood')) steady.push({ p, face: f, color: new THREE.Color(1, 0.93, 0.8), power: 10, size: 0.16 });
  }
  const spots: THREE.SpotLight[] = []; for (const [k, o] of nodes) if (k.startsWith('flood')) { const l = new THREE.SpotLight(0xffe2b8, 0, 90, 0.85, 0.7, 1.4), f = dir(o); l.position.copy(at(o)).addScaledVector(f, 0.5); l.target.position.copy(l.position).add(f); l.visible = false; root.add(l, l.target); spots.push(l); }
  const a = view.lamps(steady), b = view.lamps(flash); root.add(a, b); const s = new THREE.Box3().setFromObject(g.scene).getBoundingSphere(new THREE.Sphere());
  const base = [a, b].map((q) => (q.geometry.getAttribute('power').array as Float32Array).slice()); const setP = (q: THREE.Points, src: Float32Array, k: number): void => { const at2 = q.geometry.getAttribute('power') as THREE.BufferAttribute; for (let i = 0; i < src.length; i++) at2.setX(i, src[i]! * k); at2.needsUpdate = true; };
  const c: Craft = { root, name, radius: s.radius + s.center.length(), nodes, lights: 1, windows: 0.6, floods: 0, update(t) {
    for (const l of spots) { l.visible = c.floods > 0; l.intensity = 14 * c.floods; }
    setP(a, base[0]!, c.lights); const ph = ((t % 1.6) + 1.6) % 1.6, on = Math.exp(-((ph - 0.05) ** 2) / 0.0012) + 0.7 * Math.exp(-((ph - 0.22) ** 2) / 0.0012); b.visible = on > 0.01; setP(b, base[1]!, on * c.lights); for (const w of windows) w.emissiveIntensity = c.windows;
  } }; c.update(0.05); return c;
}
/** Places `craft` so that its port meets `target`'s port, `gap` metres apart along the port axis. Returns the world position for view.add. */
export function dock(craft: Craft, target: Craft, targetPos: THREE.Vector3, gap = 0, roll = 0, myPort = 'dock_main', itsPort = 'dock_main'): THREE.Vector3 {
  const A = target.nodes.get(itsPort), B = craft.nodes.get(myPort); if (!A || !B) throw new Error('no such port'); target.root.updateMatrixWorld(true); craft.root.updateMatrixWorld(true);
  const rel = (o: THREE.Object3D, r: THREE.Object3D): THREE.Matrix4 => r.matrixWorld.clone().invert().multiply(o.matrixWorld);
  const a = new THREE.Matrix4().makeRotationFromQuaternion(target.root.quaternion).multiply(rel(A, target.root)), face = new THREE.Matrix4().makeTranslation(gap, 0, 0).multiply(new THREE.Matrix4().makeRotationX(roll)).multiply(new THREE.Matrix4().makeRotationY(Math.PI));
  const m = a.multiply(face).multiply(rel(B, craft.root).invert()); const p = new THREE.Vector3(), s = new THREE.Vector3(); m.decompose(p, craft.root.quaternion, s); return p.add(targetPos);
}
