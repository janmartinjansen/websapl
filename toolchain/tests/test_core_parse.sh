#!/bin/bash
# Regressions in the .cfp reader of core (core_parse.spp), found while
# switching ./compile to v2 (5 Dec 2026):
#   1. a constructor with a number as first argument, used as an operand of
#      a comparison, lost its other arguments (unCharLit);
#   2. '\r' was read as 'r', and an unknown escape was accepted silently.
set -euo pipefail
cd "$(dirname "$0")/../.."

T=$(mktemp -d "${TMPDIR:-/tmp}/test_core_parse.XXXXXX")
trap 'rm -rf "$T"' EXIT
fails=0

# expect <name> <source> <expected res: line | ERROR>
expect() {
    local name="$1" src="$2" want="$3" got
    printf '%s\n' "$src" > "$T/$name.cfp"
    if ./toolchain/saplc "$T/$name.cfp" -q -t jvb-legacy -o "$T/$name.jvb" > "$T/$name.log" 2>&1 \
       && [ -s "$T/$name.jvb" ]; then
        got=$(./runfast -q "$T/$name.jvb" 2>/dev/null | grep '^res:' || true)
    else
        got=ERROR
    fi
    if [ "$got" = "$want" ]; then
        echo "  ok   $name"
    else
        echo "  FAIL $name: expected '$want', got '$got'" >&2
        cat "$T/$name.log" >&2
        fails=$((fails + 1))
    fi
}

echo "test_core_parse.sh"
expect ct_eq_list $'::List = Nil | Cons x xs\nstart = if (Cons 1 Nil == Cons 1 Nil) 1 0' 'res: 0'
expect ct_eq_pair $'::P = P x y\nstart = if (P 1 2 != P 1 2) 1 0' 'res: 1'
expect ct_cmp_arg $'::P = P x y\nf p = case p (P a b -> a + b)\nstart = f (P 3 4)' 'res: 7'
expect char_cr    "start = ord '\\r'" 'res: 13'
expect char_nl    "start = ord '\\n' + ord '\\t'" 'res: 19'
expect char_bad   "start = ord '\\q'" ERROR
expect str_bad    'start = "a\q"' ERROR

[ "$fails" -eq 0 ] || { echo "test_core_parse.sh: $fails failure(s)" >&2; exit 1; }
echo "test_core_parse.sh: all passed"
