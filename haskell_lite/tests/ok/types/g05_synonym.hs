-- type synonym with a parameter, local signature
type Pair a = (a, a)
swap :: Pair a -> Pair a
swap (x, y) = (y, x)
main = print (swap (1, 2), g "ab")
  where g :: [b] -> Int
        g = length
