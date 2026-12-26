# Balance, 2026-12-26

Every number here comes from bots, not people. The bots see a random handful of the possible moves plus up to four places to
fly to, look 3 beats ahead (novice 2), judge with some noise, and sometimes miss a threat (`SKILLS` in `src/sim/bots.ts`).
"Average" is a guess at an average player until somebody plays it.

Reproduce with `npx tsx tests/balance.ts runs|tricks|levels|without|entry|loot` (usage at the top of the file).

**How the numbers were picked.** The game was tuned on seeds 0 to 9100. A first pass on new seeds from 300000 had the average
player at 21% and never flying within noise of flying. After that the bots were taught to consider more flights, enemies got
about 7% more budget and ENTRY was adjusted. The whole-run tables below were then measured once on seeds from 400000. One
exception: beta 1 turned out no harder than the normal game there, so it was changed and measured again on the same seeds. The
single-battle tables use fixed boards; those for refusing a move share their seeds with boards that were looked at while tuning. Runs use the files a new player has unlocked.

## Whole runs

| Player | Runs | Won | Target | Systems | Moves per battle | Beats per battle |
|---|---|---|---|---|---|---|
| novice | 180 | 0% | under 3% | 5.3 | 6.8 | 18 |
| average | 228 | 18% (41) | 10-20% | 8.8 | 6.4 | 17 |
| expert | 132 | 69% (91) | 60-80% | 12.2 | 6.6 | 18 |

Sampling error (95%) is about 5 points on the average win rate and 8 on the expert's; earlier blocks with nearly the same
numbers gave the average player 13 to 21% and the expert 55 to 73%. Moves are means and include ENTRY, which alone takes about 20;
the median battle is 6 moves (expert 5). The first two systems are shorter than the 6-move target: 4 moves, 11 to 15 beats.

Deaths per visit, bosses against the ordinary systems of the same region:

| Region | Novice boss / others | Average boss / others | Expert boss / others |
|---|---|---|---|
| 1, carrier | 23% / 1% | 2% / 0% | 0% / 0% |
| 2, foundry | 48% / 25% | 19% / 7% | 2% / 1% |
| 3, server | - / 70% | 16% / 22% | 4% / 4% |
| ENTRY | - | 28% | 15% |

- **The carrier is nearly free for the average player, and the server is easier than the fights around it.**
- ENTRY is now where most expert runs end. Of nine such deaths looked at while tuning, seven came in the last two beats
  and six had no engine aboard.

## The bar

| | Average wins | Expert wins |
|---|---|---|
| bar on arriving at ENTRY | 87% | 84% |
| bar at the end | 96% | 93% |
| wins that touched 100% | 16 of 41 | 15 of 91 |

It was asked that a clean average win arrive at 85 to 95%: it does, but the 24 beats of ENTRY then take a slow one to 100%. That costs
nothing, since what 100% changes is decided when a battle opens. The white front catches an average player about once in three or
four runs (0.29 systems per run), a run that averages 26 beats a battle every time from column 3 on (`tests/run.test.ts`).

## Refusing one kind of move (average skill)

| Player | Runs | Won | Systems |
|---|---|---|---|
| everything | 228 | 18% | 8.8 |
| never flies | 228 | 17% | 8.3 |
| never hops | 114 | 12% | 7.5 |
| never aims | 228 | 7% | 7.7 |
| never evicts | 114 | 1% | 6.2 |

The same boards one battle at a time, with an engine and a gun aboard, 200 per kind:

| Deaths | fight | swarm | low | flare | all 800 |
|---|---|---|---|---|---|
| everything | 14% | 16% | 11% | 10% | 13% |
| never flies | 25% | 19% | 14% | 15% | 18% |
| never aims | 36% | 46% | 20% | 27% | 32% |

**Half met: never flying is clearly worse in a battle with an engine, but hardly in a whole run.** The run gap (half a system, one point
of wins) is within noise. In about half of all moments of a run the bots have no engine aboard, and a full folder cannot
scoop. Never aiming is clearly worse in both.

## Starts and beta

| Average player | Won | Systems | | Beta | Average won, systems | Expert won, systems |
|---|---|---|---|---|---|---|
| TUG | 18% | 8.8 | | 0 | 18%, 8.8 | 69%, 12.2 |
| DART | 16% | 8.7 | | 1 | 6%, 6.7 | 67%, 11.7 |
| MULE | 11% | 7.9 | | 2 | 2%, 6.2 | 55%, 11.2 |
| AMBULANCE | 20% | 8.8 | | 3 | 2%, 5.5 | 48%, 10.6 |

96 runs per start; beta 192, 96 and 96 average runs, but only 33 expert runs each, so the expert column is good to about 17 points.
At beta 3 every winner reached 100% and played the last systems overrun. The two starts without an engine or without a gun are weaker
or equal, not dead.

## One battle: deaths, 40 boards per cell

A fixed kit per level, no freed ships following and no patches, so these do not match the run table. Idle does nothing at all.

| Kind | L1 idle / nov / avg | L3 | L5 | L7 | L9 |
|---|---|---|---|---|---|
| fight | 100 / 0 / 0% | 100 / 0 / 0 | 100 / 15 / 8 | 100 / 55 / 20 | 100 / 58 / 25 |
| swarm | 100 / 10 / 0 | 100 / 3 / 0 | 100 / 23 / 5 | 100 / 58 / 35 | 100 / 53 / 23 |
| low | 100 / 0 / 0 | 100 / 13 / 5 | 100 / 15 / 0 | 100 / 55 / 15 | 100 / 53 / 15 |
| flare | 100 / 0 / 0 | 100 / 8 / 5 | 100 / 10 / 5 | 100 / 58 / 28 | 100 / 38 / 20 |

| Special | Idle / novice / average |
|---|---|
| derelict L2, L5, L8 | 0 / 0 / 0% (a rest stop: the question is what to carry off before the thief does) |
| carrier L3 | 100 / 20 / 5 |
| foundry L6 | 100 / 38 / 3 |
| server L9 | 100 / 15 / 0 |

ENTRY, alone, alive at the gate (40 boards):

| Ship | Idle | Novice | Average | Average, never flies | Expert |
|---|---|---|---|---|---|
| tug, `engine you` | 0% | 3% | 13% | 0% | 30% |
| tug, 6 files | 0 | 5 | 15 | 0 | 38 |
| liner, 7 files | 0 | 30 | 53 | 25 | 55 |
| carrier, 9 files | 0 | 65 | 100 | 95 | 100 |
| server, 11 files | 0 | 95 | 100 | 100 | 100 |

The step from level 5 to 7 is the steepest in the game: that is where the three-gun ARSENAL and the HYDRA come in. The director
(six deals per node) took 50 to 105 ms on average, with other work on the machine.

## Loot: the same 100 boards with the file, and with a plate in its place

| File | Alive with / without | Battles that end differently |
|---|---|---|
| link | 85 / 69% | 85% |
| rm | 80 / 69 | 86 |
| shield | 79 / 69 | 75 |
| clock | 78 / 69 | 79 |
| engine | 78 / 69 | 80 |
| forge | 77 / 69 | 69 |
| fan | 71 / 69 | 70 |
| undo | 69 / 69 | 2 |
| proxy | 68 / 69 | 17 |
| zip | 63 / 64 | 21 |
| rail | 63 / 69 | 76 |
| sleep | 63 / 69 | 84 |
| copy | 48 / 51 | 7 |

The noise is about 12 points, so only link is conclusive on its own. The bots hardly use undo, proxy, zip and copy, so nothing here says
they are worth a slot to a person. Rail and sleep did not help these bots.

## What changed since 2026-12-25

- A bomb planted in a white ship is lit (three beats). A borrowed arrow takes the whole volley. Flying past things scoops their top file.
- Budget `4 + 4.4 x level`, flat from level 8 (was `4 + 3 x level`): 85% of it at the start, about 35% more as a late ship from
  level 2 on, at beat 10 or when nobody armed is left. Level 1 fights have at most two white ships and one new kind of file. Never
  three of a hull.
- ENTRY: first burn at beat 8, then 3 beats apart, half a beat quicker each time down to 0.9. Rows of rubble fall past
  every 3 beats and stay for 1.8. A bubble does not stop a burn. No kit survives by waiting.
- The bar: 1% per 2.5 beats of any battle (was 6 per system plus late beats). Patches at 25, 45 and 65%, none at ENTRY. At 100% every
  system is overrun and the trace starts half burnt.
- A boss you free follows you with a machine or two its crew built in.
- The opener: the first gun shot comes at beat 8, and most first moves no longer show a skull.
