-- Haskell 98: input in IO (report 7.1): getLine, getChar, readLn, isEOF and
-- getContents/interact on the rest. The input is a07_input.in.
import System.IO (isEOF)

loop :: Int -> IO Int
loop acc = do
  eof <- isEOF
  if eof then return acc else do
    l <- getLine
    if l == "stop" then return acc else loop (acc + length (words l))

main :: IO ()
main = do
  name <- getLine
  putStrLn ("hello, " ++ name)
  n <- readLn :: IO Int
  print (n * 2)
  c <- getChar
  print c
  rest <- getLine
  putStrLn ("rest of the line: " ++ rest)
  w <- loop 0
  print w
  s <- getContents
  putStr (map succ s)
