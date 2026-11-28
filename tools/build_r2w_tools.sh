#!/bin/bash
# build_r2w_tools.sh -- compileert de 4 compiler-tools (driver, typecheck,
# saplcomp_module, sapl2c) zelf naar incrementele Wasm-modules (.mk/.mt):
#   websapl/engine/r2w/tool_{driver,typecheck,saplcomp_module,sapl2c}.{mk,mt}.{wasm,json}
# en schrijft de stempel websapl/engine/r2w/tools.BRON.txt. Vanuit de repo-root.
set -e
cd "$(dirname "$0")/../.."

U=websapl/engine/r2w
D=experiments/sapl2c/wasm/r2w
GEN=sapl_compiler/sapl2c.jmvm
[ -x ./runfast-big ] || make -s runfast-big
T=$(mktemp -d /tmp/r2w_tools.XXXXXX)
trap 'rm -rf "$T"' EXIT

mkdir -p "$U"

for t in driver typecheck saplcomp_module sapl2c; do
  SRC="$D/tools/tool_${t}.cfp"
  bash sapl_compiler/tools/resolve_imports.sh "$SRC" > "$T/tool_${t}.cfp"
  ./compile "$T/tool_${t}.cfp" --emit=retag --notypecheck > /dev/null 2>&1
  python3 "$D/rtb.py" encode "$T/tool_${t}.retag.txt" "$T/tool_${t}.rtb"
  printf '%s\n%s\n%s\n' "$T/tool_${t}.rtb" "$U/tool_${t}.mk.wasm" "$U/tool_${t}.mk.json" | ./runfast-big "$GEN" > /dev/null
  printf '%s\n%s\n%s\n' "$T/tool_${t}.rtb" "$U/tool_${t}.mt.wasm" "$U/tool_${t}.mt.json" | ./runfast-big "$GEN" > /dev/null
  if command -v wasm-validate >/dev/null 2>&1; then
    wasm-validate --enable-tail-call --enable-exceptions "$U/tool_${t}.mk.wasm"
    wasm-validate --enable-tail-call --enable-exceptions "$U/tool_${t}.mt.wasm"
  fi
  echo "tool_${t}: mk=$(wc -c < "$U/tool_${t}.mk.wasm" | tr -d ' ') B, mt=$(wc -c < "$U/tool_${t}.mt.wasm" | tr -d ' ') B"
done

{
  echo "# gemaakt door websapl/tools/build_r2w_tools.sh; niet met de hand bewerken"
  node websapl/tools/sync_from_repo.js --r2w-tools-stempel
} > "$U/tools.BRON.txt"
echo "stempel: $U/tools.BRON.txt"
echo "toets: node experiments/sapl2c/wasm/r2w/tools/gelijk_toets.js (gelijk aan de JMVM + fixpunt)"
