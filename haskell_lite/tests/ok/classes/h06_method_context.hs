-- a method with its own type variable and context; instances for Int and [a]
class Label a where
  label :: Show b => a -> b -> String
  size :: a -> Int
instance Label Int where
  label n x = show n ++ ":" ++ show x
  size n = n
instance Label a => Label [a] where
  label xs x = show (length xs) ++ "x" ++ show x
  size xs = sum (map size xs)
main = do
  putStrLn (label (5 :: Int) True ++ " " ++ label [1, 2 :: Int] 'c')
  print (size [[1, 2], [3 :: Int]])
