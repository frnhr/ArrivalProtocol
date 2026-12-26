# Arrival Protocol, attempt two

A silent ship is falling onto the Moon. You put three named people aboard in the dark and keep them alive from your desk by
moving files. Her crew is dead and still walking, and everything your people need to survive is running inside those suits.

Turn-based, in a browser, with the mouse. Four ships, about an hour.

```
npm install
npm run dev        # http://localhost:5174/
```

## Playing

Every room and every suit is a folder and does what its files do. Each of your people has two actions a turn: walk, move one
file, shoot, or hold. Files always work but you must be close. Shots reach further but can miss, and they destroy what you came for.
The top file in a folder is taken first.

| Input | Does |
|---|---|
| Click a person, Tab | Select |
| Click a tile | Walk |
| Drag a file, or click it and then a folder | Move it |
| Click a standing suit | Aim; again: fire |
| Click a door | Look through it, for nothing |
| L | Helmet lamp, before that person's first action |
| Space | End the turn |
| Q, E, wheel, drag on the floor | Turn, zoom and move the view |
| M | Manifest and helm |
| / | Type orders instead: `mv motor okafor` |
| Esc | Menu |

It is saved after every action. Sound matters: use headphones if you have them.

## More

`DESIGN.md` story and rules, `docs/RULES.md` edge cases, `docs/BALANCE.md` numbers, `AGENTS.md` code, `CREDITS/` sources of the NASA and
CC0 material.
