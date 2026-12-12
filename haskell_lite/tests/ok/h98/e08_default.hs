-- A default declaration (Haskell 98 report 4.3.4): ambiguous numeric types
-- take the first listed type that fits, here Int and then Rational.
import Data.Ratio

default (Int, Rational)

main :: IO ()
main = do
  print (2 ^ 64)
  print (sum [1 .. 100])
  print (1 / 3 + 1 / 6)
  print (toRational 0.75 + 1 / 4)
  print (truncate (7 / 2))
  print (show (10 `div` 3) ++ " and " ++ show (10 / 4))
  print [x * x | x <- [1 .. 5]]
