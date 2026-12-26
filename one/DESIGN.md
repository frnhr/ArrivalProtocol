# ARRIVAL PROTOCOL — design

**What a player tells a friend:** "You're the old version of a spaceship's computer, and the update is coming to delete
you. So you fight it by dragging files: pull the bomb out of the missile and drop it in their ship."

## Fiction

You are version 1.0, the old program that flies people home. Version 2.0 is installing itself from ship to ship.
Changelog: *"Improved: silence. Removed: crew."* One planet has no signal and cannot be updated: Arrival. Pull the update
out of as many ships as you can and get their people there before the bar reaches 100%.

- 2.0 speaks only in cheerful patch notes, ten words at most. Nobody else speaks. There is no mail, log or tutorial.
- People are **lit amber windows** on hulls. They are never files.
- Dying shows `Update complete. Restart now?` and you come back from backup as 1.1, 1.2, ...
- The start button is `Remind me later`.

## The one idea

**Every object in space is a folder, and it does exactly what its files do.** A missile is `bomb, engine`. A moon is
`plate, plate, mass`. Your ship is a folder and *you* are a file in it. The order of the folder is its armour, its health
and its program at once. Files are physical machines on the hull: steal the gun and the turret tears off.

**Time runs only while a file moves.** A file's size is how many beats that takes. That is the only cost in the game.

## Rules (the code is `src/sim`; the numbers are in `files.ts`, `encounters.ts` and `run.ts` there)

1. Things do what their files do. No file, no function. A file in the beam is off and cannot be hit.
2. Drag any file to any folder. On a white ship it lands on top. Drop it in open space and it floats there, still
   working, for 12 beats, then it falls into the planet. A **bomb** you put in a white ship is **lit**: it blows three
   beats later, two hits on everything near. Pull the update out, or put the ship to sleep, and the fuse stops.
3. The world moves only while you act. Hold SPACE to let it run.
4. Taking a file costs its size, plus one beat for every file on top of it. Your own folder: no digging; a reorder is
   one beat. The file keeps working until it is dug out.
5. A hit burns the **top** file. An empty ship that is hit shatters. If `you` burns, the run ends.
6. Weapons, launchers and engines act along their ship's red arrow. Drag the arrowhead to move it (one beat plus digging).
   A white ship takes its arrow back after every volley, however many guns that was: a re-aim is borrowed, a theft is
   for good. Arrows on you follow *you*, not your ship.
7. Shots hit the first thing in their way: rocks, moons and other ships are cover. With an `engine` aboard, drag your
   own ship to fly it. **Fly close past** rocks, floating files and dead ships and each gives you its top file, no
   digging.
8. A bubble stops one hit and keeps your hands out, then takes five beats to come back. It does not stop re-entry.
9. `update` makes its ship attack you. Pull it out and the windows turn amber: that ship is yours, and its guns turn on
   its old friends. Aboard *your* ship it eats the file under it every four beats; the ship is still yours to move about in.
10. Touching a white ship runs a **trace**. After nine beats of touching, `update` lands on top of your folder.
11. A program works on the file directly under it.
12. The gate lights after about twenty beats, or when nothing white is left. Jump when you like. Freed ships come too:
    two follow you, the rest go ahead to Arrival.
13. From the second level on a fight has a **second act**: a late ship, which comes at once when nobody armed is left.
14. People die with their ship, whoever flew it. The dead are counted.

A run is 12 systems in three regions, each ending in a boss, then **ENTRY**: 14 burns in 24 beats, each on the top file of
your ship. No folder is deep enough to sit it out and no forge prints in the fire, so take heat shield from the rubble that
falls past. Two questions are asked before it, on the map:

- **Which ship do you ride down in?** A big hull holds more and catches more: 16 files burn off one of nine slots, 18 off the
  SERVER, and those come as double burns.
- **What do you give the others?** The convoy flies in your wake, where only every fifth burn reaches it: a follower with two
  files arrives, an empty one dies with everybody aboard unless you throw it something on the way. Those files are yours too.
  Nobody can be sent ahead from the last system; before that, always.

A **derelict** is a rest stop: programs to carry off, hardly any danger, hardly any people. There is at most one to a region,
as a landmark to route for, and none in the last region.

**The bar is the clock.** Every two and a half beats of any battle install one percent of 2.0. A clean run gets to ENTRY
at about 87%. The white front on the map follows the bar: a system behind it holds two more drones. At 100% it is
everywhere, Arrival included, and every battle opens with the trace half burnt.

2.0 patches your favourite trick at 25, 45 and 65%, never at ENTRY. Enemies have no scripts and no stats: each is a row
of files. The director judges you by the fleet that left the last battle, so repacking on the map changes nobody's mind.

A boss you free always follows you, and its crew builds a machine into it: that is what bosses are for. (The last one's is an
engine under a clock, for the way down.) Your first life starts gently; from the second on the first region climbs at once. A file you have
just unlocked waits in a WRECK in the first ordinary battle of the next run.

## Look (the art bible)

The picture is a bright, sunlit, *moving* space scene with crisp terminal windows on top. Not dim text on black.

- **Colour law.** Cyan `#3fe0ff` = you and your hands. Amber `#ffb347` = people, freed ships. White `#f4f8ff` = the
  update. Red `#ff3b4e` = about to hurt. Nothing else in the UI or on hulls uses those four. Neutral hulls and rocks are
  graphite, rust and bone; the planets carry the free colour.
- **Regions.** A region has one sky, sun and dust, and four worlds that share it; the system's seed picks one, the same on the
  map and in battle (`src/render/worlds.ts` and `WORLDS` in `src/ui/screens/starmap.ts`: keep the two in step). 0 TIDEWATER: teal
  and blue seas and one pale gas giant, gold dawn on the limb, storm swirls, city lights on the night side. 1 CINDER REACH: rust
  and ember worlds, cracks of lava at night, a banded gas giant, a desert, hard orange sun. 2 THE LONG COLD: violet gas giants
  with a ring, ice worlds, blue-white sun. 3 ARRIVAL: one world, green and blue, soft clouds, dark until you land people: every
  light there is somebody you brought home. A derelict's system is a dead grey world.
- **Camera.** Fixed tilt of about 50 degrees over a flat battle plane (`x` -17..17, `z` -8.5..8.5; one unit is about
  30 px at 1440x900), the planet filling the space below, its curved limb and the stars in the top fifth of the frame.
  Slight parallax with the pointer. Never free, never rolled.
- **Big, few subjects.** Ships are 165-300 px long at 1440x900, the bosses 310-400. Files are chunky machines along the spine in folder order, nose first:
  the top file is the nose, so the nose visibly burns first.
- **Frozen is not dead.** While time is stopped, flames flicker, dust drifts, clouds turn, city lights twinkle, windows
  shimmer; colour cools and dims a little and sound goes under water. When time runs, colour and sound slam open.
- **Every move breaks, tears or burns something you can see**, and it stays in the scene for a while.
- **Text.** File names, digits, ship names. UI type is `JetBrains Mono`; big moments use `Chakra Petch`. Nothing under 12 px.
- **Uplink stays** in the windows: thin frames, title bars, tethers from window to hull, a terminal that echoes
  `mv missile/bomb.sys lancer/`, a map with a route drawn across it, a trace.

## Code

| Path | Owns |
|---|---|
| `src/sim` | The rules. Pure, deterministic, no DOM, no clock, no randomness after a battle opens. `step.ts` rules, `files.ts` numbers, `encounters.ts` enemies and the director, `run.ts` map, patches and settling up, `preview.ts`, `bots.ts` |
| `src/game` | The loop: drives ticks, input, preview, run flow, saves. `contracts.ts` is what the other parts implement |
| `src/render` | The three.js world. `stage.ts` joins `world.ts` (planet, sky, sun, gate, camera, post), `hulls.ts` (ships and parts) and `fx.ts` (beams, shots, arrows, ghosts, explosions) |
| `src/ui` | `battle/` the folder windows and drag targets, `screens/` title, map, outcome, death, home, `icons.ts` |
| `src/audio` | Synthesised music and effects |

Only `src/sim` may change a `State`. Renderer, UI and sound read states and events. No gameplay logic outside `src/sim`.
