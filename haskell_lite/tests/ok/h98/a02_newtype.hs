-- Haskell 98: newtype (report 4.2.3): like data with one field, but
-- matching on the constructor forces nothing.
newtype Age = Age Int deriving (Show, Eq, Ord)

newtype Wrap a = Wrap { unwrap :: a } deriving Show

older :: Age -> Age -> Bool
older (Age a) (Age b) = a > b

lazy :: Age -> Int
lazy (Age _) = 1

main :: IO ()
main = do
  print (Age 3, older (Age 5) (Age 2), maximum [Age 1, Age 7, Age 3])
  print (unwrap (Wrap "x"), Wrap [1, 2 :: Int])
  print (lazy undefined)
  print (case undefined of Age _ -> "lazy")
