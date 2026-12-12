-- mutual recursion without signatures
even2 0 = 1
even2 n = odd2 (n - 1)
odd2 0 = 0
odd2 n = even2 (n - 1)
main = print (even2 10, odd2 7)
