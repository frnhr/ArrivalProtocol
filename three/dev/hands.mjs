// Plays the game by hand from a shell, as a person would: mouse, keys and pictures only.
// node three/dev/hands.mjs <game url> <control port> <picture dir>   (env W, H, Q: camera quality, SAVE: a world made by saves.ts), then for example
// curl -s localhost:<control port>/ -d 'click 300 400' -d ... one command a line: move x y | click x y | drag x1 y1 x2 y2 | key Space | type text | wheel n | wait ms | dbl x y | rclick x y | eval js | reload | look
// Every call ends with a picture; the answer is its path. With ?dev in the url the game's clock stands still between calls.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
const { chromium } = createRequire('/opt/')('playwright');
const [url, port, dir] = process.argv.slice(2);
const b = await chromium.launch(), p = await b.newPage({ viewport: { width: Number(process.env.W ?? 1440), height: Number(process.env.H ?? 900) } });
process.on('SIGTERM', () => process.exit(0));
const errors = []; let n = 0;
p.on('pageerror', (e) => errors.push(e.message)); p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await p.addInitScript((q) => { if (!localStorage.getItem('arrival-three-settings')) localStorage.setItem('arrival-three-settings', JSON.stringify({ quality: q })); }, process.env.Q ?? 'low');
if (process.env.SAVE) await p.addInitScript((w) => { if (!localStorage.getItem('arrival-three')) localStorage.setItem('arrival-three', w); }, readFileSync(process.env.SAVE, 'utf8'));
await p.goto(url);
const go = async (line) => {
  const [c, ...a] = line.trim().split(/\s+/), v = a.map(Number);
  if (c === 'move') await p.mouse.move(v[0], v[1], { steps: 3 });
  else if (c === 'click') { await p.mouse.move(v[0], v[1], { steps: 3 }); await p.waitForTimeout(120); await p.mouse.down(); await p.waitForTimeout(60); await p.mouse.up(); }
  else if (c === 'drag') { await p.mouse.move(v[0], v[1], { steps: 3 }); await p.mouse.down(); await p.mouse.move((v[0] + v[2]) / 2, (v[1] + v[3]) / 2, { steps: 4 }); await p.mouse.move(v[2], v[3], { steps: 4 }); await p.waitForTimeout(300); await p.mouse.up(); }
  else if (c === 'key') await p.keyboard.press(a[0]);
  else if (c === 'type') await p.keyboard.type(a.join(' '));
  else if (c === 'wheel') await p.mouse.wheel(0, v[0]);
  else if (c === 'wait') await p.waitForTimeout(Math.min(20000, v[0]));
  else if (c === 'rclick') await p.mouse.click(v[0], v[1], { button: 'right' });
  else if (c === 'dbl') await p.mouse.dblclick(v[0], v[1]);
  else if (c === 'eval') return JSON.stringify(await p.evaluate(a.join(' ')));
  else if (c === 'reload') await p.reload();
  else if (c && c !== 'look') return `unknown command ${c}`;
  await p.waitForTimeout(150);
};
createServer((q, r) => { let s = ''; q.on('data', (d) => { s += d; }); q.on('end', async () => {
  const said = [];
  try { await p.evaluate(() => { if (window.dev) window.dev.hold = false; }); for (const l of s.split('\n')) if (l.trim()) { const e = await go(l); if (e) said.push(e); }
    await p.evaluate(() => { if (window.dev) window.dev.hold = true; }); const f = `${dir}/${String(++n).padStart(3, '0')}.jpg`; await p.screenshot({ path: f, type: 'jpeg', quality: 82, timeout: 60000 }); said.push(f);
  } catch (e) { said.push(`failed: ${e.message.slice(0, 200)}`); }
  r.end(said.join('\n') + (errors.length ? `\nerrors in the page: ${errors.splice(0).join(' | ').slice(0, 600)}` : '') + '\n');
}); }).listen(Number(port), '127.0.0.1');
