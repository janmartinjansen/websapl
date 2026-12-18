-- method on a type without an instance
class C a where
  m :: a -> Int
instance C Int where
  m x = x
main = print (m True)
