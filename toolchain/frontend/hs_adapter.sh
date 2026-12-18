#!/bin/bash
# Translate a Haskell-lite (.hs) file via legacy haskell_lite/hs2spp
# and merge it with filtered hprelude.spp into a single .spp file ready for
# toolchain/build/spp_frontend.jvb.
# Usage: bash toolchain/frontend/hs_adapter.sh <input.hs> <output.spp>
set -euo pipefail

if [ "$#" -lt 2 ]; then
    echo "Usage: $0 <input.hs> <output.spp>" >&2
    exit 1
fi

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"

HS_IN="$1"
SPP_OUT="$2"

H="haskell_lite"
GEN="$H/hs2spp.jvb"
[ -f "$GEN" ] || GEN="$H/hs2spp.jmvm"
if [ ! -f "$GEN" ]; then
    echo "hs_adapter: missing $H/hs2spp.jvb and $H/hs2spp.jmvm" >&2
    exit 1
fi

if [ ! -f "$H/hprelude_types.pack" ] || [ "$H/hprelude_types.hs" -nt "$H/hprelude_types.pack" ]; then
    bash "$H/prelude_pack.sh" >/dev/null
fi

TMP_RAW=$(mktemp /tmp/hs_adapter.XXXXXX)
trap 'rm -f "$TMP_RAW"' EXIT

# hs2spp prints the translated module body to stdout before "res: 0"
printf '%s\n' "$HS_IN" | perl -e "alarm 60; exec @ARGV" ./runfast "$GEN" > "$TMP_RAW" 2>&1 || true

if ! grep -Eq 'res: -?[0-9]+$' "$TMP_RAW"; then
    MSG=$(sed -n '/^execution started/,$p' "$TMP_RAW" | sed '1d' | sed 's/stop$//' | sed '/^Elapsed time/,$d' | tr '\n' ' ' | cut -c1-400)
    echo "hs_adapter: translation failed for $HS_IN: $MSG" >&2
    exit 2
fi

NAMES=$(grep -o '// hlite-names:.*' "$TMP_RAW" | sed 's|// hlite-names:||' || true)

{
    awk -v names="$NAMES" '
        BEGIN { n = split(names, a, " "); for (i = 1; i <= n; i++) drop[a[i]] = 1 }
        /^[a-z]/ { split($0, w, " "); skip = (w[1] in drop) }
        !skip { print }
    ' "$H/hprelude.spp"
    echo
    sed -n '/^execution started/,$p' "$TMP_RAW" | sed '1d' | sed -E 's/res: -?[0-9]+$//' | sed '/^stop$/,$d'
} > "$SPP_OUT"
