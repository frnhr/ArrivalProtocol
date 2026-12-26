// A bot plays the real app to the end of a ship (or several), with nothing painted: npx tsx two/dev/autoplay.mts <port> [first ship 0-3] [how many] [seed]
import { createRequire } from 'node:module';
import { choose } from '../tests/bots';
import type { Action, State } from '../src/sim';

const { chromium } = createRequire('/opt/')('playwright');
const [port = '5174', first = '0', many = '1', seed = '7'] = process.argv.slice(2);
const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 1280, height: 720 } });
const errors: string[] = [], t0 = Date.now();
const log = (...a: unknown[]): void => console.log(((Date.now() - t0) / 1000).toFixed(1), ...a);
p.on('console', (m: { type(): string; text(): string }) => { if (m.type() === 'error') { errors.push(m.text()); log('[error]', m.text().slice(0, 300)); } });
p.on('pageerror', (e: Error) => { errors.push(e.message); log('[pageerror]', e.message, (e.stack ?? '').split('\n').slice(1, 5).join(' | ')); });
p.on('crash', () => log('[crash]')); p.on('framenavigated', (f: { url(): string }) => log('[page]', f.url()));
// tsx names functions through a helper the page does not have.
await p.addInitScript('globalThis.__name = (f) => f');
const button = async (t: string): Promise<void> => {
  await p.waitForFunction((x: string) => [...document.querySelectorAll('button')].some((q) => q.offsetParent && !q.disabled && q.textContent!.toUpperCase().includes(x)), t, { timeout: 45000 });
  await p.evaluate((x: string) => [...document.querySelectorAll('button')].reverse().find((q) => q.offsetParent && !q.disabled && q.textContent!.toUpperCase().includes(x))!.click(), t);
};
const quick = (): Promise<void> => p.evaluate(() => {
  const v = (window as any).ap.view, play = v.play.bind(v);
  v.play = (e: unknown, s: unknown, on: unknown) => { const r = play(e, s, on), k = setInterval(() => v.skip(), 40); v.skip(); return r.finally(() => clearInterval(k)); };
});
await p.goto(`http://127.0.0.1:${port}/?nopaint`);
await button('CONFIRM');
await p.waitForFunction(() => (window as any).ap.campaign().confirmedAt, null, { timeout: 20000 });
await p.evaluate(([n, s]: number[]) => { const a = (window as any).ap; a.setCampaign({ ...a.campaign(), ship: n, seed: s, mission: null }); }, [Number(first), Number(seed)]);
await p.reload();
await button('CONTINUE');
await quick();
for (let k = 0; k < Number(many); k++) {
  if (!(await p.evaluate(() => !!(window as any).ap.mission()))) { await button('PREPARE'); await button('BOARD'); }
  await p.waitForFunction(() => (window as any).ap.mission(), null, { timeout: 60000 });
  const tick = { n: 0, picks: 0, real: 0 };
  let here = 0, n = 0;
  for (; n < 260; n++) {
    await p.waitForFunction(() => { const m = (window as any).ap.mission(); return !m || !m.busy(); }, null, { timeout: 60000 });
    await p.evaluate(() => (document.querySelector('.rd-paper button') as HTMLButtonElement | null)?.click());
    const s = await p.evaluate(() => (window as any).ap.mission()?.state() ?? null) as State | null;
    if (!s || s.phase === 'over') break;
    let a: Action = here++ > 24 ? { t: 'end' } : choose(s, 'sensible', tick);
    const no = await p.evaluate((x: Action) => (window as any).ap.mission()?.host.why(x) ?? null, a);
    if (no && a.t === 'order' && a.order === 'burn') a = { ...a, order: 'dock' };
    else if (no) { log('barred', JSON.stringify(a), no); a = { t: 'end' }; }
    if (a.t === 'end') { here = 0; tick.n = 0; }
    await p.evaluate((x: Action) => { void (window as any).ap.mission()?.host.act(x); }, a);
  }
  log('actions', n);
  await p.waitForFunction(() => !(window as any).ap.mission(), null, { timeout: 20000 }).catch(() => log('the mission did not close'));
  log(await p.evaluate(() => { const c = (window as any).ap.campaign(); return JSON.stringify({ ship: c.ship, ending: c.ending, store: c.store, up: c.upgrades, docked: c.docked, log: c.log.at(-1) }); }));
  // Through the outcome and any readouts, back to the next contact.
  for (let i = 0; i < 60; i++) {
    const at = await p.evaluate(() => [...document.querySelectorAll('button')].filter((q) => q.offsetParent && !q.disabled).map((q) => q.textContent!.trim().toUpperCase()));
    if (at.some((x: string) => x.includes('PREPARE'))) break;
    const go = at.find((x: string) => !/MENU|ESC/.test(x));
    if (go) await p.evaluate((x: string) => [...document.querySelectorAll('button')].find((q) => q.offsetParent && q.textContent!.trim().toUpperCase() === x)?.click(), go); else await p.mouse.click(640, 300);
    await p.waitForTimeout(700);
  }
  log('screen:', await p.evaluate(() => (document.getElementById('ui') as HTMLElement).innerText.replace(/\s+/g, ' ').slice(0, 160)));
}
console.log('errors', errors.length);
await b.close();
