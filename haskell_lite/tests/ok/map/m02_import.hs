import Data.Map (Map, fromList, toList, insert, (!))
import qualified Data.Map.Strict as MS
import qualified Data.Set as S
import Data.Set (Set)

data Colour = Red | Green | Blue deriving (Show, Eq, Ord)

data Stock = Stock { name :: String, pieces :: Map Colour Int } deriving Show

type Graph = Map Int [Int]

neighbours :: Graph -> Int -> [Int]
neighbours g k = MS.findWithDefault [] k g

reachable :: Graph -> Int -> Set Int
reachable g start = go S.empty [start]
  where go seen [] = seen
        go seen (x : xs)
          | S.member x seen = go seen xs
          | otherwise = go (S.insert x seen) (neighbours g x ++ xs)

total :: Ord k => Map k Int -> Int
total m = sum (MS.elems m)

main :: IO ()
main = do
  let m = fromList [(Red, 3), (Blue, 1)]
      v = Stock "box" (insert Green 5 m)
  print v
  print (m ! Red, toList m, total (pieces v))
  let insert = 42 :: Int   -- a local name hides the import
  print insert
  let g = MS.fromList [(1, [2, 3]), (2, [4]), (3, [4]), (4, [1]), (5, [6])] :: Graph
  print (reachable g 1, reachable g 5, S.toList (reachable g 6))
  print (Just m, [m], (m, S.fromList [Red]))
  print (MS.fromList [(i, MS.fromList [(j, i * j) | j <- [1 .. 2 :: Int]]) | i <- [1 .. 2 :: Int]])
