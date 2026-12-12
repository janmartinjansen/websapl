-- Ord gives Eq
same :: Ord a => a -> a -> Bool
same x y = x == y && not (x < y)
main = print (same 'a' 'a', same 1 2)
