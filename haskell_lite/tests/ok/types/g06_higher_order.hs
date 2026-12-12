-- higher order and sections without signatures
twice f = f . f
total = foldr (+) 0
main = print (twice (* 3) 2, total (map (subtract 1) [1 .. 10]), zipWith ($) [(+ 1), (2 *)] [10, 20])
