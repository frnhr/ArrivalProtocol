import type { MapNode, Run } from '../../sim/run';
import type { State } from '../../sim/types';
import type { ScoutAsk } from './scout.worker';

/**
 * Reads systems ahead of time. What waits there is dealt for the fleet as it left the last battle, so that is the key:
 * moving files about on the map changes nothing out there, and the report must not flicker for it.
 */
export class Scout {
  private readonly worker = new Worker(new URL('./scout.worker.ts', import.meta.url), { type: 'module' });
  private readonly known = new Map<string, State | null>();

  constructor(private readonly run: Run, onReport: () => void) {
    this.worker.onmessage = (e: MessageEvent<{ key: string; state: State }>) => { this.known.set(e.data.key, e.data.state); onReport(); };
    this.worker.onerror = (e) => { throw new Error(`scout failed: ${e.message}`); };
  }

  private key(n: MapNode): string { return `${n.id}|${JSON.stringify(this.run.scouted)}`; }

  look(nodes: readonly MapNode[]): void {
    for (const n of nodes) {
      const key = this.key(n);
      if (this.known.has(key)) continue;
      this.known.set(key, null);
      this.worker.postMessage({ key, run: this.run, node: n.id } satisfies ScoutAsk);
    }
  }
  /** Null until the report is back. */
  report(n: MapNode): State | null { return this.known.get(this.key(n)) ?? null; }

  close(): void { this.worker.terminate(); }
}
