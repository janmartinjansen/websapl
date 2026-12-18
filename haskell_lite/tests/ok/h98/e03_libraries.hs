-- Haskell 98 section E: the names of the List, Maybe, Char, Monad and IO
-- modules that were missing (report ch. 17-21), and catch (catchIOError).
import Data.List
import Data.Maybe
import Data.Char
import Control.Monad
import System.IO
import System.IO.Error (catchIOError)

safeDiv :: Int -> Int -> Maybe Int
safeDiv a b = do { guard (b /= 0); return (a `div` b) }

main :: IO ()
main = do
  hSetBuffering stdout NoBuffering
  print (elemIndices 'a' "banana", findIndices even [1, 2, 4, 5 :: Int], nubBy (\a b -> a `mod` 3 == b `mod` 3) [1 .. 10 :: Int])
  print (unionBy (==) [1, 2, 3] [3, 4, 1 :: Int], intersectBy (==) "hello" "world", [1, 2, 3, 4, 3] \\ [3, 1 :: Int])
  print (mapAccumL (\s x -> (s + x, s * x)) 0 [1 .. 5 :: Int], mapAccumR (\s x -> (s + x, s * x)) 0 [1 .. 5 :: Int])
  print (unfoldr (\n -> if n > 100 then Nothing else Just (n, n * 2)) (1 :: Int), genericLength "abc" :: Integer)
  print (zip4 [1 :: Int, 2] "ab" [True, False] [3.5 :: Double, 4.5], unzip4 [(1 :: Int, 'x', "s", False)])
  print (genericTake (2 :: Integer) "hello", genericReplicate (3 :: Integer) 'z', genericIndex "abc" (1 :: Integer))
  print (listToMaybe [1, 2 :: Int], listToMaybe ([] :: [Int]), maybeToList (Just 'q'), catMaybes [Just 1, Nothing, Just (3 :: Int)])
  print (map isPrint "a\n\t~", filter isPunctuation "Hi, there! (ok)?", isAscii 'z', isControl '\DEL')
  print (safeDiv 7 2, safeDiv 1 0, msum [Nothing, Just 3, Just (4 :: Int)], (mzero :: [Int]), [1, 2] `mplus` [3 :: Int])
  print (liftM2 (+) (Just 3) (Just (4 :: Int)), ap [(+ 1), (* 2)] [10, 20 :: Int], liftM length (Just "abc"))
  print (filterM (const [True, False]) [1, 2 :: Int])
  r <- foldM (\a x -> do { hPutStrLn stdout (show x); return (a + x) }) 0 [1, 2, 3 :: Int]
  print r
  foldM_ (\a x -> print (a * x) >> return (a + x)) 1 [5, 6 :: Int]
  (us, vs) <- mapAndUnzipM (\x -> return (x, x * x)) [1, 2, 3 :: Int]
  print (us, vs)
  catchIOError (ioError (userError "tree") >> putStrLn "not here") (\e -> putStrLn ("caught: " ++ show e))
  n <- catchIOError (return 5) (\e -> return (0 :: Int))
  print n
  hPutStr stdout "done"
  hFlush stdout
  hPutStrLn stdout ""
