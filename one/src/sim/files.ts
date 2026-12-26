import type { FileKind, HullKind } from './types';

/** One beat is the unit players count in: every size and every countdown is whole beats. */
export const BEAT = 10;

export type FileClass = 'core' | 'part' | 'program' | 'tool';
export interface FileDef {
  name: string;
  size: number;                    // beats in the beam
  cls: FileClass;
  period?: number;                 // beats between acts
  charges?: number;
  blurb: string;                   // at most ten words: the hover line
}

// Sizes are the whole economy (there is no other cost), so they are the first thing to tune. The rule of thumb: a file
// costs about as many beats as the damage it prevents or deals in one cycle.
export const FILES: Record<FileKind, FileDef> = {
  you:      { name: 'you.ai',       size: 2, cls: 'core', blurb: 'You. Drag it to another ship. Do not let it burn.' },
  update:   { name: 'update.2.0',   size: 4, cls: 'core', period: 4, blurb: 'Flies this ship at you. Pull it out.' },
  plate:    { name: 'plate.sys',    size: 1, cls: 'part', blurb: 'Soaks one hit.' },
  engine:   { name: 'engine.sys',   size: 2, cls: 'part', blurb: 'Flies. Without a pilot it rams its arrow.' },
  gun:      { name: 'gun.sys',      size: 3, cls: 'part', period: 3, blurb: 'One hit on the first thing along the arrow.' },
  rail:     { name: 'rail.sys',     size: 4, cls: 'part', period: 5, blurb: 'Hits everything along the arrow.' },
  launcher: { name: 'launcher.sys', size: 4, cls: 'part', period: 6, blurb: 'Builds missiles.' },
  hook:     { name: 'hook.sys',     size: 3, cls: 'part', period: 4, blurb: "Steals the arrow target's top file." },
  bomb:     { name: 'bomb.sys',     size: 2, cls: 'part', blurb: 'In their ship: blows in three beats. Two hits near.' },
  shield:   { name: 'shield.sys',   size: 3, cls: 'part', period: 5, blurb: 'A bubble. Stops one hit, and hands.' },
  forge:    { name: 'forge.sys',    size: 3, cls: 'part', period: 6, blurb: 'Prints a plate on top. Not in the fire.' },
  mass:     { name: 'mass.sys',     size: 4, cls: 'part', blurb: 'Everything loose falls toward it.' },
  clock:    { name: 'clock.exe',    size: 2, cls: 'program', blurb: 'The file below runs twice as fast.' },
  copy:     { name: 'copy.exe',     size: 1, cls: 'program', charges: 1, blurb: 'Take the file below and it stays, too. Once.' },
  zip:      { name: 'zip.exe',      size: 1, cls: 'program', blurb: 'The file below is half the size.' },
  fan:      { name: 'fan.exe',      size: 2, cls: 'program', blurb: 'The weapon below hits two more targets.' },
  link:     { name: 'link.lnk',     size: 2, cls: 'program', charges: 2, blurb: 'Hits here land on the arrow target. Twice.' },
  lock:     { name: 'lock.exe',     size: 1, cls: 'program', blurb: 'The file below cannot be taken.' },
  proxy:    { name: 'proxy.exe',    size: 2, cls: 'program', blurb: 'Aboard your ship: the trace takes longer.' },
  rm:       { name: 'rm.exe',       size: 1, cls: 'tool', charges: 1, blurb: 'Drop on any file. Both are gone.' },
  sleep:    { name: 'sleep.exe',    size: 1, cls: 'tool', charges: 1, blurb: 'Drop on any ship. It freezes six beats.' },
  undo:     { name: 'undo.exe',     size: 1, cls: 'tool', charges: 1, blurb: 'Click: your last move never happened.' },
};

export interface HullDef { name: string; slots: number; r: number; ship: boolean }
/** `ship` hulls survive empty (one more hit shatters them) and can carry people. The rest are gone when empty. */
export const HULLS: Record<HullKind, HullDef> = {
  tug:     { name: 'TUG',      slots: 6,  r: 1.7, ship: true },
  lancer:  { name: 'LANCER',   slots: 5,  r: 1.8, ship: true },
  barge:   { name: 'BARGE',    slots: 6,  r: 2.0, ship: true },
  needle:  { name: 'NEEDLE',   slots: 4,  r: 1.5, ship: true },
  liner:   { name: 'LINER',    slots: 7,  r: 2.3, ship: true },
  warden:  { name: 'WARDEN',   slots: 6,  r: 1.9, ship: true },
  carrier: { name: 'CARRIER',  slots: 9,  r: 2.8, ship: true },
  foundry: { name: 'FOUNDRY',  slots: 9,  r: 2.8, ship: true },
  server:  { name: 'SERVER',   slots: 11, r: 3.2, ship: true },
  station: { name: 'STATION',  slots: 8,  r: 2.5, ship: true },
  drone:   { name: 'DRONE',    slots: 3,  r: 0.8, ship: false },
  missile: { name: 'MISSILE',  slots: 3,  r: 0.7, ship: false },
  rock:    { name: 'ROCK',     slots: 2,  r: 1.2, ship: false },
  moon:    { name: 'MOON',     slots: 4,  r: 2.8, ship: false },
  loose:   { name: 'LOOSE',    slots: 1,  r: 0.6, ship: false },
};

export const TUNE = {
  arena: { x: 17, z: 8.5 },        // half extents of the battle plane
  flySpeed: 8,                     // units a ship crosses per beat when you fly it
  flyMax: 14,
  missileSpeed: 2.4,               // units per beat: a missile crosses a normal gap in 6-7 beats, two or three moves
  boomR: 2.6,                      // reach beyond the other body's own radius is added by the check
  boomHits: 2,
  fuse: 3,                         // beats a bomb you planted burns: time to get out of its reach, or to change your mind
  scoop: 2,                        // how close past the edge of a thing your ship must fly to take its top file along
  rush: 2,                         // beats a second wave takes to arrive once nobody armed is left: time to look up
  looseTtl: 12,                    // beats a file floats before it falls
  orphanTtl: 9,                    // beats a pilotless, engineless ship lasts in low orbit
  trace: 9,                        // beats of touching white ships until the update lands in your folder
  proxy: 5,
  linkHops: 2,
  massR: 10,
  massPull: 1.1,                   // units per beat
  sleep: 6,
  ownerGrace: 2,                   // beats a new missile ignores the ship that built it
  missileTtl: 22,
  sunBlockR: 1.1,                  // a body at least this wide throws a shadow in a flare
  // Re-entry. Size has a price here and nowhere else, or the roomiest hull would win the way down by itself.
  // Every how many burns: one reaches the convoy, one takes two files off a hull of nine slots or of eleven.
  burn: { wake: 5, nine: 7, eleven: 3 },
};

export const PROGRAM_BELOW: ReadonlySet<FileKind> = new Set(['clock', 'copy', 'zip', 'fan', 'lock']);
export const WEAPONS: ReadonlySet<FileKind> = new Set(['gun', 'rail', 'launcher', 'hook']);
export const arrowSet = (kinds: FileKind[]): boolean => kinds.some((k) => WEAPONS.has(k) || k === 'engine' || k === 'link');
