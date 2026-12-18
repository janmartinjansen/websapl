module Main where
out :: Show a => a -> IO ()
out x = putStr (show x ++ " ")
data Pair = Pair Int Int
countJust xs = sum [ v | Just v <- xs ]
sumSecond xs = sum [ b | Pair _ b <- xs ]
main = do { out (countJust (map Just [1,2,3])); out (sumSecond (map (Pair 1) [1,2,3])); putStrLn "" }
