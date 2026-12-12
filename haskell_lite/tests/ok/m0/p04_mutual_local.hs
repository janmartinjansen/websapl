module Main where
out :: Show a => a -> IO ()
out x = putStr (show x ++ " ")
parity :: Int -> Int
parity n = let { ev k = if k == 0 then 1 else od (k - 1); od k = if k == 0 then 0 else ev (k - 1) } in ev n
main = do { out (parity 10); out (parity 7); putStrLn "" }
