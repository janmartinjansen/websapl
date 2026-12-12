-- Fractional literals with many digits or a large exponent (1 December 2026:
-- until then the lexer kept an Int numerator and denominator, and 1.0e30
-- overflowed). Double is the VM's 32-bit float; the oracle runs with Float.
main :: IO ()
main = do
  print (1.0e30 :: Double, 2.5e-20 :: Double, 123456789012345678901234.5 :: Double, 0.000001 :: Double)
  print (truncate (1.0e30 :: Double) :: Integer, round (6.02214076e23 :: Double) :: Integer)
  print (fromIntegral (2 ^ 100 :: Integer) :: Double, fromRational (1 / 3) :: Double)
  print (map (* 1.0e10) [1.5, 2.5 :: Double], -3.0e-8 :: Double)
