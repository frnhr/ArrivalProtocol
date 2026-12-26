import * as THREE from 'three';
import type { PlanetLook } from './shaders/planet';
import { TERRAIN, type Ground } from './shaders/planetSurface';

// Which planet hangs under which system. A region has one mood (sky, sun, dust) and four worlds that share it, in the
// order of the map's own table (WORLDS in src/ui/screens/starmap.ts) and picked the same way: by the system's seed. So
// the planet you clicked is the planet you fight over. The seed also shuffles land, storms, sun and horizon.

/** A pose in screen terms: positions are in half-frames from the middle, so it holds at every aspect ratio. */
export interface Hang { size: number; x: number; limb: number; sun: [number, number]; light: [number, number, number]; zoom: number }

type Skin = Pick<Ground, 'terrain' | 'level'> & { ink: Ink };
/** `light`: a world that is at its best by another light than the region's. */
interface World extends Skin { look: Pick<PlanetLook, 'air' | 'kind'> & Partial<PlanetLook>; light?: Hang['light'] }
type Ink = readonly [string, string, string, string, string, string];

interface Region {
  look: Omit<PlanetLook, 'air' | 'kind'>;
  tint: string; dust: [string, string]; power: number;
  battle: Hang; menu: Hang;
  /** Turns the menu's planet so that land, and with it city lights, lies across the night side. */
  menuDrift: [number, number];
  /** The first one is what the menus and the opening film show. */
  worlds: readonly World[];
}

/** One system's planet, ready to be hung. */
export interface Site { ground: Ground; look: PlanetLook; battle: Hang }

const BATTLE: Hang = { size: 57, x: 0, limb: 0.7, sun: [-0.56, 0.82], light: [-0.95, 0.17, 0.0], zoom: 1 };
const MENU: Hang = { size: 33, x: 0.36, limb: 0.62, sun: [-0.36, 0.60], light: [-0.80, 0.45, -0.36], zoom: 1 };
const DARK = '#000000';
const RING: PlanetLook['ring'] = { axis: [0.20, 0.69, 0.69], span: [1.30, 2.02] };

/** Where only a derelict is left: the map paints such a system grey. */
const DEAD: Pick<World, 'terrain' | 'level' | 'ink'> = { terrain: TERRAIN.rock, level: 0.35, ink: ['#6b6762', '#a39c92', '#4c4a4a', '#7d7871', '#383739', '#c4bcae'] };

export const REGIONS: readonly Region[] = [
  { // TIDEWATER
    look: { sun: '#fff0da', dawn: '#ffab52', skyLow: '#0d2c58', skyHigh: '#070d2c', nebula: '#1c3d78', lights: '#ffd08a', cloudiness: 1, shade: 0.27, sunSize: 0.017 },
    tint: '#a9e4ee', dust: ['#ffe2b0', '#8fd8e6'], power: 1.55, battle: BATTLE, menu: MENU, menuDrift: [-0.6, 0],
    worlds: [
      { terrain: TERRAIN.sea, level: 0.15, ink: ['#0d4d65', '#167c8e', '#55d4cb', '#e7d4ad', '#4d8659', '#958665'], look: { kind: 'plain', air: '#46bfe6' } },
      { terrain: TERRAIN.sea, level: 0.20, ink: ['#0e3b70', '#1a62a4', '#4fb6c4', '#cfe3c0', '#3f9484', '#79b49a'], look: { kind: 'plain', air: '#5a9cf0' } },
      { terrain: TERRAIN.sea, level: 0.02, ink: ['#0f6470', '#1f9a90', '#8fe6c8', '#f2dfae', '#cfa76a', '#a8733f'], look: { kind: 'plain', air: '#7fdcc0', cloudiness: 0.7 } },
      { terrain: TERRAIN.gas, level: 1.15, ink: ['#1c5578', '#7fd0b8', '#2c6fae', '#eaf6e4', '#f6fbf0', '#3f8f98'], look: { kind: 'plain', air: '#7fd6d0', lights: DARK } },
    ],
  },
  { // CINDER REACH
    look: { sun: '#ffd0a0', dawn: '#ff6a26', skyLow: '#3a1826', skyHigh: '#150a1e', nebula: '#7a2c34', lights: '#ff7a1e', cloudiness: 0.8, shade: 0.46, sunSize: 0.024 },
    tint: '#ffcfa6', dust: ['#ffb070', '#c98a7a'], power: 1.35, battle: BATTLE, menu: MENU, menuDrift: [0, 0],
    worlds: [
      { terrain: TERRAIN.rock, level: 0, ink: ['#8e4d3c', '#ce9567', '#593030', '#95553f', '#382932', '#e7ad7c'], look: { kind: 'LAVA', air: '#d9744a' } },
      { terrain: TERRAIN.rock, level: 0, ink: ['#41363e', '#75605e', '#2c262e', '#57434a', '#1d1a22', '#a07a6c'], look: { kind: 'LAVA', air: '#c0504a', cloudiness: 0.35 }, light: [-0.95, 0.04, 0.04] },
      { terrain: TERRAIN.gas, level: 0.9, ink: ['#8c3f22', '#d98a50', '#b5562e', '#f6cf9c', '#f8dfb8', '#a8502c'], look: { kind: 'plain', air: '#efa06c', lights: DARK } },
      { terrain: TERRAIN.rock, level: 0, ink: ['#9a7a58', '#e2c48e', '#6a5444', '#ad8c62', '#4c4038', '#f4e0b4'], look: { kind: 'plain', air: '#ecc088', cloudiness: 1.1, lights: DARK } },
    ],
  },
  { // THE LONG COLD
    look: { sun: '#dce9ff', dawn: '#ffc6ee', skyLow: '#1f1d56', skyHigh: '#0a0a26', nebula: '#352c80', lights: DARK, cloudiness: 0.6, shade: 0.40, sunSize: 0.013 },
    tint: '#cfcaff', dust: ['#f0ecff', '#a9b4ff'], power: 1.5, battle: { ...BATTLE, size: 53, limb: 0.60 }, menu: MENU, menuDrift: [0, 0],
    worlds: [
      { terrain: TERRAIN.gas, level: 1, ink: ['#5a52a8', '#a398e4', '#5f9fd8', '#dccff0', '#efe4f8', '#a08ee0'], look: { kind: 'RING', air: '#a99cff', ring: RING } },
      { terrain: TERRAIN.rock, level: 1, ink: ['#5472b8', '#94aee2', '#3a4f94', '#6c86c8', '#22387c', '#cfdefc'], look: { kind: 'plain', air: '#8fb0ff', cloudiness: 0.45 } },
      { terrain: TERRAIN.gas, level: 0.55, ink: ['#6e58a8', '#c0a2dc', '#a06fb8', '#f4dcea', '#fbeaf2', '#8a6cc0'], look: { kind: 'RING', air: '#d0a8f4', shade: 0.42, ring: RING } },
      { terrain: TERRAIN.rock, level: 1, ink: ['#5d4796', '#a585cf', '#3a2f70', '#7657ab', '#2a2358', '#dcb8ec'], look: { kind: 'plain', air: '#b48cf0', cloudiness: 0.35 } },
    ],
  },
  { // ARRIVAL
    look: { sun: '#fff1d4', dawn: '#ffbe74', skyLow: '#0f3c6c', skyHigh: '#071536', nebula: '#22557c', lights: '#ffb347', cloudiness: 0.95, shade: 0.27, sunSize: 0.022 },
    tint: '#c4ecff', dust: ['#fff0cc', '#a6e0ff'], power: 1.6, battle: BATTLE, menu: { ...MENU, light: [-0.74, 0.40, -0.54] }, menuDrift: [-0.6, 0],
    worlds: [
      { terrain: TERRAIN.home, level: 0.07, ink: ['#164d86', '#1d79b5', '#59c8dd', '#f1e7c4', '#4d9552', '#869961'], look: { kind: 'TOWNS', air: '#62bdff' } },
    ],
  },
];

/** Where the noise of a region's first world is read: picked by eye, so the menus and the film have a good coast in view. */
const CHOSEN = [new THREE.Vector3(3.7, 1.3, 8.2), new THREE.Vector3(12.4, 5.1, 2.8), new THREE.Vector3(0.6, 0, 4.4), new THREE.Vector3(21.3, 6.6, 13.4)];
/** Storm eyes, in shares of the skin from its middle, where the camera sees them best: one big, one mid, one small. */
const EYES: Ground['eyes'] = [[-0.24, 0.07], [0.20, 0.13], [0.07, -0.14]];

/** A small seeded generator: the same sky every time, so a system looks the same when you come back to it. */
export function seeded(seed: number): () => number {
  let s = seed;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

const sites = new Map<string, Site>();

/** The planet of a system. Without one, and for Arrival, which is one place: the region's own. */
export function siteOf(region: number, system?: { seed: number; dead: boolean }): Site {
  const r = REGIONS[region];
  if (!r) throw new Error(`no region ${region}`);
  const at = r.worlds.length > 1 ? system : undefined, key = at ? `${region}/${at.seed}/${at.dead}` : `${region}`;
  let site = sites.get(key);
  if (!site) {
    const { look, light, ...skin } = r.worlds[at ? at.seed % r.worlds.length : 0]!, { terrain, level, ink } = at?.dead ? DEAD : skin;
    site = {
      ground: { key, terrain, level, ink: ink.map((c) => new THREE.Color(c)), seed: CHOSEN[region]!, eyes: EYES },
      look: { ...r.look, ...look, ...(at?.dead ? { kind: 'plain', lights: DARK, cloudiness: 0.15 } : {}) }, battle: light ? { ...r.battle, light } : r.battle,
    };
    if (at) shuffle(site, seeded(at.seed));
    sites.set(key, site);
  }
  return site;
}

/** Another place on another day: new land, storms elsewhere, the sun and the horizon a little off. */
function shuffle(site: Site, random: () => number): void {
  for (let i = 0; i < 4; i++) random();                       // neighbouring seeds start out alike
  const about = (v: number, by: number): number => v + (random() * 2 - 1) * by;
  const flip = random() < 0.5 ? -1 : 1, tip = random() < 0.5 ? -1 : 1;
  site.ground.seed = new THREE.Vector3(random() * 40, random() * 40, random() * 40);
  site.ground.eyes = EYES.map(([x, y]) => [about(x * flip, 0.07), about(y * tip, 0.05)]);
  const { battle } = site;
  site.battle = {
    ...battle, size: about(battle.size, 3), limb: about(battle.limb, 0.05), zoom: about(1, 0.12),
    sun: [about(battle.sun[0], 0.14), about(battle.sun[1], 0.05)], light: [battle.light[0], Math.max(0.05, about(battle.light[1] + 0.04, 0.12)), about(battle.light[2], 0.12)],
  };
}
