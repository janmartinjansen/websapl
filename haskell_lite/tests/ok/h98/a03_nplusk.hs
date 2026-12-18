{-# LANGUAGE NPlusKPatterns #-}
-- Haskell 98: n+k patterns (report 3.17.2): matches an integer >= k and
-- binds n to it minus k.
fac :: Int -> Int
fac 0 = 1
fac (n + 1) = (n + 1) * fac n

pre :: Int -> Int
pre (n + 2) = n
pre _ = -1

main :: IO ()
main = print (fac 5, pre 5, pre 1, map pre [0 .. 4])
