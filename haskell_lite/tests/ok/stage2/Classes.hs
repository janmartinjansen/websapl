module Classes where
import Data.List (sortBy, nub)

class Shape a where
  area :: a -> Int
  name :: a -> String
  name _ = "shape"

data Square = Square Int deriving (Show, Eq)
data Rectangle = Rectangle { width :: Int, height :: Int } deriving Show

instance Shape Square where
  area (Square z) = z * z
  name _ = "square"
instance Shape Rectangle where
  area r = width r * height r

main :: IO ()
main = do
  print (area (Square 3), name (Rectangle 2 5))
  let m = [(k, k * k) | k <- [1 .. 10 :: Int]]
  print (lookup 7 m, sum (map snd m), nub [x `mod` 3 | x <- [1..10::Int]])
  mapM_ (\x -> putStrLn (show x ++ "!")) (filter even [1 .. 6 :: Int])
