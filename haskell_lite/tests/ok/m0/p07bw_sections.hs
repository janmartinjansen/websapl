module Main where
out :: Show a => a -> IO ()
out x = putStr (show x ++ " ")
main = do { out (sum (map (+ 1) [1,2])); out (sum (map (10 -) [1,2])); putStrLn "" }
