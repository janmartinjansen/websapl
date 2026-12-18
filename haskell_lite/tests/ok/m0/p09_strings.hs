module Main where
import Data.Char
out :: Show a => a -> IO ()
out x = putStr (show x ++ " ")
main = do { out (length "hello"); out (ord 'c' - ord 'a'); putStr "hello"; putStrLn "" }
