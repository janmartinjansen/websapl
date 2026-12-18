# Haskell lite: a guide

Haskell lite is a Haskell front-end for the JMVM, the stack-based virtual
machine for lazy functional languages in this repository. You write ordinary
Haskell; Haskell lite type-checks it, translates it to Sapl+ and runs it on
the JMVM — natively, or in the browser (WebSapl), without a server.

It is meant for notebooks: small to medium programs, data exploration,
teaching, trying out ideas. It is not a full GHC: the differences are listed
at the end, and everything that is not supported gives a clear message
("not in Haskell lite: ...") rather than a wrong result.

*Written 7 November 2026. Also as a web page:
<https://janmartinjansen.github.io/websapl/factsheets/haskell_lite.html>
(`docs/haskell_lite_guide.html`, in WebSapl `factsheets/haskell_lite.html`). The development record (in Dutch, with all
measurements) is `docs/2026-11-04_haskell_lite_frontend_plan.md`.*

## Contents

1. [Trying it](#trying-it)
2. [What it is](#what-it-is)
3. [The language](#the-language)
4. [Libraries](#libraries)
5. [Tables and pictures in the notebook](#tables-and-pictures-in-the-notebook)
6. [Speed](#speed)
7. [How it is tested](#how-it-is-tested)
8. [Differences from GHC](#differences-from-ghc)

## Trying it

**In the browser.** Open the example notebook in WebSapl:
<https://janmartinjansen.github.io/websapl/notebook.html?nb=notebooks/haskell_lite.spp&run=1>.
Add a cell with *+ Haskell*. A Haskell cell holds definitions *or* one
expression; all Haskell cells of a notebook together form one module, so a
cell may use definitions from any other Haskell cell. An expression cell
shows its value; a cell that starts with `do` is run as an action (in `IO`)
or shown (in `Maybe`, a list, `Either`).

```haskell
data Shape = Circle Double | Rect Double Double deriving Show

area :: Shape -> Double
area (Circle r) = pi * r * r
area (Rect w h) = w * h
```
```haskell
map area [Circle 1, Rect 2 3]
```

**In the Workbench** (`./start_workbench`, the local IDE): the same notebook,
with the translation on the server. If Haskell lite does not support
something yet, the Workbench falls back to MicroHs (the status line says
which route was used).

**On the command line** (from the repository root):

```bash
bash haskell_lite/hlite.sh Program.hs           # translate, compile, run
bash haskell_lite/hlite.sh --spp Program.hs     # only the Sapl+ translation
```

## What it is

```
Haskell ─▶ lexer ─▶ layout ─▶ parser ─▶ fixity ─▶ desugar ─▶ type checker
        ─▶ specialisation ─▶ Sapl+ ─▶ Sapl compiler (gen1) ─▶ JMVM bytecode
```

- **Everything is written in Sapl+** (`haskell_lite/`), the
  higher-level dialect of Sapl, and compiled to JMVM bytecode itself. In
  WebSapl the whole front-end runs inside the browser's WebAssembly JMVM.
- **Hindley–Milner type inference with type classes**, following the Haskell
  2010 report: let-polymorphism, the monomorphism restriction, defaulting
  (`Num` → `Integer`, fractional classes → `Double`), superclasses, and higher
  kinds (`Functor f`, `Monad m`).
- **No dictionaries at run time**, with one exception. Overloaded functions
  are specialised per type for the whole program: `==` on an `Int` becomes a
  machine comparison, `show` on a `Maybe [Int]` a generated function for
  exactly that type. This is where the speed comes from (see [Speed](#speed)).
  The exception is *polymorphic recursion* with a class (a function that
  calls itself at a bigger type, `showN :: Show a => Nested a -> String` with
  `showN (Nest n) = showN n` at `Nested [a]`), which would need endless
  copies: such a function, and what it calls at its own type variables, gets
  one copy that takes a dictionary per constraint (since 18 December 2026).
  This works for `Eq`, `Ord` and `Show` at type variables, lists and tuples;
  other classes, a data type of the program at a dictionary type, and a
  derived instance of a nested data type give a "not in Haskell lite"
  message.
- **Lazy evaluation**, as in Haskell: infinite lists, `where`, sharing.
- Translating and compiling a small program takes about 0.15 s natively;
  in the browser a notebook run is typically 0.3–1.5 s.

## The language

What works (all checked against GHC):

- **Definitions**: pattern matching (also nested, `@`-patterns, `~`/`!`),
  guards, `where`, `let`, `case`, `if`, lambdas, operator sections, local
  functions, mutual recursion, type signatures (optional), type synonyms.
- **Lists**: ranges (`[1 ..]`, `[0, 0.5 .. 2]`), list comprehensions,
  strings as lists of characters.
- **Numbers**: `Int` and `Double`; `div`, `mod`, `fromIntegral`,
  `realToFrac`, `sqrt`, `sin`, `pi`, `round`, `truncate`, `^`, ...
- **Data types**: `data` with `deriving (Eq, Ord, Show, Enum)`, records
  (create, update and match, see below), `type` synonyms.
- **Type classes**: the standard classes (`Eq`, `Ord`, `Show`, `Num`,
  `Integral`, `Fractional`, `Floating`, `RealFrac`, `Enum`, `Read`), your own
  classes with default methods and superclasses, your own instances
  (also `instance Show a => Show (Tree a)`), overloaded functions and
  operators.
- **Functor, Applicative, Monad**: `do` in any monad — `Maybe`, lists,
  `Either e`, `IO` and your own monads; `fmap`, `<$>`, `<*>`, `>>=`,
  `mapM`, `forM_`, `when`, `foldM`, `replicateM`, `traverse`, ... (over
  lists).
- **Imports**: `Data.List`, `Data.Char`, `Data.Maybe`, `Control.Monad` and
  friends are accepted (their functions are always available);
  `Data.Map` and `Data.Set` are real modules with qualified names.
  The report's libraries `Data.Array` (`Array`), `Data.Ix` (`Ix`, also
  `deriving Ix` for enumerations and one-constructor types),
  `Data.Complex` (`Complex`), `Numeric`, `System.Time` (`Time`),
  `System.Locale` (`Locale`), `System.CPUTime` (`CPUTime`) and
  `System.Random` (`Random`) are Haskell modules in
  `haskell_lite/lib/`, read only when imported. Local time uses the
  current offset from UTC (no time-zone rules), and `Random`'s numbers are
  its own (L'Ecuyer's generator, as GHC's random up to 1.1). `System.IO` has the
  three handles (`hPutStrLn stdout`, `hGetLine stdin`, `hFlush`, ...) and
  `catchIOError` (also `catch`) catches IO errors.
- **Your own modules** (since 1 December 2026, with `hlite.sh`): `import A`
  reads `A.hs` (`A.B`: `A/B.hs`) next to the main program; `qualified`,
  `as`, `hiding`, import and export lists (also `T(..)` and `module M`)
  work, and fixity declarations count across modules. The whole program is
  compiled at once; a name that two modules define gets a hidden suffix in
  the generated code. Two modules defining the same *operator* is not
  supported (a clear message).

A larger example, using a class, a record, a monad and a map:

```haskell
import qualified Data.Map as M

data Account = Account { owner :: String, balance :: Int } deriving Show

class Describe a where
  describe :: a -> String
  describe _ = "something"

instance Describe Account where
  describe a = owner a ++ " has " ++ show (balance a)

withdraw :: Int -> Account -> Either String Account
withdraw n a
  | n > balance a = Left ("not enough money for " ++ owner a)
  | otherwise = Right a { balance = balance a - n }

transfer :: Int -> Account -> Account -> Either String (Account, Account)
transfer n from to = do
  from2 <- withdraw n from
  return (from2, to { balance = balance to + n })

main :: IO ()
main = do
  let ann = Account { owner = "Ann", balance = 100 }
      bob = Account { owner = "Bob", balance = 20 }
  print (transfer 30 ann bob)
  print (transfer 300 ann bob)
  mapM_ (putStrLn . describe) [ann, bob]
  let totals = M.fromListWith (+) [(owner a, balance a) | a <- [ann, bob, ann]]
  print (M.toList totals)
```

Output:

```
Right (Account {owner = "Ann", balance = 70},Account {owner = "Bob", balance = 50})
Left "not enough money for Ann"
Ann has 100
Bob has 20
[("Ann",200),("Bob",20)]
```

### Records

```haskell
data Point = Point { px :: Int, py :: Int } deriving (Show, Eq)

origin = Point { px = 0, py = 0 }      -- fields in any order
moved = origin { py = 5 }               -- update
mirror p@Point { px = x } = p { px = negate x }   -- record pattern
```

A missing field in a construction is only an error when it is used (GHC
warns about it). Unknown or duplicated fields, and fields of the wrong
constructor, are compile-time errors.

### Your own monad

```haskell
data State s a = State (s -> (a, s))

runState :: State s a -> s -> (a, s)
runState (State f) s = f s

instance Functor (State s) where
  fmap f (State g) = State (\s -> let (a, s2) = g s in (f a, s2))

instance Applicative (State s) where
  pure a = State (\s -> (a, s))
  State f <*> State g = State (\s -> let (h, s2) = f s
                                         (a, s3) = g s2 in (h a, s3))

instance Monad (State s) where
  State g >>= k = State (\s -> let (a, s2) = g s in runState (k a) s2)

tick :: State Int Int
tick = State (\n -> (n, n + 1))

label :: [a] -> State Int [(Int, a)]
label xs = mapM (\x -> do { n <- tick; return (n, x) }) xs
```

`runState (label "abc") 0` gives `([(0,'a'),(1,'b'),(2,'c')],3)`.

## Libraries

Besides the Prelude:

- **Data.List**: `sort`, `sortBy`, `sortOn`, `group`, `groupBy`, `nub`,
  `partition`, `insert`, `delete`, `union`, `intersect`, `intercalate`,
  `intersperse`, `transpose`, `isPrefixOf`, `isSuffixOf`, `isInfixOf`,
  `stripPrefix`, `tails`, `inits`, `subsequences`, `permutations` (in GHC's
  order), `find`, `findIndex`, `elemIndex`, `scanl`, `scanr`, `zipWith3`,
  `unzip3`, `maximumBy`, `minimumBy`; `comparing` and `on`.
- **Data.Maybe**: `fromMaybe`, `isJust`, `isNothing`, `catMaybes`,
  `mapMaybe`, `fromJust`, `maybe`.
- **Data.Char**: `ord`, `chr`, `isDigit`, `isAlpha`, `isSpace`, `isUpper`,
  `toUpper`, `toLower`, `digitToInt`, ...
- **Control.Monad**: `mapM`, `mapM_`, `forM`, `forM_`, `sequence`,
  `sequence_`, `when`, `unless`, `replicateM`, `replicateM_`, `foldM`,
  `zipWithM`, `zipWithM_`, `join`, `void`, `liftA2`, `>=>`, `=<<`.
- **Data.Map** and **Data.Set** (also `Data.Map.Strict`): a weight-balanced
  tree as in the `containers` package, written in Haskell lite itself.
  `fromList`, `fromListWith`, `insert`, `insertWith`, `delete`, `lookup`,
  `!`, `!?`, `member`, `findWithDefault`, `adjust`, `alter`, `update`,
  `toList`, `keys`, `elems`, `foldr`, `foldrWithKey`, `map`, `filter`,
  `union`, `unionWith`, `intersectionWith`, `difference`, `lookupMin`,
  `findMax`, `keysSet`, ... Use them qualified
  (`import qualified Data.Map as M`) or with an import list
  (`import Data.Map (Map, fromList)`). `fmap` works on a map.
- **read** for `Int` and `Double`.

## Tables and pictures in the notebook

A Haskell cell whose value has type `Display` is shown as a table, as
Markdown or as a picture, just like the `D.` functions of Sapl cells:

```haskell
table ["word", "count"] [[w, show (length ws)] | ws@(w : _) <- group (sort (words "the cat and the dog"))]
bar [3, 1, 4, 1, 5]
lineChart [sin (x / 10) | x <- [0 .. 60]]
plot [(x, sin x * exp (-x / 5)) | x <- [0, 0.1 .. 12]]
picture [disc yellow (0, 0) 0.6, disc black (-0.2, 0.2) 0.08, disc black (0.2, 0.2) 0.08]
column [markdown "# Result", text "plain text"]
```

- `table headers rows` — rows of strings;
- `markdown`, `text`, `column` (several displays below each other);
- `bar` and `lineChart` (a list of `Int` or `Double`), `plot` (points
  `(x, y)`, scaled to fit);
- `picture` with shapes: `disc`, `circle` (centre and radius), `rect`,
  `filledRect`, `ellipse`, `line`, `polygon`, `textAt`, and the colours
  `black`, `red`, `blue`, `green`, `yellow`, ... Coordinates run from -1 to
  1, with (0, 0) in the middle.

## Interactive cells, forms and input in the notebook

Since 1 December 2026 a Haskell cell can be interactive, as in Elm (the
notebook *Haskell lite: interactive cells*,
`notebooks/haskell_interactive.spp`):

```haskell
data Event = Click Double Double | Key String | Tick Int | Input String String

interactive (Sieve 1 []) sieveStep sieveView      -- update :: Event -> m -> m, view :: m -> Display
animated 40 (Ball 0 0 0.03 0.02) ballStep ballView  -- also a Tick every 40 ms
```

- A click in the output (x and y from -1 to 1), a key (click in the output
  first), a `Tick`, or a change in the view's form is an `Event`; `update`
  gives the next model and the cell shows `view model`. The model stays in
  the session: running the cell again starts at the first model.
- In the view: `form [("size", IntField 3), ("colour", ChoiceField ["red",
  "blue"] "red"), ("dots", BoolField False)]` (also `DoubleField`,
  `TextField`) gives `Input "size" "4"` and so on; `slider low high n` and
  `choice options s` give `Input "" value`. Outside an interactive cell
  they show as text.

**Input box.** An IO cell that stops because `getLine`, `getChar` or
`readLn` finds no more input shows an input box under its output. A line
typed there is added to the cell's input (after the stdin cell above it, if
any), and the cell runs again from the start; the typed lines are echoed in
the output, so it reads like a session at a terminal. The lines stay until
the cell changes, or until **↺ start again**.

## Speed

Running time of the twelve core benchmarks of the repository, written as
ordinary Haskell, compared with the same programs written by hand in Sapl
(the JMVM's own language) and with the MicroHs back-end (the MicroHs
front-end with a JMVM back-end, which keeps type-class dictionaries at run
time). Seconds, native JMVM (`runfast`), 7 November 2026:

| benchmark | Haskell lite | MicroHs back-end | hand-written Sapl | Haskell lite / Sapl |
|---|---:|---:|---:|---:|
| fib | 0.23 | 0.23 | 0.23 | 1.00× |
| primes | 0.26 | 0.36 | 0.22 | 1.18× |
| queens | 0.14 | 0.18 | 0.14 | 1.00× |
| hamming | 0.46 | 0.63 | 0.37 | 1.24× |
| sort | 0.37 | 0.42 | 0.26 | 1.42× |
| twice | 0.54 | 0.45 | 0.62 | 0.87× |
| match | 0.24 | 0.34 | 0.22 | 1.09× |
| knights | 0.07 | 0.08 | 0.05 | 1.40× |
| sprimes | 0.56 | 0.89 | 0.57 | 0.98× |
| eval | 0.32 | 0.35 | 0.31 | 1.03× |
| parsetest | 0.50 | 0.81 | 0.53 | 0.94× |
| prolog | 0.29 | 0.26 | 0.19 | 1.53× |

In short: Haskell lite code runs within 1.0–1.5× of hand-written Sapl
(geometric mean 1.12×), and is as fast as or faster than the MicroHs
back-end on ten of the twelve, because type classes are resolved at compile
time. For sort and hamming most of the gap comes from Haskell's lazy list
elements: the hand-written Sapl versions use lists with a strict head,
which is faster but not Haskell's semantics. Knights and prolog have not
been analysed yet. Specialisation also
means no dictionary passing, no boxing of class methods, and `==`, `<` and
`show` generated for exactly the types used.

For comparison with GHC: building a `Data.Map` with 200,000 `insertWith`
operations takes 0.30 s, GHC with `-O` 0.10 s.

## How it is tested

- **Running programs** (`toets_hlite.sh`): 118 programs — the twelve
  benchmarks, programs for each feature, type classes, `Double`,
  `Data.List`, `Data.Map`, monads, records, the Haskell 98 suite (`h98/`,
  including multi-module programs) — are run with Haskell lite and
  compiled with GHC (`ghc -O`, or expected output for `Time`/`Random`);
  117 of 118 match (the one difference is a 62-bit `Int` overflow).
- **Types** (`toets_typen.sh`, 129 programs): the types Haskell lite infers
  are written back into the source as type signatures, with their
  contexts; GHC must accept them (with `-Wredundant-constraints`) and give
  the same output. Programs with type errors must be rejected.
- **Parsing** (`toets_parser.sh`, 57 programs): the parse tree, printed back
  as Haskell with explicit braces and parentheses, is compared with the
  parse of MicroHs, and with fixity resolution.
- **Notebook**: browser tests in headless Chrome for WebSapl and the
  Workbench.

## Differences from GHC

- **Numbers.** `Int` is 62 bits (the JMVM's tagged integers), so overflow
  differs from GHC's 64 bits. `Double` is the JMVM's 32-bit float — as
  precise as Haskell's `Float`; `show` prints it like GHC prints a `Float`.
  `Integer` has arbitrary precision (since 1 December 2026), and numbers
  without a signature default to it, as in Haskell 98: `product [1..25]` is
  exact. That is slower than `Int` (a recursive `fib` without a signature
  runs about 3× slower), so give hot code an `Int` signature, or write
  `default (Int, Double)` at the top of the module (the report's `default`
  declaration; `default ()` turns defaulting off).
  `Rational` (`Data.Ratio`: `%`, `numerator`, `denominator`), your own
  `Num` and `Fractional` instances, `toRational`/`fromRational` and
  `realToFrac` work too.
- **Foldable and Traversable** are not classes: `sum`, `length`, `mapM`,
  `traverse`, ... work on lists. Use `M.elems m` for a map.
- **Fixity declarations** (`infixl 6 <+>`, also for a backquoted function
  and in a `where`/`let`) work since 30 November 2026; an operator without
  one is `infixl 9`.
- **Show**: an own instance may define `show` or `showsPrec` (with
  `shows`, `showString`, `showChar`, `showParen`); only with `showsPrec`
  does it get parentheses inside a constructor (`Just (Point 1 2)`), as in
  GHC.
- **Input** (since 30 November 2026): `getLine`, `getChar`,
  `getContents`, `interact`, `readLn`, `isEOF`. Natively from stdin (a file
  or a pipe, not a terminal); in a notebook from a cell of kind "invoer"
  (`//%% [stdin]`) above the cell.
- **Constructors written as operators** (`data Op = Int :+: Int`) work
  (since 1 December 2026), and derived `Show` writes them infix.
- **newtype** works (since 30 November 2026), as a data type with one field
  whose patterns are lazy: the same meaning as in Haskell, but with a box at
  run time. **n+k patterns** work in the arguments of a function, and
  **Bounded** (with `deriving Bounded`) for `Int`, `Char`, `Bool`, `()`,
  tuples and your own types; `maxBound :: Int` is the platform's largest
  JMVM integer.
- **Records**: no `{..}` (RecordWildCards) and no field puns.
- **Read** (since 1 December 2026): `read`, `reads`, `readsPrec`, `lex`,
  `readParen`, `deriving Read`, also for records (`P {x = 1, y = 2}`) and
  constructors written as operators (`a :+: b`, with their fixity).
- **Classes**: single-parameter classes only; no kind inference (an
  instance like `instance Functor Int` is rejected with a clear message);
  a failing pattern in a `do` of your own monad without `MonadFail` is a
  run-time error.
- **Modules**: own modules work in whole programs (`hlite.sh`). A notebook
  is module Main (all Haskell cells together) and can import the library
  modules (`Data.Array`, `Numeric`, `System.Time`, `System.Random`, ...;
  since 2 December 2026, example notebook
  `notebooks/haskell_libraries.spp`); in WebSapl there are no own module
  files. A module is compiled together with the program, not separately.
- **Floats**: `cosh` and `sinh` are computed from `exp` and can differ from
  GHC's `Float` in the last digit.
- **Notebook** (WebSapl, since 30 November 2026): Haskell cells run in the
  notebook's incremental session with the Sapl cells; a changed cell is
  translated again with the whole program, but only what changed is
  compiled again. Interactive cells and forms work since 1 December 2026
  (see above), but a form shows named fields, not a record of your own
  type as `D.form` does in a Sapl cell.
