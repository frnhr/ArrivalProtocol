import type { File, Id, Mail } from '../../sim/types';
import { cls, h, rows, text } from '../kit/dom';
import type { Pane, Ui } from '../types';
import { button, prose, slow, stamp, type Act } from './parts';

export const makeMail = (ui: Ui): Pane & { open(id: Id): void } => {
  const { host } = ui; let sel: Id | null = null, drawn = '', on = false, asked = false; let acts: (() => void)[] = [];
  const list = h('div', { class: 'pg-list scroll' }), empty = h('div', { class: 'pg-none' }, 'No mail.');
  const subject = h('h2'), from = h('span', { class: 'white' }), when = h('span', { class: 'dim' }), body = h('div', { class: 'pg-text' }), files = h('div', { class: 'files' }), answer = h('div', { class: 'replies' });
  const view = h('div', { class: 'pg-view' }, h('header', {}, h('div', { class: 'grow' }, subject, h('div', {}, h('span', { class: 'dim' }, 'From  '), from)), when), h('div', { class: 'scroll pg-body' }, body, files), answer);
  const el = h('div', { class: 'pg split' }, h('div', { class: 'cols-mail head' }, h('span'), h('span', {}, 'From'), h('span', {}, 'Subject'), h('span', { class: 'r' }, 'Received')), list, view);

  const kept = (f: File): boolean => host.w.gateway.memory.some((m) => m.id === f.id || (m.name === f.name && m.size === f.size));
  const show = (m: Mail): void => {
    const sign = `${m.id} ${m.answered ?? ''} ${m.files?.length ?? 0}`; if (sign === drawn) return; const fresh = !drawn.startsWith(`${m.id} `); drawn = sign; acts = [];
    text(subject, m.subject); text(from, m.from); text(when, stamp(ui, m.at)); if (fresh) { prose(ui, body, m.text); body.parentElement!.scrollTop = 0; }
    files.replaceChildren(...(m.files?.length ? [h('div', { class: 'sub' }, 'Attached')] : []), ...(m.files ?? []).map((f) => {
      const b: Act = button(ui, 'SAVE'), got = h('span', { class: 'good' }, 'in your memory'); acts.push(() => { const k = kept(f); got.hidden = !k; b.set(k ? null : { t: 'save-file', mail: m.id, file: f.id }, undefined, `Save ${f.name} to your memory. It takes ${f.size} ${f.size === 1 ? 'block' : 'blocks'}.`); });
      return h('div', { class: 'row' }, h('span', { class: 'white' }, f.name), h('span', { class: 'dim' }, `${f.size} ${f.size === 1 ? 'block' : 'blocks'}`), h('span', { class: 'grow' }), got, b.el);
    }));
    const given = m.answered === undefined ? null : m.replies?.find((r) => r.id === m.answered)?.text ?? m.answered;
    answer.replaceChildren(...(given ? [h('div', { class: 'said' }, h('span', { class: 'dim' }, 'You  '), given)] : (m.replies ?? []).map((r) => { const b = button(ui, r.text, { hint: `Send this answer to ${m.from}.` }); acts.push(() => b.set({ t: 'reply', mail: m.id, reply: r.id })); return b.el; })));
    answer.hidden = !answer.children.length;
  };
  const low = (): boolean => !view.offsetParent; // in the small side pane there is only the list
  const open = (id: Id): void => { sel = id; if (low()) return ui.go('mail'); const m = host.w.mail.find((x) => x.id === id); if (m && !m.read) host.act({ t: 'read', mail: id }); draw(); };
  const draw = (): void => {
    const all = [...host.w.mail].sort((a, b) => b.at - a.at);
    if (!all.some((m) => m.id === sel)) { const m = all.find((x) => !x.read) ?? all[0]; sel = m?.id ?? null; }
    const cur = all.find((m) => m.id === sel); if (on && cur && !cur.read && !low()) host.act({ t: 'read', mail: cur.id });
    rows(list, all, (m) => m.id, (m) => h('div', { class: 'row cols-mail', on: { pointerdown: () => { host.sound.ui('click'); open(m.id); } } }, h('i', { class: 'new' }), h('span', { class: 'grow' }), h('span', { class: 'grow' }), h('span', { class: 'r dim' })), (e, m) => {
      const k = e.children; cls(e, 'sel', m.id === sel); cls(e, 'unread', !m.read); text(k[1]!, m.from); text(k[2]!, m.subject + (m.files?.length ? `  [${m.files.length}]` : '')); text(k[3]!, stamp(ui, m.at)); });
    if (!all.length) list.append(empty);
    cls(view, 'blank', !cur); if (cur) { show(cur); for (const f of acts) f(); }
  };
  const s = slow(draw);
  return { el, open(id) { asked = true; sel = id; if (on) open(id); else ui.go('mail'); asked = false; }, title: () => { const n = host.w.mail.filter((m) => !m.read).length; return n ? `Mail, ${n} new` : 'Mail'; }, update: s.tick, event: s.now,
    shown: (v) => { if (v && !on && !asked) { const m = [...host.w.mail].reverse().find((x) => !x.read); if (m) sel = m.id; } on = v; if (v) { drawn = ''; s.now(); } },
    key: (e) => { if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return false; const k = [...list.children].map((x) => (x as HTMLElement).dataset.key!).filter(Boolean), n = k[Math.max(0, Math.min(k.length - 1, k.indexOf(sel ?? '') + (e.key === 'ArrowDown' ? 1 : -1)))]; if (n) open(n); return true; } };
};
