import * as THREE from 'three';
import { SpaceView, HullMaterials, loadCraft, dock, EARTH_RADIUS as RE, MOON_RADIUS as RM, latLon, look, type Craft, type CraftName } from '../src/space';

/** ?scene=... &exp=1 &fov=40 &live=1. Pictures: window.__ready turns true after the first frame. */
const q = new URLSearchParams(location.search), num = (k: string, d: number): number => Number(q.get(k) ?? d), name = q.get('scene') ?? 'earth400';
const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('c') as HTMLCanvasElement, antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(1); renderer.setSize(innerWidth, innerHeight, false);
const V = new SpaceView(renderer, { assets: '../assets/space/' });
const E = V.bodies.earth, M = V.bodies.moon, UP = new THREE.Vector3(0, 1, 0);
/** stand above lat/lon at height, look at a compass heading and a pitch below the horizontal */
function above(b: typeof E, lat: number, lon: number, h: number, heading: number, pitch: number): void {
  const n = latLon(lat, lon), east = UP.clone().cross(n).normalize(), north = n.clone().cross(east), a = heading * Math.PI / 180, p = pitch * Math.PI / 180;
  V.eye.copy(n).multiplyScalar(b.radius + h).add(b.position); const f = north.multiplyScalar(Math.cos(a)).addScaledVector(east, Math.sin(a));
  look(f.multiplyScalar(Math.cos(p)).addScaledVector(n, -Math.sin(p)), n, V.camera.quaternion);
}
const lib = new HullMaterials('../assets/space/', 8), crafts: Craft[] = [];
async function craft(n: CraftName): Promise<Craft> { const c = await loadCraft(V, lib, n, '../assets/space/'); crafts.push(c); return c; }
/** orbit camera around a world point: azimuth/elevation in the object's own axes */
function around(p: THREE.Vector3, q: THREE.Quaternion, az: number, el: number, d: number, aim = new THREE.Vector3()): void {
  const a = az * Math.PI / 180, e = el * Math.PI / 180, off = new THREE.Vector3(Math.cos(e) * Math.cos(a), Math.sin(e), Math.cos(e) * Math.sin(a)).applyQuaternion(q), c = aim.clone().applyQuaternion(q).add(p);
  V.eye.copy(c).addScaledVector(off, d); look(off.negate(), new THREE.Vector3(0, 1, 0).applyQuaternion(q), V.camera.quaternion);
}
const scenes: Record<string, () => Promise<void> | void> = {
  earth400: () => { E.visible = true; V.camera.fov = 50; V.sun.copy(latLon(8, num('sun', 60))); above(E, num('lat', 24), num('lon', 20), num('h', 408) * 1000, num('hd', 300), num('pitch', 22)); },
  night: () => { E.visible = true; V.camera.fov = 50; V.sun.copy(latLon(5, num('sun', -75))); above(E, num('lat', 41), num('lon', 14), 408000, num('hd', 290), num('pitch', 20)); V.look.exposure = 6; },
  earthfar: () => { E.visible = true; V.camera.fov = num('fov', 3.2); V.sun.copy(latLon(8, num('sun', 60))); V.eye.copy(latLon(10, 15)).multiplyScalar(384e6); look(V.eye.clone().negate(), UP, V.camera.quaternion); },
  earthmid: () => { E.visible = true; V.camera.fov = 40; V.sun.copy(latLon(8, num('sun', 90))); V.eye.copy(latLon(18, 10)).multiplyScalar(3.6e7); look(V.eye.clone().negate(), UP, V.camera.quaternion); },
  moonlow: () => { M.visible = true; V.camera.fov = 50; V.sun.copy(latLon(2, num('sun', 55))); above(M, num('lat', -8), num('lon', -12), num('h', 100) * 1000, num('hd', 280), num('pitch', 20)); },
  moonfar: () => { M.visible = true; V.camera.fov = num('fov', 0.75); V.sun.copy(latLon(2, num('sun', 60))); V.eye.copy(latLon(4, -4)).multiplyScalar(384e6); look(V.eye.clone().negate(), UP, V.camera.quaternion); },
  moonmid: () => { M.visible = true; V.camera.fov = 40; V.sun.copy(latLon(2, num('sun', 90))); V.eye.copy(latLon(-15, 5)).multiplyScalar(RM * 2.6); look(V.eye.clone().negate(), UP, V.camera.quaternion); },
  sun: () => { E.visible = true; V.camera.fov = 45; above(E, 10, 20, 408000, 90, 14); V.sun.copy(latLon(10, 20 + num('el', 107))); },
  // turntable: craft in high orbit over the day side, for checking the model
  craft: async () => { const c = await craft((q.get('c') ?? 'hauler') as CraftName); E.visible = true; const p = latLon(0, 0).multiplyScalar(RE + 2e6), b = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(0, 0, -1), new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, -1, 0)));
    c.root.quaternion.copy(b); V.add(c.root, p); V.camera.fov = num('fov', 30); V.sun.set(num('sx', 0.4), num('sy', 0.55), num('sz', 0.7)).normalize().applyQuaternion(b); around(p, b, num('az', 50), num('el', 18), num('d', c.radius * 3.6), new THREE.Vector3(num('ax', 0), num('ay', 0), num('az2', 0))); V.look.exposure = 1.4; },
  // a silent ship over the night side, dawn on the limb
  key_night: async () => { const c = await craft('hauler'); E.visible = true; V.camera.fov = 38; above(E, num('lat', 44), num('lon', 9), 415000, num('hd', 118), num('pitch', 15)); const up = V.eye.clone().normalize();
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(V.camera.quaternion), r = new THREE.Vector3(1, 0, 0).applyQuaternion(V.camera.quaternion), fl = f.clone().addScaledVector(up, -f.dot(up)).normalize();
    V.sun.copy(fl).multiplyScalar(Math.cos(num('se', -16.6) * Math.PI / 180)).addScaledVector(up, Math.sin(num('se', -16.6) * Math.PI / 180)).applyAxisAngle(up, num('sa', -68) * Math.PI / 180);
    const p = V.eye.clone().addScaledVector(f, num('d', 125)).addScaledVector(r, num('x', 10)).addScaledVector(up, num('y', 14)); c.root.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), r.clone().multiplyScalar(-0.86).addScaledVector(fl, -0.5).normalize()); c.root.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(up, 0)); const u2 = new THREE.Vector3(0, 1, 0).applyQuaternion(c.root.quaternion); void u2; const X = r.clone().multiplyScalar(-0.82).addScaledVector(fl, -0.57).normalize(), Z = X.clone().cross(up).normalize(), Y = Z.clone().cross(X); c.root.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z)); c.root.rotateX(0.5);
    V.add(c.root, p); V.look.exposure = 5.5; c.floods = num('fl', 0.6); },
  key_station: async () => { const c = await craft('station'); M.visible = E.visible = true; M.position.set(0, 0, 0); E.position.set(-3.0e8, 0.6e8, 2.2e8); V.camera.fov = 30; const p = latLon(-12, 18).multiplyScalar(RM + 2.6e6); V.sun.copy(latLon(14, num('sun', 62)));
    const down = p.clone().negate().normalize(), side = down.clone().cross(UP).normalize(), Y = side.clone().cross(down); V.eye.copy(p).addScaledVector(down, -num('d', 74)); look(down.clone().addScaledVector(side, num('ox', -0.10)).addScaledVector(Y, num('oy', 0.06)), Y, V.camera.quaternion);
    c.root.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(side.clone().multiplyScalar(0.8).addScaledVector(down, -0.6).normalize(), Y, side.clone().multiplyScalar(0.8).addScaledVector(down, -0.6).normalize().cross(Y))); c.root.rotateX(num('roll', 0.8)); V.add(c.root, p); V.look.exposure = 4; },
  key_speck: async () => { const c = await craft('longhaul'); E.visible = true; V.camera.fov = 34; const p = latLon(14, 20).multiplyScalar(RE + 2.1e7); V.sun.copy(latLon(12, num('sun', 92))); V.eye.copy(p); look(p.clone().negate().normalize().add(latLon(20, 110).multiplyScalar(num('off', -0.03))), UP, V.camera.quaternion);
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(V.camera.quaternion), r = new THREE.Vector3(1, 0, 0).applyQuaternion(V.camera.quaternion), u = new THREE.Vector3(0, 1, 0).applyQuaternion(V.camera.quaternion), d = num('d', 1700); c.root.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), r.clone().multiplyScalar(0.9).addScaledVector(u, 0.35).normalize());
    V.add(c.root, p.clone().addScaledVector(f, d).addScaledVector(r, d * num('x', -0.27)).addScaledVector(u, d * num('y', -0.03))); V.look.exposure = 3; },
  key_tele: async () => { const c = await craft((q.get('c') ?? 'longhaul') as CraftName); E.visible = true; const p = latLon(5, -60).multiplyScalar(RE + 3.2e7); V.sun.copy(latLon(10, num('sun', 10))); const f = latLon(30, num('az', 72)); const Y = UP, d = num('d', 62000); V.eye.copy(p).addScaledVector(f, -d); look(f, Y, V.camera.quaternion); V.camera.fov = num('fov', 0.14);
    const r = new THREE.Vector3(1, 0, 0).applyQuaternion(V.camera.quaternion); c.root.quaternion.setFromUnitVectors(new THREE.Vector3(1, 0, 0), r.clone().addScaledVector(f, -0.8).addScaledVector(Y, 0.15).normalize()); V.add(c.root, p); V.look.telescope = 2; V.look.exposure = 3.2; V.look.stars = 1; V.look.milkyWay = 0; V.look.bloom = 0.12; },
  key_dock: async () => { const s = await craft('station'), c = await craft('tanker'); E.visible = true; const p = latLon(num('lat', 24), num('lon', -25)).multiplyScalar(RE + 420000), n = p.clone().normalize(), e = UP.clone().cross(n).normalize(), no = n.clone().cross(e); s.root.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(e, n, e.clone().cross(n))); s.root.rotateX(0.35); V.sun.copy(n).multiplyScalar(num('se', 0.45)).addScaledVector(e, -0.35).addScaledVector(no, num('sn', -0.8)).normalize();
    const cp = dock(c, s, p, num('gap', 14), num('roll', -0.35)); V.add(s.root, p); V.add(c.root, cp); V.camera.fov = 34; around(p, new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(e, n, e.clone().cross(n))), num('az', 58), num('el', 14), num('d', 92), new THREE.Vector3(num('ax', 20), num('ay', 0), 0)); V.shadowFocus = V.objects[1]!; V.look.exposure = 2.7; },
  stars: () => { V.camera.fov = 60; V.look.exposure = 14; look(latLon(-20, 270).setZ(-latLon(-20, 270).z * -1), UP, V.camera.quaternion); },
};
async function main(): Promise<void> {
  const s = scenes[name]; if (!s) throw new Error('no scene'); await s(); const which = (['earth', 'moon'] as const).filter((k) => V.bodies[k].visible); await V.load(which);
  if (q.has('exp')) V.look.exposure = num('exp', 1); if (q.has('fov')) V.camera.fov = num('fov', 40); if (q.has('tele')) V.look.telescope = num('tele', 2);
  for (const k of ['stars', 'milkyWay', 'cityLights', 'airglow', 'grain', 'glare', 'bloom', 'contrast', 'saturation'] as const) if (q.has(k)) V.look[k] = num(k, 0);
  renderer.info.autoReset = false; renderer.info.reset(); V.time = num('t', 0.05); for (const c of crafts) c.update(V.time); V.render(); Object.assign(window, { V, THREE, RE, RM, __info: { ...renderer.info.render }, __ready: true });
  if (q.has('live')) renderer.setAnimationLoop((t) => { V.time = t / 1000; for (const c of crafts) c.update(V.time); renderer.setSize(innerWidth, innerHeight, false); V.render(); });
}
void main().catch((e: unknown) => { Object.assign(window, { __error: String(e), __ready: true }); console.error(e); });
