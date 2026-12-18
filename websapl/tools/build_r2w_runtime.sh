#!/bin/bash
# build_r2w_runtime.sh -- the runtime of retag2wasm (rt.h through experiments/sapl2c/wasm/r2w/rt_wasm.c,
# with emcc) to websapl/engine/r2w/rt.js + rt.wasm, for the notebooks and the page sapl2wasm.html.
# Also writes the stamp websapl/engine/r2w/BRON.txt (sha256 of the sources and the build flags);
# node websapl/tools/sync_from_repo.js --check reports it when the runtime no longer matches rt.h.
# From the repo root, with emsdk. Heap 8M cells.
set -e
cd "$(dirname "$0")/../.."
U=websapl/engine/r2w
HEAPCELLS=8000000
export STACKCELLS=16000000  # max own stack (starts at 256K cells and grows on demand)
bash experiments/sapl2c/wasm/r2w/bouw.sh "$U" "$HEAPCELLS" rt
{
  echo "# made by websapl/tools/build_r2w_runtime.sh; do not edit"
  echo "heapcells: $HEAPCELLS, stackcells: $STACKCELLS"
  node websapl/tools/sync_from_repo.js --r2w-stamp
} > "$U/BRON.txt"
echo "stamp: $U/BRON.txt"
