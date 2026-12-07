# Core benchmarks (plain Sapl)

The 12 core benchmarks the JMVM and its Sapl compiler have been tested with
for years: each small enough to read, large enough to put the VM (recursion,
lazy evaluation, ADTs, strings) to a real test. These are the files the
repository's regression run (`allrun`) uses to check that a change to the
compiler or the VM breaks nothing silently.

Try it yourself: open a file and click **Compile & Run**. For
`eval2`/`parsetest`/`prolog` (interpreters that feed themselves test data)
that takes a fraction of a second; for `fib`/`primes`/`queens` you can
compare the metrics in the terminal panel (instructions, calls, creates)
between two runs to see the effect of a change.

## Files

| File | What it tests |
|---|---|
| `fib.cfp` | Naive double recursion (`nfib`), pure function call overhead |
| `hamming.cfp` | Three mutually recursive lazily evaluated streams (Hamming numbers) |
| `knights.cfp` | A backtracking search (knight's tour) over a board |
| `match.cfp` | A loop heavy on pattern matching |
| `parsetest.cfp` | A small parser that feeds itself a test program |
| `primes.cfp` | The sieve of Eratosthenes on an infinite, lazily evaluated stream |
| `prolog.cfp` | A small Prolog-like unification engine (the largest file, ~190 lines) |
| `queens.cfp` | The classic n-queens problem |
| `sort.cfp` | Sorting algorithms on lists |
| `sprimes.cfp` | Primes with Peano natural numbers (`Zero`/`Suc`) instead of the built-in `Int` |
| `twice.cfp` | `twice twice twice twice inc 0`: repeated function composition, `2^16` applications |
| `eval2.cfp` | A full interpreter for a small lazy functional language (tokenizer, parser, environments, thunks; from `Sapl_interpreter/`) that runs a sieve of Eratosthenes from a source string. The core benchmark in place of `eval.cfp` |
| `eval.cfp` | A small expression evaluator (the former core benchmark, kept as an example) |

## See also

- `benchmarks_saplplus/`: the same algorithms (all but a few) rewritten in
  Sapl+ (guards, lambdas, comprehensions, `:` patterns), a direct
  before/after comparison of how much more readable the sugar layer makes
  the same logic.
- `paper_examples/`: smaller examples, one concept each, from the
  underlying IFL 2016 paper (lazy evaluation, `let` cycles, curried
  functions), for when something in these benchmarks is unclear.
