import '@fontsource/b612-mono/400.css';
import { createFeed } from '../src/feed';
import { sim } from '../src/sim';
import type { BodyState, Machine, Model, Node, Path, World } from '../src/sim/types';
// ?look=tanker&zone=lowMoon&state={"tumble":0.6}  ?scene=boot  &small  &q=high      window.feed, .world, .go(seconds)
const P = new URLSearchParams(location.search), box = document.getElementById('box')!, canvas = document.getElementById('c') as HTMLCanvasElement; if (P.has('small')) box.className = 's';
const MODELS: Model[] = ['gateway-sat', 'relay-sat', 'weather-sat', 'hauler', 'tanker', 'longhaul', 'tug', 'shuttle', 'station', 'depot', 'dish'];
const orbit = (round: 'earth' | 'moon', r: number): Path => ({ t: 'orbit', round, r, period: 900, at: 1 }), ZONES: Record<string, Path> = { lowMoon: orbit('moon', 70), highMoon: orbit('moon', 155), lowEarth: orbit('earth', 112), highEarth: orbit('earth', 195), between: { t: 'point', p: [520, 200] }, ground: { t: 'ground', body: 'moon', at: 1 } };
const nodes: Node[] = [], machines: Machine[] = [];
for (const model of MODELS) for (const z of Object.keys(ZONES)) for (const s of ['', 'b', 'c', 'd']) {
  const id = `${model}.${z}${s}`; nodes.push({ id, kind: 'ship', name: model.toUpperCase(), path: model === 'dish' ? ZONES.ground! : ZONES[z]!, known: true });
  machines.push({ id, node: id, name: id, body: { model, lights: true, panels: 'open', tumble: 0, bay: 'shut', engine: 0, dish: false, damage: 0, cargo: 4, dockedTo: null, beside: null } } as unknown as Machine);
}
// the game's own machines are here too, under their own ids: ?look=test3
const game = sim.create(1, 'dev'), real = game.machines.map((m) => m.id); nodes.push(...game.nodes); machines.push(...game.machines);
const world = { ...game, now: 0, nodes, machines, link: null, gateway: { ...game.gateway, upgrades: P.has('up') ? ['dish 2', 'bank 1', 'cpu 2'] : [], radar: P.has('up'), propellant: P.has('up') ? 2 : 0, blocks: 20, cpu: 1, dish: 1, memory: [] } } as unknown as World;
const feed = createFeed(canvas); feed.quality((P.get('q') as 'high' | null) ?? 'medium');
let at = !P.has('look') ? 'gateway' : real.includes(P.get('look')!) ? P.get('look')! : `${P.get('look') ?? 'gateway-sat'}.${P.get('zone') ?? 'lowMoon'}`; const body = (): BodyState => (machines.find((m) => m.id === at) ?? machines[0]!).body, see = (): void => feed.look(at === 'gateway' ? 'self' : at);
Object.assign(body(), JSON.parse(P.get('state') ?? '{}'));
if (P.has('scene')) void feed.scene(P.get('scene') as 'boot', world).then(() => { Object.assign(window, { over: true }); }); see();
const bar = document.getElementById('b')!, B = (n: string, f: () => void): void => { const b = document.createElement('button'); b.textContent = n; b.onclick = f; bar.append(b); }, hr = (): void => { bar.append(document.createElement('hr')); };
const link = (up: number): void => { world.link = { route: ['g', 'a', 'b', 'c', at], up } as unknown as World['link']; };
let zone = P.get('zone') ?? 'lowMoon', model = P.get('look') ?? 'gateway-sat'; const go = (): void => { at = `${model}.${zone}`; see(); };
B('own', () => { at = 'gateway'; see(); }); for (const id of real) B(id, () => { at = id; see(); }); hr(); for (const m of MODELS) B(m, () => { model = m; go(); }); hr(); for (const z of Object.keys(ZONES)) for (const s of ['', 'b', 'c', 'd']) B(z + s, () => { zone = z + s; go(); }); hr();
B('lights', () => { body().lights = !body().lights; }); B('panels', () => { body().panels = body().panels === 'open' ? 'folded' : 'open'; }); B('tumble', () => { body().tumble = body().tumble ? 0 : 0.8; }); B('bay', () => { body().bay = body().bay === 'open' ? 'shut' : 'open'; }); B('engine', () => { body().engine = body().engine ? 0 : 1; }); B('dish', () => { body().dish = !body().dish; }); B('damage', () => { body().damage = body().damage ? 0 : 0.8; }); B('heading', () => { if (body().heading === undefined) body().heading = 118.4; else delete body().heading; }); B('dark', () => { body().dark = body().dark ? 0 : 1; }); B('lost', () => { if (body().lost) delete body().lost; else body().lost = 'moon'; }); B('beside', () => { body().beside = body().beside ? null : 'tug.lowMoon'; }); B('docked', () => { body().dockedTo = body().dockedTo ? null : 'station.lowMoon'; }); hr();
B('dial', () => { let n = 0; const f = (): void => { link(n); if (n) feed.event({ t: 'hop', n, of: 4 }, world); if (n === 4) { body().dish = true; feed.event({ t: 'connected', machine: at }, world); } else setTimeout(f, 900); n++; }; f(); });
B('noticed', () => feed.event({ t: 'noticed', at: 0.5 }, world)); B('link lost', () => { feed.event({ t: 'link-lost', why: 'shadow', at }, world); world.link = null; }); B('hang up', () => { world.link = null; feed.event({ t: 'hung-up', left: 2, lineLeft: false }, world); }); hr();
for (const s of ['boot', 'odessa-burn', 'odessa-lost', 'arrived', 'moved', 'send', 'erase', 'leave'] as const) B(s, () => void feed.scene(s, world)); hr(); B('small / large', () => box.classList.toggle('s')); for (const x of ['low', 'medium', 'high'] as const) B(x, () => feed.quality(x));
let last = performance.now(), hold = P.has('hold'); const cap = document.getElementById('cap')!;
const frame = (now: number): void => { const dt = Math.min(0.1, (now - last) / 1000); last = now; if (!hold) { world.now += dt; feed.update(dt, world); } cap.textContent = `${feed.caption().join('\n')}\n${feed.drawn}`; requestAnimationFrame(frame); }; requestAnimationFrame(frame);
/** For pictures: steps by hand, so that a slow machine sees the same thing. */
Object.assign(window, { feed, world, body, link, at: () => at, show(id: string, state: Partial<BodyState> = {}) { hold = false; world.link = null; at = id; Object.assign(body(), state); see(); }, go(s: number, step = 0.1) { hold = true; for (let i = 0; i < s / step; i++) { const last = i >= s / step - 2; canvas.style.visibility = last ? '' : 'hidden'; world.now += step; feed.update(step, world); } } });
