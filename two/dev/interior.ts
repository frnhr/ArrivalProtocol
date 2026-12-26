import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { createPost, type Quality } from '../src/gfx/post';
import { DECK_CUTTER, DECK_LINER, buildLevel, loadKit, type HelmetLamp, type Level, type LightMode } from '../src/interior';
/** ?shot=<name>&q=high|medium|low&deck=cutter|liner&live=1  Drag to orbit, wheel to zoom when live. */
const Q = new URLSearchParams(location.search), q = (Q.get('q') ?? 'high') as Quality, live = Q.has('live');
const r = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' }); r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.setSize(innerWidth, innerHeight); document.body.append(r.domElement); r.info.autoReset = false;
const post = createPost(r, q); post.setSize(innerWidth, innerHeight, 1); const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(38, innerWidth / innerHeight, 0.1, 300);
const stars = new THREE.BufferGeometry(); { const a: number[] = [], c: number[] = []; for (let i = 0; i < 2600; i++) { const v = new THREE.Vector3().randomDirection().multiplyScalar(250), b = Math.random() ** 6 * 1.6 + 0.02; a.push(v.x, v.y, v.z); c.push(b, b, b * 1.05); } stars.setAttribute('position', new THREE.Float32BufferAttribute(a, 3)); stars.setAttribute('color', new THREE.Float32BufferAttribute(c, 3)); } const sky = new THREE.Points(stars, new THREE.PointsMaterial({ size: 1.3, sizeAttenuation: false, vertexColors: true })); scene.add(sky);
const kit = await loadKit('../assets/interior', q === 'low' ? 512 : 1024);
const shot = Q.get('shot') ?? 'dark'; const def = (Q.get('deck') ?? (shot === 'hold' || shot === 'liner' ? 'liner' : 'cutter')) === 'liner' ? DECK_LINER : DECK_CUTTER;
const t0 = performance.now(), L: Level = buildLevel(def, kit, r), buildMs = Math.round(performance.now() - t0); scene.add(L.group); post.haze = L.haze;
let suit: THREE.Object3D | null = null; try { const l = new GLTFLoader(); l.setMeshoptDecoder(MeshoptDecoder); suit = (await l.loadAsync('/standin.glb')).scene; } catch { /* no stand-in */ }
if (suit) { const b = new THREE.Box3().setFromObject(suit), s = 1.95 / (b.max.y - b.min.y), c = b.getCenter(new THREE.Vector3()); suit.scale.multiplyScalar(s); suit.position.set(-c.x * s, -b.min.y * s, -c.z * s); const w = new THREE.Group(); w.add(suit); suit.traverse((o) => { if (o instanceof THREE.Mesh) { const o2 = o.material as THREE.MeshStandardMaterial, m = new THREE.MeshStandardMaterial({ map: o2.map, roughness: 0.82, metalness: 0, color: 0xb8b4aa }); L.patchMaterial(m); o.material = m; o.castShadow = o.receiveShadow = true; } }); suit = w; }
const people: { g: THREE.Object3D; l: HelmetLamp | null }[] = [];
function person(x: number, y: number, yaw: number, lamp = true, pitch = -0.16): void {
  const g = suit ? suit.clone() : new THREE.Mesh(new THREE.CapsuleGeometry(0.3, 1.2).translate(0, 0.9, 0), new THREE.MeshStandardMaterial()); L.tileToWorld(x, y, g.position); g.rotation.y = yaw; scene.add(g); let l: HelmetLamp | null = null;
  if (lamp) { l = L.addLamp(); const d = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)); l.setPose(g.position.clone().add(new THREE.Vector3(Math.sin(yaw + 0.5) * 0.36, 1.80, Math.cos(yaw + 0.5) * 0.36)), d); } people.push({ g, l });
}
let tgt = new THREE.Vector3(), az = 0.6, el = 0.72, dist = 22, tactical = true;
const lights = (m: LightMode) => def.rooms.forEach((x) => L.setRoomLight(x.id, m)); const E = Math.PI / 2;
const S: Record<string, () => void> = {
  dark: () => { lights('off'); L.setRoomLight('reactor', 'emergency'); L.setVisibility('all', 'dark'); for (const id of ['hold', 'corridor', 'shop']) for (const t of L.map.rooms.find((x) => x.id === id)!.tiles) L.setVisibility(t, id === 'shop' ? 'seen' : 'visible'); L.setDoor(L.doorAt(10, 8), 'open', false); L.setDoor(L.doorAt(7, 12), 'open', false); person(10.4, 9.4, 0.5); person(12.6, 13, E * 1.15); person(4, 6.2, E * 1.03, true, -0.2); tgt.set(15.6, 0, 16.6); az = 0.5; dist = 23; post.look.exposure = 1.35; },
  lit: () => { L.setRoomLight('hold', 'on'); L.setRoomLight('shop', 'on'); L.setRoomLight('corridor', 'on'); L.setRoomLight('core', 'on'); person(12, 12, 2.2); person(5, 6, E); tgt.set(17.5, 0, 12); az = 0.55; dist = 29; post.look.exposure = 0.95; },
  mixed: () => { person(11, 6, -E); person(17, 3, 2.6); tgt.set(18, 0, 8); az = 0.4; dist = 24; post.look.exposure = 0.85; },
  corridor: () => { tactical = false; lights('emergency'); L.setRoomLight('corridor', 'emergency'); person(9, 6.6, E, true, -0.07); cam.fov = 58; L.tileToWorld(3.6, 6.75, cam.position).setY(1.62); tgt.copy(L.tileToWorld(12, 6.35)).setY(1.35); post.look.exposure = 1.15; },
  door: () => { tactical = false; lights('off'); L.setRoomLight('corridor', 'emergency'); person(10.0, 6.75, 0.0, true, -0.12); people[0]!.l!.setPose(L.tileToWorld(10, 7.1).setY(1.74), new THREE.Vector3(0.05, -0.13, 1)); L.setDoor(L.doorAt(10, 8), 'open', false); L.setRoomLight('hold', 'off'); cam.fov = 52; L.tileToWorld(9.15, 5.7, cam.position).setY(1.72); tgt.copy(L.tileToWorld(10.25, 9.2)).setY(1.0); post.look.exposure = 1.25; },
  sun: () => { tactical = false; lights('off'); person(18.0, 1.35, 2.7, false); cam.fov = 56; L.tileToWorld(21.3, 3.9, cam.position).setY(1.62); tgt.copy(L.tileToWorld(17.4, 1.2)).setY(1.0); post.look.exposure = 0.62; },
  hold: () => { lights('off'); L.setRoomLight('corridor', 'failing'); L.setRoomLight('cryo', 'emergency'); L.setRoomLight('engine', 'on'); person(6, 7, -E * 0.9); person(3, 5, 0.3); person(12, 7, -E); tgt.set(16, 0, 11); az = -0.5; dist = 27; post.look.exposure = 0.95; },
  liner: () => { lights('on'); tgt.set(18, 0, 12); az = -0.5; dist = 33; post.look.exposure = 0.6; },
  feed: () => { S.corridor!(); post.look.feed = 1; }, kit: () => { tactical = false; lights('on'); cam.fov = 60; L.tileToWorld(9, 14, cam.position).setY(1.65); tgt.copy(L.tileToWorld(14, 9)).setY(0.9); post.look.exposure = 0.8; },
  engine: () => { tactical = false; L.setRoomLight('reactor', 'failing'); cam.fov = 58; L.tileToWorld(22.2, 13.2, cam.position).setY(1.7); tgt.copy(L.tileToWorld(19.4, 9.5)).setY(1.0); person(19.6, 12.4, 2.6, true); post.look.exposure = 1.3; }, med: () => { tactical = false; cam.fov = 60; L.tileToWorld(7, 4, cam.position).setY(1.65); tgt.copy(L.tileToWorld(2, 1)).setY(0.8); person(5.6, 2.6, -2.2); post.look.exposure = 1; },
};
(S[shot] ?? S.dark!)(); for (const [k, f] of [['az', (v: number) => (az = v)], ['dist', (v: number) => (dist = v)], ['exp', (v: number) => (post.look.exposure = v)]] as const) if (Q.has(k)) f(+Q.get(k)!);
const place = (snap: boolean) => { if (tactical) { cam.position.set(tgt.x + Math.sin(az) * Math.cos(el) * dist, Math.sin(el) * dist, tgt.z + Math.cos(az) * Math.cos(el) * dist); } cam.lookAt(tgt); cam.updateProjectionMatrix(); cam.updateMatrixWorld(); L.setCamera(tactical ? 'tactical' : 'close', tgt.clone().sub(cam.position), snap); sky.position.copy(cam.position); };
place(true); L.update(5); L.update(1.3);
const w = window as unknown as { ready?: boolean; info?: unknown; level?: Level };
const frame = (dt: number) => { L.update(dt); r.info.reset(); post.render(scene, cam, dt); };
frame(0.016); frame(0.016); w.info = { buildMs, calls: r.info.render.calls, tris: r.info.render.triangles, level: L.stats.triangles, meshes: L.stats.meshes, tex: r.info.memory.textures }; w.level = L; w.ready = true;
if (live) { let p = 0; const go = (t: number) => { const dt = Math.min(0.1, (t - p) / 1000); p = t; place(false); frame(dt); requestAnimationFrame(go); }; requestAnimationFrame(go); addEventListener('pointermove', (e) => { if (e.buttons & 1) { az -= e.movementX * 0.005; el = Math.min(1.4, Math.max(0.2, el + e.movementY * 0.004)); } if (e.buttons & 2) { tgt.x -= e.movementX * 0.03; tgt.z -= e.movementY * 0.03; } }); addEventListener('wheel', (e) => { dist = Math.min(40, Math.max(5, dist * (1 + e.deltaY * 0.001))); }); addEventListener('contextmenu', (e) => e.preventDefault()); }
