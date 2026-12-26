import { opener } from '../sim/encounters';
import { makeRng } from '../sim/rng';
import { LOOT, newRun, nodeById, openNode, people, REGION_OF, settle, STARTS, UNLOCKABLE, type MapNode, type Run } from '../sim/run';
import { has } from '../sim/step';
import type { ComboId } from '../sim/types';
import { createSound } from '../audio';
import { createStage, type StageHandle } from '../render/stage';
import { createBattleUi } from '../ui/battle';
import { deathScreen, homeScreen, mapScreen, openingFilm, outcomeCard, pauseMenu, settingsPanel, titleScreen, type Unlock } from '../ui/screens';
import { runBattle, type Battle, type BattleResult } from './battle';
import type { Sound } from './contracts';
import { clearRun, eraseAll, loadMeta, loadRun, saveMeta, saveRun, versionOf, type Meta } from './save';

const SILENT: Sound = { unlock() {}, events() {}, frame() {}, scene() {}, ui() {}, setVolume() {} };

/** The whole game from the title on. Never returns: every run ends back at the update dialog. */
export async function play(host: HTMLElement): Promise<never> {
  let meta: Meta = loadMeta();
  const stage = createStage(host);
  debug.stage = stage;
  if (new URLSearchParams(location.search).has('nopaint')) stage.paint = false;
  const ui = createBattleUi(host, stage);
  const screens = document.createElement('div');
  screens.style.cssText = 'position:absolute;inset:0;pointer-events:none';
  screens.className = 'screens';
  host.append(screens);
  const sound = createSound();
  let muted = false;
  let current: Battle | null = null;
  let menuOpen = false;

  const applySettings = (): void => {
    const s = meta.settings;
    stage.setQuality(s.quality);
    stage.setReducedMotion(s.reducedMotion);
    ui.setReducedMotion(s.reducedMotion);
    ui.setMuted(muted);
    sound.setVolume(muted ? 0 : s.music, muted ? 0 : s.effects);
  };
  const opts = (): { onSound: Sound['ui']; reducedMotion: boolean } => ({ onSound: (name) => sound.ui(name), reducedMotion: meta.settings.reducedMotion });

  const settings = (): Promise<void> => settingsPanel(screens, meta.settings, {
    ...opts(),
    onChange(s) { meta.settings = { ...s }; applySettings(); saveMeta(meta); },
    onEraseSave() { eraseAll(); location.reload(); },
  });
  /** Pause over a battle or the map. 'leave' goes back to the title; the run is saved at the last map. */
  const menu = async (): Promise<'stay' | 'leave'> => {
    for (;;) {
      const c = await pauseMenu(screens, opts());
      if (c !== 'settings') return c === 'quit' ? 'leave' : 'stay';
      await settings();
    }
  };

  let abandon: (() => void) | null = null;
  const pause = async (): Promise<void> => {
    if (!current || menuOpen) return;
    menuOpen = true;
    current.pause(true);
    const c = await menu();
    menuOpen = false;
    if (c === 'leave') abandon?.();
    else current?.pause(false);
  };
  ui.onPause = () => { void pause(); };
  ui.onJump = () => { current?.act({ type: 'jump' }); };
  ui.onCommand = (a) => { current?.act(a); };
  ui.onMute = () => { muted = !muted; applySettings(); };
  addEventListener('keydown', (e) => {
    if (menuOpen || document.activeElement instanceof HTMLInputElement) return;
    if (e.code === 'KeyM' && current) { muted = !muted; applySettings(); }
    if ((e.code === 'Escape' || e.code === 'KeyP') && current) void pause();
  });
  addEventListener('pointerdown', () => sound.unlock());
  addEventListener('keydown', () => sound.unlock());
  document.addEventListener('visibilitychange', () => { if (document.hidden) void pause(); });
  applySettings();

  /** One battle. Null: the player left for the title. */
  async function battle(run: Run, node: MapNode, opening: ReturnType<typeof openNode>, first: boolean): Promise<BattleResult | null> {
    const region = REGION_OF(node.col), entry = node.spec.kind === 'entry';
    sound.scene(entry ? 'entry' : node.spec.kind === 'boss' ? 'boss' : 'battle', region);
    ui.setInstall(run.install);
    current = runBattle(opening, {
      stage, ui, sound, region, entry,
      ...(first ? {
        demo: (s) => {
          const missile = s.bodies.find((b) => b.hull === 'missile'), rival = s.bodies.find((b) => has(b, 'update'));
          const bomb = missile?.files.find((f) => f.kind === 'bomb');
          return bomb && rival ? { file: bomb.id, to: rival.id } : null;
        },
      } : {}),
    });
    debug.battle = current;
    const left = new Promise<null>((resolve) => { abandon = () => resolve(null); });
    const result = await Promise.race([current.done, left]);
    if (!result) current.stop();
    current = debug.battle = null;
    abandon = null;
    return result;
  }

  /** The battle just won plays again behind the outcome card, uncut and at full speed. */
  function replay(result: BattleResult, region: number, entry: boolean): Battle | null {
    if (!result.actions?.length || meta.settings.reducedMotion) return null;
    return runBattle(result.opening, { stage, ui, sound: SILENT, region, entry, replay: result.actions });
  }

  function unlockChoices(run: Run): Unlock[] {
    const files: Unlock[] = UNLOCKABLE.filter((k) => !meta.unlocked.includes(k)).map((file) => ({ kind: 'file', file }));
    const starts: Unlock[] = STARTS.filter((s) => !meta.starts.includes(s.id)).map((s) => ({ kind: 'start', id: s.id }));
    const rng = makeRng(run.seed + meta.runs);
    // At most one hull per pick, so a new body never crowds out the new tricks.
    return rng.shuffle([...rng.shuffle(files).slice(0, starts.length ? 2 : 3), ...rng.shuffle(starts).slice(0, 1)]);
  }

  function endRun(run: Run): void {
    clearRun();
    meta.runs++;
    meta.landed += run.done === 'home' ? people(run) : run.safe;
    if (run.done === 'home') meta.homes++;
    saveMeta(meta);
  }

  async function death(run: Run): Promise<void> {
    run.done = 'dead';
    endRun(run);
    sound.scene('dead', 0);
    const next = `1.${meta.minor + 1}`;
    const pick = await deathScreen(screens, run, { ...opts(), choices: unlockChoices(run), nextVersion: next, changelog: '', killer: null, lastCommand: null }).then((r) => r.pick);
    if (pick?.kind === 'file') meta.unlocked.push(pick.file);
    if (pick?.kind === 'start') meta.starts.push(pick.id);
    meta.minor++;
    saveMeta(meta);
  }

  /** From a map to the end of the run, or to the title. */
  async function voyage(run: Run): Promise<void> {
    debug.run = run;
    let before = run.install;
    while (!run.done) {
      const first = run.at === null && !meta.opened;
      let node: MapNode;
      if (first) node = nodeById(run, 0);
      else {
        saveRun(run);
        sound.scene('map', REGION_OF(run.at === null ? 0 : nodeById(run, run.at).col));
        const id = await mapScreen(screens, run, { ...opts(), installBefore: before, onFleetChange: () => saveRun(run), onMenu: menu });
        if (id === null) return;
        node = nodeById(run, id);
        saveRun(run);
      }
      const opening = first ? opener(run.fleet) : openNode(run, node);
      const result = await battle(run, node, opening, first);
      if (!result) return;
      if (result.state.over === 'dead') {
        if (first) continue;                             // the very first battle simply starts again
        await death(run);
        return;
      }
      before = run.install;
      const outcome = settle(run, node, result.state);
      meta.opened = true;
      for (const c of outcome.combos as ComboId[]) if (!meta.combos.includes(c)) meta.combos.push(c);
      saveMeta(meta);
      if (run.done) break;
      saveRun(run);
      const again = replay(result, REGION_OF(node.col), false);
      if (!again) stage.idle(REGION_OF(node.col), 0);
      await outcomeCard(screens, outcome, run, { ...opts(), installBefore: before });
      again?.stop();
    }
    endRun(run);
    meta.minor++;
    saveMeta(meta);
    sound.scene('home', 3);
    await homeScreen(screens, run, { ...opts(), total: meta.landed, choices: [], nextVersion: versionOf(meta), changelog: '' });
  }

  debug.meta = meta;
  let quick = false;
  for (;;) {
    stage.idle(3, meta.landed);
    sound.scene('title', 0);
    const saved = loadRun();
    const choice = await titleScreen(screens, {
      ...opts(), version: versionOf(meta), peopleLanded: meta.landed, quick, muted, onMute: () => (muted = !muted),
      save: saved && { version: saved.version, install: saved.install, people: people(saved), systems: saved.battles },
      daily: null, found: { n: 0, of: 0 }, ship: { name: 'TUG', files: ['plate', 'plate', 'engine', 'you'] },
    });
    quick = true;
    if (choice === 'settings') { await settings(); continue; }
    if (choice === 'install') continue;
    if (choice === 'resume' && saved) await voyage(saved);
    else if (choice === 'daily') await voyage(newRun(`daily ${new Date().toISOString().slice(0, 10)}`, versionOf(meta), { unlocked: LOOT, daily: new Date().toISOString().slice(0, 10) }));
    else {
      if (!meta.opened) await openingFilm(screens, opts());
      const seed = crypto.getRandomValues(new Uint32Array(1))[0]!.toString(36);
      await voyage(newRun(seed, versionOf(meta), { unlocked: meta.unlocked, start: meta.starts[meta.starts.length - 1] ?? 'tug' }));
    }
    meta = loadMeta();
    quick = false;
  }
}

/** For tests and the console (?debug): the live battle and the save. */
export const debug: { battle: Battle | null; meta: Meta | null; stage: StageHandle | null; run: Run | null } = { battle: null, meta: null, stage: null, run: null };
