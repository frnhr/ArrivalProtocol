import './radio.css';
import { el } from './kit';

export interface Radio {
  /** A line from one of ours. From the desk the text is empty: the line opens and nobody fills it. */
  say(lines: readonly { from: string; text: string }[]): void;
  /** A sheet to read, over the deck. Resolves when it is put away. */
  read(lines: readonly string[]): Promise<void>;
  clear(): void;
}

const HOLD = 6500, GAP = 1300;

export function createRadio(root: HTMLElement, key: () => void): Radio {
  const box = el('div', 'rd', root);
  box.setAttribute('role', 'log');
  const waiting: { from: string; text: string }[] = [];
  let timer = 0;
  const next = (): void => {
    timer = 0;
    const l = waiting.shift();
    if (!l) return;
    const p = el('p', '', box), who = el('b', '', p), what = el('span', '', p);
    who.textContent = l.from;
    if (l.text) what.textContent = l.text; else what.append(document.createElement('i'));
    while (box.children.length > 3) box.firstChild!.remove();
    key();
    const life = l.text ? HOLD : 4200;
    setTimeout(() => p.classList.add('is-old'), life);
    setTimeout(() => p.remove(), life + 900);
    timer = window.setTimeout(next, l.text ? GAP : 3600);
  };
  return {
    say(lines) { waiting.push(...lines); if (waiting.length > 4) waiting.splice(0, waiting.length - 4); if (!timer) next(); },
    read: (lines) => new Promise((done) => {
      const veil = el('div', 'rd-paper', root), sheet = el('div', '', veil);
      veil.setAttribute('role', 'dialog');
      veil.setAttribute('aria-modal', 'true');
      for (const l of lines) el('p', '', sheet).textContent = l || '\u00a0';
      const b = el('button', '', sheet);
      b.textContent = 'CLOSE';
      const keys = (e: KeyboardEvent): void => { e.stopImmediatePropagation(); if (['Enter', 'Escape', ' '].includes(e.key)) { e.preventDefault(); if (!e.repeat) shut(); } };
      const shut = (): void => { removeEventListener('keydown', keys, true); veil.remove(); done(); };
      addEventListener('keydown', keys, true);
      b.onclick = shut;
      b.focus();
    }),
    clear() { waiting.length = 0; clearTimeout(timer); timer = 0; box.replaceChildren(); },
  };
}
