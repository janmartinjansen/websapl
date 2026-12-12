#!/bin/bash
# The core benchmarks in Haskell via our own front end (hlite.sh) against the
# MicroHs back end (./compile-hs) and the hand-written Sapl (benchmarks/):
# run time according to runfast (Elapsed, second run).
#   bash haskell_lite/measure_hlite.sh   (from the repo root)
cd "$(dirname "$0")/.."
D=haskell_lite/tests/ok/benchmarks; B=haskell_lite/build/benchmarks; R=haskell_lite/build/run; mkdir -p $B
el() { ./runfast "$1" >/dev/null 2>&1; ./runfast "$1" 2>&1 | awk '/^Elapsed/{print $3}'; }
printf "%-10s %8s %8s %8s %9s %9s\n" benchmark hlite mhs-be sapl hlite/sapl mhs/sapl
for pair in Fib:fib PrimesB:primes QueensB:queens Hamming:hamming Sort:sort Twice:twice Match:match Knights:knights Sprimes:sprimes Eval:eval Parsetest:parsetest Prolog:prolog; do
  n=${pair%%:*}; s=${pair##*:}
  bash haskell_lite/hlite.sh $D/$n.hs >/dev/null
  [ -f $B/$n.jmvm ] || { cp $D/$n.hs $B/; ./compile-hs $B/$n.hs >/dev/null 2>&1; }
  [ -f benchmarks/$s.jmvm ] || ./compile benchmarks/$s.cfp --notypecheck >/dev/null 2>&1
  th=$(el $R/$n.jmvm); tm=$(el $B/$n.jmvm); ts=$(el benchmarks/$s.jmvm)
  printf "%-10s %8s %8s %8s %9s %9s\n" $s "$th" "$tm" "$ts" "$(awk -v a="$th" -v b="$ts" 'BEGIN{printf "%.2fx", a/b}')" "$(awk -v a="$tm" -v b="$ts" 'BEGIN{printf "%.2fx", a/b}')"
done
