-- Haskell 98 Prelude names added on 30 November 2026 (report chapter 8).
-- Haskell lite's Double is a 32-bit float: only results that are the same
-- for Float and Double are printed (rounded, or exact).
main :: IO ()
main = do
  print (map (\f -> round (f 0.5 * 10000)) [sinh, cosh, tanh, asinh, atanh] :: [Int])
  print (round (acosh 2.0 * 10000) :: Int)
  print (properFraction (3.75 :: Double) :: (Int, Double))
  print (2 ^^ (-2) :: Double, 2 ^^ 3 :: Double)
  print (asTypeOf 3 (4 :: Int), scanr1 (+) [1, 2, 3, 4 :: Int], scanr1 max [3, 1, 2 :: Int])
  print (isNaN (0 / 0 :: Double), isInfinite (1 / 0 :: Double), isNegativeZero (-0.0 :: Double), isIEEE (1.0 :: Double))
  print (isNaN (1.5 :: Double), isInfinite (1.5 :: Double), isNegativeZero (0.0 :: Double))
  print (floatRadix (1.0 :: Double))
  print (round (atan2 1 (-1) * 1000 :: Double) :: Int, round (atan2 (-1) (-1) * 1000 :: Double) :: Int)
  print (significand (8.0 :: Double), exponent (8.0 :: Double))
  print (encodeFloat 3 4 :: Double, scaleFloat 2 (1.5 :: Double))
  writeFile "/tmp/h98_a08.txt" "one\n"
  appendFile "/tmp/h98_a08.txt" "two\n"
  s <- readFile "/tmp/h98_a08.txt"
  putStr s
  print (userError "oops")
  putStrLn (showList [1, 2, 3 :: Int] "")
