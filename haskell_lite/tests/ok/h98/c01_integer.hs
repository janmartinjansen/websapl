-- Haskell 98 section C: Integer (report 6.4). Literals and unannotated
-- numbers default to Integer, so nothing overflows; Int stays the VM's Int.
fact :: Integer -> Integer
fact 0 = 1
fact n = n * fact (n - 1)

fib :: Int -> Integer
fib n = go n 0 1 where
  go 0 a _ = a
  go k a b = go (k - 1) b (a + b)

collatz :: Integer -> Int
collatz 1 = 0
collatz n = 1 + collatz (if even n then n `div` 2 else 3 * n + 1)

main :: IO ()
main = do
  print (product [1 .. 25], 2 ^ 100, fact 30)
  print (fib 200, length (show (fact 100)))
  print (fact 30 `div` fact 28, fact 30 `mod` 1000007, (-fact 22) `divMod` 1000, (-fact 22) `quotRem` 1000)
  print (negate (2 ^ 64) + 1 :: Integer, -(2 ^ 64) :: Integer, abs (-(3 ^ 50)) :: Integer, signum (-(3 ^ 50)) :: Integer)
  print (12345678901234567890 * 10, -98765432109876543210 + 1)
  print (read "-98765432109876543210" :: Integer, read " ( 123456789012345678901234567890 ) " :: Integer)
  print (fromIntegral (2 ^ 40 :: Integer) :: Int, fromIntegral (length [1, 2, 3]) * (10 ^ 20 :: Integer))
  print (toInteger (2 ^ 40 :: Int) * 2 ^ 40, fromInteger (2 ^ 50) + (1 :: Int))
  print (gcd (fact 20) (2 ^ 30), lcm (2 ^ 70) (3 ^ 5), even (2 ^ 80 + 1 :: Integer), odd (3 ^ 41 :: Integer))
  print [2 ^ 62 - 2 .. 2 ^ 62 + 1 :: Integer]
  print (take 3 [10 ^ 20, 10 ^ 20 + 7 ..], [10 ^ 19, 10 ^ 19 - 3 * 10 ^ 18 .. 0])
  print (compare (fact 25) (fact 24), fact 25 == fact 25, fact 25 /= fact 24 + 1, max (2 ^ 65) (2 ^ 64 :: Integer))
  print (sum (map fromIntegral [1 .. 100 :: Int]) :: Integer, sum [2 ^ 62, 2 ^ 62, 2 ^ 62])
  print (show (Just (-3 :: Integer)), Just (negate (2 ^ 70) :: Integer), [Left (2 ^ 63), Right 'x'])
  print (maximum (map collatz [1 .. 1000]), succ (2 ^ 64 :: Integer), pred (-(2 ^ 64)) :: Integer)
  print (fromEnum (12 :: Integer), toEnum 65 :: Integer, round (2.5 :: Double) :: Integer, floor (-2.5 :: Double) :: Integer)
  print (reads "  77 xs" :: [(Integer, String)], (2 :: Integer) ^ (10 :: Integer))
  print (1000000007 * 1000000009 * 1000000021 `mod` 998244353)
