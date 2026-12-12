#!/bin/bash
# Build the four Toolchain v2 programs into toolchain/build/:
#   rtb_tool.jvb, codegen.jvb, spp_frontend.jvb, core.jvb
#
# Default route (seed): no legacy tools involved.
#   round 1: toolchain/seed/{spp_frontend,core}.jvb build the four programs from
#            their .spp sources;
#   round 2: the round-1 programs build them again;
#   the two rounds must be byte-identical (a fixpoint). If they differ, the
#   sources changed the compiler's own output since the seed was made: a third
#   round must then equal the second, and the seed is reported as stale
#   (refresh it with toolchain/tools/update_seed.sh).
# The sources are typechecked (frontend mode "strict"): a type error stops the
# build.
#
# Options:
#   --from-legacy  the old route: preprocess/driver.jmvm + sapl_compiler/saplcomp.jmvm
#                  build core_boot/spp_frontend_boot, which build the four programs
#                  (private repository only; kept as an emergency route)
#   --no-check     seed route: stop after round 1 (no fixpoint check)
set -euo pipefail
cd "$(dirname "$0")/.."

ROUTE=seed
CHECK=1
for a in "$@"; do
    case "$a" in
        --from-legacy) ROUTE=legacy ;;
        --no-check) CHECK=0 ;;
        -h|--help) sed -n '2,21p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
        *) echo "build.sh: unknown option $a" >&2; exit 2 ;;
    esac
done

B=toolchain/build
SEED=toolchain/seed
TOOLS="rtb_tool:toolchain/ir/rtb_tool.spp codegen:toolchain/backend/codegen.spp spp_frontend:toolchain/frontend/spp_frontend.spp core:toolchain/compiler/core.spp"

mkdir -p "$B"
for p in runfast-big jmvm2jvb; do [ -x "./$p" ] || make -s "$p"; done

check_jvb_4byte() {
    local ws
    ws=$(od -An -tu4 -j8 -N4 "$1" 2>/dev/null | tr -d ' ')
    if [ "$ws" != "4" ]; then
        echo "build.sh: $1 uses $ws-byte words (>32-bit literal in source)" >&2
        exit 1
    fi
}

# compile_spp <frontend.jvb> <core.jvb> <src.spp> <out-dir> <name> <fe-mode>
# .spp -> <out-dir>/<name>.flat.cfp -> <out-dir>/<name>.jvb (stdin protocol of both tools).
compile_spp() {
    local fe="$1" core="$2" src="$3" dir="$4" name="$5" mode="$6"
    local flat="$dir/$name.flat.cfp" jvb="$dir/$name.jvb" out
    rm -f "$flat" "$jvb"
    out=$(printf '%s\n%s\n%s\n\n\n' "$src" "$flat" "$mode" | ./runfast-big -q "$fe" 2>&1) || {
        echo "build.sh: frontend failed on $src:" >&2; echo "$out" >&2; exit 1; }
    [ -f "$flat" ] || { echo "build.sh: no output for $flat:" >&2; echo "$out" >&2; exit 1; }
    out=$(printf '%s\n%s\njvb\n\n\n\n\n' "$flat" "$jvb" | ./runfast-big -q "$core" 2>&1) || {
        echo "build.sh: compiling $flat failed:" >&2; echo "$out" >&2; exit 1; }
    [ -f "$jvb" ] || { echo "build.sh: no output for $jvb:" >&2; echo "$out" >&2; exit 1; }
    check_jvb_4byte "$jvb"
}

# build_round <frontend.jvb> <core.jvb> <out-dir>: all four programs.
build_round() {
    local fe="$1" core="$2" dir="$3" t
    mkdir -p "$dir"
    for t in $TOOLS; do
        compile_spp "$fe" "$core" "${t#*:}" "$dir" "${t%%:*}" strict
    done
}

# same_round <dir-a> <dir-b>: are all four .jvb byte-identical?
same_round() {
    local t
    for t in $TOOLS; do cmp -s "$1/${t%%:*}.jvb" "$2/${t%%:*}.jvb" || return 1; done
}

install_round() {
    local t
    for t in $TOOLS; do
        cp "$1/${t%%:*}.jvb" "$1/${t%%:*}.flat.cfp" "$B/"
        echo "built $B/${t%%:*}.jvb ($(wc -c < "$B/${t%%:*}.jvb" | tr -d ' ') B, 4-byte words)"
    done
}

if [ "$ROUTE" = seed ]; then
    for f in spp_frontend core; do
        [ -f "$SEED/$f.jvb" ] || { echo "build.sh: missing $SEED/$f.jvb (or use --from-legacy)" >&2; exit 1; }
    done
    W=$(mktemp -d "${TMPDIR:-/tmp}/toolchain_build.XXXXXX")
    trap 'rm -rf "$W"' EXIT
    build_round "$SEED/spp_frontend.jvb" "$SEED/core.jvb" "$W/r1"
    if [ "$CHECK" = 0 ]; then
        install_round "$W/r1"
        exit 0
    fi
    build_round "$W/r1/spp_frontend.jvb" "$W/r1/core.jvb" "$W/r2"
    if same_round "$W/r1" "$W/r2"; then
        install_round "$W/r1"
        echo "fixpoint: round 1 == round 2 (all four programs byte-identical)"
    else
        build_round "$W/r2/spp_frontend.jvb" "$W/r2/core.jvb" "$W/r3"
        same_round "$W/r2" "$W/r3" || {
            echo "build.sh: NO FIXPOINT: round 2 != round 3" >&2; exit 1; }
        install_round "$W/r2"
        echo "fixpoint: round 2 == round 3"
        echo "build.sh: note: the seed is stale (its output differs from the sources' own);" >&2
        echo "          refresh it with: bash toolchain/tools/update_seed.sh" >&2
    fi
    exit 0
fi

# --from-legacy: preprocess/driver.jmvm + gen1 -> core_boot, spp_frontend_boot.
legacy_boot() {
    local src="$1" name="$2" how="$3"
    local cfp="$B/$name.cfp" flat="$B/$name.flat.cfp" out
    rm -f "$cfp" "$flat" "$B/$name.jmvm" "$B/$name.jvb"
    out=$(printf '%s\n%s\n\n' "$src" "$cfp" | ./runfast preprocess/driver.jmvm 2>&1)
    [ -f "$cfp" ] || { echo "build.sh: preprocessing $src failed:" >&2; echo "$out" >&2; exit 1; }
    bash sapl_compiler/tools/resolve_imports.sh "$cfp" > "$flat"
    if [ "$how" = gen1 ]; then
        out=$(printf '%s\n%s\njmvm\n' "$flat" "$B/$name.jmvm" | ./runfast-big sapl_compiler/saplcomp.jmvm 2>&1) || {
            echo "build.sh: compiling $src failed:" >&2; echo "$out" >&2; exit 1; }
        ./jmvm2jvb "$B/$name.jmvm" "$B/$name.jvb" >/dev/null
    else
        out=$(printf '%s\n%s\njvb-legacy\n\n\n\n\n' "$flat" "$B/$name.jvb" | ./runfast-big -q "$B/core_boot.jvb" 2>&1) || {
            echo "build.sh: compiling $src failed:" >&2; echo "$out" >&2; exit 1; }
    fi
    [ -f "$B/$name.jvb" ] || { echo "build.sh: no output for $B/$name.jvb:" >&2; echo "$out" >&2; exit 1; }
    check_jvb_4byte "$B/$name.jvb"
    echo "built $B/$name.jvb ($(wc -c < "$B/$name.jvb" | tr -d ' ') B, 4-byte words)"
}
legacy_boot toolchain/compiler/core_boot.spp core_boot gen1
legacy_boot toolchain/frontend/spp_frontend_boot.spp spp_frontend_boot core_boot
for t in $TOOLS; do
    compile_spp "$B/spp_frontend_boot.jvb" "$B/core_boot.jvb" "${t#*:}" "$B" "${t%%:*}" strict
    echo "built $B/${t%%:*}.jvb ($(wc -c < "$B/${t%%:*}.jvb" | tr -d ' ') B, 4-byte words)"
done
