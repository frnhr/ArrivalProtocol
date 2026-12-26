import * as THREE from 'three';
import { FINISH, FrameBatch, PREMULTIPLIED, quad } from './batch';
import { GLYPH_COLUMNS, GLYPH_ROWS, makeGlyphs } from './glyphs';

export const MARK = {
  glow: 0,        // soft round light
  ring: 1,        // thin ring. p = line thickness in units
  dashes: 2,      // dashed ring. p = thickness in units, q = number of dashes
  shock: 3,       // blast front. p = age 0..1
  dot: 4,
  brackets: 5,    // four corner brackets: "it lands here". p = thickness in units
  crosshair: 6,   // ring and four ticks: "this breaks". p = thickness in units
  star: 7,        // a flash with spikes
  pad: 8,         // landing pad for open space. p = thickness in units
  cross: 9,      // a small X. p = thickness in units
  clamp: 10,      // two facing jaws. p = thickness in units, q = how far closed 0..1
  glyph: 11,      // a sign from glyphs.ts. p = its cell; 0..9 are the digits
  arc: 12,        // the piece of a ring that faces along `turn`. p = thickness in units
} as const;

const VERTEX = /* glsl */`
  attribute vec4 aPos, aColor, aData, aMode;
  varying vec2 vAt;
  varying vec4 vColor;
  varying vec4 vData;           // style, p, q, size
  void main() {
    float c = cos(aData.w), s = sin(aData.w);
    vec2 q = mat2(c, s, -s, c) * position.xy * aPos.w;
    vec3 P = aPos.xyz;
    if (aMode.x > 0.5) P += vec3(q.x, 0.0, -q.y);
    else P += vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]) * q.x
            + vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]) * q.y;
    vec3 toCam = cameraPosition - P;
    P += toCam * (aMode.y / length(toCam));
    vAt = position.xy;
    vColor = aColor;
    vData = vec4(aData.xyz, aPos.w);
    gl_Position = projectionMatrix * viewMatrix * vec4(P, 1.0);
  }`;

const FRAGMENT = /* glsl */`
  uniform float uTime;
  uniform sampler2D uNoise, uGlyphs;
  varying vec2 vAt;
  varying vec4 vColor;
  varying vec4 vData;
  float dark = 0.0;               // a soft shadow beside every drawn line, so marks read over white cloud
  float line(float d, float w, float soft) {
    dark = max(dark, smoothstep(w * 3.2, w, abs(d)));
    return smoothstep(w + soft, w - soft, abs(d));
  }
  void main() {
    int style = int(vData.x + 0.5);
    float p = vData.y, q = vData.z, size = vData.w;
    float r = length(vAt), soft = fwidth(vAt.x) + fwidth(vAt.y);
    soft *= 0.6;
    float w = p / size;                          // thickness as a share of the quad
    float cover = 0.0, light = 0.0;
    vec3 tint = vColor.rgb;
    if (style == 0) {
      float g = max(0.0, 1.0 - r);
      light = g * g * g;
    } else if (style == 1) {
      cover = line(r - 0.9, w, soft);
      light = 0.25 * smoothstep(0.35, 0.0, abs(r - 0.9)) * step(r, 1.0) * (1.0 - r) * 4.0 * 0.3;
    } else if (style == 2) {
      float a = atan(vAt.y, vAt.x) / 6.28318 + uTime * 0.03;
      float gap = abs(fract(a * q) - 0.5);
      cover = line(r - 0.9, w, soft) * smoothstep(0.32, 0.28, gap);
      dark *= smoothstep(0.36, 0.30, gap);
      light = smoothstep(0.9, 0.2, r) * 0.05;
    } else if (style == 3) {
      // A hard bright edge, and behind it a torn skirt of hot dust that thins out as the ring spreads.
      float a = atan(vAt.y, vAt.x);
      float n = texture2D(uNoise, vec2(a * 0.9549, r * 0.22 - p * 0.35)).r;
      float m = texture2D(uNoise, vec2(a * 2.8648, r * 0.9 - p * 0.8)).g;
      float edge = 0.955 + (n - 0.5) * 0.03;
      float front = smoothstep(edge + 0.035, edge, r) * smoothstep(edge - 0.10 + p * 0.05, edge, r);
      float rays = smoothstep(0.38 + p * 0.25, 0.78, n * 0.6 + m * 0.4);
      float wake = smoothstep(0.38, 0.95, r) * smoothstep(edge, edge - 0.05, r) * rays;
      cover = front * 0.55 + wake * 0.62;
      light = front * mix(1.3, 0.25, p) + wake * 0.18;
      tint = mix(tint * mix(1.0, 0.72, wake), vec3(1.0, 0.92, 0.78), front * (1.0 - p) * 0.8);
    } else if (style == 4) {
      cover = smoothstep(0.7 + soft, 0.7 - soft, r);
    } else if (style == 5) {
      vec2 b = abs(vAt);
      float edge = max(b.x, b.y);
      float frame = line(edge - 0.92, w, soft) * step(0.55, min(b.x, b.y));
      dark *= step(0.52, min(b.x, b.y));
      cover = frame;
      light = frame * 0.3;
    } else if (style == 6) {
      vec2 b = abs(vAt);
      float ticks = line(min(b.x, b.y), w, soft) * step(0.38, max(b.x, b.y)) * step(max(b.x, b.y), 0.96);
      dark *= step(0.36, max(b.x, b.y)) * step(max(b.x, b.y), 0.98);
      cover = max(line(r - 0.66, w, soft), ticks);
      light = cover * 0.25;
    } else if (style == 7) {
      float a = atan(vAt.y, vAt.x);
      float spikes = pow(abs(cos(a * 2.0)), 22.0) + 0.55 * pow(abs(cos(a * 3.0 + 0.7)), 26.0);
      float g = max(0.0, 1.0 - r);
      light = g * g * g * 1.8 + spikes * g * g * 1.1;
      cover = smoothstep(0.26, 0.10, r);
      tint = mix(tint, vec3(1.25), smoothstep(0.42, 0.05, r));
    } else if (style == 8) {
      float beat = fract(uTime * 0.7);
      cover = line(r - 0.9, w, soft) + line(r - 0.9 * (1.0 - beat), w * 0.8, soft) * beat * 0.8;
      cover = max(cover, smoothstep(0.12 + soft, 0.12 - soft, r));
      light = 0.10 * smoothstep(1.0, 0.0, r);
    } else if (style == 9) {
      vec2 d = vec2(vAt.x + vAt.y, vAt.x - vAt.y) * 0.7071;
      cover = min(1.0, line(d.x, w, soft) + line(d.y, w, soft)) * step(max(abs(d.x), abs(d.y)), 0.85);
      dark *= step(max(abs(d.x), abs(d.y)), 0.93);
      light = cover * 0.2;
    } else if (style == 10) {
      float jaw = mix(0.88, 0.62, q);
      float arm = line(r - jaw, w, soft) * smoothstep(0.30, 0.36, abs(vAt.x) / max(r, 0.001) * 0.6);
      float teeth = line(abs(vAt.y), w * 1.4, soft) * step(jaw - 0.20, abs(vAt.x)) * step(abs(vAt.x), jaw);
      cover = max(arm, teeth); dark = 0.0;
      light = cover * 0.5 + 0.12 * smoothstep(1.0, 0.0, r);
    } else if (style == 11) {
      vec2 grid = vec2(${GLYPH_COLUMNS}.0, ${GLYPH_ROWS}.0);
      vec2 cell = vec2(mod(p + 0.5, grid.x) - 0.5, grid.y - 1.0 - floor((p + 0.5) / grid.x));
      vec4 ink = texture2D(uGlyphs, (cell + vAt * 0.5 + 0.5) / grid);
      cover = smoothstep(0.35, 0.65, ink.r);
      dark = smoothstep(0.2, 0.8, ink.g) * 1.7;
      light = cover * 0.15;
    } else if (style == 12) {
      float off = abs(atan(vAt.y, vAt.x));
      cover = line(r - 0.9, w * (1.0 - 0.75 * smoothstep(0.3, 1.0, off)), soft) * step(off, 1.0);
      dark *= step(off, 1.0);
      light = 0.5 * smoothstep(0.2, 0.0, abs(r - 0.9)) * smoothstep(1.0, 0.2, off) * smoothstep(1.0, 0.96, r);
    }
    float a = vColor.a;
    gl_FragColor = vec4(tint * (cover + light) * a, clamp(max(cover, dark * 0.45), 0.0, 1.0) * min(a, 1.0) * 0.96);
    ${FINISH}
  }`;

/** Marks drawn with maths on single quads: flat on the battle plane, or facing the camera. One draw call. */
export class Decals extends FrameBatch {
  private readonly glyphs: THREE.Texture;

  constructor(noise: THREE.Texture, capacity: number) {
    const glyphs = makeGlyphs();
    super(quad(), new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, side: THREE.DoubleSide, ...PREMULTIPLIED,
      uniforms: { uTime: { value: 0 }, uNoise: { value: noise }, uGlyphs: { value: glyphs } },
    }), ['aPos', 'aColor', 'aData', 'aMode'], capacity);
    this.glyphs = glyphs;
  }

  override dispose(): void { super.dispose(); this.glyphs.dispose(); }

  set time(t: number) { this.mesh.material.uniforms['uTime']!.value = t; }

  /** `size` is the half extent in units. `flat` lies on the plane; otherwise it faces the camera. */
  add(style: number, x: number, y: number, z: number, size: number, color: THREE.Color, alpha: number,
    flat: boolean, p = 0, q = 0, turn = 0, pull = 0): void {
    if (alpha <= 0.004 || size <= 0.001) return;
    const o = this.next();
    if (o < 0) return;
    const d = this.data;
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = size;
    d[o + 4] = color.r; d[o + 5] = color.g; d[o + 6] = color.b; d[o + 7] = alpha;
    d[o + 8] = style; d[o + 9] = p; d[o + 10] = q; d[o + 11] = turn;
    d[o + 12] = flat ? 1 : 0; d[o + 13] = pull; d[o + 14] = 0; d[o + 15] = 0;
  }
}
