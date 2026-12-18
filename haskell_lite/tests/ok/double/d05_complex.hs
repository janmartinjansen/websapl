-- Haskell 98 section E: Data.Complex (report ch. 13). Double is the VM's
-- 32-bit float; the oracle runs with Float.
import Data.Complex

main :: IO ()
main = do
  let z = 3.0 :+ 4.0 :: Complex Double
      w = 1.0 :+ (-2.0) :: Complex Double
  print (z + w, z * w, z / w, negate z)
  print (magnitude z, realPart (conjugate z), imagPart (conjugate z), abs z)
  print (sqrt z, exp (0 :+ pi) + 1, log z)
  print (mkPolar 2.0 0.0 :: Complex Double, cis 0.0 :: Complex Double, z == z, z == w)
  print (sum [z, w, 1], z ^ 3, fromIntegral (2 :: Int) * z)
  print (sin (0.5 :+ 0.0) :: Complex Double, cosh z, atan (0.5 :+ 0.5 :: Complex Double))
