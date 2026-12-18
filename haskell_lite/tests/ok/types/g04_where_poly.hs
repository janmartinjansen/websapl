-- polymorphic where function
f x = (pair x, pair 'c')
  where pair y = (y, y)
main = print (f 3)
