-- show on Double in data, records and lists
data Measurement = Measurement { name :: String, value :: Double } deriving (Show, Eq, Ord)

main :: IO ()
main = do
  print [Measurement "a" 1.5, Measurement "b" (-0.25), Measurement "c" 1234567.0, Measurement "d" 12345678.0]
  print (Just (-2.5), [0.1, 0.01, 1.0e-3, 100.0, 1.0e7, 123.456], (1.0e-4, 5.0e-324 > 0))
  print (maximum [Measurement "x" 2.0, Measurement "x" 3.0], Measurement "p" 1 == Measurement "p" 1.0)
