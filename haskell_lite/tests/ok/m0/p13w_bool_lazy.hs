module Main where
out :: Show a => a -> IO ()
out x = putStr (show x ++ " ")
isPos x = x > 0
b = fromEnum
main = do { out (b (isPos 3 && isPos (-1))); out (b (False && error "bang")); out (b (True || error "bang")); putStrLn "" }
