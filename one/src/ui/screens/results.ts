import './results.css';
import { FILES } from '../../sim/files';
import { COLS, nodeById, PATCH_EFFECT, PATCH_FOR, PATCH_NOTES, people, STARTS, type Outcome, type Run } from '../../sim/run';
import type { ComboId, FileKind, HullKind, PatchId } from '../../sim/types';
import { icon } from '../icons';
import { ahead } from './ahead';
import { ease } from './clock';
import { fileKey } from './files';
import { tileClass } from './fleet';
import { hullSvg } from './hulls';
import { count, dialog, el, LOGO_20, peopleTag, Screen, svg, win, type ScreenOpts, type Win } from './kit';
import { STAMPS, stampHtml } from './stamps';

const isPress = (e: KeyboardEvent): boolean => e.key === 'Enter' || e.key === ' ';

/** Wait for a click anywhere, Enter, Space or Esc; anything before `ready` only hurries the show along. */
function pressToGo(screen: Screen): { ready(): Promise<void> } {
  let go: (() => void) | null = null;
  const press = (): void => { if (go) go(); else screen.time.skip(); };
  screen.listen(screen.root, 'pointerup', press);
  screen.onKey = (e) => { if (!isPress(e) && e.key !== 'Escape') return false; if (!e.repeat) press(); return true; };
  // The pause keeps a double press from closing something that has only just appeared.
  return { ready: () => new Promise((resolve) => { setTimeout(() => { go = resolve; }, 250); }) };
}

interface Picture { root: HTMLElement; show(files: readonly FileKind[]): void }
/** The flat stand-in at once, the lit 3D model as soon as there is a picture of it. `show` again when files changed. */
function picture(opts: ScreenOpts, flat: HTMLElement, hull: HullKind, side: 'mine' | 'freed' | 'grey', files: readonly FileKind[]): Picture {
  const root = el('span', 'pic', flat);
  let asked = 0;
  const show = (now: readonly FileKind[]): void => {
    const turn = ++asked;
    void opts.portrait?.(hull, now, side).then(async (url) => {
      const img = new Image();
      img.alt = '';
      img.draggable = false;
      img.src = url;
      await img.decode();
      if (turn !== asked) return;
      root.replaceChildren(img);
    }).catch((error: unknown) => console.warn(`no portrait of ${hull}`, error));    // the drawing stays
  };
  show(files);
  return { root, show };
}
const ship = (opts: ScreenOpts, hull: HullKind, side: 'mine' | 'freed', files: readonly FileKind[]): Picture => picture(opts, svg(hullSvg(hull, side), 'flat'), hull, side, files);

export interface OutcomeOpts extends ScreenOpts {
  /** run.install as it was before settle(): the bar runs from there. */
  installBefore: number;
}

/** After a battle, along the bottom of its replay: who came along, what you pulled off, what the update learned. */
export async function outcomeCard(host: HTMLElement, outcome: Outcome, run: Run, opts: OutcomeOpts): Promise<void> {
  const screen = new Screen(host, 'outcome', opts);
  const { root, time } = screen;
  const press = pressToGo(screen);
  const { gained, gift, lost } = outcome;

  // Escorts you already had are among the ships that dock, so the count starts from everybody who is not on one of them.
  let aboard = outcome.people - outcome.freed.reduce((n, f) => n + f.crew, 0);
  const number = el('b', 'huge', count(aboard));
  const total = el('div', 'oc-total', el('h2', 'oc-title', run.at === null ? '' : nodeById(run, run.at).name),
    el('div', 'oc-people', number),
    ...(gained || !lost ? [el('p', `oc-gain${gained < 0 ? ' fewer' : ''}`, gained ? `${gained > 0 ? '+' : ''}${count(gained)}` : '')] : []));
  // The dead are counted: windows, as people are written everywhere, that go out one by one.
  const dead = lost ? Array.from({ length: Math.min(12, Math.max(3, Math.round(Math.sqrt(lost / 15)))) }, () => el('i')) : [];
  if (lost) total.append(el('p', 'oc-lost', el('span', 'went', ...dead), `${count(lost)} lost`));
  const dock = el('div', 'oc-dock'), stamps = el('div', 'oc-stamps');
  const strip = el('div', 'oc-strip', total, dock, stamps);
  const pct = el('span', 'pct'), tip = el('div', 'oc-tip', svg(LOGO_20, 'dlg-logo'), pct), bar = el('div', 'oc-install', el('i'), tip);
  const install = (p: number): void => { bar.style.setProperty('--p', `${p}%`); pct.textContent = `${Math.round(p)}%`; };
  install(opts.installBefore);
  const go = el('div', 'oc-go', el('kbd', '', 'Space'), 'continue');
  root.append(strip, go, bar);

  // The ship with the gift may be the one you left in.
  const docking = outcome.freed.map((f, i) => ({ ...f, files: f.follows ? run.fleet[i + 1]?.files ?? [] : [], mine: false }));
  const own = run.fleet[0];
  if (gift && own && !docking.some((d) => d.name === gift.ship)) docking.push({ ...own, crew: 0, follows: true, mine: true });
  const share = (d: typeof docking[number]): number => (gift?.ship === d.name ? 1.5 : d.follows ? 1 : 0.68);
  dock.style.setProperty('--n', String(Math.max(3, docking.reduce((n, d) => n + share(d), 0))));
  dock.classList.toggle('parting', docking.some((d) => !d.follows));
  const parting = outcome.freed.reduce((n, d) => n + (d.follows ? 0 : d.crew), 0);
  if (parting) ahead.set(run, parting);
  const berths = docking.map((d) => {
    const bare = gift?.ship === d.name ? without(d.files, gift.files) : d.files;
    const pic = ship(opts, d.hull, d.mine ? 'mine' : 'freed', bare);
    const berth = el('div', `berth${d.follows ? '' : ' ahead'}`, pic.root, el('span', 'berth-name', d.name), ...(d.mine ? [] : [peopleTag(d.crew)]),
      ...(d.follows ? [] : [el('span', 'to-arrival', el('span', '', 'to '), 'Arrival')]));
    berth.style.setProperty('--share', String(share(d)));
    dock.append(berth);
    return { berth, pic };
  });
  screen.sound('open');
  await time.wait(0.15);
  const each = Math.min(0.2, 0.75 / Math.max(1, docking.length));
  for (const [i, d] of docking.entries()) {
    berths[i]!.berth.classList.add('in');
    screen.sound('snap');
    if (d.crew) void screen.roll(number, aboard, aboard + d.crew, each * 0.9);
    aboard += d.crew;
    await time.wait(each);
  }
  number.textContent = count(outcome.people);
  total.classList.add('done');
  if (lost) await goDark(screen, dead);

  const at = gift ? docking.findIndex((d) => d.name === gift.ship) : -1;
  if (gift && at >= 0) await build(screen, berths[at]!.berth, berths[at]!.pic, docking[at]!.files, gift.files);

  void time.tween(0.45, (t) => install(opts.installBefore + (outcome.install - opts.installBefore) * ease.out(t)));
  const times = new Map(outcome.combos.map((c) => [c, outcome.combos.filter((x) => x === c).length]));
  stamps.classList.toggle('many', times.size > 3);
  for (const [id, n] of times) {
    const s = svg(stampHtml(id, n), 'stamp-in');
    s.style.setProperty('--tilt', `${(stamps.children.length % 2 ? 1 : -1) * (2 + stamps.children.length * 2 % 5)}deg`);
    stamps.append(s);
    screen.sound('drop');
    await time.wait(0.1);
  }
  await time.wait(0.2);
  if (outcome.patches.length) {
    strip.classList.add('noted');
    root.append(el('div', 'rim'), patchNotes(run, outcome.patches));
    screen.sound('patch');
    setTimeout(() => { if (root.isConnected) screen.sound('drop'); }, 750);       // the band lands on the stamp
  } else go.classList.add('shown');
  await press.ready();
  await screen.leave();
}

/** `files` before the crew of a rescued ship built `gift` in. */
function without(files: readonly FileKind[], gift: readonly FileKind[]): FileKind[] {
  const out = files.slice();
  for (const kind of gift) { const i = out.indexOf(kind); if (i >= 0) out.splice(i, 1); }
  return out;
}

/** The grateful crew's present: one machine after the other comes down on the deck. */
async function build(screen: Screen, berth: HTMLElement, pic: Picture, files: readonly FileKind[], gift: readonly FileKind[]): Promise<void> {
  const row = el('div', 'gift');
  row.dataset.theme = 'freed';
  berth.append(row);
  for (const [i, kind] of gift.entries()) {
    const machine = fileKey(kind);
    row.append(machine);
    if (!screen.reduced) {
      machine.animate([{ translate: '0 -260px', scale: 1.7, opacity: 0 }, { opacity: 1, offset: 0.3 }, { translate: '0 0', scale: 1 }], { duration: 230, easing: 'cubic-bezier(.6,0,1,.6)' });
      await screen.time.wait(0.22);
      pic.root.animate([{ translate: '0 0' }, { translate: '0 11px', rotate: '1.4deg' }, { translate: '0 -3px' }, { translate: '0 0' }], { duration: 300, easing: 'ease-out' });
    }
    machine.classList.add('landed-on');
    screen.sound('clang');
    pic.show(without(files, gift.slice(i + 1)));
    await screen.time.wait(0.2);
  }
  await screen.time.wait(0.6);                       // the prize of a whole region: nothing else moves while it is read
}

async function goDark(screen: Screen, windows: readonly HTMLElement[]): Promise<void> {
  await screen.time.wait(0.25);
  for (const w of windows) {
    w.classList.add('out');
    screen.sound('count');
    await screen.time.wait(0.09);
  }
}

/** 2.0 answers your favourite tricks: their stamps are bleached and struck through. */
function patchNotes(run: Run, patches: readonly PatchId[]): HTMLElement {
  const dlg = dialog(`What's new in 2.0.${run.patches.length}`, 'patch-dlg');
  for (const [i, patch] of patches.entries()) {
    const row = el('div', 'patch', stampStruck(trickBehind(run, patch)), el('div', 'patch-text', el('h2', '', PATCH_NOTES[patch]), el('p', 'effect', PATCH_EFFECT[patch])));
    row.style.setProperty('--i', String(i));
    dlg.body.append(row);
  }
  dlg.body.append(el('div', 'dlg-buttons', el('span', 'btn pill primary', 'Great!')));       // a press anywhere will do
  return el('div', 'patch-dock', dlg.root);
}
function stampStruck(id: ComboId): HTMLElement {
  return el('div', 'struck', svg(stampHtml(id), 'inked'), svg(stampHtml(id), 'bleached'), el('b', 'patched', 'PATCHED'));
}
/** The trick a patch answers: of those it covers, the one you used most. */
function trickBehind(run: Run, patch: PatchId): ComboId {
  const ids = (Object.keys(PATCH_FOR) as ComboId[]).filter((id) => PATCH_FOR[id] === patch);
  const top = ids.sort((a, b) => (run.combos[b] ?? 0) - (run.combos[a] ?? 0))[0];
  if (!top) throw new Error(`patch ${patch} answers no trick`);
  return top;
}

export type Unlock = { kind: 'file'; file: FileKind } | { kind: 'start'; id: string };
export interface DeathOpts extends ScreenOpts {
  /** Up to three; an empty list skips the pick. */
  choices: Unlock[];
  /** The version you come back as, e.g. "1.4". */
  nextVersion: string;
  /** What 'Copy changelog' puts on the clipboard; its first lines are also worth showing. */
  changelog: string;
  killer: string | null;             // "TWIN / gun.sys"
  lastCommand: string | null;        // "mv you.ai tug/"
  /** The best this player had done before this run. Leave it out as long as there is nothing to compare with. */
  best?: { home: number; systems: number };
  /** The run ended in an earlier visit and only the pick is left: straight to the backup's window. */
  pickOnly?: boolean;
}

/** What the player took, and whether they fly on at once or go back to the title. */
export interface AfterRun { pick: Unlock | null; next: 'fly' | 'title' }

/** All white: the bar runs full while `you.ai` is bleached out, then the one question 2.0 ever asks. */
async function updateComplete(screen: Screen, from: number): Promise<void> {
  const { time } = screen;
  const press = pressToGo(screen);
  const dlg = dialog('Software Update', 'death-dlg');
  const head = el('h2', '', 'Installing 2.0'), note = el('p', '', 'Removing you.ai'), percent = el('span', 'pct');
  const you = el('span', 'doomed', svg(icon('you')), svg(icon('you'), 'doomed-lit'));
  const restart = el('span', 'btn pill primary', 'Restart now');                               // a press anywhere will do
  dlg.body.append(el('div', 'doom', you, el('div', '', head, note)), el('div', 'install', el('div', 'bar', el('i')), percent), el('div', 'dlg-buttons', restart));
  const white = el('div', 'death-white', dlg.root);
  screen.root.append(white);
  screen.sound('patch');
  await time.wait(0.25);
  await time.tween(0.8, (t) => {
    dlg.root.style.setProperty('--p', String(t));
    const p = `${Math.round(from + (100 - from) * t)}%`;
    if (percent.textContent !== p) dlg.root.style.setProperty('--fill', percent.textContent = p);
  });
  head.textContent = 'Update complete. Restart now?';
  note.textContent = 'you.ai was removed.';
  dlg.root.classList.add('complete');
  screen.sound('snap');
  await press.ready();
  screen.sound('click');
}

/** The very first battle lost: only the dialog, 'Update complete. Restart now?', and one button. */
export async function restartDialog(host: HTMLElement, opts: ScreenOpts = {}): Promise<void> {
  const screen = new Screen(host, 'death', opts);
  await updateComplete(screen, 1);
  await screen.leave();
}

/** 2.0 announces something between battles: a white dialog with one button. */
export async function notice(host: HTMLElement, text: { title: string; effect?: string; button: string }, opts: ScreenOpts = {}): Promise<void> {
  const screen = new Screen(host, 'notice', opts);
  const press = pressToGo(screen);
  const dlg = dialog('Software Update', 'notice-dlg');
  dlg.body.append(el('h2', '', text.title), ...(text.effect ? [el('p', 'effect', text.effect)] : []), el('div', 'dlg-buttons', el('span', 'btn pill primary', text.button)));
  screen.root.append(dlg.root);
  screen.sound('patch');
  await press.ready();
  screen.sound('click');
  await screen.leave();
}

/** 2.0 has the ship. Then the backup boots: how it ended, and one new thing it learned. */
export async function deathScreen(host: HTMLElement, run: Run, opts: DeathOpts): Promise<AfterRun> {
  const screen = new Screen(host, 'death', opts);
  if (!opts.pickOnly) {
    await updateComplete(screen, run.install);
    const white = screen.root.firstElementChild!;
    white.classList.add('off');
    if (!screen.reduced) setTimeout(() => white.remove(), 420); else white.remove();
  }
  // Whoever was still aboard went down with you.
  const lost = run.lost + people(run) - run.safe;
  const line = (sign: '+' | '-', label: string, value: string, cls = '', ...more: HTMLElement[]): HTMLElement =>
    el('p', `log ${sign === '+' ? 'plus' : 'minus'}`, `${label} `, el('b', cls, value), ...more);
  /** One reason to fly again: it went further than ever, or there is a number to beat. */
  const against = (now: number, best: number | undefined): HTMLElement[] =>
    (best === undefined ? [] : now > best ? [el('span', 'best', 'best yet')] : [el('span', '', ` (best ${count(best)})`)]);
  const lines = [
    line('+', 'Restored:', `${opts.nextVersion} from backup`),
    ...(opts.killer ? [line('-', 'Updated by:', opts.killer, 'white')] : []),
    ...(opts.lastCommand ? [line('-', 'Last command:', opts.lastCommand)] : []),
    line('+', 'Systems crossed:', String(run.battles), '', ...against(run.battles, opts.best?.systems)),
    line('+', 'Already home:', run.safe ? count(run.safe) : 'nobody yet', run.safe ? 'amber' : '', ...against(run.safe, opts.best?.home)),
    ...(lost ? [line('-', 'Lost:', count(lost))] : []),
  ];
  const after = await backup(screen, opts, lines);
  await screen.leave();
  return after;
}

interface BackupOpts extends ScreenOpts { choices: Unlock[]; nextVersion: string; changelog: string }

/** The next version's own window: its log, the pick of three, and the way on. One click on a card picks it and flies. */
async function backup(screen: Screen, opts: BackupOpts, lines: HTMLElement[], next: AfterRun['next'] = 'fly'): Promise<AfterRun> {
  const { choices, nextVersion } = opts;
  const version = el('div', 'next-version', nextVersion);
  const w = win(`changelog ${nextVersion}`, 'backup');
  w.body.append(el('div', 'backup-head', version, el('div', 'log-lines', ...lines)));
  screen.sound('open');
  let armed = false;
  const picked = await new Promise<{ pick: Unlock | null; card: HTMLElement | null }>((resolve) => {
    const asked = (): string => (next === 'title' ? 'Pick one first, then the title.' : 'New in this version: pick one.');
    const ask = el('h2', 'pick-one', asked());
    const title = screen.button('Title', 'quiet', () => {
      if (!choices.length) { next = 'title'; resolve({ pick: null, card: null }); return; }
      // The pick is what the run was for: it comes first, wherever you go next.
      next = next === 'fly' ? 'title' : 'fly';
      title.setAttribute('aria-pressed', String(next === 'title'));
      ask.textContent = asked();
      ask.classList.remove('nudge');
      void ask.offsetWidth;
      ask.classList.add('nudge');
    });
    w.bar.append(copyButton(screen, opts.changelog), title);
    const cards = choices.map((u, i) => {
      const card = unlockCard(screen, opts, u, () => { if (armed) { armed = false; resolve({ pick: u, card }); } });
      card.style.setProperty('--i', String(i));
      return card;
    });
    if (cards.length) w.body.append(ask, el('div', 'unlocks', ...cards));
    else w.body.append(screen.button(`Restore ${nextVersion}`, 'primary wide', () => resolve({ pick: null, card: null })));
    screen.root.append(w.root);
    screen.onKey = (e) => {
      if (isPress(e)) return e.repeat;                                 // a held key must never pick
      const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      const at = cards.findIndex((c) => c === document.activeElement);
      if (!step || at < 0) return false;
      cards[(at + step + cards.length) % cards.length]!.focus();
      return true;
    };
    // Cards that are still being dealt do not take a press meant for the dialog before them.
    setTimeout(() => { armed = true; }, 420);
    (cards[0] ?? w.body.querySelector<HTMLElement>('.primary'))?.focus({ preventScroll: true });
    for (const [i, l] of lines.entries()) l.style.setProperty('--i', String(i));
  });
  screen.onKey = () => true;
  if (picked.card) await intoVersion(screen, w, picked.card, version);
  return { pick: picked.pick, next };
}

/** The picked card is folded into the version number. */
async function intoVersion(screen: Screen, w: Win, card: HTMLElement, version: HTMLElement): Promise<void> {
  screen.sound('snap');
  card.classList.add('picked');
  w.root.classList.add('taken');
  if (screen.reduced) return;
  const a = card.getBoundingClientRect(), b = version.getBoundingClientRect();
  const to = `translate(${b.x + b.width / 2 - a.x - a.width / 2}px, ${b.y + b.height / 2 - a.y - a.height / 2}px) scale(.12)`;
  await card.animate([{ transform: 'none' }, { transform: to, opacity: 0.6 }], { delay: 140, duration: 280, easing: 'cubic-bezier(.6,0,.9,.5)' }).finished;
  card.style.visibility = 'hidden';
  screen.sound('clang');
  await version.animate([{ scale: 1.35, filter: 'brightness(2)' }, { scale: 1, filter: 'none' }], { duration: 260, easing: 'ease-out' }).finished;
}

function unlockCard(screen: Screen, opts: ScreenOpts, u: Unlock, pick: () => void): HTMLButtonElement {
  const card = el('button', 'unlock');
  if (u.kind === 'file') {
    const { name, blurb } = FILES[u.file];
    card.classList.add(`unlock-${tileClass(u.file)}`);
    // The machine itself, as it floats in space; its sign next to the name, because that is how folders show it.
    card.append(picture(opts, svg(icon(u.file), 'flat glyph'), 'loose', 'grey', [u.file]).root, el('b', '', svg(icon(u.file), 'file-sign'), name), el('span', 'blurb', blurb));
  } else {
    const s = STARTS.find((q) => q.id === u.id);
    if (!s) throw new Error(`no starting hull ${u.id}`);
    card.append(ship(opts, s.hull, 'mine', s.files).root, el('b', '', s.name),
      el('span', 'blurb', 'A new ship to start in.', el('span', 'unlock-files', ...s.files.map((k) => svg(icon(k), `chip chip-${tileClass(k)}`)))));
  }
  screen.arm(card, pick);
  card.addEventListener('pointerenter', () => card.focus({ preventScroll: true }));
  return card;
}

function copyButton(screen: Screen, text: string): HTMLButtonElement {
  let back = 0;
  const b = screen.button('Copy changelog', 'quiet copy', () => {
    void copyText(text).then((ok) => {
      b.textContent = ok ? 'Copied' : 'Not allowed';
      clearTimeout(back);
      back = window.setTimeout(() => { b.textContent = 'Copy changelog'; }, 1000);
    });
  });
  return b;
}
/** The clipboard needs a secure page and permission; the old way of selecting a hidden text still works without. */
async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const from = document.activeElement;
    const area = el('textarea', 'offscreen');
    area.value = text;
    document.body.append(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    if (from instanceof HTMLElement) from.focus({ preventScroll: true });
    return ok;
  }
}

export interface HomeOpts extends ScreenOpts {
  /** Everybody ever landed, this run included. */
  total: number;
  /** As after a death: up to three things to take along. */
  choices: Unlock[];
  nextVersion: string;
  changelog: string;
  /** Another run waits on the title, so the way on is not a new flight. */
  waiting?: boolean;
}

/** Won: dawn on Arrival, your ships on the ground, everybody counted. Then the same pick as after a death. */
export async function homeScreen(host: HTMLElement, run: Run, opts: HomeOpts): Promise<AfterRun> {
  const screen = new Screen(host, 'home', opts);
  const { root, time } = screen;
  const landed = people(run);
  const number = el('b', 'huge', '0');
  const fleet = el('div', 'home-fleet', ...run.fleet.map((s, i) => {
    const e = el('div', `parked${i ? '' : ' mine'}`, ship(opts, s.hull, i ? 'freed' : 'mine', s.files).root, el('span', 'berth-name', s.name));
    e.style.setProperty('--i', String(i));
    return e;
  }));
  const reply = dialog('Software Update', 'home-dlg');
  reply.body.append(el('p', '', '1 device could not be updated.'));
  const seconds = Math.floor(run.seconds);
  const stats: [string, string][] = [
    ['Systems', String(COLS)],                                         // all of them, Arrival included, as in the changelog
    ['Beats', count(run.beats)], ['Time', `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`], ['Lost', count(run.lost)], ['Home, all time', count(opts.total)],
  ];
  const found = (Object.entries(run.combos) as [ComboId, number][]).sort((a, b) => b[1] - a[1]);
  const last = el('h2', 'last-line'), ways = el('div', 'home-ways');
  const strip = el('div', 'home-strip',
    el('div', '', last, el('dl', 'stats', ...stats.map(([k, v]) => el('div', '', el('dt', '', k), el('dd', '', v))))),
    el('div', 'album', ...found.map(([id, n]) => { const s = svg(stampHtml(id, n)); s.title = STAMPS[id].name; return s; })), ways);
  root.append(el('div', 'home-head', number, el('span', '', 'people home')), reply.root, el('div', 'home-ground', fleet, strip));

  let ready = false;
  const hurry = (): void => { if (!ready) time.skip(); };
  screen.listen(root, 'pointerdown', hurry);
  screen.onKey = (e) => { if (!isPress(e) || (ready && !e.repeat)) return false; if (!e.repeat) hurry(); return true; };

  screen.sound('open');
  await time.wait(0.4);
  await screen.roll(number, 0, landed, 2.4);
  reply.root.classList.add('shown');
  screen.sound('patch');
  await time.wait(0.8);
  strip.classList.add('shown');
  const text = `${run.version}: Arrived.`;
  await time.tween(0.6, (t) => {
    const n = Math.round(text.length * t);
    if (last.textContent!.length !== n) { last.textContent = text.slice(0, n); screen.sound('type'); }
  });
  const next = await new Promise<AfterRun['next']>((resolve) => {
    const again = screen.button(opts.waiting ? 'Continue' : 'Fly again', 'primary', () => resolve('fly'));
    ways.append(again, copyButton(screen, opts.changelog), screen.button('Title', 'quiet', () => resolve('title')));
    again.focus({ preventScroll: true });
    ready = true;
  });
  let after: AfterRun = { pick: null, next };
  if (opts.choices.length) {
    root.classList.add('picking');
    after = await backup(screen, opts, [], next);
  }
  await screen.leave(0.5);
  return after;
}
