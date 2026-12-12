-- lambda parameter at two types
main = print ((\f -> (f 1, f 'a')) id)
