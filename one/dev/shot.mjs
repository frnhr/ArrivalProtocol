// Screenshot a dev page:  node dev/shot.mjs <url> <out.png> [waitMs] [WxH] [js to run first] [scale]
import { createRequire } from 'node:module';
const { chromium } = createRequire('/opt/')('playwright');
const [url, out, wait = '2500', size = '1440x900', js = '', scale = '1'] = process.argv.slice(2);
const [width, height] = size.split('x').map(Number);
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: Number(scale) });
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') console.log(`[${m.type()}]`, m.text().slice(0, 400)); });
page.on('pageerror', (e) => console.log('[pageerror]', e.message, e.stack?.split('\n')[1] ?? ''));
await page.goto(url, { waitUntil: 'load' });
await page.waitForTimeout(Number(wait));
if (js) { console.log('js:', JSON.stringify(await page.evaluate(js))); await page.waitForTimeout(600); }
await page.screenshot({ path: out });
await browser.close();
