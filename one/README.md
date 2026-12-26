# Arrival Protocol

You are version 1.0 of a spaceship's computer. Version 2.0 is installing itself from ship to ship.
*Improved: silence. Removed: crew.* You clicked **Remind me later**.

A browser game about dragging files. Everything in space is a folder and does exactly what its files do: a missile is
`bomb, engine`, a moon is `plate, plate, mass`, and you are a file, too. So pull the bomb out of the missile and drop it in
their ship. Steal the gun. Move into a rock. Pull `update.2.0` out of a ship, its windows turn amber, and its people come
along. Time runs only while a file moves.

A run is twelve systems on the way to Arrival, the one planet with no signal, and takes about half an hour.

## Playing

```
npm install
npm run dev:one      # http://localhost:5173/
```

| Input | Does |
|---|---|
| Drag a file (or click, then click) | Moves it to another folder, or into open space |
| Drag a red arrowhead | Points that ship's weapons somewhere else |
| Drag your own ship | Flies it, with an `engine` aboard |
| Hold SPACE | Lets time run |
| Click the gate, J or Enter | Jumps, once the gate is lit |
| U or Ctrl+Z | Rewinds, with an `undo.exe` aboard |
| `/` | Types orders instead: `mv missile/bomb.sys lancer/`, `aim`, `fly`, `rm`, `sleep`, `jump`; TAB finishes a word |
| Esc or P, M | Pause, mute |

It needs WebGL2 and is made for a mouse and a laptop screen or larger.

## Working on it

```
npm run build        # type check and production bundle in dist/one/
npm test             # the rules, the run and random battles, without a browser
```

`DESIGN.md` has the fiction, the rules, the art bible and the code map. `docs/BALANCE.md` has what the bots found out about the
difficulty. `AGENTS.md` has how to test and look at things without a screen.

Everything you see and hear is made by code: there are no image, model or sound files.

## History

The first version of this game (SOULCACHE: orbital captures, a memory map and a file eater called HOLLOW) was replaced in
December 2026. Its last commit is `3bc92f8`. The mockup it all started from is `legacy/prototype.html`.
