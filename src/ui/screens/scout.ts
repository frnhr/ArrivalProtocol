import { nodeById, openNode, type MapNode, type Run } from '../../sim/run';
import type { State } from '../../sim/types';
import type { ScoutAsk } from './scout.worker';

/**
 * Reads systems ahead of time. What waits there is dealt for the fleet as it left the last battle, so that is the key:
 * moving files about on the map changes nothing out there, and the report must not flicker for it.
 */
export class Scout {
  private worker: Worker | null = null;
  private closed = false;
  private readonly known = new Map<string, State | null>();

  constructor(private readonly run: Run, private readonly onReport: () => void) {
    // Some pages that embed the game allow no workers. Then the same work is done here, at the price of a short hitch.
    try {
      this.worker = new Worker(new URL('./scout.worker.ts', import.meta.url), { type: 'module' });
      this.worker.onmessage = (e: MessageEvent<{ key: string; state: State }>) => this.know(e.data.key, e.data.state);
      this.worker.onerror = (e) => { this.workHere(e.message); };
    } catch (error) { this.workHere(error); }
  }

  private know(key: string, state: State): void { this.known.set(key, state); this.onReport(); }

  private workHere(why: unknown): void {
    console.warn('no scout in the background', why);
    this.worker?.terminate();
    this.worker = null;
    for (const [key, state] of this.known) if (!state) this.dealHere(key);
  }
  private dealHere(key: string): void {
    setTimeout(() => {
      if (!this.closed) this.know(key, openNode(structuredClone(this.run), nodeById(this.run, Number(key.split('|', 1)[0]))));
    });
  }

  private key(n: MapNode): string { return `${n.id}|${JSON.stringify(this.run.scouted)}`; }

  look(nodes: readonly MapNode[]): void {
    for (const n of nodes) {
      const key = this.key(n);
      if (this.known.has(key)) continue;
      this.known.set(key, null);
      if (this.worker) this.worker.postMessage({ key, run: this.run, node: n.id } satisfies ScoutAsk);
      else this.dealHere(key);
    }
  }
  /** Null until the report is back. */
  report(n: MapNode): State | null { return this.known.get(this.key(n)) ?? null; }

  close(): void { this.closed = true; this.worker?.terminate(); }
}
