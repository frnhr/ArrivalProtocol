# Rebuilding the figures

`A2` (default: the session scratchpad) holds downloads and intermediates; needs `bpy`, `numpy`, `pillow`, `scipy`.
Inputs: `$A2/nasa/z2.d.glb` (Draco decoded with `gltf-transform copy`), `$A2/suit/dl_pistol/` (Poly Haven glTF, 1k).

1. `extract.py` model to arrays, source images
2. `suit_geo.py` parts, triangle budget, skeleton, skin weights (`geo.npz`, `bones.json`)
3. `extras.py` neck bellows, rigger's load, broken lamp mount, the head inside, shadow proxy (`extras.npz`, 3 s)
4. `suit_maps.py` texture set (70 s; delete `ras.npz` and `ao.npy` if step 2 changed the mesh). Blue of the mask: 0 = not cloth, .5 to 1 = cloth, rising towards seams and joints, where frost starts
5. `tiles.py` the tiling noise sheet; its alpha is the order in which hoar frost covers the ground
6. `suit_glb.py` solves the clips in `clips.py` with `rig.py` and writes `suit.glb` (12 s: edit a key, run, look)
7. `cutter.py`, `pistol.py`. `robot.py` is kept, its files are no longer shipped
8. `node shot.mjs out.png "view=strip&variant=crew&clip=take,stand_up"` with Vite on port 5182 (views in `two/dev/suit.ts`: looks, small, duo, turn, visor, strip, slide);
   `node shot.mjs out.png "key=1&lx=0&lz=.42&exp=1.05&fov=27&ly=1.32&off=-.12&yaw=66" 1600 900` is the key picture (`two/dev/suit-key.ts`, in the real interior kit)

Clips of the dead go through `level()`: the helmet stays level with the horizon whatever carries it.
