module Main where
out :: Show a => a -> IO ()
out x = putStr (show x ++ " ")
fac :: Int -> Int
fac n = if n == 0 then 1 else n * fac (n - 1)
main = do { out (fac 20); out (fac 21); putStrLn "" }
