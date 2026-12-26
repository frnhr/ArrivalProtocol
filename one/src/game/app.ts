import { opener } from '../sim/encounters';
import { preview } from '../sim/preview';
import { makeRng } from '../sim/rng';
import {
  BETA_NOTES, installAfter, LOOT, newRun, nodeById, openNode, people, REGION_OF, REGIONS, settle, STARTS, UNLOCKABLE, type MapNode, type Run, type Ship,
} from '../sim/run';
import { bodyById, findFile, isWhite } from '../sim/step';
import type { State } from '../sim/types';
import { createSound } from '../audio';
import { createStage, type StageHandle } from '../render/stage';
import { createBattleUi } from '../ui/battle';
import {
  closeScreens, deathScreen, homeScreen, mapScreen, notice, openingFilm, outcomeCard, pauseMenu, restartDialog, settingsPanel, showMuted, titleScreen,
  type AfterRun, type ScreenOpts, type Unlock,
} from '../ui/screens';
import { runBattle, type Battle, type Moment } from './battle';
import type { Hint, Sound } from './contracts';
import {
  clearRun, eraseAll, found, further, isMetaKey, loadMeta, loadRun, mergeMeta, saveMeta, saveRun, savesHold, versionOf, type Fight, type Meta, type Pending,
  type SavedRun, type Slot,
} from './save';
import { changelog } from './share';

const SILENT: Sound = { unlock() {}, events() {}, frame() {}, scene() {}, ui() {}, setVolume() {} };
/** How bright the world stays under a screen. */
const UNDER_OUTCOME = 0.7, UNDER_MENU = 0.55;
/** Seconds before the ghost hand helps: at first, after a lost opening battle, and in the second battle. */
const HINT_FIRST = 3.5, HINT_RETRY = 0.8, HINT_SECOND = 12;
const MAX_BETA = 3;
/** Where others find the game. Inside a page that embeds it nobody can use the address. */
const whereItIs = window.top === window ? location.origin + location.pathname : null;

type Next = AfterRun['next'];

/** Everybody on your side of a battle: your own crew and the ships you freed. */
const aboard = (s: State): number => s.bodies.reduce((n, b) => n + (b.freed || b.id === s.youBody ? b.crew : 0), 0);

/** The whole game from the title on. Never returns: every run ends back at the update dialog. */
export async function play(host: HTMLElement): Promise<never> {
  const meta: Meta = loadMeta();
  const stage = createStage(host);
  debug.stage = stage;
  debug.meta = meta;
  if (new URLSearchParams(location.search).has('nopaint')) stage.paint = false;
  const ui = createBattleUi(host, stage);
  const screens = document.createElement('div');
  screens.style.cssText = 'position:absolute;inset:0;pointer-events:none';
  screens.className = 'screens';
  host.append(screens);
  const sound = createSound();
  let current: Battle | null = null;

  // ------------------------------------------------------------ settings, sound and light

  function applySettings(): void {
    const s = meta.settings;
    stage.setQuality(s.quality);
    stage.setReducedMotion(s.reducedMotion);
    ui.setReducedMotion(s.reducedMotion);
    ui.setMuted(s.muted);
    showMuted(s.muted);
    sound.setVolume(s.muted ? 0 : s.music, s.muted ? 0 : s.effects);
  }
  function toggleMute(): boolean {
    meta.settings = { ...meta.settings, muted: !meta.settings.muted };
    applySettings();
    saveMeta(meta);
    return meta.settings.muted;
  }
  const opts = (): ScreenOpts => ({ onSound: (name) => sound.ui(name), reducedMotion: meta.settings.reducedMotion, portrait: stage.portrait });

  let light = 1;
  /** Turn the world down under a screen for as long as it is up. */
  async function under<T>(level: number, screen: () => Promise<T>): Promise<T> {
    const before = light;
    stage.dim(light = level);
    try { return await screen(); } finally { stage.dim(light = before); }
  }

  function settings(): Promise<void> {
    // The panel sends whole settings, and M may have been pressed since it opened: only what it changed itself counts.
    let panel = meta.settings;
    return under(UNDER_MENU, () => settingsPanel(screens, panel, {
      ...opts(),
      onChange(s) {
        const moved = s.music !== panel.music || s.effects !== panel.effects;
        const muted = s.muted !== panel.muted ? s.muted : meta.settings.muted && !moved;   // whoever moves a slider wants to hear it
        panel = s;
        meta.settings = { ...s, muted };
        applySettings();
        saveMeta(meta);
      },
      onEraseSave() { eraseAll(); location.reload(); },
    }));
  }

  // ------------------------------------------------------------ the run's own clock

  let timed: Run | null = null, since = 0;
  /** Real play time goes to this run from now on (null: to nobody). Menus and a hidden tab do not count. */
  function clock(run: Run | null): void {
    const now = performance.now();
    if (timed) timed.seconds += (now - since) / 1000;
    timed = run;
    since = now;
  }
  function save(slot: Slot, run: Run, fight: Fight | null): void {
    clock(timed);
    saveRun(slot, run, fight);
    warnIfForgetful();
  }

  // ------------------------------------------------------------ menus

  let menus: AbortController | null = null;
  /** Pause over a battle or the map. 'leave' goes back to the title: the run waits there exactly as it is. */
  async function menu(run: Run, node: MapNode | null): Promise<'stay' | 'leave'> {
    if (menus) return 'stay';
    const open = menus = new AbortController(), was = timed;
    clock(null);
    const field = current?.state, me = field && bodyById(field, field.youBody);
    const at = node ?? (run.at === null ? null : nodeById(run, run.at));
    const now = {
      files: me ? me.files.map((f) => f.kind) : run.fleet[0]!.files,
      people: field ? run.safe + aboard(field) : people(run),
      install: field ? installAfter(run, field.tick) : run.install,
      ...(at ? { place: `${at.name} / ${REGIONS[REGION_OF(at.col)]!}` } : {}),
    };
    try {
      return await under(UNDER_MENU, async () => {
        for (;;) {
          const choice = await pauseMenu(screens, { ...opts(), ...now, signal: open.signal });
          if (choice !== 'settings') return choice === 'quit' ? 'leave' : 'stay';
          await settings();
        }
      });
    } finally {
      menus = null;
      clock(was);
    }
  }

  let pauseBattle: (() => Promise<void>) | null = null;
  function pause(): void { if (current && !current.settled && !menus) void pauseBattle?.(); }

  ui.onPause = pause;
  ui.onJump = () => { current?.act({ type: 'jump' }); };
  ui.onCommand = (a) => { current?.act(a); };
  ui.onMute = toggleMute;
  ui.onNote = () => sound.ui('note');

  // The one place for keys that mean the same everywhere. Screens take theirs first; the battle has SPACE, J and U.
  addEventListener('keydown', (e) => {
    const typing = document.activeElement instanceof HTMLInputElement && document.activeElement.type !== 'range';
    if (e.repeat || typing || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'KeyM') toggleMute();
    if (menus) return;
    if (e.code === 'Escape' && current?.cancel()) return;
    if (e.code === 'Escape' || e.code === 'KeyP') pause();
  });
  // Screens swallow the keys they use, but not their release; and a finger counts as a gesture only when it lifts.
  for (const gesture of ['pointerdown', 'pointerup', 'keyup'] as const) addEventListener(gesture, () => sound.unlock());
  let away: Run | null = null;
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { pause(); away = timed; clock(null); } else if (away) { clock(away); away = null; }
  });
  addEventListener('storage', (e) => {
    if (!isMetaKey(e.key) || !e.newValue) return;
    mergeMeta(meta, e.newValue);
    applySettings();
  });

  let warned = false;
  /** Once, quietly: this browser will not keep the run. */
  function warnIfForgetful(): void {
    if (warned || savesHold()) return;
    warned = true;
    const note = document.createElement('div');
    note.style.cssText = 'position:absolute;left:50%;top:10px;transform:translateX(-50%);padding:6px 12px;font-size:12px;color:var(--ink-dim);background:var(--glass-strong);border:1px solid var(--line);z-index:90;pointer-events:none';
    note.textContent = 'This browser blocks saving: closing the tab ends the run.';
    host.append(note);
    setTimeout(() => note.remove(), 9000);
  }

  // ------------------------------------------------------------ one battle

  /** Which planet a battle is fought over: the one the map paints. The very first one stays where the film was. */
  const worldOf = (node: MapNode, first: boolean): { world?: { seed: number; dead: boolean } } =>
    (first ? {} : { world: { seed: node.spec.seed, dead: node.spec.kind === 'derelict' } });

  /** The first battle's ladder: the bomb to its rival, else the update out of its ship, and at last the gate. */
  function firstHint(s: State): Hint | null {
    const rival = s.bodies.find(isWhite);
    if (!rival) return s.tick >= s.gateAt ? 'gate' : null;
    const bomb = s.bodies.find((b) => b.hull === 'missile')?.files.find((f) => f.kind === 'bomb');
    const steps: Hint[] = [...(bomb ? [{ file: bomb.id, to: rival.id }] : []), ...evict(s)];
    // Never show somebody how to die, unless there is no other way left.
    return steps.find((h) => h !== 'gate' && survives(s, h)) ?? steps[0] ?? null;
  }
  const evict = (s: State): { file: number; to: null }[] =>
    s.bodies.filter(isWhite).slice(0, 1).map((b) => ({ file: b.files.find((f) => f.kind === 'update')!.id, to: null }));
  function survives(s: State, hint: { file: number; to: number | null }): boolean {
    const from = findFile(s, hint.file)!.body;
    const p = preview(s, hint.to === null ? { type: 'drop', file: hint.file, x: from.x, z: from.z + 3 } : { type: 'move', file: hint.file, to: hint.to, index: 0 });
    return p.ok && !p.dead;
  }

  function hintFor(run: Run, first: boolean, retry: boolean): { after: number; next: (s: State) => Hint | null } | null {
    if (first) return { after: retry ? HINT_RETRY : HINT_FIRST, next: firstHint };
    // Somebody who came out of the first battle without freeing anyone has not seen what this game is about.
    if (run.battles !== 1 || meta.runs > 0 || run.fleet.length > 1) return null;
    let told = false;
    return { after: HINT_SECOND, next: (s) => { if (told) return null; told = true; return evict(s)[0] ?? null; } };
  }

  interface Stay { slot: Slot; run: Run; node: MapNode; fight: Fight; first: boolean; retry: boolean; onDead: (m: Moment) => void }

  /** Play a battle to its end. Null: the player left for the title, and the moment is saved. */
  async function battle({ slot, run, node, fight, first, retry, onDead }: Stay): Promise<Moment | null> {
    const region = REGION_OF(node.col), entry = node.spec.kind === 'entry', hint = hintFor(run, first, retry);
    sound.scene(entry ? 'entry' : node.spec.kind === 'boss' ? 'boss' : 'battle', region);
    ui.setPeople(run.safe);
    ui.aimed = meta.aimed;
    const keep = (m: Moment): void => save(slot, run, { ...m, node: node.id });
    const here = current = debug.battle = runBattle(fight.opening, {
      stage, ui, sound, region, entry, first, place: node.name, ...worldOf(node, first),
      ...(hint ? { hint } : {}), resume: fight, onMoment: keep,
      onFrame: (s) => ui.setInstall(installAfter(run, s.tick)),
      onOver: (m) => { if (m.state.over === 'dead') onDead(m); else keep(m); },
    });
    clock(run);
    const left = new Promise<null>((resolve) => {
      pauseBattle = async () => {
        here.pause(true);
        if (await menu(run, node) === 'leave') { keep(here.moment()); resolve(null); } else here.pause(false);
      };
    });
    try {
      const end = await Promise.race([here.done, left]);
      if (!end) here.stop();
      return end;
    } finally {
      if (ui.aimed && !meta.aimed) { meta.aimed = true; saveMeta(meta); }
      clock(null);
      menus?.abort();
      current = debug.battle = pauseBattle = null;
    }
  }

  /** The battle just won plays again behind the outcome card, uncut and at full speed. */
  function replay(m: Moment, node: MapNode, first: boolean): Battle | null {
    if (!m.actions?.length || meta.settings.reducedMotion) return null;
    const again = runBattle(m.opening, { stage, ui, sound: SILENT, region: REGION_OF(node.col), entry: false, replay: m.actions, ...worldOf(node, first) });
    again.done.catch(() => undefined);                   // a broken replay just stops; the frame has already logged why
    return again;
  }

  // ------------------------------------------------------------ after a run

  function unlockChoices(run: Run): Unlock[] {
    const files: Unlock[] = UNLOCKABLE.filter((k) => !meta.unlocked.includes(k)).map((file) => ({ kind: 'file', file }));
    const starts: Unlock[] = STARTS.filter((s) => !meta.starts.includes(s.id)).map((s) => ({ kind: 'start', id: s.id }));
    const rng = makeRng(run.seed + meta.runs);
    // At most one hull per pick, so a new body never crowds out the new tricks.
    return rng.shuffle([...rng.shuffle(files).slice(0, starts.length ? 2 : 3), ...rng.shuffle(starts).slice(0, 1)]);
  }

  /** Your ship is gone, and nobody still aboard gets home without you: the battle's dead and its living all count as lost. */
  function wreck(run: Run, s: State): void {
    run.done = 'dead';
    run.lost += s.lost + aboard(s);
    run.fleet = run.fleet.map((f) => ({ ...f, crew: 0 }));
  }

  /** Book a finished run the moment it is certain. From here on only the reward is open, and that waits in the save. */
  function finishRun(slot: Slot, run: Run, end: { killer: string | null; lastCommand: string | null }): Pending {
    const home = people(run);
    const choices = unlockChoices(run);
    meta.runs++;
    meta.minor++;
    meta.landed += home;
    if (run.done === 'home') meta.homes++;
    if (run.daily && (!meta.daily || run.daily > meta.daily.date || run.daily === meta.daily.date && home > meta.daily.people)) {
      meta.daily = { date: run.daily, people: home, systems: run.battles };
    }
    meta.pending = { run, choices, nextVersion: versionOf(meta), changelog: changelog(run, end, whereItIs), ...end, best: meta.best };
    meta.best = further(meta.best, { home, systems: run.battles });
    saveMeta(meta);
    clearRun(slot);
    warnIfForgetful();
    return meta.pending;
  }

  /** The last screen of a run and its one pick. `late`: the run ended in an earlier visit. */
  async function farewell(p: Pending, late: boolean): Promise<Next> {
    const { run, choices, nextVersion } = p;
    if (late && !choices.length) { meta.pending = null; saveMeta(meta); return 'title'; }
    const shared = { ...opts(), choices, nextVersion, changelog: p.changelog };
    let after: AfterRun;
    if (run.done === 'home') {
      if (late) stage.idle(3, meta.landed);              // else the homecoming goes on behind the screen
      sound.scene('home', 3);
      after = await homeScreen(screens, run, { ...shared, total: meta.landed, waiting: loadRun('run') !== null });
    } else {
      stage.idle(3, meta.landed);
      sound.scene('dead', 0);
      after = await deathScreen(screens, run, { ...shared, killer: p.killer, lastCommand: p.lastCommand, ...(p.best ? { best: p.best } : {}), ...(late ? { pickOnly: true } : {}) });
    }
    if (after.pick?.kind === 'file') { meta.unlocked.push(after.pick.file); meta.fresh = after.pick.file; }
    if (after.pick?.kind === 'start') { meta.starts.push(after.pick.id); meta.lastStart = after.pick.id; }
    meta.pending = null;
    saveMeta(meta);
    // After a daily your own run may still wait. Flying on would drop you into it without what you just picked, so the
    // title offers it instead, and the pick comes along on your next new run.
    return after.next === 'fly' && loadRun('run') ? 'title' : after.next;
  }

  // ------------------------------------------------------------ a run

  function chooseStart(run: Run, id: string): void {
    const s = STARTS.find((q) => q.id === id);
    if (!s) throw new Error(`no starting hull ${id}`);
    const ship = (): Ship => ({ hull: s.hull, name: s.name, files: s.files.slice(), crew: 0 });
    run.fleet = [ship()];
    run.scouted = [ship()];
    meta.lastStart = id;
    saveMeta(meta);
  }

  /** The map until a system is chosen. Null: the player left for the title. */
  async function chart(slot: Slot, run: Run, installBefore: number): Promise<MapNode | null> {
    save(slot, run, null);
    sound.scene('map', REGION_OF(run.at === null ? 0 : nodeById(run, run.at).col));
    clock(run);
    stage.cover();
    const id = await mapScreen(screens, run, {
      ...opts(), installBefore, muted: meta.settings.muted, onMute: toggleMute,
      onFleetChange: () => save(slot, run, null),
      onMenu: () => menu(run, null),
      // Today's daily is the same for everybody, the ship included.
      ...(run.at === null && !run.daily ? {
        starts: { owned: meta.starts, locked: STARTS.length - meta.starts.length },
        onStart: (start) => { chooseStart(run, start); save(slot, run, null); },
      } : {}),
    });
    clock(null);
    return id === null ? null : nodeById(run, id);
  }

  /** Fly a run. A battle that breaks is taken out of the save: going on with it would most likely break it again. */
  async function voyage(slot: Slot, saved: SavedRun): Promise<Next> {
    try {
      return await sail(slot, saved);
    } catch (error) {
      const broken = loadRun(slot);
      if (broken?.fight) saveRun(slot, broken.run, null);
      throw error;
    }
  }

  /** From wherever the run is to its end, or to the title. */
  async function sail(slot: Slot, { run, fight: saved }: SavedRun): Promise<Next> {
    debug.run = run;
    let fight = saved, before = run.install, retry = false;
    for (;;) {
      const first = run.at === null && !meta.opened;
      const node = fight ? nodeById(run, fight.node) : first ? nodeById(run, 0) : await chart(slot, run, before);
      if (!node) return 'title';
      if (!fight) {
        const opening = first ? opener(run.fleet) : openNode(run, node);
        fight = { node: node.id, opening, state: opening, undo: null, actions: [], lastCommand: null };
        save(slot, run, fight);
      }
      let dead: Pending | null = null;
      // A battle that was won just before the tab closed is not played again: it only has to be settled.
      const end: Moment | null = fight.state.over === 'jumped' ? fight : await battle({
        slot, run, node, fight, first, retry,
        onDead(m) {
          if (first) { save(slot, run, null); return; }  // the very first battle simply starts again
          wreck(run, m.state);
          clock(null);
          dead = finishRun(slot, run, { killer: m.state.killer, lastCommand: m.lastCommand });
        },
      });
      if (!end) return 'title';
      fight = null;
      if (dead) return farewell(dead, false);
      if (end.state.over === 'dead') {
        sound.scene('dead', 0);
        await restartDialog(screens, opts());
        retry = true;
        continue;
      }
      before = run.install;
      const outcome = settle(run, node, end.state);
      meta.opened = true;
      for (const c of outcome.combos) if (!meta.combos.includes(c)) meta.combos.push(c);
      if (run.done) return farewell(finishRun(slot, run, { killer: null, lastCommand: end.lastCommand }), false);
      saveMeta(meta);
      save(slot, run, null);
      const region = REGION_OF(node.col), again = replay(end, node, first);
      if (!again) stage.idle(region, 0);
      await under(UNDER_OUTCOME, async () => {
        await outcomeCard(screens, outcome, run, { ...opts(), installBefore: before });
        if (before < 100 && run.install >= 100) {
          await notice(screens, { title: 'Installation complete.', effect: 'It is everywhere now. Keep going.', button: 'OK' }, opts());
        }
      });
      again?.stop();
    }
  }

  /** The player's own next run: the one that waits, or a new one. */
  async function fly(): Promise<Next> {
    const waiting = loadRun('run');
    if (waiting) return voyage('run', waiting);
    const beta = Math.min(MAX_BETA, meta.homes);
    const news = BETA_NOTES[beta - 1];
    if (news && beta > meta.beta) {
      await notice(screens, { title: news.note, effect: news.effect, button: 'OK' }, opts());
      meta.beta = beta;
    }
    const seed = crypto.getRandomValues(new Uint32Array(1))[0]!.toString(36);
    const run = newRun(seed, versionOf(meta), { unlocked: meta.unlocked, start: meta.lastStart, beta, fresh: meta.fresh });
    save('run', run, null);
    meta.fresh = null;
    saveMeta(meta);
    return voyage('run', { run, fight: null });
  }

  /** Today's shared run, by the world's calendar: the same seed for everybody at the same time. */
  const today = (): string => new Date().toISOString().slice(0, 10);
  function dailyRun(): SavedRun | null {
    const saved = loadRun('daily');
    return saved?.run.daily === today() ? saved : null;
  }
  function flyDaily(): Promise<Next> {
    const date = today();
    return voyage('daily', dailyRun() ?? { run: newRun(`daily ${date}`, versionOf(meta), { unlocked: LOOT, daily: date }), fight: null });
  }

  /** The title, until the player flies. */
  async function title(): Promise<Next> {
    const saved = loadRun('run'), start = STARTS.find((s) => s.id === meta.lastStart)!, ship = saved?.run.fleet[0] ?? start;
    stage.idle(3, meta.landed, { ship: { hull: ship.hull, files: ship.files } });
    sound.scene('title', 0);
    for (let quick = false; ; quick = true) {
      const day = dailyRun(), date = today();
      const choice = await titleScreen(screens, {
        ...opts(), version: versionOf(meta), peopleLanded: meta.landed, quick, found: found(meta),
        muted: meta.settings.muted, onMute: toggleMute,
        save: saved && { version: saved.run.version, install: saved.run.install, people: people(saved.run), systems: saved.run.battles },
        daily: meta.opened ? {
          label: new Date(`${date}T12:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' }),
          state: day ? 'running' : meta.daily?.date === date ? 'done' : 'new',
          people: meta.daily?.date === date ? meta.daily.people : 0,
        } : null,
        shipSpot: () => stage.bodySpot(1), ship: { name: ship.name, files: ship.files },
      });
      if (choice === 'settings') { await settings(); continue; }
      if (choice === 'install') continue;
      if (choice === 'resume' && saved) return voyage('run', saved);
      if (choice === 'daily') {
        if (!day) await stage.cue('leave');
        return flyDaily();
      }
      clearRun('run');                                   // the title has asked whether the waiting run may go
      await stage.cue('leave');
      if (!meta.opened) await openingFilm(screens, { ...opts(), film: stage.film() });
      return fly();
    }
  }

  applySettings();
  let next: Next = 'title', owed = meta.pending;
  for (;;) {
    try {
      if (owed) {
        const p = owed;
        owed = null;                                     // before the screen, so one that fails is not shown again and again
        next = await farewell(p, true);
      } else next = next === 'fly' ? await fly() : await title();
    } catch (error) {
      console.error('back to the title after an error', error);
      closeScreens();
      ui.close();
      clock(null);
      menus = null;
      stage.dim(light = 1);
      next = 'title';
    }
    debug.run = null;
  }
}

/** For tests and the console (?debug): the live battle and the save. */
export const debug: { battle: Battle | null; meta: Meta | null; stage: StageHandle | null; run: Run | null } = { battle: null, meta: null, stage: null, run: null };
