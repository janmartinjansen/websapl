module QueensSapl where
-- The same algorithm as benchmarks/queens.cfp (queens 10), for a
-- fair comparison with the hand-written Sapl.
queens :: Int -> Int
queens n = length (qqueens n n)

qqueens :: Int -> Int -> [[Int]]
qqueens k n = if n == 0 then [[]] else concat (map (recqq k) (qqueens k (n - 1)))

recqq :: Int -> [Int] -> [[Int]]
recqq k xs = mapfil (safe xs 1) (\x -> x : xs) [1 .. k]

safe :: [Int] -> Int -> Int -> Bool
safe [] _ _ = True
safe (y : ys) d x = x /= y && x + d /= y && x - d /= y && safe ys (d + 1) x

mapfil :: (a -> Bool) -> (a -> b) -> [a] -> [b]
mapfil _ _ [] = []
mapfil p f (a : as) = if p a then f a : mapfil p f as else mapfil p f as

main :: IO ()
main = print (queens 10)
