# The Sapl+ language

**Sapl** is a small, lazy functional language: a value is only computed when
it is needed, and once computed it is shared. **Sapl+** is Sapl with the
conveniences you know from Haskell or Clean: functions defined by several
clauses with patterns and guards, lambdas, list comprehensions, records,
`let` anywhere, and type inference. Notebook cells and most programs in the
[Workbench](workbench.html) are Sapl+ (`.spp`). The compiler turns Sapl+
into plain Sapl (`.cfp`, "Core Sapl"), which you can see in the Workbench's
**cfp** view; the last section of this guide lists what is different when
you write Core Sapl yourself.

This guide shows how to write Sapl+. Every example on this page compiles and
runs as shown.

## A first program

```
import "lib/list.spp" as L

squares n = [ k * k | k <- L.range 1 n ]

start = L.sum (squares 10)
```

A program is a list of definitions. Running a program computes the value of
its `start` definition (here `385`). In the notebook, there is no `start`: a
cell holds definitions, or one expression whose value is shown.

- A definition starts in column 0. A line that continues a definition must
  be indented.
- `//` starts a comment that runs to the end of the line.
- A program starts with nothing in scope, not even lists. Bring in what you
  need:
  - `import "lib/list.spp" as L` for lists (`L.map`, `L.filter`, `L.sum`,
    `L.range`, `L.sort`, `L.zip`, ...), and with them the list type itself;
  - `import "lib/text.spp" as T` for strings (`T.words`, `T.join`,
    `T.showInt`, `T.padLeft`, ...);
  - `#import "lib/stdlib.cfp"` for a few basics without a prefix (`map`,
    `filter`, `length`, `strcat`, `itoa`, ...). f-strings (below) need it.
- `import "lib/list.spp" as L (..)` makes the names available without the
  `L.` too.

### Printing

The Workbench shows the value of `start` after `res:`. A number or a string
reads well there; a list or a constructor shows as raw machine cells. To
show something else, print it:

```
import "lib/list.spp" as L
import "lib/text.spp" as T

line s = printString s <#> writeChar 1 10

start =
  line (T.join ", " (L.map T.showInt [1, 2, 3])) <#>
  line "done"
```

`printString s` prints a string, `print n` a number, and `writeChar 1 10` a
newline. `a <#> b` computes `a` first and then gives `b`: that is how you put
actions in order. The notebook shows any value readably, so there you rarely
need this.

## Functions

```
fib 0 = 0
fib 1 = 1
fib n = fib (n - 1) + fib (n - 2)
```

A function can have several clauses. They are tried from top to bottom; the
first whose patterns match is used. A pattern can be a name, a number, a
constructor with patterns for its fields, a list pattern (`[]`, `[x]`,
`x : rest`) or a tuple, and `_` matches anything without naming it.

```
firstTwo (a : b : _) = a + b
firstTwo _ = 0
```

Guards choose between alternatives within a clause. If no guard holds, the
next clause is tried:

```
classify n
  | n < 0     = "negative"
  | n == 0    = "zero"
  | otherwise = "positive"
```

Calling a function is writing its arguments after it: `fib 10`,
`firstTwo [4, 5, 6]`. A call binds tighter than any operator, so `fib n - 1`
is `(fib n) - 1`. Giving a function fewer arguments than it takes gives a
new function: `L.map (fib) xs`, `add 1`.

### Strictness: `!`

A `!` before a parameter says that the argument is always needed, so it can
be computed before the call instead of being passed as a suspended
computation:

```
sumTo !acc !k n = if (k > n) acc (sumTo (acc + k) (k + 1) n)
```

This is only about speed. The compiler finds most of these places itself
(the Workbench's **Strictness** switch), so you rarely need to write `!`.

### `=` and `=:`

A definition without parameters written with `=` is computed again every
time it is used. Written with `=:` it is computed at most once, and the
result is shared:

```
table =: [ fib k | k <- L.range 0 25 ]
```

Use `=:` for a table or a data set that several functions look things up
in.

## Expressions

### `if`

```
if (n > 0) n (0 - n)
```

`if` always has three parts: the condition, the value when it holds, and the
value when it does not. There is no `then` or `else`. Put each part in
parentheses unless it is a single name or number.

### `case`

```
describe xs = case xs
  ([] -> "empty")
  ([x] -> "one")
  ((x : y : _) -> "more")
```

Each alternative is in parentheses: `(pattern -> value)`. The patterns are
the same as in a function clause, and they are tried from top to bottom.
There is no `of`. A value that no alternative matches stops the program
with a message.

### `let`

```
area w h = let s = w + h, d = w * h in 2 * s + d
```

`let` gives names to values, separated by commas, for use after `in`. It can
stand anywhere an expression can. A name can be a local function, with
patterns and several clauses:

```
sumList xs = let go acc [] = acc, go acc (y : ys) = go (acc + y) ys in go 0 xs
```

A pattern on the left (`let (a, b) = pair in ...`) is matched only when `a`
or `b` is needed; `let !(a, b) = pair in ...` matches at once. There is no
`where`.

### Lambdas and sections

```
L.map (\x -> x * x) [1, 2, 3]
L.map (* 2) [1, 2, 3]
L.map (10 -) [1, 2, 3]
L.foldr (+) 0 [1, 2, 3]
```

`\x y -> ...` is a function without a name; its parameters may be patterns
(`\(a, b) -> a + b`). An operator in parentheses is a function: `(+)`,
`(* 2)`, `(10 -)`. `(- 2)` is not supported as a section;
write `\x -> x - 2`.

### Operators

From tightest to loosest:

| Operators | Meaning |
|---|---|
| `*` `/` `%` | times, divide, remainder |
| `+` `-` | plus, minus |
| `:` | put an element in front of a list (right to left) |
| `==` `!=` `<` `<=` `>` `>=` | comparisons |
| `/\` `\/` | and, or |
| `\|>` | `x \|> f` is `f x` |
| `<#>` | do the left, then give the right |

- There is no unary minus: write `0 - x`.
- "And" is `/\` and "or" is `\/` (not `&&` and `||`).
- `x |> f |> g` passes a value through a chain of functions:
  `[1, 2, 3] |> L.map (+ 1) |> L.sum` is `9`.
- You can define your own operator; it binds tighter than all the built-in
  ones, so use parentheses when you mix them:

```
(+++) a b = a * 10 + b
```

## Data

### Types of your own

```
::Shape = Circle radius | Rect width height | Empty

area s = case s
  (Circle r -> 3 * r * r)
  (Rect w h -> w * h)
  (Empty -> 0)
```

A type is declared with `::`, followed by its constructors, each with names
for its fields. A constructor is also a function: `L.map Circle [1, 2]`.
Fields can be strict (`Circle !radius`). Constructor names start with a
capital letter, other names with a lower-case letter.

A type can have parameters, and fields can have types; the typechecker
uses them:

```
::Tree a = Leaf | Node { left : Tree a, !key : a, right : Tree a }

insert x Leaf = Node Leaf x Leaf
insert x (Node l y r)
  | x < y     = Node (insert x l) y r
  | otherwise = Node l y (insert x r)
```

### Records

```
::Point = { !px : Int, !py : Int }

moved p = setPx p (px p + 10)
```

A record type has one constructor with the type's own name: `Point 1 2`.
Each field gets a function that reads it (`px p`) and one that gives a copy
with the field changed (`setPx p 11`). In the notebook, `D.form` turns a
record into a form.

### Lists

```
[1, 2, 3]
1 : 2 : 3 : []
L.range 1 10
[1, 3 .. 9]
```

A list is `[]` or `x : rest`. Lists are lazy, so they can be infinite:
`L.from 1` is `1, 2, 3, ...`, and `L.take 5 (L.from 1)` its first five.
`[a .. b]` and `[a, b .. c]` are ranges.

A **list comprehension** builds a list from one or more generators and
conditions:

```
pairs = [ (x, y) | x <- L.range 1 3, y <- L.range 1 3, x < y ]
sums = [ a + b | (a, b) <- pairs ]
```

A generator with a pattern (`(a, b) <- pairs`, `(Circle r) <- shapes`)
skips the elements that do not match.

### Tuples

`(1, "one")` is a pair, `(x, y, z)` a triple. Take them apart with a
pattern: `swap (a, b) = (b, a)`.

## Numbers, text and comparing

- Whole numbers (`42`) and floating-point numbers (`2.5`). Mixing them gives
  a float: `3 + 2.5` is `5.5`. `/` on two whole numbers divides without a
  remainder (`7 / 2` is `3`); `%` is the remainder. `itof` turns a whole
  number into a float, `ftoi` back. `sin`, `cos`, `sqrt`, `exp`, `floor`
  work on floats.
- In the browser, a number written in a program must fit in 32 bits.
- `True` and `False` are `1` and `0`.
- A character is written `'a'`. Arithmetic on characters gives numbers:
  `'c' - 'a'` is `2`.
- A string (`"hello"`) is a packed array of characters, not a list. Work on
  it with `lib/text.spp` (`T.length`, `T.words`, `T.toUpper`, `T.split`,
  `T.readInt`, ...). `T.chars` turns it into a list, `T.fromChars` back.
- An **f-string** puts values into text: `f"fib 20 = {fib 20}"`. It needs
  `#import "lib/stdlib.cfp"`.
- `==` and `!=` compare by content in Sapl+: numbers, strings, lists, tuples
  and values of your own types. `<`, `<=`, `>`, `>=` compare numbers and
  characters.

## Errors

`error "message"` stops the program with a message. To recover from an
error, throw it with a number and catch it with `try`:

```
safeDiv a b = if (b == 0) (throw 1 "division by zero") (a / b)

onError fallback msg = printString msg <#> writeChar 1 10 <#> fallback

start = try (safeDiv 10 0) (onError (0 - 1))
```

`throw n value` stops the computation and passes `value` on.
`try body handler` computes `body`; if a `throw` happens, it gives
`handler value` instead. Two things to get right, because a mistake here
does not give an error, just a wrong result:

- The handler gets the thrown value as its **last** argument: write the
  handler with all its other arguments filled in and exactly one left
  open, as in `onError (0 - 1)` above.
- The number decides what is caught: `try` with handler `h 1` catches
  `throw 1 ...`. The number must be written as a literal number in the `try`
  itself; a name or expression (such as `(0 - 1)` above, or `h code`)
  catches every `throw`.

A handler without a number in front of the open argument (`try body
showMsg`) catches every `throw`, and also `error` and machine errors such as
a full stack; it gets the message as a string.

Division by zero is not caught; check the divisor yourself.

## Types

You do not have to write types: the compiler infers them. The Workbench's
**types** view and the notebook's type cells show them, for example
`insert :: Num -> Tree Num -> Tree Num` (it compares with `<`, so the keys are numbers). `Num` stands for a number. The types
view also lists type errors and warnings, such as a function called with
the wrong number of arguments. A program still runs when it has a type
error, so look at the types view when a result surprises you.

## Core Sapl (`.cfp`)

Core Sapl is the language Sapl+ is translated into. You can write it
directly in the Workbench (the benchmarks in **Sapl Benchmarks** are Core
Sapl). It is smaller:

- One clause per function, with only names as parameters (and `!`). No
  patterns in the head and no guards: choose with `if` and `case`.
- A `case` alternative matches one constructor, with names for its fields:
  `(Cons x rest -> ...)`. No nested patterns, no numbers, no tuples. `_`
  catches the remaining constructors.
- `let` only as the whole body of a function: `f x = let a = ..., b = ... in
  body`.
- No lambdas, comprehensions, records, sections, `:` or f-strings.
- Nothing is built in, not even lists: declare them
  (`::list = Nil | Cons x xs`) or use `#import "lib/stdlib.cfp"`, which
  declares them and adds `map`, `filter`, `length`, `strcat`, `itoa` and more.

Two mistakes that give a wrong result without an error:

- A constructor name where a field name belongs is a new variable. In
  `case xs (Cons x Nil -> 1) (Nil -> 0)`, `Nil` is a name for the rest of
  the list, so the first alternative matches every non-empty list. Write
  `(Cons x rest -> case rest (Nil -> 1) (_ -> 0))`. The **types** view warns
  about this.
- `==` compares strings, lists and constructor values by their address, not
  their content, so two equal strings are usually not `==`. Use `strEqual a
  b` from `lib/stdlib.cfp`.

```
#import "lib/stdlib.cfp"

fac !n = if (n <= 1) 1 (n * fac (n - 1))

start = fac 10
```

## More

- The [Sapl+ showcase](workbench.html?file=sapl_plus_demo_en/sapl_plus_showcase.spp)
  and [its README](workbench.html?file=sapl_plus_demo_en/README.md) show
  what each Sapl+ feature becomes in Core Sapl.
- The benchmarks in the Workbench exist in both languages (for example
  [queens.spp](workbench.html?file=benchmarks_saplplus/queens.spp) and
  [queens.cfp](workbench.html?file=benchmarks_sapl/queens.cfp)).
- The [notebook guide](guide.html?doc=notebook) explains displays, forms and
  interactive cells.
