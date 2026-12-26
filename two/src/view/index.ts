import * as THREE from 'three';
import type { DeckView, Hover, Pick, Quality } from '../app/types';
import type { Event, State } from '../sim/types';
import { greyKit, type ActorKit } from './adapt/actor';
import { greyLevel, type LevelView } from './adapt/level';
import { plainPost, type PostView } from './adapt/post';
import { suits } from './adapt/suits';
import { realLevel } from './adapt/interior';
import { realPost } from './adapt/chain';
import { Rig } from './camera';
import { Fx } from './fx';
import { Grid, TILE, roomAir } from './grid';
import { Helmet } from './helmet';
import { Know } from './know';
import { Lamps, type LampPose } from './lamps';
import { Marks } from './marks';
import { Playback } from './playback';
import { Units } from './units';

export interface ViewOptions { grey?: boolean }
/** The deck plus what its own test page looks at. */
export interface DeckViewDebug extends DeckView { rig: Rig; units(): Units | null; stats(): { calls: number; triangles: number; lights: number } }

const LEVELS: Record<Quality, { shadows: number; cheap: number; map: number; dust: boolean }> = {
  low: { shadows: 2, cheap: 2, map: 512, dust: false },
  medium: { shadows: 4, cheap: 2, map: 1024, dust: true },
  high: { shadows: 4, cheap: 4, map: 1536, dust: true },
};

const sunLit = (s: State): boolean => s.sunCycle > 0 && (s.turn + s.sunPhase) % s.sunCycle < s.sunOn;

export function createDeckView(renderer: THREE.WebGLRenderer, canvas: HTMLCanvasElement, options: ViewOptions = {}): DeckViewDebug {
  const scene = new THREE.Scene(), rig = new Rig(), know = new Know(), marks = new Marks(), helmet = new Helmet(renderer), fx = new Fx(know);
  const ray = new THREE.Raycaster(), size = new THREE.Vector2(), seen = new THREE.Vector2(), V = new THREE.Vector3(), W = new THREE.Vector3();
  let quality: Quality = 'medium', q = LEVELS[quality];
  let post: PostView = options.grey ? plainPost(renderer) : realPost(renderer) ?? plainPost(renderer);
  let grid: Grid | null = null, level: LevelView | null = null, units: Units | null = null, playback: Playback | null = null, state: State | null = null;
  let kit: ActorKit | null = null, lamps: Lamps | null = null, lost = false, frame = 0, sweep = 0, sunK = 0, sunTo = 0, eye = false, haze = 0, stir = true, primed = false;
  const doors = new Map<string, { k: number; to: number }>();
  /** The rooms as they are at this moment of a playback. */
  let aired: State | null = null;

  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  scene.add(fx.group);

  const makeLamps = (): void => {
    if (lamps) { scene.remove(lamps.group); lamps.dispose(); }
    primed = false;
    lamps = new Lamps(q.shadows, q.cheap, q.map);
    scene.add(lamps.group);
  };

  const place = (s: State, snap: boolean): void => {
    state = s; aired = null;
    if (!grid || !units || !level) return;
    units.sync(s, grid, true);
    know.set(s, snap);
    level.apply(s, snap);
    marks.state(s, grid);
    marks.setHover(marks.hover, grid);
    for (const d of s.doors) {
      const v = doors.get(d.id) ?? { k: 0, to: 0 };
      v.to = d.open ? 1 : 0;
      if (snap) v.k = v.to;
      doors.set(d.id, v);
      level.door(d.id, v.k);
    }
    sunTo = sunLit(s) ? 1 : 0;
    if (snap) { sunK = sunTo; sweep = s.turn; }
    stir = true;
  };

  const lampPoses = (): LampPose[] => {
    const out: LampPose[] = [], film = rig.acting?.air ?? 1, lead = rig.acting?.lead;
    if (!units || !state || !grid) return out;
    for (const v of units.all()) {
      if (v.glow < 0.02) continue;
      const p = new THREE.Vector3(), d = new THREE.Vector3();
      v.actor.beam(p, d);
      if (v.beamAt) d.copy(v.beamAt).sub(p).normalize();
      const at = grid.at(v.pos.x, v.pos.z);
      out.push({ id: v.u.id, pos: p, dir: d, power: v.glow * (!lead ? 1 : lead.who === v.u.id ? lead.gain : v.u.kind === 'crew' ? lead.rest : 1), air: roomAir(aired ?? state, grid.roomId(at)) ? film : 0, own: v.u.kind === 'crew', ...(lead?.who === v.u.id ? { cone: lead.cone } : {}) });
    }
    return out;
  };

  const worldOf = (of: Pick, out: THREE.Vector3): THREE.Vector3 | null => {
    if (!of || !grid) return null;
    if (of.t === 'tile') return grid.pos(of.at, 0, out);
    if (of.t === 'helm') return grid.pos(grid.deck.helm, 1.3, out);
    if (of.t === 'door') return grid.doorPos(of.id, 1.3, out);
    const v = units?.get(of.id);
    return v && (v.shown || v.forced) ? out.copy(v.pos).setY(1.95) : null;
  };

  const view: DeckViewDebug = {
    helmet: helmet.canvas, rig, units: () => units,
    stats: () => ({ calls: calls, triangles: tris, lights: lamps?.live.length ?? 0 }),

    async load(s) {
      level?.dispose(); if (level) scene.remove(level.root);
      if (units) { scene.remove(units.group); units.dispose(); }
      doors.clear(); fx.clear();
      grid = new Grid(s.deck);
      know.load(grid); rig.load(grid);
      const g = grid;
      if (options.grey) { level = greyLevel(g); kit = greyKit(); } else {
        const [l, k] = await Promise.all([realLevel(g, s, renderer).catch((e) => { console.warn('deck: no interior kit', e); return greyLevel(g); }), suits().catch((e) => { console.warn('deck: no suits', e); return greyKit(); })]);
        level = l; kit = k;
      }
      const lv = level;
      know.uniforms.kRoom.value = lv.ownLight ? 0 : 1;
      know.patchAll(lv.root);
      scene.add(lv.root);
      post.air?.(lv.haze ?? null);
      units = new Units(kit, (o) => { lv.dress(o); know.patchAll(o, true); });
      scene.add(units.group);
      makeLamps();
      playback = new Playback({
        grid: g, units, fx, rig, know,
        door: (id, open) => { const d = doors.get(id); if (d) d.to = open ? 1 : 0; },
        rooms: (now) => { aired = now; lv.apply(now, false); know.set(now, false); },
        sun: (lit) => { sunTo = lit ? 1 : 0; },
        haze: (k) => { haze = k; },
        seize: (who, secs) => { if (who === marks.selected) helmet.seize(secs); },
      }, s);
      playback.calm = calm;
      place(s, true);
      const first = s.units.find((u) => u.kind === 'crew');
      rig.setZoom(16, true);
      if (first) rig.focus(g.pos(first.at), true);
    },

    sync(s) {
      playback?.time.skip();
      rig.cut();
      fx.calm();
      marks.tether = null;
      playback?.reset(s);
      place(s, true);
    },

    async play(events: Event[], after: State, onEvent) {
      if (!playback || !grid) { for (const e of events) onEvent(e); place(after, true); return; }
      marks.setHover({ who: null, walk: null, over: null, link: null, aim: null, forecast: null }, grid);
      const p = playback;
      try { await p.play(events, after, onEvent); } finally {
        if (playback === p) { rig.cut(); marks.tether = null; p.reset(after); place(after, false);
          // Their turn may have led the picture away: whoever is to act next has to be in it.
          const v = units?.get(marks.selected);
          if (v && v.shown && after.phase === 'ours') rig.follow(v.pos);
        }
      }
    },
    skip() { playback?.skip(); },
    setCalm(b) { calm = b; if (playback) playback.calm = b; if (b) rig.cut(); },

    setHover(h: Hover) { if (grid) marks.setHover(h, grid); else marks.hover = h; },
    select(who) {
      marks.selected = who;
      const v = units?.get(who);
      if (v && !playback?.playing) rig.follow(v.pos);
    },

    pick(x, y) {
      if (!grid || !units || rig.acting) return null;
      const b = canvas.getBoundingClientRect(), n = new THREE.Vector2((x - b.left) / b.width * 2 - 1, 1 - (y - b.top) / b.height * 2);
      if (Math.abs(n.x) > 1 || Math.abs(n.y) > 1) return null;
      ray.setFromCamera(n, rig.cam);
      const r = ray.ray;
      let best: string | null = null, near = Infinity;
      for (const v of units.all()) {
        if (!v.shown) continue;
        const low = v.u.kind === 'body', d = Math.sqrt(r.distanceSqToSegment(W.copy(v.pos).setY(0.1), V.copy(v.pos).setY(low ? 0.9 : 1.75)));
        const along = v.pos.distanceTo(r.origin);
        if (d < (low ? 0.5 : 0.36) && along < near) { near = along; best = v.u.id; }
      }
      if (best) return { t: 'unit', id: best };
      const box = new THREE.Box3(), hit = new THREE.Vector3();
      let door: string | null = null;
      near = Infinity;
      for (const d of grid.deck.doors) {
        const p = grid.doorPos(d.id, 0.65, V)!, al = d.a[0] !== d.b[0];
        box.setFromCenterAndSize(p, W.set(al ? 0.5 : TILE * 0.9, 1.3, al ? TILE * 0.9 : 0.5));
        if (r.intersectBox(box, hit) && hit.distanceTo(r.origin) < near) { near = hit.distanceTo(r.origin); door = d.id; }
      }
      if (door) return { t: 'door', id: door };
      box.setFromCenterAndSize(grid.pos(grid.deck.helm, 0.6, V), W.set(1.2, 1.2, 1.2));
      if (r.intersectBox(box, hit)) return { t: 'helm' };
      if (r.direction.y >= -1e-4) return null;
      r.at(-r.origin.y / r.direction.y, V);
      const at = grid.at(V.x, V.z);
      return grid.inside(at[0], at[1]) ? { t: 'tile', at } : null;
    },

    project(of) {
      const p = worldOf(of, new THREE.Vector3());
      if (!p) return null;
      const behind = W.copy(p).applyMatrix4(rig.cam.matrixWorldInverse).z > 0;
      p.project(rig.cam);
      if (behind || Math.abs(p.x) > 1.15 || Math.abs(p.y) > 1.15) return null;
      const b = canvas.getBoundingClientRect();
      const hidden = p.z > 1;
      return { x: b.left + (p.x + 1) / 2 * b.width, y: b.top + (1 - p.y) / 2 * b.height, behind: hidden };
    },
    focus(of) { const p = worldOf(of, V); if (p) rig.focus(p); },
    turn(k) { rig.turn(k); },
    zoom(d) { rig.zoom(d); },
    pan(dx, dy) { rig.pan(dx, dy, canvas.clientHeight || 800); },

    setQuality(k) {
      if (k === quality) return;
      quality = k; q = LEVELS[k];
      post.quality(k);
      if (level) makeLamps();
      stir = true;
    },

    update(dt) {
      if (!grid || !level || !units || !lamps || lost) return;
      frame++;
      playback?.time.update(dt);
      units.update(dt, grid, rig.cam);
      rig.screen(canvas.clientWidth, canvas.clientHeight);
      rig.update(dt);
      fx.rim = rig.acting?.rim ?? null;
      know.uniforms.kSpill.value = rig.acting ? rig.acting.fill ?? 0.45 : 1;
      let moving = playback?.playing || stir;
      for (const [id, d] of doors) {
        if (d.k === d.to) continue;
        const step = dt / 0.55;
        d.k = d.to > d.k ? Math.min(d.to, d.k + step) : Math.max(d.to, d.k - step);
        level.door(id, d.k);
        moving = true;
      }
      sunK += (sunTo - sunK) * (1 - Math.exp(-dt * 1.2));
      if (state) sweep += (state.turn - sweep) * (1 - Math.exp(-dt * 1.4));
      level.sun(sunK, sweep);
      const near = !!rig.acting;
      level.view(rig.cam, rig.quarter, near);
      eye = near;
      level.update(dt);
      know.update(dt);
      const poses = lampPoses();
      // Idle breathing only needs its shadows drawn again now and then.
      lamps.update(poses, rig.acting ? rig.cam.position : rig.at, moving, know);
      level.beams?.(lamps.live);
      const h = renderer.getDrawingBufferSize(size).y;
      fx.update(dt, rig.acting ? rig.cam.position : rig.at, lamps.live, h / Math.tan(THREE.MathUtils.degToRad(rig.cam.fov / 2)), q.dust, !level.beams);
      marks.quiet += ((near ? 1 : 0) - marks.quiet) * (near ? 1 : 1 - Math.exp(-dt * 6));
      marks.tether = near ? null : playback?.tether ?? null;
      marks.update(dt, grid, units);
      stir = false;
      step = dt;
    },

    render() {
      if (!grid || !level || !units || lost) return;
      renderer.getDrawingBufferSize(size);
      if (!size.equals(seen)) { seen.copy(size); rig.resize(size.x / Math.max(1, size.y)); post.size(size.x, size.y); }
      const auto = renderer.info.autoReset;
      renderer.info.autoReset = false; renderer.info.reset();
      const sel = units.get(marks.selected);
      // The first picture of new lamps makes their shadow maps; the helmet picture only borrows them.
      const alive = primed && sel && (sel.u.kind === 'crew' || helmet.seized);
      const lens = size.y / Math.tan(THREE.MathUtils.degToRad(rig.cam.fov / 2));
      if (!eye) level.eyes?.(true);
      fx.lens(330);
      const own = sel?.actor.root.visible ?? false;
      helmet.update(step, scene, alive ? (c) => { sel.actor.eyes(V, W); c.position.copy(V).addScaledVector(W, 0.06); c.up.set(0, 1, 0); c.lookAt(V.add(W)); sel.actor.root.visible = false; } : null, alive && sel.u.breath !== null ? 0.6 : helmet.seized ? 0.8 : 0);
      if (sel) sel.actor.root.visible = own;
      if (!eye) level.eyes?.(false);
      fx.lens(lens, size.y);
      post.haze(haze);
      post.render(scene, rig.cam, step);
      primed = true;
      const e = marks.env;
      e.res.value.copy(size); e.depth.value = post.depth; e.hasDepth.value = post.depth ? 1 : 0; e.near.value = rig.cam.near; e.far.value = rig.cam.far;
      if (marks.quiet < 0.98) {
        const clear = renderer.autoClear;
        renderer.autoClear = false;
        renderer.setRenderTarget(null);
        renderer.render(marks.scene, rig.cam);
        renderer.autoClear = clear;
      }
      calls = renderer.info.render.calls; tris = renderer.info.render.triangles;
      renderer.info.autoReset = auto;
    },

    dispose() {
      lost = true;
      level?.dispose(); units?.dispose(); lamps?.dispose(); fx.dispose(); marks.dispose(); helmet.dispose(); post.dispose();
    },
  };
  let calls = 0, tris = 0, step = 0.016, calm = false;
  return view;
}
