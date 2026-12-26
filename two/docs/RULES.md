# The rules, where DESIGN.md leaves a choice

The code is in `src/sim`. Everything is pure and decided by the seed; the same action on the same state always gives the same result.

**Distance** is the straight line, rounded: `round(hypot(dx, dy))`. Next to = 1, diagonals included. Lines and lamps go through a corner if
one of its two sides is free. Walking diagonally needs both sides free, and no door is passed diagonally.

**Walking.** Costs are for each tile; `dark` is judged on the tile where the walk begins, for both sides. Standing and living units are in
the way, bodies are not. The desk may walk onto any tile of the plan: a hidden suit in the way is met, and seen, one tile before.
A walk stops for a standing suit or a survivor coming into sight, not for a body. What is left of it (`unit.free`) can be walked in
pieces, for nothing, until that person does something else or the turn ends. During a burn a step aft costs half and a step forward double.

**Doors** open for a walker, for nothing, and for anyone within 1 tile of them on either side. They close at the end of the round when
no living or standing unit is within 1 tile. A `lock` put into a room shuts its doors at once.

**Rooms** are read and reached from inside, from within 1 tile of one of their doors (even if closed or locked), or from anywhere if there
is an `eye`, no `guest`, and one of ours has seen the room before. A `guest` in a room is taken from inside or from its door only.
The `eye` of a held room shows whoever is in it to every standing suit aboard.

**Files.** The cage never opens again during a mission. A file moved inside its own folder may go to any place in it (one action); anywhere
else it lands on top. What a suit takes and cannot hold falls to its room, even into a full one: only shots destroy files.

**Lock in a suit.** The joints seal at once: that suit does nothing more. At the start of its next turn it throws the lock to the floor and
that turn is gone. A suit that threw one last turn cannot be given another this turn (`unit.threw`): a lock buys every other turn. The lock is then a file of that room, so the room is sealed. A person who boards with a `lock` loses the first turn.

**Venting** costs one action of the next turn, once, however often it happens. `air` put into a room works from the second round's end.

**Breath.** Someone without air at the end of a round has 3 full turns left, then dies at the end of the third.

**Taken.** A person signed in has 3 full turns after the one in which it happened. Until then they only walk to the airlock and take
nothing. Pulled out in time they are ours again and act from the next turn. Dead, they are an ordinary standing suit. A shot that burns
the guest of someone alive kills them. A person who dies of anything else is a body and can be signed in.

**Survivors** join when any of ours, or our camera, sees them, with their lamp off, and act from the next turn.

**Taking.** A file is taken only with the first action of their turn, so by a suit that began it next to someone: one file a turn each. An
empty folder is signed with either action.

**A shot** burns the top file and ends the shooter's turn. Every suit in connected air that hears it moves one action at once, on our turn: it
comes (or copies guest into a body beside it), but never takes or signs in a person. Shots from `hold` do not call them: it is their turn.

**Their turn.** Suits on the desk's screen act first, nearest to a living person first; then the rest in the same way. That is what makes
the forecast a promise. Each does both actions before the next one begins. Among people equally near by foot, the one straight in front.
It notices people whenever our side does something, and keeps in mind where it last saw them (`goal`); a shot it heard replaces that.
At the place, or when no way leads there, it forgets. A body gets up only if it is not wrecked, has a free slot and nobody stands on it:
standing on a body, or filling its folder, keeps it down. A new guest lands on top. A held room signs in one body a round.

**Roll call** at the end of turns 3, 6, 9: the next on the manifest who stands, is unaware and was not called. They line up from the hatch.

**Hold** needs a round, spends it only when it fires, and ends with the turn. The forecast leaves it out: it can only make things better.

**Lost suits.** `could` always contains the true tile. It grows by the furthest two walks, ignores the dark (so it may be too wide), loses
every tile the desk sees, and is cut to one room when the suit is heard. Hearing needs one of ours in the same connected air.

**The end.** `ride` is possible `rules.dockTurns` turns after `dock` (4 on every ship; `rideIn` says how many are left);
the clock running out docks her in any case. Whoever is still signed in when she docks
or burns is dead, and their guest is aboard. After `burn` a guest in the airlock comes along too. The cage comes home unless the ship is
lost. With nobody of ours left to act the mission ends at once, with the order that was given, or as lost.

**Forecast.** Threats of suits in sight only, run by the code of their turn. With an action: as if it were done first, without showing what
it would uncover. For a shot it shows the hit (`ifHit`). `left` is what is left after the suits in sight; an unseen one can take more.
