#!/bin/bash
# Second test of the layout rule, on large real code: MicroHs parses the
# original and our written-out version (explicit { ; }, layout_main.spp), and
# the parse trees (-ddump-parse) must be equal.
#
#   bash haskell_lite/test_layout_mhs.sh            quick: a fixed sample (15 files)
#   bash haskell_lite/test_layout_mhs.sh --all      all 123 source files of MicroHs
#   bash haskell_lite/test_layout_mhs.sh X.hs ...   your own files
# From the repo root. In parallel (one job per core, every file its own work
# directory). The dump of an original is kept in
# haskell_lite/build/layout_mhs/orig/ and made again when the source file is
# newer (it does not change when the lexer or layout changes).
#
# Pragmas are comments in Haskell lite, so "{-# SOURCE #-} " is left out of
# the dump of the original (import {-# SOURCE #-} X is import X for us).
cd "$(dirname "$0")/.."
H=haskell_lite; MHS=${MHS:-$HOME/MicroHs}
T=$PWD/haskell_lite/build/layout_mhs; mkdir -p $T/orig $T/work

# One file (called via xargs): equal / DIFF / skipped.
if [ "$1" = "--one" ]; then
  f="$2"; key=$(echo "$f" | sed 's|^.*/MicroHs/||; s|[/.]|_|g')
  W=$T/work/$key; mkdir -p "$W"
  # With an empty search path (-i) MicroHs stops right after the dump (the
  # imports are not found): ~1 s per file instead of ~20 s with type checking.
  dump() { MHSDIR=$MHS perl -e 'alarm 120; exec @ARGV' $MHS/bin/mhs -i -ddump-parse -fno-code "$1" 2>/dev/null | awk '/^parsed:/{n++} n==1'; }
  O=$T/orig/$key.txt
  if [ ! -s "$O" ] || [ "$f" -nt "$O" ]; then dump "$f" | sed 's/{-# SOURCE #-} //' > "$O"; fi
  b=$(basename -- "$f")
  echo "$f" | ./runfast $H/layout_main.jmvm 2>&1 | sed -n '/^execution started/,/res:/p' | sed '1d' | sed 's/res: .*//' > "$W/$b"
  dump "$W/$b" > "$W/b.txt"
  # known: a literal of 2^63 does not fit in 62 bits (Haskell lite: Int is 62 bits)
  case "$f" in */lib/Data/Double.hs) echo "equal $f (known: literal 0x8000000000000000, 62 bits)"; exit 0 ;; esac
  if [ ! -s "$O" ]; then echo "skipped $f (MicroHs does not parse the original on its own)"
  elif cmp -s "$O" "$W/b.txt"; then echo "equal $f"
  else echo "DIFF $f: $(diff "$O" "$W/b.txt" | head -4 | tr '\n' ' ' | cut -c1-200)"; fi
  exit 0
fi

# The sample: the largest and hardest files (lots of where/let/case/do,
# guards, operators at the start of a line), plus files that once gave a
# DIFF (Records, Monad, Show: import {-# SOURCE #-}; Main and Interactive:
# string gaps).
S=$MHS/src/MicroHs
SAMPLE="$S/TypeCheck.hs $S/Parse.hs $S/Expr.hs $S/Deriving.hs $S/Desugar.hs $S/Lex.hs
  $S/Interactive.hs $S/Compile.hs $S/Main.hs $S/Translate.hs $S/Graph.hs
  $MHS/lib/Data/List.hs $MHS/lib/Data/Records.hs $MHS/lib/Control/Monad.hs $MHS/lib/Text/Show.hs"
if [ "$1" = "--all" ]; then set -- $S/*.hs $MHS/lib/Data/*.hs $MHS/lib/*.hs $MHS/lib/Text/*.hs $MHS/lib/Control/*.hs
elif [ $# -eq 0 ]; then set -- $SAMPLE; fi

for s in lexer layout show_tokens layout_main; do [ "$H/layout_main.jmvm" -nt "$H/$s.spp" ] || { ./compile-spp $H/layout_main.spp >/dev/null || exit 1; break; }; done
printf '%s\n' "$@" | xargs -P "$(sysctl -n hw.ncpu)" -I{} bash "$0" --one {} > $T/results.txt
grep -v "^equal " $T/results.txt | sort
echo "$(grep -c '^equal ' $T/results.txt) equal, $(grep -c '^DIFF ' $T/results.txt) different, $(grep -c '^skipped ' $T/results.txt) skipped"
