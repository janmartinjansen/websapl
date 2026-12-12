-- ambiguous with an own class (GHC does not default then)
class C a where
  m :: a -> Int
instance C Int where
  m x = x
main = print (m 3)
