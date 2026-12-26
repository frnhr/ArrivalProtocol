import * as THREE from 'three';
import type { Frame } from '../game/contracts';
import { BEAT, HULLS, TUNE } from '../sim/files';
import type { Event, State } from '../sim/types';
import { Gate, GATE_RADIUS } from './shaders/gate';
import { Planet, type PlanetLook, type PlanetPose, type RestView } from './shaders/planet';
import { BattlePlane, MAX_BLOCKERS } from './shaders/plane';
import { Stars } from './shaders/stars';
import { Streaks } from './shaders/streaks';
import type { RenderCtx, WorldLayer } from './types';

// Everything that is not a ship: planet, sky, sun, weather, the gate and the plane's few marks. It reads the State and
// never decides anything: how close the planet is, how angry the sun is and how many lamps burn all follow from ticks.

/** What the camera's scripted moments ask of the world. All 0..1, all 0 in an ordinary battle. */
export interface Drive {
  warp: number;                    // stars stretched to lines, planet not there yet
  away: number;                    // planet still far off
  swallow: number;                 // the gate's tunnel takes over
  dawn: number;                    // down to the surface, sun coming up
}

export interface World extends WorldLayer {
  readonly gateRadius: number;
  readonly drive: Drive;
  /** For the post step: how hard hot air shimmers, and how far re-entry fire reaches into the frame. Both 0..1. */
  readonly haze: number;
  readonly ember: number;
  gateHover: boolean;
  /** Where a body is drawn, so its flare shadow sticks to it. */
  locate: (body: number, out: THREE.Vector3) => THREE.Vector3 | null;
  /** The resting camera moved (resize, menu or battle). */
  rest(view: RestView, width: number, height: number): void;
  /** Apply ctx.quality to what is on show. */
  regrade(): void;
  /** The planet that comes next: painted a little at a time by work(), so that opening it does not stutter. */
  prepare(region: number, idle: boolean): void;
  /** True when there is nothing left to paint ahead. */
  work(): boolean;
  /** Shaders that are not in the scene now but will be. */
  rehearsal(): THREE.Object3D;
  /** The graphics context came back empty: paint again what was painted once. */
  restore(): void;
}

interface Region { look: PlanetLook; tint: string; dust: [string, string]; power: number; battle: Hang; menu: Hang;
  /** Turns the menu's planet so that land, and with it city lights, lies across the night side. */
  menuDrift: [number, number] }
/** A pose in screen terms: positions are in half-frames from the middle, so it holds at every aspect ratio. */
interface Hang { size: number; x: number; limb: number; sun: [number, number]; light: [number, number, number]; zoom: number }

const DEG = Math.PI / 180;
const BATTLE: Hang = { size: 57, x: 0, limb: 0.7, sun: [-0.56, 0.82], light: [-0.95, 0.17, 0.0], zoom: 1 };
const MENU: Hang = { size: 33, x: 0.36, limb: 0.62, sun: [-0.36, 0.60], light: [-0.80, 0.45, -0.36], zoom: 1 };
const LOW: Hang = { size: 69, x: 0, limb: 0.78, sun: [-0.58, 0.90], light: [-0.88, 0.36, -0.1], zoom: 0.72 };
const ENTRY_END: Hang = { size: 78, x: 0, limb: 0.86, sun: [-0.45, 1.02], light: [-0.6, 0.75, 0.1], zoom: 0.62 };
const SURFACE: Hang = { size: 76, x: 0, limb: 0.16, sun: [0.12, 0.21], light: [0.04, 0.16, -1], zoom: 0.8 };
/** Behind the opening film: a little further out than a battle, so the convoy has sky above it. */
const FILM: Hang = { size: 50, x: 0.10, limb: 0.60, sun: [-0.60, 0.80], light: [-0.86, 0.34, -0.16], zoom: 1.1 };
const FAR: Hang = { size: 5, x: 0.15, limb: 0.35, sun: [-0.56, 0.82], light: [-0.8, 0.5, 0.2], zoom: 1 };

const REGIONS: readonly Region[] = [
  { look: { sun: '#fff0da', air: '#46bfe6', dawn: '#ffab52', skyLow: '#0d2c58', skyHigh: '#070d2c', nebula: '#1c3d78', lights: '#ffd08a', cloudiness: 1, shade: 0.27, sunSize: 0.017 },
    tint: '#a9e4ee', dust: ['#ffe2b0', '#8fd8e6'], power: 1.55, battle: BATTLE, menu: MENU, menuDrift: [-0.6, 0] },
  { look: { sun: '#ffd0a0', air: '#d9744a', dawn: '#ff6a26', skyLow: '#3a1826', skyHigh: '#150a1e', nebula: '#7a2c34', lights: '#ff7a1e', cloudiness: 0.8, shade: 0.46, sunSize: 0.024 },
    tint: '#ffcfa6', dust: ['#ffb070', '#c98a7a'], power: 1.35, battle: BATTLE, menu: MENU, menuDrift: [0, 0] },
  { look: { sun: '#dce9ff', air: '#a99cff', dawn: '#ffc6ee', skyLow: '#1f1d56', skyHigh: '#0a0a26', nebula: '#352c80', lights: '#cfd4ff', cloudiness: 0.7, shade: 0.34, sunSize: 0.013,
    ring: { axis: [0.20, 0.69, 0.69], span: [1.30, 2.02] } },
    tint: '#cfcaff', dust: ['#f0ecff', '#a9b4ff'], power: 1.5, battle: { ...BATTLE, size: 53, limb: 0.60 }, menu: MENU, menuDrift: [0, 0] },
  { look: { sun: '#fff1d4', air: '#62bdff', dawn: '#ffbe74', skyLow: '#0f3c6c', skyHigh: '#071536', nebula: '#22557c', lights: '#ffb347', cloudiness: 0.95, shade: 0.27, sunSize: 0.022 },
    tint: '#c4ecff', dust: ['#fff0cc', '#a6e0ff'], power: 1.6, battle: BATTLE, menu: { ...MENU, light: [-0.74, 0.40, -0.54] }, menuDrift: [-0.6, 0] },
];

const GATE_AT = new THREE.Vector3(16.6, 2.6, -9.6);
const GATE_FACES = new THREE.Vector3(-0.62, 0.34, 0.72);
/** Where on Arrival's map you come down (radians of drift): a coast, so there is land for the lights. */
const HOME_COAST = [0.2, -0.3] as const;
const NO_DRIFT = [0, 0] as const;
const FLARE_WARN = 3;              // beats of build-up before a flare lands
const SWEEP_SECONDS = 0.6;
const ARRIVE_SECONDS = 2.6;        // homecoming: the lights come up as long as the counter of people runs
/** The first three hundred people are a few dim lamps, fifty thousand a bright coast: every run home can be seen. */
const lightsFor = (people: number): number => (people <= 0 ? 0 : Math.max(0.3, Math.min(1.3, 0.38 * Math.log10(1 + people) - 0.5)));

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const smooth = (a: number, b: number, v: number): number => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/** A small seeded generator: the same sky every time, so a system looks the same when you come back to it. */
function seeded(seed: number): () => number {
  let s = seed;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

function blend(out: Hang, to: Hang, t: number): void {
  if (t <= 0) return;
  out.size = mix(out.size, to.size, t); out.x = mix(out.x, to.x, t); out.limb = mix(out.limb, to.limb, t); out.zoom = mix(out.zoom, to.zoom, t);
  for (let i = 0; i < 2; i++) out.sun[i] = mix(out.sun[i]!, to.sun[i]!, t);
  for (let i = 0; i < 3; i++) out.light[i] = mix(out.light[i]!, to.light[i]!, t);
}

export function createWorld(ctx: RenderCtx): World {
  const group = new THREE.Group();
  const random = seeded(20);
  const planet = new Planet(ctx.renderer);
  const stars = new Stars(1500, random);
  const plane = new BattlePlane();
  const gate = new Gate();
  const dust = new Streaks({ count: 130, box: [64, 30, 44], width: 0.045, length: 0, hot: '#ffffff', cool: '#ffffff', wander: 0.8 }, random);
  const warpLines = new Streaks({ count: 420, box: [44, 30, 120], width: 0.05, length: 9, hot: '#ffffff', cool: '#5fc8ff' }, random);
  const plasmaFine = new Streaks({ count: 260, box: [74, 26, 40], width: 0.06, length: 5, hot: '#ffe2a0', cool: '#ff6a1a', cover: 0.7 }, random);
  const plasmaBroad = new Streaks({ count: 46, box: [90, 24, 44], width: 0.75, length: 13, hot: '#ff8a20', cool: '#f0432a', cover: 0.85 }, random);
  dust.centre.set(0, 4, 2); dust.along.set(-0.96, 0.12, 0.26).normalize();
  plasmaFine.centre.set(0, 5, 2); plasmaBroad.centre.set(0, -3, 0);
  plasmaFine.along.set(-0.93, 0.20, 0.30).normalize(); plasmaBroad.along.copy(plasmaFine.along);
  dust.mesh.renderOrder = 30; plasmaFine.mesh.renderOrder = 45; plasmaBroad.mesh.renderOrder = -80; warpLines.mesh.renderOrder = 60;

  gate.place(GATE_AT, GATE_FACES);
  group.add(planet.mesh, stars.mesh, plane.group, gate.group, dust.mesh, warpLines.mesh, plasmaFine.mesh, plasmaBroad.mesh);
  ctx.scene.add(group);

  const drive: Drive = { warp: 0, away: 0, swallow: 0, dawn: 0 };
  const now: Hang = { size: 0, x: 0, limb: 0, sun: [0, 0], light: [0, 0, 0], zoom: 1 };
  const pose: PlanetPose = { size: 1, yaw: 0, limb: 0, sunYaw: 0, sunPitch: 0, light: now.light, zoom: 1 };
  const axes = new THREE.Matrix3(), at = new THREE.Vector3(), hot = new THREE.Color(), cool = new THREE.Color();
  let view: RestView | null = null, width = 1, height = 1;
  let region = 0, idle = false, entry = false, film = false, lights = 0;
  let settled = 0;                        // 0..1: the towns of the people who just landed, lighting up after the dawn
  let side = -1;                          // which side the sun stands on: a flare must come from where the rules say
  let clock = 0, dustTravel = 0, warpTravel = 0, plasmaTravel = 0, cloudTravel = 0;
  let sweep = -1, wash = 0, burst = 0, scorch = 0, haze = 0, ember = 0, near = 0;

  function wear(): void {
    const r = REGIONS[region]!;
    planet.setLow(ctx.quality === 'low');
    // The film flies over the ground the first battle is fought on.
    planet.dress(region, r.look, idle && !film, skinSize());
    planet.u.uSunColor.value.multiplyScalar(r.power);
  }
  const skinSize = (): number => (ctx.quality === 'high' ? 2048 : 1024);

  function setRegion(next: number, opts: Parameters<WorldLayer['setRegion']>[1] = {}): void {
    const r = REGIONS[next];
    if (!r) throw new Error(`no region ${next}`);
    region = next; idle = opts.idle ?? false; entry = opts.entry ?? false; film = opts.film ?? false; lights = opts.lights ?? 0; settled = 0;
    wear();
    planet.u.uLights.value = 1;
    planet.u.uCalm.value = idle ? 0 : 1;
    plane.uniforms.uTint.value.set(r.tint);
    plane.uniforms.uSunColor.value.set(r.look.sun).lerp(hot.set(r.look.dawn), 0.45).multiplyScalar(1.5);
    dust.tint(hot.set(r.dust[0]), cool.set(r.dust[1]));
    warpLines.tint(hot.set('#ffffff'), cool.set(r.look.air).multiplyScalar(1.4));
    side = -1; near = 0; sweep = -1; wash = burst = scorch = haze = ember = 0;
    ctx.sun.set(-0.4, 0.62, -0.67).normalize();
  }

  function open(state: State): void {
    gate.reset();
    if (state.flare) {
      side = Math.sign(state.flare.dx) || -1;
      ctx.sun.set(state.flare.dx * 0.8, 0.62, state.flare.dz * 0.8).normalize();
      plane.uniforms.uSun.value.set(state.flare.dx, state.flare.dz);
    }
    near = state.mods.lowOrbit ? 1 : 0;
  }

  function events(list: Event[]): void {
    for (const e of list) {
      if (e.k === 'flare') {
        sweep = 0; wash = 1; burst = 1;
        ctx.shake(0.55);
        ctx.flash(0.4, REGIONS[region]!.look.dawn);
      } else if (e.k === 'scorch') {
        scorch = 1;
        ctx.shake(0.5);
        ctx.flash(0.16, '#ff6a20');
      } else if (e.k === 'gate') ctx.flash(0.12, '#5dffa0');
    }
  }

  /** Beats until the flare, its wall and the shadows, from the State alone. */
  function frameFlare(f: Frame): number {
    const flare = f.state.flare, u = plane.uniforms;
    if (!flare || idle) { u.uWarn.value = 0; plane.showCurtain(0); return 0; }
    const left = (flare.next - f.state.tick - f.alpha) / BEAT;
    const warn = smooth(FLARE_WARN, 0.2, left);
    u.uWarn.value = Math.max(0.3, warn, wash);          // shadows are always there to plan with; they deepen as it nears
    if (sweep >= 0) {
      sweep += f.dt / SWEEP_SECONDS;
      u.uFront.value = mix(-19, 24, sweep);
      plane.showCurtain(smooth(1.05, 0.7, sweep));
      if (sweep > 1.05) sweep = -1;
    } else {
      u.uFront.value = mix(-34, -19, clamp01(1 - left));
      plane.showCurtain(smooth(1, 0.3, left) * 0.8);
    }
    if (sweep < 0) wash = Math.max(0, wash - f.dt * 0.9);
    burst = Math.max(0, burst - f.dt * 1.6);
    u.uWash.value = Math.max(wash, smooth(1, 0, left) * 0.6);
    let n = 0;
    for (const b of f.state.bodies) {
      const r = HULLS[b.hull].r;
      if (r < TUNE.sunBlockR || n >= MAX_BLOCKERS) continue;
      const drawn = world.locate(b.id, at) ?? at.set(b.x, 0, b.z);
      u.uBlock.value[n++]!.set(drawn.x, drawn.z, r);
    }
    u.uBlocks.value = n;
    return warn;
  }

  function frame(f: Frame): void {
    if (!view) return;
    const pace = 0.35 + 0.65 * f.flow, { state } = f;
    clock += f.dt;
    const r = REGIONS[region]!, u = planet.u;

    const warn = frameFlare(f);
    const done = entry && state.entry ? clamp01((state.tick + f.alpha) / state.gateAt) : 0;
    const next = entry && state.entry ? clamp01((state.entry.next - state.tick - f.alpha) / state.entry.period) : 1;
    scorch = Math.max(0, scorch - f.dt * 0.75);

    // Coming home, the fight is over: fire, gate and grid leave the picture as the ground comes up.
    const space = 1 - smooth(0, 0.12, drive.dawn);
    plane.group.visible = gate.group.visible = !idle && space > 0 && drive.away < 0.5;

    // Hang the planet: the region's pose, pulled toward low orbit, the ground, the far distance or the dawn.
    const home = film ? FILM : idle ? r.menu : r.battle;
    now.size = home.size; now.x = home.x; now.limb = home.limb; now.zoom = home.zoom;
    now.sun[0] = home.sun[0]; now.sun[1] = home.sun[1];
    now.light[0] = home.light[0]; now.light[1] = home.light[1]; now.light[2] = home.light[2];
    blend(now, LOW, entry ? smooth(0, 0.5, done) : near);
    blend(now, ENTRY_END, smooth(0.35, 1, done));
    blend(now, FAR, drive.away);
    blend(now, SURFACE, drive.dawn);
    if (state.flare && !idle) now.sun[0] = 0.40 * side;
    else now.sun[0] *= -side;
    now.light[0] *= -side;
    pose.size = now.size * DEG; pose.zoom = now.zoom;
    pose.yaw = Math.atan(now.x * view.tanX); pose.limb = Math.atan(now.limb * view.tanY);
    pose.sunYaw = Math.atan(now.sun[0] * view.tanX); pose.sunPitch = Math.atan(now.sun[1] * view.tanY);
    planet.hang(view, pose, r.look.ring?.axis);
    planet.follow(ctx.camera);

    // Clouds turn even while time is stopped: frozen is not dead.
    const rush = 1 + near * 3 + done * done * 30 + drive.dawn * 4;
    cloudTravel += f.dt * pace * rush * (idle ? 0.8 : 1);
    const drift = idle && !film ? r.menuDrift : NO_DRIFT;
    u.uSpin.value.set(-cloudTravel * 0.0011 + drift[0] + drive.dawn * HOME_COAST[0], drift[1] + drive.dawn * HOME_COAST[1]);
    u.uCloudSpin.value.set(-cloudTravel * 0.0021, -cloudTravel * 0.0034, 0.1);
    u.uTime.value = clock % 3600;
    // The people you just landed: first lamps as the ground comes up, whole towns while they are being counted.
    if (drive.dawn >= 1) settled = Math.min(1, settled + f.dt / ARRIVE_SECONDS);
    if (region === 3) u.uLights.value = Math.max(lightsFor(lights), drive.dawn * 0.45 + settled * 0.85);
    u.uSunPower.value = 1 + warn * 1.6 + burst * 3.5;
    u.uBlue.value = Math.max(smooth(0.45, 1.05, done) * 0.85 * space, smooth(0.25, 1, drive.dawn) * 0.3);
    haze = Math.max(near, done * 0.8, scorch) * space;
    u.uHeat.value = near * 0.6 + (entry ? (0.12 + scorch * 0.5) * space : 0);
    u.uCalm.value = idle ? 0 : (1 - near * 0.5 - done * 0.7) * space;
    stars.frame(planet, clock, drive.warp, (1 - u.uBlue.value) * (1 - drive.swallow), width, height);

    dustTravel += f.dt * (0.25 + f.flow * 1.6) * (1 + near * 2 + done * 6);
    dust.frame(dustTravel, idle ? 0.35 : 0.55 * (1 - drive.warp), clock);
    warpTravel += f.dt * 150;
    warpLines.along.copy(view.forward).negate();
    warpLines.centre.copy(view.pos).addScaledVector(view.forward, 62);
    warpLines.frame(warpTravel, drive.warp * 1.5, clock, 4 + drive.warp * 22);

    const heat = entry ? (0.16 + 0.34 * done + (1 - next) ** 3 * 0.4 + scorch * 1.5) * space : 0;
    ember = entry ? clamp01(0.12 + 0.18 * done + (1 - next) ** 3 * 0.35 + scorch * 0.9) * space : 0;
    plasmaTravel += f.dt * (12 + 70 * scorch + 24 * done) * (0.25 + 0.75 * Math.max(f.flow, scorch));
    plasmaFine.frame(plasmaTravel, heat * 1.6, clock, 3 + scorch * 9);
    plasmaBroad.frame(plasmaTravel * 0.8, heat * 0.7, clock, 8 + scorch * 12);

    plane.uniforms.uGrid.value = (0.16 + 0.10 * f.flow) * (1 - drive.warp);
    plane.uniforms.uTime.value = clock % 3600;
    if (!idle) gate.frame(f.dt, clock, state.gateAt > 0 ? (state.tick + f.alpha) / state.gateAt : 1, world.gateHover, drive.swallow);
  }

  const world: World = {
    group, gate: gate.position, gateRadius: GATE_RADIUS + 0.9, drive, gateHover: false,
    get haze() { return haze; },
    get ember() { return ember; },
    locate: () => null,
    setRegion, open, events, frame,
    regrade: wear,
    prepare(next, menu) { planet.prepare(next, menu, skinSize()); },
    work: () => planet.work(),
    rehearsal: () => planet.rehearsal(),
    restore() { planet.forget(); wear(); },
    rest(next, w, h) {
      view = next; width = w; height = h;
      axes.set(next.right.x, next.up.x, -next.forward.x, next.right.y, next.up.y, -next.forward.y, next.right.z, next.up.z, -next.forward.z);
      stars.rest(next.pos, axes);
    },
    dispose() {
      ctx.scene.remove(group);
      for (const part of [planet, stars, plane, gate, dust, warpLines, plasmaFine, plasmaBroad]) part.dispose();
    },
  };
  return world;
}
