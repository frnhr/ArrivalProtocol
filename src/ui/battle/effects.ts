import type { ComboId } from '../../sim/types';
import { clamp, div } from './dom';
import type { Box } from './layout';

// One-shot effects over the windows. Each is a few absolutely placed elements run by the browser's own animations, and
// removes itself when it is over.

export const COMBO_NAMES: Record<ComboId, string> = {
  return: 'RETURN TO SENDER', trojan: 'TROJAN', crossfire: 'CROSSFIRE', hijack: 'HIJACK', blackhole: 'BLACK HOLE',
  ghostship: 'GHOST SHIP', tablecloth: 'TABLECLOTH', hotpotato: 'HOT POTATO', defused: 'DEFUSED', lastsecond: 'LAST SECOND',
  chain: 'CHAIN REACTION', demolition: 'DEMOLITION', eviction: 'EVICTION', forkbomb: 'FORK BOMB', regift: 'RE-GIFT',
  pickpocket: 'PICKPOCKET',
};

const BURN_MS = 420;

/**
 * The burning edge, painted once: a ragged border between "still there" and "gone", three tiles wide, that slides across
 * the tile. `mask` keeps what is left of the tile, `ember` is the glowing rim that runs along the same border.
 */
function paintBurnEdge(): { mask: string; ember: string } {
  const W = 360, H = 32, cut = (y: number, seed: number): number => {
    const n = Math.sin(y * 0.9 + seed) * 9 + Math.sin(y * 2.3 + seed * 3) * 6 + Math.sin(y * 0.37) * 12;
    return 180 + n;
  };
  const paint = (draw: (ctx: CanvasRenderingContext2D, y: number, edge: number) => void): string => {
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const ctx = c.getContext('2d')!;
    for (let y = 0; y < H; y += 2) draw(ctx, y, Math.round(cut(y, 1) / 2) * 2);
    return `url(${c.toDataURL()})`;
  };
  return {
    // The file burns from its left edge, so the part that is left is on the right.
    mask: paint((ctx, y, edge) => { ctx.fillStyle = '#000'; ctx.fillRect(edge, y, W - edge, 2); }),
    ember: paint((ctx, y, edge) => {
      const rim: [string, number, number][] = [['rgba(255,59,78,.55)', 6, 16], ['#ff3b4e', 0, 9], ['#ffe9c9', 0, 4], ['rgba(20,8,8,.9)', -7, 7]];
      for (const [color, from, width] of rim) { ctx.fillStyle = color; ctx.fillRect(edge + from, y, width, 2); }
    }),
  };
}

export class Effects {
  readonly el: HTMLDivElement;
  reduced = false;
  private edge: { mask: string; ember: string } | null = null;
  private lastCombo = { at: -10, y: 0 };

  constructor(parent: Element) { this.el = div('bt-fx', parent); }

  clear(): void { this.el.replaceChildren(); this.lastCombo.at = -10; }

  private play(el: HTMLElement, frames: Keyframe[], ms: number, easing = 'linear', delay = 0, keep = false): void {
    const a = el.animate(frames, { duration: ms, easing, delay, fill: 'both' });
    if (!keep) a.onfinish = () => el.remove();
  }

  /** A stand-in for the window a lone tile came from, so it keeps its size and colours. */
  private skin(tile: HTMLElement, box: Box, theme: string, className: string): HTMLDivElement {
    const wrap = div(`bt-skin ${className}`, this.el);
    wrap.dataset['theme'] = theme;
    wrap.style.cssText = `left:${box.x}px;top:${box.y}px;width:${box.w}px;height:${box.h}px;--row:${box.h + 2}px`;
    tile.style.removeProperty('--y');
    tile.className = tile.className.replace(/\b(hover|held|digging|burns|marked|taken|robbed|scooped|lit|last|acts|mounted|forged|slammed|stolen)\b/g, '');
    wrap.append(tile);
    return wrap;
  }

  burn(tile: HTMLElement, box: Box, theme: string, className: string): void {
    this.edge ??= paintBurnEdge();
    const wrap = this.skin(tile, box, theme, className);
    const size = `${box.w * 3}px 100%`, from = `${-box.w}px 0`, to = `${-box.w * 0.05}px 0`;
    tile.style.maskImage = this.edge.mask;
    tile.style.maskSize = size;
    tile.style.maskRepeat = 'no-repeat';
    this.play(tile, [{ maskPosition: from }, { maskPosition: to }], BURN_MS, 'linear', 0, true);
    const ember = div('bt-ember', wrap);
    ember.style.backgroundImage = this.edge.ember;
    ember.style.backgroundSize = size;
    this.play(ember, [{ backgroundPosition: from }, { backgroundPosition: to }], BURN_MS, 'linear', 0, true);
    this.play(wrap, [{ transform: 'none', filter: 'brightness(1.6)' }, { transform: 'translateX(3px)', filter: 'none', offset: 0.2 }, { transform: 'none' }], BURN_MS + 40);
    if (this.reduced) return;
    for (let i = 0; i < 9; i++) {
      const ash = div(i % 3 ? 'bt-ash' : 'bt-ash lit', this.el);
      const at = (i + 0.5) / 9;
      ash.style.left = `${box.x + at * box.w}px`;
      ash.style.top = `${box.y + box.h * (0.3 + 0.4 * ((i * 7) % 5) / 5)}px`;
      const dx = ((i * 37) % 23) - 11, up = 26 + ((i * 53) % 34);
      this.play(ash, [{ transform: 'none', opacity: 1 }, { transform: `translate(${dx}px, ${-up}px) rotate(${dx * 14}deg) scale(.3)`, opacity: 0 }], 520, 'ease-out', at * BURN_MS * 0.8);
    }
  }

  /** The update eats a file: white squares fill it one by one, then there is nothing under them. */
  eat(tile: HTMLElement, box: Box, theme: string, className: string): void {
    const wrap = this.skin(tile, box, theme, className);
    const rows = 3, size = box.h / rows, cols = Math.ceil(box.w / size), n = rows * cols;
    this.play(tile, [{ opacity: 1 }, { opacity: 1, offset: 0.6 }, { opacity: 0 }], 340, 'steps(4)', 0, true);
    for (let i = 0; i < n; i++) {
      const k = (i * 17) % n;                            // a fixed shuffle: no two neighbours in a row
      const sq = div('bt-bite', wrap);
      sq.style.cssText = `left:${(k % cols) * size}px;top:${Math.floor(k / cols) * size}px;width:${size}px;height:${size}px`;
      this.play(sq, [{ transform: 'scale(0)' }, { transform: 'scale(1)', offset: 0.25 }, { transform: 'scale(1)', offset: 0.6 }, { transform: 'scale(0)' }], 380, 'linear', (i / n) * 260);
    }
    this.play(wrap, [{ opacity: 1 }, { opacity: 1 }], 680);
  }

  /** A tile that jumps from one window to another in one tick (a hook's theft). */
  fly(tile: HTMLElement, from: Box, to: Box, theme: string, className: string): void {
    const wrap = this.skin(tile, from, theme, className);
    this.play(wrap, [{ transform: 'none' }, { transform: `translate(${(to.x - from.x) / 2}px, ${(to.y - from.y) / 2 - 40}px) rotate(-8deg) scale(1.15)` },
      { transform: `translate(${to.x - from.x}px, ${to.y - from.y}px)` }], 340, 'ease-in-out');
  }

  people(x: number, y: number, count: number): void {
    const el = div('bt-saved', this.el);
    el.innerHTML = `<span>+${count}</span>`;
    const lights = div('bt-saved-lights', el);
    lights.innerHTML = '<i></i>'.repeat(clamp(Math.round(count / 30), 2, 14));
    el.style.left = `${x}px`; el.style.top = `${y}px`;
    this.play(el, [{ transform: 'translate(-50%, 0) scale(.4)', opacity: 0 }, { transform: 'translate(-50%, -14px) scale(1.15)', opacity: 1, offset: 0.14 },
      { transform: 'translate(-50%, -22px) scale(1)', opacity: 1, offset: 0.7 }, { transform: 'translate(-50%, -64px) scale(1)', opacity: 0 }], 1900, 'ease-out');
  }

  /** People died here: the number, and their windows going out one by one. */
  lost(x: number, y: number, count: number): void {
    const el = div('bt-lost', this.el);
    el.innerHTML = `<span>-${count.toLocaleString('en-US')}</span>`;
    const lights = div('bt-lost-lights', el), n = clamp(Math.round(count / 30), 2, 14);
    for (let i = 0; i < n; i++) this.play(div('', lights), [{ opacity: 1 }, { opacity: 1, offset: 0.9 }, { opacity: 0.12 }], 420, 'linear', 200 + (i / n) * 1100, true);
    el.style.left = `${x}px`; el.style.top = `${y}px`;
    this.play(el, [{ transform: 'translate(-50%, -14px)', opacity: 0 }, { transform: 'translate(-50%, -14px)', opacity: 1, offset: 0.08 },
      { transform: 'translate(-50%, -8px)', opacity: 1, offset: 0.75 }, { transform: 'translate(-50%, 10px)', opacity: 0 }], 2600, 'ease-in');
  }

  combo(id: ComboId, x: number, y: number, now: number, width: number, height: number): void {
    // Two at once stack instead of printing over each other.
    const crowded = now - this.lastCombo.at < 1.2 && Math.abs(this.lastCombo.y - y) < 60;
    if (crowded) y = this.lastCombo.y + 58;
    this.lastCombo = { at: now, y };
    const el = div('bt-combo', this.el);
    const name = COMBO_NAMES[id];
    const half = name.length * 15 + 20;
    el.style.left = `${clamp(x, half, width - half)}px`;
    el.style.top = `${clamp(y, 130, height - 170)}px`;
    const text = div('bt-combo-text', el, name);
    text.dataset['text'] = name;
    const bar = div('bt-combo-bar', el);
    this.play(bar, [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], 200, 'cubic-bezier(.1,.9,.2,1)', 90, true);
    this.play(el, this.reduced
      ? [{ opacity: 0 }, { opacity: 1, offset: 0.1 }, { opacity: 1, offset: 0.85 }, { opacity: 0 }]
      : [{ transform: 'translate(-50%,-50%) rotate(-4deg) scale(3.2)', opacity: 0 },
        { transform: 'translate(-50%,-50%) rotate(-4deg) scale(.92)', opacity: 1, offset: 0.1 },
        { transform: 'translate(-50%,-50%) rotate(-4deg) scale(1.05)', opacity: 1, offset: 0.16 },
        { transform: 'translate(-50%,-50%) rotate(-4deg) scale(1)', opacity: 1, offset: 0.22 },
        { transform: 'translate(-50%,-50%) rotate(-4deg) scale(1.03)', opacity: 1, offset: 0.86 },
        { transform: 'translate(-50%,-50%) rotate(-4deg) scale(1.08, .02)', opacity: 0 }], 1300);
  }

  /** One to three words where the hand is: why not. */
  word(text: string, x: number, y: number): void {
    const el = div('bt-refuse', this.el, text);
    el.style.left = `${x}px`; el.style.top = `${y}px`;
    this.play(el, [{ transform: 'translate(-50%, -10px)', opacity: 0 }, { transform: 'translate(calc(-50% - 7px), -34px)', opacity: 1, offset: 0.08 },
      { transform: 'translate(calc(-50% + 6px), -34px)', offset: 0.16 }, { transform: 'translate(calc(-50% - 4px), -34px)', offset: 0.24 },
      { transform: 'translate(-50%, -34px)', opacity: 1, offset: 0.32 }, { transform: 'translate(-50%, -38px)', opacity: 1, offset: 0.8 }, { transform: 'translate(-50%, -48px)', opacity: 0 }], 1100);
  }
}
