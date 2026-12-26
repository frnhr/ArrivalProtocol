/** Small DOM helpers shared by the battle UI. */
export function div(className: string, parent?: Element, text?: string): HTMLDivElement {
  const el = document.createElement('div');
  el.className = className;
  if (text !== undefined) el.textContent = text;
  parent?.append(el);
  return el;
}

/** Writes only on change: textContent and attributes cost a style pass even when the value is the same. */
export function setText(el: Element, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}

export function setAttr(el: Element, name: string, value: string): void {
  if (el.getAttribute(name) !== value) el.setAttribute(name, value);
}

/** Restart a one-shot CSS animation class. */
export function kick(el: HTMLElement, className: string): void {
  el.classList.remove(className);
  void el.offsetWidth;                                   // the class must be seen as gone before it can start again
  el.classList.add(className);
}

export const SVG = 'http://www.w3.org/2000/svg';
export function svg<K extends keyof SVGElementTagNameMap>(name: K, parent?: Element, className?: string): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG, name) as SVGElementTagNameMap[K];
  if (className) el.setAttribute('class', className);
  parent?.append(el);
  return el;
}

export const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/** A button for the mouse. SPACE runs time and ENTER jumps, so it must never take the focus: neither by Tab nor by a click. */
export function button(className: string, parent: Element): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = className;
  b.tabIndex = -1;
  b.addEventListener('mousedown', (e) => e.preventDefault());
  parent.append(b);
  return b;
}
