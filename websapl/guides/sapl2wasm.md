# Sapl → WebAssembly

The [Sapl → WebAssembly](sapl2wasm.html) page runs one program in three
ways, side by side, and compiles it three times, all in your browser tab:

| Column | How the program runs |
|---|---|
| **JMVM** | as bytecode on the JMVM interpreter (itself compiled to WebAssembly) |
| **retag2wasm** | as a WebAssembly module of its own, on the browser's call stack |
| **retag2wasm, own stack** | the same, but with its own stack in memory |

The two right-hand columns come from `retag2wasm`, a code generator written
in Sapl that writes a WebAssembly module directly from the compiler's
intermediate form (Retag). The browser then compiles that module to machine
code. There is no C compiler and no server involved.

## Using the page

1. Choose a program under **Example**, or choose **(your own code)** and
   type or paste a Core Sapl program (`.cfp`) into the editor. The program
   computes the value of its `start` definition.
2. Press **Run**.
3. Each column shows the program's output, the compile time and the run
   time. The two WebAssembly columns also offer their `.wasm` file for download.

Run times are the best of three runs (the first run of fresh code is
slower). The JMVM time is the VM's own measurement, without loading.

## Why three columns

- The **JMVM** keeps its own stack in memory, so deep recursion is no
  problem.
- The **middle column** is usually the fastest, but it uses the browser's
  call stack, which is small (about 1 MB on a Mac, less on an iPad). Deep
  programs such as `sort` and `twice` stop there with a message. The module
  runs in the page itself, so the page does not respond while it runs.
- The **right column** turns every call that is not a tail call into a
  continuation on its own stack (2 million cells), so the browser's stack
  never grows. That always fits, at a cost that differs between browsers.

**Calls via** chooses how the right column calls functions: with
WebAssembly tail calls (`return_call`), or with a trampoline (each function
returns the next one, and a loop calls it). Safari is much slower with tail
calls than with ordinary calls, so there the trampoline is faster; in Chrome
and Firefox tail calls are faster. **Automatic** picks the best one for your
browser.

## Links

- `sapl2wasm.html?example=fib` opens an example; add `&run=1` to run it at
  once.
- `&own=tail` or `&own=tramp` sets **Calls via**.

The notebook can run its cells the same way: see **Engines** in the
[notebook guide](guide.html?doc=notebook).
