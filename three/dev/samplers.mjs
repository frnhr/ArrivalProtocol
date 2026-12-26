// Counts the textures each shader of the running game reads: many real browsers allow 16 per fragment shader.
// node three/dev/samplers.mjs <game url with ?dev> <world made by saves.ts> [low|medium|high] [part, e.g. 0/3]: points the camera at one of every model there is, then plays the scenes.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const { chromium } = createRequire('/opt/')('playwright');
const [url, world, quality = 'medium', part = '0/1'] = process.argv.slice(2), [k, of] = part.split('/').map(Number);
const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 900, height: 600 } }), errors = [];
p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text()); });
await p.addInitScript(([w, q]) => {
  localStorage.setItem('arrival-three', w); localStorage.setItem('arrival-three-settings', JSON.stringify({ quality: q }));
  const seen = window.__programs = new Map(), P = WebGL2RenderingContext.prototype, use = P.useProgram, get = P.getParameter, kinds = [35678, 35679, 35680, 35682, 36289, 36298, 36299, 36306, 36300, 36303, 36308];
  P.useProgram = function (g) {
    if (g && !seen.has(g)) { const names = []; let count = 0; for (let i = 0, n = this.getProgramParameter(g, this.ACTIVE_UNIFORMS); i < n; i++) { const u = this.getActiveUniform(g, i); if (kinds.includes(u.type)) { count += u.size; names.push(u.name + (u.size > 1 ? `x${u.size}` : '')); } } seen.set(g, { count, names: names.join(' ') }); }
    return use.call(this, g);
  };
  P.getParameter = function (x) { return x === 34930 ? 16 : get.call(this, x); }; // what a common desktop browser answers
}, [readFileSync(world, 'utf8'), quality]);
await p.goto(url); await p.waitForTimeout(1500); await p.mouse.click(450, 300);
const live = async (what) => { await p.waitForTimeout(400); const ok = await p.waitForFunction(() => document.querySelector('.feed-canvas')?.dataset.state === 'live', null, { timeout: 25000 }).then(() => true, () => false); await p.waitForTimeout(500); console.log(ok ? 'seen ' : 'NOT SEEN', what); };
await p.evaluate(() => { window.dev.hold = true; const f = window.host.feed; window.__look = f.look.bind(f); f.look = () => {}; });
const all = await p.evaluate(() => { const w = window.host.w, m = new Map(); for (const x of w.machines) if (x.node && !x.down && !x.body.lost && !m.has(x.body.model)) m.set(x.body.model, x.node); return [['own', 'self'], ...m]; });
for (const [model, node] of all.filter((_, i) => i % of === k)) { await p.evaluate((n) => window.__look(n), node); await live(`${model} (${node})`); }
for (const s of ['boot', 'odessa-burn', 'odessa-lost', 'arrived', 'moved', 'send', 'erase', 'leave'].filter((_, i) => i % of === k)) { await p.evaluate((n) => { void window.host.feed.scene(n, window.host.w); }, s); await live(`scene ${s}`); }
const list = (await p.evaluate(() => [...window.__programs.values()])).sort((x, y) => y.count - x.count);
console.log(`${list.length} shaders, most ${list[0]?.count}, over 16: ${list.filter((x) => x.count > 16).length}`);
const shown = new Set(); for (const x of list) if (x.count >= 13 && !shown.has(x.names)) { shown.add(x.names); console.log(x.count, x.names); }
console.log('errors', errors.length, [...new Set(errors)].slice(0, 5).map((x) => x.slice(0, 240)));
await b.close(); process.exit(!list.length || list[0].count > 16 ? 1 : 0);
