-- a default method, used and overridden
class Shape a where
  area :: a -> Int
  name :: a -> String
  name _ = "shape"
data Square = Square Int
data Circle = Circle Int
instance Shape Square where
  area (Square z) = z * z
  name _ = "square"
instance Shape Circle where
  area (Circle r) = 3 * r * r
describe :: Shape a => a -> String
describe v = name v ++ " " ++ show (area v)
main = putStrLn (describe (Square 3) ++ ", " ++ describe (Circle 2))
