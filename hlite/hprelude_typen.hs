-- micro_haskell/hlite/hprelude_typen.hs -- de typen van de Prelude van
-- Haskell lite (hprelude.spp), voor de typechecker (typen.spp, H1).
-- Gelezen door de eigen parser. De standaardklassen staan hier als class
-- (H3); hun instances voor Int, Char, (), lijsten en tupels zijn ingebouwd in
-- typen.spp (Int is het enige getaltype), de rest via deriving of instance. Elke naam die een programma uit de
-- Prelude mag gebruiken, staat hier. De overladen functies (met Eq, Ord,
-- Show of Enum) hebben onderaan een body in Haskell lite: die worden per
-- type gespecialiseerd, net als die van het programma (H2b). De rest is
-- in Sapl (hprelude.spp).
module Prelude where

data Bool = False | True deriving (Eq, Ord, Show, Read, Enum, Bounded)
data Maybe a = Nothing | Just a deriving (Eq, Ord, Show, Read)
data Either a b = Left a | Right b deriving (Eq, Ord, Show, Read)
data Ordering = LT | EQ | GT deriving (Eq, Ord, Show, Read, Enum, Bounded)

(:) :: a -> [a] -> [a]

-- == De standaardklassen ==

class Eq a where
  (==), (/=) :: a -> a -> Bool
  x /= y = not (x == y)
  x == y = not (x /= y)

class Eq a => Ord a where
  compare :: a -> a -> Ordering
  (<), (<=), (>), (>=) :: a -> a -> Bool
  max, min :: a -> a -> a
  compare x y = if x == y then EQ else if x <= y then LT else GT
  x < y = case compare x y of { LT -> True ; _ -> False }
  x <= y = case compare x y of { GT -> False ; _ -> True }
  x > y = case compare x y of { GT -> True ; _ -> False }
  x >= y = case compare x y of { LT -> False ; _ -> True }
  max x y = if x <= y then y else x
  min x y = if x <= y then x else y

-- showsPrec (Haskell 98, 30 November 2026): an instance defines show or
-- showsPrec. typgebruik.spp shows every type through its show function
-- per type (hs_K d x r), which is showsPrec; for an own instance that
-- function calls the instance's showsPrec, or its show.
class Show a where
  showsPrec :: Int -> a -> String -> String
  show :: a -> String
  showsPrec _ x s = show x ++ s
  show x = showsPrec 0 x ""

type ShowS = String -> String

shows :: Show a => a -> ShowS
shows x = showsPrec 0 x

showString :: String -> ShowS
showChar :: Char -> ShowS
showParen :: Bool -> ShowS -> ShowS

class Num a where
  (+), (-), (*) :: a -> a -> a
  negate, abs, signum :: a -> a
  fromInteger :: Integer -> a
  x - y = x + negate y
  negate x = fromInteger 0 - x

class (Num a, Ord a) => Real a where
  toRational :: a -> Rational

class (Real a, Enum a) => Integral a where
  quot, rem, div, mod :: a -> a -> a
  divMod, quotRem :: a -> a -> (a, a)
  toInteger :: a -> Integer

class Num a => Fractional a where
  (/) :: a -> a -> a
  recip :: a -> a
  fromRational :: Rational -> a
  recip x = 1 / x
  x / y = x * recip y

class Fractional a => Floating a where
  pi :: a
  exp, log, sqrt, sin, cos, tan, asin, acos, atan :: a -> a
  sinh, cosh, tanh, asinh, acosh, atanh :: a -> a
  (**), logBase :: a -> a -> a

class (Real a, Fractional a) => RealFrac a where
  truncate, round, ceiling, floor :: Integral b => a -> b
  properFraction :: Integral b => a -> (b, a)

-- RealFloat (Haskell 98, 30 November 2026): only Double (the JMVM's 32-bit
-- float).
class (RealFrac a, Floating a) => RealFloat a where
  floatRadix, floatDigits :: a -> Int
  floatRange :: a -> (Int, Int)
  decodeFloat :: a -> (Int, Int)
  encodeFloat :: Int -> Int -> a
  exponent :: a -> Int
  significand :: a -> a
  scaleFloat :: Int -> a -> a
  isNaN, isInfinite, isDenormalized, isNegativeZero, isIEEE :: a -> Bool
  atan2 :: a -> a -> a

realToFrac :: (Real a, Fractional b) => a -> b

-- fromIntegral and realToFrac between types other than Int, Integer and
-- Double (typgebruik.spp chooses these; between those three the primitives).
fromIntegralG :: (Integral a, Num b) => a -> b
fromIntegralG x = fromInteger (toInteger x)

realToFracG :: (Real a, Fractional b) => a -> b
realToFracG x = fromRational (toRational x)

-- Immutable vectors with lazy elements, for the library module Data.Array
-- (micro_haskell/hlite/lib/Data/Array.hs, Haskell 98 section E, 1 December
-- 2026). A Vec_ is a VM array (hprelude.spp); Vec_ itself is never built.
data Vec_ a = Vec_
vecFromList_ :: Int -> [a] -> Vec_ a
vecIndex_ :: Vec_ a -> Int -> a
vecToList_ :: Vec_ a -> [a]
vecUpdate_ :: Vec_ a -> [(Int, a)] -> Vec_ a
vecAccum_ :: (e -> a -> e) -> Vec_ e -> [(Int, a)] -> Vec_ e

-- The clock and global state, for the library modules Time, CPUTime and
-- Random (2 December 2026). sysClock_ k is the VM's sysClock: 0 the wall
-- clock in microseconds since 1970 UTC, 1 the CPU time in microseconds, 2 a
-- monotonic timer in microseconds, 3 the local offset from UTC in seconds.
-- localOffset_ () is that offset outside IO (as GHC's Show ClockTime does
-- with unsafePerformIO). globalGet_ k d is the value in global slot k (0-15),
-- d while it is empty; slot 0 holds Random's global generator.
sysClock_ :: Int -> IO Int
localOffset_ :: () -> Int
globalGet_ :: Int -> a -> IO a
globalSet_ :: Int -> a -> IO ()

-- Ratio and Rational (Haskell 98 section C, report ch. 12, 1 December 2026).
-- A Ratio is always reduced, with a positive denominator. MkRatio is the
-- constructor (the report's :%); hprelude.spp makes literals (hp_ratLit)
-- and converts Double (hp_toRatD, hp_ratToD).
data Ratio a = MkRatio a a
type Rational = Ratio Integer

infixl 7 %
(%) :: Integral a => a -> a -> Ratio a
x % y = reduce (x * signum y) (abs y)

reduce :: Integral a => a -> a -> Ratio a
reduce x y
  | y == 0 = error "Ratio has zero denominator"
  | otherwise = MkRatio (x `quot` d) (y `quot` d)
  where d = gcd x y

numerator, denominator :: Integral a => Ratio a -> a
numerator (MkRatio x _) = x
denominator (MkRatio _ y) = y

instance Integral a => Eq (Ratio a) where
  MkRatio x y == MkRatio x' y' = x == x' && y == y'

instance Integral a => Ord (Ratio a) where
  compare (MkRatio x y) (MkRatio x' y') = compare (x * y') (x' * y)

instance Integral a => Num (Ratio a) where
  MkRatio x y + MkRatio x' y' = reduce (x * y' + x' * y) (y * y')
  MkRatio x y - MkRatio x' y' = reduce (x * y' - x' * y) (y * y')
  MkRatio x y * MkRatio x' y' = reduce (x * x') (y * y')
  negate (MkRatio x y) = MkRatio (negate x) y
  abs (MkRatio x y) = MkRatio (abs x) y
  signum (MkRatio x _) = MkRatio (signum x) 1
  fromInteger x = MkRatio (fromInteger x) 1

instance Integral a => Fractional (Ratio a) where
  MkRatio x y / MkRatio x' y' = (x * y') % (y * x')
  recip (MkRatio x y)
    | x == 0 = error "Ratio has zero denominator"
    | x < 0 = MkRatio (negate y) (negate x)
    | otherwise = MkRatio y x
  fromRational r = fromInteger (numerator r) % fromInteger (denominator r)

instance Integral a => Real (Ratio a) where
  toRational (MkRatio x y) = MkRatio (toInteger x) (toInteger y)

instance Integral a => RealFrac (Ratio a) where
  properFraction (MkRatio x y) = (fromIntegral q, MkRatio r y) where (q, r) = quotRem x y
  truncate (MkRatio x y) = fromIntegral (x `quot` y)
  floor (MkRatio x y) = fromIntegral (x `div` y)
  ceiling (MkRatio x y) = fromIntegral (negate (negate x `div` y))
  round r = let (n, f) = properFraction r
                m = if f < 0 then n - 1 else n + 1
            in case compare (abs f) (MkRatio 1 2) of
                 LT -> n
                 GT -> m
                 EQ -> if even n then n else m

instance Integral a => Enum (Ratio a) where
  succ x = x + 1
  pred x = x - 1
  toEnum n = MkRatio (fromIntegral n) 1
  fromEnum r = fromInteger (truncate r)
  enumFrom x = x : enumFrom (x + 1)
  enumFromThen x y = x : enumFromThen y (y + y - x)
  enumFromTo x lim = takeWhile (<= lim + MkRatio 1 2) (enumFrom x)
  enumFromThenTo x y lim
    | y >= x = takeWhile (<= lim + (y - x) / 2) (enumFromThen x y)
    | otherwise = takeWhile (>= lim + (y - x) / 2) (enumFromThen x y)

instance (Show a, Integral a) => Show (Ratio a) where
  showsPrec p (MkRatio x y) = showParen (p > 7) (showsPrec 8 x . showString " % " . showsPrec 8 y)

-- Read (Haskell 98, 30 November 2026): readsPrec per type is chosen by
-- typgebruik.spp: the readers below for built-in types, a generated hr_K for
-- a derived instance (with readsConK, readField, readDone), or an own
-- instance. read on Int and Double uses hp_readInt/hp_readD directly.
type ReadS a = String -> [(a, String)]

class Read a where
  readsPrec :: Int -> ReadS a

-- Bounded (Haskell 98, 30 November 2026): typgebruik.spp chooses the
-- constant per type (Int, Char, (), tuples, derived types).
class Bounded a where
  minBound, maxBound :: a

class Enum a where
  succ, pred :: a -> a
  toEnum :: Int -> a
  fromEnum :: a -> Int
  enumFrom :: a -> [a]
  enumFromTo, enumFromThen :: a -> a -> [a]
  enumFromThenTo :: a -> a -> a -> [a]

gcd, lcm :: Integral a => a -> a -> a

-- Functor, Applicative, Monad (H4, 7 november 2026): klassen over een
-- typeconstructor. Instances voor Maybe, [], Either e en IO (en Functor
-- voor Map); mapM, when, ... werken in elke monade, over lijsten (geen
-- Foldable/Traversable).
class Functor f where
  fmap :: (a -> b) -> f a -> f b
  (<$) :: a -> f b -> f a
  x <$ m = fmap (const x) m

class Functor f => Applicative f where
  pure :: a -> f a
  (<*>) :: f (a -> b) -> f a -> f b
  (*>) :: f a -> f b -> f b
  a *> b = fmap (const id) a <*> b
  (<*) :: f a -> f b -> f a
  a <* b = fmap const a <*> b

class Applicative m => Monad m where
  (>>=) :: m a -> (a -> m b) -> m b
  (>>) :: m a -> m b -> m b
  m >> k = m >>= \_ -> k
  return :: a -> m a
  return x = pure x

class Monad m => MonadFail m where
  fail :: String -> m a

instance Functor Maybe where
  fmap f Nothing = Nothing
  fmap f (Just x) = Just (f x)

instance Applicative Maybe where
  pure x = Just x
  Nothing <*> m = Nothing
  Just f <*> m = fmap f m

instance Monad Maybe where
  Nothing >>= k = Nothing
  Just x >>= k = k x

instance MonadFail Maybe where
  fail s = Nothing

instance Functor [] where
  fmap f xs = map f xs

instance Applicative [] where
  pure x = [x]
  fs <*> xs = [f x | f <- fs, x <- xs]

instance Monad [] where
  xs >>= k = concatMap k xs

instance MonadFail [] where
  fail s = []

instance Functor (Either e) where
  fmap f (Left e) = Left e
  fmap f (Right x) = Right (f x)

instance Applicative (Either e) where
  pure x = Right x
  Left e <*> m = Left e
  Right f <*> m = fmap f m

instance Monad (Either e) where
  Left e >>= k = Left e
  Right x >>= k = k x

-- IO: de methoden roepen de primitieven van hprelude.spp aan.
ioReturn :: a -> IO a
ioBind :: IO a -> (a -> IO b) -> IO b
ioThen :: IO a -> IO b -> IO b

instance Functor IO where
  fmap f m = ioBind m (\x -> ioReturn (f x))

instance Applicative IO where
  pure x = ioReturn x
  mf <*> mx = ioBind mf (\f -> ioBind mx (\x -> ioReturn (f x)))

instance Monad IO where
  m >>= k = ioBind m k
  m >> k = ioThen m k
  return x = ioReturn x

instance MonadFail IO where
  fail s = error s

(<$>) :: Functor f => (a -> b) -> f a -> f b
f <$> x = fmap f x

(=<<) :: Monad m => (a -> m b) -> m a -> m b
f =<< m = m >>= f

(>=>) :: Monad m => (a -> m b) -> (b -> m c) -> a -> m c
f >=> g = \x -> f x >>= g

liftA2 :: Applicative f => (a -> b -> c) -> f a -> f b -> f c
liftA2 f a b = fmap f a <*> b

join :: Monad m => m (m a) -> m a
join mm = mm >>= id

void :: Functor f => f a -> f ()
void m = fmap (const ()) m

mapM :: Monad m => (a -> m b) -> [a] -> m [b]
mapM f [] = return []
mapM f (x : xs) = f x >>= \y -> mapM f xs >>= \ys -> return (y : ys)

traverse :: Applicative f => (a -> f b) -> [a] -> f [b]
traverse f [] = pure []
traverse f (x : xs) = liftA2 (:) (f x) (traverse f xs)

forM :: Monad m => [a] -> (a -> m b) -> m [b]
forM xs f = mapM f xs

sequence :: Monad m => [m a] -> m [a]
sequence ms = mapM id ms

mapM_ :: Monad m => (a -> m b) -> [a] -> m ()
mapM_ f [] = return ()
mapM_ f (x : xs) = f x >> mapM_ f xs

forM_ :: Monad m => [a] -> (a -> m b) -> m ()
forM_ xs f = mapM_ f xs

sequence_ :: Monad m => [m a] -> m ()
sequence_ ms = mapM_ id ms

when :: Applicative f => Bool -> f () -> f ()
when c m = if c then m else pure ()

unless :: Applicative f => Bool -> f () -> f ()
unless c m = if c then pure () else m

replicateM :: Applicative f => Int -> f a -> f [a]
replicateM n m = if n <= 0 then pure [] else liftA2 (:) m (replicateM (n - 1) m)

replicateM_ :: Applicative f => Int -> f a -> f ()
replicateM_ n m = if n <= 0 then pure () else m *> replicateM_ (n - 1) m

foldM :: Monad m => (b -> a -> m b) -> b -> [a] -> m b
foldM f z [] = return z
foldM f z (x : xs) = f z x >>= \z2 -> foldM f z2 xs

zipWithM :: Applicative f => (a -> b -> f c) -> [a] -> [b] -> f [c]
zipWithM f xs ys = sequenceA (zipWith f xs ys)

zipWithM_ :: Applicative f => (a -> b -> f c) -> [a] -> [b] -> f ()
zipWithM_ f xs ys = sequenceA_ (zipWith f xs ys)

sequenceA :: Applicative f => [f a] -> f [a]
sequenceA ms = traverse id ms

sequenceA_ :: Applicative f => [f a] -> f ()
sequenceA_ [] = pure ()
sequenceA_ (m : ms) = m *> sequenceA_ ms

-- IO
putStr :: String -> IO ()
putStrLn :: String -> IO ()

-- Input (Haskell 98, 30 November 2026): from stdin natively, from the stdin
-- cell in a notebook (hprelude.spp, "Input").
getLine :: IO String
getChar :: IO Char
getContents :: IO String
isEOF :: IO Bool
interact :: (String -> String) -> IO ()

readIO :: Read a => String -> IO a
readIO s = return (read s)

readLn :: Read a => IO a
readLn = getLine >>= readIO
print :: Show a => a -> IO ()
putChar :: Char -> IO ()

-- functies
id :: a -> a
const :: a -> b -> a
flip :: (a -> b -> c) -> b -> a -> c
(.) :: (b -> c) -> (a -> b) -> a -> c
($) :: (a -> b) -> a -> b
($!) :: (a -> b) -> a -> b
seq :: a -> b -> b
fst :: (a, b) -> a
snd :: (a, b) -> b
curry :: ((a, b) -> c) -> a -> b -> c
uncurry :: (a -> b -> c) -> (a, b) -> c
not :: Bool -> Bool
otherwise :: Bool
until :: (a -> Bool) -> (a -> a) -> a -> a
error :: String -> a
undefined :: a
maybe :: b -> (a -> b) -> Maybe a -> b
either :: (a -> c) -> (b -> c) -> Either a b -> c

-- getallen en tekens
(&&), (||) :: Bool -> Bool -> Bool
(^) :: (Num a, Integral b) => a -> b -> a
subtract :: Num a => a -> a -> a

-- sum, product, (^) and subtract on a type with an own Num instance
-- (typgebruik.spp chooses these; on Int, Integer and Double the primitives).
sumNum, productNum :: Num a => [a] -> a
sumNum xs = foldl (+) 0 xs
productNum xs = foldl (*) 1 xs

powNum :: (Num a, Integral b) => a -> b -> a
powNum x n
  | n < 0 = error "Negative exponent"
  | n == 0 = 1
  | even n = powNum (x * x) (n `div` 2)
  | otherwise = x * powNum x (n - 1)

subtractNum :: Num a => a -> a -> a
subtractNum a b = b - a
fromIntegral :: (Integral a, Num b) => a -> b
even, odd :: Integral a => a -> Bool
ord :: Char -> Int
chr :: Int -> Char
isDigit, isUpper, isLower, isAlpha, isAlphaNum, isSpace :: Char -> Bool
toUpper, toLower :: Char -> Char
digitToInt :: Char -> Int

-- Haskell 98's Char module (1 December 2026): digitToInt also for hex digits.
intToDigit :: Int -> Char
intToDigit i
  | i >= 0 && i <= 9 = toEnum (fromEnum '0' + i)
  | i >= 10 && i <= 15 = toEnum (fromEnum 'a' + i - 10)
  | otherwise = error "Char.intToDigit: not a digit"

isHexDigit, isOctDigit :: Char -> Bool
isHexDigit c = isDigit c || (c >= 'a' && c <= 'f') || (c >= 'A' && c <= 'F')
isOctDigit c = c >= '0' && c <= '7'

-- The shortest digits of a Double >= 0 and k with x = 0.ds * 10^k (GHC's
-- floatToDigits 10), for the library module Numeric.
floatToDigits10_ :: Double -> ([Int], Int)

-- lijsten
(++) :: [a] -> [a] -> [a]
map :: (a -> b) -> [a] -> [b]
filter :: (a -> Bool) -> [a] -> [a]
foldr :: (a -> b -> b) -> b -> [a] -> b
foldl, foldl' :: (b -> a -> b) -> b -> [a] -> b
foldr1, foldl1 :: (a -> a -> a) -> [a] -> a
sum, product :: Num a => [a] -> a
length :: [a] -> Int
concat :: [[a]] -> [a]
concatMap :: (a -> [b]) -> [a] -> [b]
take, drop :: Int -> [a] -> [a]
splitAt :: Int -> [a] -> ([a], [a])
head, last :: [a] -> a
tail, init, reverse :: [a] -> [a]
null :: [a] -> Bool
zip :: [a] -> [b] -> [(a, b)]
zip3 :: [a] -> [b] -> [c] -> [(a, b, c)]
zipWith :: (a -> b -> c) -> [a] -> [b] -> [c]
unzip :: [(a, b)] -> ([a], [b])
replicate :: Int -> a -> [a]
iterate :: (a -> a) -> a -> [a]
repeat :: a -> [a]
cycle :: [a] -> [a]
takeWhile, dropWhile :: (a -> Bool) -> [a] -> [a]
span, break :: (a -> Bool) -> [a] -> ([a], [a])
and, or :: [Bool] -> Bool
any, all :: (a -> Bool) -> [a] -> Bool
(!!) :: [a] -> Int -> a
lines, words :: String -> [String]
unlines, unwords :: [String] -> String

-- == Overladen functies met een body (H2b) ==

elem :: Eq a => a -> [a] -> Bool
elem x [] = False
elem x (y : ys) = x == y || elem x ys

notElem :: Eq a => a -> [a] -> Bool
notElem x ys = not (elem x ys)

lookup :: Eq a => a -> [(a, b)] -> Maybe b
lookup k [] = Nothing
lookup k ((a, b) : rest) = if k == a then Just b else lookup k rest

maximum :: Ord a => [a] -> a
maximum (x : xs) = foldl' max x xs

minimum :: Ord a => [a] -> a
minimum (x : xs) = foldl' min x xs

nub :: Eq a => [a] -> [a]
nub [] = []
nub (x : xs) = x : nub (filter (/= x) xs)

-- == Data.List, Data.Maybe, Data.Ord, Data.Function (in Haskell lite) ==
-- Ook een functie zonder klasse komt alleen in het programma als het haar
-- gebruikt (als kopie f__, typgebruik.spp).

sortBy :: (a -> a -> Ordering) -> [a] -> [a]
sortBy cmp xs = mergeAll (map (\x -> [x]) xs)
  where
    mergeAll [] = []
    mergeAll [ys] = ys
    mergeAll yss = mergeAll (mergePairs yss)
    mergePairs (a : b : rest) = merge a b : mergePairs rest
    mergePairs yss = yss
    merge [] bs = bs
    merge as [] = as
    merge (a : as) (b : bs) = case cmp a b of
      GT -> b : merge (a : as) bs
      _ -> a : merge as (b : bs)

sort :: Ord a => [a] -> [a]
sort xs = sortBy compare xs

sortOn :: Ord b => (a -> b) -> [a] -> [a]
sortOn f xs = map snd (sortBy (\a b -> compare (fst a) (fst b)) [(f x, x) | x <- xs])

insertBy :: (a -> a -> Ordering) -> a -> [a] -> [a]
insertBy cmp x [] = [x]
insertBy cmp x (y : ys) = case cmp x y of
  GT -> y : insertBy cmp x ys
  _ -> x : y : ys

insert :: Ord a => a -> [a] -> [a]
insert x ys = insertBy compare x ys

comparing :: Ord b => (a -> b) -> a -> a -> Ordering
comparing f a b = compare (f a) (f b)

on :: (b -> b -> c) -> (a -> b) -> a -> a -> c
on g f a b = g (f a) (f b)

maximumBy :: (a -> a -> Ordering) -> [a] -> a
maximumBy cmp (x : xs) = foldl (\m y -> case cmp y m of { LT -> m ; _ -> y }) x xs

minimumBy :: (a -> a -> Ordering) -> [a] -> a
minimumBy cmp (x : xs) = foldl (\m y -> case cmp y m of { LT -> y ; _ -> m }) x xs

groupBy :: (a -> a -> Bool) -> [a] -> [[a]]
groupBy eq [] = []
groupBy eq (x : xs) = (x : ys) : groupBy eq zs
  where (ys, zs) = span (eq x) xs

group :: Eq a => [a] -> [[a]]
group xs = groupBy (==) xs

partition :: (a -> Bool) -> [a] -> ([a], [a])
partition p xs = (filter p xs, filter (not . p) xs)

isPrefixOf :: Eq a => [a] -> [a] -> Bool
isPrefixOf [] ys = True
isPrefixOf (x : xs) [] = False
isPrefixOf (x : xs) (y : ys) = x == y && isPrefixOf xs ys

isSuffixOf :: Eq a => [a] -> [a] -> Bool
isSuffixOf xs ys = isPrefixOf (reverse xs) (reverse ys)

isInfixOf :: Eq a => [a] -> [a] -> Bool
isInfixOf xs ys = any (isPrefixOf xs) (tails ys)

stripPrefix :: Eq a => [a] -> [a] -> Maybe [a]
stripPrefix [] ys = Just ys
stripPrefix (x : xs) (y : ys) = if x == y then stripPrefix xs ys else Nothing
stripPrefix xs [] = Nothing

intersperse :: a -> [a] -> [a]
intersperse sep [] = []
intersperse sep (x : xs) = x : go xs
  where
    go [] = []
    go (y : ys) = sep : y : go ys

intercalate :: [a] -> [[a]] -> [a]
intercalate sep xss = concat (intersperse sep xss)

transpose :: [[a]] -> [[a]]
transpose [] = []
transpose ([] : xss) = transpose xss
transpose ((x : xs) : xss) = (x : [h | (h : _) <- xss]) : transpose (xs : [t | (_ : t) <- xss])

zipWith3 :: (a -> b -> c -> d) -> [a] -> [b] -> [c] -> [d]
zipWith3 f (a : as) (b : bs) (c : cs) = f a b c : zipWith3 f as bs cs
zipWith3 f as bs cs = []

unzip3 :: [(a, b, c)] -> ([a], [b], [c])
unzip3 xs = (map (\(a, b, c) -> a) xs, map (\(a, b, c) -> b) xs, map (\(a, b, c) -> c) xs)

scanl :: (b -> a -> b) -> b -> [a] -> [b]
scanl f q xs = q : (case xs of
  [] -> []
  (y : ys) -> scanl f (f q y) ys)

scanl1 :: (a -> a -> a) -> [a] -> [a]
scanl1 f (x : xs) = scanl f x xs
scanl1 f [] = []

scanr :: (a -> b -> b) -> b -> [a] -> [b]
scanr f q0 [] = [q0]
scanr f q0 (x : xs) = case scanr f q0 xs of
  qs@(q : _) -> f x q : qs

tails :: [a] -> [[a]]
tails [] = [[]]
tails (x : xs) = (x : xs) : tails xs

inits :: [a] -> [[a]]
inits [] = [[]]
inits (x : xs) = [] : map (x :) (inits xs)

subsequences :: [a] -> [[a]]
subsequences xs = [] : nonEmpty xs
  where
    nonEmpty [] = []
    nonEmpty (y : ys) = [y] : foldr (\zs r -> zs : (y : zs) : r) [] (nonEmpty ys)

-- Het algoritme van GHC (Data.List), voor dezelfde volgorde.
permutations :: [a] -> [[a]]
permutations xs0 = xs0 : permsGo xs0 []

permsGo :: [a] -> [a] -> [[a]]
permsGo [] is = []
permsGo (t : ts) is = foldr (permsIl t ts) (permsGo ts (t : is)) (permutations is)

permsIl :: a -> [a] -> [a] -> [[a]] -> [[a]]
permsIl t ts xs r = snd (permsIl2 t ts id xs r)

permsIl2 :: a -> [a] -> ([a] -> b) -> [a] -> [b] -> ([a], [b])
permsIl2 t ts f [] r = (ts, r)
permsIl2 t ts f (y : ys) r = let (us, zs) = permsIl2 t ts (f . (y :)) ys r in (y : us, f (t : y : us) : zs)

find :: (a -> Bool) -> [a] -> Maybe a
find p [] = Nothing
find p (x : xs) = if p x then Just x else find p xs

findIndex :: (a -> Bool) -> [a] -> Maybe Int
findIndex p xs = go 0 xs
  where
    go i [] = Nothing
    go i (y : ys) = if p y then Just i else go (i + 1) ys

elemIndex :: Eq a => a -> [a] -> Maybe Int
elemIndex x xs = findIndex (== x) xs

delete :: Eq a => a -> [a] -> [a]
delete x [] = []
delete x (y : ys) = if x == y then ys else y : delete x ys

union :: Eq a => [a] -> [a] -> [a]
union xs ys = xs ++ foldl (flip delete) (nub ys) xs

intersect :: Eq a => [a] -> [a] -> [a]
intersect xs ys = [x | x <- xs, x `elem` ys]

fromMaybe :: a -> Maybe a -> a
fromMaybe d Nothing = d
fromMaybe d (Just x) = x

isJust :: Maybe a -> Bool
isJust (Just x) = True
isJust Nothing = False

isNothing :: Maybe a -> Bool
isNothing m = not (isJust m)

catMaybes :: [Maybe a] -> [a]
catMaybes ms = [x | Just x <- ms]

mapMaybe :: (a -> Maybe b) -> [a] -> [b]
mapMaybe f xs = [y | Just y <- map f xs]

fromJust :: Maybe a -> a
fromJust (Just x) = x

-- == Weergave in de notebook (7 november 2026) =============================
-- Een cel met een waarde van type Display toont een tabel, Markdown of een
-- plaatje: show geeft het @@-protocol van de notebookpagina
-- (lib/notebook_glue.cfp, websapl/js/notebook_core.js). Plaatjes in
-- WebSapl's coördinaten: x en y van -1.0 tot 1.0, (0,0) in het midden. De
-- vormen alleen via functies (disc, rect, ...): een eigen
-- data Shape = Rectangle ... van het programma botst dan niet.
data Display = DText String | DMarkdown String | DTable [String] [[String]] | DGraphics [GShape] | DColumn [Display]
             | DSlider Int Int Int | DChoice [String] String | DForm [[String]] | DInteractive Int NbModel

-- Interactive cells (1 December 2026), as D.interactive in Sapl: a model,
-- update on an event, and a view.
--   interactive model0 update view      update :: Event -> m -> m, view :: m -> Display
--   animated ms model0 update view      also a Tick every ms milliseconds
-- A click (x and y from -1.0 to 1.0, as in pictures), a key, a tick (ms since
-- the cell started), or a change in a slider or choice the view shows
-- (Input "" newValue). The model stays in the session. NbModel holds the
-- model, update and view (hprelude.spp); a program never makes one.
data Event = Click Double Double | Key String | Tick Int | Input String String deriving (Eq, Show)
data NbModel = NbModel

interactive :: m -> (Event -> m -> m) -> (m -> Display) -> Display
animated :: Int -> m -> (Event -> m -> m) -> (m -> Display) -> Display

-- In the view of an interactive cell: a slider (low, high, value) and a
-- choice; a change becomes an Input event.
slider :: Int -> Int -> Int -> Display
slider lo hi v = DSlider lo hi v

choice :: [String] -> String -> Display
choice os v = DChoice os v

-- A form of named fields; a change becomes Input name newValue (a Bool as
-- "True"/"False", a choice as the chosen option, without spaces).
--   form [("size", IntField 3), ("colour", ChoiceField ["red", "blue"] "red")]
data FormField = IntField Int | DoubleField Double | BoolField Bool | TextField String | ChoiceField [String] String

form :: [(String, FormField)] -> Display
form fs = DForm [fieldRow n f | (n, f) <- fs]

fieldRow :: String -> FormField -> [String]
fieldRow n (IntField v) = [n, "int", show v, ""]
fieldRow n (DoubleField v) = [n, "float", show v, ""]
fieldRow n (BoolField b) = [n, "bool", show b, ""]
fieldRow n (TextField t) = [n, "str", t, ""]
fieldRow n (ChoiceField os v) = [n, "con", v, unwords os]

-- The notebook (cell mode of hs2spp) keeps an interactive display aside and
-- shows the cell from there; the text is only a marker.
nbDisplayMark :: Display -> String

data GShape = GText Int (Double, Double) String | GPolyLine Int [(Double, Double)] | GPolygon Int [(Double, Double)]
            | GRect Int (Double, Double) (Double, Double) | GEllipse Int (Double, Double) (Double, Double)
            | GDisc Int (Double, Double) (Double, Double)

instance Show Display where
  show d = displayText d

text :: String -> Display
text s = DText s

markdown :: String -> Display
markdown s = DMarkdown s

-- table ["x", "x^2"] [[show x, show (x*x)] | x <- [1..5]]
table :: [String] -> [[String]] -> Display
table hs rows = DTable hs rows

-- Meer weergaven onder elkaar.
column :: [Display] -> Display
column ds = DColumn ds

picture :: [GShape] -> Display
picture gs = DGraphics gs

-- De vormen: een kleur (black, red, ...), punten (x, y).
disc :: Int -> (Double, Double) -> Double -> GShape
disc c (x, y) r = GDisc c (x - r, y - r) (x + r, y + r)

circle :: Int -> (Double, Double) -> Double -> GShape
circle c (x, y) r = GEllipse c (x - r, y - r) (x + r, y + r)

rect :: Int -> (Double, Double) -> (Double, Double) -> GShape
rect c p q = GRect c p q

filledRect :: Int -> (Double, Double) -> (Double, Double) -> GShape
filledRect c (x0, y0) (x1, y1) = GPolygon c [(x0, y0), (x1, y0), (x1, y1), (x0, y1)]

ellipse :: Int -> (Double, Double) -> (Double, Double) -> GShape
ellipse c p q = GEllipse c p q

line :: Int -> [(Double, Double)] -> GShape
line c ps = GPolyLine c ps

polygon :: Int -> [(Double, Double)] -> GShape
polygon c ps = GPolygon c ps

textAt :: Int -> (Double, Double) -> String -> GShape
textAt c p s = GText c p s

black, blue, green, cyan, red, magenta, brown, lightGray, darkGray, brightBlue, brightGreen, brightCyan, brightRed, brightMagenta, yellow, white :: Int
black = 0
blue = 1
green = 2
cyan = 3
red = 4
magenta = 5
brown = 6
lightGray = 7
darkGray = 8
brightBlue = 9
brightGreen = 10
brightCyan = 11
brightRed = 12
brightMagenta = 13
yellow = 14
white = 15

-- Staafdiagram van getallen (niet negatief), Int of Double.
bar :: Real a => [a] -> Display
bar vs = DGraphics (chartBase : barsFrom 0 (length vs) (chartMax fs) fs)
  where fs = map realToFrac vs

-- Lijngrafiek van getallen, gelijke afstand op de x-as.
lineChart :: Real a => [a] -> Display
lineChart vs = DGraphics [chartBase, GPolyLine 11 (zipWith (linePoint (length fs) (chartMin fs) (chartMax fs)) [0 ..] fs)]
  where fs = map realToFrac vs

-- Lijngrafiek van punten (x, y), geschaald naar het vlak.
plot :: [(Double, Double)] -> Display
plot ps = DGraphics [chartBase, GPolyLine 11 (map (plotPoint (chartMin xs) (chartMax xs) (chartMin ys) (chartMax ys)) ps)]
  where xs = map fst ps
        ys = map snd ps

chartBase :: GShape
chartBase = GPolyLine 7 [(-0.9, -0.9), (0.9, -0.9)]

chartMax :: [Double] -> Double
chartMax [] = 1.0
chartMax xs = maximum xs

chartMin :: [Double] -> Double
chartMin [] = 0.0
chartMin xs = minimum xs

barsFrom :: Int -> Int -> Double -> [Double] -> [GShape]
barsFrom i n m [] = []
barsFrom i n m (v : vs) = barAt i n m v : barsFrom (i + 1) n m vs

barAt :: Int -> Int -> Double -> Double -> GShape
barAt i n m v = GPolygon 9 [(x0, -0.9), (x1, -0.9), (x1, -0.9 + h), (x0, -0.9 + h)]
  where w = 1.8 / fromIntegral n
        x0 = -0.9 + fromIntegral i * w + w * 0.1
        x1 = x0 + w * 0.8
        h = if m > 0.0 then 1.8 * (v / m) else 0.0

linePoint :: Int -> Double -> Double -> Int -> Double -> (Double, Double)
linePoint n lo hi i v = (x, y)
  where x = if n > 1 then -0.9 + 1.8 * (fromIntegral i / fromIntegral (n - 1)) else 0.0
        y = if hi > lo then -0.9 + 1.8 * ((v - lo) / (hi - lo)) else 0.0

plotPoint :: Double -> Double -> Double -> Double -> (Double, Double) -> (Double, Double)
plotPoint x0 x1 y0 y1 (x, y) = (sc x0 x1 x, sc y0 y1 y)
  where sc a b v = if b > a then -0.9 + 1.8 * ((v - a) / (b - a)) else 0.0

-- Elk blok eindigt met de regel @@/ (daarna weer gewone uitvoer).
displayText :: Display -> String
displayText (DText s) = "@@text\n" ++ s ++ "\n@@/"
displayText (DMarkdown s) = "@@markdown\n" ++ s ++ "\n@@/"
displayText (DTable hs rows) = "@@table\n" ++ intercalate "\n" (map tableRow (hs : take 500 rows)) ++ (if null (drop 500 rows) then "" else "\n...") ++ "\n@@/"
displayText (DGraphics gs) = "@@graphics\n" ++ concatMap shapeText gs ++ "\n@@/"
displayText (DColumn ds) = intercalate "\n" (map displayText ds)
displayText (DSlider lo hi v) = "@@text\nslider " ++ show lo ++ " " ++ show hi ++ " " ++ show v ++ " (works in the view of an interactive cell)\n@@/"
displayText (DChoice os v) = "@@text\nchoice " ++ v ++ " (works in the view of an interactive cell)\n@@/"
displayText (DForm rows) = "@@text\nform (works in the view of an interactive cell)\n@@/"
displayText (DInteractive ms m) = nbDisplayMark (DInteractive ms m)

tableRow :: [String] -> String
tableRow cs = intercalate "\t" (map (map plainChar) cs)

plainChar :: Char -> Char
plainChar c = if c == '\t' || c == '\n' then ' ' else c

shapeText :: GShape -> String
shapeText (GText c p s) = "GraphText" ++ shapeCol c ++ ptText p ++ "\"" ++ map noQuote s ++ "\" "
shapeText (GPolyLine c ps) = "GraphPolyLine" ++ shapeCol c ++ ptsText ps
shapeText (GPolygon c ps) = "GraphPolygon" ++ shapeCol c ++ ptsText ps
shapeText (GRect c p q) = "GraphRectangle" ++ shapeCol c ++ ptText p ++ ptText q
shapeText (GEllipse c p q) = "GraphEllipse" ++ shapeCol c ++ ptText p ++ ptText q
shapeText (GDisc c p q) = "GraphDisc" ++ shapeCol c ++ ptText p ++ ptText q

shapeCol :: Int -> String
shapeCol c = " " ++ show c ++ " "

noQuote :: Char -> Char
noQuote c = if c == '"' then '\'' else c

ptsText :: [(Double, Double)] -> String
ptsText ps = show (length ps) ++ " " ++ concatMap ptText ps

ptText :: (Double, Double) -> String
ptText (x, y) = show x ++ " " ++ show y ++ " "

-- == Data.Map en Data.Set (7 november 2026) ================================
-- Een gewichtsgebalanceerde boom zoals in containers (delta 3, ratio 2),
-- sleutel- en ruggengraatstrikt, waarden lui (Data.Map.Lazy). De namen zijn
-- intern: modulen.spp maakt van M.insert (import qualified Data.Map as M)
-- map_insert, van M.Map Map_, en van een naam in een importlijst
-- (import Data.Map (Map, fromList)) een alias. Set_ is een Map_ a ().
data Map_ k v = MTip_ | MBin_ Int k v (Map_ k v) (Map_ k v)
data Set_ a = MSet_ (Map_ a ())

instance (Show k, Show v) => Show (Map_ k v) where
  show m = "fromList " ++ show (map_toList m)

instance (Eq k, Eq v) => Eq (Map_ k v) where
  a == b = map_toList a == map_toList b

instance (Ord k, Ord v) => Ord (Map_ k v) where
  compare a b = compare (map_toList a) (map_toList b)

instance Functor (Map_ k) where
  fmap f m = map_map f m

instance Show a => Show (Set_ a) where
  show s = "fromList " ++ show (set_toList s)

instance Eq a => Eq (Set_ a) where
  a == b = set_toList a == set_toList b

instance Ord a => Ord (Set_ a) where
  compare a b = compare (set_toList a) (set_toList b)

map_empty :: Map_ k v
map_empty = MTip_

map_singleton :: k -> v -> Map_ k v
map_singleton k v = MBin_ 1 k v MTip_ MTip_

map_size :: Map_ k v -> Int
map_size MTip_ = 0
map_size (MBin_ n _ _ _ _) = n

map_null :: Map_ k v -> Bool
map_null MTip_ = True
map_null (MBin_ _ _ _ _ _) = False

map_lookup :: Ord k => k -> Map_ k v -> Maybe v
map_lookup k MTip_ = Nothing
map_lookup k (MBin_ _ kx x l r) = case compare k kx of
  LT -> map_lookup k l
  GT -> map_lookup k r
  EQ -> Just x

map_member :: Ord k => k -> Map_ k v -> Bool
map_member k MTip_ = False
map_member k (MBin_ _ kx _ l r) = case compare k kx of
  LT -> map_member k l
  GT -> map_member k r
  EQ -> True

map_notMember :: Ord k => k -> Map_ k v -> Bool
map_notMember k m = not (map_member k m)

map_findWithDefault :: Ord k => v -> k -> Map_ k v -> v
map_findWithDefault d k m = case map_lookup k m of
  Nothing -> d
  Just x -> x

map_bang :: Ord k => Map_ k v -> k -> v
map_bang m k = case map_lookup k m of
  Nothing -> error "Map.!: given key is not an element in the map"
  Just x -> x

map_bangq :: Ord k => Map_ k v -> k -> Maybe v
map_bangq m k = map_lookup k m

map_insert :: Ord k => k -> v -> Map_ k v -> Map_ k v
map_insert kx x MTip_ = map_singleton kx x
map_insert kx x (MBin_ n ky y l r) = case compare kx ky of
  LT -> map_balance ky y (map_insert kx x l) r
  GT -> map_balance ky y l (map_insert kx x r)
  EQ -> MBin_ n kx x l r

map_insertWith :: Ord k => (v -> v -> v) -> k -> v -> Map_ k v -> Map_ k v
map_insertWith f kx x MTip_ = map_singleton kx x
map_insertWith f kx x (MBin_ n ky y l r) = case compare kx ky of
  LT -> map_balance ky y (map_insertWith f kx x l) r
  GT -> map_balance ky y l (map_insertWith f kx x r)
  EQ -> MBin_ n kx (f x y) l r

map_insertWithKey :: Ord k => (k -> v -> v -> v) -> k -> v -> Map_ k v -> Map_ k v
map_insertWithKey f kx x m = map_insertWith (f kx) kx x m

map_delete :: Ord k => k -> Map_ k v -> Map_ k v
map_delete k MTip_ = MTip_
map_delete k (MBin_ _ kx x l r) = case compare k kx of
  LT -> map_balance kx x (map_delete k l) r
  GT -> map_balance kx x l (map_delete k r)
  EQ -> map_glue l r

map_adjust :: Ord k => (v -> v) -> k -> Map_ k v -> Map_ k v
map_adjust f k MTip_ = MTip_
map_adjust f k (MBin_ n kx x l r) = case compare k kx of
  LT -> MBin_ n kx x (map_adjust f k l) r
  GT -> MBin_ n kx x l (map_adjust f k r)
  EQ -> MBin_ n kx (f x) l r

map_alter :: Ord k => (Maybe v -> Maybe v) -> k -> Map_ k v -> Map_ k v
map_alter f k m = case f (map_lookup k m) of
  Nothing -> map_delete k m
  Just x -> map_insert k x m

map_update :: Ord k => (v -> Maybe v) -> k -> Map_ k v -> Map_ k v
map_update f k m = case map_lookup k m of
  Nothing -> m
  Just x -> case f x of
    Nothing -> map_delete k m
    Just y -> map_insert k y m

map_fromList :: Ord k => [(k, v)] -> Map_ k v
map_fromList xs = foldl' (\m (k, v) -> map_insert k v m) MTip_ xs

map_fromListWith :: Ord k => (v -> v -> v) -> [(k, v)] -> Map_ k v
map_fromListWith f xs = foldl' (\m (k, v) -> map_insertWith f k v m) MTip_ xs

map_toList :: Map_ k v -> [(k, v)]
map_toList m = map_foldrWithKey (\k v acc -> (k, v) : acc) [] m

map_toAscList :: Map_ k v -> [(k, v)]
map_toAscList m = map_toList m

map_assocs :: Map_ k v -> [(k, v)]
map_assocs m = map_toList m

map_toDescList :: Map_ k v -> [(k, v)]
map_toDescList m = map_foldlWithKey (\acc k v -> (k, v) : acc) [] m

map_keys :: Map_ k v -> [k]
map_keys m = map_foldrWithKey (\k v acc -> k : acc) [] m

map_elems :: Map_ k v -> [v]
map_elems m = map_foldrWithKey (\k v acc -> v : acc) [] m

map_foldrWithKey :: (k -> v -> b -> b) -> b -> Map_ k v -> b
map_foldrWithKey f z MTip_ = z
map_foldrWithKey f z (MBin_ _ k v l r) = map_foldrWithKey f (f k v (map_foldrWithKey f z r)) l

map_foldlWithKey :: (b -> k -> v -> b) -> b -> Map_ k v -> b
map_foldlWithKey f z MTip_ = z
map_foldlWithKey f z (MBin_ _ k v l r) = map_foldlWithKey f (f (map_foldlWithKey f z l) k v) r

map_foldr :: (v -> b -> b) -> b -> Map_ k v -> b
map_foldr f z m = map_foldrWithKey (\k v acc -> f v acc) z m

map_foldl :: (b -> v -> b) -> b -> Map_ k v -> b
map_foldl f z m = map_foldlWithKey (\acc k v -> f acc v) z m

map_foldr' :: (v -> b -> b) -> b -> Map_ k v -> b
map_foldr' f z m = map_foldr f z m

map_foldl' :: (b -> v -> b) -> b -> Map_ k v -> b
map_foldl' f z m = map_foldl f z m

map_map :: (a -> b) -> Map_ k a -> Map_ k b
map_map f MTip_ = MTip_
map_map f (MBin_ n k v l r) = MBin_ n k (f v) (map_map f l) (map_map f r)

map_mapWithKey :: (k -> a -> b) -> Map_ k a -> Map_ k b
map_mapWithKey f MTip_ = MTip_
map_mapWithKey f (MBin_ n k v l r) = MBin_ n k (f k v) (map_mapWithKey f l) (map_mapWithKey f r)

map_filter :: (v -> Bool) -> Map_ k v -> Map_ k v
map_filter p m = map_filterWithKey (\k v -> p v) m

map_filterWithKey :: (k -> v -> Bool) -> Map_ k v -> Map_ k v
map_filterWithKey p m = map_fromDistinctAscList [(k, v) | (k, v) <- map_toList m, p k v]

map_partition :: (v -> Bool) -> Map_ k v -> (Map_ k v, Map_ k v)
map_partition p m = (map_filter p m, map_filter (\v -> not (p v)) m)

map_mapMaybe :: (a -> Maybe b) -> Map_ k a -> Map_ k b
map_mapMaybe f m = map_fromDistinctAscList [(k, y) | (k, x) <- map_toList m, Just y <- [f x]]

map_union :: Ord k => Map_ k v -> Map_ k v -> Map_ k v
map_union a b = map_unionWith const a b

map_unionWith :: Ord k => (v -> v -> v) -> Map_ k v -> Map_ k v -> Map_ k v
map_unionWith f a b = map_foldlWithKey (\m k v -> map_insertWith (\new old -> f old new) k v m) a b

map_unions :: Ord k => [Map_ k v] -> Map_ k v
map_unions ms = foldl map_union MTip_ ms

map_unionsWith :: Ord k => (v -> v -> v) -> [Map_ k v] -> Map_ k v
map_unionsWith f ms = foldl (map_unionWith f) MTip_ ms

map_intersectionWith :: Ord k => (a -> b -> c) -> Map_ k a -> Map_ k b -> Map_ k c
map_intersectionWith f a b = map_fromDistinctAscList [(k, f x y) | (k, x) <- map_toList a, Just y <- [map_lookup k b]]

map_intersection :: Ord k => Map_ k a -> Map_ k b -> Map_ k a
map_intersection a b = map_filterWithKey (\k v -> map_member k b) a

map_difference :: Ord k => Map_ k a -> Map_ k b -> Map_ k a
map_difference a b = map_filterWithKey (\k v -> map_notMember k b) a

map_backslash :: Ord k => Map_ k a -> Map_ k b -> Map_ k a
map_backslash a b = map_difference a b

map_lookupMin :: Map_ k v -> Maybe (k, v)
map_lookupMin MTip_ = Nothing
map_lookupMin (MBin_ _ k v MTip_ r) = Just (k, v)
map_lookupMin (MBin_ _ k v l r) = map_lookupMin l

map_lookupMax :: Map_ k v -> Maybe (k, v)
map_lookupMax MTip_ = Nothing
map_lookupMax (MBin_ _ k v l MTip_) = Just (k, v)
map_lookupMax (MBin_ _ k v l r) = map_lookupMax r

map_findMin :: Map_ k v -> (k, v)
map_findMin m = case map_lookupMin m of
  Nothing -> error "Map.findMin: empty map has no minimal element"
  Just kv -> kv

map_findMax :: Map_ k v -> (k, v)
map_findMax m = case map_lookupMax m of
  Nothing -> error "Map.findMax: empty map has no maximal element"
  Just kv -> kv

map_deleteMin :: Map_ k v -> Map_ k v
map_deleteMin MTip_ = MTip_
map_deleteMin (MBin_ _ k v MTip_ r) = r
map_deleteMin (MBin_ _ k v l r) = map_balance k v (map_deleteMin l) r

map_deleteMax :: Map_ k v -> Map_ k v
map_deleteMax MTip_ = MTip_
map_deleteMax (MBin_ _ k v l MTip_) = l
map_deleteMax (MBin_ _ k v l r) = map_balance k v l (map_deleteMax r)

map_keysSet :: Map_ k v -> Set_ k
map_keysSet m = MSet_ (map_map (const ()) m)

-- Een gesorteerde lijst zonder dubbele sleutels als gebalanceerde boom.
map_fromDistinctAscList :: [(k, v)] -> Map_ k v
map_fromDistinctAscList xs = fst (map_build (length xs) xs)

map_fromAscList :: Eq k => [(k, v)] -> Map_ k v
map_fromAscList xs = map_fromDistinctAscList (map last (groupBy (\a b -> fst a == fst b) xs))

map_build :: Int -> [(k, v)] -> (Map_ k v, [(k, v)])
map_build n xs
  | n == 0 = (MTip_, xs)
  | otherwise = case map_build (n `div` 2) xs of
      (l, (k, v) : rest) -> case map_build (n - n `div` 2 - 1) rest of
        (r, rest2) -> (MBin_ n k v l r, rest2)

map_glue :: Map_ k v -> Map_ k v -> Map_ k v
map_glue MTip_ r = r
map_glue l MTip_ = l
map_glue l r
  | map_size l > map_size r = case map_findMax l of (k, v) -> map_balance k v (map_deleteMax l) r
  | otherwise = case map_findMin r of (k, v) -> map_balance k v l (map_deleteMin r)

map_bin :: k -> v -> Map_ k v -> Map_ k v -> Map_ k v
map_bin k v l r = MBin_ (map_size l + map_size r + 1) k v l r

map_balance :: k -> v -> Map_ k v -> Map_ k v -> Map_ k v
map_balance k v l r
  | sl + sr <= 1 = MBin_ (sl + sr + 1) k v l r
  | sr > 3 * sl = map_rotateL k v l r
  | sl > 3 * sr = map_rotateR k v l r
  | otherwise = MBin_ (sl + sr + 1) k v l r
  where sl = map_size l
        sr = map_size r

map_rotateL :: k -> v -> Map_ k v -> Map_ k v -> Map_ k v
map_rotateL k v l (MBin_ _ k2 v2 ly ry)
  | map_size ly < 2 * map_size ry = map_bin k2 v2 (map_bin k v l ly) ry
  | otherwise = case ly of
      MBin_ _ k3 v3 t2 t3 -> map_bin k3 v3 (map_bin k v l t2) (map_bin k2 v2 t3 ry)

map_rotateR :: k -> v -> Map_ k v -> Map_ k v -> Map_ k v
map_rotateR k v (MBin_ _ k2 v2 ly ry) r
  | map_size ry < 2 * map_size ly = map_bin k2 v2 ly (map_bin k v ry r)
  | otherwise = case ry of
      MBin_ _ k3 v3 t2 t3 -> map_bin k3 v3 (map_bin k2 v2 ly t2) (map_bin k v t3 r)

-- Data.Set
set_unS :: Set_ a -> Map_ a ()
set_unS (MSet_ m) = m

set_empty :: Set_ a
set_empty = MSet_ MTip_

set_singleton :: a -> Set_ a
set_singleton x = MSet_ (map_singleton x ())

set_fromList :: Ord a => [a] -> Set_ a
set_fromList xs = MSet_ (foldl' (\m x -> map_insert x () m) MTip_ xs)

set_toList :: Set_ a -> [a]
set_toList s = map_keys (set_unS s)

set_toAscList :: Set_ a -> [a]
set_toAscList s = set_toList s

set_elems :: Set_ a -> [a]
set_elems s = set_toList s

set_toDescList :: Set_ a -> [a]
set_toDescList s = reverse (set_toList s)

set_insert :: Ord a => a -> Set_ a -> Set_ a
set_insert x s = MSet_ (map_insert x () (set_unS s))

set_delete :: Ord a => a -> Set_ a -> Set_ a
set_delete x s = MSet_ (map_delete x (set_unS s))

set_member :: Ord a => a -> Set_ a -> Bool
set_member x s = map_member x (set_unS s)

set_notMember :: Ord a => a -> Set_ a -> Bool
set_notMember x s = not (set_member x s)

set_size :: Set_ a -> Int
set_size s = map_size (set_unS s)

set_null :: Set_ a -> Bool
set_null s = map_null (set_unS s)

set_union :: Ord a => Set_ a -> Set_ a -> Set_ a
set_union a b = MSet_ (map_union (set_unS a) (set_unS b))

set_unions :: Ord a => [Set_ a] -> Set_ a
set_unions ss = foldl set_union set_empty ss

set_intersection :: Ord a => Set_ a -> Set_ a -> Set_ a
set_intersection a b = MSet_ (map_intersection (set_unS a) (set_unS b))

set_difference :: Ord a => Set_ a -> Set_ a -> Set_ a
set_difference a b = MSet_ (map_difference (set_unS a) (set_unS b))

set_backslash :: Ord a => Set_ a -> Set_ a -> Set_ a
set_backslash a b = set_difference a b

set_filter :: (a -> Bool) -> Set_ a -> Set_ a
set_filter p s = MSet_ (map_filterWithKey (\k v -> p k) (set_unS s))

set_partition :: (a -> Bool) -> Set_ a -> (Set_ a, Set_ a)
set_partition p s = (set_filter p s, set_filter (\x -> not (p x)) s)

set_map :: Ord b => (a -> b) -> Set_ a -> Set_ b
set_map f s = set_fromList (map f (set_toList s))

set_foldr :: (a -> b -> b) -> b -> Set_ a -> b
set_foldr f z s = map_foldrWithKey (\k v acc -> f k acc) z (set_unS s)

set_foldl :: (b -> a -> b) -> b -> Set_ a -> b
set_foldl f z s = map_foldlWithKey (\acc k v -> f acc k) z (set_unS s)

set_findMin :: Set_ a -> a
set_findMin s = fst (map_findMin (set_unS s))

set_findMax :: Set_ a -> a
set_findMax s = fst (map_findMax (set_unS s))

set_lookupMin :: Set_ a -> Maybe a
set_lookupMin s = case map_lookupMin (set_unS s) of
  Nothing -> Nothing
  Just (k, v) -> Just k

set_lookupMax :: Set_ a -> Maybe a
set_lookupMax s = case map_lookupMax (set_unS s) of
  Nothing -> Nothing
  Just (k, v) -> Just k

set_deleteMin :: Set_ a -> Set_ a
set_deleteMin s = MSet_ (map_deleteMin (set_unS s))

set_deleteMax :: Set_ a -> Set_ a
set_deleteMax s = MSet_ (map_deleteMax (set_unS s))

set_isSubsetOf :: Ord a => Set_ a -> Set_ a -> Bool
set_isSubsetOf a b = all (\x -> set_member x b) (set_toList a)

-- == Haskell 98 Prelude names added on 30 November 2026 ==

infixr 8 ^^
(^^) :: (Fractional a, Integral b) => a -> b -> a
x ^^ n = if n >= 0 then x ^ n else recip (x ^ negate n)

asTypeOf :: a -> a -> a
asTypeOf x _ = x

scanr1 :: (a -> a -> a) -> [a] -> [a]
scanr1 f [] = []
scanr1 f (x : xs) = if null xs then [x] else case scanr1 f xs of
  (q : qs) -> f x q : q : qs

showList :: Show a => [a] -> ShowS
showList xs = shows xs

type FilePath = String

readFile :: FilePath -> IO String
writeFile :: FilePath -> String -> IO ()
appendFile :: FilePath -> String -> IO ()

newtype IOError = IOError String

instance Show IOError where
  show (IOError s) = "user error (" ++ s ++ ")"

userError :: String -> IOError
userError s = IOError s

ioError :: IOError -> IO a
ioError (IOError s) = error ("user error (" ++ s ++ ")")

-- catch (Haskell 98 Prelude): only IO errors (ioError, userError), as GHC's;
-- any other error goes on (hprelude.spp, a catch-all try).
catch :: IO a -> (IOError -> IO a) -> IO a

-- The same under its name in System.IO.Error (GHC's Prelude has no catch).
catchIOError :: IO a -> (IOError -> IO a) -> IO a
catchIOError m h = catch m h

-- Haskell 98's IO module (1 December 2026): the three standard handles.
-- stderr writes to the same stream as stdout (the VM has one).
data Handle = Handle_ Int
data BufferMode = NoBuffering | LineBuffering | BlockBuffering (Maybe Int) deriving (Eq, Ord, Show)
data IOMode = ReadMode | WriteMode | AppendMode | ReadWriteMode deriving (Eq, Ord, Show)

stdin, stdout, stderr :: Handle
stdin = Handle_ 0
stdout = Handle_ 1
stderr = Handle_ 2

hPutStr :: Handle -> String -> IO ()
hPutStr (Handle_ n) s = if n == 0 then ioError (userError "hPutStr: stdin is not writable") else putStr s

hPutStrLn :: Handle -> String -> IO ()
hPutStrLn h s = hPutStr h (s ++ "\n")

hPutChar :: Handle -> Char -> IO ()
hPutChar h c = hPutStr h [c]

hPrint :: Show a => Handle -> a -> IO ()
hPrint h x = hPutStrLn h (show x)

hGetLine :: Handle -> IO String
hGetLine (Handle_ n) = if n == 0 then getLine else ioError (userError "hGetLine: not stdin")

hGetChar :: Handle -> IO Char
hGetChar (Handle_ n) = if n == 0 then getChar else ioError (userError "hGetChar: not stdin")

hGetContents :: Handle -> IO String
hGetContents (Handle_ n) = if n == 0 then getContents else ioError (userError "hGetContents: not stdin")

hIsEOF :: Handle -> IO Bool
hIsEOF (Handle_ n) = if n == 0 then isEOF else return False

hFlush, hClose :: Handle -> IO ()
hFlush h = return ()
hClose h = return ()

hSetBuffering :: Handle -> BufferMode -> IO ()
hSetBuffering h m = return ()

-- Haskell 98's List, Maybe, Char and Monad modules: the names that were
-- missing (1 December 2026).
elemIndices :: Eq a => a -> [a] -> [Int]
elemIndices x xs = findIndices (== x) xs

findIndices :: (a -> Bool) -> [a] -> [Int]
findIndices p xs = [i | (x, i) <- zip xs [0 ..], p x]

nubBy :: (a -> a -> Bool) -> [a] -> [a]
nubBy eq [] = []
nubBy eq (x : xs) = x : nubBy eq (filter (\y -> not (eq x y)) xs)

deleteBy :: (a -> a -> Bool) -> a -> [a] -> [a]
deleteBy eq x [] = []
deleteBy eq x (y : ys) = if eq x y then ys else y : deleteBy eq x ys

unionBy :: (a -> a -> Bool) -> [a] -> [a] -> [a]
unionBy eq xs ys = xs ++ foldl (flip (deleteBy eq)) (nubBy eq ys) xs

intersectBy :: (a -> a -> Bool) -> [a] -> [a] -> [a]
intersectBy eq xs ys = [x | x <- xs, any (eq x) ys]

(\\) :: Eq a => [a] -> [a] -> [a]
xs \\ ys = foldl (flip delete) xs ys

mapAccumL :: (acc -> x -> (acc, y)) -> acc -> [x] -> (acc, [y])
mapAccumL f s [] = (s, [])
mapAccumL f s (x : xs) = let (s', y) = f s x
                             (s'', ys) = mapAccumL f s' xs
                         in (s'', y : ys)

mapAccumR :: (acc -> x -> (acc, y)) -> acc -> [x] -> (acc, [y])
mapAccumR f s [] = (s, [])
mapAccumR f s (x : xs) = let (s', ys) = mapAccumR f s xs
                             (s'', y) = f s' x
                         in (s'', y : ys)

unfoldr :: (b -> Maybe (a, b)) -> b -> [a]
unfoldr f b = case f b of
  Nothing -> []
  Just (a, b') -> a : unfoldr f b'

genericLength :: Num i => [b] -> i
genericLength xs = fromInteger (toInteger (length xs))

genericTake, genericDrop :: Integral i => i -> [a] -> [a]
genericTake n xs = take (fromIntegral n) xs
genericDrop n xs = drop (fromIntegral n) xs

genericSplitAt :: Integral i => i -> [b] -> ([b], [b])
genericSplitAt n xs = splitAt (fromIntegral n) xs

genericIndex :: Integral a => [b] -> a -> b
genericIndex xs n = xs !! fromIntegral n

genericReplicate :: Integral i => i -> a -> [a]
genericReplicate n x = replicate (fromIntegral n) x

zip4 :: [a] -> [b] -> [c] -> [d] -> [(a, b, c, d)]
zip4 (a : as) (b : bs) (c : cs) (d : ds) = (a, b, c, d) : zip4 as bs cs ds
zip4 as bs cs ds = []

zipWith4 :: (a -> b -> c -> d -> e) -> [a] -> [b] -> [c] -> [d] -> [e]
zipWith4 f (a : as) (b : bs) (c : cs) (d : ds) = f a b c d : zipWith4 f as bs cs ds
zipWith4 f as bs cs ds = []

unzip4 :: [(a, b, c, d)] -> ([a], [b], [c], [d])
unzip4 xs = (map (\(a, b, c, d) -> a) xs, map (\(a, b, c, d) -> b) xs, map (\(a, b, c, d) -> c) xs, map (\(a, b, c, d) -> d) xs)

listToMaybe :: [a] -> Maybe a
listToMaybe [] = Nothing
listToMaybe (x : xs) = Just x

maybeToList :: Maybe a -> [a]
maybeToList Nothing = []
maybeToList (Just x) = [x]

isAscii, isControl, isPrint, isPunctuation :: Char -> Bool
isAscii c = fromEnum c < 128
isControl c = fromEnum c < 32 || fromEnum c == 127
isPrint c = not (isControl c) && fromEnum c < 128 || fromEnum c >= 160
isPunctuation c = c `elem` "!\"#%&'()*,-./:;?@[\\]_{}"

class Monad m => MonadPlus m where
  mzero :: m a
  mplus :: m a -> m a -> m a

instance MonadPlus Maybe where
  mzero = Nothing
  mplus Nothing ys = ys
  mplus xs ys = xs

instance MonadPlus [] where
  mzero = []
  mplus xs ys = xs ++ ys

msum :: MonadPlus m => [m a] -> m a
msum xs = foldr mplus mzero xs

guard :: MonadPlus m => Bool -> m ()
guard b = if b then return () else mzero

ap :: Monad m => m (a -> b) -> m a -> m b
ap mf mx = do { f <- mf; x <- mx; return (f x) }

liftM :: Monad m => (a -> b) -> m a -> m b
liftM f m = do { x <- m; return (f x) }

liftM2 :: Monad m => (a -> b -> c) -> m a -> m b -> m c
liftM2 f a b = do { x <- a; y <- b; return (f x y) }

liftM3 :: Monad m => (a -> b -> c -> d) -> m a -> m b -> m c -> m d
liftM3 f a b c = do { x <- a; y <- b; z <- c; return (f x y z) }

foldM_ :: Monad m => (a -> b -> m a) -> a -> [b] -> m ()
foldM_ f a xs = foldM f a xs >> return ()

filterM :: Monad m => (a -> m Bool) -> [a] -> m [a]
filterM p [] = return []
filterM p (x : xs) = do { b <- p x; ys <- filterM p xs; return (if b then x : ys else ys) }

mapAndUnzipM :: Monad m => (a -> m (b, c)) -> [a] -> m ([b], [c])
mapAndUnzipM f xs = mapM f xs >>= return . unzip

-- == Read (Haskell 98 report 6.3.3 and 8; 30 November 2026) ==

reads :: Read a => ReadS a
reads s = readsPrec 0 s

read :: Read a => String -> a
read s = readPick [x | (x, t) <- reads s, all isSpace t]

readPick :: [a] -> a
readPick [] = error "Prelude.read: no parse"
readPick (x : xs) = if null xs then x else error "Prelude.read: ambiguous parse"

readParen :: Bool -> ReadS a -> ReadS a
readParen b g r = if b then readParenM g r else readParenO g r

readParenO :: ReadS a -> ReadS a
readParenO g r = g r ++ readParenM g r

readParenM :: ReadS a -> ReadS a
readParenM g r = [(x, u) | (p, s) <- lex r, p == "(", (x, t) <- readParenO g s, (q, u) <- lex t, q == ")"]

lex :: ReadS String
lex "" = [("", "")]
lex (c : s)
  | isSpace c = lex (dropWhile isSpace s)
  | c == '\'' = lexQuoted c [c] s
  | c == '"' = lexQuoted c [c] s
  | elem c ",;()[]{}`" = [([c], s)]
  | lexSym c = lexSpan lexSym c s
  | isAlpha c || c == '_' = lexSpan lexIdChar c s
  | isDigit c = lexNumber c s
  | otherwise = []

lexSym :: Char -> Bool
lexSym c = elem c "!#$%&*+./<=>?@\\^|-~:"

lexIdChar :: Char -> Bool
lexIdChar c = isAlphaNum c || c == '_' || c == '\''

lexSpan :: (Char -> Bool) -> Char -> String -> [(String, String)]
lexSpan p c s = let (w, t) = span p s in [(c : w, t)]

-- A quoted char or string: the token with its quotes (escapes kept).
lexQuoted :: Char -> String -> String -> [(String, String)]
lexQuoted q acc [] = []
lexQuoted q acc (c : s)
  | c == '\\' = lexQuotedEsc q (c : acc) s
  | c == q = [(reverse (c : acc), s)]
  | otherwise = lexQuoted q (c : acc) s

lexQuotedEsc :: Char -> String -> String -> [(String, String)]
lexQuotedEsc q acc [] = []
lexQuotedEsc q acc (c : s) = lexQuoted q (c : acc) s

lexNumber :: Char -> String -> [(String, String)]
lexNumber c s = let (ds, t) = span isDigit s in lexFrac (c : ds) t

lexFrac :: String -> String -> [(String, String)]
lexFrac ds ('.' : c : s) = if isDigit c then (let (fs, t) = span isDigit (c : s) in lexExp (ds ++ "." ++ fs) t) else [(ds, '.' : c : s)]
lexFrac ds s = lexExp ds s

lexExp :: String -> String -> [(String, String)]
lexExp ds (e : s) = if elem e "eE" then lexExpSign ds e s else [(ds, e : s)]
lexExp ds [] = [(ds, [])]

lexExpSign :: String -> Char -> String -> [(String, String)]
lexExpSign ds e ('-' : c : t) = if isDigit c then (let (es, u) = span isDigit (c : t) in [(ds ++ [e, '-'] ++ es, u)]) else [(ds, e : '-' : c : t)]
lexExpSign ds e (c : t) = if isDigit c then (let (es, u) = span isDigit (c : t) in [(ds ++ [e] ++ es, u)]) else [(ds, e : c : t)]
lexExpSign ds e [] = [(ds, [e])]

-- The readers of the built-in types.
readsInt :: Int -> ReadS Int
readsInt d r = readParen False readsIntR r

readsIntR :: ReadS Int
readsIntR r = readsNat r ++ [(negate n, t) | (m, s) <- lex r, m == "-", (n, t) <- readsNat s]

readsNat :: ReadS Int
readsNat r = [(foldl (\n c -> n * 10 + (fromEnum c - 48)) 0 str, s) | (str, s) <- lex r, not (null str), all isDigit str]

readsInteger :: Int -> ReadS Integer
readsInteger d r = readParen False readsIntegerR r

readsIntegerR :: ReadS Integer
readsIntegerR r = readsNatI r ++ [(negate n, t) | (m, s) <- lex r, m == "-", (n, t) <- readsNatI s]

readsNatI :: ReadS Integer
readsNatI r = [(integerLit str, s) | (str, s) <- lex r, not (null str), all isDigit str]

-- The digits of a natural number as an Integer (hprelude.spp).
integerLit :: String -> Integer

readsDouble :: Int -> ReadS Double
readsDouble d r = readParen False readsDblR r

readsDblR :: ReadS Double
readsDblR r = readsUDbl r ++ [(negate x, t) | (m, s) <- lex r, m == "-", (x, t) <- readsUDbl s]

readsUDbl :: ReadS Double
readsUDbl r = [(readDoubleRaw str, s) | (str, s) <- lex r, not (null str), isDigit (head str)]

readDoubleRaw :: String -> Double

readsChar :: Int -> ReadS Char
readsChar d r = readParen False (\s -> [(c, t) | (tok, t) <- lex s, length tok >= 3, head tok == '\'', c <- take 1 (unescape (init (tail tok)))]) r

readsString :: Int -> ReadS String
readsString d r = readParen False (\s -> [(unescape (init (tail tok)), t) | (tok, t) <- lex s, length tok >= 2, head tok == '"']) r

-- The text between the quotes of a char or string literal, with every escape
-- of report 2.6 (via readLitChar); \& is empty.
unescape :: String -> String
unescape [] = []
unescape ('\\' : '&' : s) = unescape s
unescape s = case readLitChar s of
  ((c, t) : _) -> c : unescape t
  [] -> head s : unescape (tail s)

-- == Char escapes (Haskell 98 report ch. 12, module Char; 2 December 2026) ==
-- After the report's code; showLitChar is also what show uses for Char and
-- String (hp_showCh in hprelude.spp).

asciiTab_ :: [String]
asciiTab_ = ["NUL", "SOH", "STX", "ETX", "EOT", "ENQ", "ACK", "BEL",
             "BS", "HT", "LF", "VT", "FF", "CR", "SO", "SI",
             "DLE", "DC1", "DC2", "DC3", "DC4", "NAK", "SYN", "ETB",
             "CAN", "EM", "SUB", "ESC", "FS", "GS", "RS", "US", "SP"]

-- The mnemonics with their codes; SOH before SO, so the longest one is found.
mnemonics_ :: [(Int, String)]
mnemonics_ = (127, "DEL") : zip [0 ..] asciiTab_

showLitChar :: Char -> ShowS
showLitChar c s
  | n > 127 = '\\' : protectEsc_ isDigit (shows n) s
  | n == 127 = '\\' : 'D' : 'E' : 'L' : s
  | c == '\\' = '\\' : '\\' : s
  | n >= 32 = c : s
  | n == 7 = '\\' : 'a' : s
  | n == 8 = '\\' : 'b' : s
  | n == 9 = '\\' : 't' : s
  | n == 10 = '\\' : 'n' : s
  | n == 11 = '\\' : 'v' : s
  | n == 12 = '\\' : 'f' : s
  | n == 13 = '\\' : 'r' : s
  | n == 14 = '\\' : protectEsc_ (== 'H') (showString "SO") s
  | otherwise = '\\' : (asciiTab_ !! n) ++ s
  where n = ord c

-- \& after an escape when the next character would continue it.
protectEsc_ :: (Char -> Bool) -> ShowS -> ShowS
protectEsc_ p f s = f (cont s)
  where cont (c : t) = if p c then '\\' : '&' : c : t else c : t
        cont [] = []

lexLitChar :: ReadS String
lexLitChar ('\\' : s) = [('\\' : t, u) | (t, u) <- lexEsc_ s]
lexLitChar (c : s) = [([c], s)]
lexLitChar [] = []

lexEsc_ :: ReadS String
lexEsc_ (c : s)
  | c `elem` "abfnrtv\\\"'" = [([c], s)]
  | c == '^' = case s of
      (d : t) -> if d >= '@' && d <= '_' then [(['^', d], t)] else []
      [] -> []
  | c == 'o' = [let (ds, t) = span isOctDigit s in ('o' : ds, t)]
  | c == 'x' = [let (ds, t) = span isHexDigit s in ('x' : ds, t)]
  | isDigit c = [span isDigit (c : s)]
  | isUpper c = take 1 [(m, t) | (_, m) <- mnemonics_, Just t <- [stripMne_ m (c : s)]]
  | otherwise = []
lexEsc_ [] = []

readLitChar :: ReadS Char
readLitChar ('\\' : s) = readEsc_ s
readLitChar (c : s) = [(c, s)]
readLitChar [] = []

readEsc_ :: ReadS Char
readEsc_ (c : s)
  | c == 'a' = [(chr 7, s)]
  | c == 'b' = [(chr 8, s)]
  | c == 'f' = [(chr 12, s)]
  | c == 'n' = [(chr 10, s)]
  | c == 'r' = [(chr 13, s)]
  | c == 't' = [(chr 9, s)]
  | c == 'v' = [(chr 11, s)]
  | c == '\\' || c == '"' || c == '\'' = [(c, s)]
  | c == '^' = case s of
      (d : t) -> if d >= '@' && d <= '_' then [(chr (ord d - 64), t)] else []
      [] -> []
  | c == 'o' = escNum_ 8 isOctDigit s
  | c == 'x' = escNum_ 16 isHexDigit s
  | isDigit c = escNum_ 10 isDigit (c : s)
  | isUpper c = take 1 [(chr k, t) | (k, m) <- mnemonics_, Just t <- [stripMne_ m (c : s)]]
  | otherwise = []
readEsc_ [] = []

escNum_ :: Int -> (Char -> Bool) -> ReadS Char
escNum_ b p s = case span p s of
  ([], _) -> []
  (ds, t) -> [(chr (foldl (\n d -> n * b + digitToInt d) 0 ds), t)]

stripMne_ :: String -> String -> Maybe String
stripMne_ [] t = Just t
stripMne_ (m : ms) (c : t) = if m == c then stripMne_ ms t else Nothing
stripMne_ _ [] = Nothing

readsUnit :: Int -> ReadS ()
readsUnit d r = readParen False (\s -> [((), u) | (p, t) <- lex s, p == "(", (q, u) <- lex t, q == ")"]) r

readsList :: (Int -> ReadS a) -> Int -> ReadS [a]
readsList rd d r = readParen False (\s -> [pr | (b, t) <- lex s, b == "[", pr <- readsL1 rd t]) r

readsL1 :: (Int -> ReadS a) -> ReadS [a]
readsL1 rd s = [([], t) | (b, t) <- lex s, b == "]"] ++ [(x : xs, u) | (x, t) <- rd 0 s, (xs, u) <- readsL2 rd t]

readsL2 :: (Int -> ReadS a) -> ReadS [a]
readsL2 rd s = [([], t) | (b, t) <- lex s, b == "]"] ++ [(x : xs, v) | (c, t) <- lex s, c == ",", (x, u) <- rd 0 t, (xs, v) <- readsL2 rd u]

readsT2 :: (Int -> ReadS a) -> (Int -> ReadS b) -> Int -> ReadS (a, b)
readsT2 ra rb d r = readParen False (\s -> [((x, y), w) | (p, t) <- lex s, p == "(", (x, u) <- ra 0 t, (c, v) <- lex u, c == ",", (y, v2) <- rb 0 v, (q, w) <- lex v2, q == ")"]) r

readsT3 :: (Int -> ReadS a) -> (Int -> ReadS b) -> (Int -> ReadS c) -> Int -> ReadS (a, b, c)
readsT3 ra rb rc d r = readParen False (\s -> [((x, y, z), w) | (p, t) <- lex s, p == "(", (x, u) <- ra 0 t, (c1, v) <- lex u, c1 == ",", (y, v2) <- rb 0 v, (c2, v3) <- lex v2, c2 == ",", (z, v4) <- rc 0 v3, (q, w) <- lex v4, q == ")"]) r

-- For a derived instance: a constructor (in parentheses when p), its
-- fields read with readsPrec 11, then the value.
readsConK :: Bool -> String -> ReadS b -> ReadS b
readsConK p name k r = readParen p (\s -> [y | (tok, t) <- lex s, tok == name, y <- k t]) r

readField :: (Int -> ReadS a) -> (a -> ReadS b) -> ReadS b
readField rd k s = [y | (a, t) <- rd 11 s, y <- k a t]

readDone :: b -> ReadS b
readDone v s = [(v, s)]

-- For derived Read of records (`C {f = v}`) and constructor operators
-- (`a :+: b`): one token, and a field read at a given precedence.
readTok :: String -> ReadS b -> ReadS b
readTok w k s = [y | (tok, t) <- lex s, tok == w, y <- k t]

readFieldP :: Int -> (Int -> ReadS a) -> (a -> ReadS b) -> ReadS b
readFieldP p rd k s = [y | (a, t) <- rd p s, y <- k a t]

