-- Haskell 98: Read (report 6.3.3, 8, 11.4): read, reads, lex, readParen,
-- derived Read, and Read for the built-in types.
data Color = Red | Green | Blue deriving (Show, Read, Eq)

data Shape = Circle Double | Rect Int Int | Named String Color deriving (Show, Read)

data T = Leaf | Node T Int T deriving (Show, Read)

main :: IO ()
main = do
  print (read "42" :: Int, read " -7 " :: Int, read "3.5" :: Double)
  print (read "Blue" :: Color, read "[Red,Green]" :: [Color])
  print (read "(1,True)" :: (Int, Bool), read "Just (-3)" :: Maybe Int)
  print (read "Rect 3 4" :: Shape, read " Named \"hi there\" Green" :: Shape, read "Circle 2.5" :: Shape)
  print (read "Node (Node Leaf 1 Leaf) (-2) Leaf" :: T)
  print (reads "17 rest" :: [(Int, String)])
  print (lex "  foo bar", lex "<= x", lex "'a' b", lex "\"s t\" u", lex "12.5e3 q")
  print (read "'x'" :: Char, read "\"abc\"" :: String, read "[1, 2, 3]" :: [Int])
  print (read "(Left 5)" :: Either Int Bool, read "Right False" :: Either Int Bool)
  print (read "()" :: (), read " ( 7 ) " :: Int)
