import * as THREE from 'three';
import type { Portrait } from '../game/contracts';
import { HULLS } from '../sim/files';
import type { FileKind, HullKind } from '../sim/types';
import { layout, markFor, models, SPECS } from './hulls';
import { FACTION, Pool, machineMaterial, studioLight } from './materials';

const WIDTH = 640, HEIGHT = 320;
const FINE = 2;                    // drawn this much larger, on top of multisampling: a still picture gets looked at
const TILT = (50 * Math.PI) / 180; // the battle's own camera angle
const FILL = 0.94;                 // how much of the picture the ship takes up
const NOWHERE = 99;                // a wipe front no hull reaches
const SLICE_MS = 4;                // model work between two breaths of the page
const KEPT = 48;                   // pictures to remember: every order of files is one, and a run makes hundreds
const LOADED_MS = 5000;            // by then whoever asked for a picture has loaded it

type Side = Parameters<Portrait>[2];
const LOOK: Record<Side, { faction: number; lamps: number; drained?: number }> = {
  mine: { faction: FACTION.you, lamps: 0.7 },
  freed: { faction: FACTION.freed, lamps: 0.88 },
  white: { faction: FACTION.white, lamps: 0.7 },
  grey: { faction: FACTION.neutral, lamps: 0, drained: 0.85 },      // a memory of a ship, machines and all
};

// The picture is light until here. Averaging happens on premultiplied light, so an edge pixel is half a ship and not half
// a ship over black; only then is it divided out, tone mapped the way the stage does it, and encoded.
const DEVELOP = /* glsl */`
  uniform sampler2D uMap;
  uniform float uDrained;
  vec3 neutral(vec3 c) {
    const float start = 0.76, desat = 0.15;
    float low = min(c.r, min(c.g, c.b));
    c -= low < 0.08 ? low - 6.25 * low * low : 0.04;
    float peak = max(c.r, max(c.g, c.b));
    if (peak < start) return c;
    float d = 1.0 - start, squeezed = 1.0 - d * d / (peak + d - start);
    c *= squeezed / peak;
    return mix(c, vec3(squeezed), 1.0 - 1.0 / (desat * (peak - squeezed) + 1.0));
  }
  void main() {
    vec4 sum = vec4(0.0);
    for (int y = 0; y < ${FINE}; y++) for (int x = 0; x < ${FINE}; x++) sum += texelFetch(uMap, ivec2(gl_FragCoord.xy) * ${FINE} + ivec2(x, y), 0);
    sum /= float(${FINE * FINE});
    if (sum.a < 0.002) { gl_FragColor = vec4(0.0); return; }
    vec3 c = sum.rgb / sum.a;
    c = mix(c, dot(c, vec3(0.3, 0.6, 0.1)) * vec3(0.62, 0.68, 0.78), uDrained);
    c = clamp(neutral(c), 0.0, 1.0);
    c = mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0031308)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
    gl_FragColor = vec4(c, sum.a);                        // straight alpha: what a PNG wants
  }`;

/** Pictures of single ships for the screens, taken with the battle's own models, light and tilt. */
export function createPortraits(renderer: THREE.WebGLRenderer): { portrait: Portrait; dispose(): void } {
  const scene = new THREE.Scene(), camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 200);
  const light = studioLight(0), material = machineMaterial(THREE.FrontSide, light);
  const pools = new Map<string, Pool>(), pictures = new Map<string, Promise<string>>();       // the one not asked for longest comes first
  const raw = new THREE.WebGLRenderTarget(WIDTH * FINE, HEIGHT * FINE, { type: THREE.HalfFloatType, samples: 4 });
  const flat = new THREE.WebGLRenderTarget(WIDTH, HEIGHT, { depthBuffer: false });
  const develop = new THREE.ShaderMaterial({
    uniforms: { uMap: { value: raw.texture }, uDrained: { value: 0 } }, fragmentShader: DEVELOP, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending,
    vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
  });
  const sheet = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), develop);
  sheet.frustumCulled = false;
  const canvas = document.createElement('canvas');
  canvas.width = WIDTH; canvas.height = HEIGHT;
  const pen = canvas.getContext('2d')!;

  camera.position.set(0, Math.sin(TILT), Math.cos(TILT)).multiplyScalar(80);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();

  const place = new THREE.Matrix4(), corner = new THREE.Vector3(), frame = new THREE.Box2(), clear = new THREE.Color();
  const act = new THREE.Vector4(), fx = new THREE.Vector4(), wipe = new THREE.Vector4(), more = new THREE.Vector4();

  /** Add one model to the scene, and what it covers to the frame. */
  function put(name: string, hot = 0): void {
    let pool = pools.get(name);
    if (!pool) {
      pool = new Pool(models.get(name), material, 16);
      pools.set(name, pool);
      scene.add(pool.mesh);
    }
    pool.push(place, act.set(hot, 0, 0, 1), fx, wipe, more);
    const at = models.get(name).getAttribute('position');
    for (let i = 0; i < at.count; i += 2) {
      corner.fromBufferAttribute(at, i).applyMatrix4(place).applyMatrix4(camera.matrixWorldInverse);
      frame.min.x = Math.min(frame.min.x, corner.x); frame.max.x = Math.max(frame.max.x, corner.x);
      frame.min.y = Math.min(frame.min.y, corner.y); frame.max.y = Math.max(frame.max.y, corner.y);
    }
  }

  function draw(hull: HullKind, files: readonly FileKind[], side: Side): void {
    const spec = SPECS[hull], { faction, lamps, drained = 0 } = LOOK[side], slots = Math.max(HULLS[hull].slots, files.length);
    const x: number[] = [], size: number[] = [], mark = markFor(hull, files);
    develop.uniforms['uDrained']!.value = drained;
    for (const p of pools.values()) p.begin();
    frame.makeEmpty();
    wipe.set(NOWHERE, faction, faction, lamps); fx.set(0, 0, 0, 0); more.set(0, 0, 0.4, 0);
    place.identity();
    put(`hull:${hull}`);
    if (mark) put(mark);
    layout(spec, slots, files.length, x, size);
    for (let i = 0; i < slots; i++) {
      const kind = files[i], s = Math.min(spec.part, size[i]!);
      if (!kind && !spec.sockets) continue;
      if (spec.sockets) { place.makeScale(size[i]!, 1, s).setPosition(x[i]!, spec.deck, 0); put('socket'); }
      if (kind) { place.makeScale(s, s, s).setPosition(x[i]!, spec.deck, 0); put(kind, kind === 'bomb' ? 0.15 : 0); }
    }
    for (const p of pools.values()) p.end();

    const half = Math.max((frame.max.x - frame.min.x) / 2, (frame.max.y - frame.min.y) / 2 * (WIDTH / HEIGHT)) / FILL;
    const cx = (frame.min.x + frame.max.x) / 2, cy = (frame.min.y + frame.max.y) / 2;
    camera.left = cx - half; camera.right = cx + half;
    camera.top = cy + (half * HEIGHT) / WIDTH; camera.bottom = cy - (half * HEIGHT) / WIDTH;
    camera.updateProjectionMatrix();

    // The stage never notices: everything it relies on is put back before anyone else runs.
    const target = renderer.getRenderTarget(), alpha = renderer.getClearAlpha(), { autoClear } = renderer;
    renderer.getClearColor(clear);
    renderer.autoClear = true;
    renderer.setClearColor(0x000000, 0);
    renderer.setRenderTarget(raw);
    renderer.render(scene, camera);
    renderer.setRenderTarget(flat);
    renderer.render(sheet, camera);
    renderer.setRenderTarget(target);
    renderer.setClearColor(clear, alpha);
    renderer.autoClear = autoClear;
  }

  async function take(hull: HullKind, files: readonly FileKind[], side: Side): Promise<string> {
    const mark = markFor(hull, files);
    for (const name of [`hull:${hull}`, 'socket', ...(mark ? [mark] : []), ...files]) {
      while (!models.work(name, performance.now() + SLICE_MS)) await new Promise((next) => setTimeout(next));
    }
    draw(hull, files, side);
    const pixels = new Uint8Array(WIDTH * HEIGHT * 4), image = pen.createImageData(WIDTH, HEIGHT);
    await renderer.readRenderTargetPixelsAsync(flat, 0, 0, WIDTH, HEIGHT, pixels);
    for (let y = 0; y < HEIGHT; y++) image.data.set(pixels.subarray(y * WIDTH * 4, (y + 1) * WIDTH * 4), (HEIGHT - 1 - y) * WIDTH * 4);
    pen.putImageData(image, 0, 0);
    const blob = await new Promise<Blob | null>((done) => { canvas.toBlob(done); });
    if (!blob) throw new Error(`no picture of ${hull}`);
    return URL.createObjectURL(blob);
  }

  /** Images that already show it keep their pixels; one that was handed it just now still has to load it. */
  function release(key: string, picture: Promise<string>): void {
    pictures.delete(key);
    void picture.then((url) => setTimeout(() => URL.revokeObjectURL(url), LOADED_MS), () => undefined);
  }

  // One after another: they share a target and a canvas, and a screen full of ships should not cost one long frame.
  let last: Promise<unknown> = Promise.resolve();
  return {
    portrait(hull, files, side) {
      const key = `${hull}/${files.join()}/${side}`;
      let picture = pictures.get(key);
      if (!picture) {
        picture = last.then(() => take(hull, files, side));
        last = picture.catch(() => { pictures.delete(key); });      // the next one still gets its turn, and this one another try
      }
      pictures.delete(key);
      pictures.set(key, picture);
      if (pictures.size > KEPT) release(...pictures.entries().next().value!);
      return picture;
    },
    dispose() {
      for (const [key, picture] of pictures) release(key, picture);
      for (const p of pools.values()) p.dispose();
      pools.clear();
      raw.dispose(); flat.dispose(); material.dispose(); develop.dispose(); sheet.geometry.dispose();
    },
  };
}
