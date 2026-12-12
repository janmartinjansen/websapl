-- instance without the superclass
class Eq a => C a where
  m :: a -> Int
data T = T
instance C T where
  m _ = 1
main = print (m T)
