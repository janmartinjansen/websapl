module Sum where
data Tree = Leaf | Node Tree Int Tree
insert :: Int -> Tree -> Tree
insert x Leaf = Node Leaf x Leaf
insert x t@(Node l y r) | x < y = Node (insert x l) y r
                        | x > y = Node l y (insert x r)
                        | otherwise = t
sumT :: Tree -> Int
sumT Leaf = 0
sumT (Node l x r) = sumT l + x + sumT r
main :: IO ()
main = do
  print (sumT (foldr insert Leaf [5, 3, 8, 1, 4]))
  mapM_ print [1, 2, 3 :: Int]
