-- deriving Ix (Haskell 98 report 10.6): enumerations and single-constructor types.
import Data.Array

data Colour = Red | Orange | Yellow | Green | Blue
  deriving (Eq, Ord, Show, Ix)

data Point = Point Int Int
  deriving (Eq, Ord, Show, Ix)

data Cell a = Cell { row :: a, col :: Char }
  deriving (Eq, Ord, Show, Ix)

data Pair = Int :& Bool
  deriving (Eq, Ord, Show, Ix)

newtype Day = Day Int
  deriving (Eq, Ord, Show, Ix)

counts :: Array Colour Int
counts = accumArray (+) 0 (Red, Blue) [(c, 1) | c <- [Red, Green, Green, Blue, Red, Red]]

grid :: Array Point Char
grid = listArray (Point 0 0, Point 2 3) "abcdefghijkl"

main :: IO ()
main = do
  print (range (Orange, Green))
  print (map (index (Red, Blue)) [Red, Yellow, Blue])
  print (inRange (Orange, Green) Red, inRange (Orange, Green) Yellow)
  print (rangeSize (Orange, Blue), rangeSize (Blue, Red))
  print counts
  print (range (Point 0 1, Point 1 3))
  print (index (Point 0 0, Point 2 3) (Point 1 2))
  print (inRange (Point 0 0, Point 2 3) (Point 3 0))
  print (grid ! Point 2 1, bounds grid)
  print (range (Cell 1 'a', Cell (2 :: Int) 'b'))
  print (index (Cell 1 'a', Cell (3 :: Integer) 'c') (Cell 2 'b'))
  print (range (1 :& False, 2 :& True))
  print (index (1 :& False, 3 :& True) (3 :& False))
  print (range (Day 3, Day 6), index (Day 3, Day 6) (Day 5))
  print (listArray (Day 1, Day 3) "xyz" ! Day 2)
