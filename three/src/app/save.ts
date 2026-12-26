import type { Settings } from './types';
import type { World } from '../sim/types';
const W = 'arrival-three', S = 'arrival-three-settings';
export const load = (): World | null => { try { const w = JSON.parse(localStorage.getItem(W) ?? 'null') as World | null; return w?.v === 1 && !w.ending ? w : null; } catch { return null; } };
export const save = (w: World): void => { try { localStorage.setItem(W, JSON.stringify(w)); } catch { /* full or forbidden: play on */ } };
const base: Settings = { all: 0.8, music: 0.6, quality: 'high', scale: innerWidth >= 2300 && innerHeight >= 1200 ? 1.3 : innerWidth >= 1800 && innerHeight >= 980 ? 1.15 : 1, calm: matchMedia('(prefers-reduced-motion: reduce)').matches };
export const loadSettings = (): Settings => { try { return { ...base, ...(JSON.parse(localStorage.getItem(S) ?? '{}') as Partial<Settings>) }; } catch { return { ...base }; } };
export const saveSettings = (s: Settings): void => { try { localStorage.setItem(S, JSON.stringify(s)); } catch { /* the same */ } };
