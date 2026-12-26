import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { applyLook, ormMaterial, suitMaterial, visorMaterial, type SuitLook, type SuitTextures } from './material';

export type SuitClip = 'idle' | 'idle_alert' | 'aim' | 'fire' | 'crouch_idle' | 'crouch_aim' | 'crouch_fire' | 'to_crouch' | 'from_crouch' | 'walk' | 'run' | 'crouch_walk' | 'walk_alert'
  | 'melee' | 'hit' | 'use_panel' | 'throw' | 'die' | 'dead_float' | 'dead_drift' | 'puppet_idle' | 'puppet_walk' | 'puppet_attack' | 'puppet_hit' | 'puppet_die'
  /** the standing, and what is done to and by them. dead_taken is what taken_from plays on a dead suit */
  | 'idle_free' | 'walk_free' | 'dead_idle' | 'dead_walk' | 'turn_head' | 'take' | 'taken_from' | 'dead_taken' | 'fall' | 'fall_drift' | 'stand_up' | 'grabbed' | 'sit_dead' | 'sit_chair' | 'lie_dead';
export type WeaponName = 'cutter' | 'pistol';

interface ClipMeta { loop: boolean; duration: number; stride?: number; travel?: number[]; release?: number; strike?: number; /** take: closes on the chest pack, arrives at its own, as parts of the clip */ grab?: number; home?: number; /** seconds: helmet from, to, waist from, to */ aims?: number[] }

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
  /** 'broken': the housing has been knocked off the helmet, there is no lamp to switch on */
  lampHousing: 'whole' | 'broken';
  /** 'rigger': locker, bottles and hoses on top of the standard pack */
  gear: 'none' | 'rigger';
  /** name tape: pale letters on dark grey, or dark letters on pale cloth */
  tape: 'dark' | 'pale';
  /** walked by its suit: idles, walks and flinches as the dead do */
  dead: boolean;
}

export const CREW_COLORS = { ochre: '#a87a2c', rust: '#8a3a2a', slate: '#41607c', olive: '#667040' } as const;
const BASE: Variant = { ident: CREW_COLORS.ochre, dirt: .7, frost: 0, burn: 0, tear: 0, seed: 1, cloth: '#9a5c36', dye: 0, fade: .8, oneBand: false, visor: 'gold', visorFrost: 0, name: '', number: '', weapon: 'pistol', lampColor: '#ffe9cf', lampPower: 1, lampHousing: 'whole', gear: 'none', tape: 'pale', dead: false };
const STANDING = { visor: 'clear', weapon: null, lampColor: '#c4cbb8', lampPower: .22, dead: true } as const;
/** Ready-made looks; pass any of them, or a partial override, to spawn / setVariant. */
export const VARIANTS = {
  /** yours: laundered white, dark name tape, one muted band on the left arm (set `ident` per person) */
  team: { dirt: .22, oneBand: true, ident: '#6b5a34', tape: 'dark', weapon: 'pistol' },
  /** the dead crew: orange cloth the sun has had for years */
  crew: { ...STANDING, dye: 1, fade: 1, cloth: '#8c5b39', ident: '#3d342c', dirt: 1.0, frost: .50, tear: .55, visorFrost: .55 },
  /** the dead crew's rigger: grey-yellow, with the heavy load */
  rigger: { ...STANDING, dye: 1, fade: .72, cloth: '#5f5535', ident: '#2f2d29', dirt: 1.30, frost: .42, tear: .45, visorFrost: .50, gear: 'rigger' },
  /** no lamp, no colour left: you meet it at arm's length */
  lampless: { ...STANDING, dye: 1, fade: .55, cloth: '#5b5852', ident: '#2b2a28', dirt: 1.34, frost: .60, tear: 1.25, visorFrost: .74, lampPower: 0, lampHousing: 'broken' },
  /** alive, from the same ship: the same orange, but kept, a mirrored visor, no ice */
  survivor: { dye: 1, fade: .72, cloth: '#8c5b39', ident: '#8d877a', dirt: .55, visor: 'gold', weapon: null },
  clean: { dirt: .18 }, dirty: { dirt: 1.45 }, frosted: { frost: .62, visorFrost: .35, dirt: .5 }, burned: { burn: .62, dirt: 1.1, tear: .5 },
  /** a white suit with the dead in it */
  puppet: { ...STANDING, ident: '#4b4a46', dirt: 1.15, frost: .52, tear: 1, visorFrost: .62, lampColor: '#cfe0ff', lampPower: .35 },
} satisfies Record<string, Partial<Variant>>;

const texLoader = new THREE.TextureLoader();
const tex = async (url: string, srgb: boolean, repeat = false): Promise<THREE.Texture> => {
  const t = await texLoader.loadAsync(url); t.flipY = false; t.anisotropy = 8; if (srgb) t.colorSpace = THREE.SRGBColorSpace; if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
};

/** painted metal, baked by tools/suit/hardkit.py */
async function hardMaterial(base: string, n: string): Promise<THREE.MeshStandardMaterial> {
  const [map, normalMap, orm] = await Promise.all([tex(`${base}${n}_color.webp`, true), tex(`${base}${n}_normal.webp`, false), tex(`${base}${n}_orm.webp`, false)]);
  return ormMaterial(map, normalMap, orm);
}
/** Everything that is loaded once. */
export class ActorKit {
  readonly clips = new Map<string, THREE.AnimationClip>();
  readonly meta: Record<string, ClipMeta>;
  private constructor(readonly scene: THREE.Group, clips: THREE.AnimationClip[], readonly textures: SuitTextures, readonly weapons: Map<string, THREE.Object3D>) {
    for (const c of clips) this.clips.set(c.name, c);
    this.meta = (scene.userData['clips'] ?? {}) as Record<string, ClipMeta>;
  }
  private static loader(): GLTFLoader { return new GLTFLoader().setMeshoptDecoder(MeshoptDecoder); }
  private static async weapon(base: string, n: WeaponName): Promise<[string, THREE.Object3D]> {
    const [g, m] = await Promise.all([this.loader().loadAsync(`${base}${n}.glb`), hardMaterial(base, n)]);
    g.scene.traverse((o) => { if ((o as THREE.Mesh).isMesh) { (o as THREE.Mesh).material = m; o.castShadow = o.receiveShadow = true; } }); return [n, g.scene];
  }
  /** base: url of the asset folder, with a trailing slash. The long cutter is only fetched when it is asked for. */
  static async suit(base = 'assets/suit/', weapons: readonly WeaponName[] = ['pistol']): Promise<ActorKit> {
    const [g, color, normal, orm, mask, noise, ...arms] = await Promise.all([
      this.loader().loadAsync(base + 'suit.glb'), tex(base + 'suit_color.webp', true), tex(base + 'suit_normal.webp', false), tex(base + 'suit_orm.webp', false), tex(base + 'suit_mask.webp', false),
      tex(base + 'noise.webp', false, true), ...weapons.map((w) => this.weapon(base, w))]);
    return new ActorKit(g.scene, g.animations, { color, normal, orm, mask, noise }, new Map(arms));
  }
  spawn(variant: Partial<Variant> = {}): Actor { return new Actor(this, variant); }
}

export interface PlayOptions { fade?: number; speed?: number; loop?: boolean; /** clip to continue with when a one-shot ends */ then?: string; offset?: number }
export interface MoveOptions { clip?: string; speed?: number; /** clip on arrival */ then?: string; /** radians per second */ turn?: number }

const _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), _v = new THREE.Vector3(), _w = new THREE.Vector3();
/** Draws nothing for the eye. In shadow passes it stands in for the whole suit: 1.5k triangles instead of 22k. */
const proxyMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false });
const OPENS: Readonly<Record<string, number>> = { fall: .34, grabbed: .26, die: .75, stand_up: 0, fall_drift: 0, dead_float: 0, dead_drift: 0, dead_idle: 0, dead_walk: 0, sit_dead: 0, sit_chair: 0, lie_dead: 0, take: .1 };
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
  /** a sidearm that slipped out of an open hand: it drifts, nothing here falls */
  private loose: { v: THREE.Vector3; w: THREE.Vector3; t: number } | null = null;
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
        s.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, .95, 0), 1.7); this.meshes.set(s.name, s);
      }
    });
    this.mixer = new THREE.AnimationMixer(root);
    this.mixer.addEventListener('finished', () => { const n = this.clipName, t = this.next; this.onClipEnd?.(n); if (t && this.clipName === n) this.play(t); });
    this.variant = { ...BASE, ...variant };
    for (const n of ['body', 'body_far', 'housing', 'stub', 'gear']) this.mesh(n).receiveShadow = true;
    this.mesh('gear').castShadow = true;
    const proxy = this.mesh('proxy'); proxy.material = proxyMat; proxy.castShadow = true; proxy.renderOrder = -9;
    proxy.onBeforeRender = () => { proxy.geometry.setDrawRange(0, 0); }; proxy.onBeforeShadow = () => { proxy.geometry.setDrawRange(0, Infinity); };
    this.setDetail('near');
    const mat = suitMaterial(kit.textures, this.variant); this.owned.push(mat);
    for (const n of ['body', 'body_far', 'housing', 'stub', 'gear']) this.mesh(n).material = mat;
    this.lensMat = new THREE.MeshStandardMaterial({ color: 0x777b80, roughness: .16, metalness: .6, emissive: 0x000000 }); this.owned.push(this.lensMat); this.mesh('lens').material = this.lensMat;
    this.setVariant({});
    this.play(this.variant.dead ? 'dead_idle' : 'idle', { fade: 0 });
  }
  private mesh(n: string): THREE.SkinnedMesh { const m = this.meshes.get(n); if (!m) throw new Error('suit.glb has no ' + n); return m; }

  // ---------------------------------------------------------------- looks
  setVariant(v: Partial<Variant>): this {
    this.variant = { ...this.variant, ...v }; const k = this.variant, t = this.kit.textures;
    applyLook(this.meshes.get('body')!.material as THREE.MeshStandardMaterial, k);
    const visor = this.meshes.get('visor')!, inside = this.meshes.get('inside')!, tag = this.meshes.get('tag')!;
    (visor.material as THREE.Material).dispose(); visor.material = visorMaterial(t, k.visor, k.visorFrost, k.seed); visor.renderOrder = 2;
    const broken = k.lampHousing === 'broken'; this.mesh('housing').visible = this.mesh('lens').visible = !broken; this.mesh('stub').visible = broken; this.mesh('gear').visible = k.gear === 'rigger';
    inside.visible = k.visor === 'clear';
    if (inside.visible && !(inside.userData['own'])) { inside.userData['own'] = true; const m = new THREE.MeshStandardMaterial({ map: insideTexture(), roughness: .92, side: THREE.DoubleSide }); this.owned.push(m); inside.material = m; }
    tag.visible = !!(k.name || k.number);
    if (tag.visible) { const m = tag.material as THREE.MeshStandardMaterial; m.map?.dispose(); m.dispose(); tag.material = new THREE.MeshStandardMaterial({ map: tagTexture(k.name, k.number, k.dirt, k.tape === 'dark'), roughness: .9, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }); tag.receiveShadow = true; tag.renderOrder = 1; }
    this.setWeapon(k.weapon);
    if (this.lamp) { this.setLamp(false); this.setLamp(true); }
    return this;
  }
  /** The node held in the right glove: origin at the grip, +Z along the barrel, +Y up. */
  get weaponSocket(): THREE.Object3D { return this.bones['weapon'] ?? this.object; }
  /** World position of the muzzle or tool tip. */
  muzzle(out = new THREE.Vector3()): THREE.Vector3 { return this.weaponSocket.localToWorld(this.variant.weapon === 'pistol' ? out.set(0, .066, .172) : out.set(0, .088, .363)); }
  setWeapon(name: WeaponName | null): void {
    if (this.weaponObject) { this.weaponObject.removeFromParent(); this.weaponObject = null; this.loose = null; }
    const w = name ? this.kit.weapons.get(name) : undefined;
    if (w) { this.weaponObject = w.clone(); this.weaponSocket.add(this.weaponObject); }
  }
  /** Clips in which the right hand opens, and when. The gun leaves the glove there and comes back with the next living clip. */
  private grip(dt: number): void {
    const w = this.weaponObject; if (!w || this.variant.dead) return; const at = OPENS[this.clipName], open = at !== undefined && (this.action?.time ?? 0) >= at;
    if (open && !this.loose) { this.object.updateWorldMatrix(true, true); this.object.attach(w); const s = this.variant.seed; this.loose = { v: new THREE.Vector3(-.30 - .05 * Math.sin(s), .03 + .03 * Math.cos(s * 3), -.03), w: new THREE.Vector3(.9, .5 * Math.sin(s * 2), 1.3), t: at === 0 ? 9 : 0 }; }
    else if (!open && this.loose) { this.loose = null; this.weaponSocket.add(w); w.position.set(0, 0, 0); w.rotation.set(0, 0, 0); w.scale.set(1, 1, 1); w.visible = true; }
    const l = this.loose; if (!l) return;
    l.t += dt; w.visible = l.t < 5; const k = Math.exp(-l.t * .25); w.position.addScaledVector(l.v, dt * k); w.rotateX(l.w.x * dt * k); w.rotateY(l.w.y * dt * k); w.rotateZ(l.w.z * dt * k);
  }
  /** Lets go of the weapon and returns it, placed in world space, for the scene to own. */
  dropWeapon(): THREE.Object3D | null {
    const w = this.weaponObject; if (!w) return null; w.updateWorldMatrix(true, false); const m = w.matrixWorld.clone(); w.removeFromParent(); m.decompose(w.position, w.quaternion, w.scale); this.weaponObject = null; this.loose = null; return w;
  }
  /** shadow: map size, 0 for none. Give shadows to one or two lamps at most. */
  setLamp(on: boolean, shadow = 0): void {
    const node = this.bones['lamp']; if (!node) return;
    if (!on) { this.lamp?.dispose(); this.lamp?.target.removeFromParent(); this.lamp?.removeFromParent(); this.lamp = null; if (this.glare) this.glare.visible = false; this.lensMat?.emissive.set(0); return; }
    if (this.lamp || this.variant.lampHousing === 'broken') return;
    const c = this.variant.lampColor, p = this.variant.lampPower;
    const l = new THREE.SpotLight(c, 42 * p, 16, .56, .75, 2); l.map = null; l.position.set(0, 0, .03); l.target.position.set(0, -.16, 1); node.add(l, l.target);
    if (shadow) { l.castShadow = true; l.shadow.mapSize.set(shadow, shadow); l.shadow.camera.near = .12; l.shadow.bias = -.0008; l.shadow.normalBias = .02; }
    this.lamp = l; this.lensMat?.emissive.set(c).multiplyScalar(14 * p + 2);
    if (!this.glare) { const m = new THREE.SpriteMaterial({ map: glareTexture(), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }); this.owned.push(m); this.glare = new THREE.Sprite(m); node.add(this.glare); this.glare.position.set(0, 0, .035); }
    this.glare.material.color.set(c).multiplyScalar(1.5 * Math.sqrt(p)); this.glare.visible = true;
  }
  /** near: 22k triangles, far: 7k. update() does this by itself when it is given the camera. */
  setDetail(d: 'near' | 'far'): void {
    const f = this.meshes.get('body_far'); if (!f) return; f.visible = d === 'far'; this.meshes.get('body')!.visible = d === 'near'; const t = this.meshes.get('tag'); if (t) t.visible = d === 'near' && !!(this.variant.name || this.variant.number);
  }

  // ---------------------------------------------------------------- motion
  get clip(): string { return this.clipName; }
  /** Cross-fades to a clip. One-shots hold their last frame unless `then` is given. */
  play(name: SuitClip | (string & {}), o: PlayOptions = {}): THREE.AnimationAction {
    if (this.variant.dead && name === 'taken_from') name = 'dead_taken';
    if (!this.variant.weapon && !this.variant.dead && (name === 'idle' || name === 'walk')) name += '_free';      // empty hands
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
    const puppet = this.variant.dead;
    this.move = { clip: o.clip ?? (puppet ? 'dead_walk' : 'walk'), speed: o.speed ?? 1, then: o.then ?? (puppet ? 'dead_idle' : 'idle'), turn: o.turn ?? (puppet ? 9 : 2.4) };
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
    if (this.weaponObject) { this.grip(dt); if (this.variant.weapon === 'pistol' && !this.loose) this.cupPistol(); }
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
    const aims = this.clipName === 'turn_head' && this.look ? this.kit.meta['turn_head']?.aims : undefined;
    if (aims) { this.turning(aims, y, p, chest, head); return; }
    const k = 1 - Math.exp(-dt * 5); this.aimYaw += (y - this.aimYaw) * k; this.aimPitch += (p - this.aimPitch) * k;
    if (Math.abs(this.aimYaw) + Math.abs(this.aimPitch) < 1e-3) return;
    this.keep(chest); this.keep(head);
    chest.quaternion.premultiply(_q.setFromEuler(_e.set(this.aimPitch * .35, this.aimYaw * .52, 0))); head.quaternion.premultiply(_q.setFromEuler(_e.set(this.aimPitch * .55, this.aimYaw * .48, 0)));
  }
  /** The turn of the head, aimed: a motor starts, runs evenly and stops. Helmet first, waist bearing after it, dead level all the way. */
  private turning(t: number[], yaw: number, pitch: number, chest: THREE.Bone, head: THREE.Bone): void {
    const a = this.action!, w = a.getEffectiveWeight(), run = (from: number, to: number): number => { const u = THREE.MathUtils.clamp((a.time - from) / (to - from), 0, 1); return .55 * u + .45 * u * u * (3 - 2 * u); };
    const h = run(t[0]!, t[1]!), c = run(t[2]!, t[3]!);
    this.keep(chest); this.keep(head);
    chest.quaternion.slerp(_q.setFromEuler(_e.set(pitch * .35 * c, yaw * .52 * c, 0)), w); head.quaternion.slerp(_q.setFromEuler(_e.set(pitch * .55 * h, yaw * .48 * h, 0)), w);
    this.aimYaw = yaw * c; this.aimPitch = pitch * c;       // the plain look takes over from here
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
    const r = .36, pel = this.bones['pelvis']; this.object.updateWorldMatrix(true, true);
    const c = pel ? pel.getWorldPosition(new THREE.Vector3()) : this.object.position.clone(); const top = Math.max(.95, c.y - this.object.position.y + .95), base = this.object.position;
    return { start: new THREE.Vector3(c.x, base.y + r, c.z), end: new THREE.Vector3(c.x, base.y + Math.max(r, top - r), c.z), radius: r };
  }
  dispose(): void {
    this.setLamp(false); this.mixer.stopAllAction(); this.object.removeFromParent();
    for (const n of ['visor', 'tag']) { const m = this.meshes.get(n)?.material as THREE.MeshStandardMaterial | undefined; if (m) { if (n === 'tag') m.map?.dispose(); m.dispose(); } }
    for (const o of this.owned) o.dispose(); this.meshes.values().next().value?.skeleton.dispose();
  }
}

let insideTex: THREE.Texture | null = null;
function insideTexture(): THREE.Texture {
  if (insideTex) return insideTex;
  // a quarter dark bowl, a quarter face, half communications cap
  const c = document.createElement('canvas'); c.width = 1024; c.height = 256; const x = c.getContext('2d')!; let n = 7; const rnd = (): number => ((n = (n * 16807) % 2147483647) / 2147483647);
  x.fillStyle = '#08090a'; x.fillRect(0, 0, 256, 256); x.fillStyle = '#4b4740'; x.fillRect(512, 0, 512, 256);
  for (let i = 0; i < 1800; i++) { const g = 40 + rnd() * 50; x.fillStyle = `rgba(${g},${g * .92},${g * .8},.16)`; x.fillRect(512 + rnd() * 506, rnd() * 256, 10 * rnd(), 5 * rnd()); }
  x.fillStyle = '#1b1917'; x.fillRect(752, 0, 14, 256); x.fillRect(512, 122, 512, 4);
  x.save(); x.beginPath(); x.rect(256, 0, 256, 256); x.clip(); x.fillStyle = '#3f3b37'; x.fillRect(256, 0, 256, 256);
  const spot = (u: number, v: number, a: number, b: number, col: string, k: number): void => { x.save(); x.translate(256 + u * 256, v * 256); x.scale(a * 256, b * 256); const g = x.createRadialGradient(0, 0, 0, 0, 0, 1); g.addColorStop(0, col); g.addColorStop(1, col.replace(/[\d.]+\)$/, '0)')); x.globalAlpha = k; x.fillStyle = g; x.fillRect(-1, -1, 2, 2); x.restore(); };
  for (let i = 0; i < 150; i++) spot(rnd(), rnd(), .03 + rnd() * .09, .02 + rnd() * .07, i % 3 ? 'rgba(38,36,40,1)' : 'rgba(118,116,112,1)', .20);
  for (const d of [-1, 1]) { spot(.5 + d * .20, .445, .16, .085, 'rgba(12,10,11,1)', .95); spot(.5 + d * .20, .452, .07, .016, 'rgba(120,116,108,1)', .30); spot(.5 + d * .30, .66, .13, .17, 'rgba(20,18,20,1)', .65); }
  spot(.5, .752, .17, .022, 'rgba(14,10,11,1)', .95); spot(.5, .80, .16, .03, 'rgba(26,22,24,1)', .5); spot(.5, .60, .10, .02, 'rgba(12,10,10,1)', .7); spot(.5, .27, .3, .12, 'rgba(128,128,128,1)', .3); x.restore();
  insideTex = new THREE.CanvasTexture(c); insideTex.colorSpace = THREE.SRGBColorSpace; insideTex.flipY = false; return insideTex;
}
function tagTexture(name: string, number: string, dirt: number, dark: boolean): THREE.Texture {
  const c = document.createElement('canvas'); c.width = 512; c.height = 512; const x = c.getContext('2d')!; const H = 512 * .285;
  x.textAlign = 'center'; x.textBaseline = 'middle';
  if (name) {
    x.fillStyle = dark ? '#2c2e31' : '#8d897c'; x.fillRect(6, 6, 500, H - 12); x.strokeStyle = dark ? '#55575a' : '#5b584f'; x.lineWidth = 4; x.setLineDash([9, 5]); x.strokeRect(18, 18, 476, H - 36); x.setLineDash([]);
    x.fillStyle = dark ? '#b9b7ae' : '#17181a'; x.font = `600 ${name.length > 8 ? 66 : 84}px "Arial Narrow", Arial, sans-serif`; x.fillText(name.toUpperCase(), 256, H / 2 + 4, 440);
  }
  if (number) { x.fillStyle = 'rgba(34,35,37,.86)'; x.font = '700 330px "Arial Narrow", Arial, sans-serif'; x.fillText(number, 256, 512 * .66, 470); }
  // worn print
  x.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 2600; i++) { x.fillStyle = `rgba(0,0,0,${Math.random() * .30 * (.4 + dirt * .5)})`; x.fillRect(Math.random() * 512, H + 4 + Math.random() * (508 - H), 1 + Math.random() * 9, 1 + Math.random() * 3); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = 8; return t;
}
