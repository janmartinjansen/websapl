#!/bin/bash
# The type checker of Haskell lite (H1, types.spp):
#   1. our own programs and tests/ok/types: the types are right. Our inferred
#      types (with context, H2) are put into the source as signatures, and
#      GHC must accept them, without redundant constraints
#      (-Wredundant-constraints), and give the same output as the original;
#   2. tests/error: every program gives a type error (GHC rejects them too).
#   bash haskell_lite/test_types.sh [files...]   (from the repo root)
cd "$(dirname "$0")/.."
H=haskell_lite; G=$PWD/haskell_lite/build/types; mkdir -p $G
output() { sed -n '/^execution started/,$p' "$1" | sed '1d' | awk '/res: -?[0-9]+$/ { sub(/res: -?[0-9]+$/, ""); if ($0 != "") print; exit } { print }'; }
if [ "$1" = "--one" ]; then
  f="$2"; key=$(echo "$f" | sed 's|[/.]|_|g'); W=$G/$key; mkdir -p $W; R=$PWD
  b=$(basename "$f")
  # types_main reads one file: a program that imports a library module
  # (haskell_lite/lib) is only checked as a whole, by test_hlite.sh
  for m in $(grep -oE '^import +(qualified +)?[A-Z][A-Za-z0-9.]*' "$f" | awk '{print $NF}'); do
    [ -f "$H/lib/$(echo $m | tr . /).hs" ] && { echo "notH $f: imports the library module $m"; exit 0; }
  done
  case "$f" in
    */tests/error/*)
      echo "$f" | ./runfast $H/types_main.jmvm > $W/out.txt 2>&1
      if grep -q "type error\|unknown" $W/out.txt; then echo "equal $f (error found: $(grep -o 'type error.*\|unknown.*' $W/out.txt | head -1 | cut -c1-90))"
      else echo "MISSED $f: no type error"; fi
      exit 0 ;;
  esac
  printf '%s\nsigs\n' "$f" | ./runfast $H/types_main.jmvm > $W/out.txt 2>&1
  if grep -q "not in Haskell lite" $W/out.txt; then echo "notH $f: $(grep -o 'not in Haskell lite[^:]*:[^(]*' $W/out.txt | head -1)"; exit 0; fi
  if ! grep -Eq "res: -?[0-9]+$" $W/out.txt; then echo "FAIL $f: $(grep -v '^VM \|^Reading\|instr read\|^execution\|^$' $W/out.txt | head -2 | tr '\n' ' ' | cut -c1-250)"; exit 0; fi
  output $W/out.txt > $W/$b
  mod=$(grep -m1 -o "^module [A-Z][A-Za-z0-9_.]*" "$f" | awk '{print $2}'); [ -z "$mod" ] && mod=Main
  a1=$(cd "$(dirname "$f")" && perl -e 'alarm 60; exec @ARGV' runghc --ghc-arg=-main-is --ghc-arg=$mod "$(basename "$f")" 2>/dev/null)
  a2=$(cd $W && perl -e 'alarm 60; exec @ARGV' runghc --ghc-arg=-main-is --ghc-arg=$mod --ghc-arg=-Wredundant-constraints --ghc-arg=-i$R/$(dirname "$f") $b 2>$W/ghc.err)
  if grep -q "Redundant constraint" $W/ghc.err; then echo "REDUNDANT $f: $(grep -A2 'Redundant constraint' $W/ghc.err | tr '\n' ' ' | cut -c1-200)"
  elif [ "$a1" = "$a2" ] && [ -n "$a1" ]; then echo "equal $f"; else echo "DIFF $f: $(grep -v warning $W/ghc.err | grep -v '^ *$' | head -4 | tr '\n' ' ' | cut -c1-250)"; fi
  exit 0
fi
if [ $# -eq 0 ]; then set -- haskell_lite/tests/ok/m0/*.hs haskell_lite/tests/ok/m1/*.hs haskell_lite/tests/ok/compare/*.hs haskell_lite/tests/ok/benchmarks/*.hs haskell_lite/tests/ok/stage2/*.hs $H/tests/ok/types/*.hs $H/tests/error/types/*.hs $H/tests/ok/classes/*.hs $H/tests/error/classes/*.hs $H/tests/ok/double/*.hs $H/tests/ok/list/*.hs $H/tests/ok/record/*.hs; fi
for s in lexer layout show_tokens parser fixity types pretty types_main; do [ "$H/types_main.jmvm" -nt "$H/$s.spp" ] || { ./compile-spp $H/types_main.spp >/dev/null || exit 1; break; }; done
printf '%s\n' "$@" | xargs -P 6 -I{} bash "$0" --one {} > $G/results.txt
grep -v "^equal " $G/results.txt | sort
echo "$(grep -c '^equal ' $G/results.txt) equal, $(grep -c '^DIFF ' $G/results.txt) different, $(grep -c '^REDUNDANT ' $G/results.txt) redundant, $(grep -c '^MISSED ' $G/results.txt) missed, $(grep -c '^FAIL ' $G/results.txt) failed, $(grep -c '^notH ' $G/results.txt) not in H0/H1"
