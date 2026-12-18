# vm/ — the JMVM from readable sources

Until 11 October 2026 the VM was one file of 3,129 lines with 52 `#if`s
(`vm.cpp`). Now it is split into parts and the dispatch loop is generated.
Since 12 October 2026 `vm.cpp`, the loader (`parser*.cpp`) and the headers
live here too, no longer in the repo root. The plan and how it went are in
[docs/2026-10-11_vm_uit_leesbare_bronnen_plan.md](../docs/2026-10-11_vm_uit_leesbare_bronnen_plan.md).

## What is where

| file | what |
|---|---|
| `vm.cpp` | includes the parts below in a fixed order: one translation unit (computed goto needs all labels in one function; the helpers must be inlinable in the loop) |
| `values.h` … `rs_entry.h` | the parts: values and tags, `makeCode`, the global state, faults, heap and GC, metadata, arrays, the loop, the loader, the REPL entry point (see the head of `vm.cpp`) |
| `loop.h` | `runLoop`: the start (the state of a run) and the `#include` of the generated loop |
| `instr/*.c` | **the bodies of the instructions**, plain C, each after `//@ <c-label>` or `//@ aux <Enum>`; the order is in `instr/order.txt` |
| `instructions.tab` | **the instruction table**: number, names, kinds of operands and flags of every instruction (explained in its head) |
| `generate.cfp` | the generator, in Sapl; `generate.jmvm`/`.jvb` compiled and committed |
| `gen/` | **generated, do not edit by hand**: opcodes, lengths, names, kinds of operands, the jump table and the loop in each form |
| `dispatch_musttail.h`, `dispatch_goto.h`, `dispatch_switch.h` | the three forms of the loop: `next`, the rewriting in `makeCode`, which generated files the loop includes. musttail: every instruction a function of its own (`vm/gen/dispatch_pre_musttail.inc`), the default since 24 October 2026 |
| `dispatch_default.h` | picks musttail if the compiler supports it (Clang), otherwise goto; used by `run`, `runfast`, `run-loadcode`, `rs-driver`, `runfast-big` |
| `variant/*.h` | **one file per build**: the form, counters, profile, debug (the Makefile picks one with `-include`) |
| `main_run.cpp`, `main_rsdriver.cpp` | the programs: the ordinary VM, and `rs-driver` for the REPL in Sapl |
| `simtypes.h`, `parser.h` | the types of cells, functions and constructors; the interface of the loader |
| `parser.cpp` | the loader: the `.jvb` reader (at the bottom) and `instructionnames[]`; in every build |
| `parser_text.cpp` | the text reader for `.jmvm`, only in `jmvm2jvb` (and the tool wasm) |
| `parser_convert.cpp` | a `.jmvm` without a matching `.jvb`: calls `./jmvm2jvb` (the native VM) |
| `parser_no_text.cpp` | the alternative without text, for the VM wasm of WebSapl |
| `printdebug.cpp` | the readable instruction dump for the debug builds |
| `tools/` | the safety net for restructuring: comparing, measuring, regression (`tools/README.md`) |

The generator also writes a block of Sapl into `laadformaat/link.cfp` (the
REPL's linker), `sapl_compiler/jvb_asm.cfp` (gen1's assembler) and
`lib/codehash.spp`, between `// === BEGIN GEGENEREERD` and
`// === EINDE GEGENEREERD ===`. Those blocks and markers are still Dutch: they
belong to those files and are translated with them.

## Adding or changing an instruction

1. **A line in `instructions.tab`**, with a new number at the end (the
   numbers are the ABI of `.jvb` and `.jmvm`; an existing number never
   changes). For an `_AUX` subcode: an `aux` line.
2. **The body** in the right file in `instr/`, after `//@ <c-label>` (or
   `//@ aux <Enum>`). It ends with `next;`, or for `_AUX` with `break;` (then
   `next` follows after the frame).
3. **The text form, still by hand:**
   - `instructionnames[]` in `parser.cpp` and `readInstruction` in
     `parser_text.cpp` (the text reader);
   - the text form in `../laadformaat/jvb2jmvm.cpp`;
   - the mnemonic gen1 writes (`../sapl_compiler/stage5_codegen.cfp`);
   - with `@own` also `jaEigen_<ENUM>` in `../sapl_compiler/jvb_asm.cfp`.
4. `bash vm/generate.sh`, then `bash vm/generate.sh --check`. That also
   checks that `instructionnames` matches the table.
5. The rebuild recipes and checks from `../CLAUDE.md`:
   - gen1 (fixpoint), `saplcomp_module`, `retagcomp` and the REPL;
   - `test_asm.sh`, `test_chunk_asm.sh` and `test_retagcomp_jvb.sh`;
   - `vm/tools/regression.sh` against `main`.

## Retiring an instruction

A number is never freed (the ABI of `.jvb` and `.jmvm`). Set the c-label in
its line to `-` (like FDIV, 46, since 18 October 2026) and remove the body
from `instr/`. The generator then makes no length (makeCode and the linker
refuse the opcode), no mnemonic for gen1's assembler, and the safety net
`retired` in the jump table. The name stays in `instructionnames[]` (the
check requires it); make `makeInstruction` in `parser_text.cpp` turn it
into an error, otherwise the instruction silently disappears from a text.
Then the same rebuild recipes as above, steps 4 and 5.

## Superinstructions

Since 1 November 2026 (`instr/super.c`, report
`../docs/2026-10-31_proef_superinstructies.md`) `makeCode` rewrites, at load
time, the first opcode of seven fixed patterns into a superinstruction, such as
`load k; eval; store k` -> `eval_local`. The instructions after it stay:
for whoever jumps there, and for the slow case, which simply continues in
the original code. In the table they have a c-label starting with `fu_`:
the generator gives them a body and a name (for traces), but no length and
no text form, so they cannot occur in a file. The code hash (`dynamics.h`)
translates them back (`jmvmWithoutSuper` in `makecode.h`).
`JMVM_FUSE=off` turns them off (when hunting for a bug, or to measure);
`JMVM_FUSE=eval_local,load2` turns only those on. In wasm
`JMVM_FUSE_DEFAULT` applies (set when building, by default all seven).
A new superinstruction: a free or retired opcode with an `fu_` label,
the body in `instr/super.c`, the pattern and the back-translation in `makecode.h`.

## Running the generator

```bash
bash vm/generate.sh             # update vm/gen/ and the generated blocks
bash vm/generate.sh --check     # does everything match the table and the bodies?
bash vm/tools/genvm_update.sh   # update the generator VM (after a green regression)
./compile vm/generate.cfp       # after a change to the generator itself
```

The generator runs on `vm/tools/genvm`, a copy of a good `runfast`, not in
git. That way a broken new VM cannot break its own generator. If `genvm` is
missing (a fresh clone), `genvm_update.sh` makes it.

## Adding a variant

A new file in `variant/` (copy an existing one). In it, pick the form
(`#include "../dispatch_default.h"`, `"../dispatch_musttail.h"`,
`"../dispatch_goto.h"` or `"../dispatch_switch.h"`) and set the
macros `VM_COUNTS`, `VM_COUNT_*`, `VM_PROFILE`, `VM_HOOK_PROFILE` and
`VM_DEBUG`. Then a target in the Makefile with `-include vm/variant/<name>.h`,
and the target in the list of `vm/tools/compare_variants.py` too.
