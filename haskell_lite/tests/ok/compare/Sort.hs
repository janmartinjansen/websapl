module Sort where
-- The same algorithm as benchmarks/sort.cfp (qsort 1000, isort 600, msort 10000).
mklist :: Int -> [Int]
mklist n = mkl 0 n 0
mkl :: Int -> Int -> Int -> [Int]
mkl m n k = if k == 10 then [] else mklaf m n k
mklaf :: Int -> Int -> Int -> [Int]
mklaf m n k = if n > m then (m * 10 + k) : mkl (m + 1) n k else mkl 0 n (k + 1)

merge :: [Int] -> [Int] -> [Int]
merge [] ys = ys
merge xs [] = xs
merge xs@(a : as) ys@(b : bs) = if a <= b then a : merge as ys else b : merge xs bs

msort :: [Int] -> [Int]
msort xs = let n = length xs; h = n `quot` 2 in if n < 2 then xs else merge (msort (take h xs)) (msort (drop h xs))

insert :: Int -> [Int] -> [Int]
insert x [] = [x]
insert x xs@(y : ys) = if x < y then x : xs else y : insert x ys

isort :: [Int] -> [Int]
isort [] = []
isort (y : ys) = insert y (isort ys)

qsort :: [Int] -> [Int]
qsort [] = []
qsort (y : ys) = qsort (filter (<= y) ys) ++ (y : qsort (filter (> y) ys))

main :: IO ()
main = mapM_ print [sum (qsort (mklist 1000)), sum (isort (mklist 600)), sum (msort (mklist 10000))]
