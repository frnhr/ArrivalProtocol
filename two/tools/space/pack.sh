#!/bin/sh
# pack.sh <raw dir> <out dir> <gltf-transform>   : meshopt-compress every craft
for f in "$1"/*.glb; do case $f in *.p.glb) continue;; esac; n=$(basename "$f" .glb); "$3" prune "$f" "$1/$n.p.glb" --keep-leaves true --keep-attributes true >/dev/null; "$3" meshopt "$1/$n.p.glb" "$2/$n.glb" --level high --quantize-position 14 --quantize-normal 8 --quantize-texcoord 16 2>&1 | grep -E '→|error'; done
