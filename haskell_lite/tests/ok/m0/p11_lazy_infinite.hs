module Main where
out :: Show a => a -> IO ()
out x = putStr (show x ++ " ")
powers = let xs = 1 : map (*2) xs in take 6 xs
main = do { out (sum (take 5 [1..])); out (sum powers); putStrLn "" }
