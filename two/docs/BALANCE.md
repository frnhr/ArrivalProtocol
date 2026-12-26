# Balance

How the four missions fare when bots play them (`tests/bots.ts`), on the numbers now in `src/sim` and `src/story/setups.ts`.
Won: the ship is not lost and at least two of the three who boarded are home.

| Ship | Turns | Sensible | Rush | Shooter | Lamps off |
|---|---|---|---|---|---|
| KESTREL | 10 | 97% (78) | 100% (17) | 100% (47) | not measured |
| ANNA MERRILL | 10 | 68% (87) | 17% (87) | 45% (87) | 55% (87) |
| TALLOW | 9 | 55% (44) | 6% (17) | 6 of 6 games | not measured |
| THRESHOLD | 12 | 58% (65) | 38% (65) | not measured | not measured |

Games in brackets. With 87 games a figure is good to about 5 points either way, with 44 to about 8, with 17 to about 12. Three batches of
the sensible bot on ANNA MERRILL gave 57, 81 and 64%, so do not tune on fewer than 60 games.

**Who they are.** Sensible: for each action, the best result one turn ahead by the desk's own forecast. Rush: to the helm, `dock`, wait.
Shooter: fires at anything at 35% or better, then plays as sensible. Lamps off: sensible without helmet lamps. None of them is a person: they
never plan two turns ahead, and never misread the screen.

**The sensible bot, a game.** Files taken: KESTREL 2.5, ANNA MERRILL 7.0, TALLOW about 9, THRESHOLD about 13. Not got back: 1, 3.5, 5, 4.6.
First standing suit seen on turn 1 or 2. Turns after the third with nobody seen, lost or heard: 0.4 or fewer. In about 3 of 10 choices
another action is within 10% of the best. A guest was known or unaccounted for at the helm in every game.

## Not where we want it

- Lamps off on ANNA MERRILL: 55%, wanted under 45%. The shooter is on the line there, and won all of the 6 games tried on TALLOW: look at that next.
- KESTREL is too easy for the bot (wanted 85 to 90%). At 9 turns it fell to 64-75% because the clock ran out, which is worse for a first ship.
  Rushing her wins too, but never with fewer than two guests let onto the station.
- Files taken on ships 2 to 4 are above the 2 to 5 we wanted. Without the warning turn it was 13 to 22.

## What was changed, and why

- `dock` takes 4 turns. Before, the rush won every game on ANNA MERRILL.
- A suit takes a file only with its first action: it walks up, and takes next turn. The forecast now shows trouble one turn before it costs
  anything. This halved the files taken.
- One round each, one file burned, 75% and 7 less a tile. A shot ends that person's turn, and whoever hears it comes at once.
- A lock holds the same suit only every other turn. It could hold one for ever.
- ANNA MERRILL: a fifth standing suit, two on the bridge, two without lamps but with `eye`, and only the airlock and the engine room lit.
- TALLOW: six standing, one body. THRESHOLD: six standing at least. Clocks from 14, 14 and 16 to 10, 9 and 12.

The bot was improved in the same work (it now clears locks out of its own way, works together on one suit and puts a guest into an empty room),
so old and new percentages cannot be compared directly.

    npx esbuild two/tests/bots.ts --bundle --platform=node --format=esm --outfile=/tmp/bots.mjs
    TIME=50 FROM=400 BOTS=sensible,shooter node /tmp/bots.mjs 60 anna-merrill

`RULES='{"dockTurns":5}'` and `CLOCK=-1` try other numbers; `FROM` picks other seeds.

## After the first pass (these numbers stand)

The table above was too hard for somebody who has never played, so the first watch was eased and the second kept hard: clocks 11, 12, 12, 13; one
standing suit fewer on ANNA MERRILL and two on TALLOW; THRESHOLD starts from four. Won, by three kinds of player:

| Ship | Sensible (reads the forecast) | Careful (never does) | Rush |
|---|---|---|---|
| KESTREL | 100% (42) | 65% (40) | 100%, never clean |
| ANNA MERRILL | 77% (13) | 23% (40) | 38% |
| TALLOW | 94% (16) | 10% (40) | 19% |
| THRESHOLD | 98% (42) | 33% (40) | 57%, never clean |
