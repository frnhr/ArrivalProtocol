const ENTITY: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s: string | number): string => String(s).replace(/[&<>"']/g, (c) => ENTITY[c] ?? c);

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, parent?: Element): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = className;
  parent?.append(e);
  return e;
}

const drawn = new WeakMap<Element, string>();

/** Replaces the contents only when they differ; the focused control keeps its focus through its data-key. */
export function setHtml(e: Element, html: string): boolean {
  if (drawn.get(e) === html) return false;
  drawn.set(e, html);
  const active = document.activeElement;
  const key = active instanceof HTMLElement && e.contains(active) ? active.dataset.key : undefined;
  e.innerHTML = html;
  if (key) e.querySelector<HTMLElement>(`[data-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
  return true;
}

export const cls = (...names: (string | false | null | undefined)[]): string => names.filter(Boolean).join(' ');
