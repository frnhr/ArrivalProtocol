#!/bin/sh
# usage: build.sh <work dir with acg/ and ph/ downloads> <gltf-transform binary>
set -e; H=$(cd "$(dirname "$0")" && pwd); O=$H/../../public/assets/interior
python3 "$H/kit.py" "$1/kit.glb" "$1" | grep -v INFO
"$2" meshopt "$1/kit.glb" "$O/kit.glb" --level medium
[ "$3" = tex ] && python3 "$H/textures.py" "$1" "$O/tex" || true
