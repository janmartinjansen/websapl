data Point = Point { px :: Int, py :: Int } deriving Show
data Circle = Circle { radius :: Int } deriving Show

f :: Point -> Point
f p = p { radius = 3 }

main :: IO ()
main = print (f (Point 1 2))
