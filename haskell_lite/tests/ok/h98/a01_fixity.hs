-- Haskell 98: fixity declarations (report 4.4.2), top level, for a
-- backquoted function, and local in a where.
infixl 6 <+>
infixr 5 +++
infix 4 ===
infixl 7 `times`

data V = V Int Int deriving Show

(<+>) :: V -> V -> V
V a b <+> V c d = V (a + c) (b + d)

(+++) :: [a] -> [a] -> [a]
xs +++ ys = foldr (:) ys xs

(===) :: V -> V -> Bool
V a b === V c d = a == c && b == d

times :: Int -> Int -> Int
times a b = a * b

local :: Int
local = 2 ^^^ 3 ^^^ 2
  where
    infixr 8 ^^^
    a ^^^ b = a * 10 + b

main :: IO ()
main = do
  print (V 1 2 <+> V 3 4 <+> V 5 6)
  print ([1, 2] +++ [3] +++ [4, 5])
  print (V 1 2 <+> V 0 0 === V 1 2)
  print (2 + 3 `times` 4)
  print local
