Rebuild: download the files named in CREDITS/space.md to `<scratch>/dl`, then
`planets.py <scratch>/dl ../../public/assets/space`, `mats.py <scratch> ../../public/assets/space/mat`,
`BPYLIB=<bpy> ships.py <gateway.glb> <scratch>/raw hauler tanker longhaul tug station` (names optional subset), `pack.sh <scratch>/raw ../../public/assets/space <gltf-transform>`.
`shot.cjs` takes the test pictures from a dev server on port 5181.
`marks.py` paints the names (rows: ANNA MERRILL, THRESHOLD, KESTREL, TALLOW; the rectangles are in `ships.py`), alone or from `mats.py`. `small.py <pylib> ../../public/assets/space` makes the 1K Earth and the 2K Moon for the deck windows. `ships.py ... shuttle` builds the desk's boat.
`shots.cjs <outdir> 1280x720 "b=shot=burn&ship=kestrel@1,8.25,14"` takes pictures of the game's shots at given seconds through `dev/space-shots.html` (parameters are listed in `dev/space-shots.ts`; `set={"roll":20}` tries another composition without a rebuild).
`BPYLIB=<bpy> sats.py <scratch>/raw [gateway relay weather depot dish bay]` makes the satellites, depot, ground dish and cargo bay (moving parts are nodes of their own); then `pack.sh` as above. `pip download bpy` gives the bpy wheel. `earth_*_4k.webp` are the big Earth maps scaled to 4096. Look at everything in `dev/feed.html`.
