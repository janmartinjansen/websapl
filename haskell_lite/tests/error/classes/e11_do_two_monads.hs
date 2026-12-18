f :: Maybe Int
f = do
  x <- Just 1
  y <- [2, 3]
  return (x + y)

main :: IO ()
main = print f
