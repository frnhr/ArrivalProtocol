import * as THREE from 'three';
import { FINISH, FrameBatch, PREMULTIPLIED } from './batch';

export const RIBBON = {
  line: 0,        // a crisp thread with a soft halo
  beam: 1,        // the thick transfer beam: sheath, core, chevrons. p = where the file is along it (0..1)
  dash: 2,        // marching dashes. p = dashes per unit
  dots: 3,        // round dots. p = spacing in units
  tracer: 4,      // bright head at the far end, thinning tail
  cable: 5,       // a solid twisted cable
  lightning: 6,   // a jagged arc
  threat: 7,      // an arrow's shaft. p = urgency 0..1
  fuse: 8,        // a cable that has burned: white-hot, gnawed edges
} as const;

const SEGMENTS = 28;

const VERTEX = /* glsl */`
  attribute vec4 aA, aB, aC, aColor, aSpan, aMore;
  uniform float uTime;
  uniform sampler2D uNoise;
  varying vec4 vColor;
  varying vec4 vAt;             // along 0..1, across -1..1, distance in units, half width in units
  varying vec3 vKind;           // style, p, phase
  void main() {
    float style = aMore.x;
    float t = mix(aSpan.x, aSpan.y, position.x);
    vec3 A = aA.xyz, B = aB.xyz, C = aC.xyz;
    vec3 P = mix(mix(A, C, t), mix(C, B, t), t);
    vec3 T = mix(C - A, B - C, t);
    float len = (distance(A, C) + distance(C, B) + distance(A, B)) * 0.5;
    float width = aA.w;
    vec3 side = normalize(cross(T, cameraPosition - P));
    if (style == 6.0) {
      float step = floor(uTime * 24.0);
      float jag = textureLod(uNoise, vec2(t * len * 0.09 + step * 0.37, step * 0.13), 0.0).r - 0.5;
      P += side * jag * 2.6 * sin(t * 3.14159);
    }
    if (style == 4.0) width *= mix(0.12, 1.0, position.x);
    P += side * position.y * width;
    vec3 toCam = cameraPosition - P;
    P += toCam * (aMore.w / length(toCam));   // drawn nearer without moving on screen: stays over hulls
    vAt = vec4(style == 4.0 ? position.x : t, position.y, t * len, width);
    vColor = aColor;
    vKind = vec3(style, aMore.y, aMore.z);
    gl_Position = projectionMatrix * viewMatrix * vec4(P, 1.0);
  }`;

const FRAGMENT = /* glsl */`
  uniform float uTime;
  uniform sampler2D uNoise;
  varying vec4 vColor;
  varying vec4 vAt;
  varying vec3 vKind;
  void main() {
    float v = abs(vAt.y), s = vAt.z, p = vKind.y;
    int style = int(vKind.x + 0.5);
    float soft = fwidth(vAt.y) * 1.2;
    float core = smoothstep(0.38 + soft, 0.38 - soft, v);
    float halo = (1.0 - v) * (1.0 - v);
    float cover = core, light = halo * 0.45;     // cover hides what is behind; light only adds
    float dark = (1.0 - v * v) * 0.38;            // a thin shadow under the line: it reads over white cloud too
    vec3 tint = vColor.rgb;
    if (style == 1) {
      dark = 0.0;
      float chevron = fract(s * 0.95 - uTime * 3.0 + v * 0.55);
      float mark = smoothstep(0.0, 0.10, chevron) * smoothstep(0.50, 0.36, chevron) * smoothstep(0.86, 0.72, v);
      float wall = smoothstep(0.10, 0.0, abs(v - 0.80));
      float near = exp(-pow(abs(vAt.x - p) * 5.0, 2.0));
      float ends = smoothstep(0.0, 0.04, vAt.x) * smoothstep(1.0, 0.96, vAt.x);
      float grain = texture2D(uNoise, vec2(s * 0.12 - uTime * 0.9, vAt.y * 0.2)).r;
      cover = (0.20 + mark * 0.75 + wall * 0.55) * ends;
      light = (0.10 + mark * 0.7 + wall * 0.35 + near * 0.55 * (1.0 - v)) * (0.6 + grain * 0.8) * ends;
      tint = mix(tint, vec3(1.0), mark * 0.45 + near * 0.35 * (1.0 - v));
    } else if (style == 2) {
      float d = abs(fract(s * p - vKind.z) - 0.5);
      float on = smoothstep(0.30, 0.26, d);
      cover *= on; light *= on; dark *= on;
    } else if (style == 3) {
      vec2 q = vec2((fract((s - vKind.z) / p) - 0.5) * p / vAt.w, vAt.y);
      float dot_ = smoothstep(0.62, 0.62 - soft * 1.5, length(q));
      cover = dot_; light = 0.0;
      dark = smoothstep(1.0, 0.5, length(q)) * 0.4;
    } else if (style == 4) {
      float k = vAt.x * vAt.x;
      cover = core * k; light = halo * k * 1.4; dark = 0.0;
      tint = mix(tint, vec3(1.0, 0.97, 0.9) * 1.4, core * k);
    } else if (style == 5) {
      float twist = 0.75 + 0.25 * sin(s * 26.0 + vAt.y * 2.4);
      float round_ = sqrt(max(0.0, 1.0 - v * v));
      cover = smoothstep(0.72, 0.72 - soft * 2.0, v); light = 0.0;
      dark = smoothstep(1.0, 0.7, v) * 0.7;
      tint *= twist * (0.45 + 0.55 * round_);
    } else if (style == 6) {
      tint = mix(tint, vec3(1.3), core);
      light = halo * 0.9; dark = 0.0;
    } else if (style == 7) {
      // Chunky pulses run down the shaft; they crowd together and heat up as the countdown ends.
      float run = fract(s * 0.62 - uTime * (0.5 + p * 1.6) + v * 0.22);
      float pulse = smoothstep(0.0, 0.12, run) * smoothstep(0.72, 0.5, run);
      float shaft = smoothstep(0.62 + soft, 0.62 - soft, v);
      cover = shaft * mix(0.55, 1.0, pulse);
      dark = smoothstep(1.0, 0.75, v) * 0.62;     // red must hold its own over a rust-coloured planet
      light = halo * p * 0.45 + shaft * pulse * p * 0.5;
      tint = mix(tint, vec3(1.0, 0.72, 0.55), p * p * pulse * core * 0.6);
    } else if (style == 8) {
      float gnaw = texture2D(uNoise, vec2(s * 0.35, uTime * 0.6)).g;
      cover = smoothstep(0.30 + gnaw * 0.5, 0.15 + gnaw * 0.3, v);
      light = halo * (0.5 + gnaw * 0.9);
    }
    float a = vColor.a;
    gl_FragColor = vec4(tint * (cover + light) * a, clamp(max(cover, dark), 0.0, 1.0) * min(a, 1.0) * 0.96);
    ${FINISH}
  }`;

/** Camera-facing curves: beams, cables, arrows, tracers. All of them are one draw call. */
export class Ribbons extends FrameBatch {
  private readonly mid = new THREE.Vector3();

  constructor(noise: THREE.Texture, capacity: number) {
    const g = new THREE.InstancedBufferGeometry();
    const points: number[] = [], index: number[] = [];
    for (let i = 0; i <= SEGMENTS; i++) {
      points.push(i / SEGMENTS, -1, 0, i / SEGMENTS, 1, 0);
      if (i < SEGMENTS) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3);
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
    g.setIndex(index);
    super(g, new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, side: THREE.DoubleSide, ...PREMULTIPLIED,
      uniforms: { uTime: { value: 0 }, uNoise: { value: noise } },
    }), ['aA', 'aB', 'aC', 'aColor', 'aSpan', 'aMore'], capacity);
  }

  set time(t: number) { this.mesh.material.uniforms['uTime']!.value = t; }

  /**
   * One curve from a to b bent by c. `u0..u1` is the stretch of it to draw; `width` is the half width, halo included;
   * `pull` lifts it that many units toward the camera.
   */
  curve(style: number, a: THREE.Vector3, c: THREE.Vector3, b: THREE.Vector3, width: number, color: THREE.Color, alpha: number,
    p = 0, u0 = 0, u1 = 1, phase = 0, pull = 0): void {
    if (alpha <= 0.004 || u1 - u0 < 0.0005 || a.distanceToSquared(b) < 1e-4) return;
    const o = this.next();
    if (o < 0) return;
    const d = this.data;
    d[o] = a.x; d[o + 1] = a.y; d[o + 2] = a.z; d[o + 3] = width;
    d[o + 4] = b.x; d[o + 5] = b.y; d[o + 6] = b.z; d[o + 7] = 0;
    d[o + 8] = c.x; d[o + 9] = c.y; d[o + 10] = c.z; d[o + 11] = 0;
    d[o + 12] = color.r; d[o + 13] = color.g; d[o + 14] = color.b; d[o + 15] = alpha;
    d[o + 16] = u0; d[o + 17] = u1; d[o + 18] = 0; d[o + 19] = 0;
    d[o + 20] = style; d[o + 21] = p; d[o + 22] = phase; d[o + 23] = pull;
  }

  line(style: number, a: THREE.Vector3, b: THREE.Vector3, width: number, color: THREE.Color, alpha: number,
    p = 0, u0 = 0, u1 = 1, phase = 0, pull = 0): void {
    this.curve(style, a, this.mid.addVectors(a, b).multiplyScalar(0.5), b, width, color, alpha, p, u0, u1, phase, pull);
  }
}

/** A point on the same curve the shader draws. */
export function along(a: THREE.Vector3, c: THREE.Vector3, b: THREE.Vector3, t: number, out: THREE.Vector3): THREE.Vector3 {
  const i = 1 - t, wa = i * i, wc = 2 * i * t, wb = t * t;
  return out.set(a.x * wa + c.x * wc + b.x * wb, a.y * wa + c.y * wc + b.y * wb, a.z * wa + c.z * wc + b.z * wb);
}
