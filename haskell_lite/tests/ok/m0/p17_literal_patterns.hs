module Main where
out :: Show a => a -> IO ()
out x = putStr (show x ++ " ")
fac :: Int -> Int
fac 0 = 1
fac n = n * fac (n - 1)
isA 'a' = 1
isA _ = 0
main = do { out (fac 10); out (isA 'a'); out (isA 'b'); putStrLn "" }
