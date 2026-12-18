module Main where
out :: Show a => a -> IO ()
out x = putStr (show x ++ " ")
data Pair = Pair Int Int deriving Eq
b = fromEnum
main = do { out (b ([1,2] == [1,2])); out (b (Pair 1 2 == Pair 1 3)); out (b (Pair 1 2 /= Pair 1 3)); putStrLn "" }
