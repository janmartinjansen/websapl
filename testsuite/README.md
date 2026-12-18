# Test suite

Every test here needs only this repository, a C++ compiler for the VM and,
for the `native` group, a C compiler. Build first, then run:

```bash
make            # the VM programs and Toolchain v2 (from the seed)
make hlite      # the Haskell lite translator
bash testsuite/run.sh              # all groups
bash testsuite/run.sh benchmarks   # one group
```

`make test` runs both build steps and the suite. The suite prints one line per
group and lists each failure. The exit code is 0 only if every group passes.

| Group | What it runs | Checked against |
|---|---|---|
| `toolchain` | `toolchain/tests/test_vm_cli.sh`, `test_core_parse.sh` and `test_link.sh`: the VM's command line, the `.cfp` reader, and linking modules at the Retag level | the results the tests expect |
| `benchmarks` | the 14 programs in `benchmarks/`, compiled by `toolchain/saplc` and run on the VM | `expected/benchmarks/<name>.out` |
| `native` | the same programs, compiled to C and then to a native program | the same files |
| `hlite` | 117 Haskell lite programs from `haskell_lite/tests/ok/`, with `X.in` on stdin when present | `expected/hlite/<path>.out` |
| `repl` | the REPL tests in `repl/tests/` and `repl_sapl/tests/`, with `run-loadcode` and with `rs-driver` | the `.expected` files next to them |

The `native` group uses what `saplc` picks: `clang`, or `zig cc` when clang is
missing. Set `CC` to choose a compiler yourself. Without clang or Zig the
group is skipped. gcc does not work: the generated C asks for guaranteed tail
calls (`musttail`), and gcc 15 rejects some of them ("cannot tail-call").

## Where the expected outputs come from

- **Benchmarks:** the output of `saplc --run -q`, which ends with the result
  of `start`. When the files were made (6 December 2026), three independent
  routes produced the same output: Toolchain v2, the earlier self-hosted
  compiler, and the native C route.
- **Haskell lite:** the output of the same program compiled by GHC 9.14 (`ghc
  -O`). `Double` tests used `Float`, because a Haskell lite `Double` is 32 bits
  wide. The VM ends quiet output with the result of `main` (`0`) on its own
  line. The runner removes that line and compares the rest byte for byte.
  A file `X.out.<platform>` next to `X.out` is another accepted output. Only
  `double/d05_complex` has one (`.glibc`): glibc's `sinf` and `expf` round one
  result differently from macOS, by one unit in the last place.

One program from `haskell_lite/tests/ok/` is not in the suite.
`m0/p19_overflow.hs` overflows `Int`, and a Haskell lite `Int` is narrower
than GHC's.
