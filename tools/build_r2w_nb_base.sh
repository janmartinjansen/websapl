#!/bin/bash
# build_r2w_nb_base.sh -- bouwt de voorgecompileerde basismodule `nb_base` voor
# incrementele Wasm-notebooks (`?engine=r2w`):
#   websapl/engine/r2w/nb_base.{defs.txt,typedefs.txt,mk.wasm,mk.json,mt.wasm,mt.json,BRON.txt}
# Gebruikt alleen bestaande gereedschappen (driver.jmvm, saplcomp_module.jmvm,
# rtb.py en sapl2c.jmvm). Vanuit de repo-root.
set -e
cd "$(dirname "$0")/../.."

U=websapl/engine/r2w
SRC=experiments/sapl2c/wasm/r2w/nb_base.spp
D=experiments/sapl2c/wasm/r2w
T=$(mktemp -d /tmp/r2w_nb_base.XXXXXX)
trap 'rm -rf "$T"' EXIT

mkdir -p "$U"

# 1. Sapl+ -> Sapl
printf '%s\n%s\n\n' "$SRC" "$T/nb_base_pre.cfp" | ./runfast preprocess/driver.jmvm > /dev/null

# 2. defs + retag + typedefs via saplcomp_module
printf '%s\n%s\ndefs\n\n\n' "$T/nb_base_pre.cfp" "$U/nb_base.defs.txt" | ./runfast sapl_compiler/saplcomp_module.jmvm > /dev/null
printf '%s\n%s\nretag\n\n\n' "$T/nb_base_pre.cfp" "$T/nb_base.retag.txt" | ./runfast sapl_compiler/saplcomp_module.jmvm > /dev/null
grep '^::' "$T/nb_base.retag.txt" | grep -v '^::__Char\b' > "$U/nb_base.typedefs.txt"

# 3. .rtb -> .mk.wasm/.mk.json (CPS) en .mt.wasm/.mt.json (trampoline voor Safari)
python3 "$D/rtb.py" encode "$T/nb_base.retag.txt" "$T/nb_base.rtb"
printf '%s\n%s\n%s\n' "$T/nb_base.rtb" "$U/nb_base.mk.wasm" "$U/nb_base.mk.json" | ./runfast sapl_compiler/sapl2c.jmvm > /dev/null
printf '%s\n%s\n%s\n' "$T/nb_base.rtb" "$U/nb_base.mt.wasm" "$U/nb_base.mt.json" | ./runfast sapl_compiler/sapl2c.jmvm > /dev/null

# 4. Stempel voor sync_from_repo.js --check
{
  echo "# gemaakt door websapl/tools/build_r2w_nb_base.sh; niet met de hand bewerken"
  node websapl/tools/sync_from_repo.js --r2w-nb-base-stempel
} > "$U/nb_base.BRON.txt"

echo "nb_base gebouwd in $U (mk: $(wc -c < "$U/nb_base.mk.wasm" | tr -d ' ') B, mt: $(wc -c < "$U/nb_base.mt.wasm" | tr -d ' ') B)"
# The prebuilt library modules (engine/r2w/libs/) belong to one nb_base.
echo "nb_base changed: also run node websapl/tools/build_r2w_libs.js (prebuilt TOP libraries)"
