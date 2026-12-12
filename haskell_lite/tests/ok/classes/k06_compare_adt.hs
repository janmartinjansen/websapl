-- compare, <, maximum on a derived ADT and on lists
data K = A | B Int | C deriving (Eq, Ord, Show)
main = do
  print (compare A (B 1), compare (B 2) (B 1), maximum [B 3, A, C, B 5])
  print ([A, C] < [A, B 0], (2, 'b') > (2, 'a'), max "abc" "abd", minimum [[3], [1, 2]])
  print (Just 3 < Nothing, [LT ..], succ 'a', fromEnum 'A', [False ..])
