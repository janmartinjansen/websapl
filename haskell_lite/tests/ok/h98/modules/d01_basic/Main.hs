-- Haskell 98 section D: own modules. Main imports Geometry.Shapes (a type,
-- a class, an export list), Util (an operator with a fixity, a helper with
-- the same name as one in Geometry.Shapes) qualified and with `as`, and
-- Counter through a re-export in Util.
module Main (main) where

import Geometry.Shapes (Shape(..), HasArea(area), perimeter, Point(Point, px))
import qualified Util as U
import Util ((<+>), describe)
import Data.List (sort)

data Box = Box Double Double

instance HasArea Box where
  area (Box w h) = w * h

helper :: Int -> Int
helper x = x * 1000

main :: IO ()
main = do
  print (map area [Circle 1.0, Rect 2.0 3.0], area (Box 2.0 2.5))
  print (perimeter (Rect 2.0 3.0), px (Point 3 4))
  print (1 <+> 2 * 3, U.helper 5, helper 5)
  putStrLn (describe (Rect 1.0 1.0))
  print (sort (U.tally "banana"), U.count (U.step (U.step U.start)))
  print (U.lookup 2 [(1, "one"), (2, "two")], lookup 2 [(2, "zwei")])
