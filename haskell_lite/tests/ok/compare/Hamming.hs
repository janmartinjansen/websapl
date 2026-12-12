module Hamming where
-- The same algorithm as benchmarks/hamming.cfp (rephamming 4000 1000).
hamming :: Int -> [Int]
hamming n = h
  where h = n : merge (merge as bs) cs
        as = map (* 2) h
        bs = map (* 3) h
        cs = map (* 5) h

el :: Int -> [Int] -> Int
el _ [] = 666
el n (x : xs) = if n == 0 then x else el (n - 1) xs

merge :: [Int] -> [Int] -> [Int]
merge [] ys = ys
merge xs [] = xs
merge xs@(a : as) ys@(b : bs)
  | a == b = a : merge as bs
  | a < b = a : merge as ys
  | otherwise = b : merge xs bs

rep :: Int -> Int -> [Int]
rep n v = if n == 0 then [] else v : rep (n - 1) v

ff :: Int -> Int
ff k = if k `rem` 2 == 0 then 1 else k `rem` 2

hm :: Int -> Int
hm n = el n (hamming (ff n)) `rem` 999

main :: IO ()
main = print (sum (map hm (rep 4000 1000)))
