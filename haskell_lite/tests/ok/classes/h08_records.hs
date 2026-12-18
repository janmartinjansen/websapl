-- records: selectors and deriving Show
data Point = Point { px :: Int, py :: Int } deriving (Show, Eq)
data Shape = Rectangle { corner :: Point, width, height :: Int } | Line Point Point deriving Show
area :: Shape -> Int
area v = width v * height v
main = do
  let r = Rectangle (Point 1 2) 3 4
  print (area r, px (corner r), Point 1 2 == Point 1 2)
  print r
  print [Point 0 0, Point (-1) 5]
