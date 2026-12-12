-- signature without a context
f :: a -> a -> Bool
f x y = x == y
main = print (f 1 2)
