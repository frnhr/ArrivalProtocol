// Bench for the figures. ?view=looks|small|duo|turn|visor|crew|edge|strip|slide|live  &clip= &n= &variant= &yaw= &far=1. The key picture is suit-key.html
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { ActorKit, CREW_COLORS, VARIANTS, type Actor, type Variant } from '../src/suit';

declare global { interface Window { __ready?: boolean; __info?: unknown } }
const q = new URLSearchParams(location.search), get = (k: string, d: string): string => q.get(k) ?? d, num = (k: string, d: number): number => Number(q.get(k) ?? d);
const view = get('view', 'live');
const R = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); R.setSize(innerWidth, innerHeight); R.toneMapping = THREE.AgXToneMapping; R.toneMappingExposure = num('exp', 1); R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFShadowMap; document.body.appendChild(R.domElement);
const S = new THREE.Scene(), cam = new THREE.PerspectiveCamera(35, innerWidth / innerHeight, .05, 100);
const base = '../assets/suit/';

function env(kind: 'space' | 'dark'): void {
  const e = new THREE.Scene(), add = (c: number, k: number, w: number, h: number, p: [number, number, number]): void => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide })); m.position.set(...p); m.lookAt(0, 0, 0); e.add(m); };
  if (kind === 'space') { add(0xffffff, 60, 1.2, 1.2, [5, 6, 7]); add(0x6d8fb8, .55, 26, 16, [-6, -9, 2]); add(0xc8b9a0, .5, 5, 2, [7, -2, -6]); }
  else { add(0xbfd0e0, .5, .5, 9, [4, 2, 5]); add(0xffd9a8, .35, 5, .3, [0, 6, 1]); add(0x405060, .05, 30, 30, [0, -8, 0]); add(0x8fa4b8, .5, 2, .6, [-6, 1, 6]); }
  const p = new THREE.PMREMGenerator(R); S.environment = p.fromScene(e, .01, .1, 60).texture;
}
function sun(i = 5.2, p: [number, number, number] = [3.2, 4.2, 4.4]): THREE.DirectionalLight {
  const l = new THREE.DirectionalLight(0xfff4e6, i); l.position.set(...p); l.castShadow = true; l.shadow.mapSize.set(2048, 2048); const c = l.shadow.camera; c.left = -8; c.right = 8; c.top = 3; c.bottom = -2; c.far = 20; l.shadow.bias = -.0004; l.shadow.normalBias = .015; S.add(l, l.target); return l;
}
const mat = (c: number, r: number, m = 0): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });
function box(w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material): THREE.Mesh { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.castShadow = b.receiveShadow = true; S.add(b); return b; }
/** a stand-in corridor: the interior team has the real one */
function corridor(): void {
  const t = new THREE.TextureLoader().load(base + 'noise.webp'); t.wrapS = t.wrapT = THREE.RepeatWrapping;
  const wall = mat(0x6c706e, .62), dark = mat(0x23262a, .5, .6), deck = mat(0x3a3d40, .55, .5), pipe = mat(0x8a8c88, .35, .8); deck.bumpMap = t; deck.bumpScale = .06;
  for (let i = 0; i < 9; i++) { const z = 3 - i * 1.5; box(3.0, .06, 1.46, 0, -.03, z, deck); box(3.0, .08, 1.46, 0, 2.62, z, wall); for (const s of [-1, 1]) { box(.08, 1.15, 1.42, s * 1.55, .75, z, wall); box(.08, .95, 1.42, s * 1.50, 1.95, z, wall); box(.22, 2.7, .10, s * 1.48, 1.3, z - .75, dark); } box(3, .2, .1, 0, 2.52, z - .75, dark); }
  for (const [x, y, r] of [[-1.38, 2.36, .045], [-1.26, 2.42, .03], [1.36, 2.38, .06], [1.42, .28, .05]] as const) { const p = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 14, 14), pipe); p.rotation.x = Math.PI / 2; p.position.set(x, y, -3.5); p.castShadow = p.receiveShadow = true; S.add(p); }
}
const NAMES = [['Okafor', '01'], ['Lindqvist', '02'], ['Reyes', '03'], ['Tanaka', '04']] as const, COL = Object.values(CREW_COLORS);
const crew = (i: number): Partial<Variant> => ({ ident: COL[i % 4]!, name: NAMES[i % 4]![0], number: NAMES[i % 4]![1], seed: 1.7 + i * 2.3, dirt: [.55, .9, .7, 1.15][i % 4]! });
const pick = (): Partial<Variant> => { const v = get('variant', 'team') as keyof typeof VARIANTS; return { ...crew(num('i', 0)), ...(['puppet', 'crew', 'rigger', 'lampless'].includes(v) ? { name: 'Halloran', number: '11' } : {}), ...VARIANTS[v], ...(q.has('weapon') ? { weapon: (get('weapon', '') || null) as Variant['weapon'] } : {}) }; };
const actors: Actor[] = [];
const kit = await ActorKit.suit(base, get('weapon', '') === 'cutter' ? ['pistol', 'cutter'] : ['pistol']);
const put = (v: Partial<Variant>, clip: string, t: number, x = 0, z = 0, yaw = 0): Actor => { const a = kit.spawn(v); a.object.position.set(x, 0, z); a.face(yaw); a.play(clip, { fade: 0 }); S.add(a.object); a.mixer.update(t); actors.push(a); return a; };
const look = (a: [number, number, number], b: [number, number, number], fov: number): void => { cam.fov = fov; cam.position.set(...a); cam.lookAt(...b); cam.updateProjectionMatrix(); cam.updateMatrixWorld(); };
const D = Math.PI / 180, a0 = (): string => (pick().dead ? 'dead_idle' : 'idle');

if (view === 'strip') {
  env('space'); S.background = new THREE.Color(0x15171a); sun(4.2); S.add(new THREE.HemisphereLight(0x8899aa, 0x222222, .9));
  const clips = get('clip', 'walk').split(','), n = num('n', 8), sp = num('sp', 1.25), yaw = num('yaw', 90) * D, rows = clips.length, H = num('rh', 2.2); let first = true;
  R.autoClear = false; R.setScissorTest(true); const h = innerHeight / rows;
  const floor = box(n * sp + 4, .02, 6, 0, -.012, 0, mat(0x2c2e31, .9));
  const A = Array.from({ length: n }, () => put(pick(), clips[0]!, 0)); void floor;
  clips.forEach((c, r) => {
    const dur = kit.clips.get(c)!.duration, m = kit.meta[c]!, t0 = num('t0', 0), t1 = num('t1', dur);
    A.forEach((a, i) => { const t = t0 + (t1 - t0) * (m.loop && t1 === dur ? i / n : Math.min(.9999, i / (n - 1))); a.play(c, { fade: 0, loop: true }); a.mixer.setTime(0); a.play(c, { fade: 0, loop: true }).time = t; a.mixer.update(0); a.object.position.set((i - (n - 1) / 2) * sp, 0, 0); a.face(yaw); });
    const w = n * sp + .2, o = new THREE.OrthographicCamera(-w / 2, w / 2, w / innerWidth * h / 2, -w / innerWidth * h / 2, .1, 50); const cy = Math.min(H / 2, w / innerWidth * h / 2 - .15); o.position.set(0, cy + num('up', .8), 10); o.lookAt(0, cy, 0);
    R.setViewport(0, innerHeight - (r + 1) * h, innerWidth, h); R.setScissor(0, innerHeight - (r + 1) * h, innerWidth, h); if (first) { R.clear(); first = false; } R.clear(); R.render(S, o);
  });
} else if (view === 'slide') {
  // walks each gait and reports how far a locked boot drifts over the floor while it is locked
  const out: Record<string, unknown> = {}, v = new THREE.Vector3();
  for (const c of ['walk', 'run', 'walk_alert', 'dead_walk']) {
    const a = kit.spawn(pick()); S.add(a.object); void a.walkTo(new THREE.Vector3(0, 0, 40), { clip: c }); const feet = ['footL', 'footR'], y0 = feet.map(() => 9), at = feet.map(() => new THREE.Vector3()), held = feet.map(() => 0); let worst = 0, sum = 0, n = 0; const seen: number[] = []; let locked = 9;
    for (let i = 0; i < 480; i++) { a.update(1 / 60); a.object.updateMatrixWorld(true); if (i < 40) continue; let k = 0; feet.forEach((f, j) => { a.bones[f]!.getWorldPosition(v); y0[j] = Math.min(y0[j]!, v.y); if (v.y < y0[j]! + .003) { k++; if (held[j]) { const d = Math.hypot(v.x - at[j]!.x, v.z - at[j]!.z); worst = Math.max(worst, d); sum += d; n++; } held[j] = 1; at[j]!.copy(v); } else held[j] = 0; }); locked = Math.min(locked, k); seen.push(k); }
    out[c] = { stride: kit.meta[c]!.stride, seconds: kit.clips.get(c)!.duration, metres: +a.object.position.z.toFixed(2), worst_mm_per_frame: +(worst * 1000).toFixed(2), mean_mm: +(sum / n * 1000).toFixed(2), least_locked: locked };
    a.dispose();
  }
  console.error(JSON.stringify(out));
} else {
  if (view === 'turn') {
    env('space'); S.background = new THREE.Color(0x020203); sun(6.2); box(14, .1, 14, 0, -.05, 0, mat(0x4a4b4c, .92));
    const n = num('n', 4), c = get('clip', 'idle'); for (let i = 0; i < n; i++) put(pick(), c, num('t', .4), (i - (n - 1) / 2) * num('sp', 1.15), 0, (num('yaw', 20) + i * num('step', 90)) * D); look([0, num('cy', 1.35), num('cz', 7.6)], [0, num('ly', .95), 0], num('fov', 22));
  } else if (view === 'variants') {
    env('space'); S.background = new THREE.Color(0x020203); sun(6.2); box(16, .1, 14, 0, -.05, 0, mat(0x3c3d3e, .92));
    const L: [keyof typeof VARIANTS, string, number][] = [['clean', 'idle', .5], ['dirty', 'idle_alert', 1.2], ['frosted', 'idle', 2.8], ['burned', 'hit', .9], ['puppet', 'puppet_idle', 5.5]];
    L.forEach(([k, c, t], i) => put({ ...crew(i), ...VARIANTS[k], ...(q.has('weapon') ? { weapon: null } : {}) }, c, t, (i - 2) * 1.2, 0, (14 - i * 7) * D)); look([0, 1.35, 7.4], [0, .95, 0], 25);
  } else if (view === 'looks' || view === 'small') {
    const small = view === 'small'; env(small ? 'dark' : 'space'); S.background = new THREE.Color(small ? 0x050607 : 0x020203); if (small) { S.environmentIntensity = .8; S.add(new THREE.HemisphereLight(0xc8cdd0, 0x5a5650, 1.1)); } sun(small ? 2.2 : 6.2, small ? [-2.5, 6, 4] : undefined); box(24, .1, 14, 0, -.05, 0, mat(0x3c3d3e, .92));
    const L: [keyof typeof VARIANTS, string, number, string][] = [['team', 'idle', .5, 'Okafor'], ['survivor', 'idle', 2.8, 'Reyes'], ['crew', 'dead_idle', 1.2, 'Halloran'], ['rigger', 'dead_idle', 1.2, 'Moss'], ['lampless', 'dead_idle', 1.2, 'Vance'], ['crew', 'dead_walk', .7, 'Ito']];
    L.forEach(([k, c, t, n], i) => { const a = put({ ...VARIANTS[k], seed: 1.7 + i * 2.3, name: n, number: String(11 + i) }, c, t, (i - 2.5) * num('sp', 1.25), 0, (num('yaw', 12) - i * num('step', 5)) * D); if (q.has('lamp')) { a.setLamp(true); if (a.lamp) a.lamp.visible = false; } });
    if (small) look([0, 9, 12], [0, .9, 0], num('fov', 15)); else look([0, 1.45, num('cz', 7.6)], [0, .95, 0], num('fov', 27));
  } else if (view === 'play') {
    // one clip through the real update(), so with aiming, the grip opening and the drifting gun
    env('space'); S.background = new THREE.Color(0x15171a); sun(4.6); S.add(new THREE.HemisphereLight(0x8899aa, 0x222222, .7)); box(24, .1, 14, 0, -.05, 0, mat(0x2c2e31, .9)); const n = num('n', 6), c = get('clip', 'fall'), d = kit.clips.get(c)!.duration;
    for (let i = 0; i < n; i++) { const a = put(pick(), q.has('from') ? get('from', '') : a0(), 0, (i - (n - 1) / 2) * num('sp', 1.5), 0, num('yaw', 60) * D); a.object.updateMatrixWorld(true); a.update(.02); if (q.has('to')) a.lookAt(new THREE.Vector3(a.object.position.x, 1.6, 6)); a.play(c, { fade: .15, loop: false }); for (let t = 0, e = d * num('len', 1) * i / (n - 1); t < e; t += 1 / 60) a.update(1 / 60); }
    look([0, 1.5, 11], [0, 1.0, 0], num('fov', 20));
  } else if (view === 'duo') {
    // one takes from the other, an arm apart: ?a=take&b=taken_from&u= part of the clip
    env('space'); S.background = new THREE.Color(0x0c0d0f); sun(4.6); S.add(new THREE.HemisphereLight(0x8899aa, 0x222222, .5)); box(24, .1, 14, 0, -.05, 0, mat(0x2c2e31, .9)); const U = get('u', '.3,.42,.5,.62,.8').split(',').map(Number);
    U.forEach((u, i) => { const x = (i - (U.length - 1) / 2) * 1.9, d = kit.clips.get('take')!.duration, e = kit.clips.get('taken_from')!.duration; put({ ...VARIANTS.crew, seed: 3, name: 'Halloran' }, 'take', u * d, x - .51, 0, 90 * D); put({ ...VARIANTS.team, seed: 1, name: 'Okafor' }, u < .42 ? 'idle' : 'taken_from', Math.max(0, Math.min(.999, (u - .42) / .5)) * e, x + .51, 0, -90 * D); }); look([0, 1.5, 9], [0, 1.0, 0], num('fov', 24));
  } else if (view === 'visor') {
    env(q.has('dark') ? 'dark' : 'space'); S.background = new THREE.Color(0x020203); const a = put(pick(), get('clip', 'idle'), num('t', .4), 0, 0, num('yaw', 24) * D);
    if (q.has('dark')) { S.environmentIntensity = .5; const l = new THREE.SpotLight(0xffeedd, 60, 12, .5, .6, 2); l.position.set(1.4, 1.5, 2.4); l.target.position.set(0, 1.6, 0); l.castShadow = true; l.shadow.bias = -.0006; S.add(l, l.target); } else sun(6.2);
    if (q.has('lamp')) a.setLamp(true); look([0, 1.72, num('cz', 2.3)], [0, num('ly', 1.58), 0], num('fov', 24));
  } else if (view === 'crew') {
    env('dark'); S.environmentIntensity = num('ei', .5); S.background = new THREE.Color(0); corridor(); R.toneMappingExposure = num('exp', 1.5); S.add(new THREE.HemisphereLight(0xb9b2a2, 0x6b675f, .16));   // what the lit panels give back
    const P: [number, number, number, string, number, number][] = [[-.78, 1.55, 58, 'idle_alert', 1.6, 10], [.74, .75, -62, 'walk_alert', .75, -8], [-.42, -1.5, 14, 'walk_alert', .2, 0], [.80, -2.7, -12, 'crouch_idle', .4, 0]];
    P.forEach(([x, z, y, c, t], i) => { const a = put(crew(i), c, t, x, z, y * D); a.setLamp(true, i < 3 ? 1024 : 0); }); look([.12, 1.35, 5.0], [.0, 1.12, -1], num('fov', 40));
  } else if (view === 'edge') {
    env('dark'); S.environmentIntensity = .22; S.background = new THREE.Color(0); corridor(); R.toneMappingExposure = num('exp', 1.4);
    const e = put({ ...pick(), ...VARIANTS.puppet, name: 'Halloran', number: '11' }, get('clip', 'puppet_idle'), num('t', 6), num('x', .25), num('z', -2.7), num('yaw', -8) * D); void e;
    const l = new THREE.SpotLight(0xffe9cf, num('lp', 44), 14, .30, .8, 2); l.position.set(-1.25, 1.75, .9); l.target.position.set(num('lx', -.10), num('lh', 1.02), -2.6); l.castShadow = true; l.shadow.mapSize.set(1024, 1024); l.shadow.bias = -.0006; S.add(l, l.target); look([-.3, 1.62, 1.9], [.12, 1.22, -2.7], num('fov', 30));
  } else {
    env('space'); S.background = new THREE.Color(0x050506); sun(5.5); box(40, .1, 40, 0, -.05, 0, mat(0x4a4b4c, .92)); const a = put(pick(), get('clip', 'idle'), 0); look([2.2, 1.7, 4.2], [0, 1, 0], 35);
    const c = new OrbitControls(cam, R.domElement); c.target.set(0, 1, 0); const h = document.getElementById('h')!, s = document.createElement('select'); for (const k of kit.clips.keys()) s.add(new Option(k)); s.onchange = () => a.play(s.value, { then: a.variant.dead ? 'dead_idle' : 'idle' }); h.append(s); const b = document.createElement('button'); b.textContent = 'walk a square'; b.onclick = () => { a.object.position.set(0, 0, 0); void a.walkTo([[0, 2], [2, 2], [2, 0], [0, 0]].map(([x, z]) => new THREE.Vector3(x, 0, z))); }; h.append(b); const l = document.createElement('button'); l.textContent = 'lamp'; l.onclick = () => a.setLamp(!a.lamp, 1024); h.append(l);
    const k = new THREE.Clock(); R.setAnimationLoop(() => { a.update(Math.min(.05, k.getDelta()), cam); c.update(); R.render(S, cam); });
  }
  for (const a of actors) a.update(0, cam);
  for (const a of actors) if (q.has('far')) a.setDetail('far'); else a.setDetail('near');
  R.render(S, cam);
}
await new Promise((r) => setTimeout(r, 60)); if (view !== 'strip' && view !== 'live' && view !== 'slide') R.render(S, cam);
window.__info = { calls: R.info.render.calls, tris: R.info.render.triangles }; window.__ready = true;
