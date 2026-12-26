import type { Settings } from '../../app/types';

const KEY = 'arrival-protocol-2.settings';
export const readSettings = (): Settings => {
  const base: Settings = { volume: 0.8, quality: 'medium', brightness: 1, calm: matchMedia('(prefers-reduced-motion: reduce)').matches };
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>;
    if (typeof s.volume === 'number') base.volume = Math.min(1, Math.max(0, s.volume));
    if (s.quality === 'low' || s.quality === 'medium' || s.quality === 'high') base.quality = s.quality;
    if (typeof s.brightness === 'number') base.brightness = Math.min(1.6, Math.max(0.6, s.brightness));
    if (typeof s.calm === 'boolean') base.calm = s.calm;
  } catch { /* unreadable: the defaults stand */ }
  return base;
};
export const saveSettings = (s: Settings): void => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* private window */ } };
