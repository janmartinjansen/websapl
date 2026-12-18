-- Haskell 98: constructors written as operators (report 4.2.1), with the
-- derived Show of report 11.4 (infix, by the constructor's fixity).
infixl 6 :+:
infixr 5 :::
infix 4 :=

data Op = Int :+: Int | Neg Op deriving (Show, Eq, Ord)

data L = E | Int ::: L deriving Show

data Eqn = Op := Op deriving Show

main :: IO ()
main = do
  print (Just (3 :+: 4))
  print (1 ::: 2 ::: E)
  print [3 :+: (-4), Neg (1 :+: 2)]
  print ((1 :+: 2) := (3 :+: 4))
  print (1 :+: 2 == 1 :+: 2, compare (1 :+: 2) (1 :+: 3))
  print (let f (a :+: b) = a * b in f (6 :+: 7))
  print (map (uncurry (:+:)) [(1, 2)], ((:+:) 5) 6, (:+: 9) 8)
