import Control.Monad
import qualified Data.Map as M

-- a pattern that can fail: a filter in the list monad, Nothing in Maybe
justs :: [Maybe Int] -> [Int]
justs ms = do
  Just x <- ms
  return (x * 10)

firstOf :: [(String, Int)] -> Maybe Int
firstOf kvs = do
  (k, v) : _ <- Just kvs
  let w = v + 1
  return (w * 2)

-- one function, used in IO, Maybe and the list monad
double :: Monad m => m a -> m (a, a)
double m = do
  a <- m
  b <- m
  return (a, b)

steps :: Int -> Either String Int
steps n = foldM step n [1 .. 5]
  where step acc i
          | acc > 100 = Left ("too big at " ++ show i)
          | otherwise = Right (acc * 3)

search :: M.Map String Int -> String -> String -> Maybe Int
search m a b = (+) <$> M.lookup a m <*> M.lookup b m

main :: IO ()
main = do
  print (justs [Just 1, Nothing, Just 3], firstOf [("a", 4)], firstOf [])
  p <- double (return 'x')
  print p
  print (double (Just 3 :: Maybe Int), double "ab")
  print (steps 1, steps 10)
  let m = M.fromList [("a", 1), ("b", 2)]
  print (search m "a" "b", search m "a" "z", fmap (* 10) m)
  n <- length <$> return "hello"
  print n
  xs <- forM [1, 2, 3 :: Int] (\i -> return (i * i))
  print xs
  replicateM_ 2 (putStrLn "hi")
  mapM_ print =<< return [7, 8 :: Int]
  r <- fmap (+ 1) (return (41 :: Int))
  print r
  print (mapM (\x -> if x > 0 then Just x else Nothing) [1, 2, 3 :: Int], sequence_ [Just 1, Just (2 :: Int)])
  print (when True (Left "stop") :: Either String (), unless True (Left "x") :: Either String ())
  print (do { x <- [1, 2, 3 :: Int]; guardL (odd x); return x })
  print (concat <$> mapM (\c -> [[c], [c, c]]) "ab", zipWith3 (,,) "ab" [1, 2 :: Int] [True, False])
  print ([(+ 1), (* 2)] <*> [10, 20 :: Int], pure 5 :: [Int], Just 1 *> Just (2 :: Int), Just (1 :: Int) <* Just 'x')
  where guardL b = if b then [()] else []
