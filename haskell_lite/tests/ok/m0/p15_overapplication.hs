module Main where
out :: Show a => a -> IO ()
out x = putStr (show x ++ " ")
makeOp :: Int -> Int -> Int -> Int
makeOp k = if k == 0 then (\a b -> a + b) else (\a b -> a * b)
main = do { out (makeOp 0 3 4 + makeOp 1 3 4); out (((*2) . (+1)) 5); out ((let tw f = f . f in tw (tw (*2))) 1); putStrLn "" }
