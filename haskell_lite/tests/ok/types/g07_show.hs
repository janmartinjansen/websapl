-- show by the type (H1b)
data Colour = Red | Green deriving Show
data Tree = Leaf | Node Tree Int Tree deriving Show
data Pair a b = Pair a b deriving Show

main :: IO ()
main = do
  print True
  print (3 > 4, 'x', "a\"b\n")
  print [Just 1, Nothing, Just (-2)]
  print (Node Leaf (-5) (Node Leaf 7 Leaf))
  print [Red, Green]
  print (Pair "text" [True, False], Left 3 :: Either Int Bool)
  print ([] :: [Int], "", ())
  putStrLn (show (Just (Just 'q')) ++ show [[1, 2], [3]])
  mapM_ print [Right 'c', Left (Pair 1 2) :: Either (Pair Int Int) Char]
