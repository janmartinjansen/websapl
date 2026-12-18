-- branches of case
f x = case x of { 1 -> 'a' ; _ -> 2 }
main = print (f 1)
