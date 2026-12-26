import { nodeById, openNode, type Run } from '../../sim/run';

// The director plays a battle several times before it deals it, which takes a fifth of a second: not on the UI thread.
export interface ScoutAsk { key: string; run: Run; node: number }

self.onmessage = (e: MessageEvent<ScoutAsk>): void => {
  const { key, run, node } = e.data;
  self.postMessage({ key, state: openNode(run, nodeById(run, node)) });
};
