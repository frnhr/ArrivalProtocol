# Balance, 2026-12-25

Every number here comes from bots, not people. The bots see a random handful of the possible moves, look 2 or 3 beats
ahead, judge with some noise, and sometimes miss a threat (`SKILLS` in `src/sim/bots.ts`). "Average" is a guess at an average
player until somebody plays it.

Reproduce with `npx tsx tests/balance.ts runs|levels|tricks|without|loot` (usage at the top of the file).

**How the numbers were picked.** The game was tuned over many rounds on seeds 0 to 80000. It was then frozen, and the whole-run
and one-trick tables were measured once on new seeds (from 200000, expert also from 210000). The single-battle tables use
fixed boards that were also looked at while tuning. Runs use the files a new player has unlocked.

## Whole runs

| Player | Runs | Won | Target | Systems | Target | Moves per battle | Beats per battle |
|---|---|---|---|---|---|---|---|
| novice | 200 | 1% | under 3% | 4.8 | 3-5 | 7.5 | 18 |
| average | 200 | 10% | 10-20% | 7.6 | 7-8 | 6.9 | 18 |
| expert | 130 | 68% (89) | 60-80% | 12.0 | - | 7.2 | 18 |

Sampling error (95%) is about 4 points on the average win rate and 8 on the expert's. Average sits on the lower edge of its
target: earlier seed blocks with nearly the same numbers gave 9% and 10%. Moves and beats are means; the spread was not measured.
Level 1 fights are shorter than the 6-move, 16-beat target (4 to 5 moves, 13 to 15 beats).

Deaths per visit, bosses against the ordinary systems of the same region:

| Region | Novice boss / others | Average boss / others | Expert boss / others |
|---|---|---|---|
| 1, carrier | 34% / 4% | 11% / 1% | 1% / 0% |
| 2, foundry | 63% / 23% | 23% / 11% | 2% / 1% |
| 3, server | 3 of 4 / 37% | 43% / 21% | 6% / 5% |
| ENTRY | 0 of 1 | 20% | 10% |

For the expert the server is no harder than the fights around it.

## One-trick players (average skill, 200 runs each)

| Player | Won | Systems |
|---|---|---|
| everything | 10% | 7.6 |
| never aims | 9% | 6.8 |
| never flies | 10% | 7.4 |
| never hops | 6% | 5.5 |
| never evicts | 2% | 5.1 |
| only evicts | 0% | 2.5 |
| only hops | 0% | 2.2 |
| only aims | 0% | 0.6 |
| only flies | 0% | 0.5 |

**Target missed: never flying is not worse.** It matched the full player in most seed blocks. On the same boards with an engine
aboard (200 per kind) flying helps a little at most: deaths 12% against 18% in fights, 26 / 28 swarm, 3 / 3 low, 2 / 4 flare. All of
these are within noise on their own. The bots fly in only 2 to 3% of their moves, so this may be weak bots or a weak verb; only
play will tell. Never aiming costs under one system and no clear loss of wins.

## One battle: deaths, 40 boards per cell

A fixed kit per level, no freed ships following and no patches, so these do not match the run table. Idle does nothing at all.

| Kind | L1 idle / nov / avg | L3 | L5 | L7 | L9 |
|---|---|---|---|---|---|
| fight | 100 / 0 / 0% | 100 / 8 / 0 | 100 / 8 / 8 | 100 / 40 / 28 | 100 / 35 / 28 |
| swarm | 100 / 3 / 0 | 100 / 5 / 8 | 100 / 23 / 8 | 100 / 58 / 55 | 100 / 68 / 53 |
| low | 100 / 0 / 0 | 100 / 0 / 0 | 100 / 10 / 0 | 100 / 5 / 0 | 100 / 18 / 8 |
| flare | 100 / 0 / 0 | 100 / 5 / 0 | 100 / 5 / 0 | 100 / 23 / 15 | 100 / 10 / 5 |

| Special | Idle / novice / average |
|---|---|
| derelict L2, L5, L8 | 0 / 0 / 0% (a rest stop: the question is what to carry off before the thief does) |
| carrier L3 | 100 / 35 / 30 |
| foundry L6 | 100 / 60 / 10 |
| server L9 | 100 / 13 / 0 |
| ENTRY L1 and L3 kit | 100 / 0 / 0 |
| ENTRY L9 kit | 0 / 0 / 0 |

- The server is easy for a fresh L9 kit with a shield. In a run you arrive worn down and patched against, and 43% die there.
- ENTRY kills a bare tug every time, for all three skills (`you` alone, or with a plate, two plates or an engine; 20 boards each).
  A good L9 kit survives it even idle, so it tests what you bring more than how you play.
- Low orbit is mild for anyone who plays at all.

The director (six deals per node) took 53 to 72 ms in the median and 114 ms at worst over 360 boards.

## Loot: the same 100 boards with the file, and with a plate in its place

| File | Alive with / without | Battles that end differently |
|---|---|---|
| clock | 80 / 69% | 78% |
| link | 79 / 69 | 77 |
| fan | 78 / 69 | 77 |
| shield | 78 / 69 | 74 |
| rm | 75 / 69 | 73 |
| engine | 74 / 69 | 81 |
| sleep | 73 / 69 | 78 |
| rail | 70 / 69 | 71 |
| forge | 69 / 69 (0.5 more files kept) | 70 |
| undo | 70 / 69 | 3 |
| proxy | 69 / 69 | 14 |
| zip | 65 / 63 | 15 |
| copy | 55 / 59 | 8 |

The noise is about 12 points, so no single gap here is conclusive. Every file changes some battles. Clock, link, fan and shield also
came out ahead in an earlier pass over 120 boards, so they probably do keep the bots alive. The bots hardly use undo, proxy, zip and copy, so nothing here says they are worth a slot to a person.
Whether boss loot repays the risk was not measured.

## What changed

Files: update weighs 4 (was 3). Periods in beats: gun 3 (4), rail 5 (6), launcher 6 (7), hook 4 (5). Your ship flies 8 units per beat (4).
`rm` reaches any depth for one beat, no digging.

Encounters:
- New enemy table (two-gun TWIN, GATLING, HYDRA and others) with clear firing lines and an even split of the budget, `4 + 3 x level`, flat
  from level 8; 20% less in flare and low orbit.
- Bosses rebuilt with armed guards, side waves, cover on your side and bombs in the middle. The server's guard and late wave were
  strengthened last, because it was easier than the fights before it.
- Swarms come in two waves; a thief visits every derelict; a late lancer joins from level 3.
- ENTRY: first burn at beat 8, then every 4 beats, half a beat quicker each time, gate at 24.
- The director uses the average bot, and deals six boards.

Runs: only beats after the gate's own time feed the bar, so winning early is never punished. An update aboard cannot be moved to a follower.
