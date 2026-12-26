import { choices, frontCol, nodeById, people, REGION_OF, type MapNode, type Run, type Ship } from '../../sim/run';
import { ease } from './clock';
import { FleetEditor } from './fleet';
import { hullAspect, hullSvg } from './hulls';
import { el, peopleTag, Screen, svg, type ScreenOpts } from './kit';
import { badge, farLabel, KIND_BADGE, manifest } from './manifest';
import { Scout } from './scout';
import { laneAt, layout, paintPlanet, paintSky, route, TINTS, WhiteField, type Chart, type Spot } from './starmap';

export interface MapOpts extends ScreenOpts {
  /** install % before the last battle: the white front rolls forward from there. */
  installBefore?: number;
  /** The fleet was edited: a good moment to save. */
  onFleetChange?: () => void;
  /** Esc or the menu button. The map stays up underneath until this says 'leave'; then mapScreen resolves null. */
  onMenu?: () => Promise<'stay' | 'leave'>;
  /** Before the first jump: the hulls the player owns, to fly one of them instead. `locked` more are still to be found. */
  starts?: { owned: string[]; locked: number };
  onStart?: (id: string) => void;
  muted?: boolean;
  onMute?: () => boolean;            // toggles and returns whether it is muted now
}

const DOCK = 208;                                    // px the fleet keeps at the bottom
const CYAN = '#3fe0ff';

/** Sky and planets take a quarter of a second to paint and a run opens the map a dozen times. */
let painted: { key: string; sky: HTMLCanvasElement; planets: HTMLCanvasElement[] } | null = null;
function paint(run: Run, chart: Chart, dpr: number): NonNullable<typeof painted> {
  const key = `${run.seed}/${chart.w}x${chart.h}@${dpr}`;
  if (painted?.key === key) return painted;
  const sky = el('canvas', 'chart-sky');
  paintSky(sky, run, chart, dpr);
  const planets = run.nodes.map((n) => {
    const c = el('canvas', 'planet');
    const region = n.spec.kind === 'entry' ? 3 : Math.min(2, Math.floor(n.col / 4));
    const d = chart.spots[n.id]!.r * 2 / 0.86;       // paintPlanet keeps a margin for the air
    c.style.width = c.style.height = `${d}px`;
    paintPlanet(c, Math.round(d * dpr), region, n.spec.seed, n.spec.kind === 'derelict');
    return c;
  });
  painted = { key, sky, planets };
  return painted;
}

/** The star chart. Resolves with the id of the system the player jumps to, or null when they left through the menu. */
export async function mapScreen(host: HTMLElement, run: Run, opts: MapOpts = {}): Promise<number | null> {
  // The region names are painted into the sky, so the face must be there first.
  await document.fonts.load('700 30px "Chakra Petch"');
  return new Promise((resolve) => { new StarChart(host, run, opts, resolve); });
}

class StarChart {
  private readonly screen: Screen;
  private readonly fleet: FleetEditor;
  private readonly scout: Scout;
  private readonly open: MapNode[];
  private readonly area = el('div', 'chart');
  private readonly peopleNow = peopleTag(0, 'big');
  private readonly safeTag = peopleTag(0);
  private readonly ship = el('div', 'map-ship');
  private readonly frontTag = el('div', 'front-tag');

  private chart!: Chart;
  private lanes!: CanvasRenderingContext2D;
  private field!: WhiteField;
  private lanePaths!: { a: MapNode; b: MapNode; path: Path2D; open: boolean; used: boolean }[];
  private nodes: HTMLButtonElement[] = [];

  private front: number;                             // drawn position of the white front, in columns
  private hover: MapNode | null = null;
  private selected: MapNode | null = null;
  private shown: MapNode | null = null;              // whose route and manifest are up
  private window: HTMLElement | null = null;
  private routeIds: number[] = [];
  private routeAt = 0;                               // hops drawn so far
  private shipAt = 0;                                // 0..1 along the lane being flown
  private shipTo: MapNode | null = null;
  private busy = false;
  private drawnFront = NaN;
  private nextBoil = 0;
  private clock = 0;
  private readonly pt = { x: 0, y: 0 };
  private readonly pt2 = { x: 0, y: 0 };

  constructor(host: HTMLElement, private readonly run: Run, private readonly opts: MapOpts, private readonly resolve: (id: number | null) => void) {
    this.screen = new Screen(host, 'map', opts);
    this.open = choices(run);
    const to = frontCol(run);
    this.front = opts.installBefore === undefined ? to : to - ((run.install - opts.installBefore) / 100) * 13;
    this.scout = new Scout(run, () => this.refreshManifest());

    const menu = this.screen.button('Menu', 'menu', () => { void this.menu(); });
    menu.append(el('kbd', '', 'Esc'));
    this.peopleNow.querySelector('b')!.textContent = people(run).toLocaleString('en-US');
    this.safeTag.querySelector('b')!.textContent = run.safe.toLocaleString('en-US');
    const top = el('header', 'chart-top', el('span', 'version', run.version), this.peopleNow, menu);
    this.fleet = new FleetEditor(this.screen, run, {
      changed: () => { this.scout.look(this.open); this.drawShip(); this.refreshManifest(); opts.onFleetChange?.(); },
      sent: (from, ship) => { void this.flyAhead(from, ship); },
    });
    this.screen.root.append(this.area, top, this.fleet.root);
    this.build();
    this.screen.listen(window, 'resize', () => this.build());
    this.screen.onKey = (e) => this.key(e);
    this.scout.look(this.open);
    this.screen.time.frame((dt) => this.frame(dt));
    void this.intro(to);
  }

  // --- building ----------------------------------------------------------------------------------------------------

  private build(): void {
    const { run, area } = this;
    const w = Math.max(900, window.innerWidth), h = window.innerHeight, dpr = Math.min(2, window.devicePixelRatio);
    this.chart = { ...layout(run, w, h - DOCK), h };
    const { sky, planets } = paint(run, this.chart, dpr);
    const white = el('canvas', 'chart-white');
    this.field = new WhiteField(white, run, this.chart, dpr);
    const lanes = el('canvas', 'chart-lanes');
    lanes.width = w * dpr; lanes.height = h * dpr;
    this.lanes = lanes.getContext('2d')!;
    this.lanes.scale(dpr, dpr);

    const openIds = new Set(this.open.map((n) => n.id));
    this.lanePaths = run.nodes.flatMap((a) => a.next.map((id) => {
      const b = nodeById(run, id), path = new Path2D();
      this.tracePath(path, this.chart.spots[a.id]!, this.chart.spots[id]!);
      const step = run.visited.indexOf(a.id);
      return { a, b, path, open: a.id === run.at && openIds.has(id), used: step >= 0 && run.visited[step + 1] === id };
    }));
    this.nodes = run.nodes.map((n) => this.node(n, planets[n.id]!, openIds.has(n.id)));
    const home = this.chart.spots[run.nodes.length - 1]!;
    const safe = el('div', 'safe', this.safeTag);
    safe.style.left = `${home.x}px`; safe.style.top = `${home.y + home.r + 30}px`;
    area.replaceChildren(sky, white, lanes, this.frontTag, ...this.nodes, safe, this.ship);
    this.drawnFront = NaN;
    this.drawShip();
    if (this.shown) { const n = this.shown; this.shown = null; this.show(n); }
  }

  private node(n: MapNode, planet: HTMLCanvasElement, open: boolean): HTMLButtonElement {
    const s = this.chart.spots[n.id]!;
    const kind = n.spec.kind;
    const b = el('button', `node node-${kind}${open ? ' open' : ''}${this.run.visited.includes(n.id) ? ' visited' : ''}${n.id === this.run.at ? ' here' : ''}`);
    b.type = 'button';
    b.style.left = `${s.x}px`; b.style.top = `${s.y}px`;
    b.style.setProperty('--r', `${s.r}px`);
    b.style.setProperty('--col', String(n.col));
    b.tabIndex = open ? 0 : -1;
    b.setAttribute('aria-label', n.name);
    const sign = KIND_BADGE[kind];
    b.append(planet, el('span', 'node-name', n.name));
    if (sign && kind !== 'boss' && kind !== 'entry') b.append(svg(`<svg viewBox="0 0 16 16" aria-hidden="true">${sign.glyph}</svg>`, `sign sign-${kind}`));
    if (n.spec.boss && !this.run.visited.includes(n.id)) b.append(svg(hullSvg(n.spec.boss, 'rival', 'left'), 'node-boss'));
    if (kind === 'entry') b.append(badge('entry')!);
    b.addEventListener('pointerenter', () => { this.hover = n; this.settleFocus(); });
    b.addEventListener('pointerleave', () => { if (this.hover === n) { this.hover = null; this.settleFocus(); } });
    if (open) b.addEventListener('click', () => { if (this.selected === n) void this.go(n); else this.select(n); });
    return b;
  }

  private tracePath(path: Path2D, a: Spot, b: Spot): void {
    for (let i = 0; i <= 20; i++) {
      laneAt(a, b, i / 20, this.pt);
      if (i) path.lineTo(this.pt.x, this.pt.y); else path.moveTo(this.pt.x, this.pt.y);
    }
  }

  private get from(): Spot { return this.run.at === null ? this.chart.home : this.chart.spots[this.run.at]!; }

  private drawShip(): void {
    const icons = this.run.fleet.map((s, i) => {
      const e = svg(hullSvg(s.hull, i ? 'freed' : 'mine'), i ? 'escort' : 'lead');
      e.style.width = `${Math.round(Math.sqrt(hullAspect(s.hull)) * (i ? 26 : 46))}px`;
      return e;
    });
    this.ship.replaceChildren(...icons);
    this.placeShip();
    // Grab the ship itself and pull it down a lane.
    this.ship.onpointerdown = (e) => { if (e.button === 0) this.dragShip(e); };
  }

  private placeShip(): void {
    const a = this.from, b = this.shipTo && this.chart.spots[this.shipTo.id]!;
    let angle = 0;
    if (b) {
      laneAt(a, b, this.shipAt, this.pt);
      laneAt(a, b, Math.min(1, this.shipAt + 0.02), this.pt2);
      if (this.shipAt < 0.98) angle = Math.atan2(this.pt2.y - this.pt.y, this.pt2.x - this.pt.x) * Math.min(1, this.shipAt * 6);
    } else { this.pt.x = a.x; this.pt.y = a.y; }
    this.ship.style.transform = `translate(${this.pt.x}px, ${this.pt.y}px) rotate(${angle}rad)`;
  }

  // --- choosing ----------------------------------------------------------------------------------------------------

  private select(n: MapNode): void {
    this.selected = n;
    this.screen.sound('click');
    this.nodes.forEach((b, i) => b.classList.toggle('selected', i === n.id));
    this.settleFocus();
  }

  private settleFocus(): void {
    if (this.busy) return;
    this.show(this.hover ?? this.selected);
  }

  private show(n: MapNode | null): void {
    if (n === this.shown) return;
    this.shown = n;
    this.window?.remove();
    this.window = null;
    this.routeIds = n ? route(this.run, n, this.open) : [];
    this.routeAt = 0;
    if (!n) return;
    this.screen.sound(this.open.includes(n) ? 'snap' : 'hover');
    const w = this.open.includes(n) ? manifest(n, this.scout.report(n), n.col <= this.front) : farLabel(n);
    this.window = w;
    this.area.append(w);
    this.placeWindow(n, w);
  }

  private refreshManifest(): void {
    if (!this.shown || !this.window || !this.open.includes(this.shown)) return;
    const w = manifest(this.shown, this.scout.report(this.shown), this.shown.col <= this.front);
    w.classList.add('steady');
    this.window.replaceWith(w);
    this.window = w;
    this.placeWindow(this.shown, w);
  }

  /** Beside the system, on the side with room, never over the dock. */
  private placeWindow(n: MapNode, w: HTMLElement): void {
    const s = this.chart.spots[n.id]!;
    const right = s.x + s.r + 54 + w.offsetWidth < this.chart.w - 16;
    const x = right ? s.x + s.r + 54 : s.x - s.r - 54 - w.offsetWidth;
    const y = Math.max(112, Math.min(this.chart.h - DOCK - w.offsetHeight - 6, s.y - w.offsetHeight * 0.4));
    w.style.left = `${Math.round(x)}px`; w.style.top = `${Math.round(y)}px`;
    w.dataset.side = right ? 'right' : 'left';
  }

  private key(e: KeyboardEvent): boolean {
    if (this.busy) return true;
    if (this.fleet.key(e)) return true;
    if (e.key === 'Escape') { void this.menu(); return true; }
    if (this.fleet.root.contains(document.activeElement)) return false;
    const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0;
    const confirm = e.key === 'Enter' || e.key === ' ';
    if (confirm && this.selected) { void this.go(this.selected); return true; }
    if (!step && !confirm) return false;
    const list = [...this.open].sort((a, b) => a.row - b.row);
    const at = this.selected ? list.indexOf(this.selected) : step > 0 ? -1 : 0;
    this.hover = null;
    this.select(list[(at + step + list.length) % list.length]!);
    return true;
  }

  private dragShip(down: PointerEvent): void {
    if (this.busy) return;
    down.preventDefault();
    this.screen.sound('pick');
    this.ship.classList.add('held');
    const a = this.from;
    const onMove = (e: PointerEvent): void => {
      const area = this.area.getBoundingClientRect();
      const px = e.clientX - area.x, py = e.clientY - area.y;
      let best = Infinity, node: MapNode | null = null, at = 0;
      for (const n of this.open) for (let i = 0; i <= 24; i++) {
        laneAt(a, this.chart.spots[n.id]!, i / 24, this.pt);
        const d = Math.hypot(this.pt.x - px, this.pt.y - py);
        if (d < best) { best = d; node = n; at = i / 24; }
      }
      if (node !== this.shipTo && at > 0.05) { this.shipTo = node; this.select(node!); }
      this.shipAt = at;
      this.placeShip();
    };
    const onUp = (): void => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      this.ship.classList.remove('held');
      if (this.shipTo && this.shipAt > 0.5) { void this.go(this.shipTo); return; }
      const back = this.shipAt;
      void this.screen.time.tween(0.25, (t) => { this.shipAt = back * (1 - ease.out(t)); this.placeShip(); }).then(() => { this.shipTo = null; });
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }

  // --- moments -----------------------------------------------------------------------------------------------------

  /** Close the chart down to one point (or open it from there). */
  private iris(at: Spot, seconds: number, opening: boolean): Promise<void> {
    if (this.screen.reduced) return Promise.resolve();
    const full = Math.hypot(this.chart.w, this.chart.h);
    const root = this.screen.root;
    return this.screen.time.tween(seconds, (t) => {
      const k = opening ? ease.out(t) : 1 - ease.inOut(t);
      root.style.clipPath = opening && t >= 1 ? '' : `circle(${Math.round(k * full)}px at ${at.x}px ${at.y}px)`;
    });
  }

  private async intro(to: number): Promise<void> {
    this.screen.sound('open');
    await this.iris(this.from, 0.7, true);
    if (this.screen.reduced) this.front = to;
    if (this.front >= to) return;
    const from = this.front;
    let tick = 0;
    await this.screen.time.tween(1.4, (t) => {
      this.front = from + (to - from) * ease.inOut(t);
      if (Math.floor(t * 9) > tick) { tick = Math.floor(t * 9); this.screen.sound('count'); }
    });
  }

  private async menu(): Promise<void> {
    if (await this.opts.onMenu?.() === 'leave') this.close(null);
  }

  private close(result: number | null): void {
    this.scout.close();
    this.screen.destroy();
    this.resolve(result);
  }

  private async go(n: MapNode): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.show(n);
    this.routeAt = 1;
    this.shipTo = n;
    this.screen.sound('patch');
    this.screen.root.classList.add('going');
    const start = this.shipAt;
    await this.screen.time.tween(this.screen.reduced ? 0.1 : 0.85 * (1 - start) + 0.1, (t) => { this.shipAt = start + (1 - start) * ease.inOut(t); this.placeShip(); });
    await this.iris(this.chart.spots[n.id]!, 0.45, false);
    this.close(n.id);
  }

  /** A follower peels off the convoy and crosses the whole chart to the green world. */
  private async flyAhead(from: DOMRect, ship: Ship): Promise<void> {
    const home = this.chart.spots[this.run.nodes.length - 1]!;
    const e = svg(hullSvg(ship.hull, 'freed'), 'sent-ship');
    this.area.append(e);
    const a: Spot = { x: from.x + from.width / 2, y: from.y, r: 0 };
    await this.screen.time.tween(this.screen.reduced ? 0.05 : 1.1, (t) => {
      const k = ease.inOut(t);
      const x = a.x + (home.x - a.x) * k, y = a.y + (home.y - a.y) * k - Math.sin(k * Math.PI) * 90;
      e.style.transform = `translate(${x}px, ${y}px) scale(${1 - k * 0.75})`;
    });
    e.remove();
    await this.screen.roll(this.safeTag.querySelector('b')!, this.run.safe - ship.crew, this.run.safe, 0.5);
  }

  private frame(dt: number): void {
    this.clock += dt;
    const frontX = this.chart.colX(this.front) + 26;
    const moved = frontX !== this.drawnFront;
    // The edge boils in steps, like something being written: ten times a second is plenty while it stands still.
    if (moved || (!this.screen.reduced && this.clock > this.nextBoil)) {
      this.nextBoil = this.clock + 0.1;
      this.field.draw(frontX, this.screen.reduced ? 0 : this.clock);
    }
    if (moved) {
      this.drawnFront = frontX;
      this.frontTag.textContent = `2.0  ${Math.round((this.front + 1.5) / 13 * 100)}%`;
      this.frontTag.style.transform = `translateX(${Math.round(Math.max(8, frontX - 62))}px)`;
      this.nodes.forEach((b, i) => b.classList.toggle('bleached', this.chart.spots[i]!.x < frontX - 40));
    }
    this.drawLanes(dt, frontX);
  }

  private drawLanes(dt: number, frontX: number): void {
    const { lanes: g, chart, run } = this;
    const flow = this.screen.reduced ? 0 : this.clock;
    g.clearRect(0, 0, chart.w, chart.h);
    g.lineCap = 'round';
    for (const l of this.lanePaths) {
      const white = chart.spots[l.a.id]!.x < frontX - 40 && chart.spots[l.b.id]!.x < frontX;
      if (l.used) {
        g.strokeStyle = white ? '#9fb6cc' : 'rgba(63,224,255,0.55)'; g.lineWidth = 2.4;
      } else if (l.open) {
        g.strokeStyle = white ? '#8aa0b8' : 'rgba(236,232,214,0.75)'; g.lineWidth = 2;
        g.setLineDash([10, 7]); g.lineDashOffset = -flow * 22;
      } else {
        g.strokeStyle = white ? '#cfdaea' : TINTS[REGION_OF(l.a.col)]!;
        if (!white) { g.globalAlpha = 0.16; g.lineWidth = 7; g.stroke(l.path); g.globalAlpha = 0.7; }
        g.lineWidth = 1.6;
      }
      g.stroke(l.path);
      g.setLineDash([]);
      g.globalAlpha = 1;
    }
    if (run.at === null) for (const n of this.open) this.strokeLane(g, chart.home, chart.spots[n.id]!, 1, 'rgba(236,232,214,0.75)', 2);

    const pulse = flow * 0.55 % 1;
    for (const n of this.open) {
      const s = chart.spots[n.id]!;
      g.strokeStyle = CYAN; g.lineWidth = 2;
      g.globalAlpha = 0.9; g.beginPath(); g.arc(s.x, s.y, s.r + 7 + Math.sin(flow * 3) * 1.6, 0, 7); g.stroke();
      if (flow) { g.globalAlpha = (1 - pulse) * 0.6; g.beginPath(); g.arc(s.x, s.y, s.r + 7 + pulse * 22, 0, 7); g.stroke(); }
      g.globalAlpha = 1;
    }
    this.drawRoute(g, dt);
    this.drawTether(g);
  }

  private strokeLane(g: CanvasRenderingContext2D, a: Spot, b: Spot, upTo: number, style: string, width: number): void {
    g.strokeStyle = style; g.lineWidth = width;
    g.beginPath();
    for (let i = 0; i <= 20; i++) {
      laneAt(a, b, i / 20 * upTo, this.pt);
      if (i) g.lineTo(this.pt.x, this.pt.y); else g.moveTo(this.pt.x, this.pt.y);
    }
    g.stroke();
  }

  /** Uplink's bounce line: it runs hop by hop, with a tick and a marker at each system. */
  private drawRoute(g: CanvasRenderingContext2D, dt: number): void {
    const hops = this.routeIds.length;
    if (!hops) return;
    const was = Math.floor(this.routeAt);
    this.routeAt = this.screen.reduced ? hops : Math.min(hops, this.routeAt + dt * Math.max(7, hops * 2.2));
    if (Math.floor(this.routeAt) > was) this.screen.sound('type');
    let a = this.from;
    for (let i = 0; i < hops; i++) {
      const part = Math.min(1, this.routeAt - i);
      if (part <= 0) break;
      const b = this.chart.spots[this.routeIds[i]!]!;
      this.strokeLane(g, a, b, part, 'rgba(63,224,255,0.22)', 11);
      this.strokeLane(g, a, b, part, CYAN, 3);
      if (part === 1) {
        const c = 9, r = b.r + 11;
        g.strokeStyle = CYAN; g.lineWidth = 2.5;
        g.beginPath();
        for (const [sx, sy] of CORNERS) {
          g.moveTo(b.x + sx * r, b.y + sy * (r - c)); g.lineTo(b.x + sx * r, b.y + sy * r); g.lineTo(b.x + sx * (r - c), b.y + sy * r);
        }
        g.stroke();
      }
      a = b;
    }
  }

  private drawTether(g: CanvasRenderingContext2D): void {
    if (!this.window || !this.shown) return;
    const s = this.chart.spots[this.shown.id]!, w = this.window;
    const right = w.dataset.side === 'right';
    const x = right ? w.offsetLeft : w.offsetLeft + w.offsetWidth, y = w.offsetTop + 17;
    const dir = right ? 1 : -1;
    g.strokeStyle = 'rgba(63,224,255,0.8)'; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(s.x + dir * (s.r + 11), s.y); g.lineTo(x - dir * 18, y); g.lineTo(x, y); g.stroke();
    g.fillStyle = CYAN; g.fillRect(s.x + dir * (s.r + 11) - 2.5, s.y - 2.5, 5, 5);
  }
}
const CORNERS = [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const;
