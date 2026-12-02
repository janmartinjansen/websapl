-- Data.Complex (Haskell 98 report ch. 13, module Complex), for Haskell lite,
-- after the report's definitions (scaleFloat against overflow).
module Data.Complex (Complex((:+)), realPart, imagPart, conjugate, mkPolar, cis,
                     polar, magnitude, phase) where

infix 6 :+

data Complex a = a :+ a deriving (Eq, Show, Read)

realPart, imagPart :: RealFloat a => Complex a -> a
realPart (x :+ y) = x
imagPart (x :+ y) = y

conjugate :: RealFloat a => Complex a -> Complex a
conjugate (x :+ y) = x :+ negate y

mkPolar :: RealFloat a => a -> a -> Complex a
mkPolar r theta = r * cos theta :+ r * sin theta

cis :: RealFloat a => a -> Complex a
cis theta = cos theta :+ sin theta

polar :: RealFloat a => Complex a -> (a, a)
polar z = (magnitude z, phase z)

magnitude :: RealFloat a => Complex a -> a
magnitude (x :+ y) = scaleFloat k (sqrt (sq (scaleFloat mk x) + sq (scaleFloat mk y)))
  where k = max (exponent x) (exponent y)
        mk = negate k
        sq a = a * a

phase :: RealFloat a => Complex a -> a
phase (x :+ y)
  | x == 0 && y == 0 = 0
  | otherwise = atan2 y x

instance RealFloat a => Num (Complex a) where
  (x :+ y) + (x' :+ y') = (x + x') :+ (y + y')
  (x :+ y) - (x' :+ y') = (x - x') :+ (y - y')
  (x :+ y) * (x' :+ y') = (x * x' - y * y') :+ (x * y' + y * x')
  negate (x :+ y) = negate x :+ negate y
  abs z = magnitude z :+ 0
  signum (x :+ y)
    | x == 0 && y == 0 = 0 :+ 0
    | otherwise = x / r :+ y / r
    where r = magnitude (x :+ y)
  fromInteger n = fromInteger n :+ 0

instance RealFloat a => Fractional (Complex a) where
  (x :+ y) / (x' :+ y') = (x * x'' + y * y'') / d :+ (y * x'' - x * y'') / d
    where x'' = scaleFloat k x'
          y'' = scaleFloat k y'
          k = negate (max (exponent x') (exponent y'))
          d = x' * x'' + y' * y''
  recip z = 1 / z
  fromRational a = fromRational a :+ 0

instance RealFloat a => Floating (Complex a) where
  pi = pi :+ 0
  exp (x :+ y) = let expx = exp x in expx * cos y :+ expx * sin y
  log z = log (magnitude z) :+ phase z
  sqrt (x :+ y)
    | x == 0 && y == 0 = 0 :+ 0
    | otherwise = let u' = sqrt ((magnitude (x :+ y) + abs x) / 2)
                      v' = abs y / (u' * 2)
                      (u, v) = if x < 0 then (v', u') else (u', v')
                  in u :+ (if y < 0 then negate v else v)
  sin (x :+ y) = sin x * cosh y :+ cos x * sinh y
  cos (x :+ y) = cos x * cosh y :+ negate (sin x * sinh y)
  tan (x :+ y) = (sinx * coshy :+ cosx * sinhy) / (cosx * coshy :+ negate (sinx * sinhy))
    where sinx = sin x
          cosx = cos x
          sinhy = sinh y
          coshy = cosh y
  sinh (x :+ y) = cos y * sinh x :+ sin y * cosh x
  cosh (x :+ y) = cos y * cosh x :+ sin y * sinh x
  tanh (x :+ y) = (cosy * sinhx :+ siny * coshx) / (cosy * coshx :+ siny * sinhx)
    where siny = sin y
          cosy = cos y
          sinhx = sinh x
          coshx = cosh x
  asin z = let (x' :+ y') = log (iTimes z + sqrt (1 - z * z)) in y' :+ negate x'
  acos z = let (x'' :+ y'') = log (z + iTimes (sqrt (1 - z * z))) in y'' :+ negate x''
  atan z = let (x' :+ y') = log ((1 + iTimes z) / sqrt (1 + z * z)) in y' :+ negate x'
  asinh z = log (z + sqrt (1 + z * z))
  acosh z = log (z + (z + 1) * sqrt ((z - 1) / (z + 1)))
  atanh z = log ((1 + z) / sqrt (1 - z * z))
  x ** y = exp (log x * y)
  logBase b x = log x / log b

iTimes :: RealFloat a => Complex a -> Complex a
iTimes (x :+ y) = negate y :+ x
