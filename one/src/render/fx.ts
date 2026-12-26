import * as THREE from 'three';
import { HULLS } from '../sim/files';
import { bodyById, rams } from '../sim/step';
import type { Body, Event, State } from '../sim/types';
import type { FxLayer, HullLayer, RenderCtx } from './types';
import { Arrows } from './fx/arrows';
import * as burst from './fx/bursts';
import { Carried } from './fx/carried';
import { MARK } from './fx/decals';
import { Firelight } from './fx/firelight';
import { Forecast } from './fx/forecast';
import { Kit } from './fx/kit';
import { Omens } from './fx/omens';
import { AMBER, BONE, CYAN, RED, SMOKE, WHITE } from './fx/palette';
import { SPARK_SHAPE } from './fx/particles';
import { CLAW_FLIGHT } from './fx/timing';
import { Trace } from './fx/trace';
import { Transfer } from './fx/transfer';

// Everything between the ships. Events start things, the state and the frame place them, and the pools in fx/ draw them
// in a handful of calls. Nothing in here decides anything: it only shows what the simulation says.

const FLIGHT = 0.085;              // seconds a bolt needs to cross: its sparks and burns wait for it
const CHAIN = 0.09;                // bombs that go off in one tick go off one after another
const WAKE_GAP = 0.24;             // units between puffs of a missile's trail
const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), tint = new THREE.Color();
const RAIL_PAST = 45;              // a rail does not stop: its light leaves the picture

export function createFx(ctx: RenderCtx, hulls: HullLayer): FxLayer {
  const group = new THREE.Group();
  group.name = 'fx';
  ctx.scene.add(group);
  const kit = new Kit(ctx, hulls, group);
  const arrows = new Arrows(kit, group);
  const transfer = new Transfer(kit, group);
  const forecast = new Forecast(kit, group, ctx);
  const trace = new Trace(kit);
  const omens = new Omens(kit), carried = new Carried(kit, group), firelight = new Firelight();
  const wakes = new Map<number, { x: number; z: number; owed: number }>();
  let quiet = 1;                   // standing arrows step back while the future is drawn over them

  /** The weapon that fired: the one that was due on the tick before. */
  function gunOf(shooter: Body | undefined, stole: boolean): { file: number; hook: boolean } | null {
    if (!shooter) return null;
    const due = shooter.files.filter((f, i) => (f.kind === 'gun' || f.kind === 'rail' || f.kind === 'hook')
      && f.t <= (shooter.files[i - 1]?.kind === 'clock' ? 2 : 1));
    const f = due.find((o) => (o.kind === 'hook') === stole) ?? due[0];
    return f ? { file: f.id, hook: f.kind === 'hook' } : null;
  }

  function shot(e: Extract<Event, { k: 'shot' }>, list: Event[], state: State, before: State): void {
    const shooter = bodyById(before, e.from) ?? bodyById(state, e.from);
    const gun = gunOf(shooter, list.some((o) => o.k === 'steal' && o.to === e.from));
    if (!(gun && kit.partAt(gun.file, a)) && !kit.bodyAt(e.from, a)) return;
    a.y = Math.max(a.y, 0.4);
    b.set(e.x, 0.45, e.z);
    if (shooter) Arrows.toneOf(before, shooter, tint); else tint.copy(RED);
    const color = tint.clone();
    c.subVectors(b, a).setY(0).normalize();
    if (e.rail) {
      b.addScaledVector(c, RAIL_PAST);
      kit.streak('lance', a, b, 1.5, color, 0.42);
      burst.muzzle(kit, a, b, color, 2);
      ctx.shake(0.3);
      ctx.flash(0.12, color);
      return;
    }
    const target = bodyById(before, e.to) ?? bodyById(state, e.to);
    if (target) b.addScaledVector(c, -HULLS[target.hull].r * 0.55);       // it bursts on the skin that faces the gun
    if (gun?.hook) { kit.streak('claw', a, b, CLAW_FLIGHT, color, 0.1, 0.6); return; }
    kit.streak('bolt', a, b, FLIGHT / 0.32, color, 0.36);
    burst.muzzle(kit, a, b, color, 1);
    burst.impact(kit, b, a, color, FLIGHT);
    ctx.shake(0.06);
  }

  function handle(e: Event, i: number, list: Event[], state: State, before: State): void {
    // A burn that a bolt or a bomb caused waits until the bolt arrives, or the ring gets there.
    const wait = list.some((o, j) => j < i && o.k === 'shot') ? FLIGHT : 0;
    switch (e.k) {
      case 'dig': transfer.dig(e, state); break;
      case 'lift': transfer.lift(e, state); break;
      case 'mount': {
        transfer.end();
        const to = bodyById(state, e.to);
        if (!to) break;
        kit.slotAt(to, e.index, a);
        const color = e.kind === 'update' ? WHITE : CYAN;
        burst.sprayOut(kit, a, 24, color, 7, 0.06, 0.6);
        kit.ring({ style: MARK.ring, at: a, from: 1.9, to: 0.7, life: 0.3, color, alpha: 1.2, flat: false, p: 0.09, pull: 2 });
        kit.ring({ style: MARK.star, at: a, from: 1.8, to: 0.7, life: 0.2, color, alpha: 1.3, flat: false, pull: 2 });
        a.y = 0.05;
        kit.ring({ style: MARK.shock, at: a, from: 0.3, to: 2.6, life: 0.45, color, alpha: 0.8, ages: true });
        ctx.shake(e.to === state.youBody ? 0.16 : 0.1);
        break;
      }
      case 'refused': transfer.end(); if (kit.partAt(e.file, a)) burst.refused(kit, a); break;
      case 'shot': shot(e, list, state, before); break;
      case 'hit':
        if (e.body === before.youBody && kit.bodyAt(e.body, a)) {
          burst.wounded(kit, a, HULLS[bodyById(before, e.body)?.hull ?? 'tug'].r, wait);
          ctx.shake(0.55);
          ctx.hitStop(80);
          ctx.flash(0.14, RED);
        }
        break;
      case 'burn': if (e.kind !== 'copy' && kit.partAt(e.file, a)) burst.burn(kit, a, e.kind, wait); break;
      case 'pop': if (kit.bodyAt(e.body, a)) { burst.pop(kit, a, HULLS[hullOf(e.body, state, before)].r); ctx.shake(0.12); } break;
      case 'bubble':
        if (kit.bodyAt(e.body, a)) kit.ring({ style: MARK.ring, at: a, from: 0.4, to: HULLS[hullOf(e.body, state, before)].r * 1.35, life: 0.6, color: BONE, alpha: 0.7, flat: false, p: 0.05, pull: 2 });
        break;
      case 'boom': {
        const nth = list.reduce((n, o, j) => n + (j < i && o.k === 'boom' ? 1 : 0), 0);
        burst.boom(kit, e.x, e.z, e.r, wait + nth * CHAIN);
        firelight.add(kit.clock, e.x, e.z, e.r, ctx.reducedMotion ? 4 : 9, wait + nth * CHAIN);
        ctx.shake(0.8);
        if (nth === 0) { ctx.hitStop(75); ctx.flash(0.16, '#ffd9a0'); }
        break;
      }
      case 'shatter': {
        a.set(e.x, 0.3, e.z);
        burst.shatter(kit, e.hull, a, wait);
        if (HULLS[e.hull].ship) { ctx.shake(0.45); ctx.hitStop(50); }
        break;
      }
      case 'spawn': {
        const body = bodyById(state, e.body);
        if (!body) break;
        if (body.hull === 'loose') { transfer.end(); a.set(body.x, 0.3, body.z); burst.sprayOut(kit, a, 12, CYAN, 4, 0.05, 0.6); break; }
        a.set(body.x, 0.4, body.z);
        if (e.from === null) burst.arrive(kit, a, HULLS[body.hull].r);
        else if (kit.bodyAt(e.from, b)) { c.copy(b); burst.muzzle(kit, b.lerp(a, 0.7), a.lerp(c, -0.5), BONE, 1.5); }
        break;
      }
      case 'freed': if (kit.bodyAt(e.body, a)) { burst.freed(kit, a, HULLS[hullOf(e.body, state, before)].r, e.crew, wait); ctx.flash(0.14, AMBER); } break;
      case 'infected': if (kit.bodyAt(e.body, a)) burst.infected(kit, a, HULLS[hullOf(e.body, state, before)].r); break;
      case 'trace':
        if (kit.bodyAt(e.body, a)) { burst.infected(kit, a, HULLS[hullOf(e.body, state, before)].r * 1.2); ctx.flash(0.25, WHITE); ctx.shake(0.5); ctx.hitStop(90); }
        break;
      case 'eaten': if (kit.partAt(e.file, a)) burst.eaten(kit, a); break;
      case 'steal':                    // a claw's own flight came with its shot
        if (!kit.partAt(e.file, a)) break;
        carried.add(e.file, e.kind, a, e.scoop === true);
        if (e.scoop) { burst.scooped(kit, a); ctx.shake(0.08); }
        break;
      case 'lit': if (kit.partAt(e.file, a)) burst.lit(kit, a); break;
      case 'sleep': if (kit.bodyAt(e.body, a)) burst.sleep(kit, a, HULLS[hullOf(e.body, state, before)].r); break;
      case 'lost': burst.lost(kit, a.set(e.x, 0.3, e.z), HULLS[hullOf(e.body, state, before)].r, e.crew); break;
      case 'forged': if (kit.partAt(e.file, a)) burst.forged(kit, a); break;
      case 'redirect':
        if (kit.bodyAt(e.from, a) && kit.bodyAt(e.to, b)) {
          a.y = b.y = 0.5;
          kit.streak('jump', a, b, 0.55, CYAN, 0.3, 1.5 + a.distanceTo(b) * 0.3, wait);
          burst.impact(kit, b, a, CYAN, wait + 0.16);
          kit.ring({ style: MARK.star, at: a, from: 2, to: 0.8, life: 0.25, color: CYAN, alpha: 1.5, flat: false, delay: wait, pull: 2 });
        }
        break;
      case 'hop':
        if (kit.bodyAt(e.to, b)) {
          // Carried off by a hook, not by your own hand: there was no beam, so show the leap.
          if (list.some((o) => o.k === 'steal' && o.to === e.to) && kit.bodyAt(e.from, a)) kit.streak('comet', a, b, 0.4, CYAN, 0.4, 2);
          burst.hop(kit, b, HULLS[hullOf(e.to, state, before)].r);
          ctx.flash(0.16, CYAN);
          ctx.shake(0.2);
        }
        break;
      case 'scorch':
        for (const o of before.bodies) {
          if (!HULLS[o.hull].ship || !kit.bodyAt(o.id, a)) continue;
          if (!hulls.noseOf(o.id, b)) b.set(1, 0, 0);
          burst.scorch(kit, a, b, HULLS[o.hull].r);
        }
        break;
      case 'fall':
        if (kit.bodyAt(e.body, a)) {
          // The hull layer drops the ship itself: 1.8 s, y = -2.4 - 3t - 7t², z = -5t². This curve is that same path.
          a.y = -2.4;
          b.set(a.x, -30.5, a.z - 16.2);
          kit.streak('fall', a, b, 1.8, SMOKE, 0.35 + HULLS[hullOf(e.body, state, before)].r * 0.35, -2.7);
        }
        break;
      case 'aim': case 'flare': case 'gate': case 'wave': case 'combo': case 'dead': case 'jumped': break;
    }
  }

  const hullOf = (id: number, state: State, before: State): Body['hull'] => (bodyById(before, id) ?? bodyById(state, id))?.hull ?? 'tug';

  /** Smoke and ions behind whatever flies under its own power. Laid by distance, so it never bunches or gaps. */
  function trails(s: State, flying: boolean): void {
    for (const id of wakes.keys()) if (!bodyById(s, id)) wakes.delete(id);
    for (const body of s.bodies) {
      const yours = body.id === s.youBody;
      if (!(yours ? flying : rams(s, body)) || !kit.bodyAt(body.id, a)) { wakes.delete(body.id); continue; }
      let w = wakes.get(body.id);
      if (!w) wakes.set(body.id, w = { x: a.x, z: a.z, owed: 0 });
      const dx = a.x - w.x, dz = a.z - w.z, gone = Math.hypot(dx, dz);
      const r = HULLS[body.hull].r, big = HULLS[body.hull].ship;
      if (gone > 3) { w.x = a.x; w.z = a.z; continue; }                 // a jump cut, not a flight
      if (gone < 0.001) continue;
      const ux = dx / gone, uz = dz / gone;
      w.owed += gone;
      while (w.owed > WAKE_GAP) {
        w.owed -= WAKE_GAP;
        const x = a.x - ux * (w.owed + r * 1.05), z = a.z - uz * (w.owed + r * 1.05), j = (Math.random() - 0.5) * 0.25;
        kit.puffs.emit(0, 1.8 + Math.random() * 1.4, x + j, 0.35, z + j, -ux * 0.8 + j, 0.12, -uz * 0.8 + j, SMOKE, yours ? 0 : 0.42,
          big ? 0.26 : 0.17, big ? 0.85 : 0.6, yours ? 0.3 : 0.7, 1.5, 0.08);
        kit.sparks.emit(0, 0.5 + Math.random() * 0.5, x, 0.35, z, -ux * 3 + j * 3, j, -uz * 3 + j * 3, yours ? CYAN : RED, SPARK_SHAPE.mote, 0.09, 2, 0);
      }
      w.x = a.x; w.z = a.z;
    }
  }

  return {
    group,
    open(state) {
      kit.clear(); arrows.clear(); transfer.end(); forecast.clear(); trace.clear(); carried.clear(); firelight.clear(); wakes.clear();
      quiet = 1;
      kit.remember(state);
    },
    events(list, state, before) {
      if (list.length === 0) return;
      // New bodies need a place before the first frame that draws them.
      kit.remember(state);
      kit.keepGoing();
      list.forEach((e, i) => handle(e, i, list, state, before));
    },
    frame(f) {
      const s = f.state;
      kit.remember(s);
      kit.advance(f.dt, f.flow);
      firelight.frame(kit.clock);
      kit.begin();
      const planning = f.preview?.ok === true && s.act === null;
      quiet += ((planning ? 0.45 : 1) - quiet) * (1 - Math.exp(-f.dt * 9));
      // Drawn in order of importance: when the batches are full it is the decoration that goes missing.
      arrows.frame(s, f.alpha, f.hand, f.plane, f.dt, quiet);
      transfer.frame(s, f.alpha);
      carried.frame();
      omens.frame(s, f.alpha);
      forecast.frame(f);
      trace.frame(s, f.dt, f.preview);
      trails(s, s.act?.action.type === 'fly');
      kit.end();
    },
    arrowTip: (body, out) => arrows.tip(body, out),
    dispose() {
      forecast.clear(); transfer.end(); carried.clear(); firelight.clear();
      arrows.dispose(); kit.dispose();
      group.removeFromParent();
    },
  };
}
