#!/bin/bash
# The layout rule of the Haskell lite front end, end to end: the source is
# written out again with explicit { ; } (layout_main.spp), and GHC runs the
# original and the written-out version. Equal output = the blocks are right
# (a wrong block gives a parse or type error, or something else).
#   bash haskell_lite/test_layout.sh [files...]   (from the repo root)
cd "$(dirname "$0")/.."
H=haskell_lite
for s in lexer layout show_tokens layout_main; do [ "$H/layout_main.jmvm" -nt "$H/$s.spp" ] || { ./compile-spp $H/layout_main.spp >/dev/null || exit 1; break; }; done
T=$PWD/haskell_lite/build/layout; mkdir -p $T
if [ $# -eq 0 ]; then set -- haskell_lite/tests/ok/m0/*.hs haskell_lite/tests/ok/m1/*.hs haskell_lite/tests/ok/compare/*.hs haskell_lite/tests/ok/benchmarks/*.hs haskell_lite/tests/ok/stage2/*.hs; fi
ok=0; bad=0
for f in "$@"; do
  mod=$(grep -m1 -o "^module [A-Z][A-Za-z0-9_.]*" "$f" | awk '{print $2}'); [ -z "$mod" ] && mod=Main
  b=$(basename "${f%.hs}")
  echo "$f" | ./runfast $H/layout_main.jmvm 2>&1 | sed -n '/^execution started/,/res:/p' | sed '1d' | sed 's/res: .*//' > $T/$b.hs
  # compare only the output (a GHC warning has another position in the
  # written-out version); a parse or type error gives no output and so
  # stands out
  a1=$(cd "$(dirname "$f")" && perl -e 'alarm 60; exec @ARGV' runghc --ghc-arg=-main-is --ghc-arg=$mod "$(basename "$f")" 2>/dev/null)
  a2=$(cd $T && perl -e 'alarm 60; exec @ARGV' runghc --ghc-arg=-main-is --ghc-arg=$mod --ghc-arg=-i$OLDPWD/$(dirname "$f") $b.hs 2>$T/$b.err)
  if [ "$a1" = "$a2" ] && [ -n "$a1" ]; then ok=$((ok+1)); else bad=$((bad+1)); echo "DIFF $f: $(grep -v warning $T/$b.err | head -3 | tr '\n' ' ' | cut -c1-200)"; fi
done
echo "$ok equal, $bad different"
