# Balance, 2026-12-26

Every number here comes from bots, not people. The bots see a random handful of the possible moves plus up to four places to
fly to, look 3 beats ahead (novice 2), judge with some noise, and sometimes miss a threat (`SKILLS` in `src/sim/bots.ts`).
**They heed the skull**: if the picture of a move ends in death they think again, up to six times, except that a novice overlooks
it 15% of the time and the average player 3%. Before, they let go of such moves, and the tables understated the game.
"Average" is a guess at an average player until somebody plays it.

Reproduce with `npx tsx tests/balance.ts runs|tricks|levels|without|entry|loot` (usage at the top of the file).

**How the numbers were picked.** The rules of ENTRY, the derelicts and the levels were tuned on seeds from 600000 to 830000. All
whole-run tables below were then measured once, on seeds from 900000. The single-battle tables use fixed boards, and those for ENTRY
were looked at while tuning. Runs use the files a new player has unlocked. "Again" is any life after the first: its first region
is up to one level harder.

## Whole runs

| Player | Runs | Won | Target | Systems | Moves per battle | Beats per battle |
|---|---|---|---|---|---|---|
| novice, first life | 300 | 0% | under 3% | 7.1 | 8.0 | 20 |
| novice, again | 300 | 1% | under 3% | 6.9 | 8.5 | 21 |
| average, first life | 400 | 12% | 10-20% | 9.6 | 6.9 | 19 |
| average, again | 400 | 10% | 10-20% | 9.1 | 7.1 | 19 |
| expert, again | 200 | 66% | 60-80% | 12.2 | 6.8 | 18 |

Sampling error (95%) is about 3 points on the average win rate and 7 on the expert's. **The average player is at the low end of the
target.** Blocks of 300 runs with these rules while tuning gave 10 and 11%.

Deaths per visit, lives after the first, bosses against the ordinary systems of the same region:

| Region | Novice boss / others | Average boss / others | Expert boss / others |
|---|---|---|---|
| 1, carrier | 8% / 1% | 1% / 0% | 0% / 0% |
| 2, foundry | 24% / 11% | 15% / 4% | 2% / 0% |
| 3, server | 55% / 52% | 29% / 27% | 5% / 5% |
| ENTRY | (5 arrivals) | 45% | 19% |

- **The first region still kills nobody but novices.** The steeper levels of a later life make it busier, not deadly.
- Lowering the enemy budget (4.4 to 4.0 per level) or dealing four boards instead of six did not help the average player: weaker
  enemies also carry less to steal, and ENTRY takes back what the fights gave. ENTRY is the lever.

## The way down

There are 14 burns in 24 beats. They take 14 files off a hull of up to eight slots, 16 off one of nine, 18 off the SERVER; two
reach the convoy (`burnsLeft` in `src/sim/step.ts`). Alone, alive at the gate (40 boards):

| Ship | Idle | Novice | Average | Average, never flies | Expert |
|---|---|---|---|---|---|
| tug, `engine you` | 0% | 10% | 58% | 0% | 93% |
| tug, 6 files | 0 | 25 | 83 | 78 | 83 |
| liner, 7 files | 0 | 50 | 100 | 100 | 100 |
| carrier, 9 files | 0 | 50 | 88 | 80 | 93 |
| server, 11 files | 0 | 48 | 88 | 90 | 98 |

A big hull is no longer a formality and a small one no longer hopeless; a NEEDLE (four slots) still is, 0 to 3% for everybody. With
a LINER (420 people) and a CARRIER (900) following, plates on each of them when it starts:

| Your ship | Plates each | Average: alive, people lost of 1,320 | Expert: alive, people lost |
|---|---|---|---|
| server, 11 files | 0 | 53%, 663 | 73%, 300 |
| | 1 | 48%, 366 | 78%, 261 |
| | 2 | 68%, 378 | 73%, 182 |
| | 4 | 83%, 0 | 100%, 0 |
| tug, 6 files | 0 | 75%, 1,126 | 100%, 597 |
| | 2 | 90%, 578 | 100%, 299 |
| | 4 | 95%, 11 | 100%, 0 |

So packing the convoy decides who comes home, and helping it on the way costs you. The bots of the whole runs do not pack for it
(they fill their own ship first), and still bring about half of those people down: winners lose 636 of 950 (average), 479 of 1,054 (expert).
Of 75 average arrivals 68 were in the SERVER, which always follows and is the roomiest.

The last boss's gift, an engine under a clock, against two plates for a ship without an engine (80 boards, average):
CARRIER 48 to 84% alive, TUG 34 to 70%.

## Derelicts

| Average player | Runs | Won | Systems |
|---|---|---|---|
| any road, first life | 400 | 12% | 9.6 |
| always to the derelict | 400 | 17% | 10.0 |

There were about three on the best road, and going there nearly doubled the wins (25 against 14%). It was the safety, not the loot:
two programs instead of three, falling five beats sooner, changed nothing, and taking them out of the last region closed the gap. What is
left is close to the noise and fair for a rest stop. A derelict gives about 2.5 files in 13 to 17 beats, and hardly any people.

## The bar

| | Average wins | Expert wins |
|---|---|---|
| bar on arriving at ENTRY | 92-93% | 86% |
| bar at the end | 98% | 95% |

A slow winner reaches 100% on the way down. That costs nothing, since what 100% changes is decided when a battle opens. The white
front catches a run that averages 26 beats a battle every time from column 3 on (`tests/run.test.ts`).

## Refusing one kind of move (average skill, first life)

| Player | Runs | Won | Systems |
|---|---|---|---|
| everything | 400 | 12% | 9.6 |
| never flies | 200 | 7% | 9.4 |
| never aims | 200 | 7% | 8.4 |
| never hops | 200 | 4% | 7.3 |
| never evicts | 200 | 1% | 6.7 |

The same boards one battle at a time, with an engine and a gun aboard, 200 per kind:

| Deaths | fight | swarm | low | flare |
|---|---|---|---|---|
| everything | 7% | 7% | 6% | 6% |
| never flies | 12% | 8% | 9% | 8% |
| never aims | 24% | 23% | 18% | 20% |
| never hops | 21% | 21% | 8% | 11% |

Flying is worth least in a single fight and most on the way down.

## Starts and beta (first life)

| Average player | Won | Systems | | Beta | Average won, systems | Expert won, systems |
|---|---|---|---|---|---|---|
| TUG | 12% | 9.6 | | 0 | 12%, 9.6 | 66%, 12.2 (again) |
| DART | 9% | 9.2 | | 1 | 6%, 7.7 | 48%, 11.8 |
| MULE | 9% | 9.0 | | 2 | 1%, 7.2 | 55%, 12.0 |
| AMBULANCE | 7% | 9.4 | | 3 | 1%, 6.5 | 32%, 10.4 |

150 runs per start and average beta, 60 per expert beta, so the starts are equal within the noise and the expert's beta column is good to
about 13 points.

## One battle: deaths, 40 boards per cell

A fixed kit per level, no freed ships following and no patches, so these do not match the run table. Idle does nothing at all.

| Kind | L1 idle / nov / avg | L3 | L5 | L7 | L9 |
|---|---|---|---|---|---|
| fight | 100 / 0 / 0% | 100 / 0 / 0 | 100 / 3 / 3 | 100 / 23 / 18 | 100 / 30 / 13 |
| swarm | 100 / 0 / 0 | 100 / 0 / 0 | 100 / 5 / 0 | 100 / 30 / 20 | 100 / 40 / 23 |
| low | 100 / 0 / 0 | 100 / 10 / 0 | 100 / 8 / 0 | 100 / 33 / 18 | 100 / 40 / 5 |
| flare | 100 / 0 / 0 | 100 / 0 / 3 | 100 / 3 / 0 | 100 / 35 / 23 | 100 / 18 / 8 |

| Special | Idle / novice / average |
|---|---|
| derelict L2, L5 | 0 / 0 / 0% |
| carrier L3 | 100 / 13 / 0 |
| foundry L6 | 100 / 0 / 3 |
| server L9 | 100 / 5 / 0 |

The step from level 5 to 7 is the steepest in the game: that is where the three-gun ARSENAL and the HYDRA come in.

## Loot: the same 100 boards with the file, and with a plate in its place

| File | Alive with / without | Battles that end differently |
|---|---|---|
| link | 96 / 82% | 93% |
| fan | 93 / 82 | 84 |
| shield | 92 / 82 | 90 |
| clock | 89 / 82 | 88 |
| rm | 87 / 82 | 90 |
| rail | 85 / 82 | 83 |
| forge | 84 / 82 | 78 |
| engine | 83 / 82 | 87 |
| proxy | 83 / 82 | 19 |
| undo | 82 / 82 | 5 |
| zip | 80 / 80 | 16 |
| sleep | 78 / 82 | 86 |
| copy | 72 / 73 | 12 |

The noise is about 10 points, so only link, fan and perhaps shield are conclusive on their own. The bots hardly use undo, proxy, zip and copy, so
nothing here says they are worth a slot to a person.

## What changed on 2026-12-26

- ENTRY: the fastest beat is 1 (was 0.9), so 14 burns instead of 15. Hulls of nine and eleven slots lose two files on every seventh and every third burn.
  The convoy is reached by every fifth burn only (was every one: every follower died, whatever you did), and nobody can be sent
  ahead from the last system. A forge stops when the fire starts: SERVER, clock and forge used to survive on SPACE alone. No
  rubble falls behind your folder or your convoy.
- The SERVER's gift is clock and engine (was shield and rail, which do nothing on the way down).
- One derelict to a region at most, none in the last. An armed TWIN comes to them from level 5 on (was 7).
- The ordinary systems of the last region are levels 6, 7, 7 (were 7, 8, 8), to make up for the rest stops that are gone from it.
- With an update aboard your own ship, `you` lands where you put it; it used to land on top, or die under the ship's own bubble.
