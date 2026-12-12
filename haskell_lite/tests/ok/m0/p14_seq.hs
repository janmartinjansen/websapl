module Main where
out :: Show a => a -> IO ()
out x = putStr (show x ++ " ")
main = do { out (seq (1 + 1 :: Int) 5); putStrLn "" }
