import type { Command, File, Link, LogEntry, Machine, PageId, RouteInfo, Running } from '../../sim/types';
import type { MakePane } from '../types';
import { blocks, type DeskUi } from '../hands';
import { SETTING } from '../../sim/balance';
import { clock, cls, h, money, rows, text } from '../kit/dom';
import { line, tint } from './gateway';
import { left } from './running';

const TABS: [PageId, string, string][] = [['notice', 'NOTICE', ''], ['signin', 'SIGN IN', ''], ['files', 'FILES', 'F'], ['helm', 'HELM', 'H'], ['log', 'LOG', 'L'], ['store', 'STORE', ''], ['board', 'BOARD', '']];
const GLYPHS = 'abcdefghijklmnopqrstuvwxyz0123456789', WHEEL = 8 /* letters above and below */, SLOTS = 8, MOST = 14;
const rnd = (): string => GLYPHS[Math.floor(Math.random() * GLYPHS.length)]!;
const big = (n: number): string => n < 1 ? '1' : Math.round(n).toString().replace(/\B(?=(\d{3})+$)/g, ' ');

/** Another computer: its name, the way to it, its pages. */
export const makeRemote: MakePane = (ui0) => {
  const ui = ui0 as DeskUi, { host } = ui, act = (a: Parameters<typeof host.act>[0]): boolean => { const no = host.why(a); if (no) { ui.hint(no, 'no'); host.sound.ui('no'); return false; } host.act(a); return true; };
  // head: who it is and what guards it
  const owner = h('span', { class: 'dim' }), who = h('span', { class: 'who' }), guards = h('div', { class: 'guards' }), name = h('h1'), room = h('span', { class: 'dim' });
  const strip = h('div', { class: 'rstrip' }), warn = h('div', { class: 'hang' }), tabs = h('div', { class: 'r-tabs' }), body = h('div', { class: 'page' }), dial = h('div', { class: 'dialling' });
  const el = h('div', { class: 'remote', 'data-use': 'machine:' }, h('div', { class: 'r-head' }, h('div', { class: 'r-name' }, name, owner), h('div', { class: 'r-side' }, who, guards)), strip, warn, tabs, body, dial);
  const link = (): Link | null => host.w.link, machine = (): Machine | undefined => { const l = link(); return l ? host.sim.machine(host.w, l.machine) : undefined; };
  let info: RouteInfo | null = null, slow = 0, quick = 0, user = '', lastPage = '', lastMachine = '', stay = 0 /* the open lock stays for a moment */, deny = 0;

  for (const [id, label, key] of TABS) tabs.append(h('button', { class: 'r-tab', 'data-page': id, on: { click: () => { host.sound.ui('click'); act({ t: 'page', page: id }); } } }, label, key && h('i', {}, key)));

  // ------------------------------------------------------------ the route
  function route(l: Link): void {
    const n = l.route.length - 1, share = l.trace !== null && blind() === false ? Math.min(1, l.trace / l.traceTime) * n : 0;
    rows(strip, l.route.slice(1).map((id, i) => ({ id, i })), (x) => x.id + x.i, () => h('div', { class: 'hop' }, h('i', { class: 'fill' }), h('span', { class: 'hop-n' }), h('b', { class: 'mono' })), (e, x) => {
      const node = host.w.nodes.find((k) => k.id === x.id), hop = info?.hops[x.i], up = x.i < l.up, sight = hop?.left ?? Infinity, hang = l.hanging?.hop === x.i, last = x.i === n - 1;
      text(e.children[1]!, node?.name ?? x.id); text(e.children[2]!, hang ? `hangs ${l.hanging!.left.toFixed(1)}` : !up ? (x.i === l.up ? 'dialling' : '') : !isFinite(sight) || sight > 3600 ? 'in sight' : clock(sight));
      (e.children[0] as HTMLElement).style.width = `${Math.max(0, Math.min(1, share - (n - 1 - x.i))) * 100}%`;
      cls(e, 'up', up); cls(e, 'amber', hang || up && sight < SETTING.amber); cls(e, 'hot', hang); cls(e, 'last', last);
      e.dataset.hint = hang ? 'This relay has set. Click another relay on the map' : last ? `${node?.name}: the computer you are in` : `${node?.name}: in sight for ${clock(sight)}`;
    });
    cls(warn, 'on', !!l.hanging);
    if (l.hanging) { const a = host.w.nodes.find((k) => k.id === l.route[l.hanging!.hop + 1])?.name ?? ''; warn.replaceChildren(h('b', { class: 'mono' }, l.hanging.left.toFixed(1)), h('span', {}, `HANGING. ${a} is out of sight.`), h('span', { class: 'dim' }, 'Click another relay on the map.')); }
  }
  const blind = (): boolean => !host.w.gateway.memory.some((f) => f.program === 'tracer');

  // ------------------------------------------------------------ sign in: eight wheels of letters that stop one by one
  const wheels = Array.from({ length: MOST }, () => { const up = h('pre'), mid = h('b'), down = h('pre'); return { el: h('div', { class: 'wheel' }, up, mid, down), up, mid, down, rows: [] as string[], locked: false, next: 0 }; });
  const names = h('div', { class: 'names' }), field = h('input', { class: 'pass', spellcheck: 'false', autocomplete: 'off', maxlength: '16', 'aria-label': 'password' });
  const ask = h('span', { class: 'ask' }, 'breaker here, or click and type'), lock = h('div', { class: 'lock', 'data-hint': 'The password line. Use breaker here, or click and type' }, h('div', { class: 'band' }), ...wheels.map((x) => x.el), ask, field);
  const sub = h('div', { class: 'break-line' }), sBar = h('i'), sLeft = h('span', { class: 'mono' }), sNote = h('span', { class: 'grow' }), go = h('button', { class: 'btn', on: { click: () => enter() } }, 'SIGN IN'), kept = h('button', { class: 'btn go', on: { click: () => { const k = known(); if (k) act({ t: 'signin', user: k.user, pass: k.pass }); } } }, 'USE KEPT PASSWORD');
  sub.append(sNote, sLeft); const sign = h('div', { class: 'signin' }, h('div', { class: 'sg-box' }, h('div', { class: 'sg-row' }, h('label', {}, 'Name'), names), h('div', { class: 'sg-row' }, h('label', {}, 'Password'), lock), h('div', { class: 'sg-row' }, h('label', {}), h('div', { class: 'sg-under' }, h('div', { class: 'bar' }, sBar), sub, h('div', { class: 'sg-act' }, go, kept)))));
  const known = () => { const l = link(); return host.w.keys.find((k) => k.machine === l?.machine && k.user === user) ?? host.w.keys.find((k) => k.machine === l?.machine); };
  const enter = (): void => { if (act({ t: 'signin', user, pass: field.value })) { field.value = ''; field.blur(); } };
  field.addEventListener('keydown', (e) => { e.stopPropagation(); if (!field.value && /^[1-8]$/.test(e.key) && !machine()?.accounts.some((a) => /^\d/.test(a.pass))) { const f = host.w.gateway.memory.filter((m) => m.program)[+e.key - 1]; e.preventDefault(); field.blur(); if (f) ui.hold(f.id); return; } // no word is begun: the number is a program
    if (e.key === 'Enter') enter(); if (e.key === 'Escape') { field.value = ''; field.blur(); } else host.sound.ui('key'); });
  let locked = 0;
  function signin(l: Link, m: Machine, dt: number): void {
    if (!m.accounts.some((a) => a.user === user)) user = m.accounts[0]?.user ?? '';
    rows(names, m.accounts, (a) => a.user, (a) => h('button', { class: 'name', 'data-hint': `${a.user}: ${a.rights === 'admin' ? 'may do everything' : 'may read and copy'}`, on: { click: () => { user = a.user; host.sound.ui('click'); } } }, h('b', { class: 'mono' }, a.user), h('span', { class: 'dim' }, a.rights === 'admin' ? 'full rights' : 'read, copy')), (e, a) => cls(e, 'sel', a.user === user));
    lock.dataset.use = `password:${user}`;
    const task = host.w.running.find((r): r is Extract<Running, { t: 'break' }> => r.t === 'break' && r.machine === m.id), k = known(), inside = l.rights !== 'none' && l.user; if ((task || inside) && document.activeElement === field) field.blur(); // the keys belong to the desk again
    const typed = field.value, shown = task ? task.letters : inside && k ? k.pass : typed, len = Math.min(MOST, Math.max(shown.length, task || inside && k ? 1 : SLOTS)), now = task ? [...task.letters].filter((c) => c !== '_').length : 0;
    if (now < locked) locked = now; if (lock.dataset.n !== len + '') { lock.dataset.n = len + ''; lock.style.setProperty('--n', len + ''); }
    wheels.forEach((x, i) => {
      const c = shown[i] ?? '', on = i < len; cls(x.el, 'gone', !on); if (!on) return;
      const spin = !!task && c === '_', fixed = !!task && c !== '_' && c !== '';
      cls(x.el, 'spin', spin); cls(x.el, 'fixed', fixed || !!inside); cls(x.el, 'still', !task);
      if (fixed && !x.locked) { x.el.classList.remove('snap'); void x.el.offsetWidth; x.el.classList.add('snap'); }
      x.locked = fixed;
      if (spin && (x.next -= dt) <= 0) { x.next = 0.035 + (i % 3) * 0.012; if (x.rows.length < WHEEL * 2 + 1) x.rows = Array.from({ length: WHEEL * 2 + 1 }, rnd); x.rows.pop(); x.rows.unshift(rnd()); text(x.up, x.rows.slice(0, WHEEL).join('\n')); text(x.mid, x.rows[WHEEL]!); text(x.down, x.rows.slice(WHEEL + 1).join('\n')); }
      if (!spin) { text(x.mid, fixed || inside ? c : c ? '\u2022' : ''); if (x.rows.length < WHEEL * 2 + 1) { x.rows = Array.from({ length: WHEEL * 2 + 1 }, rnd); text(x.up, x.rows.slice(0, WHEEL).join('\n')); text(x.down, x.rows.slice(WHEEL + 1).join('\n')); } }
    });
    cls(ask, 'gone', !!task || !!inside || !!typed || document.activeElement === field); cls(lock, 'typing', document.activeElement === field); locked = now; const open = task ? task.letters.length - now : 0;
    sBar.style.width = `${(task ? task.progress : inside ? 1 : 0) * 100}%`; cls(lock, 'busy', !!task); cls(lock, 'in', !!inside);
    cls(lock, 'wrong', deny > 0); text(sNote, deny > 0 ? 'Wrong password.' : task ? `${big(36 ** open)} ways left` : inside ? `Signed in as ${l.user}. ${l.rights === 'admin' ? 'Full rights.' : 'Read and copy.'}` : k ? 'You know this password.' : typed ? 'Enter signs in.' : `Password of ${user}. ${m.watch ? 'This machine is watched.' : 'Nobody watches this machine.'}`);
    text(sLeft, task ? left(task.left) : ''); cls(kept, 'gone', !k || !!inside || !!task); cls(go, 'gone', !typed || !!task);
  }

  // ------------------------------------------------------------ files
  const folders = h('div', { class: 'folders scroll' }), list = h('div', { class: 'f-list scroll' }), open = h('div', { class: 'opened' }), roomBar = h('i'), filesHead = h('div', { class: 'head files-head' }, h('span', { class: 'grow' }, 'File'), h('span', { class: 'c-kind' }, 'Kind'), h('span', { class: 'c-date' }, 'Date'), h('span', { class: 'num' }, 'Blocks'));
  const files = h('div', { class: 'p-files' }, h('div', { class: 'f-left' }, h('div', { class: 'head' }, 'Folders'), folders, h('div', { class: 'f-room' }, h('div', { class: 'bar' }, roomBar), room)), h('div', { class: 'f-right' }, filesHead, list, open));
  let openSig = '';
  const fileOf = (m: Machine | undefined, id: string): File | undefined => { for (const d of m?.folders ?? []) for (const f of d.files) if (f.id === id) return f; return undefined; };
  function filesPage(l: Link, m: Machine): void {
    const dir = m.folders.find((d) => d.name === l.folder) ?? m.folders[0], u = m.folders.reduce((s, d) => s + d.files.reduce((a, f) => a + f.size, 0), 0);
    text(room, `${u} of ${m.capacity} blocks`); roomBar.style.width = `${Math.min(1, u / m.capacity) * 100}%`;
    rows(folders, m.folders, (d) => d.name, (d) => h('div', { class: 'row', 'data-folder': d.name, 'data-hint': `Open ${d.name}. Drop a file here to upload it`, on: { click: () => { host.sound.ui('open'); act({ t: 'folder', folder: d.name }); } } }, h('span', { class: 'grow' }, d.name), h('span', { class: 'dim num' })), (e, d) => { text(e.children[1]!, d.files.length + ''); cls(e, 'sel', d === dir); });
    if (dir) list.dataset.folder = dir.name;
    rows(list, dir?.files ?? [], (f) => f.id, (f) => {
      const get = (): File => fileOf(machine(), f.id) ?? f;
      return h('div', { class: 'row file', 'data-use': `file:${m.id}:${f.id}`, on: {
        pointerdown: (e) => ui.hands.grab(e, get(), false), dblclick: () => act({ t: 'copy', file: f.id }), click: (e) => { if (e.detail > 1) return; host.sound.ui('open'); act({ t: 'open', file: link()?.openFile === f.id ? null : f.id }); },
        pointerenter: () => { ui.hands.wanted = get(); if (!ui.hands.file) { const no = host.why({ t: 'copy', file: f.id }); ui.hint(no ? `Click opens ${f.name}. Copy: ${no}` : `Click opens ${f.name}. Double click copies it, ${blocks(get().size)}`); } }, pointerleave: () => { ui.hands.wanted = null; if (!ui.hands.file) ui.hint(null); },
      } }, h('i', { class: 'prog' }), h('i', { class: 'sw', style: { background: tint(f) } }), h('span', { class: 'grow' }), h('span', { class: 'tag' }), h('span', { class: 'dim c-kind' }), h('span', { class: 'dim c-date mono' }), h('span', { class: 'num' }));
    }, (e, f) => {
      const c = e.children, r = host.w.running.find((x) => 'file' in x && x.file === f.id); (c[0] as HTMLElement).style.width = `${(r?.progress ?? 0) * 100}%`; cls(c[0]!, 'del', r?.t === 'delete');
      text(c[2]!, f.name); text(c[3]!, r ? `${r.t === 'copy' ? 'copying' : r.t === 'delete' ? 'deleting' : r.t === 'upload' ? 'coming in' : 'unsealing'} ${left(r.left)}` : f.sealed ? 'SEALED' : f.worth ? `BUYER ${money(f.worth)}` : f.part_of ? 'broken' : ''); cls(c[3]!, 'buyer', !r && !f.sealed && !!f.worth);
      text(c[4]!, f.kind === 'blob' ? 'data' : f.kind); text(c[5]!, f.date?.slice(0, 10) ?? ''); text(c[6]!, f.size + ''); cls(e, 'sel', l.openFile === f.id);
    });
    const f = l.openFile ? fileOf(m, l.openFile) : undefined, no = f ? host.why({ t: 'copy', file: f.id }) : null, s = f ? JSON.stringify([f, l.rights, no]) : ''; cls(open, 'on', !!f);
    if (s !== openSig && !open.contains(document.activeElement)) {
      openSig = s; open.replaceChildren(); if (!f) return;
      open.append(h('div', { class: 'o-top' }, h('b', { class: 'white' }, f.name), h('span', { class: 'dim grow' }, [f.date, f.by].filter(Boolean).join('   ')), h('button', { class: `btn${no ? ' off' : ''}`, 'data-hint': no ?? `Copy ${f.name} to your memory`, on: { click: () => act({ t: 'copy', file: f.id }) } }, `COPY  ${f.size}`), h('button', { class: 'x', 'data-hint': 'Close', on: { click: () => act({ t: 'open', file: null }) } })));
      const box = h('div', { class: 'o-text scroll' }); open.append(box);
      if (f.sealed) box.append(h('p', { class: 'dim' }, `Sealed, level ${f.sealed}. It can be copied. To read it, use decode.`));
      else { if (f.text) box.append(h('p', {}, f.text)); for (const x of f.lines ?? []) box.append(line(x.key, x.value, x.edit, (v) => { act({ t: 'edit', where: m.id, file: f.id, key: x.key, value: v }); openSig = ''; })); if (f.part) box.append(h('p', {}, `Driver for the ${f.part}. Without it the ${f.part} does not answer.`)); if (!f.text && !f.lines && !f.part) box.append(h('p', { class: 'dim' }, 'Nothing here to read.')); }
    }
  }

  // ------------------------------------------------------------ helm
  const helm = h('div', { class: 'helm scroll' }), state = h('div', { class: 'h-state' }), helmNone = h('div', { class: 'nil dim' }, 'No drivers aboard. Nothing here answers.');
  const split = (s: string): [string, string] => { const i = s.search(/ [A-Z]{2,}/); return i < 0 ? [s, 'RUN'] : [s.slice(0, i), s.slice(i + 1)]; };
  function helmPage(m: Machine): void {
    const b = m.body, st: [string, string][] = [['Lights', b.lights ? 'on' : 'off'], ['Panels', b.panels], ['Bay', b.bay], ['Engine', b.engine ? 'burning' : 'idle'], ['Turning', b.tumble < 0.02 ? b.heading === undefined ? 'steady' : `to ${b.heading.toFixed(1).padStart(5, '0')}` : b.tumble < 0.4 ? 'slowly' : 'out of control'], ['Containers', `${b.cargo}`], ['Damage', b.damage ? `${Math.round(b.damage * 100)} %` : 'none']];
    rows(state, st, (x) => x[0], (x) => h('div', {}, h('span', { class: 'dim' }, x[0]), h('b')), (e, x) => text(e.children[1]!, x[1]));
    const cs = host.sim.commands(host.w, m); cls(helmNone, 'off', cs.length > 0);
    rows(helm, cs, (c) => c.id, (c) => h('div', { class: 'cmd', on: { click: () => { if (act({ t: 'command', id: c.id })) host.sound.ui('click'); } } }, h('i', { class: 'lever' }, h('i')), h('div', { class: 'cmd-t' }, h('b'), h('span', { class: 'dim' })), h('span', { class: 'cmd-a mono' })), (e, c: Command) => {
      const [a, b] = split(c.label); text(e.children[1]!.children[0]!, a); text(e.children[1]!.children[1]!, c.note); text(e.children[2]!, b); cls(e, 'cant', !c.ok); cls(e, 'is-on', /^(OFF|SHUT|FOLD|STOP|RELEASE|CLOSE)/.test(b)); e.dataset.hint = c.ok ? `${a}: ${b}` : c.note;
    });
  }

  // ------------------------------------------------------------ log
  const log = h('div', { class: 'log scroll' }), logNote = h('div', { class: 'log-note' }), logPage = h('div', { class: 'p-log' }, h('div', { class: 'head log-row' }, h('span', { class: 'l-t' }, 'Time'), h('span', { class: 'l-a' }, 'From'), h('span', { class: 'grow' }, 'What')), log, logNote);
  let held: string[] = []; const spot = (e: LogEntry): number => { const i = held.indexOf(e.id); return i < 0 ? 1e4 : i; };
  function logs(m: Machine): void {
    const gone = (e: LogEntry): boolean => e.text === '[line removed]', mine = m.log.filter((e) => e.mine && !gone(e)).reverse(), all: LogEntry[] = [...mine, ...m.log.filter((e) => !e.mine || gone(e)).reverse()], faint = m.log.some((e) => e.mine && gone(e));
    if (ui.hands.file && held.length) all.sort((a, b) => spot(a) - spot(b)); held = all.map((e) => e.id); // with a tool in hand nothing moves under it: new lines wait at the end
    rows(log, all, (e) => e.id, (e) => h('div', { class: 'row log-row', 'data-use': `entry:${e.id}`, 'data-hint': e.mine && !gone(e) ? 'Your line. Use eraser on it' : e.from ? 'Click: show this address on the map' : '', on: { click: () => { if (e.mine && !gone(e)) { ui.hint('Your line. Take eraser, then click the line', 'no'); return; } if (e.from) { host.sound.ui('click'); ui.mark(e.from); } } } }, h('i', { class: 'prog del' }), h('span', { class: 'mono l-t' }), h('span', { class: 'mono l-a' }), h('span', { class: 'grow' }), h('span', { class: 'tag' })), (el, e) => {
      const r = host.w.running.find((x) => x.t === 'wipe' && x.entry === e.id), c = el.children; (c[0] as HTMLElement).style.width = `${(r?.progress ?? 0) * 100}%`;
      text(c[1]!, host.sim.date(host.w, e.at).slice(5, 19)); text(c[2]!, e.from ? ui.address(e.from) : 'local'); text(c[3]!, e.text); text(c[4]!, r ? left(r.left) : mine.includes(e) ? 'YOU' : e.mine ? 'was yours' : ''); cls(el, 'mine', mine.includes(e)); cls(el, 'blank', gone(e));
    });
    text(logNote, mine.length ? 'Your line is in this log. Somebody will read it.' : faint ? 'Your line is gone. The empty place stays, and somebody may wonder.' : 'No line of yours in this log.'); cls(logNote, 'clean', !mine.length);
  }

  // ------------------------------------------------------------ notice, store, board
  const notice = h('div', { class: 'notice' }), shop = h('div', { class: 'notice' });
  const pages: Record<PageId, HTMLElement> = { notice, signin: sign, files, helm: h('div', { class: 'p-helm' }, state, helmNone, helm), log: logPage, store: shop, board: shop };

  return {
    el, title: () => machine()?.name ?? 'NO LINK',
    update(dt) {
      const l = link(), m = machine(); if (!l || !m) return;
      if ((slow -= dt) <= 0) { slow = 0.25; info = host.sim.route(host.w, l.route); }
      route(l); const n = l.route.length - 1, up = l.up >= n; cls(el, 'up', up);
      if (lastMachine !== m.id) { lastMachine = m.id; user = ''; field.value = ''; openSig = ''; el.style.setProperty('--tint', m.tint); }
      if (!up) { const next = host.w.nodes.find((k) => k.id === l.route[l.up + 1]); if ((quick -= dt) <= 0) { quick = 0.05; dial.replaceChildren(h('b', { class: 'mono' }, `${l.up} / ${n}`), h('span', {}, `Dialling ${next?.name ?? ''}`), h('span', { class: 'dim mono' }, ui.address(l.route[l.up + 1] ?? l.machine)), h('div', { class: 'bar' }, h('i', { style: { width: `${(l.up + l.dialling) / n * 100}%` } }))); } text(name, m.name); text(owner, m.owner); return; }
      stay -= dt; deny -= dt; const page: PageId = stay > 0 ? 'signin' : l.page;
      if (lastPage !== page) { lastPage = page; body.replaceChildren(pages[page]); quick = 0; openSig = ''; ui.hands.wanted = null; if (!ui.hands.file) ui.hint(null); }
      if (page === 'signin') signin(l, m, dt);
      if ((quick -= dt) > 0) return; quick = 0.1;
      text(name, m.name); text(owner, m.owner); text(who, l.user ?? (m.open ? 'open to all' : 'not signed in')); cls(who, 'white', !!l.user);
      const holds = host.w.running.some((r) => r.t === 'bypass' && r.held), g: [string, boolean][] = []; if (m.watch) g.push([l.masked > 0 ? `watched ${m.watch}, masked ${Math.ceil(l.masked)} s` : `watched ${m.watch}`, l.masked > 0]); if (m.lock) g.push([holds ? 'lock held open' : `lock ${m.lock}`, holds]);
      rows(guards, g, (x) => x[0].slice(0, 4), () => h('span'), (e, x) => { text(e, x[0]); cls(e, 'ok', x[1]); });
      for (const b of tabs.children as HTMLCollectionOf<HTMLElement>) { const p = b.dataset.page as PageId, no = host.why({ t: 'page', page: p }); cls(b, 'sel', page === p); cls(b, 'off', no !== null && l.page !== p); cls(b, 'gone', p === 'notice' && !m.notice || p === 'signin' && m.open || (p === 'store' || p === 'board') && !m.pages?.includes(p) && l.page !== p); b.dataset.hint = no ?? `Show ${b.firstChild!.textContent}`; }
      if (l.page === 'files') filesPage(l, m); else if (l.page === 'helm') helmPage(m); else if (l.page === 'log') logs(m);
      else if (l.page === 'notice') text(notice, m.notice);
      else if (l.page === 'store' || l.page === 'board') { if (!shop.dataset.for || shop.dataset.for !== l.page) { const p = l.page; shop.dataset.for = p; shop.replaceChildren(h('p', {}, m.notice), h('button', { class: 'btn go', on: { click: () => ui.go(p) } }, p === 'store' ? 'OPEN THE STORE' : 'OPEN THE BOARD')); } }
      if (ui.hands.file) ui.hands.mark();
    },
    event(e) { if (e.t === 'opened' && lastPage === 'signin') stay = 0.75; else if (e.t === 'denied') { deny = 1.6; host.sound.ui('no'); } else if (e.t === 'hung-up' || e.t === 'link-lost') { stay = 0; lastPage = ''; lastMachine = ''; } },
    shown(on) { if (!on) ui.hands.wanted = null; },
  };
};
