-- instance Show a => Show (Tree a), at two element types and in a list
data Tree a = Leaf | Node (Tree a) a (Tree a)
instance Show a => Show (Tree a) where
  show Leaf = "."
  show (Node l x r) = "(" ++ show l ++ " " ++ show x ++ " " ++ show r ++ ")"
main = do
  print (Node Leaf 3 (Node Leaf 4 Leaf))
  print (Node Leaf "x" Leaf)
  print [Leaf, Node Leaf 'c' Leaf]
  print (Just (Node Leaf True Leaf))
