import * as THREE from 'three';
import { moonFrag, starFrag, starVert } from './shaders';
import { MOON_RADIUS } from './SpaceView';

export interface WindowSky {
  /** Dim stars, equirectangular, 2048 x 1024, sRGB. For a scene.background or a reflection; `mesh` is sharper. */
  texture: THREE.Texture;
  /** Where the Moon stands and half the angle it fills (radians) with so many turns left: a coin at 14, 100 degrees of the sky at 0. */
  moonAt(turnsLeft: number): { dir: THREE.Vector3; radius: number };
  /** Stars and Moon at infinity. Put it anywhere in the scene: it follows the camera, fills only what nothing else covers, writes no depth. */
  mesh: THREE.Group;
  /** Turns left (fractions glide), and the direction to the Sun. */
  set(turnsLeft: number, sun?: THREE.Vector3): void;
  /** The way the Moon lies, in the deck's axes. Default: ahead of the bow, low. */
  toward: THREE.Vector3;
  /** Brightness of both; 1 suits an exposure of about 1 in linear HDR. */
  gain: { moon: number; stars: number };
  dispose(): void;
}

/** What the crew sees outside. One 2K Moon and the bright stars: about 35 MB. The renderer is not touched. */
export async function windowSky(renderer: THREE.WebGLRenderer, o: { assets?: string; toward?: THREE.Vector3 } = {}): Promise<WindowSky> {
  const A = o.assets ?? './assets/space/', tl = new THREE.TextureLoader();
  const tex = async (n: string, colour: boolean): Promise<THREE.Texture> => { const t = await tl.loadAsync(`${A}${n}.webp`); if (colour) t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy()); return t; };
  const [mc, ms, md, buf] = await Promise.all([tex('moon_window_c', true), tex('moon_window_s', false), tex('moon_detail', false), fetch(`${A}stars.bin`).then((r) => r.arrayBuffer())]);

  md.wrapT = THREE.RepeatWrapping;
  const total = buf.byteLength / 12, dv = new DataView(buf), W = 2048, H = 1024, px = new Uint8Array(W * H * 4), p: number[] = [], m: number[] = [], c: number[] = []; for (let i = 3; i < px.length; i += 4) px[i] = 255;
  for (let i = 0; i < total; i++) {
    const v = [0, 1, 2].map((k) => dv.getInt16(i * 12 + k * 2, true) / 32767), mag = dv.getUint16(i * 12 + 6, true) / 4000, tint = [0, 1, 2].map((k) => dv.getUint8(i * 12 + 8 + k) / 255); if (mag > 6) continue;
    p.push(...v); m.push(mag); c.push(...tint);
    const x = Math.floor((0.5 + Math.atan2(v[2]!, v[0]!) / (2 * Math.PI)) * W) % W, y = Math.min(H - 1, Math.floor((0.5 + Math.asin(THREE.MathUtils.clamp(v[1]!, -1, 1)) / Math.PI) * H)), f = Math.min(1, 0.16 * 10 ** (-0.4 * mag * 0.7) * 3), at = (y * W + x) * 4;
    for (let k = 0; k < 3; k++) px[at + k] = Math.max(px[at + k]!, 255 * Math.min(0.75, f ** 0.4545 * (0.4 + 0.6 * tint[k]!)));
  }
  const texture = new THREE.DataTexture(px, W, H); texture.mapping = THREE.EquirectangularReflectionMapping; texture.colorSpace = THREE.SRGBColorSpace; texture.minFilter = THREE.LinearMipmapLinearFilter; texture.magFilter = THREE.LinearFilter; texture.generateMipmaps = true; texture.needsUpdate = true;

  // At the far plane: hidden by everything that is really there.
  const last = (s: string): string => s.replace(/gl_Position\.z = 0\.0;[^\n}]*/, 'gl_Position.z = gl_Position.w * 0.999999;'), end = (s: string): string => s.replace(/\}\s*$/, '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}');
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('mag', new THREE.Float32BufferAttribute(m, 1)); g.setAttribute('tint', new THREE.Float32BufferAttribute(c, 3));
  const su = { uGain: { value: 0.1 }, uSize: { value: 2.2 }, uFromSky: { value: new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.9, 0.4, 0.7))) } };
  const stars = new THREE.Points(g, new THREE.ShaderMaterial({ vertexShader: last(starVert), fragmentShader: end(starFrag), uniforms: su, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor }));
  const blank = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1); blank.needsUpdate = true;
  const mu = { uCentre: { value: new THREE.Vector3(0, 0, -9) }, uO: { value: new THREE.Vector3() }, uToBody: { value: new THREE.Matrix3() }, uSun: { value: new THREE.Vector3(1, 0, 0) }, uKm: { value: MOON_RADIUS / 1000 }, uPixel: { value: 0.001 }, tColor: { value: mc }, tHeight: { value: blank }, tSx: { value: ms }, tSy: { value: ms }, tDetail: { value: md }, uRelief: { value: 0 }, uShineDir: { value: new THREE.Vector3(1, 0, 0) }, uShine: { value: new THREE.Vector3(0.0008, 0.001, 0.0013) }, uAlbedo: { value: 0.27 }, uMoonGain: { value: 1 } };
  const moon = new THREE.Mesh(new THREE.IcosahedronGeometry(1.014, 4), new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: mu, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    vertexShader: 'uniform vec3 uCentre; varying vec3 vDir; void main() { vDir = position + uCentre; gl_Position = projectionMatrix * vec4(mat3(viewMatrix) * vDir, 1.0); gl_Position.z = gl_Position.w * 0.999998; }',
    // both slopes live in one picture here
    fragmentShader: end(moonFrag.replace('textureGrad(tSy, uv, gx, gy).r', 'textureGrad(tSy, uv, gx, gy).g').replace('float det = uRelief > 0.5 ? smoothstep(6.0, 0.8, px) : 0.0;', 'float det = smoothstep(9.0, 1.5, px);').replace('uniform float uRelief;', 'uniform float uRelief, uMoonGain;').replace('vec4(c * cover, cover)', 'vec4(c * uMoonGain * cover, cover)')) }));
  const mesh = new THREE.Group(); mesh.name = 'window-sky'; mesh.add(stars, moon); stars.renderOrder = -1001; moon.renderOrder = -1000; for (const q of [stars, moon]) q.frustumCulled = false;
  moon.onBeforeRender = (r, _s, cam) => { const h = (r.getRenderTarget()?.height ?? r.domElement.height) || 900; mu.uPixel.value = cam instanceof THREE.PerspectiveCamera ? 2 * Math.tan(Math.abs(cam.fov) * Math.PI / 360) / h : 0.001; };

  const toward = (o.toward ?? new THREE.Vector3(0.62, -0.42, -0.66)).clone().normalize(), sun = new THREE.Vector3(-0.35, 0.5, 0.6).normalize(), gain = { moon: 1, stars: 1 };
  const far = (turns: number): number => 1.28 + 0.14 * Math.max(0, turns) ** 2; // distance in Moon radii: she falls faster and faster
  const face = new THREE.Quaternion(), yaw = new THREE.Vector3(0, 1, 0);
  const sky: WindowSky = {
    texture, mesh, toward, gain,
    // the ship is slowly turning too: the Moon wanders a few degrees a turn
    moonAt(turns) { const t = Math.max(0, turns); return { dir: toward.clone().normalize().applyAxisAngle(yaw, 0.022 * t), radius: Math.asin(1 / far(t)) }; },
    set(turns, s) {
      if (s) sun.copy(s).normalize(); const { dir } = sky.moonAt(turns), d = far(turns); mu.uCentre.value.copy(dir).multiplyScalar(d); face.setFromUnitVectors(new THREE.Vector3(0.83, -0.31, 0.46).normalize(), dir.clone().negate());
      const back = face.clone().invert(); mu.uToBody.value.setFromMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(back)); mu.uO.value.copy(dir).multiplyScalar(-d).applyQuaternion(back); mu.uSun.value.copy(sun).applyQuaternion(back); mu.uMoonGain.value = gain.moon; su.uGain.value = 0.4 * gain.stars;
    },
    dispose() { for (const t of [texture, mc, ms, md, blank]) t.dispose(); for (const q of [stars, moon]) { q.geometry.dispose(); (q.material as THREE.Material).dispose(); } mesh.removeFromParent(); },
  };
  sky.set(14); return sky;
}
