-- Double (a 32-bit float): arithmetic, rounding, conversion
average :: [Double] -> Double
average xs = sum xs / fromIntegral (length xs)

main :: IO ()
main = do
  print (1 / 2, 3 * 0.5, 2 + 1.25, 7 / 2 - 1, negate 2.5, abs (-3.5), signum (-2.0))
  print (sqrt 2, pi, exp 1, log 10, 2 ** 10, logBase 2 1024, sin 0)
  print (round 2.5 :: Int, round 3.5 :: Int, round (-2.5) :: Int, floor (-1.5) :: Int, ceiling 1.2 :: Int, truncate (-7.9) :: Int)
  print (average [1, 2, 3, 4], sum [] :: Double, product [1.5, 2], 2.5 ^ 3)
  print (fromIntegral (7 :: Int) / 2 :: Double, realToFrac (1.5 :: Double) * 2 :: Double, fromIntegral (length "abc") * 1.5)
  print ([1.0 .. 3.5], [0, 0.5 .. 2], take 3 [1.5 ..])
  print (compare 1.5 2.5, max 1.5 (-2), min 0.1 0.2, 0.1 + 0.2 == 0.3, 2.0 == 2, 1.5 < 2)
  print (0 / 0 :: Double, 1 / 0 :: Double, -1 / 0 :: Double)
