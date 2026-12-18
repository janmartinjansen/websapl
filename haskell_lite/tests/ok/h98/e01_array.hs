-- Haskell 98 section E: Data.Array and Data.Ix (report ch. 15-16): lazy
-- elements (a memo table that refers to itself), (//), accumArray, two
-- dimensions, Show, Eq, fmap.
import Data.Array

fibs :: Int -> Array Int Integer
fibs n = a where a = listArray (0, n) [f i | i <- [0 .. n]]
                 f 0 = 0
                 f 1 = 1
                 f i = a ! (i - 1) + a ! (i - 2)

lcs :: String -> String -> Int
lcs xs ys = t ! (0, 0)
  where n = length xs
        m = length ys
        xa = listArray (0, n - 1) xs
        ya = listArray (0, m - 1) ys
        t = array ((0, 0), (n, m)) [((i, j), go i j) | i <- [0 .. n], j <- [0 .. m]]
        go i j
          | i == n || j == m = 0
          | xa ! i == ya ! j = 1 + t ! (i + 1, j + 1)
          | otherwise = max (t ! (i + 1, j)) (t ! (i, j + 1))

main :: IO ()
main = do
  print (fibs 90 ! 90)
  let a = listArray (1, 5) "hello" :: Array Int Char
  print (a ! 2, bounds a, elems (a // [(1, 'j')]))
  print (accumArray (+) 0 ('a', 'e') [(c, 1) | c <- "abracadabra", inRange ('a', 'e') c] :: Array Char Int)
  print (lcs "nematode knowledge" "empty bottle")
  let g = listArray ((0, 0), (2, 2)) [1 ..] :: Array (Int, Int) Int
  print (g ! (1, 2), sum [g ! (i, i) | i <- [0 .. 2]], fmap (* 2) g ! (2, 2))
  print (a == a, a == a // [(3, 'x')], indices (listArray (False, True) "ny"))
  print (range ((0, 0), (1, 2)), index ((0, 0), (1, 2)) (1, 1), rangeSize ('a', 'z'))
  print (accum (flip (:)) (listArray (0, 2) (repeat [])) [(0, 'x'), (2, 'y'), (0, 'z')] :: Array Int String)
  print (ixmap (0, 2) (2 -) (listArray (0, 2) "abc"))
