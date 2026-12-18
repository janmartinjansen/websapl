-- guard not a Bool
f x | x + 1 = 2
main = print (f 1)
