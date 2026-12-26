// Text that arrives over time. Everything can be hurried with `skip`.
export interface Pace { readonly skipped: boolean; skip(): void; wait(s: number): Promise<void>; /** letters per second */ type(e: Element, s: string, rate?: number): Promise<void>; count(e: Element, from: number, to: number, s: number, show?: (n: number) => string): Promise<void> }
export function pace(): Pace {
  let skipped = false; const waiting = new Set<() => void>();
  const p: Pace = {
    get skipped() { return skipped; },
    skip() { skipped = true; for (const f of [...waiting]) f(); },
    wait: (s) => skipped ? Promise.resolve() : new Promise((ok) => { const f = (): void => { clearTimeout(t); waiting.delete(f); ok(); }; const t = setTimeout(f, s * 1000); waiting.add(f); }),
    async type(e, s, rate = 70) { const t0 = performance.now(); for (;;) { const n = skipped ? s.length : Math.floor((performance.now() - t0) / 1000 * rate); e.textContent = s.slice(0, n); if (n >= s.length) return; await p.wait(1 / 40); } },
    async count(e, from, to, s, show = (n) => String(Math.round(n))) { const t0 = performance.now(); for (;;) { const k = skipped ? 1 : Math.min(1, (performance.now() - t0) / 1000 / s); e.textContent = show(from + (to - from) * k); if (k >= 1) return; await p.wait(1 / 30); } },
  };
  return p;
}
