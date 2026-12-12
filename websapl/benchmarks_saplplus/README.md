# Core benchmarks (Sapl+)

The same algorithms as `benchmarks_sapl/`, one for one (except `fib`,
`sprimes` and `twice`, see below), but written by hand in Sapl+ (`.spp`)
instead of plain Sapl (`.cfp`). The aim is a direct before/after
comparison: the same logic, but with guards, lambdas, list comprehensions
and `:` cons patterns instead of nested `if`/`case` chains. The header of
each file explains what became more readable compared with its
`benchmarks_sapl/` counterpart.

Try it: open a file and compile it. The Sapl+ front end first turns the
Sapl+ syntax into plain Sapl; compare that `.cfp` with the hand-written
original in `benchmarks_sapl/` to see what the front end makes of it.

## Files

| File | Counterpart in `benchmarks_sapl/` |
|---|---|
| `eval.spp` | `eval.cfp` |
| `hamming.spp` | `hamming.cfp` |
| `knights.spp` | `knights.cfp` |
| `match.spp` | `match.cfp` |
| `parsetest.spp` | `parsetest.cfp` |
| `primes.spp` | `primes.cfp` |
| `prolog.spp` + `prologlib.spp` | `prolog.cfp` (the Sapl+ version puts the parser combinator and unification library in a separate imported file, `prologlib.spp`; it does not run on its own, only through `prolog.spp`/`parsetest.spp`) |
| `queens.spp` | `queens.cfp` |
| `sort.spp` | `sort.cfp` |

No Sapl+ version (the plain Sapl `.cfp` is already so small that the
syntax adds nothing): `fib.cfp`, `sprimes.cfp`, `twice.cfp`.

A short tour of the Sapl+ syntax used here: `sapl_plus_demo_en/README.md`.
