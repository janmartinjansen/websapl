#!/bin/bash
# The parser of the Haskell lite front end (H0, step 3), end to end: the AST
# is written out as source again (parse_main.spp, pretty.spp), and
#   1. MicroHs parses the original and our version: the parse trees
#      (-ddump-parse, with an empty search path -i: ~1 s per file) must be
#      equal. MicroHs keeps parentheses and leaves operator sequences flat,
#      and the printer only writes the parentheses the AST asks for: a wrongly
#      grouped parse thus gives a different tree;
#   2. GHC runs the original and our version: equal output.
#
#   bash haskell_lite/test_parser.sh [files...]   (from the repo root)
#   bash haskell_lite/test_parser.sh --fix [files...]
# --fix: after the parser also resolve the fixities (fixity.spp, fix_main.spp)
# and print every operator with parentheses; then only the GHC comparison
# (the MicroHs tree then has other parentheses).
# Without files: the 57 programs of m0, m1, compare, benchmarks and stage2.
# A file with something that is not in H0 (class, instance, records, ...)
# counts separately ("not in H0").
cd "$(dirname "$0")/.."
if [ "$1" = "--fix" ]; then export HL_FIX=1; shift; fi
PROG=parse_main; [ -n "$HL_FIX" ] && PROG=fix_main
H=haskell_lite; MHS=${MHS:-$HOME/MicroHs}
T=$PWD/haskell_lite/build/parser; mkdir -p $T/orig $T/work

if [ "$1" = "--one" ]; then
  f="$2"; key=$(echo "$f" | sed 's|^.*/MicroHs/||; s|[/.]|_|g')
  W=$T/work$HL_FIX/$key; mkdir -p "$W"; R=$PWD
  dump() { MHSDIR=$MHS perl -e 'alarm 120; exec @ARGV' $MHS/bin/mhs -i -ddump-parse -fno-code "$1" 2>/dev/null | awk '/^parsed:/{n++} n==1'; }
  O=$T/orig/$key.txt
  if [ ! -s "$O" ] || [ "$f" -nt "$O" ]; then dump "$f" | sed 's/{-# SOURCE #-} //' > "$O"; fi
  b=$(basename -- "$f")
  echo "$f" | ./runfast $H/$PROG.jmvm > "$W/out.txt" 2>&1
  sed -n '/^execution started/,/res:/p' "$W/out.txt" | sed '1d' | sed 's/res: .*//' > "$W/$b"
  if grep -q "not in Haskell lite (H0)" "$W/out.txt"; then echo "notH0 $f: $(grep -o 'not in Haskell lite (H0).*' "$W/out.txt" | head -1 | cut -c1-120)"; exit 0; fi
  if [ ! -s "$W/$b" ]; then echo "FAIL $f: $(grep -v '^VM \|^Reading\|instr read\|^execution\|^$' "$W/out.txt" | head -2 | tr '\n' ' ' | cut -c1-200)"; exit 0; fi
  dump "$W/$b" > "$W/b.txt"
  r1=equal
  if [ -n "$HL_FIX" ]; then r1="ghc only"
  elif [ ! -s "$O" ]; then r1="mhs skipped"
  elif ! cmp -s "$O" "$W/b.txt"; then echo "DIFF-mhs $f: $(diff "$O" "$W/b.txt" | head -4 | tr '\n' ' ' | cut -c1-200)"; exit 0; fi
  # GHC (only for files with a main)
  if grep -q "^main" "$f"; then
    mod=$(grep -m1 -o "^module [A-Z][A-Za-z0-9_.]*" "$f" | awk '{print $2}'); [ -z "$mod" ] && mod=Main
    a1=$(cd "$(dirname "$f")" && perl -e 'alarm 60; exec @ARGV' runghc --ghc-arg=-main-is --ghc-arg=$mod "$(basename "$f")" 2>/dev/null)
    a2=$(cd "$W" && perl -e 'alarm 60; exec @ARGV' runghc --ghc-arg=-main-is --ghc-arg=$mod --ghc-arg=-i$R/$(dirname "$f") "$b" 2>"$W/ghc.err")
    if [ "$a1" != "$a2" ] || [ -z "$a1" ]; then echo "DIFF-ghc $f: $(grep -v warning "$W/ghc.err" | head -3 | tr '\n' ' ' | cut -c1-200)"; exit 0; fi
  fi
  echo "equal $f ($r1)"
  exit 0
fi

if [ $# -eq 0 ]; then set -- haskell_lite/tests/ok/m0/*.hs haskell_lite/tests/ok/m1/*.hs haskell_lite/tests/ok/compare/*.hs haskell_lite/tests/ok/benchmarks/*.hs haskell_lite/tests/ok/stage2/*.hs; fi
for s in lexer layout show_tokens parser pretty fixity $PROG; do [ "$H/$PROG.jmvm" -nt "$H/$s.spp" ] || { ./compile-spp $H/$PROG.spp >/dev/null || exit 1; break; }; done
printf '%s\n' "$@" | xargs -P "$(sysctl -n hw.ncpu)" -I{} bash "$0" --one {} > $T/results.txt
grep -v "^equal " $T/results.txt | sort
echo "$(grep -c '^equal ' $T/results.txt) equal, $(grep -c '^DIFF' $T/results.txt) different, $(grep -c '^FAIL ' $T/results.txt) failed, $(grep -c '^notH0 ' $T/results.txt) not in H0"
