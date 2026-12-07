# The Sapl notebook

The [notebook](notebook.html) is a page of cells: text, code, and what the
code computes. Everything runs in your browser tab. The page compiles each
cell with the Sapl toolchain (itself written in Sapl, running on the JMVM
compiled to WebAssembly) and runs it, on the JMVM or as WebAssembly. Nothing
is sent to a server.

The quickest way in is the tour: open the notebook, pick **Interactive
Examples (Tour)** from the **Notebooks…** menu and press **▶ Run all**. This
guide explains what you see there.

## Cells

A notebook is a list of cells. The buttons under the last cell add one:

| Button | Cell | What it holds |
|---|---|---|
| **+ Code** | code | Sapl+ definitions, or one expression whose value is shown |
| **+ Markdown** | text | Markdown, rendered when you leave the cell |
| **+ Haskell** | Haskell | Haskell lite definitions, or one expression |
| **+ Type** | type | one expression per line; shows the type of each |

Each cell has a small toolbar: **▶** runs the cell, **fold** hides the
source of a code cell (only its output stays), **↑**/**↓** move it, **kind:**
changes its kind, and **✕** deletes it.

### Code cells

A code cell holds either **definitions** or **one expression**. Definitions
in any cell can be used in every other cell: all code cells together form one
lazy program. The [language guide](guide.html?doc=language) explains how to
write them. An expression cell shows its value under the cell:

```
squares = [ n * n | n <- [1 .. 10] ]
```

```
squares
```

Available without an import:

- a few basics: `strcat`, `itoa`, `list2str`, `length`, `append`, `showVal`;
- `D`, the display library (`lib/display.spp`): tables, charts, pictures,
  forms and interactive cells, see below;
- `G`, the graphics primitives (`G.Pt`, `G.GraphDisc`, `G.GraphText`, ...)
  used to build pictures.

Other libraries come in with an `import` in a definition cell; list
functions such as `map`, `filter` and `take` are in `lib/list.spp`:

```
import "lib/list.spp" as L
import "lib/text.spp" as T
```

Values are shown according to their type: numbers and strings as text,
lists as lists (an infinite list shows its first 100 elements), records and
constructors as they would be written. A value of type `Display` (anything
made with `D.`) is drawn.

### Text cells

Markdown: headings, lists, emphasis, code, tables and links. Double-click
the rendered text to edit it again.

### Type cells

Each line is an expression; the cell shows its inferred type, for example
`strcat` or `\x -> x + 1`. Nothing is run.

### Haskell cells

A Haskell cell holds Haskell definitions or one expression. All Haskell
cells together form one module, compiled with **Haskell lite** to the same
machine. A value of type `Display` (`table`, `bar`, `plot`, `picture`) is
drawn like in a Sapl cell. What Haskell lite accepts is described in the
[Haskell lite guide](factsheets/haskell_lite.html).

An input cell (`//%% [stdin]` in the file) holds text that the Haskell cells
below it read as standard input (`getLine`, `getContents`).

## Running

- **Shift+Enter** in a cell runs that cell and the cells that depend on it.
- **Ctrl/⌘+Enter** or **▶ Run all** runs every cell.
- Output shown in grey is out of date: the cell or something it uses has
  changed since it ran.
- An error stays with its own cell. The cells that depend on it are skipped;
  the other cells still run.

The **order** menu decides whether a cell may use a definition from a cell
further down: **any order** (the default) or **top to bottom**.

### Engines

The **Engine** menu chooses how code cells run:

- **JMVM**: the bytecode interpreter (compiled to WebAssembly). Starts fast,
  handles very deep recursion.
- **Wasm (r2w)**: each cell is compiled to its own WebAssembly module, which
  the browser compiles to machine code. Slower to compile, usually faster to
  run.
- **Auto**: per cell. A cell starts on the JMVM, and the notebook moves it to
  WebAssembly when it pays off. A first line `// @wasm` or `// @jmvm` in a
  cell fixes the engine for that cell.

The notebooks **WebAssembly: Speed & Deep Recursion**, **Interactive 2D
Simulation** and **Auto-Switch Animation** in the **Notebooks…** menu show the
difference.

## Displays

The display library `D` turns a value into something to look at:

| Function | Shows |
|---|---|
| `D.text s` | a line of text |
| `D.markdown s` | rendered Markdown |
| `D.table headers rows` | a table; `rows` is a list of lists |
| `D.bar values` | a bar chart of a list of numbers |
| `D.lineChart values` | a line chart of a list of numbers |
| `D.picture gs` | a drawing made of `G.` graphics elements |
| `D.column ds` | several displays below each other |

```
D.table ["n", "square"] [ [n, n * n] | n <- [1 .. 5] ]
```

```
D.bar [3, 1, 4, 1, 5, 9, 2, 6]
```

A picture uses coordinates from −1 to 1 in both directions, with `G.Pt x y`
for a point. See sections 1, 3 and 6 of the tour for examples.

### Your own renderer

A definition `render_<Constructor>` changes how values made with that
constructor are shown everywhere in the notebook:

```
::Temperature = Celsius !degrees

render_Celsius t = case t (Celsius d -> D.text (strcat "🌡 " (strcat (list2str (itoa d)) " °C")))
```

After this, the expression `Celsius 21` shows as `🌡 21 °C`.

## Forms

A form edits a definition in place. Changing a field rewrites the definition
in its cell and runs the cells that depend on it again.

```
samples = 80
```

```
D.slider 10 200 samples
```

| Function | Edits |
|---|---|
| `D.slider lo hi x` | a number between `lo` and `hi` |
| `D.choice options x` | one of a list of strings |
| `D.form x` | a record or a value of a sum type: one field per record field, and a menu for the constructor |

```
::Wave = { !amplitude : Float, !frequency : Int, !damped : Bool }

wave = Wave 1.0 3 False
```

```
D.form wave
```

Section 4 of the tour shows all three, and a form for a sum type.

## Interactive and animated cells

`D.interactive model update view` makes a cell that keeps a state (the
model) and reacts to events, in the style of the Elm architecture:

- `model` is the first state;
- `update event model` gives the next state;
- `view model` gives the display for a state.

Events are `D.Click x y` (a click on the output, in picture coordinates),
`D.Key k` (a key press while the output has focus) and `D.Input field value`
(a form field inside the view). `D.animated ms model update view` also sends
`D.Tick t` every `ms` milliseconds.

```
countStep ev n = case ev (D.Click x y -> n + 1) (_ -> n)

countView n = D.text (strcat "clicks: " (list2str (itoa n)))
```

```
D.interactive 0 countStep countView
```

Section 6 of the tour has a step-by-step sieve, a Lissajous figure with a
form inside, a spinning cube and space-filling curves.

## Values that are computed once

A definition written with `=:` instead of `=` is a constant (a CAF) that is
computed at most once, and then shared by every cell that uses it:

```
fibFast !n = if (n < 2) n (fibFast (n - 1) + fibFast (n - 2))

fibTable =: [ fibFast k | k <- [1 .. 24] ]
```

With **save values** on (the default), the notebook stores these values and
the state of interactive cells in the browser. In a later session they come
back without being computed again, as long as their cells have not changed.
Section 7 of the tour shows this, together with `pack` and `unpack`, which
turn any value (even a function or a cyclic structure) into a string and
back.

## Opening, saving and sharing

- **Open** loads a `.spp` notebook file from your computer; **Save**
  downloads the current notebook as a `.spp` file.
- The notebook you are working on is kept in the browser, so it is still
  there when you come back.
- A notebook on the site can be opened with a link:
  `notebook.html?nb=notebooks/examples_en.spp`. Add `&run=1` to run it at
  once, and `&engine=jmvm`, `r2w` or `auto` to choose the engine.
- `&app=1` opens a notebook as an app: only text, forms and output, with a
  **← Notebook** button to get back.
- **hide code** hides all code cells, so only text, forms and output remain.

## Presenting

**Present** (or the key **P**) shows the notebook as slides. A new slide
starts at every text cell whose first line is a heading `#` or `##`.

| Key | Does |
|---|---|
| PageDown, space, → | next slide |
| PageUp, ← | previous slide |
| C | show or hide the code of the slide |
| T | switch between light and dark |
| F | full screen |
| Esc | back to the notebook |

A link can open a notebook in presentation mode at a given slide:
`notebook.html?nb=...&presenteer=1#dia=3`.

## The file format

A notebook is an ordinary Sapl+ file (`.spp`): the cells are separated by
marker lines, and text cells are comments. So a notebook can also be
compiled as a program.

```
//%% [markdown]
// # A title
//
// Some text.
//%%
squares = [ n * n | n <- [1 .. 10] ]
//%%
squares
```

| Marker | Cell |
|---|---|
| `//%%` | code |
| `//%% [markdown]` | text; every line starts with `// ` |
| `//%% [type]` | type |
| `//%% [hs]` | Haskell |
| `//%% [stdin]` | input for the Haskell cells below it |

A folded cell has the word `ingeklapt` (folded) in its marker:
`//%% [ingeklapt]` for a folded code cell.

The first line of a file may hold settings. The words are fixed (they are
Dutch, from the time the format was made):

```
//%% [instellingen] volgorde=boven-naar-beneden waarden=uit code=verborgen
```

| Setting | Means |
|---|---|
| `volgorde=boven-naar-beneden` | order: top to bottom |
| `waarden=uit` | do not save values |
| `code=verborgen` | hide code |
| `stijl=path.css` | an extra style sheet |
| `engine=wasm` or `engine=auto` | the engine to start with |

A line `//%% [banner] left | middle | right` puts a banner at the bottom of
the slides; `{dia}` in it is replaced by the slide number and `{n}` by the
number of slides.

The **order**, **save values** and **hide code** controls write these
settings into the file when you save it.
