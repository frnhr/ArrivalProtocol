import type { Campaign, Settings, SpaceShots } from './types';
import { Stage } from './stage';
import { playMission, type MissionEnd } from './mission';
import { createMission, type State } from '../sim';
import { anotherWatch, applyResult, briefFor, chooseUpgrade, clearSave, confirmPost, end, load, newCampaign, nextStep, openGuest, ready, save, setup } from '../story';
import { createScreens, suitsPicture } from '../ui/screens';
import { createSound } from '../audio';
import { createDeckView } from '../view';
import { createSpaceShots } from '../space/shots';
import { ActorKit } from '../suit';

/** Most pixels drawn at each quality. */
const PIXELS: Record<Settings['quality'], number> = { low: 1.1e6, medium: 2.1e6, high: 3.7e6 };

export async function game(canvas: HTMLCanvasElement, root: HTMLElement): Promise<void> {
  const query = new URLSearchParams(location.search);
  const stage = new Stage(canvas);
  if (query.has('nopaint')) stage.paint = false;
  const sound = createSound();
  const space: SpaceShots & { onCue?: (c: 'puff' | 'clamp' | 'burn' | 'cutoff') => void; setQuality?: (q: Settings['quality']) => void } = createSpaceShots(stage.renderer);
  space.onCue = (c) => sound.cue(c);
  const view = createDeckView(stage.renderer, canvas);
  let campaign: Campaign = newCampaign((Date.now() ^ (Math.random() * 2 ** 31)) >>> 0);
  let mission: ReturnType<typeof playMission> | null = null, leave: ((v: 'quit') => void) | null = null;

  for (const e of ['pointerdown', 'keydown'] as const) addEventListener(e, () => sound.unlock(), { capture: true });

  const layer = document.createElement('div');
  layer.style.cssText = 'position:absolute;inset:0';
  const deck = document.createElement('div');
  deck.style.cssText = 'position:absolute;inset:0';
  root.append(deck, layer);
  layer.style.pointerEvents = 'none';

  let suits: Promise<ActorKit> | null = null;
  /** What the player asked for, and what the machine manages: slow frames lower the second. */
  let chosen: Settings['quality'] | null = null, drawn: Settings['quality'] = 'medium';
  const forced = query.get('quality') as Settings['quality'] | null;
  function picture(q: Settings['quality']): void {
    drawn = forced ?? q;
    stage.budget(PIXELS[drawn]);
    view.setQuality(drawn);
    space.setQuality?.(drawn);
  }
  if (!forced) stage.watchSpeed(42, () => { if (drawn !== 'low') picture(drawn === 'high' ? 'medium' : 'low'); else stage.budget(6.5e5); });
  const screens = createScreens(layer, {
    campaign: () => campaign,
    space,
    sound: (n) => sound.ui(n),
    settings(s) {
      sound.setVolume(s.volume);
      canvas.style.filter = s.brightness === 1 ? '' : `brightness(${s.brightness})`;
      if (s.quality !== chosen) { chosen = s.quality; picture(s.quality); }
      view.setCalm?.(s.calm);
    },
    menu() { void screens.menu(false).then((m) => { if (m === 'quit') leave?.('quit'); }); },
    suits: (el) => suitsPicture(el, (suits ??= ActorKit.suit())),
  });
  /** Waits for a screen, unless the player leaves the desk from the menu above it. */
  const or = <T>(p: Promise<T>): Promise<T | 'quit'> => Promise.race([p, new Promise<'quit'>((r) => { leave = r; })]);
  const keep = (c: Campaign): void => { campaign = c; save(c); };

  Object.assign(window, { ap: { stage, sound, space, view, screens, campaign: () => campaign, setCampaign: keep, mission: () => mission?.debug() } });

  for (;;) {
    const saved = load();
    stage.show(space);
    sound.scene('space');
    const pick = await screens.title(!!saved);
    if (pick === 'continue' && saved) campaign = saved; else { clearSave(); keep(confirmPost(newCampaign((Date.now() ^ (Math.random() * 2 ** 31)) >>> 0), new Date())); }
    if (await watch() === 'quit') continue;
  }

  /** Ships, one after another, until the player leaves the desk. */
  async function watch(): Promise<'quit'> {
    for (;;) {
      const next = nextStep(campaign);
      if (next === 'ending') { await finale(campaign.ending!); continue; }
      if (next === 'lost') {
        stage.show(space); sound.scene('desk');
        await screens.lost();
        keep(confirmPost(newCampaign((Date.now() ^ (Math.random() * 2 ** 31)) >>> 0), new Date()));
        continue;
      }
      let state: State;
      if (campaign.mission) state = campaign.mission;
      else {
        const clock = setup(campaign, ready(campaign).slice(0, 3).map((x) => ({ person: x.id, files: [] }))).clock, brief = briefFor(campaign, clock);
        stage.show(space); sound.scene('desk');
        if (await or(screens.approach(brief)) === 'quit') return 'quit';
        const go = await or(screens.prepare(brief));
        if (go === 'quit') return 'quit';
        keep({ ...campaign, store: go.store, before: campaign.store });
        state = createMission(setup(campaign, go.team));
        keep({ ...campaign, mission: state });
      }
      const out = await aboard(state);
      if (out.t === 'quit') return 'quit';
      if (out.t === 'restart') continue;
      if (out.t === 'last') { keep(end(campaign, out.which)); continue; }
      const brief = briefFor(campaign, state.clock), end_ = applyResult(campaign, out.state);
      keep(end_.campaign);
      stage.show(space);
      sound.scene('space');
      await screens.outcome(brief, out.state.result!, end_.change);
      sound.scene('desk');
      for (let i = 0; i < end_.guests; i++) {
        const g = openGuest(campaign);
        const choice = await screens.protocol(g.lines, g.choice);
        keep(chooseUpgrade(g.campaign, choice));
      }
    }
  }

  async function aboard(state: State): Promise<MissionEnd> {
    const cover = document.createElement('p');
    cover.textContent = 'OPENING THE AIRLOCK';
    cover.style.cssText = 'position:absolute;inset:0;margin:0;display:grid;place-items:center;background:#000;color:#6e746f;font:400 13px "IBM Plex Mono","JetBrains Mono",monospace';
    root.append(cover);
    space.hide();
    stage.show(null);
    await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 30)));
    const packed = campaign;
    await view.load(state);
    mission = playMission(state, {
      stage, view, root: deck, sound, campaign, mission: (campaign.watch - 1) * 4 + campaign.ship, first: campaign.ship === 0 && campaign.watch <= 1 && !campaign.log.length,
      quality: drawn,
      save: (s) => keep({ ...campaign, mission: s }),
      menu: () => screens.menu(true),
    });
    cover.style.transition = 'opacity 1.4s';
    requestAnimationFrame(() => { cover.style.opacity = '0'; });
    setTimeout(() => cover.remove(), 1500);
    const out = await mission;
    mission = null;
    stage.show(null);
    if (out.t === 'restart') keep({ ...packed, mission: null, store: packed.before ?? packed.store });
    return out;
  }

  async function finale(which: 'black' | 'home'): Promise<void> {
    stage.show(space);
    if (which === 'black') sound.cue('still'); else sound.scene('space');
    await screens.ending(which);
    keep(anotherWatch(campaign));
  }
}

