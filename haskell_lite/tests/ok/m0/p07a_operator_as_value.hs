module Main where
out :: Show a => a -> IO ()
out x = putStr (show x ++ " ")
main = do { out (foldr (+) 0 [1,2,3]); putStrLn "" }
