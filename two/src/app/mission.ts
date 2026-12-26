import type { Campaign, DeckHost, Hover, Quality, Sound, UiSound } from './types';
import type { Stage } from './stage';
import { apply, forecast, pressure, roomAt, why, type Action, type Event, type State } from '../sim';
import { lastMove, newRadio, nextPrompt, officeLines, ordersFor, radio, TALLOW_HELM, type RadioMemory } from '../story';
import { createDeckUi } from '../ui/deck';
import { createRadio } from '../ui/radio';
import type { createDeckView } from '../view';

type View = ReturnType<typeof createDeckView>;
export type MissionEnd = { t: 'over'; state: State } | { t: 'last'; which: 'black' | 'home'; state: State } | { t: 'restart' } | { t: 'quit' };

interface Tools {
  stage: Stage; view: View; root: HTMLElement; sound: Sound; campaign: Campaign; first: boolean; mission: number;
  save(s: State): void;
  menu(): Promise<'resume' | 'restart' | 'quit'>;
  quality: Quality;
}

/** One ship, from the airlock to the end. */
export function playMission(start: State, t: Tools): Promise<MissionEnd> & { debug: () => unknown } {
  const { view, sound } = t;
  let state = start, busy = false, selected: string | null = null, last: Event[] = [], memory: RadioMemory = newRadio(), done = false;
  const hover: Hover = { who: null, walk: null, over: null, link: null, aim: null, forecast: null };
  const seen = new Set<string>(), read = new Set<string>();
  const holder = document.createElement('div');
  holder.style.cssText = 'position:absolute;inset:0';
  t.root.append(holder);
  let finish!: (e: MissionEnd) => void;
  const result = new Promise<MissionEnd>((r) => { finish = r; });

  const unit = (id: string | null) => state.units.find((u) => u.id === id);
  const listen = (): void => {
    const me = unit(selected);
    let dread = 0;
    if (me) for (const u of state.units) if (u.kind === 'standing' && u.inSight) dread = Math.max(dread, 1 - Math.hypot(u.at[0] - me.at[0], u.at[1] - me.at[1]) / 10);
    if (state.lost.length) dread = Math.max(dread, 0.25);
    if (me && me.breath !== null) dread = Math.max(dread, 1 - me.breath / 5);
    if (state.clock <= 3) dread = Math.max(dread, 0.5);
    const room = me && roomAt(state, me.at);
    sound.listen({ air: !!room && pressure(state, room.id), dread: Math.min(1, Math.max(0, dread)), breath: me?.breath ?? null, at: me?.at ?? [0, 0], person: !!me, quarter: view.rig.quarter });
  };
  const pickSomeone = (): void => {
    if (unit(selected)?.kind === 'crew') return;
    const next = state.units.find((u) => u.kind === 'crew' && u.ap > 0) ?? state.units.find((u) => u.kind === 'crew');
    selected = next?.id ?? null;
    view.select(selected);
  };
  const help = (): void => { ui.prompt(t.first ? nextPrompt(state, last, seen)?.text ?? null : null); };
  const barred = (a: Action): string | null => (a.t === 'order' && !ordersFor(state).includes(a.order) ? 'Threshold cannot leave her orbit' : null);

  const close = (e: MissionEnd): void => {
    if (done) return;
    done = true;
    off(); ui.dispose(); talk.clear(); holder.remove();
    finish(e);
  };

  const host: DeckHost = {
    state: () => state,
    selected: () => selected,
    select(id) { selected = id; view.select(id); listen(); ui.sync(); },
    why: (a) => barred(a) ?? why(state, a),
    forecast: (a) => forecast(state, a),
    async act(a) {
      if (busy || done || barred(a)) return;
      const before = state, r = apply(state, a);
      const known = nextPrompt(before, last, seen);
      if (known) seen.add(known.id);
      busy = true;
      last = r.events;
      host.undo = null;
      // Saved before it is shown: closing the page does not take a bad turn back.
      const ending = lastMove(r.state, r.events);
      if (!ending) t.save(r.state);
      listen();
      const words = radio(r.state, r.events, memory, t.mission);
      memory = words.memory;
      ui.sync();
      let at = 0;
      await view.play(r.events, r.state, (e) => { sound.event(e, r.state); ui.event(e); if (++at === Math.ceil(r.events.length / 2)) talk.say(words.lines); });
      if (done) return;
      state = r.state;
      busy = false;
      pickSomeone();
      listen();
      if (a.t === 'walk' && r.events.every((e) => e.t === 'walk' || e.t === 'door') && r.state.explored.every((v, i) => v === before.explored[i])) {
        host.undo = () => { state = before; host.undo = null; view.sync(state); t.save(state); listen(); ui.sync(); };
      }
      ui.sync();
      help();
      if (ending) { await new Promise((ok) => setTimeout(ok, 900)); close({ t: 'last', which: ending, state }); return; }
      if (state.phase === 'over') { await new Promise((ok) => setTimeout(ok, 1100)); close({ t: 'over', state }); return; }
      await papers();
    },
    undo: null,
    hover(h) { Object.assign(hover, h); view.setHover(hover); },
    pick: (x, y) => view.pick(x, y),
    project: (of) => view.project(of),
    focus: (of) => view.focus(of),
    helmet: view.helmet,
    busy: () => busy,
    sound: (n: UiSound) => sound.ui(n),
    menu() {
      if (holder.inert) return;
      holder.inert = true;
      void t.menu().then((m) => { holder.inert = false; if (m !== 'resume') close({ t: m }); });
    },
    turn: (q) => { view.turn(q); listen(); },
    zoom: (d) => view.zoom(d),
    pan: (x, y) => view.pan(x, y),
    skip: () => view.skip(),
  };

  /** Sheets that are found aboard, each shown once. */
  async function papers(): Promise<void> {
    const at = state.deck.helm, near = (id: string, lines: readonly string[]): Promise<void> | null => (read.has(id) ? null : (read.add(id), talk.read(lines)));
    if (state.deck.id === 'tallow' && state.units.some((u) => u.kind === 'crew' && Math.max(Math.abs(u.at[0] - at[0]), Math.abs(u.at[1] - at[1])) <= 1)) await near('helm', TALLOW_HELM);
    if (state.deck.id === 'threshold' && state.units.some((u) => u.id === 'desk' && u.found)) await near('office', officeLines(t.campaign));
  }

  const talk = createRadio(holder, () => sound.ui('tick'));
  const ui = createDeckUi(holder, host);
  // The windows came second; the voices belong on top of them.
  holder.append(holder.querySelector('.rd')!);
  t.stage.show(view);
  const off = t.stage.each((dt) => { holder.classList.toggle('is-cinema', !!view.rig.acting); ui.update(dt); });
  view.setQuality(t.quality);
  sound.scene('deck');
  pickSomeone();
  listen();
  sound.event({ t: 'turn', whose: 'ours', turn: state.turn, clock: state.clock }, state);
  const words = radio(state, [{ t: 'turn', whose: 'ours', turn: state.turn, clock: state.clock }], memory, t.mission);
  memory = words.memory;
  setTimeout(() => { if (!done) talk.say(words.lines); }, 1200);
  ui.sync();
  help();
  return Object.assign(result, { debug: () => ({ state: () => state, host, ui, view, busy: () => busy }) });
}
