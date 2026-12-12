-- Haskell 98: the class Bounded and deriving Bounded (report 6.3.7, 11.2).
data Color = Red | Green | Blue deriving (Show, Eq, Ord, Enum, Bounded)

data Pair = Pair Bool Color deriving (Show, Bounded)

newtype Temp = Temp Int deriving Show

instance Bounded Temp where
  minBound = Temp (-273)
  maxBound = Temp 1000

main :: IO ()
main = do
  print (minBound :: Color, maxBound :: Color)
  print ([minBound .. maxBound] :: [Color])
  print (minBound :: Bool, maxBound :: Bool, minBound :: ())
  print (maxBound :: Pair)
  print ((minBound, maxBound) :: (Bool, Color))
  print (maxBound > (2 ^ 29 :: Int), minBound < (negate (2 ^ 29) :: Int))
  print (fromEnum (maxBound :: Char) >= 255)
  print (minBound :: Temp, maxBound :: Temp)
