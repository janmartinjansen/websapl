-- Haskell 98: showsPrec and friends (report 6.3.3, 11.4): a custom Show
-- instance gets parentheses inside a constructor.
data P = P Int Int

instance Show P where
  showsPrec d (P a b) = showParen (d > 10) (showString "P " . showsPrec 11 a . showString " " . showsPrec 11 b)

data T = Leaf | Node T Int T deriving Show

main :: IO ()
main = do
  print (Just (P 1 (-2)))
  print [P 3 4]
  print (Node Leaf (-1) (Node Leaf 2 Leaf))
  putStrLn (shows (5 :: Int) " apples")
  putStrLn (showsPrec 11 (-5 :: Int) "")
  print (showChar 'x' "yz")
