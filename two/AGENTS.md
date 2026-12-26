# Working on attempt two

| Folder | What is in it |
|---|---|
| `src/sim` | The rules: pure and deterministic. `apply(state, action)` returns a new State and the events. The only code that changes a State |
| `src/story` | Decks, set-ups, campaign, saves, every word that is said |
| `src/app` | `game.ts` the flow, `mission.ts` one ship, `types.ts` the contract between all parts |
| `src/view` | The 3D deck: camera, playback of events, action cameras, floor marks |
| `src/interior`, `src/gfx` | The kit the decks are built from, light, and the post chain |
| `src/suit` | The rigged NASA Z-2 suit, its looks and clips |
| `src/space` | Moon, Earth, stars, ships, and the shots outside |
| `src/ui` | `deck` windows during a mission, `screens` everything else, `radio.ts` voices |
| `src/audio` | Synthesised sound and a few NASA recordings |
| `tools/*` | Blender and Python scripts that make `public/assets`; each has its own README |

- The desk may only show what it knows: use `state.visible`, `knownUnits`, `knownFolder`, `sounds`. An unseen walk (`seen: false`) and the
  name in a `hear` event must never reach the screen.
- A State is never changed in place: forecasts are cached by its identity.
- All text is in `src/story`. Numbers come from `state.rules`.

## Checking

- `npm run typecheck`, `npm run test:two`.
- `npx tsx two/tests/bots.ts [games] [ship]`: win rates.
- `npx tsx two/dev/autoplay.mts <port> [ship 0-3] [how many] [seed]`: a bot plays the real app to the end of a ship.
- `node two/dev/play.mjs <port> <script.js> <outdir>`: drive the real app and take pictures. `?nopaint` runs without drawing.
- `window.ap` holds the running game. Set `STILL=1` for a dev server that does not reload.
- `dev/*.html`: one bench per area.
