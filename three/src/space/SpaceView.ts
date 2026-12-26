import * as THREE from 'three';
import * as G from './shaders';

/**
 * Real space, in metres. All positions are ordinary double-precision vectors; everything is re-based on the camera before it
 * reaches the graphics card (floating origin), planets are ray-traced in their own frame (no polygons, no depth buffer), and
 * near objects get a depth range fitted to them each frame. Radiance 1 = white matt surface in full sunlight at 1 AU.
 */
export interface SpaceObject { object: THREE.Object3D; position: THREE.Vector3; radius: number; /** mean reflectance, for when it is smaller than a pixel */ albedo: number }
export interface BodyState { visible: boolean; position: THREE.Vector3; readonly radius: number; /** body to world: +Y north pole, +X longitude 0, -Z 90 E */ rotation: THREE.Quaternion }
export type BodyName = 'earth' | 'moon';
export interface Look {
  exposure: number; grain: number; vignette: number; bloom: number; glare: number; contrast: number; saturation: number;
  /** 0 = ordinary camera; otherwise the size in screen pixels of one pixel of a long-lens monochrome sensor */ telescope: number;
  /** how bright the stars, Milky Way, city lights and airglow are against sunlit things. Real ratio is about 1e-6: these are film-friendly. */
  stars: number; milkyWay: number; cityLights: number; airglow: number; /** faint blue fill on the night side of Earth */ moonlight: number;
  /** of the finished picture: 1 = no colour; bands that slip, 0..1; brightness */ grey: number; tear: number; dim: number;
}
export interface SpaceViewOptions { assets?: string; samples?: number; shadowSize?: number; /** cube size of the reflected-planet light */ envSize?: number; /** '1k' = only the small maps of the Earth */ earth?: '1k' | '4k' }

/** Runs `f` and leaves the shared renderer exactly as it was: the deck draws with the same one. */
export function keepRenderer<T>(r: THREE.WebGLRenderer, f: () => T): T {
  const rt = r.getRenderTarget(), face = r.getActiveCubeFace(), mip = r.getActiveMipmapLevel(), c = r.getClearColor(new THREE.Color()), a = r.getClearAlpha(), { autoClear, autoClearColor, autoClearDepth, autoClearStencil, toneMapping, toneMappingExposure, outputColorSpace } = r, { enabled, type, autoUpdate, needsUpdate } = r.shadowMap;
  try { return f(); } finally { Object.assign(r, { autoClear, autoClearColor, autoClearDepth, autoClearStencil, toneMapping, toneMappingExposure, outputColorSpace }); Object.assign(r.shadowMap, { enabled, type, autoUpdate, needsUpdate }); r.setClearColor(c, a); r.setRenderTarget(rt, face, mip); }
}

const RE = 6371000, RM = 1737400, SUN_R = 0.004652;
const PI = Math.PI;

function buildLut(): THREE.DataTexture {
  const W = 256, H = 64, R = 6371, px = new Float32Array(W * H * 4);
  const BR = [5.802e-3, 13.558e-3, 33.1e-3], BO = [0.65e-3, 1.881e-3, 0.085e-3];
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const h = 80 * (j / (H - 1)) ** 2, r = R + h, mh = -Math.sqrt(Math.max(0, 1 - (R / r) ** 2)), mu = mh + (1 - mh) * (i / (W - 1)) ** 2;
    const b = r * mu, len = -b + Math.sqrt(Math.max(0, b * b - r * r + (R + 90) ** 2)); let dr = 0, dm = 0, doz = 0; const N = 48;
    for (let k = 0; k < N; k++) { const u = (k + 0.5) / N, t = len * u, hh = Math.max(0, Math.sqrt(r * r + t * t + 2 * r * mu * t) - R), ds = len / N; dr += Math.exp(-hh / 8) * ds; dm += Math.exp(-hh / 1.2) * ds; doz += Math.max(0, 1 - Math.abs(hh - 25) / 15) * ds; }
    for (let c = 0; c < 3; c++) px[(j * W + i) * 4 + c] = Math.exp(-(BR[c]! * dr + 4.44e-3 * dm + BO[c]! * doz)); px[(j * W + i) * 4 + 3] = 1;
  }
  const half = new Uint16Array(px.length); for (let i = 0; i < px.length; i++) half[i] = THREE.DataUtils.toHalfFloat(px[i]!);
  const t = new THREE.DataTexture(half, W, H, THREE.RGBAFormat, THREE.HalfFloatType); t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return t;
}

type U = Record<string, THREE.IUniform>;
interface Body extends BodyState { mesh: THREE.Mesh; u: U; proxy: number }

export class SpaceView {
  readonly renderer: THREE.WebGLRenderer;
  /** near things live here (ships, stations). Lights in it: one Sun with shadow. Add extra lamps yourself, sparingly. */
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(40, 1, 1, 1e5);
  /** camera position in metres; `camera.position` itself always stays at zero */
  readonly eye = new THREE.Vector3();
  /** unit vector toward the Sun */
  readonly sun = new THREE.Vector3(1, 0, 0);
  readonly bodies: Record<BodyName, BodyState>;
  readonly objects: SpaceObject[] = [];
  readonly look: Look = { exposure: 2.2, grain: 0.018, vignette: 0.35, bloom: 0.035, glare: 1, contrast: 1.38, saturation: 1.1, telescope: 0, stars: 0.3, milkyWay: 0.008, cityLights: 0.16, airglow: 0.026, moonlight: 0.010, grey: 0, tear: 0, dim: 1 };
  readonly sunLight = new THREE.DirectionalLight(0xffffff, PI);
  /** object the shadow map is fitted to; default: the nearest */
  shadowFocus: SpaceObject | null = null;
  time = 0;
  /** Where the middle of the lens points in the picture, -1..1 each way. */
  readonly shift = new THREE.Vector2();
  /** Tallest picture drawn inside; a bigger window is scaled up from it. */
  maxRows = 4096;

  /** Sky and planets: directions only, no depth. Things added here are drawn by renderOrder (planets are 10 and 11). */
  readonly far = new THREE.Scene();
  private farCam = new THREE.PerspectiveCamera();
  private b: Record<BodyName, Body>;
  private stars!: THREE.Points; private sky: THREE.Mesh; private sunMesh: THREE.Mesh; private skyU: U; private starU: U; private specks: THREE.Points; private speckU: U;
  private hdr: THREE.WebGLRenderTarget; private chain: THREE.WebGLRenderTarget[] = [];
  private quad: THREE.Mesh; private quadScene = new THREE.Scene(); private quadCam = new THREE.Camera(); private down: THREE.ShaderMaterial; private out: THREE.ShaderMaterial;
  private envCube: THREE.WebGLCubeRenderTarget; private envCam: THREE.CubeCamera; private pmrem: THREE.PMREMGenerator; private envRt: THREE.WebGLRenderTarget | null = null; private envKey = '';
  private samples: number; private lutTex = buildLut(); private assets: string; private small: string; private size = new THREE.Vector2();
  private lampU = { uPixel: { value: 0.001 }, uDpr: { value: 1 } };
  readonly skyRotation = new THREE.Matrix3();

  constructor(renderer: THREE.WebGLRenderer, o: SpaceViewOptions = {}) {
    this.renderer = renderer; this.assets = o.assets ?? './assets/space/'; this.small = `_${o.earth ?? '4k'}`; this.samples = o.samples ?? 4;
    this.hdr = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: this.samples, depthBuffer: true });
    // Earth's axis is tilted against the ecliptic; the star map is equatorial. World axes here: equatorial (+Y celestial north).
    const add = { transparent: true, depthTest: false, depthWrite: false } as const;
    this.skyU = { tMilky: { value: null }, uGain: { value: 0 }, uToSky: { value: new THREE.Matrix3() } };
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(10, 24, 12), new THREE.ShaderMaterial({ vertexShader: G.skyVert, fragmentShader: G.skyFrag, uniforms: this.skyU, side: THREE.BackSide, depthTest: false, depthWrite: false }));
    this.starU = { uGain: { value: 0 }, uSize: { value: 2.4 }, uFromSky: { value: new THREE.Matrix3() } };
    this.sunMesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({ vertexShader: 'varying vec2 vP; void main(){ vP=position.xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); gl_Position.z=0.0; }', fragmentShader: G.sunFrag, uniforms: { uGain: { value: 30000 } }, ...add, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
    this.sky.renderOrder = 0; this.sunMesh.renderOrder = 2; this.sky.frustumCulled = this.sunMesh.frustumCulled = false;
    this.far.add(this.sky, this.sunMesh);
    const body = (radius: number, frag: string, proxy: number, extra: U, order: number): Body => {
      const u: U = { uCentre: { value: new THREE.Vector3() }, uProxy: { value: proxy }, uO: { value: new THREE.Vector3() }, uToBody: { value: new THREE.Matrix3() }, uSun: { value: new THREE.Vector3() }, uKm: { value: radius / 1000 }, uPixel: { value: 0.001 }, ...extra };
      const mesh = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 4), new THREE.ShaderMaterial({ vertexShader: G.bodyVert, fragmentShader: frag, uniforms: u, ...add, side: THREE.BackSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }));
      mesh.frustumCulled = false; mesh.renderOrder = order; mesh.visible = false; this.far.add(mesh);
      return { visible: false, position: new THREE.Vector3(), radius, rotation: new THREE.Quaternion(), mesh, u, proxy };
    };
    const n = (): THREE.IUniform => ({ value: null });
    this.b = {
      earth: body(RE, G.earthFrag, 1.022, { tDay: n(), tNight: n(), tCloud: n(), tWater: n(), tDetail: n(), tLut: { value: this.lutTex }, uNightGain: { value: 0 }, uAirglow: { value: 0 }, uDetail: { value: 0 }, uClouds: { value: 1 }, uMoonlight: { value: new THREE.Vector3() } }, 10),
      moon: body(RM, G.moonFrag, 1.014, { tColor: n(), tHeight: n(), tSx: n(), tSy: n(), tDetail: n(), uRelief: { value: 0 }, uShineDir: { value: new THREE.Vector3(1, 0, 0) }, uShine: { value: new THREE.Vector3() }, uAlbedo: { value: 0.27 } }, 10),
    };
    this.bodies = this.b;
    this.speckU = { uGain: { value: 1 }, uSize: { value: 2 }, uFromSky: { value: new THREE.Matrix3() } };
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(48), 3)); sg.setAttribute('mag', new THREE.BufferAttribute(new Float32Array(16), 1)); sg.setAttribute('tint', new THREE.BufferAttribute(new Float32Array(48).fill(1), 3)); sg.setDrawRange(0, 0);
    this.specks = new THREE.Points(sg, new THREE.ShaderMaterial({ vertexShader: G.starVert, fragmentShader: G.starFrag, uniforms: this.speckU, ...add, blending: THREE.AdditiveBlending })); this.specks.frustumCulled = false; this.specks.renderOrder = 50; this.far.add(this.specks);

    const L = this.sunLight; L.castShadow = true; L.shadow.mapSize.setScalar(o.shadowSize ?? 2048); L.shadow.bias = -0.0002; L.shadow.normalBias = 0.04; L.shadow.radius = 1.2;
    this.scene.add(L, L.target);
    this.envCube = new THREE.WebGLCubeRenderTarget(o.envSize ?? 64, { type: THREE.HalfFloatType }); this.envCam = new THREE.CubeCamera(0.1, 1000, this.envCube); this.pmrem = new THREE.PMREMGenerator(renderer);

    const tri = new THREE.BufferGeometry(); tri.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)); tri.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));
    this.down = new THREE.ShaderMaterial({ vertexShader: G.quadVert, fragmentShader: G.downFrag, uniforms: { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uClamp: { value: 40 } }, depthTest: false, depthWrite: false });
    this.out = new THREE.ShaderMaterial({ vertexShader: G.quadVert, fragmentShader: G.outFrag, depthTest: false, depthWrite: false, uniforms: { tHdr: n(), tB1: n(), tB2: n(), tB3: n(), uExposure: { value: 1 }, uBloom: { value: 0 }, uGrain: { value: 0 }, uVignette: { value: 0 }, uTime: { value: 0 }, uAspect: { value: 1 }, uGlare: { value: 1 }, uContrast: { value: 1 }, uSaturation: { value: 1 }, uTele: { value: 0 }, uGrey: { value: 0 }, uTear: { value: 0 }, uDim: { value: 1 }, uSunPx: { value: 1 }, uSunUv: { value: new THREE.Vector3() }, uRes: { value: new THREE.Vector2() }, uLinearOut: { value: false } } });
    this.quad = new THREE.Mesh(tri, this.down); this.quad.frustumCulled = false; this.quadScene.add(this.quad);
    for (let i = 0; i < 3; i++) this.chain.push(new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false }));
  }

  /** Loads planets and sky. Pass which bodies this scene needs; more can be loaded later. */
  async load(which: readonly BodyName[] = ['earth', 'moon'], sky = true): Promise<void> {
    const tl = new THREE.TextureLoader(), A = this.assets, an = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    const tex = async (n: string, colour: boolean, gray: boolean, repeat = false): Promise<THREE.Texture> => {
      const t = await tl.loadAsync(`${A}${n}.webp`); if (colour) t.colorSpace = THREE.SRGBColorSpace; if (gray) t.format = THREE.RedFormat;
      t.wrapS = THREE.RepeatWrapping; if (repeat) t.wrapT = THREE.RepeatWrapping; t.anisotropy = an; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; return t;
    };
    // the small map first, then the big one in its place, one after another so that the picture never stops
    const jobs: Promise<void>[] = []; const put = (u: U, k: string, n: string, colour: boolean, gray: boolean, repeat = false, big = n): void => {
      if (u[k]!.value) return; const set = (t: THREE.Texture): void => { const old = u[k]!.value as THREE.Texture | null; u[k]!.value = t; old?.dispose(); };
      jobs.push(tex(`${n}_1k`, colour, gray, repeat).then((t) => { set(t); if (this.small !== '_1k' || !n.startsWith('earth')) this.later.push(async () => { const t2 = await tex(big, colour, gray, repeat); await new Promise((f) => setTimeout(f, 60)); this.renderer.initTexture(t2); set(t2); }); }));
    };
    if (which.includes('earth')) { const u = this.b.earth.u, s = this.small; put(u, 'tDay', 'earth_day', true, false, false, `earth_day${s}`); put(u, 'tNight', 'earth_night', false, true, false, `earth_night${s}`); put(u, 'tCloud', 'earth_cloud', false, true, false, `earth_cloud${s}`); put(u, 'tWater', 'earth_water', false, true, false, `earth_water${s}`); put(u, 'tDetail', 'cloud_detail', false, false, true); }
    if (which.includes('moon')) { const u = this.b.moon.u; put(u, 'tColor', 'moon_color', true, false); put(u, 'tSx', 'moon_slope_x', false, true); put(u, 'tSy', 'moon_slope_y', false, true); put(u, 'tHeight', 'moon_height', false, true); put(u, 'tDetail', 'moon_detail', false, false, true); }
    if (sky && !this.starry) { this.starry = true; // nobody waits for them
      void fetch(`${A}stars.bin`).then((r) => r.arrayBuffer()).then((buf) => {
        const n = buf.byteLength / 12, dv = new DataView(buf), p = new Float32Array(n * 3), m = new Float32Array(n), c = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) { for (let k = 0; k < 3; k++) { p[i * 3 + k] = dv.getInt16(i * 12 + k * 2, true) / 32767; c[i * 3 + k] = dv.getUint8(i * 12 + 8 + k) / 255; } m[i] = dv.getUint16(i * 12 + 6, true) / 4000; }
        const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('mag', new THREE.BufferAttribute(m, 1)); g.setAttribute('tint', new THREE.BufferAttribute(c, 3));
        this.stars = new THREE.Points(g, new THREE.ShaderMaterial({ vertexShader: G.starVert, fragmentShader: G.starFrag, uniforms: this.starU, transparent: true, depthTest: false, depthWrite: false, blending: THREE.AdditiveBlending })); this.stars.frustumCulled = false; this.stars.renderOrder = 1; this.far.add(this.stars);
      }).catch(() => { this.starry = false; });
    }
    await Promise.all(jobs); this.envKey = '';
  }
  private readonly later: (() => Promise<void>)[] = []; private fetching = false; private starry = false;
  /** Fetches the big maps that are still missing. Call it once the first picture is on. */
  sharpen(): void { if (this.fetching) return; const f = this.later.shift(); if (!f) return; this.fetching = true; void f().catch(() => undefined).then(() => { this.fetching = false; this.sharpen(); }); }

  add(object: THREE.Object3D, position: THREE.Vector3, albedo = 0.45): SpaceObject {
    object.position.set(0, 0, 0); object.updateMatrixWorld(true); const s = new THREE.Box3().setFromObject(object).getBoundingSphere(new THREE.Sphere());
    const o: SpaceObject = { object, position: position.clone(), radius: s.radius + s.center.length(), albedo }; this.objects.push(o); this.scene.add(object); return o;
  }
  remove(o: SpaceObject): void { const i = this.objects.indexOf(o); if (i >= 0) this.objects.splice(i, 1); this.scene.remove(o.object); }

  /** Lamps as point sources: [position, colour, radiant power (1 = clearly visible at 1 km in daylight exposure), facing or zero, lens size in metres] */
  lamps(list: readonly { p: THREE.Vector3; color: THREE.Color; power: number; face?: THREE.Vector3; size?: number }[]): THREE.Points {
    const n = list.length, g = new THREE.BufferGeometry(), f = (k: number, fn: (i: number) => number[]): THREE.BufferAttribute => new THREE.BufferAttribute(new Float32Array(Array.from({ length: n }, (_, i) => fn(i)).flat()), k);
    g.setAttribute('position', f(3, (i) => list[i]!.p.toArray())); g.setAttribute('color', f(3, (i) => list[i]!.color.toArray())); g.setAttribute('power', f(1, (i) => [list[i]!.power])); g.setAttribute('face', f(3, (i) => list[i]!.face?.toArray() ?? [0, 0, 0])); g.setAttribute('size', f(1, (i) => [list[i]!.size ?? 0.12]));
    const p = new THREE.Points(g, new THREE.ShaderMaterial({ vertexShader: G.lampVert, fragmentShader: G.lampFrag, uniforms: this.lampU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })); p.frustumCulled = false; return p;
  }

  /** Direct sunlight at a point: colour and strength after planets (and Earth's air) took their part. */
  sunAt(p: THREE.Vector3, out = new THREE.Color()): THREE.Color {
    out.setRGB(1, 0.97, 0.93); const v = new THREE.Vector3();
    for (const k of ['earth', 'moon'] as const) {
      const b = this.b[k]; if (!b.visible) continue; v.copy(b.position).sub(p); const along = v.dot(this.sun); if (along <= 0) continue;
      const miss = Math.sqrt(Math.max(0, v.lengthSq() - along * along)) - b.radius, w = along * SUN_R; const seen = THREE.MathUtils.smoothstep(miss, -w, w); out.multiplyScalar(seen);
      if (k === 'earth' && miss < 90000) { const h = Math.max(miss, 0) / 1000, s = Math.sqrt(2 * PI * 6371 * 8), sm = Math.sqrt(2 * PI * 6371 * 1.2), r = Math.exp(-h / 8) * s, m = 4.44e-3 * Math.exp(-h / 1.2) * sm, oz = Math.exp(-(((h - 25) / 12) ** 2)) * 500; out.r *= Math.exp(-(5.802e-3 * r + m + 0.65e-3 * oz)); out.g *= Math.exp(-(13.558e-3 * r + m + 1.881e-3 * oz)); out.b *= Math.exp(-(33.1e-3 * r + m)); }
    }
    return out;
  }

  private uploadBody(b: Body, eye: THREE.Vector3, pixel: number): void {
    b.mesh.visible = b.visible; if (!b.visible) return; const u = b.u, inv = 1 / b.radius;
    (u.uCentre!.value as THREE.Vector3).copy(b.position).sub(eye).multiplyScalar(inv);
    const q = b.rotation.clone().invert(); (u.uToBody!.value as THREE.Matrix3).setFromMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(q));
    (u.uO!.value as THREE.Vector3).copy(eye).sub(b.position).multiplyScalar(inv).applyQuaternion(q); (u.uSun!.value as THREE.Vector3).copy(this.sun).applyQuaternion(q); u.uPixel!.value = pixel;
  }
  private uploadFar(eye: THREE.Vector3, pixel: number, env: boolean): void {
    const e = this.b.earth, m = this.b.moon; this.uploadBody(e, eye, pixel); this.uploadBody(m, eye, pixel);
    const de = e.position.distanceTo(eye), dm = m.position.distanceTo(eye); e.mesh.renderOrder = de > dm ? 10 : 11; m.mesh.renderOrder = de > dm ? 11 : 10;
    const L = this.look; e.u.uNightGain!.value = L.cityLights; e.u.uAirglow!.value = L.airglow; (e.u.uMoonlight!.value as THREE.Vector3).set(0.7, 0.85, 1.15).multiplyScalar(L.moonlight); e.u.uDetail!.value = env ? 0 : 1 - THREE.MathUtils.smoothstep((de - RE) * pixel / 0.0008, 2e6, 9e6);
    m.u.uRelief!.value = !env && dm - RM < 4e6 * (0.0008 / pixel) ? 1 : 0;
    if (e.visible && m.visible) { const d = e.position.clone().sub(m.position), l = d.length(); d.divideScalar(l); const ph = 0.5 - 0.5 * d.dot(this.sun); (m.u.uShineDir!.value as THREE.Vector3).copy(d).applyQuaternion(m.rotation.clone().invert()); (m.u.uShine!.value as THREE.Vector3).set(0.75, 0.9, 1.15).multiplyScalar(0.3 * (RE / l) ** 2 * ph * PI); }
  }
  private updateEnv(): void {
    const key = [this.sun, ...(['earth', 'moon'] as const).filter((k) => this.b[k].visible).map((k) => this.eye.clone().sub(this.b[k].position).multiplyScalar(1 / Math.max(1000, this.eye.distanceTo(this.b[k].position) - this.b[k].radius)))].map((v) => v.toArray().map((x) => Math.round(x * 40)).join()).join('|');
    if (key === this.envKey) return; this.envKey = key;
    const v = [this.sky.visible, this.stars?.visible, this.sunMesh.visible]; this.sky.visible = this.sunMesh.visible = this.specks.visible = false; if (this.stars) this.stars.visible = false;
    this.uploadFar(this.eye, PI / 2 / this.envCube.width, true); this.renderer.setClearColor(0, 1); this.envCam.update(this.renderer, this.far);
    const old = this.envRt; this.envRt = this.pmrem.fromCubemap(this.envCube.texture); old?.dispose(); this.scene.environment = this.envRt.texture;
    this.sky.visible = v[0]!; this.sunMesh.visible = v[2]!; this.specks.visible = true; if (this.stars) this.stars.visible = v[1]!;
  }

  /** Edge smoothing, 0 to 4 samples. */
  setSamples(n: number): void { if (n !== this.samples) { this.samples = n; this.hdr.dispose(); this.hdr.samples = n; } }
  setShadowSize(n: number): void { const s = this.sunLight.shadow; if (s.mapSize.x !== n) { s.mapSize.setScalar(n); s.map?.dispose(); s.map = null; } }
  /** Planet and sky maps that are loaded. */
  textures(): THREE.Texture[] { return [this.b.earth.u, this.b.moon.u, this.skyU].flatMap((u) => Object.values(u)).map((v): unknown => v.value).filter((t): t is THREE.Texture => t instanceof THREE.Texture && t !== this.lutTex); }
  /** Frees graphics memory. Everything stays usable: it is uploaded again when it is next drawn. */
  release(): void { for (const t of this.textures()) t.dispose(); this.hdr.dispose(); this.hdr.setSize(4, 4); for (const c of this.chain) c.setSize(4, 4); const s = this.sunLight.shadow; s.map?.dispose(); s.map = null; }
  /** Builds the shader programs without stopping the page. */
  compile(): Promise<unknown> { return keepRenderer(this.renderer, () => { this.setState(); this.renderer.setRenderTarget(this.hdr); const see = this.objects.map((o) => o.object.visible); for (const o of this.objects) o.object.visible = true; this.updateEnv(); this.renderer.setRenderTarget(this.hdr); const p = this.renderer.compileAsync(this.scene, this.camera); this.objects.forEach((o, i) => { o.object.visible = see[i]!; }); return p; }); }
  private setState(): void { const r = this.renderer; r.toneMapping = THREE.NoToneMapping; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.shadowMap.autoUpdate = true; r.autoClear = true; r.autoClearColor = r.autoClearDepth = true; }

  /** Draws one frame to the screen, or to `target` (then the result is linear, already tone-mapped). The renderer is left as it was. */
  render(target: THREE.WebGLRenderTarget | null = null): void { keepRenderer(this.renderer, () => { this.setState(); this.draw(target); }); }
  private lens(c: THREE.PerspectiveCamera): void { c.updateProjectionMatrix(); c.projectionMatrix.elements[8] = c.projectionMatrix.elements[8]! - this.shift.x; c.projectionMatrix.elements[9] = c.projectionMatrix.elements[9]! - this.shift.y; c.projectionMatrixInverse.copy(c.projectionMatrix).invert(); c.updateMatrixWorld(); }
  private draw(target: THREE.WebGLRenderTarget | null): void {
    const r = this.renderer, cam = this.camera, L = this.look; if (target) this.size.set(target.width, target.height); else r.getDrawingBufferSize(this.size); { const k = Math.min(1, this.maxRows / this.size.y); this.size.multiplyScalar(k).round(); } const { x: w, y: h } = this.size;
    if (this.hdr.width !== w || this.hdr.height !== h) { this.hdr.setSize(w, h); let q = 2; for (const c of this.chain) { c.setSize(Math.max(1, w >> q), Math.max(1, h >> q)); q += 1; } }
    cam.aspect = w / h; cam.position.set(0, 0, 0); this.sun.normalize(); const pixel = 2 * Math.tan(cam.fov * PI / 360) / h; const dpr = h / 900; r.autoClear = false;
    const shadowAuto = r.shadowMap.autoUpdate; this.updateEnv();

    this.uploadFar(this.eye, pixel, false);
    this.skyU.uGain!.value = L.milkyWay; this.starU.uGain!.value = L.stars; this.starU.uSize!.value = 2.3 * Math.max(1, dpr); this.lampU.uPixel.value = pixel; this.lampU.uDpr.value = Math.max(1, dpr);
    (this.starU.uFromSky!.value as THREE.Matrix3).copy(this.skyRotation).transpose(); (this.skyU.uToSky!.value as THREE.Matrix3).copy(this.skyRotation);
    this.sunMesh.position.copy(this.sun).multiplyScalar(100); this.sunMesh.scale.setScalar(SUN_R * 100); this.sunMesh.lookAt(0, 0, 0);
    // near things
    let lo = Infinity, hi = 0; let near: SpaceObject | null = null, nd = Infinity, sp = 0; const sg = this.specks.geometry, spos = sg.attributes.position as THREE.BufferAttribute, smag = sg.attributes.mag as THREE.BufferAttribute; const tmp = new THREE.Vector3();
    for (const o of this.objects) {
      o.object.position.copy(o.position).sub(this.eye); const d = o.object.position.length(); const sizePx = o.radius / d / pixel;
      if (sizePx < 1.4 && sp < 16) { // smaller than a pixel: one correct point of light instead of a flickering triangle
        tmp.copy(o.object.position).normalize(); spos.setXYZ(sp, tmp.x, tmp.y, tmp.z); const ph = Math.max(0.02, 0.5 - 0.5 * tmp.dot(this.sun)); const f = o.albedo * ph * this.sunAt(o.position).g * 0.35 * sizePx * sizePx; smag.setX(sp, -2.5 / 0.86 * Math.log10(Math.max(f, 1e-9))); sp++; o.object.visible = false; continue;
      }
      o.object.visible = true; lo = Math.min(lo, d - o.radius); hi = Math.max(hi, d + o.radius); if (d < nd) { nd = d; near = o; }
    }
    sg.setDrawRange(0, sp); spos.needsUpdate = smag.needsUpdate = true;
    const focus = this.shadowFocus ?? near;
    if (focus) { const s = focus.radius * 1.02, L2 = this.sunLight, sc = L2.shadow.camera; L2.target.position.copy(focus.object.position); L2.position.copy(focus.object.position).addScaledVector(this.sun, s * 2); sc.left = sc.bottom = -s; sc.right = sc.top = s; sc.near = s * 0.5; sc.far = s * 3.5; sc.updateProjectionMatrix(); L2.shadow.normalBias = s / 2048 * 1.8; this.sunAt(focus.position, L2.color); }
    const fc = this.farCam; fc.fov = cam.fov; fc.aspect = cam.aspect; fc.near = 0.01; fc.far = 1000; fc.zoom = cam.zoom; fc.quaternion.copy(cam.quaternion); this.lens(fc);
    r.setRenderTarget(this.hdr); r.setClearColor(0, 1); r.clear(true, true, true); r.shadowMap.autoUpdate = false; r.render(this.far, fc); r.shadowMap.autoUpdate = shadowAuto;
    if (near || this.objects.length === 0) { cam.near = Math.max(0.15, Math.min(lo * 0.9, 5e5)); if (!isFinite(cam.near)) cam.near = 0.15; cam.far = Math.max(cam.near * 4, hi * 1.05, 100); this.lens(cam); r.clearDepth(); r.render(this.scene, cam); }
    // camera
    const q = this.quad; q.material = this.down; let src: THREE.WebGLRenderTarget = this.hdr; for (const c of this.chain) { this.down.uniforms.tSrc!.value = src.texture; (this.down.uniforms.uTexel!.value as THREE.Vector2).set(1 / src.width, 1 / src.height); r.setRenderTarget(c); r.render(this.quadScene, this.quadCam); src = c; }
    this.develop(target);
    r.setRenderTarget(target); r.render(this.quadScene, this.quadCam);
  }
  /** Sets the last step up. */
  private develop(target: THREE.WebGLRenderTarget | null): void {
    const u = this.out.uniforms, L = this.look, cam = this.camera, fc = this.farCam, { width: w, height: h } = this.hdr, pixel = 2 * Math.tan(cam.fov * PI / 360) / h; this.quad.material = this.out; u.tHdr!.value = this.hdr.texture; u.tB1!.value = this.chain[0]!.texture; u.tB2!.value = this.chain[1]!.texture; u.tB3!.value = this.chain[2]!.texture;
    u.uExposure!.value = L.exposure; u.uBloom!.value = L.bloom; u.uGrain!.value = L.grain; u.uVignette!.value = L.vignette; u.uGlare!.value = L.glare; u.uContrast!.value = L.contrast; u.uSaturation!.value = L.saturation; u.uTele!.value = L.telescope; u.uTime!.value = this.time; u.uAspect!.value = w / h; (u.uRes!.value as THREE.Vector2).set(w, h); u.uLinearOut!.value = target !== null; u.uGrey!.value = L.grey; u.uTear!.value = L.tear; u.uDim!.value = L.dim;
    const s = new THREE.Vector3().copy(this.sun).multiplyScalar(100).applyMatrix4(fc.matrixWorldInverse); const front = s.z < 0; s.applyMatrix4(fc.projectionMatrix); (u.uSunUv!.value as THREE.Vector3).set(s.x * 0.5 + 0.5, s.y * 0.5 + 0.5, front && Math.abs(s.x) < 2 && Math.abs(s.y) < 2 ? 1 : 0); u.uSunPx!.value = SUN_R / pixel;
  }
  /** The last picture once more, with the present `look`: a frozen frame that fades. */
  again(): void { keepRenderer(this.renderer, () => { this.setState(); this.renderer.autoClear = false; this.develop(null); this.renderer.setRenderTarget(null); this.renderer.render(this.quadScene, this.quadCam); }); }
  /** After a lost context: what was drawn into textures has to be drawn again. */
  stale(): void { this.envKey = ''; }

  dispose(): void { this.hdr.dispose(); for (const c of this.chain) c.dispose(); this.envCube.dispose(); this.envRt?.dispose(); this.pmrem.dispose(); this.lutTex.dispose(); for (const b of Object.values(this.b)) { for (const v of Object.values(b.u)) if (v.value instanceof THREE.Texture) v.value.dispose(); b.mesh.geometry.dispose(); (b.mesh.material as THREE.Material).dispose(); } (this.skyU.tMilky!.value as THREE.Texture | null)?.dispose(); this.stars?.geometry.dispose(); }
}

export const EARTH_RADIUS = RE, MOON_RADIUS = RM;
/** Unit vector for a latitude/longitude (degrees) in a body's own frame. */
export function latLon(lat: number, lon: number): THREE.Vector3 { const a = lat * PI / 180, o = lon * PI / 180; return new THREE.Vector3(Math.cos(a) * Math.cos(o), Math.sin(a), -Math.cos(a) * Math.sin(o)); }
/** Camera orientation looking along `dir` with `up` toward the top of the picture. */
export function look(dir: THREE.Vector3, up: THREE.Vector3, out = new THREE.Quaternion()): THREE.Quaternion { return out.setFromRotationMatrix(new THREE.Matrix4().lookAt(new THREE.Vector3(), dir, up)); }
