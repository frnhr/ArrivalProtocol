import type { File, Forecast, Order, State, Unit } from '../../sim/types';
import { cls, esc, folderHtml, glyph, type FolderModel, type FolderRow } from '../kit';
import {
  APPROACH_AFTER, clockText, count, countText, distance, folderFiles, breathes, has, isVisible, nameOf, odds, outcome, placeOf, refKey, room, roomIdAt, roomName, short,
  aftText, signedBy, statusOf, turnsAft, sunAhead, takings, TURN_SECONDS, unit, zoneOf, type Near,
} from './read';

export type Verb = 'walk' | 'file' | 'shoot' | 'hold';

/** The file in the hand and where it would land. */
export interface Carry { file: File; from: string; over: string | null; /** The new place in its own folder. */ index: number }

export interface Look {
  s: State;
  selected: string | null;
  verb: Verb;
  carry: Carry | null;
  /** Doing nothing. */
  now: Forecast;
  /** With the hovered deed done first; null when nothing is hovered. */
  then: Forecast | null;
  /** While a file is in the hand: null = can go there, text = why not. */
  bars: ReadonlyMap<string, string | null> | null;
}

const rowsOf = (l: Look, key: string, files: readonly File[], base: (f: File) => Partial<FolderRow>): FolderRow[] => {
  const rows: FolderRow[] = files.map((file) => ({ file, ...base(file) }));
  const c = l.carry;
  if (!c) return rows;
  if (c.over === key && c.from === key) {
    const old = files.indexOf(c.file);
    rows.splice(old, 1);
    rows.splice(c.index, 0, { file: c.file, mark: 'in', note: c.index ? `place ${c.index + 1}` : 'to TOP' });
    rows.splice(c.index > old ? old : old + 1, 0, { file: c.file, mark: 'out', note: 'from here' });
    return rows;
  }
  for (const r of rows) {
    if (r.file.id !== c.file.id) continue;
    if (c.over && c.over !== key) { r.mark = 'out'; r.note = 'leaves'; } else r.held = true;
  }
  if (c.over === key && c.from !== key) rows.unshift({ file: c.file, mark: 'in', note: 'lands on TOP', ...marks(l, key, c.file, true) });
  return rows;
};

function marks(l: Look, key: string, file: File, incoming = false): Partial<FolderRow> {
  if (!key.startsWith('unit:')) return {};
  const who = key.slice(5);
  const next = takings(l.then ?? l.now, who).find((t) => t.file.id === file.id);
  if (next) return incoming ? { note: `then ${short(nameOf(l.s, next.by))} takes it` } : { mark: 'lost', note: `${short(nameOf(l.s, next.by))} takes it` };
  if (!incoming && l.then && takings(l.now, who).some((t) => t.file.id === file.id)) return { mark: 'kept', note: 'kept' };
  return {};
}

function dropState(l: Look, key: string): Pick<FolderModel, 'state' | 'bar'> {
  if (!l.carry || !l.bars) return {};
  if (l.carry.from === key) return l.carry.over === key ? { state: 'over' } : {};
  const why = l.bars.get(key);
  if (why === undefined) return {};
  if (why !== null) return { state: 'barred', bar: why };
  return { state: l.carry.over === key ? 'over' : 'legal' };
}

const freeOf = (l: Look, key: string, files: number, slots: number): number => Math.max(0, slots - files - (l.carry?.over === key && l.carry.from !== key ? 1 : 0));

// ---------------------------------------------------------------- the people

export type Density = 'open' | 'tight' | 'strip';

const pips = (u: Unit): string => `<span class="dk-pips" role="img" aria-label="${u.ap} actions left">${Array.from({ length: Math.max(2, u.ap) }, (_, i) => `<i class="${i < u.ap ? 'is-left' : ''}"></i>`).join('')}</span>`;

export function breathText(s: State, u: Unit): { text: string; harm: boolean } {
  if (u.breath !== null) return { text: `air: ${u.breath} turn${u.breath === 1 ? '' : 's'}`, harm: true };
  if (has(u.files, 'air')) return { text: 'air: suit', harm: false };
  return breathes(s, u) ? { text: 'air: room', harm: false } : { text: 'no air', harm: true };
}

export function personHtml(l: Look, u: Unit, density: Density, lampWhy: string | null): string {
  const { s } = l;
  const key = `unit:${u.id}`;
  const picked = u.id === l.selected;
  const breath = breathText(s, u);
  const lines: NonNullable<FolderModel['lines']> = [];
  const f = l.then ?? l.now;
  const signs = signedBy(f, u.id);
  const signed = signedBy(l.now, u.id);
  if (signs) lines.push({ text: `${short(nameOf(s, signs))} copies guest in. ${short(u.name)} will stand.`, as: 'harm' });
  else if (signed) lines.push({ text: 'Not signed in.', as: 'change' });
  const choking = f.choking[u.id];
  if (choking !== undefined && u.breath === null) lines.push({ text: `Out of air in ${choking} turn${choking === 1 ? '' : 's'}.`, as: 'harm' });
  if (has(u.files, 'lock')) lines.push({ text: 'The joints are sealed. Cannot act.', as: 'harm' });
  if (u.free >= 1) lines.push({ text: `${Math.floor(u.free)} free step${u.free >= 2 ? 's' : ''} left of the last walk.` });
  if (s.order === 'burn' && s.phase !== 'over') {
    const n = turnsAft(s, u);
    lines.push(n === 0 ? { text: 'In the airlock. Goes home.' } : n === null ? { text: 'No way to the airlock.', as: 'harm' } : { text: `${n} turn${n === 1 ? '' : 's'} to the airlock. ${s.clock} left.`, ...(n > s.clock ? { as: 'harm' as const } : {}) });
  }
  if (u.hold) lines.push({ text: 'Holding. Fires at the first that moves.' });
  const hasLight = has(u.files, 'light');
  const lamp = `<button type="button" class="${cls('dk-lamp', u.lamp && hasLight && 'is-on')}" data-lamp="${u.id}" data-key="lamp/${u.id}" role="switch" aria-checked="${u.lamp && hasLight}" ${lampWhy ? `disabled title="${esc(lampWhy)}"` : 'title="L"'}><span>${hasLight ? `lamp ${u.lamp ? 'on' : 'off'}` : 'no lamp'}</span>${hasLight ? '<i></i>' : ''}</button>`;
  return folderHtml({
    key,
    name: u.name,
    kind: '',
    ...(density === 'strip' ? { tail: pips(u) } : {}),
    className: cls('dk-person', picked && 'is-picked', density === 'strip' && 'is-strip', density === 'strip' && u.files.length + (l.carry?.over === key && l.carry.from !== key ? 1 : 0) <= 3 && 'is-few', u.ap === 0 && 'is-done'),
    meta: density === 'strip' ? '' : `<div class="dk-meta">${pips(u)}<span>${u.rounds} round${u.rounds === 1 ? '' : 's'}</span><span class="${breath.harm ? 'dk-harm' : ''}">${breath.text}</span>${lamp}</div>`,
    rows: rowsOf(l, key, u.files, (file) => marks(l, key, file)),
    free: freeOf(l, key, u.files.length, u.slots),
    freeRows: density === 'open',
    lines,
    ...dropState(l, key),
  });
}

// ---------------------------------------------------------------- what is in reach

const HOW: Record<Near['how'], string> = { room: 'this room', door: 'behind the door', suit: '', camera: 'by camera', cage: '' };

export function suitKind(u: Unit): string {
  return u.kind === 'standing' ? (u.alive !== null ? `standing, alive ${u.alive}` : 'standing') : u.kind === 'body' ? 'body' : u.kind === 'survivor' ? 'alive' : 'ours';
}

export function threatText(s: State, f: Forecast, by: string): { text: string; as?: 'harm' } | null {
  const t = f.threats.find((x) => x.by === by);
  if (!t?.victim) return null;
  const victim = short(nameOf(s, t.victim));
  if (t.signs) return { text: `Signs ${victim} in next.`, as: 'harm' };
  if (t.takes.length) return { text: `Takes ${t.takes.map((x) => x.kind).join(', ')} from ${victim} next.`, as: 'harm' };
  return { text: `Walks to ${victim} next.` };
}

export function nearHtml(l: Look, me: Unit | undefined, n: Near, doorWhy: string | null | undefined, hot: boolean): string {
  const { s } = l;
  const key = refKey(n.ref);
  const f = folderFiles(s, n.ref);
  const u = 'unit' in n.ref ? unit(s, n.ref.unit) : undefined;
  const files = f?.files ?? [];
  const slots = f?.slots ?? 0;
  const standing = u?.kind === 'standing';
  const lines: NonNullable<FolderModel['lines']> = [];
  let meta = '';
  let kind = HOW[n.how];
  let name = '';
  if (u) {
    name = u.name;
    kind = `${suitKind(u)}, ${n.steps} tile${n.steps === 1 ? '' : 's'}`;
    const threat = threatText(s, l.then ?? l.now, u.id);
    if (standing && me) meta = `<div class="dk-meta"><span>${shotText(s, me, u)}</span><span class="dk-wide">burns ${burns(u)}</span></div>`;
    if (standing && me) lines.push({ text: `A shot is ${heardText(s, me)}.` });
    if (threat) lines.push(threat);
    if (standing && me?.took) lines.push({ text: `${short(me.name)} already took a file this turn.` });
  } else if ('room' in n.ref) {
    name = roomName(s, n.ref.room);
    const r = room(s, n.ref.room);
    const state = [
      has(files, 'light') ? 'lit' : 'dark',
      r?.filling ? `air in ${r.filling} turn${r.filling === 1 ? '' : 's'}` : has(files, 'air') ? 'air' : 'no air',
      ...(has(files, 'lock') ? ['doors sealed'] : []),
      ...(has(files, 'guest') ? ['held by guest'] : []),
    ].join(', ');
    const open = n.door ? s.doors.find((d) => d.id === n.door)?.open : undefined;
    const button = n.door && open === false ? `<button type="button" class="dk-open" data-door="${n.door}" data-key="door/${n.door}" ${doorWhy ? `disabled title="${esc(doorWhy)}"` : ''}>open</button>` : n.door ? '<span class="dk-right">door open</span>' : '';
    meta = `<div class="dk-meta"><span>${state}</span>${button}</div>`;
  } else name = 'CAGE';
  return folderHtml({
    key, name, kind, meta, lines,
    className: cls('dk-near-card', standing && 'is-standing', hot && 'is-hot'),
    rows: rowsOf(l, key, files, (file) => {
      const i = files.indexOf(file);
      return { ...marks(l, key, file), ...(standing && i > 0 ? { still: true, note: 'under' } : standing && file.kind === 'guest' && me && n.steps > 1 ? { note: 'stand next to it' } : {}) };
    }),
    free: freeOf(l, key, files.length, slots),
    freeRows: false,
    ...dropState(l, key),
  });
}

const burns = (u: Unit): string => u.files[0]?.kind ?? 'nothing';

export function shotText(s: State, me: Unit, u: Unit): string {
  const o = odds(s, me, u);
  return o === null ? 'no shot' : `shot ${o}%`;
}

export function heardText(s: State, me: Unit | undefined): string {
  const rooms = me ? zoneOf(s, me) : [];
  return rooms.length ? `heard in ${rooms.map((r) => roomName(s, r)).join(', ')}` : 'heard by nobody';
}

export function cageHtml(l: Look): string {
  const { s } = l;
  const key = 'cage';
  return folderHtml({
    key, name: 'CAGE', kind: `guest only, ${s.cageSlots} slot${s.cageSlots === 1 ? '' : 's'}`, className: 'dk-near-card dk-cage',
    rows: rowsOf(l, key, s.cage, () => ({ still: true, note: 'shut' })),
    free: freeOf(l, key, s.cage.length, s.cageSlots), freeRows: false, ...dropState(l, key),
  });
}

/** A suit under the pointer: its folder, the odds, who hears it. */
export function tipHtml(l: Look, u: Unit, me: Unit | undefined, shootWhy: string | null): string {
  const { s } = l;
  const n = me ? distance(me.at, u.at) : 0;
  const steps = me ? `, ${n} tile${n === 1 ? '' : 's'}` : '';
  const lines: NonNullable<FolderModel['lines']> = [];
  const threat = threatText(s, l.now, u.id);
  if (threat) lines.push(threat);
  if (u.called) lines.push({ text: 'Called to the airlock.' });
  if (u.stalled) lines.push({ text: `Loses ${u.stalled} action${u.stalled === 1 ? '' : 's'} next turn.` });
  if (u.kind === 'standing') {
    lines.push(shootWhy ? { text: `No shot. ${shootWhy}` } : { text: `${me ? shotText(s, me, u).replace(/^./, (c) => c.toUpperCase()) : ''}, burns ${burns(u)}. ${heardText(s, me).replace(/^./, (c) => c.toUpperCase())}.` });
  }
  return folderHtml({
    key: `tip:${u.id}`, name: u.name, kind: `${suitKind(u)}${steps}`, inert: true, free: Math.max(0, u.slots - u.files.length), freeRows: false, lines,
    rows: u.files.map((file) => ({ file })),
  });
}

// ---------------------------------------------------------------- the top edge

export function topHtml(s: State, theirs: boolean, narrow: boolean): string {
  const c = count(s);
  const total = Math.max(s.clock, s.clock + s.turn - 1);
  const ticks = Array.from({ length: total }, (_, i) => `<i class="${i < total - s.clock ? '' : 'is-left'}"></i>`).join('');
  const sun = sunAhead(s, 8);
  const change = sun ? sun.findIndex((x) => x !== sun[0]) : -1;
  const sunHtml = sun ? `<div class="dk-cell"><span class="dk-label">SUN</span><span class="dk-sun" aria-hidden="true">${sun.map((x) => `<i class="${x ? 'is-lit' : ''}"></i>`).join('')}</span><b>${sun[0] ? 'lit' : 'dark'}</b>${change > 0 ? `<span class="dk-label">${sun[0] ? 'dark' : 'lit'} in ${change}</span>` : ''}</div>` : '';
  const late = s.clock <= 3;
  const burn = s.order === 'burn';
  return `<div class="dk-cell"><b>${esc(s.deck.ship)}</b><span class="dk-label">TURN ${s.turn},</span><span class="dk-whose${theirs ? ' is-theirs' : ''}">${s.phase === 'over' ? 'OVER' : theirs ? 'THEIRS' : 'YOURS'}</span></div>
<div class="${cls('dk-cell', late && 'is-late')}"><span class="dk-label">${burn ? 'BURN ENDS IN' : s.order === 'dock' ? 'DOCKS WITHIN' : 'NO RETURN IN'}</span><b>${s.clock} turn${s.clock === 1 ? '' : 's'}</b><span class="dk-ticks" aria-hidden="true">${ticks}</span></div>
<div class="dk-cell"><span class="dk-label">${narrow ? 'APPROACH' : 'CLOSEST APPROACH'}</span><b>${clockText(s.clock * TURN_SECONDS + APPROACH_AFTER)}</b></div>${sunHtml}
<button type="button" class="dk-cell dk-count" data-manifest data-key="manifest" title="M"><span class="dk-label">MANIFEST ${c.total}</span><span>${c.alive} alive</span><span>${c.dead} dead</span><span>${c.standing} standing</span></button>
<button type="button" class="dk-cell dk-guest" data-manifest tabindex="-1" title="${esc(countText(c))}">${narrow ? `GUEST ${c.guests}, UNACCOUNTED ${c.unaccounted}, NOT SEEN ${c.roomsUnseen}` : esc(countText(c))}</button>
<button type="button" class="dk-cell dk-menu" data-menu data-key="menu"><span class="k-key">Esc</span></button>`;
}

// ---------------------------------------------------------------- the verbs

export interface VerbState { why: string | null; note: string }
export function verbsHtml(o: { verb: Verb; verbs: Record<Verb, VerbState>; end: string; asking: boolean; theirs: boolean; ready: boolean; busy: boolean; canEnd: boolean; undo: boolean; ride: boolean; helm: boolean; rideIn: number; hold: boolean }): string {
  const names: Record<Verb, string> = { walk: 'WALK', file: 'MOVE FILE', shoot: 'SHOOT', hold: 'HOLD' };
  const buttons = (Object.keys(names) as Verb[]).map((v, i) => {
    if (v === 'hold' && !o.hold) return '';
    const x = o.verbs[v];
    return `<button type="button" class="${cls('dk-verb', o.verb === v && !x.why && 'is-set')}" data-verb="${v}" data-key="verb/${v}" aria-pressed="${o.verb === v}" ${o.busy || x.why ? 'disabled' : ''}><span class="k-key">${i + 1}</span><span><b>${names[v]}</b><em>${esc(x.why ?? x.note)}</em></span></button>`;
  }).join('');
  return `${buttons}${o.undo ? '<button type="button" class="dk-verb dk-undo" data-undo data-key="undo"><span class="k-key">Z</span><span><b>UNDO</b><em>last walk</em></span></button>' : ''}${o.helm ? '<button type="button" class="dk-verb dk-order-now" data-manifest data-key="helm"><span class="k-key">M</span><span><b>HELM</b><em>dock or burn</em></span></button>' : ''}${o.ride ? '<button type="button" class="dk-verb dk-ride" data-ride data-key="ride"><span class="k-key">R</span><span><b>RIDE IN</b><em>stop here, dock</em></span></button>' : o.rideIn > 0 ? `<button type="button" class="dk-verb dk-ride" disabled><span class="k-key">R</span><span><b>RIDE IN IN ${o.rideIn} TURN${o.rideIn === 1 ? '' : 'S'}</b><em>she is lining up</em></span></button>` : ''}<button type="button" class="${cls('dk-verb', 'dk-end', o.asking && 'is-asking', o.ready && 'is-ready')}" data-end data-key="end" ${o.busy || !o.canEnd ? 'disabled' : ''}><span class="k-key">Space</span><span><b>${o.theirs ? 'THEIR TURN' : o.asking ? 'END IT ANYWAY' : 'END TURN'}</b><em>${esc(o.theirs ? 'click to hurry' : o.end)}</em></span></button>`;
}

// ---------------------------------------------------------------- the helm

export interface HelmLook { s: State; by: Unit | null; why: Record<Order, string | null>; slot: Order | null; held: Order | null; over: boolean }

export function helmHtml(h: HelmLook): string {
  const { s } = h;
  const c = count(s);
  const people = s.units.filter((u) => u.manifest);
  const team = s.units.filter((u) => u.kind === 'crew' && !u.manifest);
  const line = (u: Unit) => {
    const st = statusOf(u);
    const seen = st !== 'UNACCOUNTED';
    const lost = s.lost.find((x) => x.unit === u.id);
    const where = !seen ? '' : isVisible(u) ? roomName(s, roomIdAt(s, u.at)) : lost ? `lost from sight, turn ${lost.turn}: ${roomName(s, roomIdAt(s, lost.at))}` : roomName(s, roomIdAt(s, placeOf(u)));
    return `<tr class="is-${st.toLowerCase()}"><td>${esc(u.name)}</td><td>${st}${u.kind === 'standing' && u.alive !== null && seen ? `, alive ${u.alive}` : ''}</td><td>${esc(where)}</td></tr>`;
  };
  const card = (o: Order) => {
    const r = outcome(s, o);
    const dock = o === 'dock';
    const chosen = (h.slot ?? h.held) === o;
    const why = h.why[o];
    const ours = s.units.filter((u) => statusOf(u) === 'ALIVE' || (isVisible(u) && u.alive !== null));
    const rows = ours.map((u) => {
      const n = dock ? 0 : turnsAft(s, { ...u, at: placeOf(u) });
      const late = !dock && (n === null || n > s.rules.burnTurns);
      return `<tr class="${late ? 'dk-harm' : ''}"><td>${esc(u.name)}</td><td>${dock ? 'comes home' : aftText(n)}</td></tr>`;
    }).join('');
    const guests = r.guests.length;
    const may = c.unaccounted ? `${c.unaccounted} unaccounted for.` : '';
    const kept = r.caged ? ` ${r.caged} in the cage.` : '';
    return `<div class="${cls('dk-order', chosen && 'is-chosen', h.slot && h.slot !== o && 'is-other')}">
<button type="button" class="${cls('k-row', h.slot === o && 'is-out', h.held === o && 'is-held')}" data-order="${o}" data-key="order/${o}" ${why || h.slot ? 'disabled' : ''}>${glyph(o)}<span class="k-row-name">${o.toUpperCase()}</span><span class="k-row-end">${h.slot === o ? 'in the slot' : why ? '' : 'drag to the helm'}</span></button>
<p class="k-say">${dock ? 'She docks at Threshold. Everything aboard comes home.' : `She falls. ${s.rules.burnTurns} turns to reach the airlock. Only what is in it comes home.`}</p>
<div class="dk-fate"><div><b>${dock ? r.home.length : `${r.home.length}<i>/${ours.length}</i>`}</b><span>${dock ? (r.home.length === 1 ? 'comes home' : 'come home') : 'in the airlock now'}</span></div>
<div class="${guests ? 'dk-harm' : ''}"><b>${guests}${c.unaccounted ? '<i>+?</i>' : ''}</b><span>${guests === 1 ? 'guest' : 'guests'} ${dock ? 'on the station' : 'in the airlock'}</span></div></div>
<h3>${dock ? 'ALIVE' : 'WALK TO THE AIRLOCK'}</h3><table><tbody>${rows}</tbody></table>
<h3 class="${guests || c.unaccounted ? 'dk-harm' : ''}">${dock ? 'WALKS ONTO THE STATION' : 'STANDING IN THE AIRLOCK'}</h3><p>${esc([guests ? `${r.guests.map((g) => (g.includes(',') ? short(g) : `guest in ${g}`)).join(', ')}.` : 'None known.', may].filter(Boolean).join(' '))}</p>
<h3>${dock ? 'FILES' : 'FILES IN THE AIRLOCK'}</h3><p>${esc(r.files)}.${kept}</p>${dock ? '' : `<p class="k-dim">Left behind: ${esc(r.filesLeft)}.</p>`}</div>`;
  };
  const barred = h.why.dock ?? h.why.burn;
  const slot = h.slot
    ? `<div class="k-row is-in">${glyph(h.slot)}<span class="k-row-name">${h.slot}</span><span class="k-row-end">not sent yet</span></div>`
    : s.order ? `<div class="k-row">${glyph(s.order)}<span class="k-row-name">${s.order}</span><span class="k-row-end">sent</span></div>`
      : '<div class="k-row is-free"><span>empty</span></div>';
  return `<header class="dk-helm-head"><b>${esc(s.deck.ship)}</b><span>MANIFEST AND HELM</span><button type="button" data-close data-key="close"><span class="k-key">Esc</span> close</button></header>
<div class="dk-helm-body"><div class="dk-manifest"><table><caption>MANIFEST, ${c.total}</caption><tbody>${people.map(line).join('')}</tbody></table>
<table><caption>OURS</caption><tbody>${team.map(line).join('')}</tbody></table>
<p class="dk-counts">${c.alive} alive. ${c.dead} dead. ${c.standing} standing. ${c.unaccounted} unaccounted for.</p><p class="dk-counts">${esc(countText(c))}</p></div>
<div class="${cls('dk-helm-right', h.slot && 'is-loaded')}"><button type="button" class="${cls('dk-slot', h.held && 'is-legal', h.over && 'is-over')}" data-slot data-key="slot" ${h.slot || s.order || barred ? 'tabindex="-1"' : ''}><span class="dk-label">HELM, 1 SLOT</span>${slot}</button>
<div class="dk-orders">${card('dock')}${card('burn')}</div>
<footer>${h.slot && h.by
    ? `<p class="k-say">${esc(short(h.by.name))} gives the order. It cannot be taken back.</p><button type="button" class="k-btn" data-take data-key="take">TAKE IT OUT</button><button type="button" class="k-btn is-set" data-confirm data-key="confirm">CONFIRM ${h.slot.toUpperCase()}</button>`
    : `<p class="k-say k-dim">${esc(s.order ? `The order is given: ${s.order}.` : barred ? `No order from here. ${barred.replace(/\.?$/, '.')}` : 'Drag one order into the helm.')}</p>`}</footer></div></div>`;
}
