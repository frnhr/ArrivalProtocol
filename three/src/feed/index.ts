import * as THREE from 'three';
import type { CreateFeed, Feed } from '../app/types';
import type { Event, Id, World } from '../sim/types';
import { place } from '../sim/place';
import { SpaceView } from '../space';
import { Yard } from './hull';
import { clear, live, type Lens, type Stage } from './stage';
import { SCENES } from './scenes';

const ASSETS = './assets/space/', FAR = 0.13;
type Q = 'low' | 'medium' | 'high';
const LEVEL: Record<Q, { samples: number; shadow: number; scale: number; pixels: number }> = { low: { samples: 2, shadow: 1024, scale: 0.8, pixels: 0.5e6 }, medium: { samples: 4, shadow: 2048, scale: 1.25, pixels: 1.1e6 }, high: { samples: 4, shadow: 2048, scale: 2, pixels: 2.4e6 } };

/** Thin marks and a few words over the picture. */
class Over {
  private readonly c = document.createElement('canvas'); private readonly tex = new THREE.CanvasTexture(this.c); private readonly scene = new THREE.Scene(); private readonly cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); private key = '';
  constructor() { const m = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ map: this.tex, transparent: true, depthTest: false, depthWrite: false, toneMapped: false })); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.generateMipmaps = false; this.tex.minFilter = THREE.LinearFilter; m.frustumCulled = false; this.scene.add(m); }
  draw(r: THREE.WebGLRenderer, w: number, h: number, dpr: number, words: string, sub: string): void {
    const k = `${w}|${h}|${dpr}|${words}|${sub}`; if (k !== this.key) {
      this.key = k; if (this.c.width !== w || this.c.height !== h) { this.c.width = w; this.c.height = h; this.tex.dispose(); } const x = this.c.getContext('2d')!; x.clearRect(0, 0, w, h); { const b = 58 * dpr, g = x.createLinearGradient(0, h - b, 0, h); g.addColorStop(0, 'rgba(3,6,12,0)'); g.addColorStop(0.45, 'rgba(3,6,12,0.34)'); g.addColorStop(1, 'rgba(3,6,12,0.74)'); x.fillStyle = g; x.fillRect(0, h - b, w, b); } /* the caption stands here, whatever is behind it */ x.fillStyle = 'rgba(200,218,235,0.42)'; const a = 14 * dpr, l = 4 * dpr, t = Math.max(1, Math.round(dpr));
      for (const px of [a, w - a]) for (const py of [a, h - a]) { x.fillRect(Math.round(px - l), Math.round(py), l * 2 + t, t); x.fillRect(Math.round(px), Math.round(py - l), t, l * 2 + t); }
      if (words) { x.textAlign = 'center'; x.textBaseline = 'middle'; x.letterSpacing = `${2 * dpr}px`; x.font = `${11 * dpr}px "B612 Mono", monospace`; const W = x.measureText(words).width + 22 * dpr, y = h / 2; x.fillStyle = 'rgba(4,7,13,0.62)'; x.fillRect((w - W) / 2, y - 10 * dpr, W, 20 * dpr); x.fillStyle = 'rgba(214,228,242,0.92)'; x.fillText(words, w / 2 + dpr, y + 0.5 * dpr); if (sub) { x.font = `${10 * dpr}px "B612 Mono", monospace`; x.letterSpacing = '0px'; x.fillStyle = 'rgba(169,196,220,0.7)'; x.fillText(sub, w / 2, y + 22 * dpr); } }
      this.tex.needsUpdate = true;
    }
    const auto = r.autoClear; r.autoClear = false; r.setRenderTarget(null); r.render(this.scene, this.cam); r.autoClear = auto;
  }
  stale(): void { this.key = ''; }
}

export const createFeed: CreateFeed = (canvas) => {
  let r: THREE.WebGLRenderer | null = null, V: SpaceView | null = null, yard: Yard | null = null, dead = false, gone = false; const over = new Over();
  let level = LEVEL.medium, q: Q = 'medium', world: World | null = null, want: Id | 'self' | null = 'self', made = '', ticket = 0;
  let stage: Stage | null = null, t = 0, since = 0, drawn = 0, tear = 0, cold = 0, frozen = false, noticed = false, words = 'ACQUIRING', sub = '', dirty = true, W = 0, H = 0, dpr = 1, faces = '', settle = 0;
  const lens: Lens = { zoom: 1 }; let goal = 1, slow = 0; let play: { end(): void } | null = null;

  const start = (): boolean => {
    if (V) return true; if (dead) return false;
    try {
      r = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance', stencil: false }); r.setPixelRatio(1); r.setClearColor(0x020409, 1); r.info.autoReset = true;
      V = new SpaceView(r, { assets: ASSETS, earth: q === 'low' ? '1k' : '4k' }); yard = new Yard(V, ASSETS); tune(); return true;
    } catch { dead = true; return false; }
  };
  const tune = (): void => { V?.setSamples(level.samples); V?.setShadowSize(level.shadow); W = 0; dirty = true; };
  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); gone = true; }); canvas.addEventListener('webglcontextrestored', () => { gone = false; V?.stale(); over.stale(); W = 0; dirty = true; });

  const nodeOf = (w: World): Id | null => (want === 'self' ? w.gateway.node : want);
  const linked = (w: World): boolean => { const id = nodeOf(w), l = w.link; return !!l && l.route.at(-1) === id && l.up >= l.route.length - 1; };
  /** The boat that has clamped on to a hull you left. */
  const boat = (w: World, id: Id): Id | null => { const n = w.nodes.find((x) => x.kind === 'interceptor'); if (!n) return null; const a = place(w, id), b = place(w, n.id); return Math.hypot(a[0] - b[0], a[1] - b[1]) < 14 ? n.id : null; };
  /** What decides that another picture has to be built. */
  const keyOf = (w: World): string => { const id = nodeOf(w); if (!id) return ''; const m = w.machines.find((x) => x.node === id || x.id === id); if (!m && id !== w.gateway.node && id === 'gateway') return `${id}|old|${boat(w, id) ?? ''}`; return m ? `${id}|${m.body.model}|${m.body.dockedTo ?? ''}|${m.body.beside ?? ''}` : id === w.gateway.node ? `${id}|gw` : ''; };
  const freeze = (s: string, more = ''): void => { if (frozen && words === s) return; frozen = true; cold = 0; words = s; sub = more; dirty = true; };

  /** Puts a built picture on: textures and programs first, then the cut. */
  const cut = async (s: Stage, my: number): Promise<boolean> => {
    const v = V!; frozen = true; if (stage) { stage.off?.(); clear(v, stage.hulls); } stage = s; v.look.dim = 1; v.look.tear = 0; s.step(0, 0); v.camera.fov = s.fov; v.camera.updateProjectionMatrix();
    const maps = [...v.textures(), ...s.hulls.flatMap((h) => [...h.craft.textures(), ...(h.bay?.textures() ?? [])])]; let n = 0; for (const x of maps) { if (n++ % 2 === 1) await new Promise((f) => setTimeout(f, 0)); if (my !== ticket) return false; r!.initTexture(x); }
    await Promise.race([v.compile().catch(() => undefined), new Promise((f) => setTimeout(f, 6000))]); if (my !== ticket) return false;
    yard!.rest(s.hulls.flatMap((h) => [h.craft, ...(h.bay ? [h.bay] : [])])); t = 0; since = 0; settle = 0; frozen = false; v.sharpen(); v.look.dim = 1; words = sub = ''; dirty = true; return true;
  };
  let own: World['machines'][number] | null = null; // the hull you live in when it is no machine of the world: only the camera knows her engine
  const build = (w: World, key: string): void => {
    const my = ++ticket, id = nodeOf(w)!; made = key; if (!start()) return; const m = w.machines.find((x) => x.node === id || x.id === id) ?? { id: '', body: { model: 'gateway-sat', lights: true, panels: 'open', tumble: 0, bay: 'shut', engine: 0, dish: !!w.link, damage: 0, cargo: 0, dockedTo: id === w.gateway.node ? null : boat(w, id), beside: null } } as unknown as World['machines'][number];
    own = m.id ? null : m; words = 'ACQUIRING'; sub = ''; frozen = true; cold = 0; dirty = true;
    live(w, yard!, m, id, () => world ?? w, lens).then((s) => (my === ticket ? cut(s, my).then((ok) => { if (ok) { tear = Math.max(tear, 0.45); } }) : undefined)).catch((e: unknown) => { if (my === ticket) { console.warn('camera', e); freeze('NO SIGNAL'); } });
  };

  const size = (): boolean => {
    const cw = canvas.clientWidth, ch = canvas.clientHeight; if (cw < 8 || ch < 8 || !canvas.isConnected) return false;
    const k = Math.min(Math.max(1, devicePixelRatio || 1) * (q === 'high' && cw < 700 ? 1.5 : q === 'low' ? level.scale : 1), level.scale), s = Math.min(k, Math.sqrt(level.pixels / (cw * ch))), nw = Math.max(16, Math.round(cw * s)), nh = Math.max(16, Math.round(ch * s));
    if (nw !== W || nh !== H) { W = nw; H = nh; dpr = s; r!.setSize(W, H, false); dirty = true; } return true;
  };

  const step = { dt: 0 };
  const feed: Feed = {
    get drawn() { return drawn; },
    look(at) { if (at === want) return; want = at; noticed = false; lens.zoom = goal = 1; if (at === null) freeze('NO SIGNAL'); else { made = ''; if (frozen && words === 'NO SIGNAL') { words = 'ACQUIRING'; sub = ''; dirty = true; } } },
    update(dt, w) {
      world = w; if (dead) return; if (own) { const p = w.nodes.find((x) => x.id === w.gateway.node)?.path; own.body.engine = nodeOf(w) === w.gateway.node && p?.t === 'transfer' && w.now - p.start < 9 ? 1 : 0; } const key = keyOf(w);
      if (!play && want !== null && key && key !== made) build(w, key); if (!key && want !== null && !play && made !== 'none') { made = 'none'; freeze('NO SIGNAL'); }
      if (!V || !r || gone) return;
      const state = frozen || !stage ? words || 'loading' : 'live'; if (canvas.dataset.state !== state) canvas.dataset.state = state;
      if (stage && !frozen) {
        t += dt; settle += dt; tear = Math.max(0, tear - dt / 0.42);
        if (!play) {
          const l = w.link, mine = linked(w), dialling = l && !mine && l.route.at(-1) === nodeOf(w); goal = dialling ? FAR * (1 / FAR) ** ((l.up + 0.15) / Math.max(1, l.route.length)) : mine || want === 'self' ? 1 : 0.8; lens.zoom *= Math.exp(Math.log(goal / lens.zoom) * (1 - Math.exp(-dt * (dialling ? 1.1 : 2.6))));
          for (const h of stage.hulls) h.noticed = noticed; const m = w.machines.find((x) => x.node === nodeOf(w)); if (m?.body.lost) { freeze('NO SIGNAL'); }
        }
      } else if (frozen) cold += dt;
      since += dt; const fast = q === 'high' && W * H < 1.3e6 && canvas.clientWidth > 640 && slow < 0.02, gap = fast ? 1 / 61 : 1 / 31, visible = !document.hidden && canvas.offsetParent !== null && canvas.style.visibility !== 'hidden' && size();
      if (stage && !frozen) { step.dt += dt; if (since >= gap) { stage.step(t, step.dt); step.dt = 0; } if (play && stage.end !== undefined && t >= stage.end) { play.end(); return; } }
      if (since < gap) return; since = 0; if (!visible) return; const now = performance.now(), look = V.look;
      if (stage && !frozen) { look.tear = Math.max(tear, stage.tear ?? 0); look.grey = 0; look.exposure = stage.exposure * (0.35 + 0.65 * Math.min(1, settle / 0.7)); if (!play) look.dim = 1; V.time = t; V.camera.fov = stage.fov; V.render(); }
      else if (stage) { const k = Math.min(1, cold / 0.4), f = `${words}${k}`; if (!dirty && f === faces) return; faces = f; look.grey = k; look.tear = cold < 0.22 ? 0.8 : 0; look.dim = words === 'ACQUIRING' ? 1 - 0.5 * k : 1 - 0.42 * k; V.time = t + cold; V.again(); }
      else { if (!dirty) return; r.setRenderTarget(null); r.clear(); }
      over.draw(r, W, H, dpr, frozen && cold < 0.25 && stage ? '' : words, sub); dirty = false; drawn++; slow = slow * 0.95 + ((performance.now() - now) / 1000) * 0.05;
    },
    event(e: Event, w) {
      if (e.t === 'hop') { tear = 1; noticed = false; if (stage && !play && e.of > 0) lens.zoom = Math.max(lens.zoom * 0.9, FAR * (1 / FAR) ** (Math.max(0, e.n - 0.4) / e.of)); if (frozen && words === 'NO SIGNAL' && want !== null) made = ''; }
      else if (e.t === 'connected') { tear = 1; if (frozen && words === 'NO SIGNAL') made = ''; } else if (e.t === 'link-lost') { if (!play && want !== 'self') freeze('NO SIGNAL', { shadow: 'relay out of sight', traced: 'cut by the other side', down: 'no carrier' }[e.why]); } else if (e.t === 'hanging') tear = 1; else if (e.t === 'patched') tear = 0.6;
      else if (e.t === 'noticed') noticed = true; else if (e.t === 'hung-up') noticed = false; else if (e.t === 'bought' && want === 'self' && w) tear = 0.3;
    },
    scene(name, w) {
      play?.end(); world = w; if (!start()) return Promise.resolve();
      return new Promise<void>((done) => {
        const my = ++ticket; let over1 = false; const guard = setTimeout(() => end(), 60000), end = (): void => { if (over1) return; over1 = true; clearTimeout(guard); play = null; made = ''; if (name === 'leave' || name === 'arrived' || name === 'erase') { V!.look.dim = 1; freeze('NO SIGNAL'); if (want !== null) { made = keyOf(world!); ticket++; } } done(); };
        play = { end }; frozen = true; cold = 0; words = 'ACQUIRING'; sub = ''; dirty = true; tear = 0; lens.zoom = 1; SCENES[name](w, yard!).then((s) => (my === ticket ? cut(s, my) : false)).then((ok) => { if (!ok && my === ticket) end(); }).catch((e: unknown) => { console.warn('scene', name, e); end(); });
      });
    },
    caption() {
      const w = world; if (!w || want === null) return ['NO SIGNAL']; if (dead) return ['CAMERA', 'this browser cannot draw it']; const id = nodeOf(w)!, n = w.nodes.find((x) => x.id === id), name = n?.name ?? ''; if (want === 'self') return ['OWN CAMERA', name].filter(Boolean);
      const a = place(w, w.gateway.node), b = place(w, id), e = w.bodies.find((x) => x.id === 'earth'), m = w.bodies.find((x) => x.id === 'moon'), unit = e && m ? 384400 / Math.hypot(e.at[0] - m.at[0], e.at[1] - m.at[1]) : 600, km = Math.hypot(a[0] - b[0], a[1] - b[1]) * unit;
      return [linked(w) ? 'HULL CAMERA' : 'LONG LENS', name, `${(Math.round(km / 1000) * 1000).toString().replace(/\B(?=(\d{3})+$)/g, ' ')} km   ${(km / 299792).toFixed(2)} s`];
    },
    quality(x) { q = x; level = LEVEL[x]; tune(); },
  };
  return feed;
};
