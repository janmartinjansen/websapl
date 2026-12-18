module Tree where
-- type class Ord through a polymorphic search tree
data Tree a = Leaf | Node (Tree a) a (Tree a)
insert :: Ord a => a -> Tree a -> Tree a
insert x Leaf = Node Leaf x Leaf
insert x t@(Node l y r)
  | x < y = Node (insert x l) y r
  | x > y = Node l y (insert x r)
  | otherwise = t
toList :: Tree a -> [a]
toList t = go t []
  where go Leaf acc = acc
        go (Node l x r) acc = go l (x : go r acc)
main :: IO ()
main = do
  let xs = [ (i * 7919) `mod` 100003 | i <- [1 .. 60000 :: Int] ]
      t = foldr insert Leaf xs
  print (sum (toList t), length (toList t))
