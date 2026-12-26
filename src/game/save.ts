import type { Run } from '../sim/run';
import type { Quality } from './contracts';
import type { ComboId, FileKind } from '../sim/types';
import { BASE_UNLOCKED } from '../sim/run';

const RUN_KEY = 'arrival/run/v1';
const META_KEY = 'arrival/meta/v1';

export interface Settings { music: number; effects: number; muted: boolean; reducedMotion: boolean; quality: Quality }

/** What outlives a run. */
export interface Meta {
  minor: number;                   // you are version 1.<minor>
  runs: number;
  homes: number;                   // runs that reached Arrival
  landed: number;                  // people landed, all time: the lights on the title planet
  unlocked: FileKind[];
  starts: string[];
  combos: ComboId[];
  opened: boolean;                 // the opening battle has been played
  settings: Settings;
}

const fresh = (): Meta => ({
  minor: 0, runs: 0, homes: 0, landed: 0, unlocked: BASE_UNLOCKED.slice(), starts: ['tug'], combos: [], opened: false,
  settings: {
    music: 0.7, effects: 0.9, muted: false, quality: 'auto',
    reducedMotion: typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches,
  },
});

// A blocked or full localStorage must not stop anybody playing: the game then simply forgets, and says so in the console.
function read<T>(key: string): T | null {
  try {
    const text = localStorage.getItem(key);
    return text ? (JSON.parse(text) as T) : null;
  } catch (error) {
    console.warn(`cannot read ${key}`, error);
    return null;
  }
}
function write(key: string, value: unknown): void {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch (error) { console.warn(`cannot save ${key}`, error); }
}

export const loadMeta = (): Meta => {
  const base = fresh(), saved = read<Partial<Meta>>(META_KEY);
  return saved ? { ...base, ...saved, settings: { ...base.settings, ...saved.settings } } : base;
};
export const saveMeta = (m: Meta): void => write(META_KEY, m);
export const loadRun = (): Run | null => read<Run>(RUN_KEY);
export const saveRun = (r: Run): void => write(RUN_KEY, r);
export const clearRun = (): void => { try { localStorage.removeItem(RUN_KEY); } catch { /* nothing was stored */ } };
export const eraseAll = (): void => { clearRun(); try { localStorage.removeItem(META_KEY); } catch { /* nothing was stored */ } };
export const versionOf = (m: Meta): string => `1.${m.minor}`;
