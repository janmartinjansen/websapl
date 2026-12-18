import qualified Data.Map as M
import Data.Map (Map)
import qualified Data.Set as Set
import Data.List (sortOn)

wordCount :: String -> Map String Int
wordCount t = M.fromListWith (+) [(w, 1) | w <- words t]

main :: IO ()
main = do
  let m = M.fromList [(k, k * k) | k <- [5, 3, 8, 1, 9, 2 :: Int]]
  print m
  print (M.lookup 3 m, M.lookup 4 m, M.size m, M.member 8 m, M.notMember 8 m)
  print (m M.! 5, m M.!? 7, M.findWithDefault 0 7 m)
  let w = wordCount "the cat and the dog and the mouse"
  print w
  print (sortOn (negate . snd) (M.toList w))
  print (M.keys w, M.elems w, M.toDescList w)
  print (M.insertWith (+) "the" 10 w M.! "the", M.adjust (* 2) "cat" w)
  print (M.alter (fmap' (+ 1)) "dog" w, M.alter (const (Just 7)) "fish" w, M.delete "and" w)
  print (M.update (\n -> if n > 1 then Just (n - 1) else Nothing) "cat" w)
  print (M.foldr (+) 0 w, M.foldrWithKey (\k v acc -> length k * v + acc) 0 w, M.foldlWithKey (\a k v -> a ++ k) "" w)
  print (M.map show m, M.mapWithKey (\k v -> k + v) m, M.filter even m, M.filterWithKey (\k v -> k > 3) m)
  print (M.partition even m)
  let a = M.fromList [(1 :: Int, "a"), (2, "b"), (3, "c")]
      b = M.fromList [(2, "B"), (3, "C"), (4, "D")]
  print (M.union a b, M.unionWith (++) a b, M.unions [a, b, M.singleton 9 "z"])
  print (M.intersectionWith (,) a b, M.difference a b, a M.\\ b, M.intersection a b)
  print (M.lookupMin a, M.lookupMax a, M.findMin b, M.findMax b, M.deleteMin a, M.deleteMax a)
  print (M.null M.empty, M.null a, M.size (M.empty :: Map Int Int), a == a, a == b, compare a b)
  print (M.mapMaybe (\v -> if v == "b" then Nothing else Just (v ++ v)) a)
  print (M.keysSet a, M.fromAscList [(1 :: Int, 'a'), (1, 'b'), (2, 'c')], M.unionsWith (+) [M.singleton 'x' (1 :: Int), M.singleton 'x' 2])
  let big = foldr (\k acc -> M.insert k (show k) acc) M.empty [1 .. 2000 :: Int]
  print (M.size big, M.lookup 500 big, M.size (foldr M.delete big [1, 3 .. 1999]), M.lookupMax big)
  let s = Set.fromList "mississippi"
  print (s, Set.toList s, Set.member 's' s, Set.size s, Set.insert 'a' s, Set.delete 'm' s)
  print (Set.union s (Set.fromList "abc"), Set.intersection s (Set.fromList "pqrs"), Set.difference s (Set.fromList "ip"))
  print (Set.map succ s, Set.filter (> 'j') s, Set.findMin s, Set.findMax s, Set.isSubsetOf (Set.fromList "ip") s)
  print (Set.foldr (:) [] s, Set.elems (Set.unions [s, Set.singleton 'z']), Set.null Set.empty)
  where fmap' f (Just x) = Just (f x)
        fmap' f Nothing = Nothing
