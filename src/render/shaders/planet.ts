import * as THREE from 'three';
import { fullscreenTriangle, paintSurface, type Surface } from './planetSurface';
import { NOISE } from './noise';

// Sky, sun, planet, clouds, atmosphere and ring in one full-screen draw. The planet is a true sphere found by a ray
// test, so its limb is exact at any size and the glow outside it costs nothing extra.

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
  float veil = fbm(q + fbm(q * 1.3 + 4.0, 3) * 1.6, 4);
  col += uNebula * pow(smoothstep(-0.25, 0.6, veil), 2.0);
  vec3 day = mix(uAir * 1.05, uAir * vec3(0.16, 0.36, 0.80), 1.0 - exp(-above * 30.0));
  return mix(col, day, uBlue);
}

vec3 ground(vec3 n, vec3 view, float calm) {
  vec2 uv = skinUv(n, uSpin);
  float bias = calm * 0.9;
  vec4 paint = texture(uPaint, uv, bias);
  vec4 mask = texture(uMask, uv, bias);
  // The same height map again, much finer: keeps the ground crisp where the painted texture runs out of pixels.
  float grain = texture(uMask, uv * 7.0).g - 0.4;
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
  float edge = texture(uMask, cuv * 5.0, bias).a - 0.5;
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
  vec3 glow = uLightColor * mask.r * night * twinkle * uLights;
#endif
  col += glow * (1.0 - calm * 0.35);

  // Clouds: brighter on the side that faces the sun, with the ground's light under thin parts.
  float puff = clamp((cloud - shade * 0.95) * 1.9 + 0.62 + edge * 0.55, 0.15, 1.15);
  vec3 cloudLit = mix(uAir * 0.55 + 0.12, vec3(1.0), puff) * sunlight * day * 0.92 + uAir * 0.05 + glow * 0.25;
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
    col += uSunColor * disc * 9.0 * uSunPower;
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
  float angle = atan(dot(rd - uSunSky * sunDot, uView0), dot(rd - uSunSky * sunDot, uView1));
  float rays = pow(0.5 + 0.5 * noise(vec3(cos(angle) * 5.0, sin(angle) * 5.0, uTime * 0.12)), 3.0);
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
  lights: THREE.ColorRepresentation; cloudiness: number; shade: number; sunSize: number; ring?: { axis: [number, number, number]; span: [number, number] };
}

/** The camera at rest: what the planet is hung from. */
export interface RestView { pos: THREE.Vector3; right: THREE.Vector3; up: THREE.Vector3; forward: THREE.Vector3; tanX: number; tanY: number }

const RADIUS = 600;                      // world units; far enough that parallax against the ships feels vast

export class Planet {
  readonly mesh: THREE.Mesh;
  readonly sunSky = new THREE.Vector3(0, 1, 0);
  readonly centre = new THREE.Vector3();
  private readonly material: THREE.ShaderMaterial;
  private readonly uniforms;
  private readonly skins = new Map<string, Surface>();
  private readonly geometry = fullscreenTriangle();
  private readonly axis = { x: new THREE.Vector3(), y: new THREE.Vector3(), z: new THREE.Vector3() };
  private readonly tilt = new THREE.Matrix4();

  constructor(private readonly renderer: THREE.WebGLRenderer) {
    const color = (): { value: THREE.Color } => ({ value: new THREE.Color() });
    this.uniforms = {
      uTan: { value: new THREE.Vector2(1, 1) }, uView: { value: new THREE.Matrix3() }, uView0: { value: new THREE.Vector3(1, 0, 0) },
      uView1: { value: new THREE.Vector3(0, 1, 0) }, uFrom: { value: new THREE.Vector3(0, 0, 2) }, uSkin: { value: new THREE.Matrix3() },
      uSpin: { value: new THREE.Vector2() }, uCloudSpin: { value: new THREE.Vector3() }, uSpan: { value: 1 }, uZoom: { value: 1 },
      uPaint: { value: null as THREE.Texture | null }, uMask: { value: null as THREE.Texture | null },
      uSunGround: { value: new THREE.Vector3(0, 1, 0) }, uSunSky: { value: this.sunSky }, uSunColor: color(), uAir: color(), uDawn: color(),
      uSkyLow: color(), uSkyHigh: color(), uNebula: color(), uLightColor: color(), uLights: { value: 1 }, uCloudiness: { value: 1 },
      uCalm: { value: 1 }, uShade: { value: 0 }, uLift: { value: 0 }, uBlue: { value: 0 }, uHeat: { value: 0 }, uSunSize: { value: 0.02 }, uSunPower: { value: 1 }, uTime: { value: 0 },
      uRingAxis: { value: new THREE.Vector3(0, 1, 0) }, uRingSpan: { value: new THREE.Vector2(1.3, 2) },
    };
    this.material = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: VERTEX, fragmentShader: `uniform vec3 uView0;\nuniform vec3 uView1;\n${FRAGMENT}`,
      uniforms: this.uniforms, depthTest: false, depthWrite: false,
    });
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -100;
  }

  get u(): typeof this.uniforms { return this.uniforms; }

  dress(region: number, look: PlanetLook, wide: boolean, size: number): void {
    const span = wide ? 2.7 : 0.98, freq = wide ? 3.0 : 8.5, key = `${region}/${wide}/${size}`;
    let skin = this.skins.get(key);
    if (!skin) {
      // Two skins are kept (a battle's and the menu's), so going back and forth to the map paints nothing.
      if (this.skins.size >= 2) {
        const oldest = this.skins.keys().next().value!;
        this.skins.get(oldest)!.target.dispose();
        this.skins.delete(oldest);
      }
      skin = paintSurface(this.renderer, region, span, freq, size);
      this.skins.set(key, skin);
    }
    const u = this.uniforms;
    u.uPaint.value = skin.target.textures[0]!;
    u.uMask.value = skin.target.textures[1]!;
    u.uSpan.value = span;
    u.uSunColor.value.set(look.sun); u.uAir.value.set(look.air); u.uDawn.value.set(look.dawn);
    u.uSkyLow.value.set(look.skyLow); u.uSkyHigh.value.set(look.skyHigh); u.uNebula.value.set(look.nebula);
    u.uLightColor.value.set(look.lights).multiplyScalar(2.2);
    u.uCloudiness.value = look.cloudiness;
    u.uLift.value = wide ? 0.022 : 0.0075;
    u.uShade.value = look.shade;
    u.uSunSize.value = look.sunSize;
    if (look.ring) u.uRingSpan.value.set(...look.ring.span);
    const defines: Record<string, string> = {};
    if (region === 1) defines['LAVA'] = '';
    if (look.ring) defines['RING'] = '';
    // Rebuild the shader only when the kind of planet changes, not on every battle.
    if (Object.keys(defines).join() !== Object.keys(this.material.defines ?? {}).join()) {
      this.material.defines = defines;
      this.material.needsUpdate = true;
    }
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
    for (const s of this.skins.values()) s.target.dispose();
    this.material.dispose();
    this.geometry.dispose();
  }
}
