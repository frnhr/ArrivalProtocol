// Listen by numbers:  node dev/audio.check.mjs <url of dev/audio.html> <out dir> [scenes|effects|ui|flow|rates|nodes|clicks|variety|story|all] [name filter]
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
if (what === 'all' || what === 'rates') {
  console.log('\ndevice rate: peak, rms, centroid, balance by band');
  for (const s of ['battle 0', 'map 2', 'dead', 'fx boom', 'fx lost']) for (const [rate, r] of Object.entries(await page.evaluate((x) => window.__audio.rates(x, 8), s)))
    console.log(s.padEnd(10), rate.padStart(6), n(r.peak), n(r.rms), n(r.centroid, 8, 0), r.balance.map((b) => n(b, 6)).join(''), r.bad ? `BAD ${r.bad}` : '');
}
if (what === 'all' || what === 'nodes') {
  console.log('\nconnected nodes every 2 s (first: the desk alone)');
  for (const s of ['long battle', 'long map', 'long boss', 'play boss', 'thinking']) console.log(s.padEnd(12), (await page.evaluate((x) => window.__audio.nodes(x), s)).join(' '));
}
if (what === 'all' || what === 'clicks') {
  // Volume to zero at 5 s and back at 7 s; music alone at 9 s and back at 10 s. The whole second around each, then the 60 ms after it.
  for (const at of [5, 7, 9, 10]) {
    const c = await page.evaluate((t) => window.__audio.corners('mute and back', t - 0.5, t + 0.5), at);
    console.log(`volume moves at ${at} s: sharpest corner around ${Math.max(...c).toFixed(3)}, right after ${Math.max(...c.slice(50, 56)).toFixed(3)}`);
  }
}
if (what === 'all' || what === 'variety') {
  console.log('\nvariety: visits, bars, different bars, different openings, most repeated bar');
  for (const [scene, region, visits, beats, spread] of [['battle', 0, 40, 18, 7], ['battle', 1, 40, 18, 7], ['battle', 2, 40, 18, 7], ['battle', 0, 1, 1070, 0], ['map', 0, 40, 40, 20], ['map', 0, 1, 980, 0], ['boss', 0, 12, 30, 8], ['dead', 0, 1, 240, 0], ['title', 0, 1, 740, 0]]) {
    const v = await page.evaluate((a) => window.__audio.variety(...a), [scene, region, visits, beats, spread]);
    console.log(`${scene} ${region}`.padEnd(10), String(visits).padStart(4), String(v.bars).padStart(5), String(v.distinct).padStart(5), String(v.openings).padStart(4), String(v.most).padStart(4));
  }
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
