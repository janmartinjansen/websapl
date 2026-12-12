-- Haskell 98 section E: Numeric (report ch. 14): showing in other bases,
-- the float formats (GHC's, on the shortest digits), reading.
import Numeric
import Data.Char (intToDigit, digitToInt, isHexDigit, isOctDigit)

main :: IO ()
main = do
  putStrLn (showHex (255 :: Int) "" ++ " " ++ showOct (64 :: Integer) "" ++ " " ++ showIntAtBase 2 intToDigit (10 :: Int) "")
  putStrLn (showFFloat (Just 2) (3.14159 :: Double) "" ++ " " ++ showFFloat Nothing (0.001 :: Double) "" ++ " " ++ showFFloat (Just 0) (2.5 :: Double) "")
  putStrLn (showEFloat (Just 3) (12345.678 :: Double) "" ++ " " ++ showEFloat Nothing (0.25 :: Double) "" ++ " " ++ showGFloat (Just 2) (123.456 :: Double) "")
  putStrLn (showFFloat (Just 1) (0.35 :: Double) "" ++ " " ++ showFFloat (Just 3) (-2.0005 :: Double) "" ++ " " ++ showGFloat Nothing (1.0e-3 :: Double) "")
  print (fst (head (readHex "ff rest")) :: Int, fst (head (readOct "777")) :: Integer, readDec "12ab" :: [(Int, String)])
  print (readSigned readDec "-42 x" :: [(Integer, String)], readFloat "2.5e2z" :: [(Double, String)])
  print (floatToDigits 10 (0.15625 :: Double), lexDigits "123abc", showSigned showInt 7 (-5 :: Int) "")
  print (map intToDigit [0, 9, 10, 15], map digitToInt "09afAF", isHexDigit 'g', isOctDigit '8')
