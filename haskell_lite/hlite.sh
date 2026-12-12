#!/bin/bash
# Haskell lite -> Sapl+ -> JMVM: translates X.hs with the front end in Sapl+
# (hs2spp.spp), puts the Prelude (hprelude.spp) in front, compiles with
# ./compile-spp and runs it with ./runfast.
#   bash haskell_lite/hlite.sh X.hs           translate, compile, run
#   bash haskell_lite/hlite.sh --spp X.hs     only translate (path of the .spp on stdout)
#   bash haskell_lite/hlite.sh --jmvm X.hs    translate and compile (path of the .jmvm on stdout)
# From the repo root. Output in haskell_lite/build/run/, or in $HLITE_OUT
# (the notebook in the Workbench: a directory per tab).
# An error: on stderr "translation error X.hs: <message>" (exit code 2: a
# type error, parse error or something not supported) or "compile error ..."
# (3).
cd "$(dirname "$0")/.."
H=haskell_lite; B=${HLITE_OUT:-$PWD/haskell_lite/build/run}; mkdir -p $B
mode=run; [ "$1" = "--spp" ] && { mode=spp; shift; }; [ "$1" = "--jmvm" ] && { mode=jmvm; shift; }
f="$1"; b=$(basename "${f%.hs}")
# a Main.hs of a program with own modules: named after its directory
[ "$b" = Main ] && b="$(basename "$(dirname "$f")")_Main"
for s in lexer layout show_tokens parser fixity types desugar specialize to_spp std_modules usermodules derive_ix hs2spp; do [ "$H/hs2spp.jmvm" -nt "$H/$s.spp" ] || { ./compile-spp $H/hs2spp.spp >/dev/null || exit 1; break; }; done
[ "$H/hprelude_types.pack" -nt "$H/hs2spp.jmvm" ] && [ "$H/hprelude_types.pack" -nt "$H/hprelude_types.hs" ] || bash $H/prelude_pack.sh || exit 1
echo "$f" | perl -e "alarm 60; exec @ARGV" ./runfast $H/hs2spp.jmvm > $B/$b.out 2>&1
if ! grep -Eq "res: -?[0-9]+$" $B/$b.out; then
  # the message: what follows "execution started", up to "stop"
  message=$(sed -n '/^execution started/,$p' $B/$b.out | sed '1d' | sed 's/stop$//' | sed '/^Elapsed time/,$d' | tr '\n' ' ' | cut -c1-400)
  echo "translation error $f: $message" >&2; exit 2; fi
# the Prelude without the functions the program defines itself
names=$(grep -o '// hlite-names:.*' $B/$b.out | sed 's|// hlite-names:||')
{ awk -v names="$names" 'BEGIN { n = split(names, a, " "); for (i = 1; i <= n; i++) drop[a[i]] = 1 }
    /^[a-z]/ { split($0, w, " "); skip = (w[1] in drop) } !skip { print }' $H/hprelude.spp; echo; sed -n '/^execution started/,$p' $B/$b.out | sed '1d' | sed -E 's/res: -?[0-9]+$//' | sed '/^stop$/,$d'; } > $B/$b.spp
[ $mode = spp ] && { echo $B/$b.spp; exit 0; }
./compile-spp $B/$b.spp > $B/$b.compile 2>&1 || { echo "compile error $f: $(tail -3 $B/$b.compile | tr '\n' ' ' | cut -c1-300)" >&2; exit 3; }
[ $mode = jmvm ] && { echo $B/$b.jmvm; exit 0; }
# the program's output: between "execution started" and "res: N" (which
# directly follows the last output)
# stdin (getLine, getContents, ...): the program reads it all at once with
# readFile "/dev/stdin", which needs a file it can seek in (on a pipe it
# can see too little); piped input is saved to a file first.
# Only a program that reads input gets stdin (otherwise /dev/null: a pipe
# that is never closed would keep cat waiting).
# with own modules (hs2spp's line "// hlite-modules: ..."): all of them.
sources=$(grep -o '// hlite-modules:.*' $B/$b.out | sed 's|// hlite-modules:||'); [ -z "$sources" ] && sources="$f"
if ! grep -Eq '\b(getLine|getChar|getContents|interact|readLn|isEOF)\b' $sources; then perl -e "alarm 120; exec @ARGV" ./runfast $B/$b.jmvm < /dev/null > $B/$b.run 2>&1
elif [ -t 0 ]; then perl -e "alarm 120; exec @ARGV" ./runfast $B/$b.jmvm > $B/$b.run 2>&1
else cat > $B/$b.stdin; perl -e "alarm 120; exec @ARGV" ./runfast $B/$b.jmvm < $B/$b.stdin > $B/$b.run 2>&1; fi
sed -n '/^execution started/,$p' $B/$b.run | sed '1d' | awk '/res: -?[0-9]+$/ { sub(/res: -?[0-9]+$/, ""); if ($0 != "") printf "%s\n", $0; exit } { print }'
