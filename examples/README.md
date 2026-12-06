# Small example programs

Small, separate `.cfp` files that each show exactly one thing: smaller and
more focused than `benchmarks_sapl/`, meant for reading, not for measuring
performance. Open a file and click **Compile & Run**.

## The basics

| File | Shows |
|---|---|
| `fac.cfp` | The smallest possible recursive function (factorial) |
| `string.cfp` | String indexing (`strat`) |
| `apply_demo.cfp` | The smallest possible higher-order function (`apply f x = f x`) |
| `maptest.cfp` | `map` over a list, with its own `Cons`/`Nil` list type |
| `hanoi.cfp` | Towers of Hanoi (classic recursion over a tree of moves) |
| `tak.cfp` | The Takeuchi function (a classic triply recursive benchmark) |

## Strictness and laziness

| File | Shows |
|---|---|
| `fib1.cfp` / `fib43.cfp` | The same naive Fibonacci, with (`fib43`) and without (`fib1`) a `!` strictness annotation on the argument; compare the statistics (creates, instructions) after the run to see the difference |
| `curryvb.cfp` / `curryvbns.cfp` | The same currying trick (`dub f x y = Tup (f x) (f y)`, whose fields are partially applied functions), with a strict (`curryvb`) and a lazy (`curryvbns`) tuple field; both give `res: 19` |
| `tlazy.cfp` / `twice1.cfp` / `twice_direct.cfp` | Three ways to force `2^16` function applications (`twice twice twice twice inc`, building a list again and again, and a plain loop), side by side |

## File I/O

| File | Shows |
|---|---|
| `iotest.cfp` | The smallest form: `writeFile` followed by `readFile`, on its own (writes and reads the same file) |
| `lazy_io_test.cfp` | Copying character by character with `openFile`/`readChar`/`writeChar` (lazy, never the whole file in memory); reads `io/lazy_io_test_input.txt`, writes `io/lazy_io_test_output.txt` |
| `print_primes.cfp` | `readFile` on another file in the tree (`benchmarks_sapl/primes.cfp`), printed in its own layout |

See `benchmarks_sapl/` and `benchmarks_saplplus/README.md` for larger,
performance-oriented examples.
