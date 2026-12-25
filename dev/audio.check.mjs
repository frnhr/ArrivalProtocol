// Listen by numbers:  node dev/audio.check.mjs <url of dev/audio.html> <out dir> [scenes|effects|ui|flow|story|all] [name filter]
// Prints level tables, saves spectrogram sheets, and runs EBU R128 loudness through ffmpeg on every scene.
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
const { chromium } = createRequire('/opt/')('playwright');
const [url, out, what = 'all', filter = ''] = process.argv.slice(2);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log(`[${m.type()}]`, m.text().slice(0, 300)); });
page.on('pageerror', (e) => console.log('[pageerror]', e.message, e.stack?.split('\n')[1] ?? ''));
await page.goto(url, { waitUntil: 'load' });
await page.waitForFunction(() => window.__audio);
const names = (await page.evaluate(() => window.__audio.names())).filter((n) => n.includes(filter));
const n = (v, w = 7, d = 1) => v.toFixed(d).padStart(w);

const sheet = async (file) => { await page.screenshot({ path: `${out}/${file}.png`, fullPage: true, clip: await page.evaluate(() => { const r = document.body.lastElementChild.getBoundingClientRect(); return { x: r.x + scrollX, y: r.y + scrollY, width: r.width, height: r.height }; }) }); await page.evaluate(() => window.__audio.clear()); };

if (what === 'all' || what === 'scenes') {
  console.log('scene            peak    rms  loudest  centroid   LUFS    LRA   bad  x realtime   sub   low   mid  presence  air (dB of total)');
  const list = names.filter((s) => !s.startsWith('fx') && !s.startsWith('ui'));
  for (let i = 0; i < list.length; i++) {
    const r = await page.evaluate((s) => window.__audio.render(s, { picture: true, wav: true }), list[i]);
    const wav = `${out}/${list[i].replaceAll(' ', '-')}.wav`;
    writeFileSync(wav, Buffer.from(r.wav, 'base64'));
    const text = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', wav, '-af', 'ebur128', '-f', 'null', '-'], { encoding: 'utf8' }).stderr.split('Summary').pop();
    const lufs = Number(/I:\s+(-?[\d.]+)/.exec(text)?.[1]), lra = Number(/LRA:\s+(-?[\d.]+)/.exec(text)?.[1]);
    console.log(list[i].padEnd(14), n(r.peak), n(r.rms), n(r.loudest), n(r.centroid, 8, 0), n(lufs), n(lra), String(r.bad).padStart(5), n(r.seconds * 1000 / r.ms, 8), '    ', r.balance.map((b) => n(b, 6)).join(''));
    if (i % 3 === 2 || i === list.length - 1) await sheet(`scenes-${Math.floor(i / 3)}`);
  }
}
if (what === 'all' || what === 'flow') {
  // "stop and go": four beats of time, 2.6 s of nothing. Find the freezes by level and centroid in 0.1 s steps.
  console.log('\nstop and go, 0.1 s windows: time, rms, centroid');
  const rows = await page.evaluate(async () => { const o = []; for (let t = 5; t < 11; t += 0.1) { const m = await window.__audio.window('stop and go', t, t + 0.1); o.push([t, m.rms, m.centroid]); } return o; });
  console.log(rows.map(([t, r, c]) => `${t.toFixed(1)}s ${r.toFixed(0)}dB ${c.toFixed(0)}Hz`).reduce((s, x, i) => s + x.padEnd(22) + (i % 6 === 5 ? '\n' : ''), ''));
}
if (what === 'story') for (const s of names) console.log(`\n${s}\n${(await page.evaluate((x) => window.__audio.story(x), s)).join(' | ')}`);
for (const kind of ['fx', 'ui']) {
  if (what !== 'all' && what !== (kind === 'fx' ? 'effects' : 'ui')) continue;
  console.log(`\n${kind === 'fx' ? 'effect, alone  ' : 'interface      '}  peak  loudest  over music   best band       over there  bad`);
  for (const s of names.filter((x) => x.startsWith(kind))) {
    const r = await page.evaluate(async (x) => { await window.__audio.portrait(x); return window.__audio.effect(x); }, s);
    console.log(s.padEnd(17), n(r.peak, 5), n(r.loudest), n(r.over, 9), n(r.bestBand, 10, 0), 'Hz', n(r.bandOver, 12), String(r.bad).padStart(5));
  }
  await sheet(kind);
}
await browser.close();
