-- read on Int and Double
main :: IO ()
main = do
  print (read "42" + 1, read " -7 " :: Int, sum (map read (words "1 2 3 4")) :: Int)
  print (read "2.5" * 2 :: Double, read "3" :: Double, read "-1.25e2" :: Double, read "1e-2" :: Double)
  let numbers = map read (lines "10\n20\n30") :: [Int]
  print (numbers, maximum numbers)
