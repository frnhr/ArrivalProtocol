// A driver for playing the real game with a real mouse in headless Chromium. The container draws WebGL in software, so
// the game runs with ?nopaint (logic, windows and picking at full speed) and paints only when a picture is taken.
import { createRequire } from 'node:module';
const { chromium } = createRequire('/opt/')('playwright');

/** The version in a saved run (src/game/save.ts). */
const SAVE_VERSION = 2;

/**
 * `save` and `daily` seed the two run slots with a Run, or with { run, fight } to land in the middle of a battle. `meta` seeds
 * the progress. `init` runs in the page before the game does: the place to break localStorage. `touch` makes it a touch screen.
 */
export async function launch({ base = 'http://127.0.0.1:5173/', out = '.', size = [1440, 900], scale = 1, save = null, daily = null, meta = null, query = '', speed = 1,
  touch = false, reducedMotion = false, init = null } = {}) {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: size[0], height: size[1] }, deviceScaleFactor: scale, hasTouch: touch, reducedMotion: reducedMotion ? 'reduce' : 'no-preference' });
  const errors = [];
  page.on('console', (m) => { if (m.type() === 'error') { errors.push(m.text()); console.log('[error]', m.text().slice(0, 400)); } });
  page.on('pageerror', (e) => { errors.push(e.message); console.log('[pageerror]', e.message, (e.stack ?? '').split('\n').slice(1, 4).join(' | ')); });
  const slot = (s) => s && { v: SAVE_VERSION, run: s.run ?? s, fight: s.fight ?? null };
  await page.addInitScript(([run, day, m]) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    if (run) localStorage.setItem('arrival/run/v1', JSON.stringify(run));
    if (day) localStorage.setItem('arrival/daily/v1', JSON.stringify(day));
    if (m) localStorage.setItem('arrival/meta/v1', JSON.stringify(m));
  }, [slot(save), slot(daily), meta]);
  if (init) await page.addInitScript(init);
  // The battle clock follows performance.now, so a faster clock is a faster battle (three times is the most it can use).
  if (speed !== 1) await page.addInitScript((k) => {
    const now = performance.now.bind(performance), raf = window.requestAnimationFrame.bind(window);
    performance.now = () => now() * k;
    window.requestAnimationFrame = (f) => raf((t) => f(t * k));
  }, speed);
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
    /** Let a bot play the battle on screen to its end; `policy` is source text over the exports of sim/bots. */
    async bot(policy = 'bots.greedy()') {
      await d.battle();
      return page.evaluate(async (src) => {
        const bots = await import('/src/sim/bots.ts'), step = await import('/src/sim/step.ts');
        const p = new Function('bots', `return ${src}`)(bots);
        const log = [], b = window.__ap.battle, from = performance.now();
        const why = () => ({ over: b.state.over, tick: b.state.tick, combos: b.state.combos, log });
        while (window.__ap.battle === b && performance.now() - from < 400000) {
          const s = b.state;
          if (s.over) { await new Promise((r) => setTimeout(r, 50)); continue; }
          if (!s.act) {
            const calm = !s.bodies.some((q) => q.files.some((f) => f.kind === 'update'));
            const jump = { type: 'jump' };
            const late = s.tick > s.gateAt + 100;
            const a = (calm || late) && step.check(s, jump).ok ? jump : p.pick(s);
            const ok = b.act(a);
            log.push((ok ? '' : 'REFUSED ') + JSON.stringify(a));
            if (!ok) await new Promise((r) => setTimeout(r, 100));
          }
          await new Promise((r) => requestAnimationFrame(r));
        }
        return why();
      }, policy);
    },
    /** What is saved right now: { run, daily, meta }, parsed. */
    saved: () => page.evaluate(() => {
      const get = (k) => { try { return JSON.parse(localStorage.getItem(`arrival/${k}/v1`)); } catch { return null; } };
      return { run: get('run'), daily: get('daily'), meta: get('meta') };
    }),
    /** Wait until a screen is up: title, film, map, outcome, death, home, notice, pause, settings. */
    screen: (name, ms = 30000) => page.waitForSelector(`.ap-${name}:not(.leaving)`, { timeout: ms }),
    /** On the map: jump to the first system that is open, or to the one called `name`. */
    async jump(name = null) {
      await d.screen('map');
      await page.waitForTimeout(900);
      for (let i = 0; i < 4 && !(await page.$('.ap-map.going')) && await page.$('.ap-map'); i++) {
        await page.evaluate((n) => { [...document.querySelectorAll('.ap-map .node.open')].find((b) => !n || b.getAttribute('aria-label') === n)?.click(); }, name);
        await page.waitForTimeout(150);
      }
      await d.battle();
    },
    /** What the hand holds: a card's file, or null. (Arrows and your own ship leave no trace in the page.) */
    held: () => page.evaluate(() => document.querySelector('.bt-card.on')?.textContent ?? null),
    /** Press and let go on the spot. */
    async tap(at) { await page.mouse.move(...at); await page.mouse.down(); await page.waitForTimeout(40); await page.mouse.up(); await page.waitForTimeout(60); },
    /** Hold a key the way a keyboard does: it repeats. */
    async hold(key, ms) {
      await page.keyboard.down(key);
      for (let t = 0; t < ms; t += 50) { await page.waitForTimeout(50); if (t >= 300) await page.keyboard.down(key); }
      await page.keyboard.up(key);
    },
    /** The screens now up, by class name. */
    screens: () => page.evaluate(() => [...document.querySelectorAll('.ap-screen')].map((e) => e.className)),
    buttons: () => page.evaluate(() => [...document.querySelectorAll('button')].filter((b) => b.offsetParent !== null && !b.disabled).map((b) => b.className + ':' + b.textContent.trim())),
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
