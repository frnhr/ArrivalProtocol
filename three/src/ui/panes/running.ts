import type { Running, World } from '../../sim/types';
import type { MakePane } from '../types';
import { cls, h, rows, text } from '../kit/dom';

const VERB: Record<Running['t'], string> = { break: 'break', copy: 'copy', upload: 'upload', delete: 'delete', wipe: 'erase', decode: 'decode', mask: 'mask', bypass: 'bypass' };
const on = (r: Running, w: World, name: (m: string) => string): string => {
  const f = 'file' in r ? r.file : null; if (f) { for (const x of w.gateway.memory) if (x.id === f) return x.name; for (const m of w.machines) for (const d of m.folders) for (const x of d.files) if (x.id === f) return x.name; }
  return r.t === 'break' ? `${r.user}, ${name(r.machine)}` : r.t === 'wipe' ? 'log line' : r.machine ? name(r.machine) : '';
};
export const left = (s: number): string => !isFinite(s) ? '' : s < 9.95 ? `${Math.max(0, s).toFixed(1)} s` : s < 100 ? `${Math.round(s)} s` : `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

/** What runs now. A click on the bar gives a task more of the processor. */
export const makeRunning: MakePane = (ui) => {
  const { host } = ui, list = h('div', { class: 'tasks scroll' }), none = h('div', { class: 'nil dim' }, 'Nothing runs. Pick a program and click what it is for.');
  const cpu = h('span'), load = h('i'), el = h('div', { class: 'running' }, h('div', { class: 'run-head dim' }, h('span', {}, 'Processor'), h('div', { class: 'cells' }, load), cpu), none, list);
  const get = (id: string): Running | undefined => host.w.running.find((r) => r.id === id);
  return {
    el, title: () => { const n = host.w.running.length; return n ? `RUNNING  ${n}` : 'RUNNING'; },
    update() {
      const w = host.w, busy = w.running.filter((r) => r.t !== 'copy' && r.t !== 'upload' && r.share > 0), sum = busy.reduce((s, r) => s + r.share, 0);
      cls(none, 'off', w.running.length > 0); text(cpu, busy.length ? `${busy.length} ${busy.length === 1 ? 'task' : 'tasks'}` : 'idle'); load.style.width = busy.length ? '100%' : '0';
      rows(list, w.running, (r) => r.id, (r) => {
        const step = (): void => { const x = get(r.id); if (!x) return; host.sound.ui('click'); host.act({ t: 'share', task: x.id, share: x.share >= 4 ? 1 : x.share >= 2 ? 4 : 2 }); };
        return h('div', { class: 'task' }, h('div', { class: 'task-top' }, h('b'), h('span', { class: 'grow' }), h('span', { class: 'left mono' }), h('button', { class: 'x', 'data-hint': 'Stop this', on: { click: () => host.act({ t: 'stop', task: r.id }) } })),
          h('div', { class: 'task-bar', 'data-hint': 'Click: give it more of the processor, 1, 2 or 4 shares', on: { click: step } }, h('i'), h('span', { class: 'mono' })));
      }, (e, r) => {
        const [top, bar] = [e.children[0]!, e.children[1]!], c = top.children, net = r.t === 'copy' || r.t === 'upload';
        text(c[0]!, VERB[r.t]); text(c[1]!, on(r, w, (m) => host.sim.machine(w, m)?.name ?? '')); text(c[2]!, r.held ? r.t === 'mask' && w.link ? left(w.link.masked) : 'holds' : r.share === 0 ? 'paused' : left(r.left));
        (bar.children[0] as HTMLElement).style.width = `${r.held ? 100 : Math.min(1, r.progress) * 100}%`; cls(e, 'held-open', !!r.held); cls(e, 'net', net);
        text(bar.children[1]!, sum && !net ? `${r.share}x` : net ? 'link' : '');
      });
    },
  };
};
