module Main where
out :: Show a => a -> IO ()
out x = putStr (show x ++ " ")
main = do { out (-5); out ((-7) `div` 2); out ((-7) `mod` 2); out (7 `div` (-2)); out (7 `mod` (-2)); putStrLn "" }
