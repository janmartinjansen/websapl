module Main where
out :: Show a => a -> IO ()
out x = putStr (show x ++ " ")
sumTo n = let go = \i acc -> if i > n then acc else go (i + 1) (acc + i) in go 1 0
sumTo2 n = let go i acc = if i > n then acc else go (i + 1) (acc + i) in go 1 0
main = do { out (sumTo 10); out (sumTo2 100); putStrLn "" }
