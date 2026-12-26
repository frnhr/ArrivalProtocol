import type { Campaign, Result, SpaceShots } from '../src/app/types';
import { newCampaign, openGuest } from '../src/story/campaign';
import { briefFor } from '../src/story/text';
import { ActorKit } from '../src/suit';
import { createScreens, suitsPicture } from '../src/ui/screens';

/** ?s=title|approach|prepare|dock|burn|lostship|protocol|black|home|lost|menu|flow  &saved &late (after losses) &suits (live suits) &slow (mock shots take 3 s) */
const q = new URLSearchParams(location.search), late = q.has('late');
const pic = document.getElementById('pic') as HTMLImageElement;
let until = 0;
const space: SpaceShots = {
  shot: (n) => { pic.src = q.get('pic') ?? '/dev/screens-still.webp'; pic.hidden = false; until = n === 'dock' || n === 'burn' ? performance.now() + (q.has('slow') ? 3000 : 0) : 0; return Promise.resolve(); },
  playing: () => performance.now() < until,
  update: () => undefined, render: () => undefined, hide: () => { pic.hidden = true; },
};
const person = (id: string, name: string, job: string, missions = 0, status: 'ready' | 'dead' | 'standing' = 'ready', since?: string): Campaign['roster'][number] => ({ id, name, job, missions, status, ...(since ? { since } : {}) });
const campaign: Campaign = {
  v: 1, seed: 7, watch: 1, ship: Number(q.get('ship') ?? (late ? 2 : 0)),
  roster: [person('okafor', 'OKAFOR, N.', 'rigger', late ? 2 : 0), person('lindqvist', 'LINDQVIST, J.', 'pilot', late ? 1 : 0, late ? 'dead' : 'ready', 'KESTREL'), person('teraoka', 'TERAOKA, M.', 'medic', late ? 2 : 0), person('varga', 'VARGA, S.', 'electrician', late ? 1 : 0, late ? 'standing' : 'ready', 'ANNA MERRILL'), person('haddad', 'HADDAD, R.', 'structures'), person('whelan', 'WHELAN, C.', 'loadmaster'), ...(late ? [person('petrosyan', 'PETROSYAN, A.', 'deckhand', 1)] : [])],
  store: late ? ['light', 'air', 'air', 'motor', 'motor', 'lock', 'eye'] : newCampaign(7).store, upgrades: late ? ['round', 'file'] : [], docked: late ? ['HALVORSEN, T.', 'DUBOIS, L.'] : [], read: late ? 6 : 0,
  log: late ? [{ ship: 'KESTREL', end: 'docked', home: ['OKAFOR, N.'], dead: ['LINDQVIST, J.'], joined: ['PETROSYAN, A.'] }, { ship: 'ANNA MERRILL', end: 'burned', home: ['OKAFOR, N.', 'TERAOKA, M.'], dead: ['VARGA, S.'], joined: [] }] : [],
  mission: null, confirmedAt: '2093-12-26 14:02', ending: null,
};
const kestrel = briefFor(campaign, [10, 14, 14, 16][campaign.ship]!);
const S = createScreens(document.getElementById('ui')!, { campaign: () => campaign, space, sound: () => undefined, ...(q.has('suits') ? { suits: (el: HTMLElement) => suitsPicture(el, ActorKit.suit('../assets/suit/'), q.has('still')) } : {}), settings: (s) => { pic.style.filter = `brightness(${s.brightness})`; } });
const result: Result = { end: 'docked', home: [], dead: [], files: [], caged: 1, docked: ['HALVORSEN, T.'] };
const change = { home: ['OKAFOR, N.', 'TERAOKA, M.', 'PETROSYAN, A.'], dead: ['LINDQVIST, J.'], joined: ['PETROSYAN, A.'], files: ['light', 'light', 'air', 'air', 'motor', 'motor', 'motor', 'lock'] as const };
const guest = openGuest(campaign), lines = guest.lines;
const ch = { ...change, files: [...change.files] };
const run: Record<string, () => Promise<unknown>> = {
  title: () => S.title(q.has('saved')), approach: () => S.approach(kestrel), prepare: () => S.prepare(kestrel),
  dock: () => S.outcome(kestrel, result, ch), burn: () => S.outcome(kestrel, { ...result, end: 'burned', docked: [] }, ch), lostship: () => S.outcome(kestrel, { ...result, end: 'lost', docked: [], caged: 0 }, { home: [], dead: ['OKAFOR, N.', 'TERAOKA, M.', 'LINDQVIST, J.'], joined: [], files: [] }),
  protocol: () => S.protocol(lines, guest.choice), black: () => S.ending('black'), home: () => S.ending('home'), lost: () => S.lost(),
  menu: () => { void S.prepare(kestrel); return S.menu(true); },
  flow: async () => { await S.title(false); await S.approach(kestrel); const l = await S.prepare(kestrel); await S.outcome(kestrel, result, ch); const u = await S.protocol(lines, guest.choice); return [l, u]; },
};
void run[q.get('s') ?? 'title']!().then((v) => { Object.assign(window, { __result: v }); });
