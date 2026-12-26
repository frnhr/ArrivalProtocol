// Small helpers. Panes build their DOM once and change text and classes after that: never rebuild what the mouse may be over.
type Kid = Node | string | null | undefined | false;
type Props = { class?: string; title?: string; on?: Partial<{ [K in keyof HTMLElementEventMap]: (e: HTMLElementEventMap[K]) => void }>; style?: Partial<CSSStyleDeclaration>; [attr: string]: unknown };
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Props = {}, ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') e.className = String(v); else if (k === 'on') for (const [n, f] of Object.entries(v as object)) e.addEventListener(n, f as EventListener);
    else if (k === 'style') Object.assign(e.style, v); else e.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of kids) if (c) e.append(c); return e;
}
export const text = (e: Element, s: string): void => { if (e.textContent !== s) e.textContent = s; };
export const cls = (e: Element, name: string, on: boolean): void => { if (e.classList.contains(name) !== on) e.classList.toggle(name, on); };
/** Keeps a list of rows in step with data: same key, same element. */
export function rows<T>(box: Element, items: readonly T[], key: (t: T) => string, make: (t: T) => HTMLElement, update: (e: HTMLElement, t: T) => void): void {
  const old = new Map<string, HTMLElement>(); for (const e of box.children) old.set((e as HTMLElement).dataset.key ?? '', e as HTMLElement);
  let at: Element | null = box.firstElementChild;
  for (const t of items) { const k = key(t); let e = old.get(k); if (!e) { e = make(t); e.dataset.key = k; } old.delete(k); if (e !== at) box.insertBefore(e, at); else at = at.nextElementSibling; update(e, t); }
  for (const e of old.values()) e.remove();
}
export const clock = (s: number): string => { const n = Math.max(0, Math.ceil(s)); return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`; };
export const money = (n: number): string => Math.round(n).toString().replace(/\B(?=(\d{3})+$)/g, ' ');
