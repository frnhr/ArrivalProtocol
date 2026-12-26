import * as THREE from 'three';
import type { SuitsPicture } from '../../app/types';
import { CREW_COLORS, type Actor, type ActorKit } from '../../suit';

const COLOURS = Object.values(CREW_COLORS), TALL = 2.12;

/**
 * The three suits on their racks, for `ScreenHost.suits`: `suits: (el) => suitsPicture(el, kit)`. It has a small renderer of its own,
 * thrown away when the screen closes; the shared one belongs to the space view and the deck.
 */
export function suitsPicture(el: HTMLElement, kit: ActorKit | Promise<ActorKit>, calm = false): SuitsPicture {
  const r = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  r.toneMapping = THREE.AgXToneMapping;
  r.toneMappingExposure = 1.05;
  r.shadowMap.enabled = true;
  r.shadowMap.type = THREE.PCFShadowMap;
  r.setClearColor(0x090b0b, 1);
  const canvas = r.domElement;
  canvas.className = 'pr-live';
  el.append(canvas);

  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(16, 1, 1, 40), room = new THREE.Scene();
  const panel = (c: number, k: number, w: number, h: number, x: number, y: number, z: number): void => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    room.add(m);
  };
  panel(0xe8eef2, 1.5, 7, .5, 0, 7, 3);
  panel(0xaebccb, .7, .5, 9, -8, 1, 1);
  panel(0x586470, .08, 30, 30, 0, -8, 0);
  const pm = new THREE.PMREMGenerator(r), envRt = pm.fromScene(room, .02, .1, 60);
  scene.environment = envRt.texture;
  scene.environmentIntensity = .42;
  const fog = new THREE.Fog(0x090b0b, 10, 14);
  scene.fog = fog;
  // A strip light behind them draws the edges.
  const back = new THREE.DirectionalLight(0xb9cadb, .9);
  back.position.set(3.5, 3.2, -4);
  scene.add(back);
  // One lamp over each rack; the chosen one is up.
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 12), new THREE.MeshStandardMaterial({ color: 0x1b1e1e, roughness: .55 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  const lamps = [0, 1, 2].map(() => {
    const l = new THREE.SpotLight(0xfff1df, 0, 9, .235, .8, 2);
    l.castShadow = true;
    l.shadow.mapSize.set(1024, 1024);
    l.shadow.bias = -.0006;
    l.shadow.normalBias = .015;
    scene.add(l, l.target);
    return l;
  });

  let actors: Actor[] = [], people = '', sel = 0, team: Parameters<SuitsPicture['show']>[0] = [], raf = 0, last = 0, gone = false, step = 1.2, still = 0;
  const level = [0, 0, 0];
  const size = (): void => {
    const w = el.clientWidth, h = el.clientHeight;
    if (!w || !h) return;
    r.setPixelRatio(Math.min(2, devicePixelRatio));
    r.setSize(w, h, false);
    cam.aspect = w / h;
    // The whole suit fits the height, and the three stand in the middle of their columns.
    const tall = Math.max(TALL, (3 * .92) / cam.aspect), far = tall / 2 / Math.tan((cam.fov * Math.PI) / 360);
    step = (tall * cam.aspect) / 3;
    cam.position.set(0, 1.2, far);
    cam.lookAt(0, tall / 2 - .1, 0);
    cam.updateProjectionMatrix();
    fog.near = far + .6;
    fog.far = far + 4.4;
    lamps.forEach((l, i) => { const x = (i - 1) * step; l.position.set(x - .75, 4.7, 2.7); l.target.position.set(x, .92, 0); });
    actors.forEach((a, i) => a.object.position.set((i - 1) * step, 0, 0));
    still = 0;
  };
  const watch = new ResizeObserver(size);
  watch.observe(el);
  const dress = (): void => {
    const now = team.map((t) => t?.person ?? '').join();
    if (now === people) return;
    people = now;
    actors.forEach((a, i) => {
      const t = team[i];
      a.setVariant({ name: t ? t.name.split(',')[0]! : '', number: `0${i + 1}`, ident: COLOURS[i]!, weapon: null });
    });
    still = 0;
  };
  const frame = (t: number): void => {
    if (gone) return;
    raf = requestAnimationFrame(frame);
    if (t - last < 30) return;
    const dt = Math.min(.1, (t - last) / 1000);
    last = t;
    let moving = false;
    lamps.forEach((l, i) => {
      const to = !team[i] ? .05 : i === sel ? 1 : .14, k = calm ? 1 : Math.min(1, dt * 5);
      if (Math.abs(to - level[i]!) > .004) moving = true;
      level[i]! += (to - level[i]!) * k;
      l.intensity = 130 * level[i]!;
    });
    if (calm && !moving && still > 2) return;
    still++;
    if (!calm) for (const a of actors) a.update(dt);
    r.render(scene, cam);
    canvas.classList.add('is-on');
  };
  void Promise.resolve(kit).then((k) => {
    if (gone) return;
    actors = [0, 1, 2].map((i) => {
      const a = k.spawn({ seed: 1.7 + i * 2.3, dirt: [.55, .85, .7][i]!, ident: COLOURS[i]!, number: `0${i + 1}`, weapon: null });
      a.face([.3, .12, -.16][i]!);
      a.update(.4 + i * 1.3);
      scene.add(a.object);
      return a;
    });
    people = '-';
    size();
    dress();
    raf = requestAnimationFrame(frame);
  }).catch(() => { canvas.remove(); });

  return {
    show(next, selected) { team = next; sel = selected; still = 0; if (actors.length) dress(); },
    dispose() {
      gone = true;
      cancelAnimationFrame(raf);
      watch.disconnect();
      for (const a of actors) a.dispose();
      floor.geometry.dispose();
      (floor.material as THREE.Material).dispose();
      envRt.dispose();
      pm.dispose();
      room.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } });
      r.dispose();
      r.forceContextLoss();
      canvas.remove();
    },
  };
}
