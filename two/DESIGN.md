# Arrival Protocol, attempt two

A silent ship is falling home. You put three named people aboard in the dark and keep them alive from your desk by moving
files. Her crew is dead and still walking, and everything your people need to survive is running inside those suits.

## Tone

Orbiter, X-COM: Terror from the Deep, XCOM: Enemy Unknown, Uplink. Photographic and restrained. Most of the frame is dark; what
you see is what a lamp, a room light or the Sun is hitting. No jokes, no neon, no outlines, no cheerful anything. The interface
states facts in short sentences and never guesses.

## Story

2093. THRESHOLD is a quarantine station in lunar orbit. Every ship returning from the outer system must pass a checklist, the
Arrival Protocol, before it may dock. Fourteen months ago ships began arriving silent, all with one new file aboard: `guest`. It
runs on anything with a processor. The crews died of ordinary things: a storm dose, a leak, a failed scrubber. Their suits kept
walking with them inside. The desk calls them STANDING.

`guest` is the only file that can copy itself. All other drivers are signed to run in one place at a time, so they are moved.

First twist, told by readouts of captured guests: `guest` is not alien and not hostile. It is the automatic Arrival Protocol, sent
out from Threshold. Item 3 reads "All crew on the manifest present at the airlock, standing." The crews died; the program still had
to pass the item. It takes your people because the manifest says six and it has four. It is making up the number.

Last twist: the final contact is Threshold itself, silent when the team comes home. They must reach the duty office (on the station
plan from the first minute: DUTY OFFICE. SEALED. NO FEED.). In the chair is a suit: `eye, light, guest`. The checklist requires a
duty officer on post (item 1), so the post was filled. It is you. The first button of the game was
`ITEM 1. DUTY OFFICER ON POST. [CONFIRM]`. You make the last drag yourself: take `guest` out of your own folder (the screen goes
black, the team and Earth are safe) or put `dock` in the station's helm (the station goes home to Earth with you in it).
Fair clues: nobody says your name; when someone asks how you are the line stays empty; you never see your desk.

## The one idea

Every room and every suit is a folder, and it does what its files do. No file, no function. The enemy uses the same verb on you.

| File | In a room | In a suit |
|---|---|---|
| `light` | lit | helmet lamp: lights 5 tiles around, and lights you |
| `air` | pressure: people breathe, sound travels | you can breathe in vacuum |
| `motor` | (nothing) | +3 tiles of walk each |
| `eye` | camera: the room stays visible and in reach after you left | sees suits in the dark up to 5 tiles |
| `lock` | its doors are sealed | the joints seal: loses its next turn throwing it to the floor (not two turns running) |
| `guest` | the room is held: its `eye` sees for them, and it signs in any body lying there | the suit is STANDING |

Orders `dock` and `burn` go only into the helm. Slots: 5 in a suit, 6 in a room. A file lands on TOP. The top is taken or shot
first, so what you carry is also your armour.

## Turn

Yours: three people with **two actions** each, in any order. Then theirs. One turn is 30 seconds; the clock counts turns to the point of
no return.

**Walk** (1 action): 2 tiles + 3 per `motor`, 8 directions, no cutting corners. If your tile is not lit and your lamp is off: half,
rounded up. Walking stops the moment someone new comes into sight, and the rest of that walk is refunded as a free step count shown on
the spot (it can be continued at no cost until another action is taken).
Doors open for whoever walks through; next to a door you may also open it for nothing and look. Doors nobody stands beside
close at the end of the round.

**Move one file** (1 action): from any folder this person can reach to any folder anyone on the team can reach. Always works.
Reach: a suit within 3 tiles with a clear line (it must be seen); a room from inside it or from beside one of its doors (a door panel
shows the folder behind it), or from anywhere if its `eye` is ours. From a room, a teammate, a survivor or a body: any file. From a
standing suit: only the top file, and **each person only once a turn**. `guest` only from an adjacent tile: somebody has to touch it.
`guest` goes into a room or into the cage (1 slot, always in reach). Our suits refuse it. Files are never deleted, only shot.

**Shoot** (1 round a mission, and it ends that person's turn): 75% at 1-2 tiles, 7 less per further tile, never under 25%. The target must be seen
and lit. A hit destroys the top file; if that is `guest`, the suit falls for good. In a room with air every standing suit within
connected air hears it and comes at once, one action, before anyone else moves.

**Hold** (1 action and 1 round, from the second ship): fires at the first standing suit that moves in sight, 15 points worse.

**Free**: lamp on or off, only before that person's first action of the turn.

Sight, one rule for both sides: something standing in light is seen along any clear line. In the dark only from 1 tile, or 5 with an
`eye`. Walls, closed doors and tall things block the line. Bodies and loose files in the dark are not seen.

Sound: crosses open space and unlocked doors between rooms that both have `air`. In air the desk hears which room each unseen
standing suit is in. In vacuum: nothing.

Air: no `air` in the suit and none in the room: 3 turns, then dead. Any `air` file stops the count. Pulling `air` from a room vents it:
everyone in it, both sides, loses 1 action of their next turn. Putting it in takes 2 turns to fill.

## The standing

No dice and no hidden numbers; what one can do is the list of its files. Two actions a turn, nearest to a living person first. Each
action is the first that applies: (1) a living person adjacent: take their top file, which goes on top of its own folder (full: it
falls to the room). Only with the first action: a suit that has just walked up takes next turn, so there is always one turn's warning. (2) It sees a living person, or a held room's `eye` does: walk to the nearest and stop adjacent. (3) A body
without `guest` is adjacent: copy `guest` into it (from the second ship). (4) It heard a shot or lost sight of someone: go there.
(5) Called: walk to the airlock and stand in line. Every third turn the next unaware one on the manifest is called. Otherwise it
stands still. A locked room stops them.

If it grabs someone whose folder is empty it copies `guest` into them: they stand up and walk for the airlock, alive for 3 more
turns. Pull `guest` out in time and they are yours again. Otherwise they are dead, and stay dead, under their own name.

When a standing suit is lost from sight, every tile it could have reached since is hatched; in air, sound narrows it to one room.

## The helm

One person at the helm, one action, cannot be changed.
- `dock`: she lines up for 4 turns, and the standing do not wait. Then RIDE IN ends it. Everything aboard comes home: people, files, and every `guest` not in the
  cage. **Each guest that docks walks onto the station**, and stands there in the last mission.
- `burn`: 5 turns to get everyone to the airlock, where the dead have been lining up. Aft is down: moving aft costs half, forward
  double, for both sides. Only who and what is in the airlock comes home.
- No order in time: the ship and everyone aboard is lost.
The manifest reads name by name ALIVE, DEAD, STANDING or UNACCOUNTED. Before the order the desk shows `GUEST ABOARD: 1 KNOWN.
UNACCOUNTED: 2. ROOMS NOT SEEN: 1.`

## Campaign

Six people, a store of files. Choose three, drag files into their suits (a suit starts with `light, motor, air`; plus one from the
store), board, come home or not. Survivors join. Dead stay on the list, struck out. A guest in the cage gives one line of the
Protocol and one of two permanent changes.
1. **KESTREL**, ice tug. 10 turns, 5 rooms, one route, crew 4: a body, two standing (4 and 5 files), one alive behind
   a lock. Files `light air motor lock guest`. Fixed the first time.
2. **ANNA MERRILL**, ore carrier. 10 turns, 8 rooms, two routes, crew 7: a body, five standing (two lampless, with `eye`; two on the bridge), one alive. Windows with moving sun,
   `eye`, hold, signing in of bodies.
3. **TALLOW**, hospital tender. 9 turns, 8 rooms, crew 10: three alive in a sealed ward, one body on the way, six standing.
   Almost no air. Her helm holds the original checklist with Threshold's signature.
4. **THRESHOLD**. 12 turns. The duty office is the helm. Six standing or more. Guests that docked and people you lost stand here under their names.
Then ANOTHER WATCH: ships 1 to 3 on new seeds, one more standing, one turn less.

The desk always shows the result of doing nothing: who will be reached and which file goes. Hovering an action shows the change.

## What good looks like

A sensible player wins ship 1 about 85% of the time and loses at least one file; ship 2 about 65%; ship 3 about 50%; Threshold about 55%. Shooting
everything and hiding with lamps off both lose more than half of ship 2. At the helm at least half of the runs still have a guest
known or unaccounted for. What the bots say about it now, and where it falls short: docs/BALANCE.md.
