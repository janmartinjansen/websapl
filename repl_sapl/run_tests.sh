#!/bin/bash
# The REPL tests of repl/tests/ and repl_sapl/tests/ through the REPL in Sapl
# (repl_sapl/build/mini_repl.jmvm; first bash repl_sapl/build_mini_repl.sh),
# each compared with its .expected file.
# From the repository root.
# With the argument `rs-driver`: through ./rs-driver (pausing at readLine, the
# same entry as in WebSapl) instead of ./run-loadcode.
set -u
fail=0
runner=./${1:-run-loadcode}
for t in image collisions charlist errors function_values it catch ap_sharing library bool caf; do
  inp=repl/tests/$t.in; exp=repl/tests/$t.expected
  got=$( (cat "$inp"; echo quit) | $runner repl_sapl/build/mini_repl.jmvm 2>&1 | awk '/^repl> ./ { sub(/^repl> /, ""); print }')
  if [ -z "$got" ]; then echo "FAIL  $t: no output"; fail=1
  elif [ "$got" = "$(cat "$exp")" ]; then echo "ok    $t"
  else echo "FAIL  $t"; diff <(echo "$got") "$exp" | head -20; fail=1; fi
done
# `language` loads a language from taalproto/, which the public repository does not have.
language=language; [ -d taalproto ] || { language=; echo "skip  language (no taalproto/)"; }
for t in step4 load commands adt functions $language sprint values prim packt openimport load_res nomatch escapes load_clauses; do
got=$( (cat repl_sapl/tests/$t.in; echo quit) | $runner repl_sapl/build/mini_repl.jmvm 2>&1 | awk '/^repl> ./ { sub(/^repl> /, ""); print }')
if [ -n "$got" ] && [ "$got" = "$(cat repl_sapl/tests/$t.expected)" ]; then echo "ok    $t"
else echo "FAIL  $t"; diff <(echo "$got") repl_sapl/tests/$t.expected | head -20; fail=1; fi
done
# Pausing at readLine inside a try (only meaningful with rs-driver).
if [ "$runner" = "./rs-driver" ]; then
  ./toolchain/saplc repl_sapl/tests/pause_in_try.cfp --target=jmvm-legacy -o repl_sapl/tests/pause_in_try.jmvm -q
  want=$(printf 'a\nb\nc\nstop\n' | ./runfast repl_sapl/tests/pause_in_try.jmvm 2>&1 | grep -e 'ab' -e caught)
  got=$(printf 'a\nb\nc\nstop\n' | ./rs-driver repl_sapl/tests/pause_in_try.jmvm 2>&1 | grep -e 'ab' -e caught)
  if [ -n "$got" ] && [ "$got" = "$want" ]; then echo "ok    pause_in_try"; else echo "FAIL  pause_in_try: $got"; fail=1; fi
fi
exit $fail
