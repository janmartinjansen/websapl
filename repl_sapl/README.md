# repl_sapl/ — the REPL in Sapl

Started as a feasibility trial; since 8 October 2026 it is **the** REPL, everywhere
(the terminal through `./rs-driver repl_sapl/build/mini_repl.jmvm`, the Workbench,
WebSapl and the notebook mode `:nb`). This folder has the code and the build
(`build_mini_repl.sh`, `build/`). The user documentation, the
REPL tests (`repl/tests/`), the session prelude (`repl/repl_prelude.cfp`) and
`repl/stddyn.cfp` are in `../repl/`. See
[docs/2026-10-07_repl_in_sapl_plan.md](../docs/2026-10-07_repl_in_sapl_plan.md),
step 0 and §8 (the results).

From the repository root:

```bash
# Since 5 December 2026 the REPL compiles with Toolchain v2 (toolchain/frontend/
# session_lib.spp, session_tc.spp, toolchain/compiler/chunk_lib.spp); the flat
# legacy compilers (make_flat.sh) are only used by the old spikes below.
bash repl_sapl/make_flat.sh            # flat compilers (without #import and start) in repl_sapl/gen/
# the interface of the REPL prelude (once):
G=repl_sapl/gen/prelude; mkdir -p $G
bash sapl_compiler/tools/resolve_imports.sh repl/repl_prelude.cfp > $G/prelude.cfp
printf "$G/prelude.cfp\n$G/prelude.pp.cfp\nl\n" | ./runfast preprocess/driver.jmvm
printf "$G/prelude.pp.cfp\n$G/prelude.defs.txt\ndefs\n\n\n" | ./runfast sapl_compiler/saplcomp_module.jmvm

# spike 1: preprocess N lines and compile them as a separate chunk, in one program
printf 'repl_sapl/spike_compile.spp\nrepl_sapl/spike_compile.cfp\n\n' | ./runfast preprocess/driver.jmvm
./compile repl_sapl/spike_compile.cfp && echo 201 | ./runfast repl_sapl/spike_compile.jmvm

# spike 2 (loading each chunk with lookup "@load:path") was removed on 11 October
# 2026, together with the old loader in C; the REPL links its chunks in
# Sapl (laadformaat/link.cfp, lookup "@install:<bytes>").

# the REPL in Sapl (see the header of mini_repl.spp); builds repl_sapl/build/ (committed)
bash repl_sapl/build_mini_repl.sh
./run-loadcode repl_sapl/build/mini_repl.jmvm
# step 6: the same entry as in WebSapl (pausing at readLine)
make rs-driver && ./rs-driver repl_sapl/build/mini_repl.jmvm
bash repl_sapl/run_tests.sh rs-driver
node websapl/tools/rs_repl_test.js     # in the WebSapl worker
bash repl_sapl/run_tests.sh     # all REPL tests (repl/tests/*.in and repl_sapl/tests/*.in) against their .expected
node websapl/tools/notebook_nb_test.js   # the notebook mode (`:nb`) in the WebSapl worker
```

The notebook mode (`:nb path`, 8 October 2026,
`docs/2026-10-08_notebook_in_sapl_plan.md`): the file describes the whole
notebook (`@@mode`, `@@def <cell>`, `@@expr <cell> <n>`; `notebook_core.js`'s
`generateNbInput` writes it, `parseNbOutput` reads the output). Each group
of cells is a chunk in the session; only what changed, and what depends on
it, is compiled and loaded again. See the header of the
notebook mode in `mini_repl.spp`.

`make run-loadcode` was an experimental VM build (`-DLOAD_CODE_EXPERIMENT`)
in which a running program can put a separate chunk after its own code
(now `lookup "@install:<bytes>"`). Since 11 October 2026 every build can do that,
and `run-loadcode` is the same as `run`; the target stays for the scripts.
