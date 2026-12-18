-- Double with classes: the example from the notebook, and an overloaded function
data Shape = Circle Double | Rectangle Double Double
  deriving Show

class HasArea a where
  area :: a -> Double

instance HasArea Shape where
  area (Circle r) = pi * r * r
  area (Rectangle b h) = b * h

half :: Fractional a => a -> a
half x = x / 2

squares = [x * x | x <- [1 .. 5]]

main :: IO ()
main = do
  print [(v, area v) | v <- [Circle 1, Rectangle 2 3]]
  print (half 5, half (half 3.5), squares, sum (map half [1, 2, 3]))
