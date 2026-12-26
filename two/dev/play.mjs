// Plays the real game in headless Chromium: node two/dev/play.mjs <port> <script>. The script is the body of an async function with
// p (page), shot(name), ap (runs a function in the page with window.ap), wait(ms), key(k), click(text).
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const { chromium } = createRequire('/opt/')('playwright');
const [, , port, file, out = '.'] = process.argv;
const W = Number(process.env.W ?? 1440), H = Number(process.env.H ?? 900), S = Number(process.env.S ?? 1);
const b = await chromium.launch(), p = await b.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: S });
const errors = [];
p.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') { const t = m.text(); if (/GPU stall|ReadPixels/.test(t)) return; errors.push(t); console.log(`[${m.type()}]`, t.slice(0, 300)); } });
p.on('pageerror', (e) => { errors.push(e.message); console.log('[pageerror]', e.message, (e.stack ?? '').split('\n').slice(1, 5).join(' | ')); });
await p.goto(`http://127.0.0.1:${port}/${process.env.Q ?? '?nopaint'}`);
const t0 = Date.now();
const h = {
  p, out, errors, wait: (ms) => p.waitForTimeout(ms), key: (k) => p.keyboard.press(k),
  log: (...a) => console.log(((Date.now() - t0) / 1000).toFixed(1), ...a),
  ap: (f, a) => p.evaluate(f, a),
  async click(t) { await p.waitForFunction((x) => [...document.querySelectorAll('button')].some((q) => q.offsetParent && !q.disabled && q.textContent.trim().toUpperCase().includes(x.toUpperCase())), t, { timeout: 25000 }).catch(() => {}); await p.evaluate((x) => { const e = [...document.querySelectorAll('button')].reverse().find((q) => q.offsetParent && q.textContent.trim().toUpperCase().includes(x.toUpperCase())); if (!e) throw new Error(`no button ${x}: ${[...document.querySelectorAll('button')].filter((q) => q.offsetParent).map((q) => q.textContent.trim()).join(' / ').slice(0, 400)}`); e.click(); }, t); },
  async shot(name) {
    await p.evaluate(async () => { const s = window.ap.stage, was = s.paint; s.paint = true; await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))); s.paint = was; });
    await p.screenshot({ path: `${out}/${name}.png` });
  },
};
try { await new Function(...Object.keys(h), `return (async()=>{${readFileSync(file, 'utf8')}})()`)(...Object.values(h)); } catch (e) { console.log('SCRIPT FAILED', e.message.slice(0, 600)); }
console.log('errors', errors.length);
await b.close();
