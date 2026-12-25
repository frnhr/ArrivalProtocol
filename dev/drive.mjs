// A driver for playing the real game with a real mouse in headless Chromium. The container draws WebGL in software, so
// the game runs with ?nopaint (logic, windows and picking at full speed) and paints only when a picture is taken.
import { createRequire } from 'node:module';
const { chromium } = createRequire('/opt/')('playwright');

export async function launch({ base = 'http://127.0.0.1:5173/', out = '.', size = [1440, 900], save = null, meta = null, query = '' } = {}) {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: size[0], height: size[1] } });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') { errors.push(m.text()); console.log('[error]', m.text().slice(0, 400)); } });
  page.on('pageerror', (e) => { errors.push(e.message); console.log('[pageerror]', e.message, (e.stack ?? '').split('\n').slice(1, 4).join(' | ')); });
  await page.addInitScript(([s, m]) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    if (s) localStorage.setItem('arrival/run/v1', JSON.stringify(s));
    if (m) localStorage.setItem('arrival/meta/v1', JSON.stringify(m));
  }, [save, meta]);
  await page.goto(`${base}?debug&nopaint${query}`);
  const t0 = Date.now();
  const d = {
    browser, page, errors,
    log: (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1).padStart(5), ...a),
    /** A picture of this very moment: paints a few frames with the battle paused, so nothing moves on meanwhile. */
    async shot(name) {
      await page.evaluate(async () => {
        const { stage } = window.__ap;
        stage.paint = true;
        await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
      });
      await page.screenshot({ path: `${out}/${name}.png` });
      await page.evaluate(() => { window.__ap.stage.paint = false; });
    },
    state: () => page.evaluate(() => {
      const s = window.__ap.battle?.state;
      if (!s) return null;
      return { tick: s.tick, acting: s.act?.action ?? null, over: s.over, gateAt: s.gateAt, trace: s.trace, you: s.youBody, combos: s.combos,
        bodies: s.bodies.map((b) => ({ id: b.id, name: b.name, hull: b.hull, freed: b.freed, target: b.target, files: b.files.map((f) => `${f.kind}#${f.id}`) })) };
    }),
    line: (s) => s && `t${s.tick} ${s.over ?? ''} ${s.bodies.map((b) => `${b.id === s.you ? '*' : ''}${b.name}[${b.files.map((f) => f.split('#')[0]).join(' ')}]${b.freed ? '+' : ''}`).join(' ')}`,
    async click(text) { await page.evaluate((t) => {
      const el = [...document.querySelectorAll('button')].reverse().find((b) => b.offsetParent !== null && b.textContent.trim().startsWith(t));
      if (!el) throw new Error(`no button '${t}': ${[...document.querySelectorAll('button')].map((b) => b.textContent.trim()).join(' / ')}`);
      el.click();
    }, text); },
    /** Wait until a battle takes input: its windows are up. */
    battle: (ms = 30000) => page.waitForFunction(() => window.__ap.battle && !document.querySelector('.bt')?.hidden, null, { timeout: ms }),
    /** Wait until no action is running. */
    idle: (ms = 30000) => page.waitForFunction(() => !window.__ap.battle?.state.act, null, { timeout: ms }),
    /** Screen spots: a file's tile in its window, a body's hull, a ship's arrowhead, a point on the plane. */
    tile: (file) => page.evaluate((id) => { const e = document.querySelector(`[data-file="${id}"]`); if (!e) return null; const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; }, file),
    body: (id) => page.evaluate((i) => { const s = window.__ap.stage.bodySpot(i); return s && [s.x, s.y]; }, id),
    arrow: (id) => page.evaluate((i) => { const s = window.__ap.stage.arrowSpot(i); return s && [s.x, s.y]; }, id),
    plane: (x, z) => page.evaluate(([a, b]) => { const s = window.__ap.stage.toScreen(a, b); return [s.x, s.y]; }, [x, z]),
    async drag(from, to, { hold = null } = {}) {
      if (!from || !to) throw new Error(`drag needs two spots, got ${from} -> ${to}`);
      await page.mouse.move(...from); await page.mouse.down();
      await page.mouse.move((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, { steps: 4 });
      await page.mouse.move(...to, { steps: 4 });
      await page.waitForTimeout(120);
      if (hold) await d.shot(hold);
      await page.mouse.up();
      await page.waitForTimeout(60);
    },
  };
  return d;
}
