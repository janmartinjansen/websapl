-- deriving Show with a function field
data F = F (Int -> Int) deriving Show
main = print (F id)
