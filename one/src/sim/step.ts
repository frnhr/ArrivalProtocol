import { BEAT, FILES, HULLS, PROGRAM_BELOW, TUNE, WEAPONS } from './files';
import type { Act, Action, Body, BodySeed, Cause, ComboId, FileInst, FileKind, State } from './types';

// The whole game in one file: `start` begins an action, `tick` moves the world 1/10 beat. The world only ticks while an
// action is in progress. No randomness and no clock in here, so previews, undo, replays and bots all agree with play.

// ---------------------------------------------------------------- reading a state

// These two run many times per body per tick, and the director and the preview run thousands of ticks: plain loops.
export function has(b: Body, kind: FileKind): boolean {
  for (const f of b.files) if (f.kind === kind) return true;
  return false;
}
export function bodyById(s: State, id: number | null): Body | undefined {
  if (id !== null) for (const b of s.bodies) if (b.id === id) return b;
  return undefined;
}
export const isShip = (b: Body): boolean => HULLS[b.hull].ship;
/** White: a ship the update flies, and you are not in there with it. A loose update floating in space flies nothing. */
export const isWhite = (b: Body): boolean => isShip(b) && has(b, 'update') && !has(b, 'you');
export const bubbleUp = (b: Body): boolean => has(b, 'shield') && b.bubbleDown === 0;
/** A white ship's bubble also keeps your hands out. */
export const closed = (b: Body): boolean => isWhite(b) && bubbleUp(b);

export function findFile(s: State, id: number): { body: Body; index: number; file: FileInst } | null {
  for (const body of s.bodies) {
    const index = body.files.findIndex((f) => f.id === id);
    if (index >= 0) return { body, index, file: body.files[index]! };
  }
  return null;
}

/** Your own ship is at your fingertips; anywhere else you dig one beat per file on top. */
export const digBeats = (s: State, body: Body, index: number): number => (body.id === s.youBody ? 0 : index);

const under = (body: Body, index: number, program: FileKind): boolean => index > 0 && body.files[index - 1]!.kind === program;

/** A clock doubles whatever is under it: weapons, a shield's bubble, an engine's speed, even the update's appetite. */
const pace = (body: Body, kind: FileKind): number => body.files.some((f, i) => f.kind === kind && under(body, i, 'clock')) ? 2 : 1;

const lockedBy = (s: State, body: Body, index: number): boolean =>
  body.id !== s.youBody && under(body, index, 'lock');

export function transferBeats(body: Body, index: number): number {
  const size = FILES[body.files[index]!.kind].size;
  return under(body, index, 'zip') ? Math.max(1, Math.ceil(size / 2)) : size;
}

/** What a ship is called without its number: "TWIN 2" is a TWIN. */
export const typeName = (b: Body): string => b.name.replace(/ \d+$/, '');

/** The weapon or engine an arrow belongs to: re-aiming a ship means reaching the topmost of these. */
export function arrowIndex(b: Body): number {
  return b.files.findIndex((f) => WEAPONS.has(f.kind) || f.kind === 'engine' || f.kind === 'link');
}

/** Math.hypot guards against overflow we cannot have, and costs several times as much. */
const dist2d = (dx: number, dz: number): number => Math.sqrt(dx * dx + dz * dz);

const clampArena = (x: number, z: number): { x: number; z: number } => ({
  x: Math.max(-TUNE.arena.x, Math.min(TUNE.arena.x, x)),
  z: Math.max(-TUNE.arena.z, Math.min(TUNE.arena.z, z)),
});

/** Where a fly order really ends: inside the arena, inside range, and not on top of a big body. */
export function flyPoint(s: State, x: number, z: number): { x: number; z: number; dist: number } {
  const me = bodyById(s, s.youBody)!;
  let p = clampArena(x, z);
  let dx = p.x - me.x, dz = p.z - me.z;
  let dist = dist2d(dx, dz);
  if (dist > TUNE.flyMax) {
    p = { x: me.x + (dx / dist) * TUNE.flyMax, z: me.z + (dz / dist) * TUNE.flyMax };
  }
  for (const b of s.bodies) {
    if (b.id === me.id || (!isShip(b) && b.hull !== 'moon' && b.hull !== 'rock')) continue;
    const gap = HULLS[b.hull].r + HULLS[me.hull].r + 0.3;
    dx = p.x - b.x; dz = p.z - b.z;
    dist = dist2d(dx, dz);
    if (dist < gap) {
      const ux = dist > 0.01 ? dx / dist : 1, uz = dist > 0.01 ? dz / dist : 0;
      p = clampArena(b.x + ux * gap, b.z + uz * gap);
    }
  }
  return { ...p, dist: dist2d(p.x - me.x, p.z - me.z) };
}

export type Refusal =
  | 'busy' | 'gone' | 'bubble' | 'locked' | 'full' | 'you-need-a-ship' | 'no-engine' | 'no-arrow' | 'not-yours'
  | 'gate-dark' | 'same-place' | 'over' | 'too-near';

export interface Cost { dig: number; left: number; touching: number | null }

/** What an action would cost, or why it cannot be done. The UI, the preview and the bots all ask here. */
export function check(s: State, a: Action): { ok: true; cost: Cost } | { ok: false; why: Refusal } {
  const no = (why: Refusal): { ok: false; why: Refusal } => ({ ok: false, why });
  const yes = (dig: number, left: number, body?: Body, other?: Body): { ok: true; cost: Cost } => ({
    ok: true,
    cost: {
      dig: dig * BEAT, left: left * BEAT,
      touching: body && isWhite(body) ? body.id : other && isWhite(other) ? other.id : null,
    },
  });
  if (s.over) return no('over');
  if (s.act) return no('busy');
  switch (a.type) {
    case 'wait': return yes(0, Math.max(1, a.beats));
    case 'jump': {
      const me = bodyById(s, s.youBody);
      return me && s.tick >= s.gateAt ? yes(0, 0) : no('gate-dark');
    }
    case 'fly': {
      const me = bodyById(s, s.youBody)!;
      if (!has(me, 'engine')) return no('no-engine');
      const p = flyPoint(s, a.x, a.z);
      if (p.dist < 0.5) return no('too-near');
      return yes(0, Math.max(1, Math.ceil(p.dist / (TUNE.flySpeed * pace(me, 'engine')))));
    }
    case 'aim': {
      const b = bodyById(s, a.body), t = bodyById(s, a.target);
      if (!b || !t || b.id === t.id) return no('gone');
      const at = arrowIndex(b);
      if (at < 0) return no('no-arrow');
      if (closed(b)) return no('bubble');
      if (b.target === t.id) return no('same-place');
      let extra = 0;
      if (b.hull === 'missile' && s.mods.patches.includes('returns')) extra += 2;
      if (isWhite(b) && s.mods.patches.includes('aimassist')) extra += 1;
      return yes(digBeats(s, b, at), 1 + extra, b);
    }
    case 'rm':
    case 'sleep': {
      const exe = findFile(s, a.exe);
      if (!exe || exe.file.kind !== a.type) return no('gone');
      if (isWhite(exe.body)) return no('not-yours');
      const reach = digBeats(s, exe.body, exe.index);
      if (a.type === 'sleep') {
        const b = bodyById(s, a.body);
        if (!b) return no('gone');
        return closed(b) ? no('bubble') : yes(reach, 1, b);
      }
      const hit = findFile(s, a.file);
      if (!hit || hit.file.id === exe.file.id || hit.file.kind === 'you') return no('gone');
      if (closed(hit.body)) return no('bubble');
      return yes(reach, 1, hit.body);                       // it reaches any depth: that is what makes it worth a slot
    }
    case 'drop':
    case 'move': {
      const src = findFile(s, a.file);
      if (!src) return no('gone');
      if (closed(src.body)) return no('bubble');
      if (lockedBy(s, src.body, src.index)) return no('locked');
      const dig = digBeats(s, src.body, src.index);
      if (a.type === 'drop') {
        if (src.file.kind === 'you') return no('you-need-a-ship');
        if (src.body.hull === 'loose') return no('same-place');
        return yes(dig, transferBeats(src.body, src.index), src.body);
      }
      const to = bodyById(s, a.to);
      if (!to) return no('gone');
      if (to.id === src.body.id) {
        if (isWhite(to)) return no('not-yours');
        const at = Math.max(0, Math.min(to.files.length - 1, a.index));
        return at === src.index ? no('same-place') : yes(0, 1);
      }
      if (closed(to)) return no('bubble');
      if (to.files.length >= to.slots) return no('full');
      if (src.file.kind === 'you' && !isShip(to)) return no('you-need-a-ship');
      return yes(dig, transferBeats(src.body, src.index), src.body, to);
    }
  }
}

// ---------------------------------------------------------------- making things

export function makeFile(s: State, kind: FileKind): FileInst {
  const def = FILES[kind];
  return { id: s.nextId++, kind, t: (def.period ?? 0) * BEAT, n: def.charges ?? 0 };
}

/** One name per body, given once and kept: the second TWIN is TWIN 2 for good, whatever becomes of the first. */
function freeName(s: State, want: string): string {
  const taken = (name: string): boolean => s.bodies.some((b) => b.name === name);
  if (!taken(want)) return want;
  const stem = want.replace(/ \d+$/, '');
  let n = 2;
  while (taken(`${stem} ${n}`)) n++;
  return `${stem} ${n}`;
}

export function addBody(s: State, seed: BodySeed): Body {
  const def = HULLS[seed.hull];
  const b: Body = {
    id: s.nextId++, hull: seed.hull, name: freeName(s, seed.name ?? def.name), x: seed.x, z: seed.z,
    slots: def.slots, files: seed.files.map((k) => makeFile(s, k)), target: null, crew: seed.crew ?? 0,
    freed: (seed.freed ?? false) && !seed.files.includes('update'), ttl: seed.ttl === undefined ? null : seed.ttl * BEAT, bubbleDown: 0, asleep: 0,
    owner: null, age: 0, bounce: 0, turned: false,
  };
  if (b.files.length > b.slots) throw new Error(`${b.name} holds ${b.slots} files, got ${b.files.length}`);
  s.bodies.push(b);
  return b;
}

export function cloneState(s: State): State {
  return {
    ...s,
    bodies: s.bodies.map((b) => ({ ...b, files: b.files.map((f) => ({ ...f })) })),
    act: s.act ? { ...s.act, action: { ...s.act.action }, lifted: s.act.lifted ? { ...s.act.lifted } : null } : null,
    waves: s.waves.slice(),
    flare: s.flare ? { ...s.flare } : null,
    entry: s.entry ? { ...s.entry } : null,
    events: [],
    combos: s.combos.slice(),
    shake: s.shake.slice(),
  };
}

// ---------------------------------------------------------------- what a hit does

function combo(s: State, id: ComboId, body: number): void {
  s.combos.push(id);
  s.events.push({ k: 'combo', id, body });
}

/** How a culprit is written on your death certificate: "TWIN / gun.sys". A floating file has no ship to name. */
const culprit = (b: Body, kind: FileKind): string => (b.hull === 'loose' ? FILES[kind].name : `${b.name} / ${FILES[kind].name}`);

/** The file on its way to a folder keeps the place you gave it, between the same neighbours, whatever burns or lands above. */
function shiftSlot(s: State, b: Body, at: number, by: 1 | -1): void {
  const a = s.act?.action;
  if (a?.type === 'move' && a.to === b.id && at < a.index) a.index += by;
}
function takeOut(s: State, b: Body, index: number): FileInst {
  const [f] = b.files.splice(index, 1);
  if (!f) throw new Error(`${b.name} has no file ${index}`);
  shiftSlot(s, b, index, -1);
  return f;
}
/** Room for one more? The place of a file in the beam is kept until it lands, or you could not come home to your own ship. */
const hasRoom = (s: State, b: Body): boolean => b.files.length + (s.act?.lifted && s.act.from === b.id ? 1 : 0) < b.slots;
function putOnTop(s: State, b: Body, f: FileInst): void {
  b.files.unshift(f);
  shiftSlot(s, b, 0, 1);
}

function removeBody(s: State, b: Body): void {
  s.bodies = s.bodies.filter((o) => o.id !== b.id);
  if (b.id !== s.youBody || s.act?.lifted?.kind !== 'you' || s.act.action.type !== 'move') return;
  // Your ship is gone while you are in the beam: from here on, where you are going is where you are.
  const to = bodyById(s, s.act.action.to);
  if (to) followYou(s, b.id, to);
  else { s.killer ??= 'nowhere to land'; die(s); }
}

function die(s: State): void {
  if (s.over) return;
  s.over = 'dead';
  s.events.push({ k: 'dead' });
}

/** Arrows on you follow you, not your ship. */
function followYou(s: State, from: number, to: Body): void {
  s.youBody = to.id;
  for (const b of s.bodies) if (b.target === from && b.id !== to.id) b.target = to.id;
  if (to.target === from) to.target = null;
}

/** Whoever was aboard is dead, whichever side flew the ship. */
function losePeople(s: State, b: Body): void {
  if (b.crew === 0) return;
  s.lost += b.crew;
  s.events.push({ k: 'lost', body: b.id, crew: b.crew, x: b.x, z: b.z });
  b.crew = 0;
}

function shatter(s: State, b: Body): void {
  s.events.push({ k: 'shatter', body: b.id, hull: b.hull, x: b.x, z: b.z });
  losePeople(s, b);
  removeBody(s, b);
}

/** The body lost its update (stolen, shot, eaten, deleted): its people have their ship back. */
function lostUpdate(s: State, b: Body): void {
  if (has(b, 'update') || !isShip(b) || b.freed) return;
  if (b.id === s.youBody && b.crew === 0) return;      // cleaning up your own empty ship rescues nobody
  b.freed = true;
  b.target = null;
  b.turned = false;
  for (const f of b.files) if (f.kind === 'bomb') f.t = 0;   // its crew pinches out the fuse you lit
  // Your side lets go of a rescued ship: nobody keeps shooting at people they just got out.
  for (const o of s.bodies) if (o.target === b.id && !isWhite(o)) { o.target = null; o.turned = false; }
  s.events.push({ k: 'freed', body: b.id, crew: b.crew });
}

/** An update landed on a ship you are not in: whoever was flying it, it is hostile now. */
function infect(s: State, b: Body): void {
  if (!isWhite(b)) return;
  b.freed = false;
  b.target = null;
  b.turned = false;
  s.events.push({ k: 'infected', body: b.id });
}

/** What a bang earns if it reaches a white ship: your bomb in its folder, a bomb rock set off, a missile sent back. */
interface Boom { x: number; z: number; from: number; by: string; trick: 'trojan' | 'demolition' | 'return' | null }

export function burnAt(s: State, b: Body, index: number, booms: Boom[], cause?: Cause): void {
  const f = takeOut(s, b, index);
  s.events.push({ k: 'burn', body: b.id, file: f.id, kind: f.kind, index });
  if (f.kind === 'you') die(s);
  if (f.kind === 'bomb') {
    const trick = f.byPlayer && isWhite(b) ? 'trojan'
      : b.hull === 'rock' && (cause === 'shot' || cause === 'ram') ? 'demolition'
      : b.hull === 'missile' && b.turned && b.owner !== s.youBody ? 'return' : null;
    booms.push({ x: b.x, z: b.z, from: b.id, by: culprit(b, 'bomb'), trick });
  }
  if (f.kind === 'update') lostUpdate(s, b);
}

/** `by` is who gets the blame if this is what kills you. Returns true when a bubble took it. */
function hit(s: State, b: Body, cause: Cause, booms: Boom[], by: string, hops = 0): boolean {
  if (!s.bodies.includes(b)) return false;
  const link = b.files.find((f) => f.kind === 'link' && f.n > 0);
  const victim = bodyById(s, b.target);
  if (link && victim && hops < TUNE.linkHops && cause !== 'flare' && cause !== 'entry') {
    link.n--;
    s.events.push({ k: 'redirect', from: b.id, to: victim.id });
    if (b.id === s.youBody && isWhite(victim)) combo(s, 'hotpotato', victim.id);
    if (link.n === 0) burnAt(s, b, b.files.indexOf(link), booms);
    hit(s, victim, 'link', booms, culprit(b, 'link'), hops + 1);
    if (b.files.length === 0 && !isShip(b) && s.bodies.includes(b)) shatter(s, b);
    return false;
  }
  if (bubbleUp(b)) {
    pop(s, b);
    if (cause !== 'entry') return true;                  // the whole sky is on fire: a bubble is no roof against that
  }
  if (b.id === s.youBody) s.killer = by;
  s.events.push({ k: 'hit', body: b.id, cause });
  if (b.files.length === 0) { shatter(s, b); return false; }
  burnAt(s, b, 0, booms, cause);
  if (b.files.length === 0 && !isShip(b)) shatter(s, b);
  return false;
}

function pop(s: State, b: Body): void {
  b.bubbleDown = FILES.shield.period! * BEAT;
  s.events.push({ k: 'pop', body: b.id });
}

function runBooms(s: State, booms: Boom[]): void {
  while (booms.length) {
    const boom = booms.shift()!;
    s.events.push({ k: 'boom', x: boom.x, z: boom.z, r: TUNE.boomR, from: boom.from });
    s.shake = s.shake.filter((t) => s.tick - t < 8);
    s.shake.push(s.tick);
    if (s.shake.length === 3) combo(s, 'chain', boom.from);
    const hits = TUNE.boomHits;
    let struckWhite = false;
    for (const b of s.bodies.slice()) {
      const near = dist2d(b.x - boom.x, b.z - boom.z) < TUNE.boomR + HULLS[b.hull].r;
      if (!near) continue;
      const soft = isWhite(b) && s.mods.patches.includes('dampers') ? hits - 1 : hits;
      struckWhite ||= isWhite(b);
      // One bang is one bang: a bubble takes all of it.
      for (let i = 0; i < soft; i++) if (hit(s, b, 'boom', booms, boom.by)) break;
    }
    if (boom.trick && struckWhite) combo(s, boom.trick, boom.from);
  }
}

// ---------------------------------------------------------------- weapons

/** The bodies a shot from `b` toward `t` meets, nearest first, up to `reach`. */
export function alongLine(s: State, b: Body, tx: number, tz: number, reach: number): Body[] {
  const len = dist2d(tx - b.x, tz - b.z) || 1;
  const ux = (tx - b.x) / len, uz = (tz - b.z) / len;
  const met: { b: Body; d: number }[] = [];
  for (const o of s.bodies) {
    if (o.id === b.id) continue;
    const dx = o.x - b.x, dz = o.z - b.z;
    const along = dx * ux + dz * uz;
    if (along <= 0 || along > reach) continue;
    if (Math.abs(dx * uz - dz * ux) < HULLS[o.hull].r) met.push({ b: o, d: along });
  }
  return met.sort((p, q) => p.d - q.d).map((m) => m.b);
}

/** Would a shot from `b` at `t` arrive? A rail goes through whatever is in the way. */
export function clearShot(s: State, b: Body, t: Body): boolean {
  if (has(b, 'rail')) return true;
  const len = dist2d(t.x - b.x, t.z - b.z) || 1;
  const ux = (t.x - b.x) / len, uz = (t.z - b.z) / len;
  for (const o of s.bodies) {
    if (o.id === b.id || o.id === t.id) continue;
    const dx = o.x - b.x, dz = o.z - b.z, along = dx * ux + dz * uz;
    if (along > 0 && along < len && Math.abs(dx * uz - dz * ux) < HULLS[o.hull].r) return false;
  }
  return true;
}

function scoreShot(s: State, from: Body, to: Body): void {
  if (isWhite(from) && isWhite(to)) combo(s, 'crossfire', to.id);
  const act = s.act;
  if (act?.lifted?.kind === 'plate' && act.from === to.id && isWhite(to)) combo(s, 'tablecloth', to.id);
}

function fire(s: State, b: Body, f: FileInst, index: number, booms: Boom[]): void {
  const main = bodyById(s, b.target);
  if (!main) return;
  const targets = [main];
  if (under(b, index, 'fan')) {
    const side = isWhite(main);
    const more = s.bodies
      .filter((o) => o.id !== b.id && o.id !== main.id && isShip(o) && isWhite(o) === side)
      .sort((p, q) => dist2d(p.x - b.x, p.z - b.z) - dist2d(q.x - b.x, q.z - b.z) || p.id - q.id);
    targets.push(...more.slice(0, 2));
  }
  for (const t of targets) {
    if (!s.bodies.includes(t) || !s.bodies.includes(b)) continue;
    if (f.kind === 'launcher') { launch(s, b, t); continue; }
    const line = alongLine(s, b, t.x, t.z, 80);
    if (f.kind === 'rail') {
      const last = line[line.length - 1] ?? t;
      s.events.push({ k: 'shot', from: b.id, to: last.id, x: last.x, z: last.z, rail: true });
      for (const o of line) if (s.bodies.includes(o)) { scoreShot(s, b, o); hit(s, o, 'shot', booms, culprit(b, f.kind)); }
      continue;
    }
    const first = line[0] ?? t;
    if (f.kind === 'hook') { grab(s, b, first); continue; }
    s.events.push({ k: 'shot', from: b.id, to: first.id, x: first.x, z: first.z, rail: false });
    scoreShot(s, b, first);
    hit(s, first, 'shot', booms, culprit(b, f.kind));
  }
}

function launch(s: State, b: Body, t: Body): void {
  if (s.bodies.length >= 24) return;
  const len = dist2d(t.x - b.x, t.z - b.z) || 1;
  const out = HULLS[b.hull].r + 0.6;
  const m = addBody(s, {
    hull: 'missile', files: ['bomb', 'engine'],
    x: b.x + ((t.x - b.x) / len) * out, z: b.z + ((t.z - b.z) / len) * out, ttl: TUNE.missileTtl,
  });
  m.target = t.id;
  m.owner = b.id;
  s.events.push({ k: 'spawn', body: m.id, from: b.id });
  if (s.bodies.filter((o) => o.hull === 'missile' && o.owner !== null && !isWhite(bodyById(s, o.owner) ?? o)).length === 3
    && !isWhite(b)) combo(s, 'forkbomb', b.id);
}

function grab(s: State, b: Body, t: Body): void {
  s.events.push({ k: 'shot', from: b.id, to: t.id, x: t.x, z: t.z, rail: false });
  if (bubbleUp(t)) { pop(s, t); return; }
  const f = t.files[0];
  if (!f || (f.kind === 'you' && !isShip(b))) return;
  if (!hasRoom(s, b)) return;
  takeOut(s, t, 0);
  putOnTop(s, b, f);
  settleIn(b, f);
  if (t.id === s.youBody) s.killer = culprit(b, 'hook');
  s.events.push({ k: 'steal', from: t.id, to: b.id, file: f.id, kind: f.kind });
  if (!isWhite(b) && isWhite(t)) combo(s, 'pickpocket', t.id);
  if (f.kind === 'update') { lostUpdate(s, t); infect(s, b); }
  if (f.kind === 'you') board(s, t.id, b);
  if (t.files.length === 0 && !isShip(t)) shatter(s, t);
}

/** A machine bolted onto a new hull starts its cycle over. */
function settleIn(to: Body, f: FileInst): void {
  f.t = (FILES[f.kind].period ?? 0) * BEAT;
  if (f.kind === 'shield') to.bubbleDown = f.t;
}

/** You are in another ship now, by your own beam or by somebody's hook. */
function board(s: State, fromId: number, to: Body): void {
  followYou(s, fromId, to);
  const from = bodyById(s, fromId);
  if (from) {
    // Its arrow stays as it was: an empty ship goes on shooting at it, and with an engine it rams it.
    if (isWhite(from)) infect(s, from);
    else if (from.crew > 0) from.freed = true;           // the people you leave behind fly it themselves
  }
  if (has(to, 'update')) to.target = null;               // its arrow was the update's; yours points at white ships
  to.turned = false;
  to.ttl = null;
  if (s.act?.action.type === 'fly') s.act.left = 0;      // hooked out of the ship you were flying
  s.events.push({ k: 'hop', from: fromId, to: to.id });
}

// ---------------------------------------------------------------- starting and finishing an action

export function start(s: State, a: Action): boolean {
  const c = check(s, a);
  if (!c.ok) return false;
  if (a.type === 'jump') { s.over = 'jumped'; s.events.push({ k: 'jumped' }); return true; }
  // Fly to where the order really ends (in range, off the rocks), so the world matches the price that was checked.
  // Always a copy: the world edits the order under way (shiftSlot), and the caller's belongs to the caller.
  const action: Action = a.type === 'fly' ? { type: 'fly', x: flyPoint(s, a.x, a.z).x, z: flyPoint(s, a.x, a.z).z } : { ...a };
  s.act = {
    action, dig: c.cost.dig, left: c.cost.left, total: c.cost.dig + c.cost.left,
    lifted: null, from: null, touching: c.cost.touching, scooped: [],
  };
  if (a.type === 'move' || a.type === 'drop' || a.type === 'rm' || a.type === 'sleep') {
    const src = findFile(s, a.type === 'rm' || a.type === 'sleep' ? a.exe : a.file)!;
    s.act.from = src.body.id;
    // A tool is in your hand at once; a file must be dug out first.
    if (s.act.dig === 0 || a.type === 'rm' || a.type === 'sleep') lift(s, src.body, src.index);
    else s.events.push({ k: 'dig', file: src.file.id, body: src.body.id });
  }
  return true;
}

function lift(s: State, body: Body, index: number): void {
  const act = s.act!;
  const f = body.files[index]!;
  const reorder = act.action.type === 'move' && act.action.to === body.id;
  if (!reorder && under(body, index, 'copy') && f.kind !== 'you' && f.kind !== 'update') {
    body.files[index] = { ...f, id: s.nextId++ };
    const copier = takeOut(s, body, index - 1);
    s.events.push({ k: 'burn', body: body.id, file: copier.id, kind: 'copy', index: index - 1 });
  } else body.files.splice(index, 1);
  act.from = body.id;                                    // a hook may have moved it since the dig began
  act.lifted = f;
  s.events.push({ k: 'lift', file: f.id, kind: f.kind, from: body.id });
  if (isWhite(body) && WEAPONS.has(f.kind) && f.t <= BEAT && body.asleep === 0) combo(s, 'lastsecond', body.id);
  if (f.kind === 'bomb' && body.hull === 'missile' && body.target === s.youBody) combo(s, 'defused', body.id);
  if (f.kind === 'update') {
    const before = body.freed;
    lostUpdate(s, body);
    if (!before && body.freed) combo(s, 'eviction', body.id);
  }
  // A folder with nothing left in it is gone, unless it is a real ship.
  if (body.files.length === 0 && !isShip(body)) shatter(s, body);
}

function finish(s: State): void {
  const act = s.act!;
  s.act = null;
  const a = act.action;
  if (a.type === 'aim') {
    const b = bodyById(s, a.body), t = bodyById(s, a.target);
    if (!b || !t || closed(b)) return;
    b.target = t.id;
    b.turned = true;
    s.events.push({ k: 'aim', body: b.id, target: t.id, by: 'you' });
    return;
  }
  const f = act.lifted;
  if (!f) return;
  if (a.type === 'rm') {
    const v = findFile(s, a.file);
    if (!v || closed(v.body)) { bounceBack(s, act, f, a.file); return; }
    takeOut(s, v.body, v.index);
    s.events.push({ k: 'burn', body: v.body.id, file: v.file.id, kind: v.file.kind, index: v.index });
    if (v.file.kind === 'update') lostUpdate(s, v.body);
    if (v.body.files.length === 0 && !isShip(v.body)) shatter(s, v.body);
  } else if (a.type === 'sleep') {
    const b = bodyById(s, a.body);
    if (!b || closed(b)) { bounceBack(s, act, f, a.body); return; }
    b.asleep = TUNE.sleep * BEAT;
    s.events.push({ k: 'sleep', body: b.id });
  } else if (a.type === 'drop') float(s, f, a.x, a.z);
  else if (a.type === 'move') {
    const to = bodyById(s, a.to);
    // Your own ship with an update aboard looks white while you are in the beam above it. It is still yours to land in.
    const home = f.kind === 'you' && to?.id === act.from;
    if (!to || to.files.length >= to.slots || (closed(to) && !home)) { bounceBack(s, act, f, a.to); return; }
    if (f.kind === 'update' && act.from === s.youBody && to.id !== s.youBody && isShip(to) && !to.freed) combo(s, 'regift', to.id);
    mount(s, act, f, to, isWhite(to) && !home ? 0 : a.index);
  }
}

/** The way in closed while the file was in the beam: it goes home, or floats where home was. */
function bounceBack(s: State, act: Act, f: FileInst, to: number): void {
  s.events.push({ k: 'refused', file: f.id, to });
  const back = bodyById(s, act.from);
  if (back && back.files.length < back.slots && (f.kind === 'you' || !closed(back))) mount(s, act, f, back, f.kind === 'you' ? back.files.length : 0);
  else if (f.kind === 'you') { s.killer = 'nowhere to land'; die(s); }
  else {
    const near = back ?? bodyById(s, to) ?? bodyById(s, s.youBody);
    float(s, f, near?.x ?? 0, (near?.z ?? 0) + 2.5);
  }
}

function mount(s: State, act: Act, f: FileInst, to: Body, index: number): void {
  const at = Math.max(0, Math.min(to.files.length, index));
  const wasWhite = isWhite(to);
  settleIn(to, f);
  f.byPlayer = true;
  to.files.splice(at, 0, f);
  s.events.push({ k: 'mount', file: f.id, kind: f.kind, to: to.id, index: at });
  if (f.kind === 'bomb' && wasWhite) {
    f.t = TUNE.fuse * BEAT;
    s.events.push({ k: 'lit', body: to.id, file: f.id });
  }
  if (f.kind === 'you' && act.from !== null && act.from !== to.id) {
    if (wasWhite) combo(s, 'hijack', to.id);
    board(s, act.from, to);
  }
  if (f.kind === 'update' && !wasWhite) infect(s, to);
}

function float(s: State, f: FileInst, x: number, z: number): void {
  const p = clampArena(x, z);
  const b = addBody(s, { hull: 'loose', files: [], x: p.x, z: p.z, ttl: TUNE.looseTtl });
  b.name = FILES[f.kind].name;
  settleIn(b, f);
  b.files.push(f);
  s.events.push({ k: 'spawn', body: b.id, from: null });
}

// ---------------------------------------------------------------- one tick

function pilot(s: State, b: Body): void {
  if (b.target !== null && !bodyById(s, b.target)) { b.target = null; b.turned = false; }
  if (has(b, 'update') && !has(b, 'you') && (isShip(b) || arrowIndex(b) >= 0)) {
    if (b.target === null) aimAtYou(s, b);
    return;
  }
  // Your crew and you point your own guns at the nearest white ship they can hit; you can always point them yourself.
  if ((b.id !== s.youBody && !b.freed) || arrowIndex(b) < 0) return;
  const now = bodyById(s, b.target);
  if (now) {
    // An arrow nobody turned by hand looks for a better one when something drifts into its line, twice a beat.
    if (b.turned || s.tick % (BEAT / 2) !== 0 || !isWhite(now) || clearShot(s, b, now)) return;
  }
  let best: Body | null = null, bestD = Infinity, bestClear = false;
  for (const o of s.bodies) {
    if (o.id === b.id || !isWhite(o) || o.id === s.youBody) continue;   // yours looks white while you are in the beam above it
    const d = dist2d(o.x - b.x, o.z - b.z), clear = clearShot(s, b, o);
    if (clear === bestClear ? d < bestD : clear) { best = o; bestD = d; bestClear = clear; }
  }
  if (!best || best === now || (now && !bestClear)) return;
  b.target = best.id;
  s.events.push({ k: 'aim', body: b.id, target: best.id, by: 'you' });
}

function aimAtYou(s: State, b: Body): void {
  if (b.id === s.youBody) return;                        // you are in the beam, leaving it or on your way in
  b.target = s.youBody;
  b.turned = false;
  s.events.push({ k: 'aim', body: b.id, target: s.youBody, by: 'update' });
}

/** Does its engine fly it at its arrow? You fly your own by hand, and a crew never rams. */
export const rams = (s: State, b: Body): boolean =>
  b.target !== null && b.id !== s.youBody && !b.freed && b.asleep === 0 && has(b, 'engine') && bodyById(s, b.target) !== undefined;

/** Files with something to do on a beat. (A shield counts down on its body.) */
const ACTS: ReadonlySet<FileKind> = new Set([...WEAPONS, 'forge', 'update']);

function runFiles(s: State, b: Body, booms: Boom[]): void {
  if (b.asleep > 0) { b.asleep--; return; }
  if (b.bubbleDown > 0 && has(b, 'shield')) {
    b.bubbleDown = Math.max(0, b.bubbleDown - pace(b, 'shield'));
    if (b.bubbleDown === 0) s.events.push({ k: 'bubble', body: b.id });
  }
  burnFuse(s, b, booms);
  if (!b.files.some((f) => ACTS.has(f.kind))) return;
  let fired = false;
  for (const f of b.files.slice()) {
    const def = FILES[f.kind];
    if (!def.period || !ACTS.has(f.kind)) continue;
    if (!s.bodies.includes(b) || !b.files.includes(f)) continue;
    if (f.kind === 'update' && b.id !== s.youBody) continue;
    if (WEAPONS.has(f.kind) && !bodyById(s, b.target)) continue;
    if (f.kind === 'forge' && s.entry && s.entry.count > 0) continue;   // it cannot print in the fire, or a forge would sit the way down out
    const index = b.files.indexOf(f);
    f.t -= under(b, index, 'clock') ? 2 : 1;
    if (f.t > 0) continue;
    f.t += def.period * BEAT;
    if (WEAPONS.has(f.kind)) {
      fire(s, b, f, index, booms);
      fired = true;
    } else if (f.kind === 'forge') {
      if (hasRoom(s, b)) {
        const p = makeFile(s, 'plate');
        putOnTop(s, b, p);
        s.events.push({ k: 'forged', body: b.id, file: p.id });
      }
    } else if (f.kind === 'update') eat(s, b, f);
  }
  // The update takes its arrow back after every volley: a re-aim is borrowed, a theft is for good.
  if (fired && isWhite(b) && b.target !== s.youBody && s.bodies.includes(b)) aimAtYou(s, b);
}

/** A bomb you plant in a white ship is lit. It burns only while the update flies the ship, and stops while that sleeps. */
function burnFuse(s: State, b: Body, booms: Boom[]): void {
  for (let i = 0; i < b.files.length; i++) {
    const f = b.files[i]!;
    if (f.kind !== 'bomb' || f.t <= 0 || !isWhite(b)) continue;
    f.t = Math.max(0, f.t - (under(b, i, 'clock') ? 2 : 1));
    if (f.t === 0) { burnAt(s, b, i, booms, 'boom'); return; }
  }
}

/** The update aboard your ship installs itself downward, one file at a time, until it reaches you. */
function eat(s: State, b: Body, f: FileInst): void {
  if (s.mods.patches.includes('cabin')) f.t = Math.min(f.t, 3 * BEAT);
  const at = b.files.indexOf(f);
  const victim = b.files[at + 1] ? at + 1 : at - 1;
  if (!b.files[victim]) return;
  const v = takeOut(s, b, victim);
  if (b.id === s.youBody) s.killer = culprit(b, 'update');
  s.events.push({ k: 'eaten', body: b.id, file: v.id, kind: v.kind });
  if (v.kind === 'you') die(s);
}

function move(s: State, booms: Boom[]): void {
  const act = s.act;
  if (act?.action.type === 'fly') {
    const me = bodyById(s, s.youBody);
    if (me) {
      if (!has(me, 'engine')) act.left = 0;
      else {
        const p = act.action;
        const step = dist2d(p.x - me.x, p.z - me.z) / Math.max(1, act.left + 1);
        const d = dist2d(p.x - me.x, p.z - me.z) || 1;
        me.x += ((p.x - me.x) / d) * step;
        me.z += ((p.z - me.z) / d) * step;
        scoop(s, act, me);
      }
    }
  }
  const wells = s.bodies.filter((b) => has(b, 'mass') && b.asleep === 0);
  const movers: Body[] = [];
  for (const b of s.bodies) {
    const back = b.bounce > 0;
    if (back) b.bounce--;
    if (rams(s, b)) {
      const t = bodyById(s, b.target)!;
      const dx = t.x - b.x, dz = t.z - b.z, d = dist2d(dx, dz) || 1;
      const base = ((isShip(b) ? TUNE.missileSpeed * 0.7 : TUNE.missileSpeed) * pace(b, 'engine')) / BEAT;
      const v = back ? -base * 0.8 : base;
      b.x += (dx / d) * v;
      b.z += (dz / d) * v;
      movers.push(b);
    }
    if (!wells.length) continue;
    const heavy = b.hull === 'moon' || b.id === s.youBody || b.freed || (isShip(b) && has(b, 'update'));
    if (heavy) continue;
    for (const w of wells) {
      if (w.id === b.id) continue;
      const dx = w.x - b.x, dz = w.z - b.z, d = dist2d(dx, dz) || 1;
      if (d > TUNE.massR) continue;
      // After a crash it bounces off before it falls again, or it would sit inside the thing it hit.
      const pull = (back ? -TUNE.massPull : TUNE.massPull) / BEAT;
      b.x += (dx / d) * pull;
      b.z += (dz / d) * pull;
      if (movers[movers.length - 1] !== b) movers.push(b);
    }
  }
  for (const m of movers) {
    if (m.bounce > 0 || !s.bodies.includes(m)) continue;
    for (const o of s.bodies) {                          // stops at the first ram, so the list may change under it
      if (o === m || o.bounce > 0) continue;
      if (dist2d(m.x - o.x, m.z - o.z) >= HULLS[m.hull].r + HULLS[o.hull].r) continue;
      if ((m.owner === o.id && m.age < TUNE.ownerGrace * BEAT) || (o.owner === m.id && o.age < TUNE.ownerGrace * BEAT)) continue;
      if (m.owner !== null && m.owner === o.owner && m.age < 2 * TUNE.ownerGrace * BEAT) continue;
      ram(s, m, o, booms);
      break;
    }
  }
}

/** What your ship picks up by flying past: rocks, floating files and dead hulls give their top file. An update never. */
export const scoopable = (s: State, b: Body): boolean =>
  b.files.length > 0 && b.files[0]!.kind !== 'update' && b.id !== s.youBody
  && (b.hull === 'rock' || b.hull === 'loose' || (isShip(b) && !b.freed && b.crew === 0 && !has(b, 'update')));

/** Fly past it and it is yours: one file from each body in one flight, straight onto the top, no digging. */
function scoop(s: State, act: Act, me: Body): void {
  for (const o of s.bodies) {                            // a body that is emptied leaves a new list, not this one
    if (me.files.length >= me.slots) return;
    if (!scoopable(s, o) || act.scooped.includes(o.id)) continue;
    if (dist2d(o.x - me.x, o.z - me.z) > HULLS[o.hull].r + HULLS[me.hull].r + TUNE.scoop) continue;
    act.scooped = [...act.scooped, o.id];                // never in place: clones of this act share the list
    const f = takeOut(s, o, 0);
    putOnTop(s, me, f);
    settleIn(me, f);
    f.byPlayer = true;
    s.events.push({ k: 'steal', from: o.id, to: me.id, file: f.id, kind: f.kind, scoop: true });
    if (o.files.length === 0 && !isShip(o)) shatter(s, o);
  }
}

function ram(s: State, m: Body, o: Body, booms: Boom[]): void {
  if (isWhite(o)) {
    if (isShip(m) && !isWhite(m)) combo(s, 'ghostship', o.id);
    const well = o.files.find((f) => f.kind === 'mass');
    if (well?.byPlayer) combo(s, 'blackhole', o.id);
  }
  m.bounce = 12;
  const blame = (b: Body): string => (has(b, 'engine') ? culprit(b, 'engine') : b.name);
  const byM = blame(m), byO = blame(o);
  hit(s, o, 'ram', booms, byM);
  hit(s, m, 'ram', booms, byO);
  // Same rule as a shot: a borrowed arrow is good for one ram.
  if (isWhite(m) && m.target !== s.youBody && s.bodies.includes(m)) aimAtYou(s, m);
}

function hazards(s: State, booms: Boom[]): void {
  if (s.flare && s.tick >= s.flare.next) {
    s.flare.next += s.flare.period;
    s.events.push({ k: 'flare' });
    for (const b of flareVictims(s)) hit(s, b, 'flare', booms, 'the sun');
  }
  if (s.entry && s.tick >= s.entry.next) {
    nextBurn(s.entry, s.tick);
    s.events.push({ k: 'scorch' });
    for (const b of s.bodies.slice()) for (let i = isShip(b) ? burnOn(s, b, s.entry.count) : 0; i > 0; i--) hit(s, b, 'entry', booms, 're-entry');
  }
}

function nextBurn(e: NonNullable<State['entry']>, now: number): void {
  e.count++;
  e.period = Math.max(e.min, e.period - BEAT / 2);
  e.next = now + e.period;
}

/**
 * How many files the nth burn of the way down takes off a ship. The convoy flies in your wake, where only every fifth
 * burn reaches it. A big hull catches more fire: now and then a burn takes two.
 */
function burnOn(s: State, b: Body, n: number): number {
  const { wake, nine, eleven } = TUNE.burn;
  if (b.id !== s.youBody && !isWhite(b)) return n % wake === 0 ? 1 : 0;
  return b.slots >= 9 && n % (b.slots >= 11 ? eleven : nine) === 0 ? 2 : 1;
}

/** How many more files the fire will take off this ship before the gate lights: the number to beat on the way down. */
export function burnsLeft(s: State, b: Body): number {
  if (!s.entry) return 0;
  const e = { ...s.entry };
  let n = 0;
  while (e.next <= s.gateAt) { nextBurn(e, e.next); n += burnOn(s, b, e.count); }
  return n;
}

/** Everything the next flare would hit: whatever no wide body stands between it and the sun. */
export function flareVictims(s: State): Body[] {
  const f = s.flare;
  if (!f) return [];
  return s.bodies.filter((b) => {
    if (b.hull === 'rock' || b.hull === 'moon') return false;
    return !s.bodies.some((o) => {
      const r = HULLS[o.hull].r;
      if (o.id === b.id || r < TUNE.sunBlockR) return false;
      const dx = o.x - b.x, dz = o.z - b.z;
      const along = dx * f.dx + dz * f.dz;
      return along > 0 && Math.abs(dx * f.dz - dz * f.dx) < r;
    });
  });
}

function fall(s: State): void {
  for (const b of s.bodies.slice()) {
    b.age++;
    if (s.mods.lowOrbit && isShip(b) && b.hull !== 'station') {
      const held = b.id === s.youBody || has(b, 'update') || has(b, 'engine');
      if (held) b.ttl = null;
      else if (b.ttl === null) b.ttl = TUNE.orphanTtl * BEAT;
    }
    if (b.ttl === null) continue;
    b.ttl--;
    if (b.ttl > 0) continue;
    s.events.push({ k: 'fall', body: b.id });
    losePeople(s, b);
    if (has(b, 'you')) { s.killer = 'the fall'; die(s); }
    removeBody(s, b);
  }
}

export const hostileLeft = (s: State): boolean =>
  s.bodies.some((b) => isWhite(b) || (b.target === s.youBody && rams(s, b)));

/** Is anybody left who can hurt you: a white ship with something to act with, or a dart on its way? */
const threatened = (s: State): boolean =>
  s.bodies.some((b) => (isWhite(b) ? arrowIndex(b) >= 0 : b.target === s.youBody && rams(s, b)));

/** Beats of touching white ships until the trace lands. */
const traceLimit = (s: State): number => {
  const me = bodyById(s, s.youBody);
  return (TUNE.trace + (me && has(me, 'proxy') ? TUNE.proxy : 0) - (s.mods.patches.includes('fasttrace') ? 2 : 0)) * BEAT;
};

function runTrace(s: State): void {
  const me = bodyById(s, s.youBody);
  s.traceMax = traceLimit(s);
  const touched = bodyById(s, s.act?.touching ?? null);
  if (touched && isWhite(touched)) {
    s.trace++;
    s.traceFrom = touched.id;
  } else if (s.trace > 0) s.trace = Math.max(0, s.trace - 0.5);
  if (s.trace <= 0) s.traceFrom = null;
  // It is after you, not your ship: while you are in the beam it waits for you to land.
  if (s.trace < s.traceMax || !me || !has(me, 'you')) return;
  s.trace = 0;
  s.traceFrom = null;
  const top = me.files[0]?.kind === 'you' ? 1 : 0;
  if (!hasRoom(s, me) && me.files[top]) {
    // A full folder makes room: the update overwrites the top file that is not you.
    const old = takeOut(s, me, top);
    s.events.push({ k: 'eaten', body: me.id, file: old.id, kind: old.kind });
  }
  const u = makeFile(s, 'update');
  putOnTop(s, me, u);
  s.events.push({ k: 'trace', body: me.id });
}

/** A blast can free a ship and break it up in one go: then nobody was rescued, and nobody shall be told so. */
function hushTheDead(s: State, from: number): void {
  const dead = new Set<number>();
  for (let i = from; i < s.events.length; i++) { const e = s.events[i]!; if (e.k === 'lost') dead.add(e.body); }
  s.events = s.events.filter((e, i) => i < from || e.k !== 'freed' || !dead.has(e.body));
}

export function tick(s: State): void {
  const act = s.act;
  if (!act || s.over) return;
  const firstEvent = s.events.length, lostBefore = s.lost;
  const booms: Boom[] = [];
  s.tick++;
  if (act.dig > 0) {
    act.dig--;
    const id = act.action.type === 'move' || act.action.type === 'drop' ? act.action.file : null;
    const src = id === null ? null : findFile(s, id);
    if (id !== null && !src) { s.events.push({ k: 'refused', file: id, to: -1 }); s.act = null; }
    else if (src && closed(src.body)) { s.events.push({ k: 'refused', file: id!, to: src.body.id }); s.act = null; }
    else if (act.dig === 0 && src) lift(s, src.body, src.index);
  } else if (act.left > 0) act.left--;
  // The world moves first, then the file lands: a file due the same moment as a shot arrives just too late.
  for (const b of s.bodies.slice()) if (s.bodies.includes(b)) { pilot(s, b); runFiles(s, b, booms); runBooms(s, booms); }
  move(s, booms);
  runBooms(s, booms);
  hazards(s, booms);
  runBooms(s, booms);
  fall(s);
  runTrace(s);
  const due = s.waves[0];
  if (due?.eager && due.at > s.tick + TUNE.rush * BEAT && !threatened(s)) s.waves = [{ ...due, at: s.tick + TUNE.rush * BEAT }, ...s.waves.slice(1)];
  while (s.waves[0] && s.waves[0].at <= s.tick) {
    const w = s.waves[0];
    s.waves = s.waves.slice(1);
    if (w.bodies.some((b) => b.hull !== 'rock')) s.events.push({ k: 'wave' });   // rubble is weather, not company
    for (const seed of w.bodies) {
      const b = addBody(s, seed);
      armDart(s, b);
      s.events.push({ k: 'spawn', body: b.id, from: null });
    }
  }
  if (s.act && s.act.dig === 0 && s.act.left === 0) finish(s);
  runBooms(s, booms);
  if (s.tick < s.gateAt && !s.entry && !s.over && !s.waves.some((w) => w.at < s.gateAt) && !hostileLeft(s)) s.gateAt = s.tick;
  if (s.tick === s.gateAt) s.events.push({ k: 'gate' });
  if (s.lost !== lostBefore) hushTheDead(s, firstEvent);
  if (s.over) s.act = null;
}

const findUndo = (s: State): FileInst | undefined => bodyById(s, s.youBody)?.files.find((f) => f.kind === 'undo');

/**
 * Can undo.exe be clicked now? It has to be aboard your ship. A move that killed you can be undone too, if the undo.exe
 * was aboard when that move began. `prev` is a cloneState taken just before your last move.
 */
export const canUndo = (prev: State, now: State): boolean =>
  !now.act && now.over !== 'jumped' && findUndo(now.over === 'dead' ? prev : now) !== undefined;

/** undo.exe: the state before your last move, with the undo.exe itself spent. No beats pass: that move never happened. */
export function undoTo(prev: State, now: State): State {
  const exe = canUndo(prev, now) ? findUndo(now.over === 'dead' ? prev : now) : undefined;
  if (!exe) throw new Error('undoTo needs an undo.exe aboard your ship');
  const back = cloneState(prev);
  // Fetching the undo.exe may be the very move that is undone: then it is spent where it was before. And if that move
  // made this one with a copy.exe, the one it was copied from pays.
  const original = back.bodies.flatMap((b) => b.files).find((f) => f.kind === 'undo');
  const spent = findFile(back, exe.id) ?? (original ? findFile(back, original.id) : null);
  if (!spent) throw new Error('undoTo: this undo.exe did not exist before the last move');
  spent.body.files.splice(spent.index, 1);
  back.events.push({ k: 'burn', body: spent.body.id, file: spent.file.id, kind: 'undo', index: spent.index });
  if (spent.body.files.length === 0 && !isShip(spent.body)) shatter(back, spent.body);
  return back;
}

/** Run an action to its end (and `extra` beats on): the preview, the replay's fast path and the bots. */
export function resolve(s: State, a: Action, extra = 0): State {
  const c = cloneState(s);
  if (!start(c, a)) return c;
  while (c.act) tick(c);
  for (let i = 0; i < extra * BEAT && !c.over; i++) {
    if (!c.act) start(c, { type: 'wait', beats: 1 });
    tick(c);
  }
  c.act = null;
  return c;
}

/** A drone or a missile that arrives with nobody aboard comes for you. */
function armDart(s: State, b: Body): void {
  if (b.target === null && b.id !== s.youBody && !isShip(b) && has(b, 'engine')) b.target = s.youBody;
}

export function newState(opts: { you: BodySeed; others: BodySeed[]; gate: number; mods?: Partial<State['mods']>; waves?: State['waves'];
  flare?: State['flare']; entry?: State['entry'] }): State {
  const s: State = {
    tick: 0, nextId: 1, bodies: [], youBody: 0, act: null, trace: 0, traceMax: 0, traceFrom: null,
    gateAt: opts.gate * BEAT, waves: opts.waves ?? [], flare: opts.flare ?? null, entry: opts.entry ?? null,
    mods: { lowOrbit: false, patches: [], ...opts.mods }, over: null, events: [], combos: [], shake: [], lost: 0, killer: null,
  };
  s.youBody = addBody(s, opts.you).id;
  for (const o of opts.others) addBody(s, o);
  s.traceMax = traceLimit(s);
  // The first arrows are drawn before the first move, so the opening picture already shows who aims at whom.
  for (const b of s.bodies) pilot(s, b);
  for (const b of s.bodies) armDart(s, b);
  s.events = [];
  return s;
}

export { PROGRAM_BELOW };
