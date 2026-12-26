import type { Settings } from '../../app/types';
import { button, h, Page, type Desk } from './dom';
import { W } from './words';

export function menu(desk: Desk, inMission: boolean, change: (s: Settings) => void): Promise<'resume' | 'restart' | 'quit'> {
  return new Promise((resolve) => {
    const M = W.menu, before = document.activeElement;
    const end = (v: 'resume' | 'restart' | 'quit'): void => {
      desk.host.sound(v === 'resume' ? 'close' : 'confirm');
      p.close(140);
      if (v === 'resume' && before instanceof HTMLElement) before.focus({ preventScroll: true });
      resolve(v);
    };
    const p = new Page(desk, 'menu', () => end('resume'));
    p.run.hurry();
    const put = (o: Partial<Settings>): void => change({ ...desk.settings(), ...o });
    const s = desk.settings();
    const line = (name: string, ...c: HTMLElement[]): HTMLElement => h('div', 'mn-row', h('span', 'mn-k', name), h('div', 'mn-c', ...c));

    const slider = (name: string, min: number, max: number, v: number, text: (v: number) => string, on: (v: number) => void): HTMLElement => {
      const i = h('input', ''), out = h('output', '', text(v));
      Object.assign(i, { type: 'range', min: String(min), max: String(max), step: '0.05', value: String(v) });
      i.setAttribute('aria-label', name);
      const paint = (): void => i.style.setProperty('--at', `${((+i.value - min) / (max - min)) * 100}%`);
      paint();
      i.addEventListener('input', () => { out.textContent = text(+i.value); paint(); on(+i.value); });
      i.addEventListener('change', () => desk.host.sound('tick'));
      return line(name, i, out);
    };
    const choice = <T,>(name: string, all: readonly (readonly [T, string])[], now: () => T, on: (v: T) => void): { el: HTMLElement; paint(): void } => {
      const bs = all.map(([v, t]) => { const b = button(t, null, () => { desk.host.sound('pick'); on(v); paint(); }, 'tab'); return [v, b] as const; });
      const paint = (): void => { for (const [v, b] of bs) b.setAttribute('aria-pressed', String(v === now())); };
      paint();
      return { el: line(name, ...bs.map(([, b]) => b)), paint };
    };
    const onOff = [[true, M.on], [false, M.off]] as const;
    const screen = choice(M.full, onOff, () => !!document.fullscreenElement, (v) => {
      const r = v ? document.documentElement.requestFullscreen?.() : document.fullscreenElement ? document.exitFullscreen() : undefined;
      void r?.catch(() => undefined);
    });
    const full = (): void => screen.paint();
    addEventListener('fullscreenchange', full);
    p.gone = () => removeEventListener('fullscreenchange', full);

    const sure = (label: string, ask: string, v: 'restart' | 'quit'): HTMLButtonElement => {
      const b = button(label, null, () => {
        if (b.classList.contains('is-harm')) { end(v); return; }
        desk.host.sound('pick');
        b.classList.add('is-harm');
        b.querySelector('.btn-t')!.textContent = ask;
      });
      b.addEventListener('blur', () => { b.classList.remove('is-harm'); b.querySelector('.btn-t')!.textContent = label; });
      return b;
    };
    const resume = button(M.resume, 'Esc', () => end('resume'), 'is-main');
    p.primary = resume;
    const steps = h('div', 'mn-steps', ...[3, 7, 12, 18, 26, 40, 64, 110, 170, 230].map((g) => { const i = h('i', ''); i.style.background = `rgb(${g},${g},${g})`; return i; }));
    const show = (v: number): void => { steps.style.filter = v === 1 ? '' : `brightness(${v})`; };
    show(s.brightness);
    p.el.append(h('div', 'mn', h('h1', '', M.head),
      slider(M.volume, 0, 1, s.volume, (v) => String(Math.round(v * 100)), (volume) => put({ volume })),
      choice(M.quality, (['low', 'medium', 'high'] as const).map((q) => [q, M.q[q]] as const), () => desk.settings().quality, (quality) => put({ quality })).el,
      slider(M.brightness, 0.6, 1.6, s.brightness, (v) => String(Math.round(v * 100)), (brightness) => { put({ brightness }); show(brightness); }),
      line('', h('div', 'mn-test', steps, h('small', '', M.scale))),
      choice(M.calm, onOff, () => desk.settings().calm, (calm) => put({ calm })).el,
      screen.el,
      h('div', 'mn-end', resume, inMission && sure(M.restart, M.sureRestart, 'restart'), sure(M.quit, M.sureQuit, 'quit'), h('small', '', M.hint))));
    desk.host.sound('open');
  });
}
