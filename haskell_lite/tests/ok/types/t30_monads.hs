import Control.Monad
pair m n = do
  a <- m
  b <- n
  return (a, b)

ff f = fmap . fmap $ f

safeDiv :: Int -> Int -> Maybe Int
safeDiv _ 0 = Nothing
safeDiv a b = Just (a `div` b)

calc a b c = do
  x <- safeDiv a b
  y <- safeDiv x c
  return (x + y)

paren xs = mapM (\x -> if x > 0 then Right x else Left ("negative: " ++ show x)) xs

doubles xs = do
  x <- xs
  [x, x * 2]

main :: IO ()
main = do
  print (calc 100 5 2, calc 1 0 2)
  print (paren [1, 2, 3 :: Int], paren [1, -2, 3])
  print (doubles [1, 2, 3 :: Int], pair [1, 2 :: Int] "ab", pair (Just 'x') (Just True))
  print (ff (+ 1) [Just 1, Nothing, Just (3 :: Int)])
  r <- pair (return 1) (return 'c')
  print (r :: (Int, Char))
  mapM_ print [1, 2 :: Int]
  when (length "ab" > 1) (putStrLn "long")
