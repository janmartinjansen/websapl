-- duplicate instance
class C a where
  m :: a -> Int
instance C Int where
  m x = x
instance C Int where
  m x = 2
main = print (m (1 :: Int))
