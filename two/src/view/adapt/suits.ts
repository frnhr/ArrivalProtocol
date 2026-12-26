import * as THREE from 'three';
import type { SuitLook } from '../../sim/types';
import { ActorKit as Suits, VARIANTS, type Variant } from '../../suit';
import type { Act, ActorKit, ActorView, Pose } from './actor';

/** The clip for each thing the deck asks for: the first one the suit file has. */
const LOOPS: Record<Pose, { ours: string[]; dead: string[]; rate?: number }> = {
  idle: { ours: ['idle'], dead: ['dead_idle', 'puppet_idle'] },
  dead_idle: { ours: ['dead_idle', 'puppet_idle'], dead: ['dead_idle', 'puppet_idle'] },
  walk: { ours: ['walk'], dead: ['dead_walk', 'puppet_walk', 'walk'] },
  aim: { ours: ['aim'], dead: ['aim'] },
  sit_dead: { ours: ['sit_dead', 'dead_drift'], dead: ['sit_dead', 'dead_drift'] },
  // Slack on its magnets: the pose a fall ends in and the one a body is pulled up from.
  dead_float: { ours: ['fall_drift', 'fall', 'dead_drift'], dead: ['fall_drift', 'fall', 'dead_drift'] },
  down: { ours: ['fall_drift', 'fall', 'dead_drift'], dead: ['fall_drift', 'fall', 'dead_drift'] },
  seated: { ours: ['sit_chair', 'sit_dead', 'dead_idle', 'puppet_idle'], dead: ['sit_chair', 'sit_dead', 'dead_idle', 'puppet_idle'] },
  helm: { ours: ['use_panel'], dead: ['use_panel'] },
};
const ONCE: Record<Act, { ours: string[]; dead: string[] }> = {
  turn_head: { ours: ['turn_head'], dead: ['turn_head'] },
  fire: { ours: ['fire'], dead: ['fire'] },
  take: { ours: ['take', 'use_panel'], dead: ['take', 'puppet_attack'] },
  taken: { ours: ['taken_from', 'hit'], dead: ['dead_taken', 'taken_from', 'puppet_hit'] },
  use: { ours: ['use_panel'], dead: ['use_panel'] },
  fall: { ours: ['fall', 'dead_drift'], dead: ['fall', 'dead_drift'] },
  stand_up: { ours: ['stand_up', 'dead_idle'], dead: ['stand_up', 'puppet_idle'] },
  grabbed: { ours: ['grabbed', 'hit'], dead: ['grabbed', 'puppet_hit'] },
};
const BANDS = ['#7d6233', '#6b3a2e', '#3f5365', '#59603f', '#5d4a5e', '#7a7a74'];

export async function realKit(): Promise<ActorKit> {
  const kit = await Suits.suit();
  const has = (n: string): boolean => kit.clips.has(n);
  const looks = VARIANTS as unknown as Record<string, Partial<Variant>>;
  const own = 'team' in looks;
  const PLAIN: Record<SuitLook, Partial<Variant>> = {
    team: { dirt: 0.35, visor: 'gold', weapon: 'pistol' },
    crew: { ident: '#7a4a26', dirt: 1.2, frost: 0.45, tear: 0.5, visor: 'clear', visorFrost: 0.6, weapon: null, lampColor: '#dbe6ff', lampPower: 0.6 },
    rigger: { ident: '#5d5530', dirt: 1.4, frost: 0.3, tear: 0.4, visor: 'clear', visorFrost: 0.5, weapon: null, lampColor: '#dbe6ff', lampPower: 0.6 },
    lampless: { ident: '#4b4a46', dirt: 1.6, frost: 0.6, tear: 1, visor: 'clear', visorFrost: 0.75, weapon: null, lampPower: 0.2 },
    survivor: { ident: '#a8642c', dirt: 0.6, visor: 'gold', visorFrost: 0, weapon: null },
  };
  return {
    make(look, seed, name) {
      const team = look === 'team' || look === 'survivor';
      const a = kit.spawn({ ...(own ? looks[look] : PLAIN[look]), seed, name: name.split(',')[0] ?? '', ...(look === 'team' ? { ident: BANDS[seed % BANDS.length]! } : {}) });
      const choose = (l: { ours: string[]; dead: string[] }): string => (team ? l.ours : l.dead).find(has) ?? (team ? 'idle' : 'idle');
      const q = new THREE.Quaternion(), hand = a.bones['handR'] ?? a.bones['weapon'] ?? a.object, chest = a.bones['chest'] ?? a.object, head = a.bones['head'] ?? a.object, lens = a.bones['lamp'] ?? head;
      const neck = a.bones['head'], waist = a.bones['chest'], nq = new THREE.Quaternion(), wq = new THREE.Quaternion(), tq = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0);
      let twist = 0, bent = false, gait = 0;
      let pose: Pose = 'idle', living = true, left = 0, first = true;
      const settle = (fade: number): void => {
        const l = LOOPS[pose], n = (living && team ? l.ours : l.dead).find(has) ?? choose(l);
        if (n === 'fall') { if (a.clip !== n) a.play(n, { fade, loop: false, offset: 0.999 }); return; }
        a.play(n, { fade: first ? 0 : fade, offset: first ? (seed * 0.37) % 1 : 0, speed: pose === 'walk' ? (gait || (team ? 2 : 1.9)) : n === 'dead_drift' ? 0.35 : 1 });
        first = false;
      };
      // Until a clip lays the body down, the limp drifting pose is laid on its pack.
      const root = new THREE.Group();
      root.add(a.object);
      let tip = -1;
      const lies = (): boolean => (pose === 'down' || pose === 'dead_float' || pose === 'sit_dead') && a.clip === 'dead_drift';
      const view: ActorView = {
        root,
        pose(p) { pose = p; living = p !== 'dead_idle' && (living || p === 'idle' || p === 'aim'); if (p === 'idle' || p === 'aim') living = true; if (left <= 0) settle(p === 'walk' ? 0.16 : 0.3); },
        act(k, secs = 1) {
          const n = (living && team ? ONCE[k].ours : ONCE[k].dead).find(has);
          if (!n) return;
          if (n === 'dead_drift') { pose = 'down'; left = 0; settle(0.6); return; }
          const len = kit.clips.get(n)!.duration;
          left = secs;
          a.play(n, { fade: Math.min(0.2, secs * 0.25), loop: false, speed: n === 'use_panel' ? 1.4 : len / secs });
        },
        look(p) { a.lookAt(p); },
        twist(y) { twist = y; },
        gait(k) { gait = k; if (pose === 'walk' && left <= 0) settle(0.1); },
        lamp(on) { a.setLamp(on); if (a.lamp) { a.lamp.visible = false; } },
        beam(p, d) { lens.getWorldQuaternion(q); lens.localToWorld(p.set(0, 0, 0.06)); d.set(0, -0.2, 1).normalize().applyQuaternion(q); },
        eyes(p, d) { head.getWorldQuaternion(q); head.localToWorld(p.set(0, 0.12, 0.14)); d.set(0, -0.1, 1).normalize().applyQuaternion(q); },
        chest: (o) => chest.localToWorld(o.set(0, 0.1, 0.34)),
        hand: (o) => hand.localToWorld(o.set(0, 0, 0.05)),
        muzzle: (o) => a.muzzle(o),
        update(dt, cam) {
          if (left > 0 && (left -= dt) <= 0) settle(0.3);
          const to = lies() ? 1 : 0;
          tip = tip < 0 ? to : to > tip ? Math.min(1, tip + dt / 1.1) : Math.max(0, tip - dt / 1.3);
          const e = tip * tip * (3 - 2 * tip);
          a.object.rotation.set(-1.43 * e, 0, (seed % 5 - 2) * 0.07 * e);
          a.object.position.set(0, 0.6 * e, 1.05 * e);
          // The clips own the bones: what was turned by hand goes back before they move on.
          if (bent && neck && waist) { neck.quaternion.copy(nq); waist.quaternion.copy(wq); bent = false; }
          a.update(dt, cam);
          if (twist && neck && waist) {
            nq.copy(neck.quaternion); wq.copy(waist.quaternion); bent = true;
            const w = Math.sign(twist) * Math.max(0, Math.abs(twist) - 0.7) * 0.35;
            waist.quaternion.premultiply(tq.setFromAxisAngle(Y, w)); neck.quaternion.premultiply(tq.setFromAxisAngle(Y, twist - w));
          }
        },
        dispose() { a.dispose(); },
      };
      return view;
    },
    dispose() { /* the files stay loaded for the next ship */ },
  };
}
let once: Promise<ActorKit> | null = null;
/** Loaded once for the whole campaign. */
export const suits = (): Promise<ActorKit> => (once ??= realKit().catch((e: unknown) => { once = null; throw e; }));
