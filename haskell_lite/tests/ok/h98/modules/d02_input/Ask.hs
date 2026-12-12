module Ask (askNumbers) where

askNumbers :: IO [Integer]
askNumbers = do
  n <- readLn
  mapM (const readLn) [1 .. n]
