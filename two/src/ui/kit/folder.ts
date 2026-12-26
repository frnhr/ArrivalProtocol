import type { FileKind } from '../../sim/types';
import { cls, esc } from './dom';
import { glyph } from './glyphs';

export interface FolderRow {
  file: { id: number; kind: FileKind };
  /** lost: will be taken from here. kept: would have been taken, is not now. in / out: the move being tried. */
  mark?: 'lost' | 'kept' | 'in' | 'out' | undefined;
  /** Text at the right end instead of TOP. */
  note?: string | undefined;
  /** It cannot be taken hold of. */
  still?: boolean | undefined;
  held?: boolean | undefined;
}
export interface FolderModel {
  /** Goes into data-folder; "unit:okafor", "room:galley", "cage". */
  key: string;
  name: string;
  kind?: string | undefined;
  /** Raw HTML at the right end of the name line, instead of `kind`. */
  tail?: string | undefined;
  /** Raw HTML between the name and the files (counters, switches). */
  meta?: string | undefined;
  rows: FolderRow[];
  free: number;
  /** Every free slot as a row of its own, or one line with the count. */
  freeRows: boolean;
  lines?: { text: string; as?: 'harm' | 'change' | undefined }[] | undefined;
  state?: 'legal' | 'over' | 'barred' | undefined;
  /** Why nothing can be dropped here. */
  bar?: string | undefined;
  className?: string | undefined;
  /** No tab stops, no handles. */
  inert?: boolean | undefined;
}

export function rowHtml(r: FolderRow, top: boolean, folder: string, inert = false): string {
  const note = r.note ?? (top ? 'TOP' : '');
  const name = cls('k-row', top && 'is-top', r.mark && `is-${r.mark}`, r.still && 'is-still', r.held && 'is-held');
  const body = `${glyph(r.file.kind)}<span class="k-row-name">${r.file.kind}</span>${note ? `<span class="k-row-end">${esc(note)}</span>` : ''}`;
  if (inert || r.still) return `<div class="${name}">${body}</div>`;
  return `<button type="button" class="${name}" data-file="${r.file.id}" data-key="${folder}/${r.file.id}" aria-label="${r.file.kind}${top ? ', top' : ''}${note && note !== 'TOP' ? `, ${esc(note)}` : ''}">${body}</button>`;
}

export function folderHtml(m: FolderModel): string {
  let top = true;
  const rows = m.rows.map((r) => {
    const first = top && r.mark !== 'out';
    if (first) top = false;
    return rowHtml(r, first, m.key, m.inert);
  });
  if (m.free > 0) {
    if (m.freeRows) for (let i = 0; i < m.free; i++) rows.push('<div class="k-row is-free"><span class="k-row-end">free</span></div>');
    else rows.push(`<div class="k-row is-free"><span>${m.free} free</span></div>`);
  } else rows.push('<div class="k-row is-free is-full"><span>full</span></div>');
  const lines = (m.lines ?? []).map((l) => `<div class="${cls('k-folder-line', l.as && `is-${l.as}`)}">${esc(l.text)}</div>`).join('');
  return `<section class="${cls('k-folder', m.state && `is-${m.state}`, m.className)}" data-folder="${esc(m.key)}" aria-label="${esc(m.name)}">
<header class="k-folder-head"><span class="k-folder-name">${esc(m.name)}</span>${m.tail ?? (m.kind ? `<span class="k-folder-kind">${esc(m.kind)}</span>` : '')}</header>
${m.meta ?? ''}<div class="k-rows">${rows.join('')}</div>${lines}${m.bar ? `<div class="k-folder-bar">${esc(m.bar)}</div>` : ''}</section>`;
}
