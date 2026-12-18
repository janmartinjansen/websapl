module Twice where
-- The same as benchmarks/twice.cfp.
inc :: Int -> Int
inc n = n + 1

twice :: (a -> a) -> a -> a
twice f x = let y = f x in f y

tinc :: Int -> Int
tinc n = twice twice twice twice inc n

reptwice :: Int -> [Int]
reptwice n = if n == 0 then [] else tinc 0 : reptwice (n - 1)

main :: IO ()
main = mapM_ print (reptwice 400)
