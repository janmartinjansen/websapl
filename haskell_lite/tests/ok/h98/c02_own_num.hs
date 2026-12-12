-- Haskell 98 section C: your own Num instance. Literals at the type go
-- through fromInteger, -e through negate; sum, product and (^) work on it;
-- (-) and negate have defaults.
data V = V Integer Integer deriving (Show, Eq)

instance Num V where
  V a b + V c d = V (a + c) (b + d)
  V a b * V c d = V (a * c) (b * d)
  negate (V a b) = V (negate a) (negate b)
  abs (V a b) = V (abs a) (abs b)
  signum (V a b) = V (signum a) (signum b)
  fromInteger n = V n n

newtype Mod7 = Mod7 Int deriving (Show, Eq)

instance Num Mod7 where
  Mod7 a + Mod7 b = Mod7 ((a + b) `mod` 7)
  Mod7 a * Mod7 b = Mod7 ((a * b) `mod` 7)
  fromInteger n = Mod7 (fromInteger (n `mod` 7))
  negate (Mod7 a) = Mod7 ((7 - a) `mod` 7)
  abs x = x
  signum _ = 1

main :: IO ()
main = do
  print (V 1 2 + 3, sum [V 1 1, V 2 2], product [V 1 2, V 3 4, 2])
  print (- V 1 2, negate (V 3 4) * 2, V 1 2 - 1)
  print (V 2 3 ^ 70)
  print (sum (map fromInteger [1 .. 10]) :: Mod7, 3 ^ 100 :: Mod7, 5 - 6 :: Mod7, product (map fromInteger [1 .. 6]) :: Mod7)
  print (subtract 1 (V 5 5), abs (V (-2) 3), signum (V (-2) 0))
