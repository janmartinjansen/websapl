# vm/tools — the safety net for restructuring the VM

Phase 0 of [docs/2026-10-11_vm_uit_leesbare_bronnen_plan.md](../../docs/2026-10-11_vm_uit_leesbare_bronnen_plan.md).
Run everything from the repo root.

## `compare_variants.py`: is it a pure move?

```bash
python3 vm/tools/compare_variants.py                # working tree against HEAD, all variants (~30 s)
python3 vm/tools/compare_variants.py --ref main     # against another commit
python3 vm/tools/compare_variants.py --variants runfast,wasm
python3 vm/tools/compare_variants.py --no-wasm
python3 vm/tools/compare_variants.py --rename map.txt --ignore-strings
```

The script makes a temporary `git worktree` of the reference. Then it
builds every variant in both trees and compares, per variant:

- **the preprocessed text** (`-E -P`, all source files concatenated);
- **the object code per function** (`-c`, `objdump -d -r`).

In the object code, what shifts without the code changing is removed first:

- addresses, and the symbol name `objdump` puts at an address;
- the numbers of local labels (`lJTI13_0`, `GCC_except_table22`,
  `__MergedGlobals.95`, ...);
- with wasm: the indexes a relocation fills in, and the numbered labels
  in the comments (`# down to label583`).

Natively, string literals (`l_.str.20`, `l_str.93`) are replaced by their
**contents**, so a changed message does show up. With wasm they are only
left out by number. So a changed string does not show up in wasm; natively
it does. Functions whose names differ only by a sequence number
(`__cxx_global_array_dtor.3`) are compared as a group, by contents.
What remains are the instructions, the relocations to real names and the
constants.

For a pure rename (the English translation of 5 December 2026):

- `--rename FILE`: lines `old new`; the identifiers are renamed in the
  reference's object code (also inside C++ mangled names) before comparing.
- `--ignore-strings`: string literals compare as `"<str>"`, so translated
  messages do not count. A function whose literal changed length can still
  differ (the length is a constant in the code).

The script takes the variants from the tree itself:
- `make -n -B <target>` for every Makefile target;
- the first `em++` line of `websapl/tools/build_wasm.sh` for `wasm`.

If the Makefile changes, the script follows automatically.

Result per variant:

| status | meaning |
|---|---|
| `equal` | text and object code identical |
| `object code equal` | text different (e.g. code moved to another file), object code per function identical |
| `different` | a function changed, is gone or is new; those are listed |

With `different` and `error` the exit code is 1.

Limitation: the script compares the code (the text sections), not the constant
data tables. If only a table changes (like the one in `vm/gen/operands.inc`),
the script sees that only in the preprocessed text; the functional
checks must then cover it.

Checked on 11 October 2026:
- HEAD against HEAD: all 12 variants `equal`;
- one unused function added: in every variant only `new: vmLayoutControle`;
- `SLC` → `SL` in `pushc`: only `changed: runLoop`, also in wasm;
- a changed printf text in `main`: natively `changed: _main`;
- `pc += 2` to `pc += 3` in one body (12 October 2026): `changed: runLoop` in
  goto, switch and wasm. Until that day the script wrongly said
  `identical` here: it masked all hex numbers, including the constants in
  instructions. Now it reads objdump with `--no-print-imm-hex` (constants
  in decimal); only addresses are masked. Checked again: steps
  1d, 2b (enums) and 4 stay identical in object code.

## `ab_measure.py`: does it cost time?

```bash
python3 vm/tools/ab_measure.py OLD NEW --gen1          # 7 rounds, all 13 benchmarks + gen1
python3 vm/tools/ab_measure.py OLD NEW -n 21 fib eval
```

The script runs A and B in turn and reports per benchmark the minimum and
the median. It also checks that both binaries give the same `res:`.
For `gen1` that is the same output of gen1 compiling itself.

A difference only means something next to the **noise floor**. To measure
it, run the old binary against a control build: the old `vm.cpp` with one
unused `noinline` function added. See the baseline in the plan, §3, phase 0.
If `compare_variants.py` says the object code is identical, the loop itself
does not change. The layout can still shift when a function before it grows
or shrinks: that is why the Makefile builds with `-falign-functions=64`.
Without that flag a smaller `makeCode` made `sort` 2-3% slower on 12 October
2026, with byte-identical code of `runLoop`.

This measures native code. WebSapl runs the switch form as wasm in V8, and
there the same change can turn out very differently: also measure warm with
`websapl/tools/wasm_ab_meting/` (README there).

## `regression.sh`: the same output as the reference?

```bash
git worktree add --detach /tmp/ref main && (cd /tmp/ref && make run runswitch runfast runswitchfast run-loadcode rs-driver runswitch-debug jmvm2jvb jvb2jmvm)
bash vm/tools/regression.sh /tmp/ref ref.log
bash vm/tools/regression.sh . new.log
diff ref.log new.log        # empty = equal
```

The script runs the regression of CLAUDE.md in one tree and writes all
output to one log, with the times and the temporary paths removed (~1 minute).
That is:

- `allcompile`/`allrun`, and the shas of the compiled benchmarks;
- the same for the annotated set;
- the `sapl_compiler/test_*.cfp`;
- the load checks;
- the fault checks;
- the REPL checks, also with `rs-driver` and `JMVM_NO_JVB=1`.

It does not run two checks:

- `check_bootstrap`: run it separately;
- the WebSapl checks: those use the wasm in `websapl/engine/`.

It recompiles the `sapl_compiler/test_*.cfp`, and their committed
`.jmvm`s differ from what gen1 makes now. Put them back afterwards
with `git checkout -- sapl_compiler/test_*.jmvm`.

## `check_english.sh`: Dutch left in vm/?

```bash
bash vm/tools/check_english.sh        # count per file, exit 1 if any
bash vm/tools/check_english.sh -v     # also the lines
```

A word-list check for the public-repo translation (phase 3). The lines that
are Dutch on purpose (the Sapl blocks the generator writes into other files)
are allowed in the script itself.
