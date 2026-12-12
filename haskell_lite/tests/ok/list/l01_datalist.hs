-- Data.List, Data.Maybe, Data.Ord, Data.Function in Haskell lite
import Data.List
import Data.Maybe
import Data.Ord (comparing)
import Data.Function (on)

data Colour = Red | Green | Blue deriving (Show, Eq, Ord)

main :: IO ()
main = do
  print (sort [3, 1, 2], sort "banana", sort [Blue, Red, Green], sortBy (comparing negate) [3, 1, 2])
  print (sortOn snd [(1, 'c'), (2, 'a'), (3, 'b')], sortBy (compare `on` fst) [(2, "b"), (1, "a"), (2, "a")])
  print (insert 3 [1, 2, 4, 5], group "aabccc", partition even [1 .. 10])
  print (isPrefixOf "ab" "abc", isSuffixOf "bc" "abc", isInfixOf "nan" "banana", stripPrefix "foo" "foobar")
  print (intercalate ", " ["a", "b", "c"], intersperse '-' "abc", transpose [[1, 2, 3], [4, 5], [6]])
  print (zipWith3 (\a b c -> a + b * c) [1, 2] [3, 4] [5, 6], unzip3 [(1, 'a', True), (2, 'b', False)])
  print (scanl (+) 0 [1, 2, 3], scanl1 max [3, 1, 4, 1, 5], scanr (+) 0 [1, 2, 3])
  print (tails [1, 2, 3], inits "abc", subsequences [1, 2, 3], length (permutations [1 .. 5]), take 3 (permutations "abc"))
  print (find (> 3) [1 .. 10], findIndex (== 'n') "banana", elemIndex 7 [1, 2, 3], delete 3 [1, 3, 2, 3])
  print (union [1, 2, 3] [3, 4, 1, 5], intersect [1, 2, 3, 4] [2, 4, 6], maximumBy (comparing snd) [(1, 'b'), (2, 'z'), (3, 'a')])
  print (minimumBy (comparing abs) [-3, 2, -1, 4], fromMaybe 0 (Just 5), fromMaybe 0 Nothing, catMaybes [Just 1, Nothing, Just 3])
  print (mapMaybe (\x -> if x > 2 then Just (x * 10) else Nothing) [1 .. 5], isJust (Just 'x'), isNothing (Just 'x'), fromJust (Just 3))
  print (map (\g -> (head g, length g)) (group (sort "mississippi")))
