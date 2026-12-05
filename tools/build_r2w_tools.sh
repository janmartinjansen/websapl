#!/bin/bash
# build_r2w_tools.sh -- builds the 4 compiler tools of incremental Wasm
# (`?engine=r2w`) with Toolchain v2, as incremental Wasm modules themselves:
#   websapl/engine/r2w/tool_{driver,typecheck,saplcomp_module,sapl2c}.{mk,mt}.{wasm,json}
# and writes the stamp websapl/engine/r2w/tools.BRON.txt. From the repo root.
#
# The tools (experiments/sapl2c/wasm/r2w/tools/tool_*.spp) wrap the v2
# frontend (driver: preprocess; typecheck), the v2 core compiler
# (saplcomp_module: defs + retag of a module) and the v2 Wasm generator
# (sapl2c). Each is compiled with `toolchain/saplc --target=rtb` and generated
# with toolchain/build/codegen.jvb: mode mt-mod for .mk.wasm (CPS), mt-mod-tr
# for .mt.wasm (trampoline, for Safari); the legacy suffixes are kept.
set -e
cd "$(dirname "$0")/../.."

U=websapl/engine/r2w
D=experiments/sapl2c/wasm/r2w
[ -x ./runfast-big ] || make -s runfast-big
bash toolchain/build.sh > /dev/null
T=$(mktemp -d /tmp/r2w_tools.XXXXXX)
trap 'rm -rf "$T"' EXIT

mkdir -p "$U"

for t in driver typecheck saplcomp_module sapl2c; do
  ./toolchain/saplc "$D/tools/tool_${t}.spp" --target=rtb -o "$T/tool_${t}.rtb" > /dev/null
  ./runfast-big -q toolchain/build/codegen.jvb -- "$T/tool_${t}.rtb" -o "$U/tool_${t}.mk.wasm" --meta="$U/tool_${t}.mk.json" --mode=mt-mod
  ./runfast-big -q toolchain/build/codegen.jvb -- "$T/tool_${t}.rtb" -o "$U/tool_${t}.mt.wasm" --meta="$U/tool_${t}.mt.json" --mode=mt-mod-tr
  if command -v wasm-validate >/dev/null 2>&1; then
    wasm-validate --enable-tail-call --enable-exceptions "$U/tool_${t}.mk.wasm"
    wasm-validate --enable-tail-call --enable-exceptions "$U/tool_${t}.mt.wasm"
  fi
  echo "tool_${t}: mk=$(wc -c < "$U/tool_${t}.mk.wasm" | tr -d ' ') B, mt=$(wc -c < "$U/tool_${t}.mt.wasm" | tr -d ' ') B"
done

{
  echo "# made by websapl/tools/build_r2w_tools.sh; do not edit"
  node websapl/tools/sync_from_repo.js --r2w-tools-stempel
} > "$U/tools.BRON.txt"
echo "stamp: $U/tools.BRON.txt"
echo "test: node experiments/sapl2c/wasm/r2w/tools/gelijk_toets.js (equal to the v2 programs + fixpoint)"
