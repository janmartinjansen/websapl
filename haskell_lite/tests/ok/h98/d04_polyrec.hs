-- Polymorphic recursion with a class (Haskell 98 report 4.4.1): a function
-- that calls itself at a bigger type. Haskell lite translates such a
-- function with dictionaries (specialize.spp, 18 December 2026); every other
-- overloaded function keeps its copies per type.
module Main where

data Nested a = Flat a | Nest (Nested [a])

data Perfect a = Leaf a | Succ (Perfect (a, a))

-- Show at [a], [[a]], ...
showN :: Show a => Nested a -> String
showN (Flat x) = show x
showN (Nest n) = "Nest (" ++ showN n ++ ")"

-- Eq at (a, a), ((a, a), (a, a)), ...
member :: Eq a => a -> Perfect a -> Bool
member x (Leaf y) = x == y
member x (Succ p) = member (x, x) p

-- Ord, and == and /= through its superclass Eq
above :: Ord a => a -> Nested a -> Bool
above x (Flat y) = y > x && y /= x
above x (Nest n) = above [x] n

cmpN :: Ord a => Nested a -> Nested a -> Ordering
cmpN (Flat x) (Flat y) = compare x y
cmpN (Flat x) (Nest n) = LT
cmpN (Nest n) (Flat y) = GT
cmpN (Nest m) (Nest n) = cmpN m n

-- overloaded functions of the Prelude and of the program, called from inside
maxN :: Ord a => Nested a -> a
maxN (Flat x) = x
maxN (Nest n) = maximum (maxN n)

anyN :: Eq a => [a] -> Nested a -> Bool
anyN xs (Flat y) = y `elem` xs
anyN xs (Nest n) = anyN (map (\x -> [x]) xs) n

twice :: Show a => a -> String
twice x = show x ++ show x

labelled :: Show a => Nested a -> String
labelled (Flat x) = twice x
labelled (Nest n) = labelled n

-- two functions that call each other, one of them at a bigger type
showA :: Show a => Nested a -> String
showA (Flat x) = show x
showA (Nest n) = showB n

showB :: Show a => Nested [a] -> String
showB n = "<" ++ showA n ++ ">"

-- two constraints, and a tuple dictionary that is shown
pairUp :: (Show a, Ord a) => a -> Perfect a -> String
pairUp x (Leaf y) = show (max x y)
pairUp x (Succ p) = pairUp (x, x) p

depth :: Nested a -> Int
depth (Flat _) = 0
depth (Nest n) = 1 + depth n

nested :: Nested Int
nested = Nest (Nest (Flat [[1, 2], [3]]))

main :: IO ()
main = do
  putStrLn (showN nested)
  putStrLn (showN (Nest (Flat ["ab", "c"])))
  putStrLn (showN (Nest (Flat [1.5, 2 :: Double])))
  print (depth nested)
  print (member 'a' (Succ (Leaf ('a', 'a'))), member 'a' (Succ (Succ (Leaf (('a', 'a'), ('a', 'b'))))))
  print (above 0 nested, above 5 nested, above "a" (Nest (Flat ["b", "c"])))
  print (cmpN nested nested, cmpN nested (Nest (Nest (Flat [[1, 2], [4]]))), cmpN (Flat 'x') (Nest (Flat "y")))
  print (maxN nested, maxN (Nest (Flat "hello")))
  print (anyN [1, 2] nested, anyN [7] nested)
  putStrLn (labelled nested)
  putStrLn (twice (3 :: Int) ++ twice 'c')
  putStrLn (showA nested)
  putStrLn (pairUp 'b' (Succ (Succ (Leaf (('a', 'z'), ('c', 'd'))))))
