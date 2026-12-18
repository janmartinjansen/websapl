#!/bin/bash
# The test suite: every test that needs nothing but this repository and a C++
# compiler. Run from anywhere; build first (make, then make hlite).
#   bash testsuite/run.sh                 all groups
#   bash testsuite/run.sh <group>...      only these: toolchain benchmarks
#                                         native hlite repl
# Groups:
#   toolchain   toolchain/tests/: the command line, the .cfp reader and linking
#   benchmarks  benchmarks/*.cfp through saplc on the VM, output against
#               testsuite/expected/benchmarks/
#   native      the same benchmarks compiled to C (clang, else zig cc; or CC=...)
#   hlite       the Haskell lite programs of haskell_lite/tests/ok/, output
#               against testsuite/expected/hlite/ (made by GHC)
#   repl        the REPL tests, with run-loadcode and with rs-driver
# Exit code 0 when every group passes. See testsuite/README.md.
set -u
cd "$(dirname "$0")/.."
E=testsuite/expected
JOBS=$(getconf _NPROCESSORS_ONLN 2>/dev/null || echo 4)

# A single Haskell lite program (run in parallel by the hlite group):
# expected file in, ok/FAIL line out. The VM ends quiet output with the result
# of main (0) on its own line; the rest must equal GHC's output byte for byte.
if [ "${1:-}" = --hlite-one ]; then
    exp=$2 rel=${2#$E/hlite/}; src=haskell_lite/tests/ok/${rel%.out}.hs
    inp=${src%.hs}.in; [ -f "$inp" ] || inp=/dev/null
    out=$(mktemp "${TMPDIR:-/tmp}/hlite.XXXXXX")
    perl -e 'alarm 120; exec @ARGV' toolchain/saplc "$src" --run -q < "$inp" > "$out" 2> "$out.err"
    st=$?
    printf '0\n' > "$out.end"
    if [ $st -ne 0 ]; then
        echo "FAIL  $src: exit $st: $(head -c 200 "$out.err" | tr '\n' ' ')"
    elif ! cmp -s <(tail -c 2 "$out") "$out.end"; then
        echo "FAIL  $src: no result line at the end"
    else
        head -c $(($(wc -c < "$out") - 2)) "$out" > "$out.prog"
        # X.out.<platform>: another accepted output, where the C library's
        # float functions round differently (see testsuite/README.md)
        ok=0
        for e in "$exp" "$exp".*; do [ -f "$e" ] && cmp -s "$out.prog" "$e" && ok=1; done
        if [ $ok = 1 ]; then echo "ok    $src"
        else echo "FAIL  $src"; diff "$out.prog" "$exp" | head -10; fi
    fi
    rm -f "$out" "$out".*
    exit 0
fi

failed_groups=()
report() {   # report <group> <log>: summary line, failures in full
    local g=$1 log=$2 n_ok n_fail
    n_ok=$(grep -c '^ok ' "$log" || true); n_fail=$(grep -c '^FAIL ' "$log" || true)
    if [ "$n_fail" = 0 ]; then
        printf '%-11s ok (%s)\n' "$g" "$n_ok"
    else
        printf '%-11s FAIL (%s ok, %s failed)\n' "$g" "$n_ok" "$n_fail"
        grep -v '^ok \|^skip ' "$log" | sed 's/^/    /' | head -40
        failed_groups+=("$g")
    fi
    grep '^skip ' "$log" | sed 's/^/    /'
}

# compare <name> <expected file> <command...>: stdout of the command against the file
compare() {
    local name=$1 exp=$2; shift 2
    local got
    got=$(mktemp "${TMPDIR:-/tmp}/ts.XXXXXX")
    if ! perl -e 'alarm 300; exec @ARGV' "$@" > "$got" 2> "$got.err"; then
        echo "FAIL  $name: $(head -c 200 "$got.err" | tr '\n' ' ')"
    elif cmp -s "$got" "$exp"; then
        echo "ok    $name"
    else
        echo "FAIL  $name"; diff "$got" "$exp" | head -10
    fi
    rm -f "$got" "$got.err"
}

group_toolchain() {
    local t
    for t in test_vm_cli test_core_parse test_link; do
        if bash "toolchain/tests/$t.sh" > "$1.log" 2>&1; then
            echo "ok    $t"
        else
            echo "FAIL  $t"; tail -10 "$1.log"
        fi
    done > "$1"
    rm -f "$1.log"
}

group_benchmarks() {
    local e n
    for e in $E/benchmarks/*.out; do
        n=$(basename "$e" .out)
        compare "$n" "$e" toolchain/saplc "benchmarks/$n.cfp" --run -q
    done > "$1"
}

group_native() {
    # CC set: that compiler; otherwise saplc picks clang, else zig cc
    local e n bin ccopt=()
    if [ -n "${CC:-}" ]; then
        ccopt=(--cc="$CC")
        if ! command -v "${CC%% *}" > /dev/null; then
            echo "skip  native: no $CC" > "$1"; return
        fi
    elif ! command -v clang > /dev/null && ! command -v zig > /dev/null; then
        echo "skip  native: needs clang or zig (gcc rejects some guaranteed tail calls)" > "$1"; return
    fi
    bin=$(mktemp -d "${TMPDIR:-/tmp}/ts_native.XXXXXX")
    for e in $E/benchmarks/*.out; do
        n=$(basename "$e" .out)
        if toolchain/saplc "benchmarks/$n.cfp" --target=native ${ccopt[@]+"${ccopt[@]}"} -o "$bin/$n" -q > "$bin/$n.log" 2>&1; then
            compare "$n" "$e" "$bin/$n"
        else
            echo "FAIL  $n: $(tail -3 "$bin/$n.log" | tr '\n' ' ' | cut -c1-200)"
        fi
    done > "$1"
    rm -rf "$bin"
}

group_hlite() {
    if [ ! -f haskell_lite/hs2spp.jmvm ]; then
        echo "FAIL  haskell_lite/hs2spp.jmvm missing (make hlite)" > "$1"; return
    fi
    find $E/hlite -name '*.out' | sort | xargs -P "$JOBS" -n 1 bash testsuite/run.sh --hlite-one > "$1"
}

group_repl() {
    if [ ! -f repl_sapl/build/mini_repl.jmvm ]; then
        bash repl_sapl/build_mini_repl.sh > "$1.build" 2>&1 || {
            echo "FAIL  repl_sapl/build_mini_repl.sh: $(tail -1 "$1.build")" > "$1"; rm -f "$1.build"; return; }
        rm -f "$1.build"
    fi
    {
        bash repl_sapl/run_tests.sh | sed 's/^ok    /ok    run-loadcode /; s/^FAIL  /FAIL  run-loadcode /'
        bash repl_sapl/run_tests.sh rs-driver | sed 's/^ok    /ok    rs-driver /; s/^FAIL  /FAIL  rs-driver /'
    } > "$1" 2>&1
}

groups=("$@")
[ ${#groups[@]} = 0 ] && groups=(toolchain benchmarks native hlite repl)
for g in "${groups[@]}"; do
    case $g in toolchain|benchmarks|native|hlite|repl) ;; *) echo "unknown group: $g" >&2; exit 2 ;; esac
    for p in runfast runfast-big runswitchfast run-loadcode rs-driver jmvm2jvb; do
        [ -x "./$p" ] || { echo "./$p missing: build first (make)" >&2; exit 2; }
    done
    log=$(mktemp "${TMPDIR:-/tmp}/ts_$g.XXXXXX")
    "group_$g" "$log"
    report "$g" "$log"
    rm -f "$log"
done
if [ ${#failed_groups[@]} = 0 ]; then
    echo "all groups passed"
else
    echo "failed: ${failed_groups[*]}"; exit 1
fi
