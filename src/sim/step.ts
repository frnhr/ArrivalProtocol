import { BEAT, FILES, HULLS, PROGRAM_BELOW, TUNE, WEAPONS } from './files';
import type { Action, Body, BodySeed, Cause, ComboId, FileInst, FileKind, State } from './types';

// The whole game in one file: `start` begins an action, `tick` moves the world 1/10 beat. The world only ticks while an
// action is in progress. No randomness and no clock in here, so previews, undo, replays and bots all agree with play.

// ---------------------------------------------------------------- reading a state

export const has = (b: Body, kind: FileKind): boolean => b.files.some((f) => f.kind === kind);
export const bodyById = (s: State, id: number | null): Body | undefined =>
  id === null ? undefined : s.bodies.find((b) => b.id === id);
export const isShip = (b: Body): boolean => HULLS[b.hull].ship;
/** White: the update flies it, and you are not in there with it. */
export const isWhite = (b: Body): boolean => has(b, 'update') && !has(b, 'you');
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

const lockedBy = (s: State, body: Body, index: number): boolean =>
  body.id !== s.youBody && index > 0 && body.files[index - 1]!.kind === 'lock';

const zipped = (body: Body, index: number): boolean => index > 0 && body.files[index - 1]!.kind === 'zip';

export function transferBeats(body: Body, index: number): number {
  const size = FILES[body.files[index]!.kind].size;
  return zipped(body, index) ? Math.max(1, Math.ceil(size / 2)) : size;
}

/** The weapon or engine an arrow belongs to: re-aiming a ship means reaching the topmost of these. */
export function arrowIndex(b: Body): number {
  return b.files.findIndex((f) => WEAPONS.has(f.kind) || f.kind === 'engine' || f.kind === 'link');
}

const clampArena = (x: number, z: number): { x: number; z: number } => ({
  x: Math.max(-TUNE.arena.x, Math.min(TUNE.arena.x, x)),
  z: Math.max(-TUNE.arena.z, Math.min(TUNE.arena.z, z)),
});

/** Where a fly order really ends: inside the arena, inside range, and not on top of a big body. */
export function flyPoint(s: State, x: number, z: number): { x: number; z: number; dist: number } {
  const me = bodyById(s, s.youBody)!;
  let p = clampArena(x, z);
  let dx = p.x - me.x, dz = p.z - me.z;
  let dist = Math.hypot(dx, dz);
  if (dist > TUNE.flyMax) {
    p = { x: me.x + (dx / dist) * TUNE.flyMax, z: me.z + (dz / dist) * TUNE.flyMax };
  }
  for (const b of s.bodies) {
    if (b.id === me.id || (!isShip(b) && b.hull !== 'moon' && b.hull !== 'rock')) continue;
    const gap = HULLS[b.hull].r + HULLS[me.hull].r + 0.3;
    dx = p.x - b.x; dz = p.z - b.z;
    dist = Math.hypot(dx, dz);
    if (dist < gap) {
      const ux = dist > 0.01 ? dx / dist : 1, uz = dist > 0.01 ? dz / dist : 0;
      p = clampArena(b.x + ux * gap, b.z + uz * gap);
    }
  }
  return { ...p, dist: Math.hypot(p.x - me.x, p.z - me.z) };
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
      return yes(0, Math.max(1, Math.ceil(p.dist / TUNE.flySpeed)));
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
      if (a.type === 'sleep') {
        const b = bodyById(s, a.body);
        if (!b) return no('gone');
        return closed(b) ? no('bubble') : yes(0, 1, b);
      }
      const hit = findFile(s, a.file);
      if (!hit || hit.file.id === exe.file.id || hit.file.kind === 'you') return no('gone');
      if (closed(hit.body)) return no('bubble');
      return yes(digBeats(s, hit.body, hit.index), 1, hit.body);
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

export function addBody(s: State, seed: BodySeed): Body {
  const def = HULLS[seed.hull];
  const b: Body = {
    id: s.nextId++, hull: seed.hull, name: seed.name ?? def.name, x: seed.x, z: seed.z,
    slots: def.slots, files: seed.files.map((k) => makeFile(s, k)), target: null, crew: seed.crew ?? 0,
    freed: seed.freed ?? false, ttl: seed.ttl === undefined ? null : seed.ttl * BEAT, bubbleDown: 0, asleep: 0,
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

function removeBody(s: State, b: Body): void {
  s.bodies = s.bodies.filter((o) => o.id !== b.id);
}

function shatter(s: State, b: Body): void {
  s.events.push({ k: 'shatter', body: b.id, hull: b.hull, x: b.x, z: b.z });
  removeBody(s, b);
}

/** The body lost its update (stolen, shot, eaten, deleted): its people have their ship back. */
function lostUpdate(s: State, b: Body): void {
  if (has(b, 'update') || !isShip(b) || b.freed || b.id === s.youBody) return;
  b.freed = true;
  b.target = null;
  b.turned = false;
  s.events.push({ k: 'freed', body: b.id, crew: b.crew });
}

interface Boom { x: number; z: number; from: number; gift: boolean }

export function burnAt(s: State, b: Body, index: number, booms: Boom[]): void {
  const f = b.files[index]!;
  b.files.splice(index, 1);
  s.events.push({ k: 'burn', body: b.id, file: f.id, kind: f.kind, index });
  if (f.kind === 'you') { s.over = 'dead'; s.events.push({ k: 'dead' }); }
  if (f.kind === 'bomb') booms.push({ x: b.x, z: b.z, from: b.id, gift: Boolean(f.byPlayer) && isWhite(b) });
  if (f.kind === 'update') lostUpdate(s, b);
}

function hit(s: State, b: Body, cause: Cause, booms: Boom[], hops = 0): void {
  if (!s.bodies.includes(b)) return;
  const link = b.files.find((f) => f.kind === 'link' && f.n > 0);
  const victim = bodyById(s, b.target);
  if (link && victim && hops < TUNE.linkHops && cause !== 'flare' && cause !== 'entry') {
    link.n--;
    s.events.push({ k: 'redirect', from: b.id, to: victim.id });
    if (b.id === s.youBody && isWhite(victim)) combo(s, 'hotpotato', victim.id);
    if (link.n === 0) burnAt(s, b, b.files.indexOf(link), booms);
    hit(s, victim, 'link', booms, hops + 1);
    return;
  }
  if (has(b, 'shield')) {
    const full = FILES.shield.period! * BEAT;
    if (b.bubbleDown === 0) {
      b.bubbleDown = full;
      s.events.push({ k: 'pop', body: b.id });
      return;
    }
    if (b.bubbleDown === full) return;   // it popped this very tick: one bang is one bang
  }
  s.events.push({ k: 'hit', body: b.id, cause });
  if (b.files.length === 0) { shatter(s, b); return; }
  burnAt(s, b, 0, booms);
  if (b.files.length === 0 && !isShip(b)) shatter(s, b);
}

function runBooms(s: State, booms: Boom[]): void {
  while (booms.length) {
    const boom = booms.shift()!;
    s.events.push({ k: 'boom', x: boom.x, z: boom.z, r: TUNE.boomR, from: boom.from });
    s.shake = s.shake.filter((t) => s.tick - t < 8);
    s.shake.push(s.tick);
    if (s.shake.length === 3) combo(s, 'chain', boom.from);
    if (boom.gift) combo(s, 'trojan', boom.from);
    const hits = TUNE.boomHits;
    for (const b of s.bodies.slice()) {
      const near = Math.hypot(b.x - boom.x, b.z - boom.z) < TUNE.boomR + HULLS[b.hull].r;
      if (!near) continue;
      const soft = isWhite(b) && s.mods.patches.includes('dampers') ? hits - 1 : hits;
      for (let i = 0; i < soft; i++) hit(s, b, 'boom', booms);
    }
  }
}

// ---------------------------------------------------------------- weapons

/** The bodies a shot from `b` toward `t` meets, nearest first, up to `reach`. */
export function alongLine(s: State, b: Body, tx: number, tz: number, reach: number): Body[] {
  const len = Math.hypot(tx - b.x, tz - b.z) || 1;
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

function scoreShot(s: State, from: Body, to: Body): void {
  if (isWhite(from) && isWhite(to)) combo(s, 'crossfire', to.id);
  const act = s.act;
  if (act?.lifted?.kind === 'plate' && act.from === to.id && isWhite(to)) combo(s, 'tablecloth', to.id);
}

function fire(s: State, b: Body, f: FileInst, index: number, booms: Boom[]): void {
  const main = bodyById(s, b.target);
  if (!main) return;
  const targets = [main];
  if (index > 0 && b.files[index - 1]?.kind === 'fan') {
    const side = isWhite(main);
    const more = s.bodies
      .filter((o) => o.id !== b.id && o.id !== main.id && isShip(o) && isWhite(o) === side)
      .sort((p, q) => Math.hypot(p.x - b.x, p.z - b.z) - Math.hypot(q.x - b.x, q.z - b.z) || p.id - q.id);
    targets.push(...more.slice(0, 2));
  }
  for (const t of targets) {
    if (!s.bodies.includes(t) || !s.bodies.includes(b)) continue;
    if (f.kind === 'launcher') { launch(s, b, t); continue; }
    const line = alongLine(s, b, t.x, t.z, 80);
    if (f.kind === 'rail') {
      const last = line[line.length - 1] ?? t;
      s.events.push({ k: 'shot', from: b.id, to: last.id, x: last.x, z: last.z, rail: true });
      for (const o of line) { scoreShot(s, b, o); hit(s, o, 'shot', booms); }
      continue;
    }
    const first = line[0] ?? t;
    if (f.kind === 'hook') { grab(s, b, first); continue; }
    s.events.push({ k: 'shot', from: b.id, to: first.id, x: first.x, z: first.z, rail: false });
    scoreShot(s, b, first);
    hit(s, first, 'shot', booms);
  }
}

function launch(s: State, b: Body, t: Body): void {
  if (s.bodies.length >= 24) return;
  const len = Math.hypot(t.x - b.x, t.z - b.z) || 1;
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
  if (bubbleUp(t)) { t.bubbleDown = FILES.shield.period! * BEAT; s.events.push({ k: 'pop', body: t.id }); return; }
  const f = t.files[0];
  if (!f || (f.kind === 'you' && !isShip(b))) return;
  if (b.files.length >= b.slots) return;
  t.files.shift();
  b.files.unshift(f);
  s.events.push({ k: 'steal', from: t.id, to: b.id, file: f.id, kind: f.kind });
  if (!isWhite(b) && isWhite(t)) combo(s, 'pickpocket', t.id);
  if (f.kind === 'update') lostUpdate(s, t);
  if (f.kind === 'you') moveYou(s, t, b);
  if (t.files.length === 0 && !isShip(t)) shatter(s, t);
}

/** Arrows on you follow you, not your ship. */
function moveYou(s: State, from: Body, to: Body): void {
  s.youBody = to.id;
  for (const b of s.bodies) if (b.target === from.id && b.id !== to.id) b.target = to.id;
  if (!from.turned) from.target = null;
  if (to.target === to.id) to.target = null;
  if (has(to, 'update')) to.target = null;
  to.turned = false;
  to.ttl = null;
  s.events.push({ k: 'hop', from: from.id, to: to.id });
}

// ---------------------------------------------------------------- starting and finishing an action

export function start(s: State, a: Action): boolean {
  const c = check(s, a);
  if (!c.ok) return false;
  if (a.type === 'jump') { s.over = 'jumped'; s.events.push({ k: 'jumped' }); return true; }
  s.act = {
    action: a, dig: c.cost.dig, left: c.cost.left, total: c.cost.dig + c.cost.left,
    lifted: null, from: null, touching: c.cost.touching,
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
  const copier = index > 0 && body.files[index - 1]!.kind === 'copy' && f.kind !== 'you' && f.kind !== 'update'
    ? body.files[index - 1]! : null;
  if (act.action.type === 'move' && act.action.to !== body.id || act.action.type === 'drop') {
    if (copier) {
      body.files[index] = { ...f, id: s.nextId++ };
      body.files.splice(index - 1, 1);
      s.events.push({ k: 'burn', body: body.id, file: copier.id, kind: 'copy', index: index - 1 });
    } else body.files.splice(index, 1);
  } else body.files.splice(index, 1);
  act.lifted = f;
  s.events.push({ k: 'lift', file: f.id, kind: f.kind, from: body.id });
  if (isWhite(body) || f.kind === 'update') {
    if (WEAPONS.has(f.kind) && f.t <= BEAT && body.target !== null) combo(s, 'lastsecond', body.id);
  }
  if (f.kind === 'bomb' && body.hull === 'missile' && body.target === s.youBody) combo(s, 'defused', body.id);
  if (f.kind === 'update') {
    const before = body.freed;
    lostUpdate(s, body);
    if (!before && body.freed) combo(s, 'eviction', body.id);
  }
  // The missile without its engine drifts; a folder with nothing left in it is gone, unless it is a real ship.
  if (body.files.length === 0 && !isShip(body)) shatter(s, body);
}

function finish(s: State, booms: Boom[]): void {
  const act = s.act!;
  s.act = null;
  const a = act.action;
  if (a.type === 'aim') {
    const b = bodyById(s, a.body), t = bodyById(s, a.target);
    if (!b || !t) return;
    b.target = t.id;
    b.turned = true;
    s.events.push({ k: 'aim', body: b.id, target: t.id, by: 'you' });
    return;
  }
  if (a.type === 'rm') {
    const v = findFile(s, a.file);
    if (!v) return;
    v.body.files.splice(v.index, 1);
    s.events.push({ k: 'burn', body: v.body.id, file: v.file.id, kind: v.file.kind, index: v.index });
    if (v.file.kind === 'update') lostUpdate(s, v.body);
    if (v.body.files.length === 0 && !isShip(v.body)) shatter(s, v.body);
    return;
  }
  if (a.type === 'sleep') {
    const b = bodyById(s, a.body);
    if (b) b.asleep = TUNE.sleep * BEAT;
    return;
  }
  if (a.type !== 'move' && a.type !== 'drop') return;
  const f = act.lifted;
  if (!f) return;
  f.t = (FILES[f.kind].period ?? 0) * BEAT;
  if (a.type === 'drop') { float(s, f, a.x, a.z); return; }
  const to = bodyById(s, a.to);
  if (!to || to.files.length >= to.slots || closed(to)) {
    s.events.push({ k: 'refused', file: f.id, to: a.to });
    const back = bodyById(s, act.from);
    if (back && back.files.length < back.slots && (f.kind === 'you' || f.kind === 'update')) mount(s, f, back, 0);
    else if (f.kind === 'you') { s.over = 'dead'; s.events.push({ k: 'dead' }); }
    else float(s, f, to?.x ?? 0, (to?.z ?? 0) + 2.5);
    return;
  }
  mount(s, f, to, isWhite(to) ? 0 : a.index);
  void booms;
}

function mount(s: State, f: FileInst, to: Body, index: number): void {
  const at = Math.max(0, Math.min(to.files.length, index));
  const from = s.youBody;
  const wasWhite = isWhite(to);
  f.byPlayer = true;
  to.files.splice(at, 0, f);
  s.events.push({ k: 'mount', file: f.id, kind: f.kind, to: to.id, index: at });
  if (f.kind === 'shield') to.bubbleDown = FILES.shield.period! * BEAT;
  if (f.kind === 'you' && to.id !== from) {
    if (wasWhite) combo(s, 'hijack', to.id);
    const old = bodyById(s, from);
    if (old) moveYou(s, old, to); else s.youBody = to.id;
  }
  if (f.kind === 'update' && to.id !== s.youBody && !wasWhite) {
    to.freed = false;
    s.events.push({ k: 'infected', body: to.id });
  }
}

function float(s: State, f: FileInst, x: number, z: number): void {
  const p = clampArena(x, z);
  const b = addBody(s, { hull: 'loose', files: [], x: p.x, z: p.z, ttl: TUNE.looseTtl });
  b.name = FILES[f.kind].name;
  b.files.push(f);
  s.events.push({ k: 'spawn', body: b.id, from: null });
}

// ---------------------------------------------------------------- one tick

function pilot(s: State, b: Body): void {
  if (has(b, 'update') && !has(b, 'you')) {
    if (!bodyById(s, b.target)) {
      b.target = s.youBody;
      b.turned = false;
      s.events.push({ k: 'aim', body: b.id, target: s.youBody, by: 'update' });
    }
    return;
  }
  if (b.target !== null && !bodyById(s, b.target)) { b.target = null; b.turned = false; }
  // Your crew and you point your own guns at the nearest white ship; you can always point them yourself.
  if ((b.id === s.youBody || b.freed) && b.target === null && arrowIndex(b) >= 0) {
    let best: Body | null = null, bestD = Infinity;
    for (const o of s.bodies) {
      if (!isWhite(o)) continue;
      const d = Math.hypot(o.x - b.x, o.z - b.z);
      if (d < bestD) { best = o; bestD = d; }
    }
    if (best) { b.target = best.id; s.events.push({ k: 'aim', body: b.id, target: best.id, by: 'you' }); }
  }
}

/** Does its engine fly it at its arrow? You fly your own by hand, and a crew never rams. */
export const rams = (s: State, b: Body): boolean =>
  b.id !== s.youBody && !b.freed && bodyById(s, b.target) !== undefined && has(b, 'engine') && b.asleep === 0;

function runFiles(s: State, b: Body, booms: Boom[]): void {
  if (b.asleep > 0) { b.asleep--; return; }
  if (b.bubbleDown > 0 && has(b, 'shield')) {
    b.bubbleDown--;
    if (b.bubbleDown === 0) s.events.push({ k: 'bubble', body: b.id });
  }
  for (const f of b.files.slice()) {
    const def = FILES[f.kind];
    if (!def.period || f.kind === 'shield') continue;
    if (!s.bodies.includes(b) || !b.files.includes(f)) continue;
    if (f.kind === 'update' && b.id !== s.youBody) continue;
    if (WEAPONS.has(f.kind) && !bodyById(s, b.target)) continue;
    const index = b.files.indexOf(f);
    f.t -= index > 0 && b.files[index - 1]!.kind === 'clock' ? 2 : 1;
    if (f.t > 0) continue;
    f.t += def.period * BEAT;
    if (WEAPONS.has(f.kind)) {
      fire(s, b, f, index, booms);
      // The update takes its arrow back after every shot: a re-aim is borrowed, a theft is for good.
      if (isWhite(b) && b.target !== s.youBody && s.bodies.includes(b)) {
        b.target = s.youBody;
        b.turned = false;
        s.events.push({ k: 'aim', body: b.id, target: s.youBody, by: 'update' });
      }
    } else if (f.kind === 'forge') {
      if (b.files.length < b.slots) {
        const p = makeFile(s, 'plate');
        b.files.unshift(p);
        s.events.push({ k: 'forged', body: b.id, file: p.id });
      }
    } else if (f.kind === 'update') eat(s, b, f);
  }
}

/** The update aboard your ship installs itself downward, one file at a time, until it reaches you. */
function eat(s: State, b: Body, f: FileInst): void {
  if (s.mods.patches.includes('cabin')) f.t = Math.min(f.t, 3 * BEAT);
  const at = b.files.indexOf(f);
  const victim = b.files[at + 1] ? at + 1 : at - 1;
  const v = b.files[victim];
  if (!v) return;
  b.files.splice(victim, 1);
  s.events.push({ k: 'eaten', body: b.id, file: v.id, kind: v.kind });
  if (v.kind === 'you') { s.over = 'dead'; s.events.push({ k: 'dead' }); }
}

function move(s: State, booms: Boom[]): void {
  const act = s.act;
  if (act?.action.type === 'fly') {
    const me = bodyById(s, s.youBody);
    if (me) {
      if (!has(me, 'engine')) act.left = 0;
      else {
        const p = act.action;
        const step = Math.hypot(p.x - me.x, p.z - me.z) / Math.max(1, act.left + 1);
        const d = Math.hypot(p.x - me.x, p.z - me.z) || 1;
        me.x += ((p.x - me.x) / d) * step;
        me.z += ((p.z - me.z) / d) * step;
      }
    }
  }
  const wells = s.bodies.filter((b) => has(b, 'mass') && b.asleep === 0);
  const movers = new Set<Body>();
  for (const b of s.bodies) {
    if (rams(s, b)) {
      const t = bodyById(s, b.target)!;
      const dx = t.x - b.x, dz = t.z - b.z, d = Math.hypot(dx, dz) || 1;
      const base = (HULLS[b.hull].ship ? TUNE.missileSpeed * 0.7 : TUNE.missileSpeed) / BEAT;
      const v = b.bounce > 0 ? -base * 0.8 : base;
      if (b.bounce > 0) b.bounce--;
      b.x += (dx / d) * v;
      b.z += (dz / d) * v;
      movers.add(b);
    }
    const heavy = b.hull === 'moon' || b.id === s.youBody || b.freed || (isShip(b) && has(b, 'update'));
    if (heavy) continue;
    for (const w of wells) {
      if (w.id === b.id) continue;
      const dx = w.x - b.x, dz = w.z - b.z, d = Math.hypot(dx, dz) || 1;
      if (d > TUNE.massR) continue;
      b.x += (dx / d) * (TUNE.massPull / BEAT);
      b.z += (dz / d) * (TUNE.massPull / BEAT);
      movers.add(b);
    }
  }
  for (const m of movers) {
    if (m.bounce > 0 || !s.bodies.includes(m)) continue;
    for (const o of s.bodies.slice()) {
      if (o.id === m.id || !s.bodies.includes(m)) continue;
      if (o.bounce > 0) continue;
      if (Math.hypot(m.x - o.x, m.z - o.z) >= HULLS[m.hull].r + HULLS[o.hull].r) continue;
      if ((m.owner === o.id && m.age < TUNE.ownerGrace * BEAT) || (o.owner === m.id && o.age < TUNE.ownerGrace * BEAT)) continue;
      if (m.owner !== null && m.owner === o.owner && m.age < 2 * TUNE.ownerGrace * BEAT) continue;
      ram(s, m, o, booms);
      break;
    }
  }
}

function ram(s: State, m: Body, o: Body, booms: Boom[]): void {
  if (isWhite(o)) {
    if (m.hull === 'missile' && m.turned) combo(s, 'return', o.id);
    else if (isShip(m) && !isWhite(m)) combo(s, 'ghostship', o.id);
    const well = o.files.find((f) => f.kind === 'mass');
    if (well?.byPlayer) combo(s, 'blackhole', o.id);
  }
  m.bounce = 12;
  hit(s, o, 'ram', booms);
  hit(s, m, 'ram', booms);
}

function hazards(s: State, booms: Boom[]): void {
  if (s.flare && s.tick >= s.flare.next) {
    s.flare.next += s.flare.period;
    s.events.push({ k: 'flare' });
    for (const b of flareVictims(s)) hit(s, b, 'flare', booms);
  }
  if (s.entry && s.tick >= s.entry.next) {
    s.entry.period = Math.max(s.entry.min, s.entry.period - 2);
    s.entry.next = s.tick + s.entry.period;
    s.events.push({ k: 'scorch' });
    for (const b of s.bodies.slice()) if (isShip(b)) hit(s, b, 'entry', booms);
  }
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
    if (b.id === s.youBody && !s.over) { s.over = 'dead'; s.events.push({ k: 'dead' }); }
    removeBody(s, b);
  }
}

export const hostileLeft = (s: State): boolean =>
  s.bodies.some((b) => isWhite(b) || (b.target === s.youBody && rams(s, b)));

function runTrace(s: State): void {
  const me = bodyById(s, s.youBody);
  s.traceMax = (TUNE.trace + (me && has(me, 'proxy') ? TUNE.proxy : 0) - (s.mods.patches.includes('fasttrace') ? 2 : 0)) * BEAT;
  const touched = bodyById(s, s.act?.touching ?? null);
  if (touched && isWhite(touched)) {
    s.trace++;
    s.traceFrom = touched.id;
  } else if (s.trace > 0) s.trace = Math.max(0, s.trace - 0.5);
  if (s.trace <= 0) s.traceFrom = null;
  if (s.trace < s.traceMax || !me) return;
  s.trace = 0;
  s.traceFrom = null;
  const old = me.files.shift();
  if (old) s.events.push({ k: 'burn', body: me.id, file: old.id, kind: old.kind, index: 0 });
  if (old?.kind === 'you') { s.over = 'dead'; s.events.push({ k: 'dead' }); }
  const u = makeFile(s, 'update');
  me.files.unshift(u);
  s.events.push({ k: 'trace', body: me.id });
}

export function tick(s: State): void {
  const act = s.act;
  if (!act || s.over) return;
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
  while (s.waves[0] && s.waves[0].at <= s.tick) {
    const w = s.waves[0];
    s.waves = s.waves.slice(1);
    s.events.push({ k: 'wave' });
    for (const seed of w.bodies) {
      const b = addBody(s, seed);
      armDart(s, b);
      s.events.push({ k: 'spawn', body: b.id, from: null });
    }
  }
  if (s.act && s.act.dig === 0 && s.act.left === 0) finish(s, booms);
  runBooms(s, booms);
  if (s.tick < s.gateAt && !hostileLeft(s) && !s.waves.some((w) => w.at < s.gateAt) && !s.entry && !s.over) s.gateAt = s.tick;
  if (s.tick === s.gateAt) s.events.push({ k: 'gate' });
  if (s.over) s.act = null;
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
    tick: 0, nextId: 1, bodies: [], youBody: 0, act: null, trace: 0, traceMax: TUNE.trace * BEAT, traceFrom: null,
    gateAt: opts.gate * BEAT, waves: opts.waves ?? [], flare: opts.flare ?? null, entry: opts.entry ?? null,
    mods: { lowOrbit: false, patches: [], ...opts.mods }, over: null, events: [], combos: [], shake: [],
  };
  s.youBody = addBody(s, opts.you).id;
  for (const o of opts.others) addBody(s, o);
  // The first arrows are drawn before the first move, so the opening picture already shows who aims at whom.
  for (const b of s.bodies) pilot(s, b);
  for (const b of s.bodies) armDart(s, b);
  s.events = [];
  return s;
}

export { PROGRAM_BELOW };
