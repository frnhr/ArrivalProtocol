import '@fontsource/b612/400.css'; import '@fontsource/b612/700.css'; import '@fontsource/b612-mono/400.css'; import '@fontsource/b612-mono/700.css';
import './ui/desk.css';
import { sim } from './sim';
import { createDesk } from './ui';
import { createFeed } from './feed';
import { createSound } from './audio';
import { load, loadSettings, save, saveSettings } from './app/save';
import type { Host } from './app/types';
import type { Action, Event, World } from './sim/types';

/** `hold` stops the clock while a script thinks. */ const dev = { hold: false };
const root = document.getElementById('desk')!;
const canvas = document.createElement('canvas'); canvas.className = 'feed-canvas';
const settings = loadSettings(), feed = createFeed(canvas), sound = createSound();
feed.quality(settings.quality); sound.volume(settings);

const fresh = (): World => sim.create((Date.now() ^ (Math.random() * 2 ** 31)) >>> 0, 'operator');
let w: World = load() ?? fresh(), dirty = 0;

const hear = (es: readonly Event[]): void => { if (!es.length) return; for (const e of es) { sound.event(e, w); feed.event(e, w); } desk.events(es); dirty = Math.max(dirty, 0.5); };
const host: Host & { canvas: HTMLCanvasElement } = {
  get w() { return w; }, sim, sound, feed, settings, canvas,
  act(a: Action) { const es = sim.act(w, a); hear(es); dirty = Math.max(dirty, 0.5); return es; },
  why: (a) => sim.why(w, a),
  saveSettings() { saveSettings(settings); feed.quality(settings.quality); sound.volume(settings); },
  restart() { w = fresh(); save(w); location.reload(); },
  restore() { const c = w.copies.at(-1); if (!c) return host.restart(); w = JSON.parse(c.world) as World; w.copies = [c]; save(w); location.reload(); },
};
const desk = createDesk(root, host);

let last = performance.now();
const frame = (now: number): void => {
  const dt = Math.min(0.25, Math.max(0, (now - last) / 1000)); last = now;
  tick(dt); feed.update(dt, w); sound.update(dt, w); desk.update(dt);
  requestAnimationFrame(frame);
};
/** Small steps, so that nothing is skipped at speed 60. */
const tick = (real: number): void => {
  if (w.ending || dev.hold) return;
  let left = real * w.speed;
  while (left > 1e-6) { const d = Math.min(0.25, left); left -= d; const was = w.speed; hear(sim.step(w, d)); if (w.speed < was) break; }
  if (dirty > 0 && (dirty -= real) <= 0) save(w);
};
requestAnimationFrame(frame);
addEventListener('pagehide', () => save(w)); setInterval(() => save(w), 10000);
// For tests and dev pages: ?dev shows it on window.
if (new URLSearchParams(location.search).has('dev')) Object.assign(window, { host, tick, desk, dev });
