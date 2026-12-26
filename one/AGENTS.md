# AGENTS.md: Arrival Protocol

For coding agents. Read `DESIGN.md` first: the fiction, the rules, the art bible and which folder owns what.

## Stack

Vite, strict TypeScript, three.js, no framework. Fonts come from `@fontsource`; models, textures, music and effects are made
in code. Render deploys `main` (`render.yaml`).

## Commands

- `npm run dev:one`: port 5173. `?debug` puts the live game on `window.__ap` (`battle`, `run`, `meta`, `stage`); `?nopaint` runs
  everything but the drawing.
- `npm run build`: type check and bundle.
- `npm test`: rules, runs and random battles (`one/tests/*.test.ts`), about a minute.
- `npx tsx one/tests/balance.ts runs|levels|tricks|without|entry|loot`: the bots behind `docs/BALANCE.md`. Run it after changing a number in
  `src/sim/files.ts`, `encounters.ts` or `run.ts`.

## Seeing it without a screen

- `dev/drive.mjs` plays the real game with a real mouse in headless Chromium: `launch()`, `drag()`, `shot()`, and `bot()`, which
  lets one of the bots finish the battle on screen. Containers draw WebGL in software, so it runs with `?nopaint` and paints only
  for pictures. Frame rates measured there mean nothing.
- `dev/*.html` show one part each: `world`, `hulls`, `fx`, `battle-ui`, `screens`, `audio`. `node dev/shot.mjs <url> <out.png>`
  photographs them; `node dev/audio.check.mjs <url of dev/audio.html> <out dir>` measures the sound (needs ffmpeg).
- All three scripts need `npm run dev:one` running, and load Playwright from `/opt`, where the cloud container has it. It is not a
  dependency of the project: elsewhere install it and change the `createRequire('/opt/')` line.

## Rules of the house

- Only `src/sim` changes a battle's `State`. It is deterministic: no DOM, no clock, no randomness once a battle is open. The
  preview, the replay, the bots and the tests all rest on that.
- Renderer, UI and sound read states and events, and implement `src/game/contracts.ts`.
- The four law colours (cyan you, amber people, white the update, red danger) mean something. Never use them as decoration.
- Teach by showing. No tutorial text, no mail, no lore dumps; 2.0 gets at most ten words at a time.
- Tuning numbers carry a comment that says why. Files, hulls and rules: `src/sim/files.ts`. Enemies, gate times and the way
  down: `encounters.ts`. Levels, the bar and patches: `run.ts`.
- Fail loudly on states that should not happen. Comments explain why, not what.

Tasks live in `.claude/TASKS.md`; its header explains the icons.
