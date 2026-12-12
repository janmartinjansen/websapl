module Match where
-- The same as benchmarks/match.cfp (match 2000).
fromto :: Int -> Int -> [Int]
fromto n m = if n > m then [] else n : fromto (n + 1) m

cm :: [Int] -> Int
cm [] = 0
cm [a] = a
cm [a, b] = a + b
cm [a, b, c] = a + b + c
cm [a, b, c, d] = a + b + c + d
cm (a : b : c : d : xs) = a + b + c + d + length xs

mtestaf0 :: Int -> Int
mtestaf0 m = cm (fromto 1 (m `rem` 10))

mtest :: Int -> Int
mtest n = sum (map mtestaf0 (fromto 1 n))

main :: IO ()
main = print (sum (map mtest (fromto 1 2000)))
