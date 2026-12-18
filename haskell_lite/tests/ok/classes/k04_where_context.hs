-- a where that uses the context of the function
f :: (Ord a, Show a) => a -> [a] -> String
f x ys = show (smaller ys)
  where smaller = filter (< x)
main = putStrLn (f 3 [1 .. 5] ++ f 'm' "hello")
