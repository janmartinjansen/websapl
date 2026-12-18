module Main where
out :: Show a => a -> IO ()
out x = putStr (show x ++ " ")
inIf x = if x > 0 then (let y = x * 2 in y + 1) else 0
inCase xs = case xs of { [] -> 0; (h:t) -> let d = h * 10 in d + h }
sq n = n * n
asArg x = sq (let y = x + 1 in y * y)
chained x = let a = x + 1 in let b = a * 2 in a + b
main = do { out (inIf 5); out (inCase [3]); out (asArg 2); out (chained 3); putStrLn "" }
