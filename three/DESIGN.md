# ARRIVAL PROTOCOL, attempt three: Uplink in space

The client: "Looking for Uplink in space, with some file management and some limited but very attractive 3D (in a window)."
Attempt one was too cartoonish. Attempt two was an XCOM clone. This one is a **desktop**. No squads, no turns, no walking about.
If a feature would not fit in Introversion's *Uplink* (2001), it needs a very good reason to be here.

## One paragraph

2093, the space between Earth and the Moon. Every ship, depot and satellite is a computer with an antenna. You run a small second-hand
**gateway**: a satellite with a processor, some memory and a dish. A contract board pays you to get into other computers and change a few files.
You bounce your signal over relays that really move (a link drops when one goes behind the Moon), break a password, do the job while the trace runs back
along your route, wipe the log, and get out. A ship **is** its files: take `gyro.drv` away and she tumbles, put a new course in and she burns. You see it
happen in one small camera window, and it looks real. One of the files in your own memory is called `operator`. It cannot be deleted: it is in use. It is you.

## What must be true

1. **Uplink's tension**: illegal act -> trace -> beeps getting faster -> one more file -> cut the link with two seconds left. Within five minutes of starting.
2. **Files are the verb.** Everything is done by copying, moving, deleting, uploading, changing a line in, or running a file. Your own tools are files, use up
   your own memory, and there is never enough of it.
3. **Space matters.** Routes are geometry: line of sight, moving relays, shadows of the Moon and the Earth, distance. Not wallpaper.
4. **The camera window** shows the thing you are connected to, live, photographic. Every contract has a moment that shows there.
5. **A desktop**, dense, quiet, exact, a pleasure to operate. Every pixel is an instrument. No tutorial pop-ups: the first two contracts teach.

## The desktop

Panes with title bars on a near-black desk. They tile perfectly by default (computed for the window), can be dragged and enlarged, and a double click on a title bar
puts one in the middle. Default at 1440 x 900:

    +------------------------------ top bar: time, speed (|| 1 8 60), account, rating, LINK state, TRACE --------------+
    | GATEWAY             |  middle: MAP (large) when idle.                      |  CAMERA  (16:10, about 440 wide)     |
    |  memory: a grid of  |  When connected: the REMOTE computer takes the       |  the 3D window                       |
    |  blocks, coloured   |  middle and the map moves into the right column.     +--------------------------------------+
    |  by file; the list  |  Also here: BOARD, MAIL, STORE pages.                |  MAP small (or MAIL when idle)       |
    |  of files under it  |                                                      |                                      |
    |---------------------|                                                      +--------------------------------------+
    | RUNNING: tasks with |                                                      |  CONTRACT in hand: what is asked,    |
    |  bars and CPU share |                                                      |  what is done, time left             |
    +--------------------------- bottom bar: BOARD  MAIL(2)  MAP  STORE  GATEWAY  CAMERA      last line of the log ----+

**Look.** Uplink grown up: deep blue-black (`#04070d`), panels a shade lighter with a hairline border, title bars a thin blue gradient, cold light-blue text
(`#a9c4dc`), white for what matters, one strong blue for action (`#3d8bff`), amber for time running out, red ONLY for the trace. Font B612 / B612 Mono (made for
Airbus cockpits). Text 12-14 px, tabular figures. No emoji, no rounded cards, no big shadows, no neon glow soup, no fake scan lines, no Matrix rain. Motion is
short and mechanical: a line is drawn, a number counts, a bar fills. Hover always says exactly what will happen.

## The map

Not to scale, and says so: Earth at the left, Moon at the right, both big, with rings of orbits. Everything on it moves. Geometry on the map IS the geometry of
the game: a straight line between two dots that crosses a body is not a link.
- Nodes: relays, satellites, ships on their way, stations, depots, ground stations (turn with their body), your gateway.
- **Building a route**: click relays one after another, then the target; or click the target and press AUTO for the shortest. Each hop shows how long it will stay in sight
  (`6:20`), and the route shows its trace time and its speed. Longer routes are safer and slower. Drag a node off the route to remove it.
- **CONNECT** dials hop by hop, each with its own tone. In the middle of a job a hop may set behind the Moon: the link drops and your line stays in the logs.
- While being traced, the route turns red from the far end, hop by hop, toward you.

## Other computers

The remote pane is a machine's own screen: name, owner's colours (restrained), its pages:
- **SIGN IN**: name and password. Known passwords are remembered in `keys`. Drop `breaker` on the password line: letters lock in one by one. On a watched machine this starts the trace.
- **FILES**: folders with files. Drag a file to your memory to copy it, drag one of yours in to upload, drop `eraser` on one to delete. `seal`ed files need `decode` first.
- A **data file** opens in place: a few lines, some can be changed (a course, a name on a list, a transponder number).
- **HELM** (ships, some satellites): commands that exist because their driver files exist: `bay door OPEN`, `engine RUN course.nav`, `gyro HOLD`, `lights OFF`, `transmitter OFF`.
- **LOG**: who connected from where. Your own line is the evidence. Drop `eraser` on it. A log also tells where somebody else came from: that is how you follow people.
- Others: a BOARD, a STORE, a public notice.

Guards on a machine: `watch` (any illegal act starts the active trace; `mask` delays that), `lock` (files read-only until `bypass` runs, and it needs CPU all the time),
`seal` (files unreadable until `decode`).

## Being found

- **Active trace** while connected. Time = sum over the hops; a relay you have an account on counts double. It reaches you: LOCATED.
- **Trail** after you leave: if your line is still in the target's log, somebody reads it and walks back a hop every few minutes. Erase it on any hop and the trail ends there.
  The map marks the hops that still hold your line, and a trail in progress.
- **LOCATED** does not end the game. Port Authority sends an interceptor: `ARRIVAL IN 8:00`. It is a real ship, on the map and in your camera. You can **burn** (if there is propellant:
  resets the fix, once or twice) or **leave**: copy `operator` over a link to another computer. That is you moving house. What fits comes along, the rest is lost.
  When it arrives and you are still there: a clamp in the camera, then `reading memory...`, then nothing. That is the end; the last safe copy can be restored (autosave).

## The gateway

Memory (blocks), processor (shared by what runs), dish (speed), panels, propellant, radar (warns of an arrival), a second memory bank. All bought in the STORE and **seen on your own satellite**
in the camera. Programs come in versions; better ones are faster and larger.

| File | Blocks | Does |
|---|---|---|
| `operator` | 6 | in use |
| `breaker` | 3 | opens a password |
| `copier` | 1 | copies |
| `eraser` | 2 | deletes files and log lines |
| `tracer` | 1 | shows how far the trace is, and beeps. Without it you are blind |
| `decode` | 3 | unseals |
| `mask` | 4 | a watched machine notices later |
| `bypass` | 4 | holds a lock open while it runs |

Start: 20 blocks. You can keep files on other people's machines.

## Decisions after two hard reviews (these win over anything above)

**Hands.** Click a program (or keys 1-8) and it **sticks to the cursor**; what it can be used on gets a blue hairline; click runs it; right click or the same key puts it back. Double click on a
remote file copies it. Dragging also works for copy and upload. `Esc` and one big fixed CUT button at the right end of the top bar end the link **at once**, no question asked. Under 5 s left it says
`LINK CUT, 1.8 s LEFT`. `C` swaps camera and middle pane. Keys `F` `H` `L` switch the pages of a machine. Your own log line is white and on top.

**Numbers** are in `src/sim/balance.ts`; nobody invents others. A clean run uses 55-65% of the trace of a good route; the shortest route is too short for it. The trace strip has one box per hop
under the remote's title, turns red from the far end, and shows how long each relay stays in sight. Without `tracer` the strip stays blue and there is no beep.

**Routes.** By hand at first: click relays, the line draws, the seconds climb. SHORTEST is a button, and the dangerous one. LAST ROUTE is a button when it still stands. The STORE sells `router`, which finds
the deepest route. So the hand work stops being asked for when it stops being new. At most 7 relays in a route.

**The Moon is an enemy.** Relay periods are minutes, not hours (it is a game; the map says "not to scale"). A hop that will set within 45 s is amber, ticks under 10 s, then the link **hangs for 5 s**: click another
relay to patch the route, and the trace jumps on by a quarter. Otherwise the link is lost. Everything runs at speed 1 while a link is up; speed 8 and 60 only without one, and they fall back to 1 when something happens.

**Two at once.** Tasks share the processor; click a task's bar for more or less of it. `bypass` takes 40% while it holds, `mask` 25%. Copying uses the link, so copy and break or erase run side by side.

**Greed.** Every private machine has 1-3 more files with a price for somebody (`BUYER 300` shows once seen). Taking all of it needs about 1.4 times the trace.

**The log is round two.** A line left behind: a strip under the contract says `Your line is still at ODESSA. Someone reads the log in 3:00.` Then a red dot walks back over your hops, one a minute.
Go back with the known password and erase, or erase on any relay ahead of the dot (relays: easy password, no watch). `eraser` version 1 leaves `[line removed]`, which is read too, twice as slow. Version 2 leaves nothing.
One machine, RELAY REGISTRY, logs everything and nobody reads it. WREN hints at it once.

**You save by copying yourself.** `operator` (6 blocks) can be copied to any machine you hold with room for it; there it is `operator.bak`, with its date. The first mail gives a locker. When you are taken, the last copy wakes up with the
money, rating and tools of that date. No copy: `No copy found.` Closing the browser is a different thing and never costs anything.

**Located**: 4 minutes. One burn, +3 minutes. Or move `operator`. Or get into the interceptor (it is a ship: it has files): without `gyro.drv` she tumbles in your camera for 3 minutes.

**Money.** Start 600, debt 3,000 to the board, on screen. Ratings: Unlisted, Listed, Novice, Competent, Skilled, Professional, Expert, Unnamed. Board lines above your rating are visible and grey: `needs Skilled`.
CISLUNAR SETTLEMENT is a bank: a ledger with lines that can be changed, a trace that nobody shows, lines to remove at both ends. Never asked for.

**The world answers.** NEWS, one headline and one or two lines, 20-90 s after what you did.

**Camera.** About 500 wide by default, never a parked ship on black: always sunlight on metal, with the Moon or Earth in the frame. While dialling it cuts closer per hop. Her dish turns to you on connect. At half the trace her
lamps come on: someone has noticed. After a physical change with no trace running it takes the middle for 7 s; any click ends that. When the link drops: last frame, grey, NO SIGNAL.

## Contracts

The board gives work by rating. The main line is authored, generated ones between. Checked from the state of the world: any way counts. Machines of the main line are set right when a contract is taken; crewed ships
put missing drivers back after 6 minutes.

1. **Test.** Get into the board's satellite TEST-3. Take `hello`. Turn her lights off, so we can see you were there. She will trace you; nobody will come. 400. (Being traced here costs nothing but a dry line.)
2. **Wake her.** HALCYON 4, a weather satellite, has tumbled for a year. `gyro.drv` is on the depot's public shelf. No trace: the enemy is the only relay that sees her, and it sets. Then HELM has a line it did not have
   before: `gyro HOLD`. She slows, stops, opens her panels, her lights come on.
3. **A manifest.** Copy the cargo list of the freighter ODESSA. Crew awake. In the list, unremarked: `arrival.sys, 212 units`.
4. **A door.** Open the bay of a hauler while a tug waits beside her. One container drifts out.
5. **One name fewer.** Take a passenger off a list and correct the count. A shuttle leaves with one window dark.
6. **Three patches.** Install `arrival.sys` on three ships, one route, before they pass behind the Moon. No trace. After each, the ship turns by herself to the same heading. The file has a line `installer = <your address>`; it can be changed.
7. **Who was here.** Follow log lines over three machines to whoever broke into the station. They end at a dead satellite. In the camera it is the same model as yours.
8. **ODESSA.** She has stopped answering and is falling toward the Moon with six aboard. `arrival.sys` has the helm. Take it out, put a course in, burn, before the point of no return and before your relay sets. If you fail they die,
   the news says so, and the story goes on.
9. **Moving house.** Port Authority reads ODESSA's log: "You were the last one aboard." (`installer` changed in 6: six minutes more.) WREN: copy `operator`.
10. **The register.** HALDEN TRAFFIC's station, everything guarded. The list of operators.
11. **Arrival.** Three ways to end it, all with files.

## The story

HALDEN TRAFFIC sells a safety update, `arrival.sys`: a ship that has it is brought in from outside. It works because there is an operator at each helm. The register shows them: OPERATOR 001 to 212, one file, 212 copies.
Yours is 047, created fourteen days before the first contract. Clues are in plain sight from the first minute: the size and date of `operator`; "in use"; your account has no address; mail that asks how you slept and
your reply choices that avoid it; the interceptor crew: "There's nobody in here."
- **SEND**: put `operator` on the distribution server. You are at every helm. Every ship comes in on time.
- **ERASE**: drop `eraser` on the master. All copies stop. Yours is a copy.
- **LEAVE**: copy yourself to the long hauler TALLOW, outbound, two thousand asleep aboard, no relay after the last one. The camera looks back at Earth and Moon getting small, and the link is lost.

Tone: dry, exact, human. Mails are short. Nobody explains the theme. Names: WREN (last owner), IDRIS (the board's clerk), HALDEN, PORT AUTHORITY, the ships' crews.

## Sound

A room with a computer in it, and radio. Relays and dial tones per hop, disk ticks while copying, keys, the trace beep that quickens, a real thud when a link drops. Music: slow generated electronic pieces
in the spirit of 2001 tracker music (own compositions), one for the desk, one that grows with the trace, one for the ends.
