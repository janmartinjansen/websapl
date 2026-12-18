-- too few arguments for a constructor
data T = A Int Int
f (A x) = x
main = print 1
