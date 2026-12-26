import { render, type SoundName } from './bank';

const self_ = self as unknown as { onmessage: ((e: MessageEvent<SoundName[]>) => void) | null; postMessage(m: unknown, move: Transferable[]): void };
self_.onmessage = (e) => {
  for (const name of e.data) {
    const r = render(name);
    self_.postMessage(r, r.takes.map((t) => t.buffer as ArrayBuffer));
  }
};
