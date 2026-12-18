-- an own Eq: through elem, nub and == on lists
import Data.List (nub)
data Mod3 = Mod3 Int deriving Show
instance Eq Mod3 where
  Mod3 a == Mod3 b = a `mod` 3 == b `mod` 3
main = do
  print (Mod3 1 == Mod3 4, Mod3 1 /= Mod3 2)
  print (elem (Mod3 7) [Mod3 2, Mod3 4], nub [Mod3 1, Mod3 4, Mod3 2, Mod3 5])
  print ([Mod3 0, Mod3 1] == [Mod3 3, Mod3 7], lookup (Mod3 5) [(Mod3 2, "two")])
