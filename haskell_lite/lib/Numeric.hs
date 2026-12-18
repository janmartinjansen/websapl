-- Numeric (Haskell 98 report ch. 14), for Haskell lite: a library module,
-- read only when a program imports it. The float formats follow GHC's
-- (formatRealFloat with its roundTo, on the shortest digits); floatToDigits
-- has base 10 only.
module Numeric (showSigned, showIntAtBase, showInt, showHex, showOct,
                showEFloat, showFFloat, showGFloat, showFloat,
                readSigned, readInt, readDec, readOct, readHex, readFloat,
                lexDigits, floatToDigits, fromRat) where

showSigned :: Real a => (a -> ShowS) -> Int -> a -> ShowS
showSigned showPos p x
  | x < 0 = showParen (p > 6) (showChar '-' . showPos (negate x))
  | otherwise = showPos x

showIntAtBase :: Integral a => a -> (Int -> Char) -> a -> ShowS
showIntAtBase base toChr n r
  | base <= 1 = error "Numeric.showIntAtBase: unsupported base"
  | n < 0 = error "Numeric.showIntAtBase: negative number"
  | otherwise = showDigitsAt base toChr (quotRem n base) r

showDigitsAt :: Integral a => a -> (Int -> Char) -> (a, a) -> String -> String
showDigitsAt base toChr (n, d) r =
  let r' = toChr (fromIntegral d) : r
  in if n == 0 then r' else showDigitsAt base toChr (quotRem n base) r'

showInt, showHex, showOct :: Integral a => a -> ShowS
showInt n r = showIntAtBase 10 intToDigit n r
showHex n r = showIntAtBase 16 intToDigit n r
showOct n r = showIntAtBase 8 intToDigit n r

showEFloat, showFFloat, showGFloat :: Maybe Int -> Double -> ShowS
showEFloat d x r = formatRealFloat 0 d x ++ r
showFFloat d x r = formatRealFloat 1 d x ++ r
showGFloat d x r = formatRealFloat 2 d x ++ r

showFloat :: Double -> ShowS
showFloat x r = shows x r

-- 0: exponent, 1: fixed, 2: generic.
formatRealFloat :: Int -> Maybe Int -> Double -> String
formatRealFloat fmt decs x
  | isNaN x = "NaN"
  | isInfinite x = if x < 0 then "-Infinity" else "Infinity"
  | x < 0 || isNegativeZero x = '-' : doFmt fmt decs (floatToDigits10_ (negate x))
  | otherwise = doFmt fmt decs (floatToDigits10_ x)

doFmt :: Int -> Maybe Int -> ([Int], Int) -> String
doFmt fmt decs (is, e)
  | fmt == 2 = doFmt (if e < 0 || e > 7 then 0 else 1) decs (is, e)
  | fmt == 0 = fmtExp decs is e
  | otherwise = fmtFixed decs is e

fmtExp :: Maybe Int -> [Int] -> Int -> String
fmtExp Nothing is e = expNoDecs (map intToDigit is) (show (e - 1))
fmtExp (Just dec) is e
  | dec <= 0 = if is == [0] then "0e0" else expZero is e
  | is == [0] = '0' : '.' : replicate (max dec 1) '0' ++ "e0"
  | otherwise = expDecs (max dec 1) is e

expNoDecs :: String -> String -> String
expNoDecs ds se
  | ds == "0" = "0.0e0"
  | length ds == 1 = head ds : ".0e" ++ se
  | otherwise = head ds : '.' : tail ds ++ "e" ++ se

expZero :: [Int] -> Int -> String
expZero is e = let (ei, is') = roundTo 10 1 is
                   n = head (map intToDigit (if ei > 0 then init is' else is'))
               in n : 'e' : show (e - 1 + ei)

expDecs :: Int -> [Int] -> Int -> String
expDecs dec is e = let (ei, is') = roundTo 10 (dec + 1) is
                       ds = map intToDigit (if ei > 0 then init is' else is')
                   in head ds : '.' : tail ds ++ 'e' : show (e - 1 + ei)

fmtFixed :: Maybe Int -> [Int] -> Int -> String
fmtFixed Nothing is e
  | e <= 0 = "0." ++ replicate (negate e) '0' ++ map intToDigit is
  | otherwise = fixedSplit e "" (map intToDigit is)
fmtFixed (Just dec) is e
  | e >= 0 = let (ei, is') = roundTo 10 (max dec 0 + e) is
                 (ls, rs) = splitAt (e + ei) (map intToDigit is')
             in mk0 ls ++ (if null rs then "" else '.' : rs)
  | otherwise = let (ei, is') = roundTo 10 (max dec 0) (replicate (negate e) 0 ++ is)
                    ds = map intToDigit (if ei > 0 then is' else 0 : is')
                in head ds : (if null (tail ds) then "" else '.' : tail ds)

fixedSplit :: Int -> String -> String -> String
fixedSplit 0 s rs = mk0 (reverse s) ++ '.' : mk0 rs
fixedSplit n s [] = fixedSplit (n - 1) ('0' : s) []
fixedSplit n s (r : rs) = fixedSplit (n - 1) (r : s) rs

mk0 :: String -> String
mk0 ls = if null ls then "0" else ls

-- GHC's roundTo: round the digits to d of them, half to even.
roundTo :: Int -> Int -> [Int] -> (Int, [Int])
roundTo base d is = case roundF base d True is of
  (0, xs) -> (0, xs)
  (c, xs) -> (1, 1 : xs)

roundF :: Int -> Int -> Bool -> [Int] -> (Int, [Int])
roundF base n e [] = (0, replicate n 0)
roundF base 0 e (x : xs)
  | x == base `quot` 2 && e && all (== 0) xs = (0, [])
  | otherwise = (if x >= base `quot` 2 then 1 else 0, [])
roundF base n e (i : xs) = let (c, is') = roundF base (n - 1) (even i) xs
                               i' = c + i
                           in if i' == base then (1, 0 : is') else (0, i' : is')

readSigned :: Real a => ReadS a -> ReadS a
readSigned readPos = readParen False read'
  where read' r = read'' r ++ [(negate x, t) | (m, s) <- lex r, m == "-", (x, t) <- read'' s]
        read'' r = [(n, s) | (str, s) <- lex r, (n, rest) <- readPos str, null rest]

readInt :: Integral a => a -> (Char -> Bool) -> (Char -> Int) -> ReadS a
readInt radix isDig digToInt s = case span isDig s of
  ([], r) -> []
  (ds, r) -> [(foldl (\n d -> n * radix + fromIntegral (digToInt d)) 0 ds, r)]

readDec, readOct, readHex :: Integral a => ReadS a
readDec s = readInt 10 isDigit digitToInt s
readOct s = readInt 8 isOctDigit digitToInt s
readHex s = readInt 16 isHexDigit digitToInt s

-- [digits][.digits][e[-]digits], exactly (via Rational).
readFloat :: RealFrac a => ReadS a
readFloat s = [(fromRational r, t) | (r, t) <- readRat s]

readRat :: String -> [(Rational, String)]
readRat s = case span isDigit s of
  ([], r) -> []
  (ds, r) -> let (fs, r1) = fracPart r
                 (ex, r2) = expPart r1
                 n = foldl (\a d -> a * 10 + toInteger (digitToInt d)) 0 (ds ++ fs)
                 k = ex - length fs
             in [(if k >= 0 then fromInteger (n * 10 ^ k) else fromInteger n / fromInteger (10 ^ negate k), r2)]

fracPart :: String -> (String, String)
fracPart ('.' : c : cs) | isDigit c = span isDigit (c : cs)
fracPart cs = ([], cs)

expPart :: String -> (Int, String)
expPart (e : cs) | e == 'e' || e == 'E' = case cs of
  ('-' : c : r) | isDigit c -> let (ds, r') = span isDigit (c : r) in (negate (read ds), r')
  ('+' : c : r) | isDigit c -> let (ds, r') = span isDigit (c : r) in (read ds, r')
  (c : r) | isDigit c -> let (ds, r') = span isDigit (c : r) in (read ds, r')
  _ -> (0, e : cs)
expPart cs = (0, cs)

lexDigits :: ReadS String
lexDigits s = case span isDigit s of
  ([], r) -> []
  (ds, r) -> [(ds, r)]

floatToDigits :: Integer -> Double -> ([Int], Int)
floatToDigits base x
  | base == 10 = floatToDigits10_ x
  | otherwise = error "Numeric.floatToDigits: only base 10 in Haskell lite"

fromRat :: RealFloat a => Rational -> a
fromRat r = fromRational r
