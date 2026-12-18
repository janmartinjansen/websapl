#!/bin/bash
# build_site.sh -- builds everything the WebSapl site needs that is not a
# source file: the compilers as .jvb, the VM and the jvb tool as wasm (emsdk),
# the REPL and its prebuilt modules, the copies of lib/, benchmarks/, ...,
# the incremental Wasm (r2w) runtime, tools, base module and libraries, and
# the file list of the Workbench. From the repository root:
#
#   make vm bootstrap hlite          (once: the VM programs, Toolchain v2, hs2spp)
#   bash websapl/tools/build_site.sh
#
# Then serve websapl/ with any static file server, e.g.
#   python3 -m http.server -d websapl 8000
set -e
cd "$(dirname "$0")/../.."

step() { echo "== $*"; }
need() { [ -e "$1" ] || { echo "build_site: $1 is missing; run: $2" >&2; exit 1; }; }

need runfast "make vm"
need runfast-big "make vm"
need jmvm2jvb "make vm"
need toolchain/build/core.jvb "make bootstrap"
need haskell_lite/hs2spp.jmvm "make hlite"
[ -n "$EMSDK" ] || source ~/emsdk/emsdk_env.sh > /dev/null 2>&1 || true
command -v em++ > /dev/null || { echo "build_site: emsdk is needed for the wasm builds (em++ not found)" >&2; exit 1; }

step "Haskell lite: the Prelude cache"
[ -e haskell_lite/hprelude_types.pack ] || bash haskell_lite/prelude_pack.sh
step "the VM and the jvb tool as wasm"
bash websapl/tools/build_wasm.sh
step "the r2w runtime"
bash websapl/tools/build_r2w_runtime.sh
step "the REPL and its prebuilt modules"
bash repl_sapl/build_mini_repl.sh
step "the copies in websapl/"
node websapl/tools/sync_from_repo.js --available
step "the r2w compiler tools, base module and libraries"
bash websapl/tools/build_r2w_tools.sh
bash websapl/tools/build_r2w_nb_base.sh
node websapl/tools/build_r2w_libs.js
step "the file list of the Workbench"
node websapl/tools/build_manifest.js
echo "build_site: done; serve websapl/"
