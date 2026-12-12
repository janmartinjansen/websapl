module Geometry.Shapes (Shape(..), HasArea(..), perimeter, Point(..), helper) where

data Shape = Circle Double | Rect Double Double deriving (Show, Eq)

data Point = Point { px :: Int, py :: Int }

class HasArea a where
  area :: a -> Double

instance HasArea Shape where
  area (Circle r) = helper r * r
  area (Rect w h) = w * h

-- Not exported under this name to Main (Main defines its own helper).
helper :: Double -> Double
helper r = 3.0 * r

perimeter :: Shape -> Double
perimeter (Circle r) = 2.0 * helper r
perimeter (Rect w h) = 2.0 * (w + h)

secret :: Int
secret = 42
