-- == and /= by the type (H1b)
data Term = Con Int | Fun [Char] [Term] deriving Eq
data Colour = Red | Green deriving Eq

isMember :: Eq a => a -> [a] -> Bool
isMember x [] = False
isMember x (y : ys) = x == y || isMember x ys

main :: IO ()
main = do
  print ([(1, 'a'), (2, 'b')] == [(1, 'a'), (2, 'b')], "abc" == "abd", "abc" /= "abd")
  print (Fun "f" [Con 1, Fun "g" []] == Fun "f" [Con 1, Fun "g" []], Fun "f" [] == Con 3)
  print (Just [Red] == Just [Red], Nothing == Just Green, () == ())
  print (filter (/= 3) [1, 2, 3, 4, 3], map (== 'a') "banana", zipWith (==) [1, 2] [1, 3])
  print (isMember "b" ["a", "b"], isMember (Con 2) [Con 1], True == False, (5 :: Int) /= 5)
