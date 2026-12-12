-- too many arguments for a constructor
data T = A Int
f (A x y) = x
main = print (f (A 1))
