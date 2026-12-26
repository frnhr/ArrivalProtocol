import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { applyLook, suitMaterial, visorMaterial, type SuitLook, type SuitTextures } from './material';

export type SuitClip = 'idle' | 'idle_alert' | 'aim' | 'fire' | 'crouch_idle' | 'crouch_aim' | 'crouch_fire' | 'to_crouch' | 'from_crouch' | 'walk' | 'run' | 'crouch_walk' | 'walk_alert'
  | 'melee' | 'hit' | 'use_panel' | 'throw' | 'die' | 'dead_float' | 'dead_drift' | 'puppet_idle' | 'puppet_walk' | 'puppet_attack' | 'puppet_hit' | 'puppet_die';
export type RobotClip = 'idle' | 'walk' | 'attack' | 'die' | 'hit' | 'dead';
export type WeaponName = 'cutter' | 'pistol';

interface ClipMeta { loop: boolean; duration: number; stride?: number; travel?: number[]; release?: number; strike?: number }

export interface Variant extends SuitLook {
  visor: 'gold' | 'clear';
  visorFrost: number;
  /** family name on the chest patch; empty removes it */
  name: string;
  /** stencil on the pack */
  number: string;
  weapon: WeaponName | null;
  /** colour of the helmet lamp */
  lampColor: THREE.ColorRepresentation;
  lampPower: number;
}

export const CREW_COLORS = { ochre: '#a87a2c', rust: '#8a3a2a', slate: '#41607c', olive: '#667040' } as const;
const BASE: Variant = { ident: CREW_COLORS.ochre, dirt: .7, frost: 0, burn: 0, tear: 0, seed: 1, visor: 'gold', visorFrost: 0, name: '', number: '', weapon: 'cutter', lampColor: '#ffe9cf', lampPower: 1 };
/** Ready-made looks; pass any of them, or a partial override, to spawn / setVariant. */
export const VARIANTS = {
  crew: {}, clean: { dirt: .18 }, dirty: { dirt: 1.45 }, frosted: { frost: .62, visorFrost: .35, dirt: .5 }, burned: { burn: .62, dirt: 1.1, tear: .5 },
  /** nobody inside */
  puppet: { ident: '#4b4a46', dirt: 1.15, frost: .52, tear: 1, burn: .0, visor: 'clear', visorFrost: .62, weapon: null, lampColor: '#cfe0ff', lampPower: .35 },
} satisfies Record<string, Partial<Variant>>;

const texLoader = new THREE.TextureLoader();
const tex = async (url: string, srgb: boolean, repeat = false): Promise<THREE.Texture> => {
  const t = await texLoader.loadAsync(url); t.flipY = false; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
};

/** painted metal, baked by tools/suit/hardkit.py */
async function hardMaterial(base: string, n: string): Promise<THREE.MeshStandardMaterial> {
  const [map, normalMap, orm] = await Promise.all([tex(`${base}${n}_color.webp`, true), tex(`${base}${n}_normal.webp`, false), tex(`${base}${n}_orm.webp`, false)]);
  return new THREE.MeshStandardMaterial({ map, normalMap, aoMap: orm, roughnessMap: orm, metalnessMap: orm, metalness: 1, roughness: 1 });
}
/** Everything that is loaded once. */
export class ActorKit {
  readonly clips = new Map<string, THREE.AnimationClip>();
  readonly meta: Record<string, ClipMeta>;
  private constructor(readonly scene: THREE.Group, clips: THREE.AnimationClip[], readonly kind: 'suit' | 'robot', readonly textures: SuitTextures | null, readonly weapons: Map<string, THREE.Object3D>, readonly robotMaterial: THREE.Material | null) {
    for (const c of clips) this.clips.set(c.name, c);
    this.meta = (scene.userData['clips'] ?? {}) as Record<string, ClipMeta>;
  }
  private static loader(): GLTFLoader { return new GLTFLoader().setMeshoptDecoder(MeshoptDecoder); }
  private static async weapon(base: string, n: WeaponName): Promise<[string, THREE.Object3D]> {
    const [g, m] = await Promise.all([this.loader().loadAsync(`${base}${n}.glb`), hardMaterial(base, n)]);
    g.scene.traverse((o) => { if ((o as THREE.Mesh).isMesh) { (o as THREE.Mesh).material = m; o.castShadow = o.receiveShadow = true; } }); return [n, g.scene];
  }
  /** base: url of the asset folder, with a trailing slash */
  static async suit(base = 'assets/suit/'): Promise<ActorKit> {
    const [g, color, normal, orm, mask, weave, noise, ...arms] = await Promise.all([
      this.loader().loadAsync(base + 'suit.glb'), tex(base + 'suit_color.webp', true), tex(base + 'suit_normal.webp', false), tex(base + 'suit_orm.webp', false), tex(base + 'suit_mask.webp', false),
      tex(base + 'weave.webp', false, true), tex(base + 'noise.webp', false, true), this.weapon(base, 'cutter'), this.weapon(base, 'pistol')]);
    return new ActorKit(g.scene, g.animations, 'suit', { color, normal, orm, mask, weave, noise }, new Map(arms), null);
  }
  /** the maintenance robot */
  static async robot(base = 'assets/suit/'): Promise<ActorKit> {
    const [g, m] = await Promise.all([this.loader().loadAsync(base + 'robot.glb'), hardMaterial(base, 'robot')]); m.color.set(0xb0aca4);      // years of lamp soot

    return new ActorKit(g.scene, g.animations, 'robot', null, new Map(), m);
  }
  spawn(variant: Partial<Variant> = {}): Actor { return new Actor(this, variant); }
}

export interface PlayOptions { fade?: number; speed?: number; loop?: boolean; /** clip to continue with when a one-shot ends */ then?: string; offset?: number }
export interface MoveOptions { clip?: string; speed?: number; /** clip on arrival */ then?: string; /** radians per second */ turn?: number }

const _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), _v = new THREE.Vector3(), _w = new THREE.Vector3();
let glareTex: THREE.Texture | null = null;
function glareTexture(): THREE.Texture {
  if (glareTex) return glareTex;
  const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d')!; const g = x.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [s, a] of [[0, 1], [.03, .85], [.08, .28], [.2, .085], [.45, .022], [1, 0]] as const) g.addColorStop(s, `rgba(255,255,255,${a})`);
  x.fillStyle = g; x.fillRect(0, 0, 128, 128); return (glareTex = new THREE.CanvasTexture(c));
}

export class Actor {
  /** add this to the scene; its origin is on the floor between the boots, +Z is forward */
  readonly object = new THREE.Group();
  readonly mixer: THREE.AnimationMixer;
  readonly bones: Record<string, THREE.Bone> = {};
  /** null while the lamp is off; only then does it cost a light */
  lamp: THREE.SpotLight | null = null;
  variant: Variant;
  onClipEnd: ((clip: string) => void) | null = null;
  private action: THREE.AnimationAction | null = null;
  private clipName = '';
  private next: string | undefined;
  private readonly meshes = new Map<string, THREE.SkinnedMesh>();
  private readonly owned: { dispose(): void }[] = [];
  private weaponObject: THREE.Object3D | null = null;
  private glare: THREE.Sprite | null = null;
  private lensMat: THREE.MeshStandardMaterial | null = null;
  private path: THREE.Vector3[] = [];
  private arrive: (() => void) | null = null;
  private move: Required<MoveOptions> = { clip: 'walk', speed: 1, then: 'idle', turn: 2.2 };
  private phase = 0;
  private look: THREE.Vector3 | null = null;
  private aimYaw = 0; private aimPitch = 0;
  private readonly kept: { b: THREE.Bone; q: THREE.Quaternion; on: boolean }[] = [];

  constructor(readonly kit: ActorKit, variant: Partial<Variant> = {}) {
    const root = cloneSkinned(kit.scene); this.object.add(root);
    let skeleton: THREE.Skeleton | null = null;
    root.traverse((o) => {
      if ((o as THREE.Bone).isBone) this.bones[o.name] = o as THREE.Bone;
      const s = o as THREE.SkinnedMesh;
      if (s.isSkinnedMesh) {
        if (skeleton) s.bind(skeleton, s.bindMatrix); else skeleton = s.skeleton;      // one bone texture a figure
        s.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, .95, 0), kit.kind === 'suit' ? 1.7 : 1.5); this.meshes.set(s.name, s);
      }
    });
    this.mixer = new THREE.AnimationMixer(root);
    this.mixer.addEventListener('finished', () => { const n = this.clipName, t = this.next; this.onClipEnd?.(n); if (t && this.clipName === n) this.play(t); });
    this.variant = { ...BASE, ...variant };
    for (const n of ['body', 'body_far']) { const m = this.meshes.get(n); if (m) { m.castShadow = m.receiveShadow = true; } }
    this.setDetail('near');
    if (kit.kind === 'suit') {
      const mat = suitMaterial(kit.textures!, this.variant); this.owned.push(mat);
      for (const n of ['body', 'body_far']) this.meshes.get(n)!.material = mat;
      this.lensMat = new THREE.MeshStandardMaterial({ color: 0x777b80, roughness: .16, metalness: .6, emissive: 0x000000 }); this.owned.push(this.lensMat); this.meshes.get('lens')!.material = this.lensMat;
      this.setVariant({});
    } else for (const m of this.meshes.values()) { m.material = kit.robotMaterial!; }
    this.play(kit.kind === 'suit' && this.variant.visor === 'clear' ? 'puppet_idle' : 'idle', { fade: 0 });
  }

  // ---------------------------------------------------------------- looks
  setVariant(v: Partial<Variant>): this {
    if (this.kit.kind !== 'suit') return this;
    this.variant = { ...this.variant, ...v }; const k = this.variant, t = this.kit.textures!;
    applyLook(this.meshes.get('body')!.material as THREE.MeshStandardMaterial, k);
    const visor = this.meshes.get('visor')!, inside = this.meshes.get('inside')!, tag = this.meshes.get('tag')!;
    (visor.material as THREE.Material).dispose(); visor.material = visorMaterial(t, k.visor, k.visorFrost, k.seed); visor.renderOrder = 2;
    inside.visible = k.visor === 'clear';
    if (inside.visible && !(inside.userData['own'])) { inside.userData['own'] = true; const m = new THREE.MeshStandardMaterial({ map: insideTexture(), roughness: .92, side: THREE.DoubleSide }); this.owned.push(m); inside.material = m; }
    tag.visible = !!(k.name || k.number);
    if (tag.visible) { const m = tag.material as THREE.MeshStandardMaterial; m.map?.dispose(); m.dispose(); tag.material = new THREE.MeshStandardMaterial({ map: tagTexture(k.name, k.number, k.dirt), roughness: .9, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }); tag.receiveShadow = true; tag.renderOrder = 1; }
    this.setWeapon(k.weapon);
    if (this.lamp) { this.setLamp(false); this.setLamp(true); }
    return this;
  }
  /** The node held in the right glove: origin at the grip, +Z along the barrel, +Y up. */
  get weaponSocket(): THREE.Object3D { return this.bones['weapon'] ?? this.object; }
  /** World position of the muzzle or tool tip. */
  muzzle(out = new THREE.Vector3()): THREE.Vector3 { return this.weaponSocket.localToWorld(this.variant.weapon === 'pistol' ? out.set(0, .066, .172) : out.set(0, .088, .363)); }
  setWeapon(name: WeaponName | null): void {
    if (this.weaponObject) { this.weaponObject.removeFromParent(); this.weaponObject = null; }
    const w = name ? this.kit.weapons.get(name) : undefined;
    if (w) { this.weaponObject = w.clone(); this.weaponSocket.add(this.weaponObject); }
  }
  /** Lets go of the weapon and returns it, placed in world space, for the scene to own. */
  dropWeapon(): THREE.Object3D | null {
    const w = this.weaponObject; if (!w) return null; w.updateWorldMatrix(true, false); const m = w.matrixWorld.clone(); w.removeFromParent(); m.decompose(w.position, w.quaternion, w.scale); this.weaponObject = null; return w;
  }
  /** shadow: map size, 0 for none. Give shadows to one or two lamps at most. */
  setLamp(on: boolean, shadow = 0): void {
    const node = this.bones['lamp']; if (!node) return;
    if (!on) { this.lamp?.dispose(); this.lamp?.target.removeFromParent(); this.lamp?.removeFromParent(); this.lamp = null; if (this.glare) this.glare.visible = false; this.lensMat?.emissive.set(0); return; }
    if (this.lamp) return;
    const robot = this.kit.kind === 'robot', c = robot ? '#dfe8ff' : this.variant.lampColor, p = robot ? .5 : this.variant.lampPower;
    const l = new THREE.SpotLight(c, 42 * p, 16, .56, .75, 2); l.map = null; l.position.set(0, 0, .03); l.target.position.set(0, -.16, 1); node.add(l, l.target);
    if (shadow) { l.castShadow = true; l.shadow.mapSize.set(shadow, shadow); l.shadow.camera.near = .12; l.shadow.bias = -.0008; l.shadow.normalBias = .02; }
    this.lamp = l; this.lensMat?.emissive.set(c).multiplyScalar(14 * p + 2);
    if (!this.glare) { const m = new THREE.SpriteMaterial({ map: glareTexture(), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }); this.owned.push(m); this.glare = new THREE.Sprite(m); node.add(this.glare); this.glare.position.set(0, 0, .035); }
    this.glare.material.color.set(c).multiplyScalar(1.5 * Math.sqrt(p)); this.glare.visible = true;
  }
  /** near: 22k triangles, far: 6k. update() does this by itself when it is given the camera. */
  setDetail(d: 'near' | 'far'): void {
    const f = this.meshes.get('body_far'); if (!f) return; f.visible = d === 'far'; this.meshes.get('body')!.visible = d === 'near'; const t = this.meshes.get('tag'); if (t) t.visible = d === 'near' && !!(this.variant.name || this.variant.number);
  }

  // ---------------------------------------------------------------- motion
  get clip(): string { return this.clipName; }
  /** Cross-fades to a clip. One-shots hold their last frame unless `then` is given. */
  play(name: SuitClip | RobotClip | (string & {}), o: PlayOptions = {}): THREE.AnimationAction {
    const c = this.kit.clips.get(name); if (!c) throw new Error('no clip ' + name);
    const meta = this.kit.meta[name], loop = o.loop ?? meta?.loop ?? true, a = this.mixer.clipAction(c), fade = o.fade ?? .28;
    if (a === this.action && loop && a.isRunning()) { a.timeScale = o.speed ?? 1; return a; }
    const old = this.action; a.reset(); a.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity); a.clampWhenFinished = true; a.timeScale = o.speed ?? 1; a.time = (o.offset ?? 0) * c.duration; a.enabled = true; a.setEffectiveWeight(1); a.play();
    if (old && old !== a) { if (fade > 0) { a.fadeIn(fade); old.fadeOut(fade); } else old.stop(); }
    this.action = a; this.clipName = name; this.next = loop ? undefined : o.then; return a;
  }
  /** Walks the points in turn. The root advances by the clip's own travel curve, so planted boots do not slide. Resolves on arrival. */
  walkTo(points: THREE.Vector3 | THREE.Vector3[], o: MoveOptions = {}): Promise<void> {
    this.path = (Array.isArray(points) ? points : [points]).map((p) => p.clone()); this.arrive?.();
    const puppet = this.kit.kind === 'suit' && this.variant.visor === 'clear';
    this.move = { clip: o.clip ?? (puppet ? 'puppet_walk' : 'walk'), speed: o.speed ?? 1, then: o.then ?? (puppet ? 'puppet_idle' : 'idle'), turn: o.turn ?? (puppet ? 9 : 2.4) };
    this.play(this.move.clip, { speed: this.move.speed, fade: puppet ? .1 : .3 }); this.phase = 0;
    return new Promise((r) => { this.arrive = r; });
  }
  stop(): void { if (!this.path.length) return; this.path = []; this.play(this.move.then); const f = this.arrive; this.arrive = null; f?.(); }
  get moving(): boolean { return this.path.length > 0; }
  /** Head and chest turn towards a world point, within what the neck ring and waist bearing allow. null lets go. */
  lookAt(p: THREE.Vector3 | null): void { this.look = p ? (this.look ?? new THREE.Vector3()).copy(p) : null; }
  face(yaw: number): void { this.object.rotation.y = yaw; }

  update(dt: number, camera?: THREE.Camera): void {
    const chest = this.bones['chest'], head = this.bones['head'];
    for (const k of this.kept) if (k.on) { k.b.quaternion.copy(k.q); k.on = false; }      // the mixer only writes what changed
    this.mixer.update(dt);
    if (this.path.length && this.action) this.advance();
    if (chest && head) this.applyLook(dt, chest, head);
    if (this.weaponObject && this.variant.weapon === 'pistol') this.cupPistol();
    if (camera) {
      const d = _v.setFromMatrixPosition(camera.matrixWorld).distanceTo(this.object.getWorldPosition(_w));
      if (this.meshes.has('body_far')) { const far = this.meshes.get('body_far')!.visible; if (far ? d < 8 : d > 9) this.setDetail(far ? 'near' : 'far'); }
      if (this.glare?.visible) { // brightness follows the angle between the beam and the eye
        this.glare.getWorldPosition(_w); _v.sub(_w).normalize(); const f = Math.max(0, _v.dot(this.glare.parent!.getWorldDirection(_w))); const s = .10 + .62 * Math.pow(f, 6); this.glare.scale.set(s, s, 1); this.glare.material.opacity = Math.min(1, .04 + Math.pow(f, 3));
      }
    }
  }
  private travelAt(name: string, u: number): number { const m = this.kit.meta[name]!, t = m.travel; if (!t) return u; const n = t.length - 1, x = u * n, i = Math.min(n - 1, Math.floor(x)); return t[i]! + (t[i + 1]! - t[i]!) * (x - i); }
  private advance(): void {
    const m = this.kit.meta[this.move.clip]!, a = this.action!, u = (a.time / a.getClip().duration) % 1; let d = this.travelAt(this.move.clip, u) - this.travelAt(this.move.clip, this.phase); if (u < this.phase) d += 1; const dtc = ((u - this.phase + 1) % 1) * m.duration / this.move.speed; this.phase = u; let step = Math.max(0, d) * (m.stride ?? 1);
    const p = this.object.position;
    while (this.path.length) {
      const to = _v.copy(this.path[0]!).sub(p), len = to.length(), want = Math.atan2(to.x, to.z);
      if (len > .01) { let da = want - this.object.rotation.y; da = Math.atan2(Math.sin(da), Math.cos(da)); const mx = this.move.turn * dtc; this.object.rotation.y += THREE.MathUtils.clamp(da, -mx, mx); step *= Math.max(.15, Math.cos(Math.min(Math.abs(da), 1.4))); }
      if (step < len) { p.addScaledVector(to, step / len); return; }
      p.copy(this.path[0]!); step -= len; this.path.shift();
    }
    this.play(this.move.then, { fade: .35 }); const f = this.arrive; this.arrive = null; f?.();
  }
  private applyLook(dt: number, chest: THREE.Bone, head: THREE.Bone): void {
    let y = 0, p = 0;
    if (this.look) { _v.copy(this.look); this.object.worldToLocal(_v); _v.y -= 1.7; y = THREE.MathUtils.clamp(Math.atan2(_v.x, _v.z), -1.05, 1.05); p = THREE.MathUtils.clamp(-Math.atan2(_v.y, Math.hypot(_v.x, _v.z)), -.5, .5); }
    const k = 1 - Math.exp(-dt * 5); this.aimYaw += (y - this.aimYaw) * k; this.aimPitch += (p - this.aimPitch) * k;
    if (Math.abs(this.aimYaw) + Math.abs(this.aimPitch) < 1e-3) return;
    this.keep(chest); this.keep(head);
    chest.quaternion.premultiply(_q.setFromEuler(_e.set(this.aimPitch * .35, this.aimYaw * .62, 0))); head.quaternion.premultiply(_q.setFromEuler(_e.set(this.aimPitch * .55, this.aimYaw * .38, 0)));
  }
  private keep(b: THREE.Bone): void { let k = this.kept.find((x) => x.b === b); if (!k) this.kept.push((k = { b, q: new THREE.Quaternion(), on: false })); if (!k.on) { k.q.copy(b.quaternion); k.on = true; } }
  /** The clips are keyed for a long tool with a fore grip; with the sidearm the left glove closes over the right one instead. */
  private cupPistol(): void {
    const arm = this.bones['armL']!, fore = this.bones['foreL']!, hand = this.bones['handL']!, elbow = this.bones['elbowL']!, gun = this.weaponSocket;
    this.object.updateWorldMatrix(true, false); this.bones['chest']!.updateWorldMatrix(true, true);
    const H = hand.getWorldPosition(new THREE.Vector3()), gq = gun.getWorldQuaternion(new THREE.Quaternion()), near = gun.worldToLocal(H.clone()).distanceTo(_v.set(.040, 0, .064)), w = 1 - THREE.MathUtils.smoothstep(near, .05, .16);
    if (w <= 0) return;
    for (const b of [arm, fore, hand, elbow]) this.keep(b);
    const A = arm.getWorldPosition(new THREE.Vector3()), E = fore.getWorldPosition(new THREE.Vector3()), hq = hand.getWorldQuaternion(new THREE.Quaternion());
    const T = _v.set(.026, -.014, -.108).applyQuaternion(gq).multiplyScalar(w).add(H).clone(), la = A.distanceTo(E), lb = E.distanceTo(H), d = T.clone().sub(A), L = THREE.MathUtils.clamp(d.length(), Math.abs(la - lb) + .01, (la + lb) * .995); d.normalize();
    const pole = E.clone().sub(A); pole.addScaledVector(d, -pole.dot(d)).normalize(); const c = (la * la + L * L - lb * lb) / (2 * la * L), E2 = A.clone().addScaledVector(d, la * c).addScaledVector(pole, la * Math.sqrt(Math.max(0, 1 - c * c)));
    const turn = (b: THREE.Bone, from: THREE.Vector3, to: THREE.Vector3): void => { const wq = b.getWorldQuaternion(new THREE.Quaternion()).premultiply(_q.setFromUnitVectors(from.normalize(), to.normalize())); b.quaternion.copy(b.parent!.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(wq)); b.updateMatrixWorld(true); };
    turn(arm, E.clone().sub(A), E2.clone().sub(A)); const e = fore.getWorldPosition(new THREE.Vector3()); turn(fore, hand.getWorldPosition(new THREE.Vector3()).sub(e), T.clone().sub(e));
    hand.quaternion.copy(fore.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(hq)); elbow.quaternion.identity().slerp(fore.quaternion, .5);
  }
  /** Upright capsule for picking and collision, in world space. */
  capsule(): { start: THREE.Vector3; end: THREE.Vector3; radius: number } {
    const robot = this.kit.kind === 'robot', r = robot ? .5 : .36, pel = this.bones['pelvis'] ?? this.bones['body']; this.object.updateWorldMatrix(true, true);
    const c = pel ? pel.getWorldPosition(new THREE.Vector3()) : this.object.position.clone(); const top = robot ? 1.0 : Math.max(.95, c.y - this.object.position.y + .95), base = this.object.position;
    return { start: new THREE.Vector3(c.x, base.y + r, c.z), end: new THREE.Vector3(c.x, base.y + Math.max(r, top - r), c.z), radius: r };
  }
  dispose(): void {
    this.setLamp(false); this.mixer.stopAllAction(); this.object.removeFromParent();
    for (const n of ['visor', 'tag']) { const m = this.meshes.get(n)?.material as THREE.MeshStandardMaterial | undefined; if (m && this.kit.kind === 'suit') { if (n === 'tag') m.map?.dispose(); m.dispose(); } }
    for (const o of this.owned) o.dispose(); this.meshes.values().next().value?.skeleton.dispose();
  }
}

let insideTex: THREE.Texture | null = null;
function insideTexture(): THREE.Texture {
  if (insideTex) return insideTex;
  const c = document.createElement('canvas'); c.width = 256; c.height = 128; const x = c.getContext('2d')!;
  x.fillStyle = '#0a0b0c'; x.fillRect(0, 0, 128, 128); x.fillStyle = '#6d675b'; x.fillRect(128, 0, 128, 128);
  for (let i = 0; i < 900; i++) { const g = 60 + Math.random() * 60; x.fillStyle = `rgba(${g},${g * .9},${g * .75},.18)`; x.fillRect(128 + Math.random() * 128, Math.random() * 128, 6 * Math.random(), 3 * Math.random()); }
  x.fillStyle = '#24211d'; x.fillRect(188, 0, 7, 128); x.fillRect(128, 60, 128, 3);
  insideTex = new THREE.CanvasTexture(c); insideTex.colorSpace = THREE.SRGBColorSpace; insideTex.flipY = false; return insideTex;
}
function tagTexture(name: string, number: string, dirt: number): THREE.Texture {
  const c = document.createElement('canvas'); c.width = 512; c.height = 512; const x = c.getContext('2d')!; const H = 512 * .285;
  x.textAlign = 'center'; x.textBaseline = 'middle';
  if (name) {
    x.fillStyle = '#8d897c'; x.fillRect(6, 6, 500, H - 12); x.strokeStyle = '#5b584f'; x.lineWidth = 4; x.setLineDash([9, 5]); x.strokeRect(18, 18, 476, H - 36); x.setLineDash([]);
    x.fillStyle = '#17181a'; x.font = `600 ${name.length > 8 ? 66 : 84}px "Arial Narrow", Arial, sans-serif`; x.fillText(name.toUpperCase(), 256, H / 2 + 4, 440);
  }
  if (number) { x.fillStyle = 'rgba(34,35,37,.86)'; x.font = '700 330px "Arial Narrow", Arial, sans-serif'; x.fillText(number, 256, 512 * .66, 470); }
  // worn print
  x.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 2600; i++) { x.fillStyle = `rgba(0,0,0,${Math.random() * .30 * (.4 + dirt * .5)})`; x.fillRect(Math.random() * 512, H + 4 + Math.random() * (508 - H), 1 + Math.random() * 9, 1 + Math.random() * 3); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = 8; return t;
}
