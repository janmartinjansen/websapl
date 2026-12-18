-- instance body of the wrong type
class C a where
  m :: a -> Int
instance C Bool where
  m b = b
main = print (m True)
