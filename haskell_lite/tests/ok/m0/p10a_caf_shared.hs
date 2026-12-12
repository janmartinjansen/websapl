module Main where
out :: Show a => a -> IO ()
out x = putStr (show x ++ " ")
sumTo :: Int -> Int
sumTo n = if n == 0 then 0 else n + sumTo (n - 1)
big = sumTo 10000
main = do { out (big + big); putStrLn "" }
