module Main where
out :: Show a => a -> IO ()
out x = putStr (show x ++ " ")
plusN n xs = let f = \y -> y + n in sum (map f xs)
plusN2 n = let g y = y * n in g 3 + g 4
main = do { out (plusN 10 [1,2,3]); out (plusN2 5); putStrLn "" }
