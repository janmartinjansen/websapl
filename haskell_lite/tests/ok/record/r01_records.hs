data Point = Point { px :: Int, py :: Int } deriving (Show, Eq)

data Shape = Circle { middle :: Point, radius :: Double }
          | Rectangle { corner :: Point, width :: Double, height :: Double }
          deriving Show

data Person = Person { name :: String, age :: Int, address :: Maybe String } deriving (Show, Eq, Ord)

shift :: Int -> Point -> Point
shift d p = p { px = px p + d, py = py p - d }

larger :: Shape -> Shape
larger v@Circle { radius = r } = v { radius = r * 2 }
larger v = v { width = width v * 2, height = height v * 2 }

xOf :: Shape -> Int
xOf Circle { middle = Point { px = x } } = x
xOf Rectangle { corner = h } = px h

birthday :: Person -> Person
birthday p = p { age = age p + 1 }

main :: IO ()
main = do
  let p = Point { px = 1, py = 2 }
      q = Point { py = 5, px = 7 }
  print (p, q, shift 3 p, p { px = 0 } == Point 0 2)
  let c = Circle { middle = p, radius = 1.5 }
      r = Rectangle { corner = q, width = 2, height = 3 }
  print (larger c, larger r, map xOf [c, r])
  let jan = Person { name = "Jan", age = 40, address = Nothing }
  print (birthday jan, jan { address = Just "Utrecht" }, name jan)
  print (map (\x -> x { py = 0 }) [p, q], (shift 1 . shift 2) p)
  let half = Person { name = "Kees", age = 3 }
  print (name half, age half)
