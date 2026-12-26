// Counts the textures each shader of the running game reads: many real browsers allow 16 per fragment shader.
// node two/dev/samplers.mjs <port> [first ship 0-3]
import { createRequire } from 'node:module';
const { chromium } = createRequire('/opt/')('playwright');
const [port = '5174', ship = '0'] = process.argv.slice(2);
const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 640, height: 400 } });
const errors = [];
p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await p.addInitScript(() => {
  const seen = window.__programs = new Map(), P = WebGL2RenderingContext.prototype, use = P.useProgram, get = P.getParameter;
  P.useProgram = function (g) {
    if (g && !seen.has(g)) {
      const names = [], kinds = [35678, 35679, 35680, 35682, 36289, 36298, 36299, 36306, 36300, 36303, 36308];
      const n = this.getProgramParameter(g, this.ACTIVE_UNIFORMS); let count = 0;
      for (let i = 0; i < n; i++) { const u = this.getActiveUniform(g, i); if (kinds.includes(u.type) && u.name !== 'boneTexture') { // read by the vertex stage only
        count += u.size; names.push(u.name + (u.size > 1 ? `x${u.size}` : '')); } }
      seen.set(g, { count, names: names.join(' ') });
    }
    return use.call(this, g);
  };
  // What a common desktop browser answers.
  P.getParameter = function (k) { return k === 34930 ? 16 : get.call(this, k); };
});
const press = async (t) => { await p.waitForFunction((x) => [...document.querySelectorAll('button')].some((q) => q.offsetParent && !q.disabled && q.textContent.toUpperCase().includes(x)), t, { timeout: 40000 }); await p.evaluate((x) => [...document.querySelectorAll('button')].reverse().find((q) => q.offsetParent && !q.disabled && q.textContent.toUpperCase().includes(x)).click(), t); };
await p.goto(`http://127.0.0.1:${port}/`);
await press('CONFIRM');
if (ship !== '0') { await p.waitForFunction(() => window.ap.campaign().confirmedAt); await p.evaluate((n) => window.ap.setCampaign({ ...window.ap.campaign(), ship: n, mission: null }), Number(ship)); await p.reload(); await press('CONTINUE'); }
await press('PREPARE'); await press('BOARD');
await p.waitForFunction(() => window.ap.mission(), null, { timeout: 60000 });
await p.waitForTimeout(9000);
const all = (await p.evaluate(() => [...window.__programs.values()])).sort((x, y) => y.count - x.count);
console.log(`${all.length} shaders, most ${all[0].count}, over 16: ${all.filter((x) => x.count > 16).length}`);
const shown = new Set(); for (const x of all) { const k = x.count + x.names; if (x.count >= 14 && !shown.has(k)) { shown.add(k); console.log(x.count, x.names); } }
console.log('errors', errors.length, [...new Set(errors)].slice(0, 4).map((x) => x.slice(0, 200)));
await b.close(); process.exit(all[0].count > 16 ? 1 : 0);
