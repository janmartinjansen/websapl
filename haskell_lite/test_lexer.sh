#!/bin/bash
# The lexer of the Haskell lite front end against MicroHs' own lexer (the
# oracle), token by token, on a set of .hs files.
#   bash haskell_lite/test_lexer.sh [files...]   (from the repo root)
# Without arguments: m0, m1, compare, benchmarks, stage2.
cd "$(dirname "$0")/.."
H=haskell_lite
[ "$H/tokens.jmvm" -nt "$H/lexer.spp" ] && [ "$H/tokens.jmvm" -nt "$H/show_tokens.spp" ] || ./compile-spp $H/tokens.spp >/dev/null || exit 1
T=haskell_lite/build; mkdir -p $T
if [ $# -eq 0 ]; then set -- haskell_lite/tests/ok/m0/*.hs haskell_lite/tests/ok/m1/*.hs haskell_lite/tests/ok/compare/*.hs haskell_lite/tests/ok/benchmarks/*.hs haskell_lite/tests/ok/stage2/*.hs; fi
ok=0; bad=0
for f in "$@"; do
  # pragmas ({-# ... #-}) are comments in Haskell lite
  bash $H/oracle/tokens.sh "$f" 2>&1 | grep -v "^? {-#" > $T/oracle.txt
  echo "$f" | ./runfast $H/tokens.jmvm 2>&1 | sed -n '/^execution started/,/^res:/p' | sed '1d;$d' > $T/hlite.txt
  known=""
  case "$f" in
    # MicroHs does not count the lines inside a string gap; we do (the real line)
    */src/MicroHs/Main.hs|*/src/MicroHs/Interactive.hs) known="lines after a string gap" ;;
    # a literal of 2^63 does not fit in 62 bits (Haskell lite: Int is 62 bits)
    */lib/Data/Double.hs) known="literal 0x8000000000000000 (62 bits)" ;;
  esac
  if cmp -s $T/oracle.txt $T/hlite.txt; then ok=$((ok+1))
  elif [ -n "$known" ]; then ok=$((ok+1)); echo "known $f: $known"
  else bad=$((bad+1)); echo "DIFF $f: $(diff $T/oracle.txt $T/hlite.txt | head -3 | tr '\n' ' ' | cut -c1-160)"; fi
done
echo "$ok equal, $bad different"
