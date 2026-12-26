import * as THREE from 'three';
import { fullscreenTriangle, SurfacePainter, type Ground, type Surface } from './planetSurface';
import { NOISE } from './noise';

// Sky, sun, planet, clouds, atmosphere and ring in one full-screen draw. The planet is a true sphere found by a ray
// test, so its limb is exact at any size and the glow outside it costs nothing extra.
//
// LOW is the same picture for weak chips: no fine grain on the ground, plain cloud edges, a flat nebula and no turning
// rays around the sun. That is three texture reads and most of the noise of every pixel.

const VERTEX = /* glsl */ `
uniform vec2 uTan;
uniform mat3 uView;
out vec3 vRay;
out vec2 vNdc;
void main() {
  vNdc = position.xy;
  vRay = uView * vec3(position.xy * uTan, -1.0);
  gl_Position = vec4(position.xy, 1.0, 1.0);
}
`;

const FRAGMENT = /* glsl */ `
layout(location = 0) out vec4 outColor;
in vec3 vRay;
in vec2 vNdc;
uniform vec3 uFrom;          // camera seen from the planet's centre, in planet radii
uniform mat3 uSkin;          // world to planet-local
uniform vec2 uSpin;          // the ground's drift, radians
uniform vec3 uCloudSpin;     // two cloud decks' drift, and wisps
uniform float uSpan;
uniform float uZoom;
uniform sampler2D uPaint;
uniform sampler2D uMask;
uniform vec3 uSunGround;     // light on the planet
uniform vec3 uSunSky;        // where the sun stands in the sky
uniform vec3 uSunColor;
uniform vec3 uAir;
uniform vec3 uDawn;
uniform vec3 uSkyLow;
uniform vec3 uSkyHigh;
uniform vec3 uNebula;
uniform vec3 uLightColor;
uniform float uLights;
uniform float uCloudiness;
uniform float uLift;         // how far shading looks toward the sun, radians: clouds' thickness
uniform float uShade;        // how much darker the ground is under the ships
uniform float uCalm;         // softer detail behind the ships
uniform float uBlue;         // entry: 0 space, 1 daylight sky
uniform float uHeat;         // low orbit: hot haze from below
uniform float uSunSize;
uniform float uSunPower;     // rises before a flare
uniform float uDisc;         // 0: only the sun's glow, for when the picture is smeared
uniform float uTime;
uniform vec3 uRingAxis;
uniform vec2 uRingSpan;
${NOISE}

vec2 skinUv(vec3 n, vec2 drift) {
  vec3 q = uSkin * n;
  vec2 lonLat = vec2(atan(q.x, q.z), asin(clamp(q.y, -1.0, 1.0)));
  return (lonLat / uZoom + drift) / uSpan + 0.5;
}

float ringDensity(float r) {
  float t = (r - uRingSpan.x) / (uRingSpan.y - uRingSpan.x);
  if (t <= 0.0 || t >= 1.0) return 0.0;
  float grain = 0.55 + 0.45 * noise(vec3(t * 30.0, 3.0, 0.0)) + 0.35 * noise(vec3(t * 110.0, 9.0, 0.0));
  float gap = smoothstep(0.012, 0.03, abs(t - 0.62)) * smoothstep(0.004, 0.012, abs(t - 0.31));
  return clamp(grain * gap, 0.0, 1.0) * smoothstep(0.0, 0.05, t) * smoothstep(1.0, 0.93, t);
}

vec3 skyColor(vec3 rd, float above) {
  vec3 col = mix(uSkyLow, uSkyHigh, 1.0 - exp(-above * 3.0));
  vec3 q = rd * 2.6;
#ifdef LOW
  float veil = fbm(q, 3);
#else
  float veil = fbm(q + fbm(q * 1.3 + 4.0, 3) * 1.6, 4);
#endif
  col += uNebula * pow(smoothstep(-0.25, 0.6, veil), 2.0);
  vec3 day = mix(uAir * 1.05, uAir * vec3(0.16, 0.36, 0.80), 1.0 - exp(-above * 30.0));
  return mix(col, day, uBlue);
}

#ifdef TOWNS
#define TOWN_HAZE 0.6
/** One lamp in some cells of a grid, never across a cell's edge. \`px\` is a pixel in cells; far away lamps melt into their mean. */
float lampsIn(vec2 at, float chance, float px) {
  vec2 cell = floor(at);
  vec3 h = hash33(vec3(cell, 5.0));
  float r = clamp(px * 1.3, 0.16, 0.30), d = length(at - cell - 0.32 - 0.36 * h.xy);
  float lamp = smoothstep(h.z, h.z + 0.03, chance) * smoothstep(r, r * 0.25, d) * (0.5 + 0.9 * fract(h.x * 17.0));
  return mix(lamp, chance * 0.13, smoothstep(0.35, 0.9, px));
}
#else
#define TOWN_HAZE 0.85
#endif

vec3 ground(vec3 n, vec3 view, float calm) {
  vec2 uv = skinUv(n, uSpin);
  float bias = calm * 0.9;
  vec4 paint = texture(uPaint, uv, bias);
  vec4 mask = texture(uMask, uv, bias);
  // The same height map again, much finer: keeps the ground crisp where the painted texture runs out of pixels.
#ifdef LOW
  float grain = 0.0;
#else
  float grain = texture(uMask, uv * 7.0).g - 0.4;
#endif
  vec3 albedo = paint.rgb * paint.rgb * (1.0 + grain * 0.35 * (1.0 - paint.a) * (1.0 - calm * 0.7));

  float facing = max(dot(n, view), 0.0);
  float sunUp = dot(n, uSunGround);
  float day = smoothstep(-0.07, 0.13, sunUp);
  float dusk = smoothstep(-0.10, 0.0, sunUp) * smoothstep(0.15, 0.02, sunUp);

  // Which way the sun lies along the ground, in texture space: relief, cloud volume and cloud shadow all step along it.
  vec3 along = uSkin * (uSunGround - n * sunUp);
  vec2 toSun = along.xy / (uSpan * uZoom);
  float relief = (mask.g - texture(uMask, uv + toSun * uLift * 0.85, bias).g) * (1.0 - paint.a);
  vec3 sunlight = mix(uSunColor, uSunColor * uDawn, dusk * 0.85);

  vec2 cuv = skinUv(n, vec2(uCloudSpin.x, 0.0)), wuv = skinUv(n, vec2(uCloudSpin.y, uCloudSpin.z)) * 1.7;
  vec2 lift = toSun * uLift;                      // longer, and a storm's eye shows up twice
#ifdef LOW
  float edge = 0.0;
#else
  float edge = texture(uMask, cuv * 5.0, bias).a - 0.5;
#endif
  float cloud = texture(uMask, cuv, bias).b;
  cloud = smoothstep(0.08, 0.95, cloud + edge * 0.30 * (1.0 - abs(cloud * 2.0 - 1.0))) * uCloudiness;
  float wisp = texture(uMask, wuv, bias).a * 0.42 * uCloudiness;
  float shade = texture(uMask, cuv + lift, bias + 2.5).b * uCloudiness;

  float shadow = 1.0 - 0.72 * smoothstep(0.1, 0.8, shade);
  vec3 col = albedo * (sunlight * day * shadow * (1.0 + clamp(relief * 5.0, -0.7, 0.9)) + uAir * (0.10 + 0.22 * day));

  // Sun on water: a wide sheen, and a hard glint inside it.
  vec3 halfway = normalize(uSunGround + view);
  float gloss = max(dot(n, halfway), 0.0);
  col += paint.a * day * shadow * sunlight * (pow(gloss, 60.0) * 0.30 + pow(gloss, 420.0) * (0.7 + grain) * 0.9);

#ifdef LAVA
  float night = 1.0 - day * 0.82;
  float throb = 0.75 + 0.25 * sin(uTime * 0.7 + uv.x * 90.0 + uv.y * 60.0);
  vec3 glow = uLightColor * mask.r * mask.r * night * throb * uLights;
#else
  float night = smoothstep(0.06, -0.05, sunUp);
  float twinkle = 0.86 + 0.14 * sin(uTime * 2.3 + dot(floor(uv * 900.0), vec2(1.7, 2.9)));
#ifdef TOWNS
  // Here the texture says how many people live where. Street lamps are drawn at the screen's own sharpness, and more
  // people means more of them, not brighter ones.
  vec2 streets = uv * 620.0, avenues = uv * 270.0;
  float px = max(length(dFdx(streets)), length(dFdy(streets)));
  float lamps = 0.0;
  float crowd = mask.r * (0.45 + 0.9 * mask.r) * uLights;
  if (crowd * night > 0.001) lamps = lampsIn(streets, crowd * 2.0, px) + lampsIn(avenues + 7.0, crowd * 1.4, px * 0.44) * 1.6;
  vec3 glow = uLightColor * (lamps * (0.8 + 0.6 * mask.r) + crowd * mask.r * 0.13) * night * twinkle;
#else
  vec3 glow = uLightColor * mask.r * night * twinkle * uLights;
#endif
#endif
#ifndef LAVA
  glow *= 1.0 - 0.75 * cloud;                     // lava burns through; a street lamp does not
#endif
  col += glow * (1.0 - calm * 0.35);

  // Towns under a cloud are a soft glow in it, not points on top of it.
#if defined(LOW) || defined(LAVA)
  vec3 below = glow * 0.25;
#else
  vec3 below = uLightColor * texture(uMask, uv, 4.5).r * night * uLights * TOWN_HAZE;
#endif

  // Clouds: brighter on the side that faces the sun, with the ground's light under thin parts.
  float puff = clamp((cloud - shade * 0.95) * 1.9 + 0.62 + edge * 0.55, 0.15, 1.15);
  vec3 cloudLit = mix(uAir * 0.55 + 0.12, vec3(1.0), puff) * sunlight * day * 0.92 + uAir * 0.05 + below;
  float cover = clamp(cloud + wisp * (1.0 - cloud), 0.0, 1.0);
  col = mix(col, cloudLit, cover * mix(0.94, 0.72, calm));

#ifdef RING
  // The ring's shadow, thrown on the cloud tops.
  float dn = dot(uSunGround, uRingAxis), tn = -dot(n, uRingAxis) / dn;
  if (tn > 0.0) col *= 1.0 - 0.55 * day * ringDensity(length(n + uSunGround * tn));
#endif

  col *= 1.0 - uShade * calm * (1.0 - 0.6 * cover);                                                    // ships must be the brightest thing here

  // Air: looking along it near the limb, it hides the ground and glows.
  float thick = pow(1.0 - facing, 4.2);
  float lit = smoothstep(-0.16, 0.18, sunUp);
  vec3 toward = mix(uAir, uDawn * vec3(1.0, 0.82, 1.05), clamp(dusk * 0.75 + 0.65 * pow(max(dot(-view, uSunSky), 0.0), 40.0), 0.0, 1.0));
  col = mix(col, toward * lit * 1.05, clamp(thick * (0.92 + uBlue * 0.5) + uBlue * 0.08, 0.0, 0.94));
  return col;
}

void main() {
  vec3 rd = normalize(vRay);
  float b = dot(uFrom, rd);
  float away = dot(uFrom, uFrom) - b * b;       // squared distance of the ray from the planet's centre
  float miss = sqrt(max(away, 0.0));
  float px = fwidth(miss);
  float inside = b < 0.0 ? smoothstep(px, -px, miss - 1.0) : 0.0;
  float above = max(miss - 1.0, 0.0);

  vec3 col = vec3(0.0);
  float sunDot = dot(rd, uSunSky);
  float toSun = acos(clamp(sunDot, -1.0, 1.0));

  if (inside < 1.0) {
    col = skyColor(rd, above);
    float disc = smoothstep(uSunSize * 1.08, uSunSize * 0.94, toSun);
    col += uSunColor * disc * 9.0 * uSunPower * uDisc;
  }

#ifdef RING
  float hitRing = -dot(uFrom, uRingAxis) / dot(rd, uRingAxis);
  vec3 onRing = uFrom + rd * hitRing;
  float ring = hitRing > 0.0 ? ringDensity(length(onRing)) : 0.0;
  // In the planet's shadow the ring goes dark.
  float back = dot(onRing, uSunGround);
  float dark = back < 0.0 ? smoothstep(0.97, 1.03, length(onRing - uSunGround * back)) : 1.0;
  vec3 ringCol = mix(vec3(0.60, 0.56, 0.86), vec3(1.0, 0.94, 0.90), ring) * uSunColor * (0.10 + 0.85 * dark);
  if (inside < 1.0) col = mix(col, ringCol, ring * 0.9);
#endif

  if (inside > 0.0) {
    float near = -b - sqrt(max(1.0 - away, 0.0));
    vec3 n = normalize(uFrom + rd * near);
    float calm = uCalm * smoothstep(0.62, 0.20, vNdc.y) * smoothstep(1.25, 0.75, abs(vNdc.x));
    vec3 land = ground(n, -rd, calm);
    col = mix(col, land, inside);
  }

  // The glowing shell just outside the limb, gold where the sun is about to rise through it.
  vec3 nearest = normalize(uFrom - rd * b);
  float lit = smoothstep(-0.22, 0.22, dot(nearest, uSunGround));
  float gold = pow(max(sunDot, 0.0), 60.0);
  vec3 shell = mix(uAir, uDawn, clamp(gold * 1.2, 0.0, 1.0));
  float glowOut = exp(-above * 95.0) * 0.95 + exp(-above * 32.0) * 0.17;
  col += shell * glowOut * lit * (1.0 - inside) * (1.0 - uBlue * 0.6);
  col += shell * inside * exp(-max(1.0 - miss, 0.0) * 160.0) * lit * 0.55;

  // Glare lives in the lens, so it lies over sky and ground alike.
  float glare = exp(-toSun * 26.0) * 0.85 + exp(-toSun * 8.0) * 0.16;
#ifdef LOW
  float rays = 0.14;
#else
  float angle = atan(dot(rd - uSunSky * sunDot, uView0), dot(rd - uSunSky * sunDot, uView1));
  float rays = pow(0.5 + 0.5 * noise(vec3(cos(angle) * 5.0, sin(angle) * 5.0, uTime * 0.12)), 3.0);
#endif
  col += uSunColor * mix(vec3(1.0), uDawn, 0.45) * (glare + rays * exp(-toSun * 11.0) * 0.55) * uSunPower;

  if (uHeat > 0.0) {
    float low = smoothstep(0.15, -1.1, vNdc.y);
    col += uHeat * vec3(1.0, 0.36, 0.10) * low * low * (0.34 + 0.12 * noise(vec3(vNdc * vec2(3.0, 5.0) + vec2(0.0, -uTime * 0.5), uTime * 0.3)));
  }
  outColor = vec4(col, 1.0);
}
`;

/** How the planet hangs in the frame, in angles from the camera's resting axis (radians). */
export interface PlanetPose {
  /** Angular radius: bigger is closer and flatter. */
  size: number;
  yaw: number;
  /** Elevation of the limb's highest point above the view axis. */
  limb: number;
  /** The sun in the sky, from the view axis. */
  sunYaw: number;
  sunPitch: number;
  /** Direction of the light that falls on the planet, in view axes: right, up, toward the camera. */
  light: [number, number, number];
  zoom: number;
}

export interface PlanetLook {
  sun: THREE.ColorRepresentation; air: THREE.ColorRepresentation; dawn: THREE.ColorRepresentation;
  skyLow: THREE.ColorRepresentation; skyHigh: THREE.ColorRepresentation; nebula: THREE.ColorRepresentation;
  /** Which shader: what shines at night, or a ring. */
  kind: Kind;
  lights: THREE.ColorRepresentation; cloudiness: number; shade: number; sunSize: number; ring?: { axis: [number, number, number]; span: [number, number] };
}

/** The camera at rest: what the planet is hung from. */
export interface RestView { pos: THREE.Vector3; right: THREE.Vector3; up: THREE.Vector3; forward: THREE.Vector3; tanX: number; tanY: number }

export type Kind = 'plain' | 'LAVA' | 'RING' | 'TOWNS';
const KINDS: readonly Kind[] = ['plain', 'LAVA', 'RING', 'TOWNS'];
const WIDE = { span: 2.7, freq: 3.0 }, CLOSE = { span: 0.98, freq: 8.5 };      // a whole globe behind a menu, or the ground under a battle
const STRIP = 32;                        // rows painted ahead of time in one frame
const GLOBE = 512;                       // the skin of a planet far off: it is never more than a few hundred pixels across

const RADIUS = 600;                      // world units; far enough that parallax against the ships feels vast

const fits = (s: Surface, ground: Ground, span: number, size: number): boolean =>
  s.ground.key === ground.key && s.span === span && s.size >= size;

export class Planet {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  readonly sunSky = new THREE.Vector3(0, 1, 0);
  readonly centre = new THREE.Vector3();
  private readonly materials = new Map<string, THREE.ShaderMaterial>();
  private readonly uniforms;
  private readonly painter: SurfacePainter;
  /** The skin of the place on show; the one before it, or the one the next picture will need; and the place from far off. */
  private worn: Surface | null = null;
  private spare: Surface | null = null;
  private globe: Surface | null = null;
  private kind: Kind = 'plain';
  private low = false;
  private readonly geometry = fullscreenTriangle();
  private readonly axis = { x: new THREE.Vector3(), y: new THREE.Vector3(), z: new THREE.Vector3() };
  private readonly tilt = new THREE.Matrix4();

  constructor(renderer: THREE.WebGLRenderer) {
    this.painter = new SurfacePainter(renderer);
    const color = (): { value: THREE.Color } => ({ value: new THREE.Color() });
    this.uniforms = {
      uTan: { value: new THREE.Vector2(1, 1) }, uView: { value: new THREE.Matrix3() }, uView0: { value: new THREE.Vector3(1, 0, 0) },
      uView1: { value: new THREE.Vector3(0, 1, 0) }, uFrom: { value: new THREE.Vector3(0, 0, 2) }, uSkin: { value: new THREE.Matrix3() },
      uSpin: { value: new THREE.Vector2() }, uCloudSpin: { value: new THREE.Vector3() }, uSpan: { value: 1 }, uZoom: { value: 1 },
      uPaint: { value: null as THREE.Texture | null }, uMask: { value: null as THREE.Texture | null },
      uSunGround: { value: new THREE.Vector3(0, 1, 0) }, uSunSky: { value: this.sunSky }, uSunColor: color(), uAir: color(), uDawn: color(),
      uSkyLow: color(), uSkyHigh: color(), uNebula: color(), uLightColor: color(), uLights: { value: 1 }, uCloudiness: { value: 1 },
      uCalm: { value: 1 }, uShade: { value: 0 }, uLift: { value: 0 }, uBlue: { value: 0 }, uHeat: { value: 0 }, uSunSize: { value: 0.02 }, uSunPower: { value: 1 }, uDisc: { value: 1 }, uTime: { value: 0 },
      uRingAxis: { value: new THREE.Vector3(0, 1, 0) }, uRingSpan: { value: new THREE.Vector2(1.3, 2) },
    };
    this.mesh = new THREE.Mesh(this.geometry, this.material('plain'));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -100;
  }

  get u(): typeof this.uniforms { return this.uniforms; }

  /** One shader per kind of planet, kept: switching regions must not build one in the middle of a jump. */
  private material(kind: Kind, low = this.low): THREE.ShaderMaterial {
    const key = `${kind}/${low}`;
    let m = this.materials.get(key);
    if (!m) {
      const defines: Record<string, string> = {};
      if (kind !== 'plain') defines[kind] = '';
      if (low) defines['LOW'] = '';
      m = new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3, vertexShader: VERTEX, fragmentShader: `uniform vec3 uView0;\nuniform vec3 uView1;\n${FRAGMENT}`, defines,
        uniforms: this.uniforms, depthTest: false, depthWrite: false,
      });
      this.materials.set(key, m);
    }
    return m;
  }

  /** Every kind of planet, full and plain, as something to compile ahead of time. Never drawn. */
  rehearsal(): THREE.Object3D {
    return new THREE.Group().add(...KINDS.flatMap((k) => [true, false].map((low) => new THREE.Mesh(this.geometry, this.material(k, low)))));
  }

  setLow(on: boolean): void {
    this.low = on;
    this.mesh.material = this.material(this.kind);
  }

  /** Say what to show. Nothing is painted before wear(). */
  dress(ground: Ground, look: PlanetLook, wide: boolean, size: number): void {
    const { span, freq } = wide ? WIDE : CLOSE;
    // One that is finer than asked for will do: stepping down in the middle of a battle must not paint a planet.
    if (!this.worn || !fits(this.worn, ground, span, size)) {
      // Going back and forth between a menu and a battle swaps the two skins and paints nothing.
      const next = this.spare && fits(this.spare, ground, span, size) ? this.spare : this.painter.begin(ground, span, freq, size);
      if (this.spare !== next) this.spare?.target.dispose();
      this.spare = this.worn;
      this.worn = next;
    }
    const u = this.uniforms;
    u.uSunColor.value.set(look.sun); u.uAir.value.set(look.air); u.uDawn.value.set(look.dawn);
    u.uSkyLow.value.set(look.skyLow); u.uSkyHigh.value.set(look.skyHigh); u.uNebula.value.set(look.nebula);
    u.uLightColor.value.set(look.lights).multiplyScalar(2.2);
    u.uCloudiness.value = look.cloudiness;
    u.uShade.value = look.shade;
    u.uSunSize.value = look.sunSize;
    if (look.ring) u.uRingSpan.value.set(...look.ring.span);
    this.kind = look.kind;
    this.mesh.material = this.material(this.kind);
  }

  /**
   * Put the skin on for this frame. `flight` is null when the planet is near. Otherwise it is far off, wearing a small
   * skin of the whole globe, and that is the time to paint the ground below it: `flight` goes 0..1 until it is needed.
   */
  wear(flight: number | null): void {
    const near = this.worn;
    if (!near) throw new Error('a planet without a place');
    if (flight === null) {
      this.painter.paint(near, near.size - near.rows);
      this.bind(near);
      return;
    }
    if (!this.globe || !fits(this.globe, near.ground, WIDE.span, GLOBE)) {
      this.globe?.target.dispose();
      this.globe = this.painter.begin(near.ground, WIDE.span, WIDE.freq, GLOBE);
      this.painter.paint(this.globe, GLOBE);
    }
    this.bind(this.globe);
    const due = Math.ceil(near.size * Math.min(1, flight)) - near.rows;
    if (due > 0) this.painter.paint(near, due);
  }

  private bind(s: Surface): void {
    const u = this.uniforms;
    u.uPaint.value = s.target.textures[0]!;
    u.uMask.value = s.target.textures[1]!;
    u.uSpan.value = s.span;
    u.uLift.value = s.span === WIDE.span ? 0.022 : 0.0075;
  }

  /** Get every painter's shader ready: the next flight may lead anywhere. */
  link(): void { this.painter.link(); }

  /** Start on the skin the next picture will need. work() paints it. */
  prepare(ground: Ground, wide: boolean, size: number): void {
    const { span, freq } = wide ? WIDE : CLOSE;
    if ([this.worn, this.spare].some((s) => s && fits(s, ground, span, size))) return;
    this.spare?.target.dispose();
    this.spare = this.painter.begin(ground, span, freq, size);
  }

  /** A few rows of the next skin. True when there is nothing left to paint. */
  work(): boolean {
    if (!this.spare || this.spare.rows >= this.spare.size) return true;
    if (this.painter.ready(this.spare)) this.painter.paint(this.spare, STRIP);
    return false;
  }

  /** The graphics card lost everything: what was painted once is gone. */
  forget(): void {
    for (const s of [this.worn, this.spare, this.globe]) s?.target.dispose();
    this.worn = this.spare = this.globe = null;
  }

  /** Hang the planet and sun in the frame of a resting camera. */
  hang(view: RestView, pose: PlanetPose, ring?: [number, number, number]): void {
    const pitch = pose.limb - pose.size;
    const { x, y, z } = this.axis;
    const toCentre = z.copy(view.forward).multiplyScalar(Math.cos(pitch) * Math.cos(pose.yaw))
      .addScaledVector(view.right, Math.cos(pitch) * Math.sin(pose.yaw)).addScaledVector(view.up, Math.sin(pitch));
    this.centre.copy(view.pos).addScaledVector(toCentre, RADIUS / Math.sin(pose.size));
    // Planet-local axes: z faces the camera, then leans up so the middle of the texture is the middle of what we see.
    z.negate();
    x.copy(view.right).addScaledVector(z, -view.right.dot(z)).normalize();
    y.crossVectors(z, x);
    const lean = (Math.PI / 2 - pose.size) * 0.6, c = Math.cos(lean), s = Math.sin(lean);
    const zx = z.x * c + y.x * s, zy = z.y * c + y.y * s, zz = z.z * c + y.z * s;
    y.set(y.x * c - z.x * s, y.y * c - z.y * s, y.z * c - z.z * s);
    z.set(zx, zy, zz);
    this.uniforms.uSkin.value.setFromMatrix4(this.tilt.makeBasis(x, y, z)).transpose();
    this.uniforms.uZoom.value = pose.zoom;
    this.uniforms.uSunGround.value.set(0, 0, 0).addScaledVector(view.right, pose.light[0]).addScaledVector(view.up, pose.light[1])
      .addScaledVector(view.forward, -pose.light[2]).normalize();
    this.sunSky.copy(view.forward).multiplyScalar(Math.cos(pose.sunPitch) * Math.cos(pose.sunYaw))
      .addScaledVector(view.right, Math.cos(pose.sunPitch) * Math.sin(pose.sunYaw)).addScaledVector(view.up, Math.sin(pose.sunPitch));
    if (ring) this.uniforms.uRingAxis.value.set(0, 0, 0).addScaledVector(view.right, ring[0]).addScaledVector(view.up, ring[1]).addScaledVector(view.forward, -ring[2]).normalize();
  }

  /** Follow the live camera (parallax, shake and cues move it off its rest). */
  follow(camera: THREE.PerspectiveCamera): void {
    const u = this.uniforms, tan = Math.tan((camera.fov * Math.PI) / 360) / camera.zoom;
    u.uTan.value.set(tan * camera.aspect, tan);
    u.uView.value.setFromMatrix4(camera.matrixWorld);
    u.uView0.value.setFromMatrixColumn(camera.matrixWorld, 0);
    u.uView1.value.setFromMatrixColumn(camera.matrixWorld, 1);
    u.uFrom.value.copy(camera.position).sub(this.centre).divideScalar(RADIUS);
  }

  dispose(): void {
    this.forget();
    this.painter.dispose();
    for (const m of this.materials.values()) m.dispose();
    this.geometry.dispose();
  }
}
