#!/bin/bash
# build_r2w_nb_base.sh -- builds the prebuilt base module `nb_base` of
# incremental Wasm notebooks (`?engine=r2w`) with Toolchain v2:
#   websapl/engine/r2w/nb_base.{defs.txt,typedefs.txt,mk.wasm,mk.json,mt.wasm,mt.json,BRON.txt}
# The same steps as the worker's tools (tool_driver, tool_saplcomp_module,
# tool_sapl2c), with the v2 programs in toolchain/build/. From the repo root.
set -e
cd "$(dirname "$0")/../.."

U=websapl/engine/r2w
SRC=experiments/sapl2c/wasm/r2w/nb_base.spp
[ -x ./runfast-big ] || make -s runfast-big
bash toolchain/build.sh > /dev/null
T=$(mktemp -d /tmp/r2w_nb_base.XXXXXX)
trap 'rm -rf "$T"' EXIT

mkdir -p "$U"

# 1. Sapl+ -> Sapl (the v2 frontend, without typechecking)
./runfast-big -q toolchain/build/spp_frontend.jvb -- "$SRC" -o "$T/nb_base_pre.cfp" --mode=notypecheck

# 2. defs and retag (the v2 core compiler); the typedefs are the ADT lines of the retag
./runfast-big -q toolchain/build/core.jvb -- "$T/nb_base_pre.cfp" -o "$U/nb_base.defs.txt" --target=defs
./runfast-big -q toolchain/build/core.jvb -- "$T/nb_base_pre.cfp" -o "$T/nb_base.retag.txt" --target=retag
grep '^::' "$T/nb_base.retag.txt" | grep -v '^::__Char\b' > "$U/nb_base.typedefs.txt"

# 3. retag -> .mk.wasm/.mk.json (CPS) and .mt.wasm/.mt.json (trampoline, for Safari)
./runfast-big -q toolchain/build/codegen.jvb -- "$T/nb_base.retag.txt" -o "$U/nb_base.mk.wasm" --meta="$U/nb_base.mk.json" --mode=mt-mod
./runfast-big -q toolchain/build/codegen.jvb -- "$T/nb_base.retag.txt" -o "$U/nb_base.mt.wasm" --meta="$U/nb_base.mt.json" --mode=mt-mod-tr

# 4. Stamp for sync_from_repo.js --check
{
  echo "# made by websapl/tools/build_r2w_nb_base.sh; do not edit"
  node websapl/tools/sync_from_repo.js --r2w-nb-base-stempel
} > "$U/nb_base.BRON.txt"

echo "nb_base built in $U (mk: $(wc -c < "$U/nb_base.mk.wasm" | tr -d ' ') B, mt: $(wc -c < "$U/nb_base.mt.wasm" | tr -d ' ') B)"
# The prebuilt library modules (engine/r2w/libs/) belong to one nb_base.
echo "nb_base changed: also run node websapl/tools/build_r2w_libs.js (prebuilt TOP libraries)"
