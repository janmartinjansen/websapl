-- a method that does not belong to the class
class C a where
  m :: a -> Int
instance C Int where
  m x = x
  k x = 2
main = print (m (1 :: Int))
