# Sapl & JMVM

**Sapl** is a small, lazy functional language. **JMVM** is the stack-based virtual
machine it runs on. This repository holds the whole system: the VM (native and
WebAssembly), a self-hosting compiler toolchain written in Sapl, **Sapl+** (Sapl with
pattern matching, lambdas, list comprehensions and type inference), **Haskell lite** (a
Haskell 98 subset translated to Sapl+), libraries, and reactive notebooks that run
entirely in the browser.

The compiler emits JMVM bytecode, C (native programs) and WebAssembly. Details and
measurements are in the [factsheets](https://janmartinjansen.github.io/websapl/factsheets/index.html).

## Try it in the browser

Nothing to install. All of these run client-side, on the JMVM compiled to WebAssembly.
The [user guides](https://janmartinjansen.github.io/websapl/guide.html) explain how to use
them.

**Notebooks**

| Notebook | About |
|---|---|
| [Examples](https://janmartinjansen.github.io/websapl/notebook.html?nb=notebooks/examples_en.spp&run=1) | reactive, lazy Sapl+ cells: values, tables, charts, pictures |
| [Haskell lite](https://janmartinjansen.github.io/websapl/notebook.html?nb=notebooks/haskell_lite.spp&run=1) | classes, records, `Data.Map`, monads, `Display` output |
| [A small Haskell course](https://janmartinjansen.github.io/websapl/notebook.html?nb=notebooks/haskell_course.spp&run=1) | Haskell from first steps |
| [Interactive Haskell cells](https://janmartinjansen.github.io/websapl/notebook.html?nb=notebooks/haskell_interactive.spp&run=1) | cells that react to input |
| [Haskell libraries](https://janmartinjansen.github.io/websapl/notebook.html?nb=notebooks/haskell_libraries.spp&run=1) | time, randomness and arrays |
| [Wasm speed](https://janmartinjansen.github.io/websapl/notebook.html?nb=notebooks/wasm_speed_en.spp&engine=r2w&run=1) | cells compiled to WebAssembly: Mandelbrot |
| [Wasm simulation](https://janmartinjansen.github.io/websapl/notebook.html?nb=notebooks/wasm_simulation_en.spp&run=1) | Game of Life |
| [Wasm animation](https://janmartinjansen.github.io/websapl/notebook.html?nb=notebooks/wasm_auto_animation_en.spp&run=1) | automatic JMVM → Wasm switch, fractal |

**IDEs**

- [Workbench](https://janmartinjansen.github.io/websapl/workbench.html): editor, compile
  and run, every compiler stage (types, Sapl, Retag, bytecode), benchmarks.
- [Sapl → WebAssembly](https://janmartinjansen.github.io/websapl/sapl2wasm.html): the same
  program on the JMVM and as WebAssembly, side by side.

## Quick start (local)

Requirements:
- `make` and a C++ compiler (clang or gcc);
- `node`;
- for native programs (`--target=native`), `clang` or [Zig](https://ziglang.org)
  (`zig cc`, used when clang is missing). gcc does not work for native programs: it
  rejects some of the guaranteed tail calls in the generated C;
- [Emscripten](https://emscripten.org), only for the WebAssembly VM.

```bash
make all                                                  # VM, toolchain from the seed, Haskell lite
toolchain/saplc benchmarks/fib.cfp --run                  # Sapl
toolchain/saplc benchmarks_spp/queens.spp --run           # Sapl+
toolchain/saplc haskell_lite/tests/ok/benchmarks/Fib.hs --run  # Haskell lite
toolchain/saplc benchmarks/fib.cfp --target=native -o fib # native executable (via C)
toolchain/saplc benchmarks/fib.cfp --target=c -o fib.c    # C source
toolchain/saplc benchmarks/fib.cfp --target=wasm -o fib.wasm  # WebAssembly module
make test
```

`toolchain/saplc --help` lists all targets (`jvb`, `native`, `c`, `wasm`, `rtb`, `check`, …).

## What is in this repository

| Folder | Contents |
|---|---|
| [`vm/`](vm/README.md) | the JMVM: instruction table, generator, dispatch variants, native and Wasm builds |
| [`toolchain/`](toolchain/README.md) | `saplc`: frontend (Sapl+, typechecker), Retag IR, backends for bytecode, C and Wasm |
| `toolchain/seed/` | the prebuilt compiler that bootstraps `toolchain/` |
| `haskell_lite/` | the Haskell lite translator, Prelude and libraries |
| `lib/` | Sapl+ libraries: text, lists, display, UI, shapes, … |
| `repl_sapl/` | the REPL and notebook engine, written in Sapl |
| `benchmarks/`, `benchmarks_spp/` | benchmarks and examples in Sapl and Sapl+ |
| `testsuite/` | test suite for the toolchain, benchmarks, native code, Haskell lite and REPL |
| `websapl/` | the website sources (start page, notebook, Workbench, Sapl → WebAssembly, guides) |

Each folder has its own README with how to build and test it.

## Further reading

- [Toolchain](https://janmartinjansen.github.io/websapl/factsheets/toolchain_factsheet.html),
  [JMVM interpreter](https://janmartinjansen.github.io/websapl/factsheets/jmvm_interpreter_factsheet.html),
  [Retag format](https://janmartinjansen.github.io/websapl/factsheets/retag_format_factsheet.html)
- [Haskell lite guide](https://janmartinjansen.github.io/websapl/factsheets/haskell_lite.html)
- [Notebooks](https://janmartinjansen.github.io/websapl/factsheets/notebooks_factsheet.html),
  [REPL: compile, link, run](https://janmartinjansen.github.io/websapl/factsheets/repl_compile_link_run_factsheet.html)
- [Performance](https://janmartinjansen.github.io/websapl/factsheets/performance_factsheet.html),
  [native code via C](https://janmartinjansen.github.io/websapl/factsheets/sapl2c_native_factsheet.html),
  [WebAssembly backends](https://janmartinjansen.github.io/websapl/factsheets/wasm_backends_factsheet.html)
- [All factsheets](https://janmartinjansen.github.io/websapl/factsheets/index.html)

## Roadmap

| Area | Done | Next |
|---|---|---|
| VM | musttail dispatch, superinstructions, binary load format | growing heap |
| Toolchain | self-hosting v2 (`saplc`), native and Wasm targets | GHC anchor for the bootstrap, LSP, WASI target |
| Haskell lite | classes, records, monads, `Data.Map`/`Set` | more of Haskell 98 (`System.Directory`, `Read Ratio`, 64-bit `Double`) |
| Web | notebooks, per-cell Wasm, stand-alone apps | incremental Wasm loading, iPad |
| Apps | client–server computing | task-oriented programming (paused) |

## License

BSD-3-Clause, see [LICENSE](LICENSE).
