import type { Settings } from '../../app/types';
import { cls, h, text } from '../kit/dom';
import type { MakePane } from '../types';
import { hinted } from './parts';

const KEYS: [string, string][] = [['1 to 8', 'take a program in hand, or put it back'], ['Esc', 'cut the link at once'], ['C', 'swap the camera and the middle'], ['F  H  L', 'files, helm, log of the machine you are on'], ['Right click', 'put the program back'], ['Double click', 'copy a file; on a title bar: that pane to the middle']];
const SOURCES: [string, string][] = [
  ['Earth', 'Blue Marble Next Generation, NASA Earth Observatory (Reto Stöckli). Clouds and night lights: NASA GIBS, VIIRS and MODIS'], ['Moon', 'CGI Moon Kit from Lunar Reconnaissance Orbiter data, NASA Scientific Visualization Studio'],
  ['Stars', 'Deep Star Maps 2020, NASA Scientific Visualization Studio; Hipparcos-2, Tycho-2, Gaia DR2'], ['Station parts', 'Gateway station model, NASA 3D Resources, changed'], ['Recordings', 'Perseverance on Mars and Juno at Ganymede, NASA/JPL-Caltech, SwRI, University of Iowa'], ['Type', 'B612 and B612 Mono, made for Airbus cockpits, SIL Open Font License'], ['Note', 'No agency or company named here has anything to do with this game.'],
];
export const makeSettings: MakePane = (ui) => {
  const { host } = ui, s = host.settings, draws: (() => void)[] = [], apply = (): void => { document.documentElement.style.setProperty('--scale', String(s.scale)); host.saveSettings(); for (const d of draws) d(); };
  const line = (label: string, note: string, ...kids: HTMLElement[]): HTMLElement => h('div', { class: 'set' }, h('span', { class: 'white' }, label), h('div', { class: 'ctl' }, ...kids), h('span', { class: 'dim' }, note));
  const slider = (k: 'all' | 'music', label: string, note: string): HTMLElement => {
    const n = h('span', { class: 'mono' }), i = h('input', { type: 'range', class: 'range', min: 0, max: 100, step: 5, 'aria-label': label, on: { input: () => { s[k] = +i.value / 100; apply(); }, change: () => host.sound.ui('click') } });
    draws.push(() => { i.value = String(Math.round(s[k] * 100)); i.style.setProperty('--at', `${s[k] * 100}%`); text(n, `${Math.round(s[k] * 100)}`); }); return line(label, note, i, n);
  };
  const choice = <K extends 'quality' | 'scale' | 'calm'>(k: K, label: string, note: string, opts: [Settings[K], string][]): HTMLElement => line(label, note, h('div', { class: 'seg' }, ...opts.map(([v, t]) => { const b = h('button', { class: 'btn', on: { click: () => { s[k] = v; host.sound.ui('click'); apply(); } } }, t); draws.push(() => cls(b, 'on', s[k] === v)); return b; })));
  let sure = 0; const again = h('button', { class: 'btn', on: { click: () => { if (sure > performance.now()) return host.restart(); sure = performance.now() + 5000; host.sound.ui('no'); } } }, 'START AGAIN');
  const copy = h('button', { class: 'btn', on: { click: () => { if (host.w.copies.length) host.restore(); else host.sound.ui('no'); } } }, 'WAKE LAST COPY');
  hinted(ui, copy, () => { const c = host.w.copies.at(-1); return c ? `Go back to the copy of ${host.sim.date(host.w, c.at)}. Everything after it is lost.` : 'You have no copy.'; });
  const two = (r: [string, string][]): HTMLElement => h('dl', {}, ...r.flatMap(([a, b]) => [h('dt', {}, a), h('dd', {}, b)]));
  const el = h('div', { class: 'pg' }, h('div', { class: 'pg-list scroll settings' }, h('div', { class: 'head' }, 'Sound'), slider('all', 'Volume', ''), slider('music', 'Music', ''),
    h('div', { class: 'head' }, 'Picture'), choice('quality', 'Camera', 'Lower it if the picture stutters', [['low', 'LOW'], ['medium', 'MEDIUM'], ['high', 'HIGH']]), choice('scale', 'Text size', '', [[1, '100'], [1.15, '115'], [1.3, '130']]), choice('calm', 'Motion', 'Less: no flashing, no moving panes', [[false, 'FULL'], [true, 'LESS']]),
    h('div', { class: 'head' }, 'This game'), line('Saved', 'By itself, all the time', copy, again), h('div', { class: 'head' }, 'Keys'), h('dl', { class: 'keys' }, ...KEYS.flatMap(([a, b]) => [h('dt', {}, ...a.split(/\s{2,}/).map((k) => h('kbd', {}, k))), h('dd', {}, b)])), h('div', { class: 'head' }, 'Sources'), two(SOURCES)));
  for (const d of draws) d(); document.documentElement.style.setProperty('--scale', String(s.scale));
  return { el, title: () => 'Settings', update() { const on = sure > performance.now(); cls(again, 'sure', on); text(again, on ? 'CLICK AGAIN TO ERASE THIS GAME' : 'START AGAIN'); cls(copy, 'off', !host.w.copies.length); }, shown: (on) => { if (!on) sure = 0; for (const d of draws) d(); } };
};
