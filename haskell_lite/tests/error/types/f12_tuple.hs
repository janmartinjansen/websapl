-- tuple
f :: (Int, Char) -> Int
f (a, b) = b
main = print (f (1, 'c'))
