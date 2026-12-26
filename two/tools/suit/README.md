# Rebuilding the figures

`A2` (default: the session scratchpad) holds downloads and intermediates; needs `bpy`, `numpy`, `pillow`, `scipy`.
Inputs: `$A2/nasa/z2.d.glb` (Draco decoded with `gltf-transform copy`), `$A2/suit/dl_pistol/` (Poly Haven glTF, 1k).

1. `extract.py` model to arrays, source images
2. `suit_geo.py` parts, triangle budget, skeleton, skin weights (`geo.npz`, `bones.json`)
3. `suit_maps.py` texture set (delete `ras.npz` and `ao.npy` if step 2 changed the mesh)
4. `suit_glb.py` solves the clips in `clips.py` with `rig.py` and writes `suit.glb` (5 s: edit a key, run, look)
5. `cutter.py`, `robot.py`, `pistol.py`; `robot.py --anim` keeps the bake and redoes motion only
6. `node shot.mjs out.png "view=strip&clip=walk,run"` with Vite on port 5182 (views in `two/dev/suit.ts`)
