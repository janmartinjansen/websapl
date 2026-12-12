import Control.Monad
-- An own monad with two parameters (State s), and an own Functor.
data State s a = State (s -> (a, s))

runState :: State s a -> s -> (a, s)
runState (State f) s = f s

instance Functor (State s) where
  fmap f (State g) = State (\s -> let (a, s2) = g s in (f a, s2))

instance Applicative (State s) where
  pure a = State (\s -> (a, s))
  State f <*> State g = State (\s -> let (h, s2) = f s
                                         (a, s3) = g s2 in (h a, s3))

instance Monad (State s) where
  State g >>= k = State (\s -> let (a, s2) = g s in runState (k a) s2)

get = State (\s -> (s, s))
put s = State (\_ -> ((), s))
modify f = State (\s -> ((), f s))

counter xs = do
  mapM_ (\x -> modify (+ x)) xs
  n <- get
  put (n * 2)
  return (n, length xs)

data Tree a = Leaf | Node (Tree a) a (Tree a)

instance Functor Tree where
  fmap f Leaf = Leaf
  fmap f (Node l x r) = Node (fmap f l) (f x) (fmap f r)

toList Leaf = []
toList (Node l x r) = toList l ++ [x] ++ toList r

number t = fst (runState (go t) 0)
  where go Leaf = return Leaf
        go (Node l x r) = do
          l2 <- go l
          n <- get
          put (n + 1)
          r2 <- go r
          return (Node l2 (n, x) r2)

main :: IO ()
main = do
  print (runState (counter [1, 2, 3 :: Int]) 10)
  let t = Node (Node Leaf 'a' Leaf) 'b' (Node Leaf 'c' Leaf)
  print (toList (fmap succ t), toList (number t))
  print (fmap (* 2) (Just 3 :: Maybe Int), (+ 1) <$> [1, 2, 3 :: Int], Just (+ 3) <*> Just (4 :: Int))
  print (sequence [Just 1, Just (2 :: Int)], sequence [Just 1, Nothing :: Maybe Int], traverse (\x -> [x, x + 10]) [1, 2 :: Int])
  print (join [[1, 2], [3 :: Int]], replicateM 2 "ab", foldM (\a x -> if x > 0 then Just (a + x) else Nothing) 0 [1, 2, 3 :: Int])
