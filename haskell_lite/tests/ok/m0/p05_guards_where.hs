module Main where
out :: Show a => a -> IO ()
out x = putStr (show x ++ " ")
f x | y > 0 = y
    | otherwise = negate y
  where y = x * 2 - 7
h n | n > 10 = 2
h n = 3
main = do { out (f 10); out (f 1); out (h 20); out (h 5); putStrLn "" }
