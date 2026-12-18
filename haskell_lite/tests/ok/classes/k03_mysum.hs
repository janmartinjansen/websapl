-- an overloaded value with a signature
mySum :: Num a => [a] -> a
mySum = foldr (+) 0
main = print (mySum [1, 2, 3], mySum [])
