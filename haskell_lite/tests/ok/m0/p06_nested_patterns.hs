module Main where
out :: Show a => a -> IO ()
out x = putStr (show x ++ " ")
data Pair = Pair Int Int
firstTwo xs = case xs of { (a:b:r) -> a + b; _ -> 0 }
lamPat = (\(Pair a b) -> a * b) (Pair 6 7)
main = do { out (firstTwo [3,4,5]); out (firstTwo [1]); out lamPat; putStrLn "" }
