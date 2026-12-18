-- signature without the class
class C a where
  m :: a -> Int
f :: a -> Int
f x = m x + 1
main = print 1
