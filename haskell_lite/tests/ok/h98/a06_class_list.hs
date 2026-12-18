-- Haskell 98: a class over a type constructor with an instance for
-- lists (constructor classes, report 4.1.1), with a method that has its
-- own class constraint.
class Container f where
  empty :: f a
  insert :: a -> f a -> f a
  toL :: f a -> [a]
  biggest :: Ord a => f a -> a

instance Container [] where
  empty = []
  insert = (:)
  toL xs = xs
  biggest = maximum

nums :: [Int]
nums = insert 1 (insert 5 (insert 2 empty))

main :: IO ()
main = print (toL nums, biggest nums, biggest "hello")
