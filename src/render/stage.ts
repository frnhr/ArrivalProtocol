import * as THREE from 'three';
import type { Frame, ScreenSpot, Stage } from '../game/contracts';
import { HULLS } from '../sim/files';
import type { State } from '../sim/types';
import { createFx } from './fx';
import { createHulls } from './hulls';
import { lightHulls } from './materials';
import { Post } from './post';
import type { FxLayer, HullLayer, RenderCtx } from './types';
import type { RestView } from './shaders/planet';
import { createWorld } from './world';

type CueName = Parameters<Stage['cue']>[0];
interface Cue { name: CueName; at: number; seconds: number; done: () => void }

const DEG = Math.PI / 180;
const FOV = 32;
const TILT = 50 * DEG;
/** What must fit: the plane and the gate beside it, with room for a hull that sits on the edge. */
const FIT = { x: 18.8, xNarrow: 21, near: 10.0, far: -9.2, gateTop: { y: 7.7, z: -10.6 } };
const CUE_SECONDS: Record<CueName, number> = { leave: 0.9, arrive: 1.9, hop: 0.75, jump: 1.5, death: 1.9, home: 5.5 };
const CALM_SECONDS = 0.6;               // every cue under reduced motion: a plain fade
const ARROW_REACH = 20;                 // px around an arrowhead that still grabs it

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const smooth = (a: number, b: number, v: number): number => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const easeOut = (t: number): number => 1 - (1 - clamp01(t)) ** 4;

/** Where the camera rests so the whole plane is in view. Pure geometry: a fixed tilt, only distance and aim change. */
function restingPose(aspect: number): { distance: number; aim: number } {
  const tanY = Math.tan((FOV / 2) * DEG), tanX = tanY * aspect, sin = Math.sin(TILT), cos = Math.cos(TILT);
  const screenY = (z: number, d: number, aim: number, y = 0): number => (y * cos - (z - aim) * sin) / ((d - (z - aim) * cos - y * sin) * tanY);
  const screenX = (d: number, aim: number): number => (aspect < 1 ? FIT.xNarrow : FIT.x) / ((d - (FIT.near - aim) * cos) * tanX);
  // The plane sits a little low, leaving the top of the frame to the planet's limb and the stars.
  const middle = aspect < 1 ? -0.02 : -0.20;
  let low = 15, high = 400, aim = 0;
  for (let i = 0; i < 40; i++) {
    const d = (low + high) / 2;
    let a = -30, b = 30;
    for (let k = 0; k < 30; k++) {
      aim = (a + b) / 2;
      if ((screenY(FIT.near, d, aim) + screenY(FIT.far, d, aim)) / 2 > middle) b = aim; else a = aim;
    }
    const fits = screenX(d, aim) < 1 && screenY(FIT.near, d, aim) > -0.92 && screenY(FIT.far, d, aim) < 0.56
      && screenY(FIT.gateTop.z, d, aim, FIT.gateTop.y) < 1;
    if (fits) high = d; else low = d;
  }
  return { distance: high, aim };
}

const EMPTY: State = {
  tick: 0, nextId: 1, bodies: [], youBody: 0, act: null, trace: 0, traceMax: 1, traceFrom: null, gateAt: 0, waves: [], flare: null, entry: null,
  mods: { lowOrbit: false, patches: [] }, over: null, events: [], combos: [], shake: [], lost: 0, killer: null,
};

/** The stage plus what a dev page needs: `auto` off = nothing moves but through frame(); `paint` off = skip the drawing. */
export interface StageHandle extends Stage { auto: boolean; paint: boolean; dispose(): void }

export const createStage = (host: HTMLElement): StageHandle => buildStage(host, createHulls, createFx, lightHulls);

/** The same stage with other ship and effect layers: dev/world.ts uses it to look at the world with plain blocks. */
export function buildStage(host: HTMLElement, makeHulls: (ctx: RenderCtx) => HullLayer, makeFx: (ctx: RenderCtx, hulls: HullLayer) => FxLayer,
  lightShips: (region: number) => void): StageHandle {
  const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: false, stencil: false, powerPreference: 'high-performance' });
  const element = document.createElement('div');
  element.style.cssText = 'position:absolute;inset:0;overflow:hidden;background:#060d24';
  renderer.domElement.style.cssText = 'display:block;width:100%;height:100%';
  element.append(renderer.domElement);
  host.append(element);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1.6, 0.5, 900);
  const post = new Post(renderer);
  let trauma = 0, frozenMs = 0;
  const flashColor = new THREE.Color();
  const ctx: RenderCtx = {
    scene, camera, renderer, sun: new THREE.Vector3(-0.4, 0.62, -0.67).normalize(), quality: 'high', reducedMotion: false,
    shake(amount) {
      trauma = Math.min(1, trauma + amount);
      if (amount > 0.3 && !ctx.reducedMotion) post.kick = Math.max(post.kick, amount);
    },
    hitStop(ms) { if (!ctx.reducedMotion) frozenMs = Math.max(frozenMs, ms); },
    flash(amount, color = '#ffffff') {
      flashColor.set(color);
      const a = Math.min(1, amount) * (ctx.reducedMotion ? 0.35 : 1);
      if (a > post.flash.w) post.flash.set(flashColor.r, flashColor.g, flashColor.b, a);
    },
  };
  const hulls = makeHulls(ctx), fx = makeFx(ctx, hulls), world = createWorld(ctx);
  for (const layer of [hulls, fx]) if (!layer.group.parent) scene.add(layer.group);
  world.locate = (id, out) => hulls.bodyAt(id, out);

  // ---- camera
  const rest: RestView = { pos: new THREE.Vector3(), right: new THREE.Vector3(1, 0, 0), up: new THREE.Vector3(), forward: new THREE.Vector3(), tanX: 1, tanY: 1 };
  const aim = new THREE.Vector3(), eye = new THREE.Vector3(), look = new THREE.Vector3(), focus = new THREE.Vector3(), scratch = new THREE.Vector3();
  const hopFrom = new THREE.Vector3(), hopTo = new THREE.Vector3(), lastYou = new THREE.Vector3(-10, 0, 0);
  const move = { dolly: 0, close: 14, fov: 0 };
  const lean = { x: 0, y: 0 };
  let width = 1, height = 1, wobble = 0;

  function resize(): void {
    width = Math.max(1, element.clientWidth); height = Math.max(1, element.clientHeight);
    const high = ctx.quality === 'high';
    // Pixels are what costs: cap the count, not only the ratio, so a 4K laptop screen stays at 60 fps.
    const ratio = Math.min(window.devicePixelRatio, high ? 2 : 1, Math.sqrt((high ? 3.4e6 : 1.3e6) / (width * height)));
    renderer.setPixelRatio(ratio);
    renderer.setSize(width, height, false);
    post.resize(renderer.domElement.width, renderer.domElement.height, high ? 4 : 2);
    camera.aspect = width / height;
    const pose = restingPose(camera.aspect);
    aim.set(0, 0, pose.aim);
    rest.forward.set(0, -Math.sin(TILT), -Math.cos(TILT));
    rest.up.set(0, Math.cos(TILT), -Math.sin(TILT));
    rest.pos.copy(aim).addScaledVector(rest.forward, -pose.distance);
    rest.tanY = Math.tan((FOV / 2) * DEG); rest.tanX = rest.tanY * camera.aspect;
    world.rest(rest, width, height);
  }

  function placeCamera(dt: number, still: boolean): void {
    wobble += dt;
    const calm = ctx.reducedMotion ? 0 : 1, sway = still ? 2.2 : 0.35;
    const px = (pointer.x / width) * 2 - 1, py = 1 - (pointer.y / height) * 2, ease = 1 - Math.exp(-dt * 3.5);
    lean.x += (Math.max(-1, Math.min(1, px)) * calm - lean.x) * ease;
    lean.y += (Math.max(-1, Math.min(1, py)) * calm - lean.y) * ease;
    eye.copy(rest.pos)
      .addScaledVector(rest.right, lean.x * 1.5 + Math.sin(wobble * 0.13) * sway * calm)
      .addScaledVector(rest.up, lean.y * 0.8 + Math.sin(wobble * 0.17 + 1) * sway * 0.5 * calm);
    look.copy(aim).addScaledVector(rest.right, lean.x * 0.45);
    if (move.dolly !== 0) {
      scratch.copy(focus).addScaledVector(rest.forward, -move.close);
      eye.lerp(scratch, move.dolly);
      look.lerp(focus, clamp01(move.dolly * 1.15));
    }
    const jolt = trauma * trauma * (ctx.reducedMotion ? 0.12 : 0.85);
    if (jolt > 0.0005) {
      const t = wobble * 31;
      scratch.set(0, 0, 0).addScaledVector(rest.right, Math.sin(t * 1.3) + Math.sin(t * 2.9 + 1)).addScaledVector(rest.up, Math.sin(t * 1.7 + 2) + Math.sin(t * 3.3)).multiplyScalar(jolt * 0.45);
      eye.add(scratch);
      look.add(scratch.multiplyScalar(0.8));
    }
    trauma = Math.max(0, trauma - dt * 1.7);
    camera.position.copy(eye);
    camera.lookAt(look);
    camera.fov = FOV + move.fov;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }

  // ---- scripted moments
  let cue: Cue | null = null;
  let snapped = false;                    // the one-off jolt inside a cue has been given
  const showShips = (on: boolean): void => { hulls.group.visible = fx.group.visible = on && !idling; };

  function clearCue(): void {
    move.dolly = move.fov = 0;
    post.tear = post.rush = 0;
    post.cover.w = 0;
    Object.assign(world.drive, { warp: 0, away: 0, swallow: 0, dawn: 0 });
    showShips(true);
  }

  function runCue(dt: number): void {
    if (!cue) return;
    cue.at += dt;
    const k = clamp01(cue.at / cue.seconds), { drive } = world;
    if (ctx.reducedMotion) calmCue(cue.name, k);
    else if (cue.name === 'arrive') {
      const cut = 0.52, after = (k - cut) / (1 - cut);
      const out = k < cut;
      if (!out && !snapped) { snapped = true; ctx.shake(0.75); ctx.flash(0.9, '#dff4ff'); showShips(true); }
      if (out) showShips(false);
      drive.warp = out ? smooth(0, 0.12, k) : 1 - easeOut(after * 5);
      drive.away = out ? 1 : 1 - easeOut(after * 1.7);
      post.rush = out ? 0.55 : 0.55 * (1 - easeOut(after * 2.4));
      post.cover.set(0.80, 1, 0.92, Math.max(0, 1 - k * 9));                    // out of the light the jump ended in
      focus.copy(aim); move.close = 90;
      move.dolly = out ? 0.7 : 0.7 * (1 - easeOut(after * 1.15));
      move.fov = out ? 16 + k * 14 : 24 * (1 - easeOut(after * 1.5));
    } else if (cue.name === 'hop') {
      focus.lerpVectors(hopFrom, hopTo, smooth(0.05, 0.6, k));
      const dive = Math.sin(Math.PI * k ** 0.75);
      move.close = 13; move.dolly = dive * 0.62;
      move.fov = dive * 9;
      post.rush = dive * 0.5;
      if (k > 0.45 && !snapped) { snapped = true; ctx.shake(0.45); ctx.flash(0.35, '#3fe0ff'); }
    } else if (cue.name === 'jump') {
      const pull = k * k * (0.35 + 0.65 * k);
      focus.copy(world.gate); move.close = 1.2; move.dolly = Math.min(0.985, pull * 1.05);
      drive.swallow = smooth(0.1, 0.9, k);
      move.fov = -6 * Math.sin(Math.PI * Math.min(1, k * 1.6)) + 34 * smooth(0.55, 1, k);
      post.rush = 0.9 * smooth(0.35, 1, k);
      post.cover.set(0.80, 1, 0.92, smooth(0.80, 0.99, k));
    } else if (cue.name === 'death') {
      focus.copy(lastYou); move.close = 15; move.dolly = 0.72 * easeOut(k * 1.1);
      post.tear = smooth(0.12, 0.85, k);
      post.cover.set(0.955, 0.97, 1, smooth(0.62, 0.97, k));
    } else {
      drive.dawn = smooth(0.06, 0.95, k);
      if (k > 0.07) showShips(false);
      post.cover.set(1, 0.95, 0.86, smooth(0, 0.07, k) * smooth(0.22, 0.07, k));
    }
    if (k >= 1) {
      const { done, name } = cue;
      cue = null;
      // Jump, death and home end on a picture of their own; open() or idle() clears it.
      if (name === 'arrive' || name === 'hop') clearCue();
      done();
    }
  }

  /** Reduced motion: the same story told by fades alone. */
  function calmCue(name: CueName, k: number): void {
    if (name === 'arrive') { post.cover.w = Math.min(post.cover.w, 1 - k); showShips(true); }
    else if (name === 'jump') post.cover.set(0.80, 1, 0.92, k);
    else if (name === 'death') post.cover.set(0.955, 0.97, 1, k);
    else if (name === 'home') { world.drive.dawn = k > 0.5 ? 1 : 0; showShips(k <= 0.5); post.cover.set(1, 0.95, 0.86, 1 - Math.abs(k * 2 - 1)); }
  }

  // ---- frames
  let idling = false, quietTicks = 0, lastNow = 0, lastFlow = 0;
  const pointer = { x: 720, y: 450 };
  const shown: Frame = {
    state: EMPTY, alpha: 0, dt: 0, flow: 0, time: 0, hand: { kind: 'none' }, pointer, plane: { x: 0, z: 0 }, hoverBody: null, hoverFile: null, preview: null,
  };

  function draw(realDt: number): void {
    const dt = Math.min(realDt, 0.1);
    frozenMs = Math.max(0, frozenMs - dt * 1000);
    shown.dt = frozenMs > 0 ? 0 : dt;
    if (shown.flow > 0.4 && lastFlow <= 0.4) post.punch = 1;
    lastFlow = shown.flow;
    post.punch = Math.max(0, post.punch - dt * 2.4);
    post.kick = Math.max(0, post.kick - dt * 3.2);
    post.flash.w = Math.max(0, post.flash.w * Math.exp(-dt * 7) - dt * 0.25);
    post.flow = idling || cue?.name === 'arrive' || cue?.name === 'home' || world.drive.dawn > 0 ? 1 : shown.flow;
    runCue(dt);
    placeCamera(dt, idling);
    world.gateHover = !idling && shown.hoverBody === null && gateUnder(pointer.x, pointer.y);
    // Hulls first: the flare's shadows and every beam hang on where they are drawn.
    if (!idling) hulls.frame(shown);
    world.frame(shown);
    if (!idling) {
      fx.frame(shown);
      const you = hulls.bodyAt(shown.state.youBody, scratch);
      if (you) lastYou.copy(you);
    }
    post.haze = ctx.reducedMotion ? 0 : world.haze;
    post.ember = world.ember;
    if (handle.paint) post.render(scene, camera, wobble);
  }

  // Menus and cues must keep moving even when nobody calls frame(): take over after a few silent display ticks.
  function tick(now: number): void {
    raf = requestAnimationFrame(tick);
    const dt = (now - lastNow) / 1000;
    lastNow = now;
    if (!handle.auto || ++quietTicks < 4 || !(idling || cue)) return;
    draw(dt);
  }

  // ---- looking things up
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2(), ground = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), hit = new THREE.Vector3(), v = new THREE.Vector3();
  const aimRay = (x: number, y: number): THREE.Raycaster => { ray.setFromCamera(ndc.set((x / width) * 2 - 1, 1 - (y / height) * 2), camera); return ray; };
  const gateUnder = (x: number, y: number): boolean => aimRay(x, y).ray.distanceToPoint(world.gate) < world.gateRadius;
  const spot = (p: THREE.Vector3, r: number): ScreenSpot => {
    v.copy(p).applyMatrix4(camera.matrixWorldInverse);
    const depth = -v.z;
    v.copy(p).project(camera);
    const x = (v.x * 0.5 + 0.5) * width, y = (0.5 - v.y * 0.5) * height;
    const px = depth > 0 ? (r * height) / (2 * depth * Math.tan((camera.fov / 2) * DEG)) : 0;
    return { x, y, r: px, visible: depth > 0 && x > -px && x < width + px && y > -px && y < height + px };
  };
  const at = new THREE.Vector3();

  const handle: StageHandle = {
    element, auto: true, paint: true,
    open(state, region, opts = {}) {
      idling = false;
      cue?.done(); cue = null;
      clearCue();
      trauma = frozenMs = post.kick = post.flash.w = 0;
      Object.assign(shown, { state, alpha: 0, flow: 0, hoverBody: null, hoverFile: null, preview: null });
      lightShips(region);
      world.setRegion(region, opts);
      world.open(state);
      hulls.open(state);
      fx.open(state);
    },
    events(list, state, before) {
      for (const e of list) {
        if (e.k !== 'hop') continue;
        if (!hulls.bodyAt(e.from, hopFrom)) hopFrom.copy(lastYou);
        if (!hulls.bodyAt(e.to, hopTo)) hopTo.copy(hopFrom);
      }
      hulls.events(list, state, before);
      fx.events(list, state, before);
      world.events(list, state, before);
    },
    frame(f) {
      quietTicks = 0;
      Object.assign(shown, f);
      pointer.x = f.pointer.x; pointer.y = f.pointer.y;
      shown.pointer = pointer;
      draw(f.dt);
    },
    bodySpot(id) {
      const p = hulls.bodyAt(id, at), body = shown.state.bodies.find((b) => b.id === id);
      return p && body ? spot(p, HULLS[body.hull].r) : null;
    },
    fileSpot(id) { const p = hulls.partAt(id, at); return p && spot(p, 0.5); },
    arrowSpot(body) {
      const p = fx.arrowTip(body, at);
      if (!p) return null;
      const s = spot(p, 0.45);
      s.r = Math.max(s.r, ARROW_REACH);
      return s;
    },
    toPlane(x, y) {
      // Above the horizon there is no plane; the far edge is the honest answer.
      return aimRay(x, y).ray.intersectPlane(ground, hit) ? { x: hit.x, z: hit.z } : { x: ray.ray.direction.x * 100, z: -100 };
    },
    toScreen(x, z, y = 0) { v.set(x, y, z).project(camera); return { x: (v.x * 0.5 + 0.5) * width, y: (0.5 - v.y * 0.5) * height }; },
    pick(x, y) {
      let arrow: number | null = null, best = ARROW_REACH;
      for (const b of shown.state.bodies) {
        if (b.target === null || !fx.arrowTip(b.id, at)) continue;
        const s = spot(at, 0), d = Math.hypot(s.x - x, s.y - y);
        if (d < best) { best = d; arrow = b.id; }
      }
      const on = hulls.pick(aimRay(x, y));
      return { body: on?.body ?? null, file: on?.file ?? null, arrow, gate: !on && arrow === null && gateUnder(x, y) };
    },
    cue(name) {
      cue?.done();
      clearCue();
      snapped = false;
      return new Promise((done) => { cue = { name, at: 0, seconds: ctx.reducedMotion ? CALM_SECONDS : CUE_SECONDS[name], done }; });
    },
    idle(region, lights) {
      idling = true;
      cue?.done(); cue = null;
      clearCue();
      Object.assign(shown, { state: EMPTY, alpha: 0, flow: 1, preview: null, hoverBody: null, hoverFile: null });
      world.setRegion(region, { idle: true, lights });
    },
    film: () => ({ ships: 0, take() { /* track E */ }, pushIn() { /* track E */ }, end() { /* track E */ } }),
    dim() { /* track E */ },
    portrait: async () => { throw new Error('track F'); },
    setQuality(q) { ctx.quality = q === 'low' ? 'low' : 'high'; resize(); },
    setReducedMotion(on) { ctx.reducedMotion = on; },
    dispose() {
      cancelAnimationFrame(raf);
      watch.disconnect();
      window.removeEventListener('pointermove', onPointer);
      for (const layer of [fx, hulls, world]) layer.dispose();
      post.dispose();
      renderer.dispose();
      element.remove();
    },
  };
  const onPointer = (e: PointerEvent): void => { pointer.x = e.clientX; pointer.y = e.clientY; };
  window.addEventListener('pointermove', onPointer, { passive: true });
  const watch = new ResizeObserver(resize);
  watch.observe(element);
  resize();
  let raf = requestAnimationFrame(tick);
  return handle;
}
