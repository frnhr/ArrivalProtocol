import * as THREE from 'three';
import { FINISH, Instances, PREMULTIPLIED, quad } from './batch';

// Particles are written once, when they are born. The shaders work out where each one is from its age, so thousands cost
// no CPU per frame, and slowing the one clock they share freezes a whole explosion in the air.

const CLOCK = 'uniform float uClock;';
const BIRTH = /* glsl */`
  float age = uClock - aPos.w;
  float k = age / aVel.w;
  if (age < 0.0 || k >= 1.0) { gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }`;

class Pool extends Instances {
  private head = 0;
  private lastDeath = 0;
  private limit = this.capacity;
  protected clock = 0;

  /** How much of the pool may be in use, 0..1. Fewer slots: old particles make room for new ones sooner. */
  set share(k: number) {
    const limit = Math.round(this.capacity * k);
    if (limit === this.limit) return;
    this.limit = limit;
    this.head %= limit;
    this.mesh.geometry.instanceCount = Math.min(this.mesh.geometry.instanceCount, limit);
  }

  protected born(delay: number, life: number): number {
    const slot = this.head;
    this.head = (this.head + 1) % this.limit;
    this.mesh.geometry.instanceCount = Math.max(this.mesh.geometry.instanceCount, slot + 1);
    this.lastDeath = Math.max(this.lastDeath, this.clock + delay + life);
    this.upload(slot, 1);
    return slot * this.stride;
  }

  tick(clock: number): void {
    this.clock = clock;
    this.mesh.visible = clock < this.lastDeath;
    this.mesh.material.uniforms['uClock']!.value = clock;
  }

  clear(): void {
    this.head = 0;
    this.lastDeath = 0;
    this.mesh.geometry.instanceCount = 0;
    this.buffer.clearUpdateRanges();
  }
}

export const SPARK_SHAPE = { streak: 0, square: 1, mote: 2 } as const;

/** Sparks, embers and the update's white static. */
export class Sparks extends Pool {
  constructor(capacity: number) {
    super(quad(), new THREE.ShaderMaterial({
      ...PREMULTIPLIED,
      uniforms: { uClock: { value: 0 }, uTime: { value: 0 } },
      vertexShader: /* glsl */`
        attribute vec4 aPos, aVel, aColor, aMisc;   // misc: size, drag, gravity, seed
        uniform float uTime;
        ${CLOCK}
        varying vec2 vAt;
        varying vec4 vColor;
        varying float vShape;
        void main() {
          ${BIRTH}
          float drag = aMisc.y, held = exp(-drag * age), seed = aMisc.w;
          vec3 P = aPos.xyz + aVel.xyz * (1.0 - held) / drag;
          P.y -= 0.5 * aMisc.z * age * age;
          vec3 V = aVel.xyz * held; V.y -= aMisc.z * age;
          vec3 c = (viewMatrix * vec4(P, 1.0)).xyz;
          vec2 dir = (viewMatrix * vec4(V, 0.0)).xy;
          float speed = length(dir), size = aMisc.x;
          vAt = position.xy;
          vShape = aColor.w;
          float fade = 1.0 - k * k;
          vec2 off;
          if (vShape < 0.5) {
            vec2 along = speed > 0.001 ? dir / speed : vec2(1.0, 0.0);
            size *= mix(1.0, 0.45, k);
            off = along * position.x * (size + speed * 0.055) + vec2(-along.y, along.x) * position.y * size;
          } else if (vShape < 1.5) {
            // Static: hard squares that blink on and off and never turn.
            float blink = fract(sin(seed * 91.7 + floor(uTime * 16.0) * 7.3) * 4375.5);
            size *= step(0.28, blink) * (1.0 - k * 0.6);
            off = position.xy * size;
          } else {
            P.x += sin(uTime * 0.7 + seed * 40.0) * 0.12;
            fade *= smoothstep(0.0, 0.12, k) * (0.6 + 0.4 * sin(uTime * (3.0 + seed * 5.0) + seed * 60.0));
            off = position.xy * size;
          }
          c.xy += off;
          c.z += 0.4;
          vColor = vec4(aColor.rgb, fade);
          gl_Position = projectionMatrix * vec4(c, 1.0);
        }`,
      fragmentShader: /* glsl */`
        varying vec2 vAt;
        varying vec4 vColor;
        varying float vShape;
        void main() {
          vec3 col = vColor.rgb;
          float cover, light;
          if (vShape > 0.5 && vShape < 1.5) { cover = 1.0; light = 0.15; }
          else {
            float r = length(vAt), g = max(0.0, 1.0 - r);
            cover = smoothstep(0.55, 0.25, r);
            light = g * g * (vShape > 1.5 ? 1.3 : 0.9);
            col = mix(col, vec3(1.0), smoothstep(0.45, 0.0, r) * 0.55);
          }
          gl_FragColor = vec4(col * (cover + light) * vColor.a, cover * vColor.a * 0.85);
          ${FINISH}
        }`,
    }), ['aPos', 'aVel', 'aColor', 'aMisc'], capacity);
  }

  emit(delay: number, life: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, color: THREE.Color,
    shape: number, size: number, drag = 2, gravity = 0, gain = 1): void {
    const o = this.born(delay, life), d = this.data;
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = this.clock + delay;
    d[o + 4] = vx; d[o + 5] = vy; d[o + 6] = vz; d[o + 7] = life;
    d[o + 8] = color.r * gain; d[o + 9] = color.g * gain; d[o + 10] = color.b * gain; d[o + 11] = shape;
    d[o + 12] = size; d[o + 13] = Math.max(0.01, drag); d[o + 14] = gravity; d[o + 15] = Math.random();
  }
}

/** Fire that cools into smoke. Each puff is a lumpy ball lit by the sun; `heat` above 0 makes it burn first. */
export class Puffs extends Pool {
  constructor(noise: THREE.Texture, sun: THREE.Vector3, capacity: number) {
    super(quad(), new THREE.ShaderMaterial({
      ...PREMULTIPLIED,
      uniforms: { uClock: { value: 0 }, uNoise: { value: noise }, uSun: { value: sun } },
      vertexShader: /* glsl */`
        attribute vec4 aPos, aVel, aColor, aMisc, aMore;   // color.w: heat. misc: size at birth, size at death, drag, seed. more: opacity, rise
        uniform vec3 uSun;
        ${CLOCK}
        varying vec2 vAt;
        varying vec4 vColor;
        varying vec4 vLife;     // k, seed, opacity
        varying vec3 vSun;
        void main() {
          ${BIRTH}
          float seed = aMisc.w;
          vec3 P = aPos.xyz + aVel.xyz * (1.0 - exp(-aMisc.z * age)) / aMisc.z;
          P.y += aMore.y * age;
          float grown = 1.0 - pow(1.0 - k, 3.0);
          float size = mix(aMisc.x, aMisc.y, grown);
          float turn = seed * 6.28 + (seed - 0.5) * age * 0.9, c = cos(turn), s = sin(turn);
          vec3 at = (viewMatrix * vec4(P, 1.0)).xyz;
          vAt = position.xy;
          at.xy += mat2(c, s, -s, c) * position.xy * size;
          at.z += size * 0.6;
          vec3 sun = (viewMatrix * vec4(uSun, 0.0)).xyz;
          vSun = vec3(mat2(c, -s, s, c) * sun.xy, sun.z);    // undo the puff's own turn, so light stays put
          vColor = aColor;
          vLife = vec4(k, seed, aMore.x, 0.0);
          gl_Position = projectionMatrix * vec4(at, 1.0);
        }`,
      fragmentShader: /* glsl */`
        uniform sampler2D uNoise;
        varying vec2 vAt;
        varying vec4 vColor;
        varying vec4 vLife;
        varying vec3 vSun;
        vec3 burn(float h) {
          // Kept near 1 so orange stays orange: the tone map turns anything much brighter to pale pink.
          vec3 c = mix(vec3(0.16, 0.015, 0.012), vec3(0.72, 0.07, 0.012), smoothstep(0.0, 0.28, h));
          c = mix(c, vec3(1.20, 0.30, 0.02), smoothstep(0.24, 0.50, h));
          c = mix(c, vec3(1.45, 0.80, 0.10), smoothstep(0.48, 0.74, h));
          return mix(c, vec3(1.9, 1.65, 1.0), smoothstep(0.74, 1.0, h));
        }
        void main() {
          float r = length(vAt);
          if (r > 1.0) discard;
          float k = vLife.x, seed = vLife.y;
          vec4 big = texture2D(uNoise, vAt * 0.17 + vec2(seed * 7.1, seed * 3.7 + k * 0.05));
          vec4 fine = texture2D(uNoise, vAt * 0.42 + vec2(seed * 2.3 - k * 0.08, seed * 5.9));
          float lump = big.r * 0.62 + fine.g * 0.38;
          float body = 1.0 - r + (lump - 0.5) * 1.05;
          float gone = mix(0.10, 0.92, k * k * 0.85 + k * 0.15);
          float a = smoothstep(gone, gone + 0.16, body) * vLife.z * smoothstep(1.0, 0.86, r) * smoothstep(1.0, 0.75, k);
          vec3 n = normalize(vec3(vAt + (vec2(big.b, fine.a) - 0.5) * 1.5, sqrt(max(0.0, 1.0 - r * r)) + 0.15));
          float lit = smoothstep(-0.25, 0.75, dot(n, vSun));
          vec3 smoke = vColor.rgb * (vec3(0.20, 0.24, 0.34) + vec3(1.35, 1.22, 1.02) * lit);
          float heat = vColor.w * (1.0 - k * 1.25) + ((lump - 0.5) * 1.3 - r * 0.62) * step(0.01, vColor.w);
          float fire = smoothstep(-0.04, 0.16, heat);
          vec3 col = mix(smoke, burn(heat), fire);
          gl_FragColor = vec4(col * a, a * mix(1.0, 0.9, fire));
          ${FINISH}
        }`,
    }), ['aPos', 'aVel', 'aColor', 'aMisc', 'aMore'], capacity);
  }

  emit(delay: number, life: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, color: THREE.Color,
    heat: number, size0: number, size1: number, opacity = 1, drag = 2, rise = 0): void {
    const o = this.born(delay, life), d = this.data;
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = this.clock + delay;
    d[o + 4] = vx; d[o + 5] = vy; d[o + 6] = vz; d[o + 7] = life;
    d[o + 8] = color.r; d[o + 9] = color.g; d[o + 10] = color.b; d[o + 11] = heat;
    d[o + 12] = size0; d[o + 13] = size1; d[o + 14] = Math.max(0.01, drag); d[o + 15] = Math.random();
    d[o + 16] = opacity; d[o + 17] = rise; d[o + 18] = 0; d[o + 19] = 0;
  }
}

/** Torn metal and stone: solid, tumbling, sunlit, glowing at first when hot. */
export class Shards extends Pool {
  constructor(sun: THREE.Vector3, capacity: number) {
    // A bent plate: no two of its faces are parallel, so it glints as it turns.
    const solid = new THREE.BoxGeometry(1, 0.28, 0.66).toNonIndexed();
    const at = solid.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < at.count; i++) {
      const x = at.getX(i), y = at.getY(i), z = at.getZ(i);
      at.setXYZ(i, x * (z > 0 ? 0.55 : 1), y + (x > 0 ? 0.12 : -0.04), z * (x > 0 ? 0.6 : 1.1));
    }
    solid.computeVertexNormals();
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', at);
    g.setAttribute('normal', solid.getAttribute('normal'));
    super(g, new THREE.ShaderMaterial({
      uniforms: { uClock: { value: 0 }, uSun: { value: sun } },
      vertexShader: /* glsl */`
        attribute vec4 aPos, aVel, aColor, aMisc;          // color.w: heat. misc: size, drag, gravity, seed
        ${CLOCK}
        varying vec3 vNormal;
        varying vec4 vColor;
        vec3 spin(vec3 v, vec3 axis, float a) {
          return v * cos(a) + cross(axis, v) * sin(a) + axis * dot(axis, v) * (1.0 - cos(a));
        }
        void main() {
          ${BIRTH}
          float held = exp(-aMisc.y * age), seed = aMisc.w;
          vec3 P = aPos.xyz + aVel.xyz * (1.0 - held) / aMisc.y;
          P.y -= 0.5 * aMisc.z * age * age;
          vec3 axis = normalize(vec3(sin(seed * 51.0), cos(seed * 87.0), sin(seed * 23.0 + 1.0)) + 0.001);
          float turn = seed * 40.0 + age * mix(2.0, 9.0, fract(seed * 13.0));
          float size = aMisc.x * smoothstep(1.0, 0.8, k);
          vNormal = spin(normal, axis, turn);
          vColor = vec4(aColor.rgb, aColor.w * max(0.0, 1.0 - k * 1.8));
          gl_Position = projectionMatrix * viewMatrix * vec4(P + spin(position * size, axis, turn), 1.0);
        }`,
      fragmentShader: /* glsl */`
        uniform vec3 uSun;
        varying vec3 vNormal;
        varying vec4 vColor;
        void main() {
          float lit = max(0.0, dot(normalize(vNormal), uSun));
          vec3 col = vColor.rgb * (vec3(0.22, 0.26, 0.36) + vec3(1.7, 1.55, 1.3) * lit);
          col += vec3(2.4, 0.75, 0.12) * vColor.w;
          gl_FragColor = vec4(col, 1.0);
          ${FINISH}
        }`,
    }), ['aPos', 'aVel', 'aColor', 'aMisc'], capacity);
  }

  emit(delay: number, life: number, x: number, y: number, z: number, vx: number, vy: number, vz: number, color: THREE.Color,
    heat: number, size: number, drag = 1, gravity = 0): void {
    const o = this.born(delay, life), d = this.data;
    d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = this.clock + delay;
    d[o + 4] = vx; d[o + 5] = vy; d[o + 6] = vz; d[o + 7] = life;
    d[o + 8] = color.r; d[o + 9] = color.g; d[o + 10] = color.b; d[o + 11] = heat;
    d[o + 12] = size; d[o + 13] = Math.max(0.01, drag); d[o + 14] = gravity; d[o + 15] = Math.random();
  }
}
