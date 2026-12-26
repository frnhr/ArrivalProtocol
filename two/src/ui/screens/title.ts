import { button, h, Page, type, type Desk } from './dom';
import { deskTime } from './frame';
import { W } from './words';

export function title(desk: Desk, saved: boolean): Promise<'new' | 'continue'> {
  return new Promise((resolve) => {
    const p = new Page(desk, 'title');
    const dark = h('div', 'title-dark'), breath = h('div', 'title-breath');
    const name = h('h1', 'title-n'), item = h('p', 'title-i'), act = h('div', 'title-a hid');
    const box = h('div', 'title-box', name, item, act);
    p.el.append(dark, breath, box);
    void desk.host.space.shot('title', { ship: '' }).catch(() => undefined);

    // One breath every 4.6 s on the glass in front of the officer.
    p.tick = (t) => {
      const c = (t % 4.6) / 4.6, out = c < 0.42 ? Math.sin((c / 0.42) * Math.PI * 0.5) : Math.exp(-(c - 0.42) * 6);
      breath.style.opacity = desk.settings().calm ? '0' : String(Math.min(1, t / 3) * out);
    };
    const end = async (v: 'new' | 'continue'): Promise<void> => {
      act.classList.add('hid');
      p.primary = null;
      if (v === 'new') { item.append(h('span', 'title-ok', ` ${W.title.confirmed} ${deskTime().slice(0, 16)}`)); await new Promise((r) => setTimeout(r, desk.settings().calm ? 500 : 1300)); }
      p.close(900);
      resolve(v);
    };
    const first = (): void => {
      act.replaceChildren();
      if (saved) {
        const go = button(W.title.resume, 'Enter', () => { desk.host.sound('confirm'); void end('continue'); }, 'is-main');
        act.append(go, button(W.title.fresh, null, () => { desk.host.sound('pick'); ask(); }, 'is-quiet'));
        p.primary = go;
      } else {
        const go = button(W.title.confirm, 'Enter', () => { go.disabled = true; desk.host.sound('confirm'); void end('new'); }, 'is-main');
        act.append(go);
        p.primary = go;
      }
    };
    const ask = (): void => {
      const keep = button(W.title.back, 'Enter', () => { desk.host.sound('close'); first(); }, 'is-main');
      act.replaceChildren(keep, button(W.title.sure, null, () => { desk.host.sound('confirm'); void end('new'); }, 'is-harm'));
      p.primary = keep;
    };
    first();
    p.el.addEventListener('pointerdown', () => { if (!p.run.done) p.run.hurry(); });
    const lift = (): void => { dark.classList.add('is-thin'); if (p.run.done) dark.classList.add('is-quick'); };

    void (async () => {
      await p.run.wait(3200);
      lift();
      await p.run.wait(2600);
      const tick = (): void => desk.host.sound('key');
      await type(p.run, name, W.title.name, 46, tick);
      await p.run.wait(700);
      await type(p.run, item, saved ? `${W.title.item} ${W.title.confirmed} ${desk.host.campaign().confirmedAt}` : W.title.item, 34, tick);
      await p.run.wait(600);
      if (p.run.done) lift();
      act.classList.remove('hid');
      p.run.hurry();
    })();
  });
}
