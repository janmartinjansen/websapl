# Toolchain v2 (`toolchain/`)

Clean, modular, English-only Sapl+ compiler toolchain built in complete isolation from legacy tools (`sapl_compiler/`, `preprocess/`, `haskell_lite/`, `experiments/sapl2c/`, `websapl/`, `repl_sapl/`).

See [`docs/2026-12-03_toolchain_v2_plan.md`](../docs/2026-12-03_toolchain_v2_plan.md) for the full design rationale and phased roadmap (Phases 0–6 complete).

---

## Directory Layout

- `saplc` — Unified executable CLI driver across `.cfp`, `.spp`, `.hs`, `.rtb`, `.retag`, and `.retag.txt`.
- `common/`
  - `containers.spp` — Balanced AVL `StrMap`/`CharsMap`, binary-trie `IntMap`, `Opt`, list helpers.
  - `text.spp` — Chunk-list `Buf` string builder, mangling, escaping, LEB128 encoders.
  - `cli.spp` — `sysArg` (`syscall 10`) CLI argument helpers (`TcCli`).
- `ir/`
  - `retag_ast.spp` — Canonical Retag AST + RTB2 `extArities` & primitive `kindHints`.
  - `rtb_read.spp` / `rtb_write.spp` — Binary Retag (`RTB1` v1 + v2) reader and writer.
  - `retag_text.spp` — `.retag.txt` parser and pretty-printer for debugging/interop.
  - `rtb_tool.spp` — CLI/stdin utility (`encode` | `decode` | `roundtrip`).
  - `retag_opt.spp` — Consolidated 5-pass in-memory Retag optimizer (`--opt`, `--opt-all`).
- `frontend/`
  - `spp_ast.spp`, `spp_lex.spp`, `spp_parse.spp`, `spp_modules.spp`, `spp_typecheck.spp`, `spp_desugar.spp` — Single-parse Sapl+ frontend with Hindley-Milner inference, type-directed `==`/`!=` lowering, `.cfp` import provenance tracking, and RTB2 kind hints.
  - `spp_frontend_lib.spp`, `spp_frontend_boot.spp`, `spp_frontend.spp` — Library + boot entrypoint without `sysArg` (used only by the GHC check, see below) + `sysArg`/`main` CLI entrypoint.
  - `hs_adapter.sh` — Adapter wrapping `haskell_lite/hs2spp`.
- `compiler/`
  - `vm_tables.spp` — Generated opcode/aux/syscall tables from [`vm/instructions.tab`](../vm/instructions.tab).
  - `vm_ir.spp` — Structured `VmInstr` bytecode IR.
  - `vm_codegen.spp` — Unified whole-program + incremental chunk VM codegen over `VmInstr` and `CharsMap` scopes.
  - `vm_jvb.spp` / `vm_text.spp` — Direct `.jvb` binary encoder (`32-bit` safe) and `.jmvm` text printer.
  - `core_parse.spp`, `core_passes.spp` — `.cfp` parser + strictness/bool/lifting/retag passes.
  - `core_lib.spp`, `core_boot.spp`, `core.spp` — Unified compiler library + Stage-1 bootstrap + `sysArg`/`main` CLI entrypoint.
- `backend/`
  - `low_ir.spp` — Structured `LowExpr` / `AllocPrim` / `NodeAdm` / `LowStm` IR, worklist return-kind analysis, liveness, and heap-check coalescing.
  - `emit_c.spp` — Clean structural C emitter targeting `experiments/sapl2c/rt.h`.
  - `emit_wasm.spp` — Direct binary WebAssembly emitter (`mk`, `mt`, Safari trampoline, `R2W_INCR`).
  - `codegen.spp` — `sysArg`/`main` CLI entrypoint for C and Wasm emission.
- `tools/`
  - `gen_vm_tables.py` — Generates/checks `toolchain/compiler/vm_tables.spp` against `vm/instructions.tab`.
  - `bench_compare.py` — Automated compile-time, size, and runtime benchmark suite vs. legacy tools.
  - `lsp_check.py` — JSON LSP diagnostics and inferred-signature wrapper over `spp_frontend.jvb --check-only`.
- `tests/` — Master test harness (`run_all.sh`) and 6 sub-suites (`test_vm_cli.sh`, `test_rtb.sh`, `test_low_ir.sh`, `test_spp_frontend.sh`, `test_vm_backend.sh`, `test_cli.sh`).

---

## Building & Testing

```bash
# Build from the committed seed (toolchain/seed/), with a fixpoint check
bash toolchain/build.sh

# Full parity & regression suite across all 6 test suites
bash toolchain/tests/run_all.sh

# Verify opcode table sync against vm/instructions.tab
python3 toolchain/tools/gen_vm_tables.py --check
```

---

## Bootstrapping

v2 builds itself; no legacy tool is involved.

- **Seed:** `toolchain/seed/spp_frontend.jvb` and `toolchain/seed/core.jvb` (committed,
  provenance in [`seed/SEED.md`](seed/SEED.md)).
- **`bash toolchain/build.sh`:** round 1, the seed builds the four programs (`rtb_tool`,
  `codegen`, `spp_frontend`, `core`) from their `.spp` sources, typechecked (a type error
  stops the build); round 2, the result builds them again. The two rounds must be
  byte-identical. If a source change alters the compiler's own output, a third round must
  equal the second and the seed is reported as stale. `--no-check` stops after round 1.
- **`bash toolchain/tools/update_seed.sh`:** refreshes the seed. It accepts a candidate only
  if it reproduces itself **and** the independent GHC route reproduces it.
- **`bash toolchain/tools/check_seed_ghc.sh`** (private repository only; needs GHC):
  1. GHC builds the legacy gen1 as Haskell (`sapl_compiler/saplcomp_typed.hs`);
  2. it compiles `core_boot` (from `compiler/core_boot.spp`, made plain Sapl by the v2
     frontend);
  3. `core_boot` compiles `spp_frontend_boot`;
  4. those two build the four programs, which must equal `toolchain/build/` byte for byte.
- **`bash toolchain/build.sh --from-legacy`:** the old route (`preprocess/driver.jmvm` +
  gen1). Kept in the private repository as an emergency route only.

## Quickstart (`toolchain/saplc`)

```bash
# Run a .cfp or .spp program on JMVM (no intermediate files left in source dir)
./toolchain/saplc benchmarks/fib.cfp --run
./toolchain/saplc preprocess/tests/conspat_basic.spp --run

# Compile to a native binary (via clang, else zig cc) and pass CLI args via sysArg
./toolchain/saplc my_cli.spp --target=native --run -- alpha beta

# Cross-compile with Zig (Linux, Windows, WASI); see docs/2026-12-06_zig_toolchain.md
./toolchain/saplc my_cli.spp --target=native --zig=x86_64-linux-musl -o my_cli

# Compile to direct Wasm (.wasm + sibling .json) with optimizations
./toolchain/saplc benchmarks/eval2.cfp --opt --target=wasm -o /tmp/eval2.wasm

# Legacy-compatible VM / C output preserving "res: " prefix
./toolchain/saplc benchmarks/fib.cfp --target=jvb-legacy -o /tmp/fib_leg.jvb
./toolchain/saplc benchmarks/fib.cfp --target=c-legacy -o /tmp/fib_leg.c

# Haskell-lite (.hs) -> native or VM
./toolchain/saplc haskell_lite/tests/ok/types/g01_let_poly.hs --target=native --run

# Link separately compiled modules on Retag level (merge, prune from the root, compile)
./runfast-big -q toolchain/build/core.jvb -- a.retag.txt b.retag.txt -o prog.jvb --target=jvb-legacy --link=start

# Typecheck-only JSON diagnostics for editors/LSP
python3 toolchain/tools/lsp_check.py my_module.spp
```

---

## Benchmark Summary (v2 vs. Legacy, median of 2 runs)

Measured via `python3 toolchain/tools/bench_compare.py --runs=2`:

### Compile-Time Latency

| Stage | Input | Legacy (ms) | Toolchain v2 (ms) | Speedup |
|---|---|---:|---:|---:|
| Sapl+ frontend | `emit_wasm.spp` | 882.1 | 288.4 | **3.06x** |
| Core -> `.jvb` | `eval2.cfp` | 85.9 | 42.8 | **2.00x** |
| Core -> `.jvb` | `prolog.cfp` | 28.0 | 13.4 | **2.09x** |
| Core -> `.jvb` | `core_boot.flat.cfp` | 1504.2 | 679.0 | **2.22x** |
| Low-IR -> `.wasm` (`mk`) | `eval2.rtb` | 98.2 | 64.6 | **1.52x** |
| Low-IR -> `.wasm` (`mt`) | `eval2.rtb` | 125.5 | 86.7 | **1.45x** |
| Low-IR -> `.wasm` (`mk`) | `gen1.rtb` | 570.0 | 416.1 | **1.37x** |
| Low-IR -> `.wasm` (`mt`) | `gen1.rtb` | 830.5 | 635.4 | **1.31x** |

### Artifact & Runtime Metrics

- **Compiler binaries:** Legacy WebSapl suite = 7 files / 4,604,859 B (`driver.jvb`, `typecheck.jvb`, `saplcomp.jvb`, `saplcomp_module.jvb`, `retagcomp.jvb`, `sapl2c.jvb`, `jvbtool.wasm`); v2 full suite = 4 files / 4,390,552 B (`spp_frontend.jvb`, `core.jvb`, `codegen.jvb`, `rtb_tool.jvb`; excluding CLI-only `rtb_tool.jvb` = **4,087,180 B**).
- **4-byte word safety:** `build.sh` enforces `od -j8 -N4` word size == `4` on all built `.jvb` binaries so every binary remains WebSapl-loadable.
- **`--opt` impact (selected VM counters):** `queens` instructions `145,699,223 -> 141,158,133`; `eval2` instructions `425,747,273 -> 419,956,564`; `primes` allocations `25,356,784 -> 25,308,166`; `prolog` allocations `20,626,499 -> 20,597,669`.

---

## Cutover Criteria & Checklist

Legacy scripts remain untouched until explicit cutover. All three consumer surfaces have verified compatibility seams in `toolchain/`:

### 1. Root CLI Wrappers (`./compile`, `./compile-spp`, `./compile-hs`, `./compile-retag`)
- **Criteria (met):** Parity across all 13 benchmarks (`test_low_ir.sh`, `test_vm_backend.sh`), all 48 positive + negative `.spp` tests (`test_spp_frontend.sh`), and `.hs` samples (`test_cli.sh`).
- **Migration:** Delegate invocations to `toolchain/saplc`, mapping default `"res: "` expectations explicitly via `--target=jvb-legacy` / `--target=c-legacy` where downstream scripts grep for `res:`.

### 2. REPL (`repl_sapl/build_mini_repl.sh`)
- **Criteria (met):** `core.jvb` supports `defs`, `typedefs`, `chunk-jvb`, and `chunk-jmvm` with external `.defs`/`.typedefs`/CAF inputs (`test_vm_backend.sh` Section 5 & `test_cli.sh` Section 5).
- **Migration:** Replace `preprocess/driver.jmvm` with `spp_frontend.jvb`, replace `saplcomp_module.jmvm` + `jmvm2jvb` with `core.jvb` (`--target=defs`, `typedefs`, `chunk-jvb`), and validate `repl_sapl/run_tests.sh` byte/behavior parity.

### 3. Browser WebSapl (`websapl/engine/`)
- **Compat requirements preserved in v2:**
  - Every binary in `toolchain/build/*.jvb` is verified 4-byte (`32-bit` literal safe).
  - Every upgraded tool (`spp_frontend.jvb`, `core.jvb`, `codegen.jvb`) retains its **exact legacy stdin protocol as a fallback** whenever invoked with `0` `sysArg` arguments (matching WebSapl's `worker.js` `feedLine` driver without JS changes).
  - `--target=jvb-legacy` and `--target=c-legacy` preserve `print 4` (`"res: ..."`), and `codegen.spp` covers all browser Wasm modes (`mk`, `mt`, `mk-tr`, `mt-tr`, `mk-mod`, `mt-mod`, `mk-mod-tr`, `mt-mod-tr`).
- **Migration steps:** Copy `spp_frontend.jvb`, `core.jvb`, `codegen.jvb` into `websapl/engine/`, update `worker.js` to dispatch `.spp` check+compile via `spp_frontend.jvb` -> `.rtb` via `core.jvb` -> `.wasm`/`.json` via `codegen.jvb` (eliminating `driver.jvb`, `typecheck.jvb`, `retagcomp.jvb`, `saplcomp_module.jvb`, `sapl2c.jvb`, and `jvbtool.wasm`), then run the Playwright browser E2E suite.

---

## Extension Hooks

1. **LSP / Editor Tooling (`toolchain/tools/lsp_check.py`):**
   - Runs `spp_frontend.jvb -- <file.spp> --mode=check-only` in a single pass and emits structured JSON `{file, diagnostics, signatures, hasErrors}`. Wrap with stdio JSON-RPC (`textDocument/publishDiagnostics`, `textDocument/hover` via `signatures`) for full VS Code / Neovim integration.
2. **RTB2 Primitive Kind Hints (`KhInt` / `KhFloat` / `KhNonPtr`):**
   - Frontend analyzers (`spp_frontend`, `hs2spp`, or a future Clean frontend) write `<funcName> <1|2|3>` lines (`1=KhInt`, `2=KhFloat`, `3=KhNonPtr`).
   - `core.jvb --hints=<path>` embeds those hints in RTB2 (version `2`) `kindHints`, consumed by `low_ir.spp` to avoid redundant boxing/unboxing across module/frontend boundaries.
   - **Off by default** (since the review of 5 December 2026): `saplc` asks the frontend for hints only with `SAPLC_KIND_HINTS=1`, so `.rtb` is RTB1. A hint is a cap in `low_ir` (it can only narrow a function's result kind), and a narrower kind drops GC roots in the C and Wasm backends (`emit_c.mustSave`); `spp_frontend`'s hints are not proven sound (`Num` unifies with `Char`/`Bool`, and `getField`/`lookup`/`unpack` may return a thunk). Until 5 December the codes were off by one (`0/1/2` written, `1/2/3` read) and `low_ir` compared the `KindHint` value as an int, which made the Wasm `.rtb` reader fail ("arithmetic on a pointer"; before 7 December 2026 the message was Dutch).
   - **Measured 5 December 2026, and kept off.** With correct hints the gain is nil. On `benchmarks_spp/` the hints change one function in `eval` (6 lines of C) and nothing else. In the v2 core compiler built natively, 150 of 102,901 C lines differ, and the run time is the same. The r2w tool wasms (`tool_driver`, `tool_typecheck`), timed warm and interleaved in Node, run at 1.002× and 1.004× with hints, and are 60 bytes smaller out of 5.4 MB. The earlier 9 KB difference came from the broken hints. A hint only saves storing a call result as a GC root, and `low_ir`'s own analysis already proves most of those. Making the frontend hints sound would also need more than type correctness: `unpack`, `getField`, `lookup` and `unpackT` are unchecked casts. Without hints a mismatch there gives a wrong value or a VM error; with a hint it drops a GC root and corrupts memory. So the format, the decoding, the cap in `low_ir` and `SAPLC_KIND_HINTS` stay, for a frontend whose kinds are sound by construction (for example Clean's A/B kinds via `abc2retag`). The frontend's own hints stay off.
3. **WASI Target (`wasm32-wasi`) Seam:**
   - All Wasm runtime imports and I/O primitives (`printString`, `readFile`, `writeFile`, `sysArg` check) live in structured `LowExpr`/`emit_wasm.spp` rather than ad-hoc strings. Adding a `--target=wasm-wasi` mode only requires adding a WASI import table (`wasi_snapshot_preview1.fd_write`, `args_sizes_get`, `args_get`, `path_open`) in `emit_wasm.spp` and lifting the `sysArg` host-mode restriction when the WASI table is selected.
