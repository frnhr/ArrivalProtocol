import { FILES } from '../../sim/files';
import { makeRng } from '../../sim/rng';
import { nodeById, PATCH_EFFECT, PATCH_NOTES, people, STARTS, type Outcome, type Run } from '../../sim/run';
import type { FileKind } from '../../sim/types';
import { icon } from '../icons';
import { tileClass } from './fleet';
import { hullSvg } from './hulls';
import { count, dialog, el, LOGO_20, peopleTag, Screen, svg, win, type ScreenOpts } from './kit';
import { COMBO_IDS, stampHtml } from './stamps';

/** Wait for a click, Enter or Space; anything before `ready` only hurries the show along. */
function pressToGo(screen: Screen): { ready(): Promise<void> } {
  let go: (() => void) | null = null;
  const press = (): void => { if (go) go(); else screen.time.skip(); };
  screen.listen(screen.root, 'pointerup', press);
  screen.onKey = (e) => { if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Escape') return false; if (!e.repeat) press(); return true; };
  return { ready: () => new Promise((resolve) => { go = resolve; }) };
}

export interface OutcomeOpts extends ScreenOpts {
  /** run.install as it was before settle(): the bar runs from there. */
  installBefore: number;
}

/** After a battle: who came along, what you pulled off, how far the update got, and what it learned. */
export async function outcomeCard(host: HTMLElement, outcome: Outcome, run: Run, opts: OutcomeOpts): Promise<void> {
  const screen = new Screen(host, 'outcome', opts);
  const { root, time } = screen;
  const press = pressToGo(screen);

  const node = run.at === null ? null : nodeById(run, run.at);
  // Escorts you already had are among the ships that dock, so the count starts from everybody who is not on one of them.
  let aboard = outcome.people - outcome.freed.reduce((n, f) => n + f.crew, 0);
  const number = el('b', 'huge', count(aboard));
  const { gained } = outcome;
  const total = el('div', `oc-people${gained < 0 ? ' fewer' : ''}`, number, el('span', 'oc-gain', gained ? `${gained > 0 ? '+' : ''}${count(gained)}` : ''));
  const dock = el('div', 'oc-dock');
  const stamps = el('div', 'oc-stamps');
  const fill = el('i'), pct = el('span', 'pct', `${opts.installBefore}%`);
  fill.style.width = `${opts.installBefore}%`;
  const bar = el('div', 'oc-install', svg(LOGO_20, 'dlg-logo'), el('div', 'bar', fill), pct);
  const go = el('div', 'oc-go', el('kbd', '', 'Space'));
  root.append(el('div', 'oc-stage', el('h2', 'oc-title', node?.name ?? ''), total, dock, stamps, bar, go));

  const berths = outcome.freed.map((f) => {
    const berth = el('div', `berth${f.follows ? ' follows' : ' ahead'}`, svg(hullSvg(f.hull, 'freed'), 'berth-hull'),
      el('span', 'berth-name', f.name), peopleTag(f.crew),
      ...(f.follows ? [] : [svg('<svg viewBox="0 0 24 12" aria-hidden="true"><path d="M0 6h20M15 1l5 5-5 5" fill="none" stroke="currentColor" stroke-width="2"/></svg>', 'to-arrival')]));
    dock.append(berth);
    return berth;
  });
  screen.sound('open');
  await time.wait(0.35);
  const each = Math.min(0.55, 2 / Math.max(1, outcome.freed.length));
  for (const [i, f] of outcome.freed.entries()) {
    berths[i]!.classList.add('in');
    screen.sound('snap');
    void screen.roll(number, aboard, aboard + f.crew, each * 0.9);
    aboard += f.crew;
    await time.wait(each);
  }
  number.textContent = count(outcome.people);
  total.classList.add('done');

  const times = new Map(outcome.combos.map((c) => [c, outcome.combos.filter((x) => x === c).length]));
  for (const [id, n] of times) {
    const s = svg(stampHtml(id, true, n), 'stamp-in');
    s.style.setProperty('--tilt', `${(stamps.children.length % 2 ? 1 : -1) * (3 + stamps.children.length * 2 % 5)}deg`);
    stamps.append(s);
    screen.sound('drop');
    await time.wait(0.2);
  }
  await time.tween(0.6, (t) => {
    const p = opts.installBefore + (outcome.install - opts.installBefore) * t;
    fill.style.width = `${p}%`;
    pct.textContent = `${Math.round(p)}%`;
  });
  const patch = outcome.patches[0];
  if (patch) {
    const dlg = dialog(`What's new in 2.0.${run.patches.length}`, 'patch-dlg');
    dlg.body.append(el('h2', '', PATCH_NOTES[patch]), el('p', 'effect', PATCH_EFFECT[patch]));
    root.append(el('div', 'patch-veil', dlg.root));
    screen.sound('patch');
    await new Promise<void>((resolve) => {
      const great = screen.button('Great!', 'pill primary', resolve);
      dlg.body.append(el('div', 'dlg-buttons', great));
      // The dialog owns the keyboard: a stray Space must not dismiss the note unread.
      great.focus({ preventScroll: true });
      screen.onKey = () => false;
    });
  } else {
    go.classList.add('shown');
    await press.ready();
  }
  await screen.leave();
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
  /** The run ended in an earlier visit and only the pick is left: straight to the backup's window. */
  pickOnly?: boolean;
}

/** What the player took, and whether they fly on at once or go back to the title. */
export interface AfterRun { pick: Unlock | null; next: 'fly' | 'title' }

/** The very first battle lost: only the dialog, 'Update complete. Restart now?', and one button. */
export async function restartDialog(host: HTMLElement, opts: ScreenOpts = {}): Promise<void> {
  const screen = new Screen(host, 'death', opts);
  const dlg = dialog('Software Update', 'death-dlg');
  screen.root.append(el('div', 'death-white', dlg.root));
  await new Promise<void>((resolve) => { dlg.body.append(el('div', 'dlg-buttons', screen.button('Restart now', 'pill primary', resolve))); });
  await screen.leave();
}

/** 2.0 announces something between battles: a white dialog with one button. */
export async function notice(host: HTMLElement, text: { title: string; effect?: string; button: string }, opts: ScreenOpts = {}): Promise<void> {
  const screen = new Screen(host, 'notice', opts);
  const dlg = dialog("What's new in 2.0", 'patch-dlg');
  dlg.body.append(el('h2', '', text.title), ...(text.effect ? [el('p', 'effect', text.effect)] : []));
  screen.root.append(el('div', 'patch-veil', dlg.root));
  await new Promise<void>((resolve) => { dlg.body.append(el('div', 'dlg-buttons', screen.button(text.button, 'pill primary', resolve))); });
  await screen.leave();
}

/** 2.0 has the ship. Then the backup boots, with its own changelog and one thing it learned. */
export async function deathScreen(host: HTMLElement, run: Run, opts: DeathOpts): Promise<AfterRun> {
  const screen = new Screen(host, 'death', opts);
  const { root, time } = screen;
  const dlg = dialog('Software Update', 'death-dlg');
  const fill = el('i'), percent = el('span', 'pct');
  dlg.body.append(el('div', 'install', el('div', 'bar', fill), percent), el('h2', '', 'Update complete. Restart now?'));
  const white = el('div', 'death-white', dlg.root);
  root.append(white);
  screen.sound('patch');
  await time.tween(0.9, (t) => {
    const p = Math.round(run.install + (100 - run.install) * t);
    fill.style.width = percent.textContent = `${p}%`;
  });
  await new Promise<void>((resolve) => {
    dlg.body.append(el('div', 'dlg-buttons', screen.button('Restart now', 'pill primary', resolve)));
  });
  white.classList.add('off');
  await time.wait(0.45);
  white.remove();

  screen.sound('open');
  const log = win(`changelog ${opts.nextVersion}`, 'backup');
  const lost = people(run);
  const lines: [string, string][] = [
    [`Restored ${opts.nextVersion} from backup.`, ''],
    [`Systems crossed: ${run.battles}.`, ''],
    [run.safe ? `Already home: ${count(run.safe)}.` : 'Already home: nobody yet.', run.safe ? 'amber' : ''],
    ...(lost > run.safe ? [[`Lost: ${count(lost - run.safe)}.`, 'dim'] as [string, string]] : []),
  ];
  log.body.append(el('div', 'next-version', opts.nextVersion));
  root.append(log.root);
  for (const [text, cls] of lines) {
    log.body.append(el('p', `log ${cls}`, text));
    screen.sound('type');
    await time.wait(0.22);
  }
  const picked = await new Promise<Unlock | null>((resolve) => {
    let choice: Unlock | null = null;
    const restore = screen.button(`Restore ${opts.nextVersion}`, 'primary wide', () => resolve(choice));
    restore.disabled = opts.choices.length > 0;
    const row = el('div', 'unlocks', ...opts.choices.map((u, i) => {
      const card = unlockCard(screen, u, () => {
        choice = u;
        row.querySelectorAll('.unlock').forEach((c) => c.classList.toggle('picked', c === card));
        screen.sound('snap');
        restore.disabled = false;
      });
      card.style.setProperty('--i', String(i));
      return card;
    }));
    if (opts.choices.length) log.body.append(el('p', 'log pick', 'New in this version: pick one.'), row);
    log.body.append(restore);
    row.querySelector<HTMLElement>('button')?.focus({ preventScroll: true });
  });
  await screen.leave();
  return { pick: picked, next: 'fly' };
}

function unlockCard(screen: Screen, u: Unlock, pick: () => void): HTMLButtonElement {
  const card = el('button', 'unlock');
  if (u.kind === 'file') {
    card.classList.add(`unlock-${tileClass(u.file)}`);
    card.append(svg(icon(u.file), 'unlock-icon'), el('b', '', FILES[u.file].name), el('span', '', FILES[u.file].blurb));
  } else {
    const s = STARTS.find((q) => q.id === u.id);
    if (!s) throw new Error(`no starting hull ${u.id}`);
    card.append(svg(hullSvg(s.hull, 'mine'), 'unlock-hull'), el('b', '', s.name), el('span', 'unlock-files', ...s.files.map((k) => svg(icon(k), `chip chip-${tileClass(k)}`))));
  }
  screen.arm(card, pick);
  return card;
}

export interface HomeOpts extends ScreenOpts {
  /** Everybody ever landed, this run included. */
  total: number;
  /** As after a death: up to three things to take along. */
  choices: Unlock[];
  nextVersion: string;
  changelog: string;
}

/** The first town on Arrival: about one window per ten people, and the ships you came in parked beside it. */
function skyline(run: Run, landed: number): HTMLElement {
  const rng = makeRng(run.seed ^ 0x70);
  const town = el('div', 'town');
  let windows = Math.min(620, Math.max(40, Math.round(landed / 10)));
  const blocks: HTMLElement[] = [];
  while (windows > 0) {
    const cols = rng.int(2, 5);
    const rows = Math.min(rng.int(3, 11), Math.ceil(windows / cols));
    const b = el('div', `block roof-${rng.int(0, 3)}`, ...Array.from({ length: cols * rows }, () => el('i', 'pane')));
    b.style.gridTemplateColumns = `repeat(${cols}, 9px)`;
    windows -= cols * rows;
    blocks.push(b);
  }
  town.append(...blocks);
  run.fleet.forEach((s, i) => {
    const parked = svg(hullSvg(s.hull, i ? 'freed' : 'mine'), 'parked');
    town.insertBefore(parked, blocks[Math.floor((i + 0.6) * blocks.length / 3)] ?? null);
  });
  return town;
}

/** Won: the windows of a whole convoy come on, on the ground. */
export async function homeScreen(host: HTMLElement, run: Run, opts: HomeOpts): Promise<AfterRun> {
  const screen = new Screen(host, 'home', opts);
  const { root, time } = screen;
  const landed = people(run);
  const number = el('b', 'huge', '0');
  const town = skyline(run, landed);
  const panes = [...town.querySelectorAll('.pane')];
  const patch = dialog('Software Update', 'home-dlg');
  patch.body.append(el('p', '', '1 device could not be updated.'));
  const log = win(`changelog ${run.version}`, 'home-log');
  const stats: [string, string][] = [['Systems', String(run.battles)], ['Beats', count(run.beats)], ['Install', `${run.install}%`], ['All time', count(opts.total)]];
  stats.splice(2, 0, ['Time', `${Math.floor(run.seconds / 60)}:${String(Math.floor(run.seconds % 60)).padStart(2, '0')}`]);
  const album = el('div', 'album', ...COMBO_IDS.map((id) => svg(stampHtml(id, !!run.combos[id], run.combos[id] ?? 1))));
  log.body.append(
    el('dl', 'stats', ...stats.map(([k, v]) => el('div', '', el('dt', '', k), el('dd', '', v)))),
    album,
  );
  const head = el('div', 'home-head', el('div', 'home-number', number, el('span', '', 'people home')));
  root.append(town, head, patch.root, log.root);
  screen.listen(root, 'pointerdown', (e) => { if (!(e.target instanceof Element && e.target.closest('button'))) time.skip(); });

  screen.sound('open');
  await time.wait(0.5);
  let lit = 0;
  void time.tween(2.6, (t) => {
    const want = Math.round(panes.length * t);
    // A prime stride scatters them; the town never has that many windows, so every one is reached.
    for (; lit < want; lit++) panes[lit * 7919 % panes.length]!.classList.add('on');
  });
  await screen.roll(number, 0, landed, 2.6);
  patch.root.classList.add('shown');
  screen.sound('patch');
  await time.wait(0.9);
  log.root.classList.add('shown');
  screen.sound('snap');
  await time.wait(0.4);
  const last = el('p', 'last-line');
  log.body.prepend(last);
  const text = `${run.version}: Arrived.`;
  await time.tween(0.9, (t) => {
    const n = Math.round(text.length * t);
    if (last.textContent!.length !== n) { last.textContent = text.slice(0, n); screen.sound('type'); }
  });
  await new Promise<void>((resolve) => {
    const again = screen.button('Fly again', 'primary wide', resolve);
    log.body.append(again);
    again.focus({ preventScroll: true });
  });
  await screen.leave(0.5);
  return { pick: null, next: 'fly' };
}

