module Main where
out :: Show a => a -> IO ()
out x = putStr (show x ++ " ")
lazyPair :: Int
lazyPair = let (a, b) = error "bang" :: (Int,Int) in 5
oneFromPair :: Int
oneFromPair = let (x, y) = (1, error "bang") in x
main = do { out oneFromPair; out lazyPair; putStrLn "" }
