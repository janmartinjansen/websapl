-- Haskell 98 section D: kinds. Functor for a partly applied type (Pair a,
-- State s), a constructor class (Container), a type over a type
-- constructor (Rose f a), and an own State monad.
data Pair a b = Pair a b deriving Show
instance Functor (Pair a) where
  fmap f (Pair a b) = Pair a (f b)
newtype Box a = Box a deriving Show
instance Functor Box where
  fmap f (Box a) = Box (f a)
data Tree a = Leaf | Node (Tree a) a (Tree a) deriving Show
instance Functor Tree where
  fmap f Leaf = Leaf
  fmap f (Node l x r) = Node (fmap f l) (f x) (fmap f r)
class Container f where
  empty :: f a
  insert :: a -> f a -> f a
  toL :: f a -> [a]
newtype Stack a = Stack [a]
instance Container Stack where
  empty = Stack []
  insert x (Stack xs) = Stack (x : xs)
  toL (Stack xs) = xs
newtype State s a = State (s -> (a, s))
runState (State f) = f
instance Functor (State s) where
  fmap f (State g) = State (\s -> let (a, s') = g s in (f a, s'))
instance Applicative (State s) where
  pure a = State (\s -> (a, s))
  State f <*> State g = State (\s -> let (h, s1) = f s; (a, s2) = g s1 in (h a, s2))
instance Monad (State s) where
  State g >>= k = State (\s -> let (a, s1) = g s in runState (k a) s1)
tick :: State Int Int
tick = State (\n -> (n, n + 1))
data Rose f a = Rose a (f (Rose f a))
size :: Rose [] a -> Int
size (Rose _ ks) = 1 + sum (map size ks)
main = do
  print (fmap (+1) (Pair 'x' 1), fmap show (Box 3), fmap (*2) (Node Leaf 3 (Node Leaf 4 Leaf)))
  print (toL (insert 1 (insert 2 empty) :: Stack Int))
  print (fst (runState (do { a <- tick; b <- tick; return (a + b) }) 10))
  print (size (Rose 1 [Rose 2 [], Rose 3 [Rose 4 []]]))
