#!/bin/bash
# Refresh toolchain/seed/ (spp_frontend.jvb, core.jvb) from the current sources.
#
# A new seed is accepted only when both checks pass:
#   1. self-reproduction: toolchain/build.sh (seed route) reaches a fixpoint,
#      and the candidate (toolchain/build/) rebuilds itself byte for byte;
#   2. the independent GHC route (toolchain/tools/check_seed_ghc.sh) produces
#      exactly the candidate.
# Then the candidate is copied to toolchain/seed/ and SEED.md is rewritten.
#
# Options:
#   --from-legacy  build the candidate with the legacy route (first seed only)
#   --no-ghc       skip check 2 (the seed is then marked as not GHC-checked;
#                  do not export such a seed to the public repository)
set -euo pipefail
cd "$(dirname "$0")/../.."

BUILD_OPT=""
GHC=1
for a in "$@"; do
    case "$a" in
        --from-legacy) BUILD_OPT=--from-legacy ;;
        --no-ghc) GHC=0 ;;
        *) echo "update_seed.sh: unknown option $a" >&2; exit 2 ;;
    esac
done

echo "== 1. build the candidate"
bash toolchain/build.sh $BUILD_OPT
if [ -n "$BUILD_OPT" ]; then
    # The legacy route has no fixpoint check of its own: rebuild once with the
    # candidate itself and require identical bytes.
    W=$(mktemp -d "${TMPDIR:-/tmp}/update_seed.XXXXXX")
    trap 'rm -rf "$W"' EXIT
    mkdir -p "$W/seed"
    cp toolchain/build/spp_frontend.jvb toolchain/build/core.jvb "$W/seed/"
    mkdir -p "$W/keep"; cp toolchain/build/*.jvb "$W/keep/"
    SEED_SAVE=""
    if [ -d toolchain/seed ]; then SEED_SAVE="$W/oldseed"; cp -R toolchain/seed "$SEED_SAVE"; fi
    mkdir -p toolchain/seed; cp "$W/seed/"*.jvb toolchain/seed/
    if ! bash toolchain/build.sh > "$W/rebuild.log" 2>&1 || grep -q "seed is stale" "$W/rebuild.log"; then
        cat "$W/rebuild.log" >&2
        rm -rf toolchain/seed; [ -n "$SEED_SAVE" ] && cp -R "$SEED_SAVE" toolchain/seed
        echo "update_seed.sh: the legacy-built candidate does not reproduce itself" >&2; exit 1
    fi
    for n in rtb_tool codegen spp_frontend core; do
        cmp -s "$W/keep/$n.jvb" "toolchain/build/$n.jvb" || {
            rm -rf toolchain/seed; [ -n "$SEED_SAVE" ] && cp -R "$SEED_SAVE" toolchain/seed
            echo "update_seed.sh: $n differs after self-rebuild" >&2; exit 1; }
    done
fi

if [ "$GHC" = 1 ]; then
    echo "== 2. independent GHC route"
    bash toolchain/tools/check_seed_ghc.sh --against toolchain/build
    GHC_LINE="yes: toolchain/tools/check_seed_ghc.sh reproduced all four programs byte for byte"
else
    GHC_LINE="NO (--no-ghc): do not export this seed"
fi

echo "== 3. install the seed"
mkdir -p toolchain/seed
cp toolchain/build/spp_frontend.jvb toolchain/build/core.jvb toolchain/seed/
commit=$(git rev-parse --short HEAD 2>/dev/null || echo unknown)
dirty=""; [ -n "$(git status --porcelain -- toolchain ":!toolchain/seed" 2>/dev/null)" ] && dirty=" (with uncommitted changes in toolchain/)"
cat > toolchain/seed/SEED.md <<EOF
# Toolchain v2 seed

\`spp_frontend.jvb\` and \`core.jvb\` are the two programs that start the build of
Toolchain v2 (\`bash toolchain/build.sh\`). They are compiled Sapl+ (JMVM
bytecode): the seed builds the four v2 programs from source, the result builds
them again, and the two rounds must be byte-identical.

Do not edit or replace these files by hand. Refresh them with
\`bash toolchain/tools/update_seed.sh\`, which accepts a new seed only if it
reproduces itself and (in the private repository) the independent GHC route
reproduces it too.

| | |
|---|---|
| Made | $(date +%Y-%m-%d) |
| From sources at commit | \`$commit\`$dirty |
| \`spp_frontend.jvb\` | $(wc -c < toolchain/seed/spp_frontend.jvb | tr -d ' ') B, sha256 \`$(shasum -a 256 toolchain/seed/spp_frontend.jvb | cut -c1-64)\` |
| \`core.jvb\` | $(wc -c < toolchain/seed/core.jvb | tr -d ' ') B, sha256 \`$(shasum -a 256 toolchain/seed/core.jvb | cut -c1-64)\` |
| Self-reproduction | yes (\`toolchain/build.sh\`: round 1 == round 2) |
| GHC route | $GHC_LINE |
EOF
echo "update_seed.sh: seed installed in toolchain/seed/"
cat toolchain/seed/SEED.md
