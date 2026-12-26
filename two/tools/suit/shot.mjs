// node shot.mjs out.png "view=turn&n=4" [w] [h] [port]
import { createRequire } from 'node:module';
const { chromium } = createRequire('/opt/')('playwright');
const [out, query, w = 1280, h = 720, port = 5182] = process.argv.slice(2);
const b = await chromium.launch(), p = await b.newPage({ viewport: { width: +w, height: +h } });
p.on('console', (m) => { if (m.type() === 'error' || m.text().includes('THREE')) console.log(m.text().slice(0, 1500)); }); p.on('pageerror', (e) => console.log('ERR', e.message));
await p.goto(`http://localhost:${port}/dev/${query.startsWith("key") ? "suit-key" : "suit"}.html?${query}`); await p.waitForFunction('window.__ready', null, { timeout: 110000 }).catch((e) => console.log(String(e).slice(0, 200)));
console.log(JSON.stringify(await p.evaluate('window.__info'))); await p.screenshot({ path: out }); await b.close();
