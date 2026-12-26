// Where each folder window sits. Every window picks one of a few dozen spots around its hull by cost; keeping its
// present spot is cheap, so the picture stays still until a better one is clearly better.

export interface Box { x: number; y: number; w: number; h: number }

export interface Placed {
  ax: number; ay: number; ar: number;                    // the hull on screen
  w: number; h: number;
  spot: number;                                          // chosen candidate, -1 = none yet
  x: number; y: number;                                  // where the window should go
  /** Its machines on screen. No window should lie on them: they are what hands reach for. */
  parts: readonly { x: number; y: number }[];
}

/** `weight`: how much it hurts to cover it. 1 = an enemy ship. */
export interface Circle { x: number; y: number; r: number; weight: number }

interface Candidate { side: number; align: number; far: number }   // side: 1 right, -1 left, 2 below, -2 above

const CANDIDATES: Candidate[] = [];
for (const far of [0, 24, 54, 90, 140, 210]) {
  for (const side of [1, -1]) for (const align of [0.5, 0.2, 0.8, -0.05, 1.05, -0.4, 1.4]) CANDIDATES.push({ side, align, far });
  if (far < 140) for (const side of [-2, 2]) for (const align of [0.5, 0.1, 0.9]) CANDIDATES.push({ side, align, far });
}

const GAP = 12;                                          // between hull and window
const LONG = 1.4;                                        // a hull is longer than its collision circle, mostly sideways
const MARGIN = 7;                                        // between two windows
/** Costs, in pixels of distance. */
const ON_HEAD = 300, ON_PART = 250;
const PART_ROOM = 6;                                     // around the middle of a machine

const overlap = (a: Box, b: Box, pad: number): number =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) + pad)
  * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) + pad);

const scratch: Box = { x: 0, y: 0, w: 0, h: 0 };

function place(p: Placed, c: Candidate, bounds: Box, out: Box): Box {
  const reach = p.ar * LONG + GAP + c.far;
  out.w = p.w; out.h = p.h;
  if (c.side === 1) { out.x = p.ax + reach; out.y = p.ay - p.h * c.align; }
  else if (c.side === -1) { out.x = p.ax - reach - p.w; out.y = p.ay - p.h * c.align; }
  else if (c.side === 2) { out.x = p.ax - p.w * c.align; out.y = p.ay + p.ar * 0.8 + GAP + c.far; }
  else { out.x = p.ax - p.w * c.align; out.y = p.ay - p.ar * 0.8 - GAP - c.far - p.h; }
  // A window may slide along the edge of the screen, never over it.
  out.x = Math.max(bounds.x, Math.min(bounds.x + bounds.w - p.w, out.x));
  out.y = Math.max(bounds.y, Math.min(bounds.y + bounds.h - p.h, out.y));
  return out;
}

/** How much of a hull the box covers, 0..1 (by depth). */
function covers(b: Box, c: Circle, pad: number): number {
  const nx = Math.max(b.x, Math.min(b.x + b.w, c.x)), ny = Math.max(b.y, Math.min(b.y + b.h, c.y));
  const inside = c.r + pad - Math.hypot((c.x - nx) / LONG, c.y - ny);
  return inside <= 0 ? 0 : inside / (c.r + pad);
}

function crosses(x0: number, y0: number, x1: number, y1: number, b: Box): boolean {
  for (let i = 1; i < 6; i++) {
    const x = x0 + ((x1 - x0) * i) / 6, y = y0 + ((y1 - y0) * i) / 6;
    if (x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h) return true;
  }
  return false;
}

/** Moves every window along with its hull, at the spot it already has. Cheap enough for every frame. */
export function follow(items: readonly Placed[], bounds: Box): void {
  for (const p of items) {
    if (p.spot < 0) continue;
    place(p, CANDIDATES[p.spot]!, bounds, scratch);
    p.x = scratch.x; p.y = scratch.y;
  }
}

/**
 * Updates `spot`, `x`, `y` of every item. `hulls` and `heads` (arrowheads) should stay uncovered; `keepOut` must.
 * `wire` runs from the top left to the bottom right corner of its box: the line from your folder to your hull.
 */
export function layout(items: readonly Placed[], hulls: readonly Circle[], heads: readonly Circle[], keepOut: readonly Box[], bounds: Box, wire: Box | null = null): void {
  const middle = bounds.x + bounds.w / 2;
  follow(items, bounds);
  for (let round = 0; round < 3; round++) {
    let moved = false;
    for (const p of items) {
      let best = -1, bestCost = Infinity;
      for (let i = 0; i < CANDIDATES.length; i++) {
        const c = CANDIDATES[i]!;
        const b = place(p, c, bounds, scratch);
        let cost = c.far * 0.8 + Math.abs(c.align - 0.5) * 8 + (Math.abs(c.side) === 2 ? 16 : 0) - (i === p.spot ? 30 : 0);
        if (Math.abs(c.side) === 1 && c.side * (p.ax - middle) < 0) cost += 22;
        for (const k of keepOut) if (overlap(b, k, 0) > 0) cost += 900;
        if (wire && crosses(wire.x, wire.y, wire.x + wire.w, wire.y + wire.h, b)) cost += 40;
        const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
        for (const o of items) {
          if (o === p || o.spot < 0) continue;
          const area = overlap(b, o, MARGIN);
          if (area > 0) cost += 260 + area * 0.05;
          else if (crosses(p.ax, p.ay, cx, cy, o)) cost += 40;
          if (crosses(o.ax, o.ay, o.x + o.w / 2, o.y + o.h / 2, b)) cost += 40;
        }
        for (const h of hulls) {
          const c1 = covers(b, h, 2);
          if (c1 > 0) cost += h.weight * (70 + c1 * 320);
        }
        for (const h of heads) if (covers(b, h, 4) > 0) cost += ON_HEAD * h.weight;
        for (const o of items) for (const m of o.parts) {
          if (m.x > b.x - PART_ROOM && m.x < b.x + b.w + PART_ROOM && m.y > b.y - PART_ROOM && m.y < b.y + b.h + PART_ROOM) cost += ON_PART;
        }
        if (cost < bestCost) { bestCost = cost; best = i; }
      }
      if (best !== p.spot) { p.spot = best; moved = true; }
      place(p, CANDIDATES[best]!, bounds, scratch);
      p.x = scratch.x; p.y = scratch.y;
    }
    if (!moved) break;
  }
}
