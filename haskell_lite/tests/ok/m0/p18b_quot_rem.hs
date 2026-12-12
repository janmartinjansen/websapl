module Main where
out :: Show a => a -> IO ()
out x = putStr (show x ++ " ")
main = do { out (-5); out ((-7) `quot` 2); out ((-7) `rem` 2); out (7 `quot` (-2)); out (7 `rem` (-2)); putStrLn "" }
