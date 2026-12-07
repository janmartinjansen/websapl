## Sapl Workbench — Guide

The **Sapl Workbench** is an editor for whole programs in **Sapl+** (`.spp`)
and **Core Sapl** (`.cfp`). It compiles and runs them in your browser tab, on
the **JMVM** (a virtual machine for lazy functional languages, compiled to
WebAssembly), and shows what the compiler makes of them at each stage.
Nothing is sent to a server.

---

### Files (left sidebar)

- **My Files**: your own programs. **+ New** (in the header or the sidebar)
  asks for a file name and a language (Sapl+ or Core Sapl), optionally with a
  small starter program. Files are kept in your browser (`localStorage`).
- **Sapl+ Demo**: a showcase of the Sapl+ extensions (lambdas,
  comprehensions, guards, f-strings, `|>` pipelines), with its own README.
- **Sapl Benchmarks (`.cfp`)** and **Sapl+ Benchmarks (`.spp`)**: the
  programs the JMVM is tested and measured with, in Core Sapl and in Sapl+.
- **Filter files...** narrows the tree to matching names.
- **Editing a benchmark** keeps your version in the browser; **Restore
  original** in the file bar brings the original back.

---

### Compiling and running

- **Compile & Run** (<kbd>Ctrl</kbd>/<kbd>Cmd</kbd>+<kbd>Enter</kbd> or
  <kbd>F5</kbd>) compiles the program to JMVM bytecode and runs it. A Sapl+
  file is first turned into Core Sapl.
- **Run** runs the program again without compiling it (it compiles first if
  needed).
- **Stdin >** at the bottom: type input for the program and press
  <kbd>Enter</kbd> or **Run with stdin**.
- **Save** (<kbd>Ctrl</kbd>/<kbd>Cmd</kbd>+<kbd>S</kbd>) stores the file in
  the browser.

A program computes the value of its `start` definition, for example
`start = queens 11`. The output panel shows what the program prints, its
result, and then what the run cost: the time, the number of instructions,
the heap cells created (creates), the function calls and the garbage
collections. Compare these between two versions of a program to see the
effect of a change. Compile errors appear in the same panel.

A Sapl+ program brings in a library with `import "lib/list.spp" as L`; a
Core Sapl program uses `#import "lib/stdlib.cfp"`. A program can also
`#import` another file of the site, such as
`benchmarks_saplplus/prologlib.spp`.

---

### Strictness

Sapl is lazy: an argument is only computed when it is needed. The compiler
looks for arguments that will always be needed and computes those at once,
which saves building and later evaluating a suspended computation (a thunk).
The **Strictness** switch turns this analysis on or off. Turn it off and run
again to see what it saves; the `retag` view below shows which arguments it
made strict (`!`).

---

### Compiler stages

The **View** buttons above the editor show the program at one stage of the
compiler:

| View | Shows |
|---|---|
| **Source** | your program (editable) |
| **types** | the inferred type of every function |
| **cfp** | (Sapl+ only) the program in Core Sapl: what the syntactic sugar becomes |
| **retag** | what is strict, what stays lazy, what was lifted out into functions of its own |
| **jmvm** | the bytecode the JMVM runs |

The stage views are read-only and follow the current source and the
**Strictness** switch. **Source** or **Edit Source** goes back to editing.

---

### Layout

- The panel buttons in the header show or hide the file sidebar and the
  output panel.
- The theme button switches between light and dark.
- **← Home** goes back to the WebSapl start page.

---

### Examples to try

- [sapl_plus_demo_en/sapl_plus_showcase.spp](?file=sapl_plus_demo_en/sapl_plus_showcase.spp): the Sapl+ extensions in one program (see [its README](?file=sapl_plus_demo_en/README.md))
- [benchmarks_sapl/fib.cfp](?file=benchmarks_sapl/fib.cfp): recursive `nfib` in Core Sapl
- [benchmarks_sapl/primes.cfp](?file=benchmarks_sapl/primes.cfp): the lazy sieve of Eratosthenes
- [benchmarks_saplplus/queens.spp](?file=benchmarks_saplplus/queens.spp): n-queens in Sapl+ (look at `cfp`, and at `retag` with **Strictness** on and off)
- [benchmarks_saplplus/knights.spp](?file=benchmarks_saplplus/knights.spp): a knight's tour in Sapl+

A link `workbench.html?file=<path>` opens a file of the site in the
Workbench.

How to write the programs themselves is in the
[Sapl+ language guide](guide.html?doc=language).

For trying out expressions and drawing results, use the
[notebook](notebook.html) instead; it has its own
[guide](guide.html?doc=notebook).

You can reopen this guide at any time with **📖 Guide** in the header.
