#!/bin/bash
# Builds the REPL in Sapl: repl_sapl/build/mini_repl.jmvm, the interface of the
# REPL prelude in repl_sapl/build/prelude/ and the prebuilt library modules in
# repl_sapl/build/modules/ (committed in the private repository; WebSapl uses a
# copy, see websapl/tools/sync_from_repo.js). Where server/rekenen/ exists, also
# the REPL of the compute server (server/rekenen/build/reken_repl.jmvm).
# Run from the repository root. Rebuild after a change to toolchain/ (the REPL
# contains the Toolchain v2 frontend, typechecker and chunk compiler, through
# toolchain/frontend/session_lib.spp, session_tc.spp and
# toolchain/compiler/chunk_lib.spp) or to repl/repl_prelude.cfp.
set -e
make -s runfast-big run-loadcode jmvm2jvb rs-driver
[ -s toolchain/build/core.jvb ] || bash toolchain/build.sh --no-check
mkdir -p repl_sapl/gen repl_sapl/build/prelude
P=repl_sapl/build/prelude
# The prelude imports nothing (see its header), so it is used as it is, with
# the trailing empty line the old import resolver added.
if grep -q '^#import' repl/repl_prelude.cfp; then
  echo "build_mini_repl: repl/repl_prelude.cfp has an #import; that is not supported here" >&2; exit 1
fi
{ cat repl/repl_prelude.cfp; echo; } > $P/prelude.cfp
# The interface of the prelude, made by Toolchain v2 (like the prelude's code
# in the REPL, so the strictness in the defs matches the code that runs).
printf "$P/prelude.cfp\n$P/prelude.pp.cfp\nnotypecheck\nl\n\n" | ./runfast -q toolchain/build/spp_frontend.jvb > /dev/null
printf "$P/prelude.pp.cfp\n$P/prelude.defs.txt\ndefs\n\n\n\n\n" | ./runfast -q toolchain/build/core.jvb > /dev/null
[ -s $P/prelude.defs.txt ] || { echo "build_mini_repl: the prelude interface failed"; exit 1; }
# Only the names a cell can use: the internal helpers of the display (`pv*`)
# and the lifted pattern functions (`__pat_l_*`) are called by the prelude
# itself. Every cell compiles against this interface, so each line costs time
# in every cell, and these names are not reserved this way.
grep -v -E '^(pv[A-Z]|__)' $P/prelude.defs.txt > $P/prelude.defs.tmp && mv $P/prelude.defs.tmp $P/prelude.defs.txt
# Toolchain v2 (toolchain/saplc) builds the REPL, and the REPL compiles cells
# with Toolchain v2 too. A compile error stops the script.
rm -f repl_sapl/build/mini_repl.jmvm
cout=$(./toolchain/saplc repl_sapl/mini_repl.spp -t jmvm-legacy -o repl_sapl/build/mini_repl.jmvm --no-typecheck -q 2>&1)
[ -s repl_sapl/build/mini_repl.jmvm ] || { echo "build_mini_repl: compiling the REPL failed"; echo "$cout" | head -5; exit 1; }
echo "success, output written to repl_sapl/build/mini_repl.jmvm"
# The binary load format next to it (the loader uses it only when it belongs
# to this .jmvm).
./jmvm2jvb repl_sapl/build/mini_repl.jmvm

# The REPL of the compute server (server/rekenen/, private repository only):
# the same REPL with server/rekenen/reken_uitbreiding.spp in it (its imports at
# the line EXTENSION-IMPORTS, the rest in place of the block between
# BEGIN/END EXTENSION). A build of its own, so that what only the compute
# server needs is not in the REPL of WebSapl.
if [ -f server/rekenen/reken_uitbreiding.spp ]; then
python3 - <<'PY'
s = open('repl_sapl/mini_repl.spp').read()
u = open('server/rekenen/reken_uitbreiding.spp').read()
imps = ''.join(l + '\n' for l in u.split('\n') if l.startswith('import '))
rest = '\n'.join(l for l in u.split('\n') if not l.startswith('import '))
assert s.count('// EXTENSION-IMPORTS') == 1 and s.count('// BEGIN EXTENSION') == 1 and s.count('// END EXTENSION') == 1, 'markers in mini_repl.spp'
s = s.replace('// EXTENSION-IMPORTS', imps + '// EXTENSION-IMPORTS', 1)
a = s.index('// BEGIN EXTENSION'); b = s.index('// END EXTENSION')
s = s[:a] + rest + '\n' + s[b:]
open('repl_sapl/gen/reken_repl.spp', 'w').write(s)
PY
mkdir -p server/rekenen/build
rm -f server/rekenen/build/reken_repl.jmvm
cout=$(./toolchain/saplc repl_sapl/gen/reken_repl.spp -t jmvm-legacy -o server/rekenen/build/reken_repl.jmvm --no-typecheck -q 2>&1)
[ -s server/rekenen/build/reken_repl.jmvm ] || { echo "build_mini_repl: compiling the compute server's REPL failed"; echo "$cout" | head -5; exit 1; }
./jmvm2jvb server/rekenen/build/reken_repl.jmvm
fi

# Prebuilt chunks: the modules of the standard library and the output layer of
# the notebook, compiled in a session and written with :prebuild to
# repl_sapl/build/modules/. An import loads such a chunk when its source is
# still the same (the index keeps length and hash), instead of compiling it.
rm -rf repl_sapl/build/modules
mkdir -p repl_sapl/build/modules
printf '@@mode any\n' > repl_sapl/gen/prebuild_nb.txt
pb=$(printf ':nb repl_sapl/gen/prebuild_nb.txt\n:import "lib/list.spp" as L\n:import "lib/text.spp" as T\n:import "lib/stats.spp" as S\n:import "lib/csv.spp" as C\n:import "lib/plot.spp" as P\n:import "lib/values.spp" as W\n:import "haskell_lite/hprelude.spp" as HP\n:prebuild repl_sapl/build/modules\nquit\n' | ./run-loadcode repl_sapl/build/mini_repl.jmvm 2>&1)
# "prebuilt in" is the REPL's own message.
echo "$pb" | grep -q "prebuilt in" || { echo "build_mini_repl: prebuild failed:"; echo "$pb" | grep -i "fout\|error" | head -5; exit 1; }
# Without the output layer or the prelude schemes in the index everything still
# works, but every notebook run compiles the output layer again (~280 M
# instructions per run).
for k in @glue @prelude; do grep -q "^$k " repl_sapl/build/modules/index.txt || { echo "prebuild: $k missing in the index"; echo "$pb" | grep -i "fout\|error\|unknown" | head -5; exit 1; }; done
echo "prebuilt: $(wc -l < repl_sapl/build/modules/index.txt | tr -d ' ') chunks"
