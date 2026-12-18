-- mutually recursive and overloaded, without signatures
a x = if x == 0 then 0 else b (x - 1)
b x = if x == 0 then 1 else a (x - 1)
main = print (a 5, b 4)
