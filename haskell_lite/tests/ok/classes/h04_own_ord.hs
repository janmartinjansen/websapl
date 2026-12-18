-- an own Ord with only compare, through maximum and <
data Token = Token String deriving (Eq, Show)
instance Ord Token where
  compare (Token a) (Token b) = compare (length a) (length b)
main = do
  print (maximum [Token "aa", Token "bbbb", Token "c"])
  print (Token "xyz" < Token "ab", [Token "a"] < [Token "bb"], max (Token "p") (Token "qq"))
