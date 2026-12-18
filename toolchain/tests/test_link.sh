#!/bin/bash
# Linking on Retag level with core (several Retag text inputs, --link=<root>):
# modules compiled separately (defs/typedefs/retag against their deps), then
# linked, pruned and compiled; duplicate rules (identical definitions and
# ADTs once, different ones an error); CAFs over a module boundary.
set -euo pipefail
cd "$(dirname "$0")/../.."

T=$(mktemp -d /tmp/test_link.XXXXXX)
trap 'rm -rf "$T"' EXIT
CORE() { ./runfast-big -q toolchain/build/core.jvb -- "$@"; }

# Build module $1 (name without .cfp) against the modules $2...
mod() {
  local m=$1; shift
  local defs="" tdefs=""
  for d in "$@"; do defs="$defs --ext-defs=$T/$d.defs.txt"; tdefs="$tdefs --ext-typedefs=$T/$d.typedefs.txt"; done
  CORE "$T/$m.cfp" -o "$T/$m.defs.txt" --target=defs $defs $tdefs
  CORE "$T/$m.cfp" -o "$T/$m.typedefs.txt" --target=typedefs
  CORE "$T/$m.cfp" -o "$T/$m.retag.txt" --target=retag $defs $tdefs
}
res() { ./runfast "$1" 2>&1 | sed -n 's/^res: //p'; }
fail() { echo "FAIL: $1"; exit 1; }

# 1. Two modules; an unused function is pruned.
printf 'double x = x + x\ntriple x = x + x + x\nunused_helper x = x * 999\n' > "$T/a.cfp"
printf 'combo n = double n + triple n\nstart = combo 5\n' > "$T/b.cfp"
mod a; mod b a
CORE "$T/a.retag.txt" "$T/b.retag.txt" -o "$T/ab.retag.txt" --target=retag
grep -q unused_helper "$T/ab.retag.txt" && fail "unused_helper not pruned"
CORE "$T/a.retag.txt" "$T/b.retag.txt" -o "$T/ab.jvb" --target=jvb-legacy
[ "$(res "$T/ab.jvb")" = 25 ] || fail "two modules: res $(res "$T/ab.jvb")"

# 2. A CAF over the module boundary, shared, the unused CAF pruned.
cp tests/caf/modules/table.cfp tests/caf/modules/client.cfp "$T/"
mod table; mod client table
CORE "$T/table.retag.txt" "$T/client.retag.txt" -o "$T/caf.retag.txt" --target=retag
grep -q unused "$T/caf.retag.txt" && fail "unused CAF not pruned"
CORE "$T/table.retag.txt" "$T/client.retag.txt" -o "$T/caf.jvb" --target=jvb-legacy
want=$(sed -n 's/.*expected: *\([0-9]*\).*/\1/p' tests/caf/modules/client.cfp)
[ "$(res "$T/caf.jvb")" = "$want" ] || fail "CAF: res $(res "$T/caf.jvb"), want $want"

# 3. Own functions named eval/thunk/closure over the boundary.
printf 'eval f x = f x + 1\nthunk x = x * 2\nclosure g = g 5\n' > "$T/n.cfp"
printf 'twice f x = f (f x)\nstart = eval thunk 3 + closure (eval thunk) + twice thunk 1\n' > "$T/g.cfp"
mod n; mod g n
CORE "$T/n.retag.txt" "$T/g.retag.txt" -o "$T/ng.jvb" --target=jvb-legacy
[ "$(res "$T/ng.jvb")" = 22 ] || fail "eval/thunk/closure: res $(res "$T/ng.jvb")"

# 4. The same ADT and an identical function in both modules: linked once.
printf '::T = A | B !x\nsame x = x + 1\nk = case (B 4) (A -> 0) (B v -> same v)\n' > "$T/s1.cfp"
printf '::T = A | B !x\nsame x = x + 1\nstart = k + same 1\n' > "$T/s2.cfp"
mod s1; CORE "$T/s2.cfp" -o "$T/s2.retag.txt" --target=retag --ext-defs="$T/s1.defs.txt"
CORE "$T/s1.retag.txt" "$T/s2.retag.txt" -o "$T/s.retag.txt" --target=retag
[ "$(grep -c '^::T ' "$T/s.retag.txt")" = 1 ] || fail "identical ADT not merged"
[ "$(grep -c '^same ' "$T/s.retag.txt")" = 1 ] || fail "identical function not merged"
CORE "$T/s1.retag.txt" "$T/s2.retag.txt" -o "$T/s.jvb" --target=jvb-legacy
[ "$(res "$T/s.jvb")" = 7 ] || fail "identical duplicates: res $(res "$T/s.jvb")"

# 5. Different definitions under one name (function and ADT): an error.
printf 'f x = x + 1\nstart = f 1\n' > "$T/d1.retag.txt"
printf 'f x = x + 2\n' > "$T/d2.retag.txt"
if out=$(CORE "$T/d1.retag.txt" "$T/d2.retag.txt" -o "$T/d.retag.txt" --target=retag 2>&1); then fail "different f linked"; fi
echo "$out" | grep -q "defined more than once: f" || fail "no duplicate message for f: $out"
printf '::T = A | B\nstart = 1\n' > "$T/e1.retag.txt"
printf '::T = A | B | C\n' > "$T/e2.retag.txt"
if out=$(CORE "$T/e1.retag.txt" "$T/e2.retag.txt" -o "$T/e.retag.txt" --target=retag 2>&1); then fail "different ::T linked"; fi
echo "$out" | grep -q "defined more than once: ::T" || fail "no duplicate message for ::T: $out"

# 6. Another root.
CORE "$T/a.retag.txt" "$T/b.retag.txt" -o "$T/root.retag.txt" --target=retag --link=triple
[ "$(grep -c . "$T/root.retag.txt")" = 1 ] && grep -q '^triple ' "$T/root.retag.txt" || fail "--link=triple"

echo "test_link: all checks passed"
