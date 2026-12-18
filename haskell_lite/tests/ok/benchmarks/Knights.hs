module Knights where
-- The same as benchmarks/knights.cfp (knights 5).
knights :: Int -> [[(Int, Int)]]
knights n = doknights n [(1, 1)]

doknights :: Int -> [(Int, Int)] -> [[(Int, Int)]]
doknights n qs@(p : ps) = if length ps + 1 == n * n then [qs] else concat (map (dkaf n qs) (moves n ps p))
doknights _ [] = []

dkaf :: Int -> [(Int, Int)] -> (Int, Int) -> [[(Int, Int)]]
dkaf n qs q = doknights n (q : qs)

moves :: Int -> [(Int, Int)] -> (Int, Int) -> [(Int, Int)]
moves n as (p, q) = filter (legal n as)
  [(p + 1, q + 2), (p + 1, q - 2), (p - 1, q + 2), (p - 1, q - 2),
   (p + 2, q + 1), (p + 2, q - 1), (p - 2, q + 1), (p - 2, q - 1)]

legal :: Int -> [(Int, Int)] -> (Int, Int) -> Bool
legal n as t@(p, q) = p >= 1 && n >= p && q >= 1 && n >= q && notmemb as t

neqtup :: (Int, Int) -> (Int, Int) -> Bool
neqtup (a1, b1) (a2, b2) = a1 /= a2 || b1 /= b2

notmemb :: [(Int, Int)] -> (Int, Int) -> Bool
notmemb [] _ = True
notmemb (x : xs) a = neqtup a x && notmemb xs a

main :: IO ()
main = mapM_ (\ (a, b) -> print a >> print b) (head (knights 5))
