#!/bin/bash
# Haskell lite end to end: every program via hlite.sh (front end in Sapl+ ->
# Sapl+ -> JMVM) and with GHC (ghc -O, the output is kept in
# haskell_lite/build/ghc/); the outputs must be equal.
#   bash haskell_lite/test_hlite.sh [files...]   (from the repo root)
# Without files: all programs under tests/ok. "not in H0" counts separately.
cd "$(dirname "$0")/.."
G=$PWD/haskell_lite/build/ghc; mkdir -p $G
if [ "$1" = "--one" ]; then
  f="$2"; key=$(echo "$f" | sed 's|[/.]|_|g'); W=$G/$key; mkdir -p $W
  # input: X.in next to X.hs (30 November 2026), otherwise none
  inp="${f%.hs}.in"; [ -f "$inp" ] && inp="$PWD/$inp" || inp=/dev/null
  # X.expected next to X.hs (2 December 2026): the expected output, for a
  # library GHC does not have (old-time, random); then no GHC run
  exp="${f%.hs}.expected"
  if [ -f "$exp" ]; then
    cp "$exp" $W/expected
  elif [ ! -s $W/expected ] || [ "$f" -nt $W/expected ] || [ "$inp" -nt $W/expected ]; then
    mod=$(grep -m1 -o "^module [A-Z][A-Za-z0-9_.]*" "$f" | awk '{print $2}'); [ -z "$mod" ] && mod=Main
    # tests/ok/double/: Double is a 32-bit float in Haskell lite; the oracle
    # runs the same source with Float (and default (Int, Float))
    case "$f" in
      */tests/ok/double/*) { grep '^import' "$f"; echo "default (Int, Float)"; grep -v '^import' "$f" | sed 's/Double/Float/g'; } > $W/$(basename "$f") ;;
      # own modules (Haskell 98 section D): a directory with Main.hs and
      # the modules it imports, copied as a whole
      */modules/*/Main.hs) cp -R "$(dirname "$f")"/. $W/ ;;
      *) cp "$f" $W/ ;;
    esac
    (cd $W && ghc -O -main-is $mod -o prog "$(basename "$f")" > ghc.log 2>&1 && perl -e 'alarm 120; exec @ARGV' ./prog < "$inp" > expected 2>&1)
  fi
  out=$(bash haskell_lite/hlite.sh "$f" < "$inp" 2>$W/hlite.err); st=$?
  if grep -q "not in Haskell lite (H0)" $W/hlite.err; then echo "notH0 $f: $(grep -o 'not in Haskell lite (H0)[^(]*' $W/hlite.err | head -1)"; exit 0; fi
  if [ $st -ne 0 ]; then echo "FAIL $f: $(head -c 300 $W/hlite.err | tr '\n' ' ')"; exit 0; fi
  if [ "$out" = "$(cat $W/expected)" ]; then echo "equal $f"; else echo "DIFF $f: expected $(head -c 60 $W/expected | tr '\n' ' ') got $(echo "$out" | head -c 60 | tr '\n' ' ')"; fi
  exit 0
fi
if [ $# -eq 0 ]; then set -- haskell_lite/tests/ok/m0/*.hs haskell_lite/tests/ok/m1/*.hs haskell_lite/tests/ok/compare/*.hs haskell_lite/tests/ok/benchmarks/*.hs haskell_lite/tests/ok/stage2/*.hs haskell_lite/tests/ok/types/*.hs haskell_lite/tests/ok/classes/*.hs haskell_lite/tests/ok/double/*.hs haskell_lite/tests/ok/list/*.hs haskell_lite/tests/ok/map/*.hs haskell_lite/tests/ok/monad/*.hs haskell_lite/tests/ok/record/*.hs haskell_lite/tests/ok/h98/*.hs haskell_lite/tests/ok/h98/modules/*/Main.hs; fi
H=haskell_lite
for s in lexer layout show_tokens parser fixity types desugar specialize to_spp std_modules usermodules derive_ix hs2spp; do [ "$H/hs2spp.jmvm" -nt "$H/$s.spp" ] || { ./compile-spp $H/hs2spp.spp >/dev/null || exit 1; break; }; done
[ "$H/hprelude_types.pack" -nt "$H/hs2spp.jmvm" ] && [ "$H/hprelude_types.pack" -nt "$H/hprelude_types.hs" ] || bash $H/prelude_pack.sh || exit 1
printf '%s\n' "$@" | xargs -P 4 -I{} bash "$0" --one {} > $G/results.txt
grep -v "^equal " $G/results.txt | sort
echo "$(grep -c '^equal ' $G/results.txt) equal, $(grep -c '^DIFF ' $G/results.txt) different, $(grep -c '^FAIL ' $G/results.txt) failed, $(grep -c '^notH0 ' $G/results.txt) not in H0"
