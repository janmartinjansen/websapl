-- Haskell 98 section C: Rational (report ch. 12, Data.Ratio). Exact
-- fractions; a literal such as 0.1 at type Rational is exactly 1 % 10.
import Data.Ratio

main :: IO ()
main = do
  let x = 3 % 4 :: Rational
      y = 5 % 6 :: Rational
  print (x + y, x - y, x * y, x / y, negate x, recip y)
  print (numerator (x + y), denominator (x + y), 0.75 == x, compare x y)
  print (0.1 + 0.2 :: Rational, 1.5e3 :: Rational, 2.5e-3 :: Rational, -0.5 :: Rational)
  print (truncate (7 % 2 :: Rational) :: Integer, round (5 % 2 :: Rational) :: Int, round (7 % 2 :: Rational) :: Integer, floor (-7 % 2 :: Rational) :: Integer, ceiling (-7 % 2 :: Rational) :: Integer)
  print (properFraction (-7 % 2 :: Rational) :: (Integer, Rational))
  print (toRational (0.75 :: Double), fromRational (3 % 8) :: Double, realToFrac (1 % 4 :: Rational) :: Double)
  print (fromIntegral (3 :: Int) :: Rational, toRational (5 :: Int), toRational (2 ^ 70 :: Integer))
  print (sum (map (1 %) [1 .. 10]) :: Rational, product [1 % 2, 2 % 3, 3 % 4] :: Rational)
  print ((2 % 3) ^ 10 :: Rational, (2 % 3) ^^ (-3) :: Rational)
  print [1 % 2, 1 .. 3 :: Rational]
  print (Just (-1 % 3 :: Rational), [x, y], max x y, abs (-x), signum (-x))
  print (1e30 :: Rational, 1.0e-20 :: Rational)
  print (map (fromIntegral :: Integer -> Double) [1, 2])
