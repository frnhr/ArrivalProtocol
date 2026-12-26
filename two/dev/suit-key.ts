// The key picture: a suit in lamp light, three tiles away, that has just turned its head towards you. In the real interior kit.
// ?t= seconds into the turn (1.3 = done)  &look=crew|rigger|lampless  &live=1
import * as THREE from 'three';
import { createPost } from '../src/gfx/post';
import { DECK_CUTTER, buildLevel, loadKit } from '../src/interior';
import { ActorKit, VARIANTS } from '../src/suit';
declare global { interface Window { __ready?: boolean; __info?: unknown } }
const q = new URLSearchParams(location.search), num = (k: string, d: number): number => Number(q.get(k) ?? d);
const r = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: true }); r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.setSize(innerWidth, innerHeight); document.body.append(r.domElement); r.info.autoReset = false;
const post = createPost(r, 'high'); post.setSize(innerWidth, innerHeight, 1); const S = new THREE.Scene(), cam = new THREE.PerspectiveCamera(num('fov', 34), innerWidth / innerHeight, .1, 100);
const L = buildLevel(DECK_CUTTER, await loadKit('../assets/interior', 1024), r); S.add(L.group); post.haze = L.haze; post.look.exposure = num('exp', 1.25);
for (const m of DECK_CUTTER.rooms) L.setRoomLight(m.id, 'off'); L.setRoomLight('corridor', q.has('em') ? 'emergency' : 'off');
const kit = await ActorKit.suit('../assets/suit/'), k = (q.get('look') ?? 'crew') as keyof typeof VARIANTS;
const eye = L.tileToWorld(num('ex', 5.2), num('ey', 6.72), new THREE.Vector3()).setY(1.62), at = L.tileToWorld(num('ax', 8.35), num('ay', 6.42), new THREE.Vector3());
const a = kit.spawn({ ...VARIANTS[k], seed: num('seed', 4.3), name: 'Halloran', number: '11' }); a.object.position.copy(at);
const toYou = Math.atan2(eye.x - at.x, eye.z - at.z); a.face(toYou + num('yaw', 58) * Math.PI / 180); S.add(a.object);
if (q.has('own')) { a.setLamp(true); a.lamp!.visible = false; }
const done = new Set<THREE.Material>(); a.object.traverse((o) => { const m = (o as THREE.Mesh).material; if (m instanceof THREE.MeshStandardMaterial && !done.has(m)) { done.add(m); L.patchMaterial(m); } });
a.play('dead_idle', { fade: 0 }); a.update(.1); a.lookAt(eye); a.play('turn_head', { fade: .1, loop: false, then: 'dead_idle' }); for (let i = 0, n = Math.round(num('t', 1.2) * 60); i < n; i++) a.update(1 / 60, cam);
// your own helmet lamp, a hand above and beside the eye
const lamp = L.addLamp(), aim = at.clone().setY(num('lh', 1.34)); const lp = eye.clone().add(new THREE.Vector3(num('lx', .05), .20, num('lz', -.34))); lamp.setPose(lp, aim.clone().sub(lp).normalize());
cam.position.copy(eye); cam.lookAt(at.clone().setY(num('ly', 1.22)).add(new THREE.Vector3(0, 0, num('off', .22)))); cam.updateMatrixWorld(); L.setCamera('close', at.clone().sub(eye), true); L.setVisibility('all', 'visible'); L.update(5); L.update(1.3);
a.setDetail('near'); const frame = (dt: number): void => { L.update(dt); r.info.reset(); post.render(S, cam, dt); }; for (let i = 0; i < 3; i++) frame(.016);
window.__info = { calls: r.info.render.calls, tris: r.info.render.triangles }; window.__ready = true;
if (q.has('live')) { const c = new THREE.Clock(); r.setAnimationLoop(() => { const dt = Math.min(.05, c.getDelta()); a.update(dt, cam); frame(dt); }); addEventListener('click', () => { a.lookAt(null); a.play('dead_idle', { fade: .6 }); setTimeout(() => { a.lookAt(eye); a.play('turn_head', { fade: .1, loop: false, then: 'dead_idle' }); }, 1800); }); }
