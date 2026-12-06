-- System.Random (Haskell 98 report ch. 17, module Random), for Haskell lite.
-- StdGen is L'Ecuyer's generator, as in GHC's random package up to version
-- 1.1 (newer versions use another generator); the numbers need not match
-- GHC's, also because Int has 62 bits here. The global generator is seeded
-- from the clock on first use.
-- Instances of Random: Int, Integer, Char, Bool and Double (Float is
-- Double in Haskell lite).
module System.Random (RandomGen(..), StdGen, mkStdGen, Random(..),
                      getStdRandom, getStdGen, setStdGen, newStdGen) where

class RandomGen g where
  next :: g -> (Int, g)
  split :: g -> (g, g)
  genRange :: g -> (Int, Int)
  genRange g = (minBound, maxBound)

data StdGen = StdGen Int Int

instance RandomGen StdGen where
  next = stdNext
  split = stdSplit
  genRange _ = (1, 2147483562)

instance Show StdGen where
  showsPrec p (StdGen s1 s2) = showsPrec p s1 . showChar ' ' . showsPrec p s2

instance Read StdGen where
  readsPrec p r = [(StdGen s1 s2, r2) | (s1, r1) <- readsPrec p r, (s2, r2) <- readsPrec p r1]

mkStdGen :: Int -> StdGen
mkStdGen s
  | s < 0 = mkStdGen (negate s)
  | otherwise = let (q, s1) = s `divMod` 2147483562
                    s2 = q `mod` 2147483398
                in StdGen (s1 + 1) (s2 + 1)

stdNext :: StdGen -> (Int, StdGen)
stdNext (StdGen s1 s2) = (z', StdGen s1'' s2'')
  where z' = if z < 1 then z + 2147483562 else z
        z = s1'' - s2''
        k = s1 `quot` 53668
        s1' = 40014 * (s1 - k * 53668) - k * 12211
        s1'' = if s1' < 0 then s1' + 2147483563 else s1'
        k' = s2 `quot` 52774
        s2' = 40692 * (s2 - k' * 52774) - k' * 3791
        s2'' = if s2' < 0 then s2' + 2147483399 else s2'

stdSplit :: StdGen -> (StdGen, StdGen)
stdSplit std@(StdGen s1 s2) = (StdGen newS1 t2, StdGen t1 newS2)
  where newS1 = if s1 == 2147483562 then 1 else s1 + 1
        newS2 = if s2 == 1 then 2147483398 else s2 - 1
        StdGen t1 t2 = snd (stdNext std)

class Random a where
  randomR :: RandomGen g => (a, a) -> g -> (a, g)
  random :: RandomGen g => g -> (a, g)
  randomRs :: RandomGen g => (a, a) -> g -> [a]
  randomRs ival g = let (x, g') = randomR ival g in x : randomRs ival g'
  randoms :: RandomGen g => g -> [a]
  randoms g = let (x, g') = random g in x : randoms g'
  randomRIO :: (a, a) -> IO a
  randomRIO range = getStdRandom (randomR range)
  randomIO :: IO a
  randomIO = getStdRandom random

instance Random Int where
  randomR (a, b) g = let (x, g') = randomIvalInteger (toInteger a, toInteger b) g in (fromInteger x, g')
  random g = randomR (minBound, maxBound) g

instance Random Integer where
  randomR ival g = randomIvalInteger ival g
  random g = randomR (toInteger (minBound :: Int), toInteger (maxBound :: Int)) g

instance Random Char where
  randomR (a, b) g = let (x, g') = randomIvalInteger (toInteger (fromEnum a), toInteger (fromEnum b)) g
                     in (toEnum (fromInteger x), g')
  random g = randomR (minBound, maxBound) g

instance Random Bool where
  randomR (a, b) g = let (x, g') = randomIvalInteger (toInteger (fromEnum a), toInteger (fromEnum b)) g
                     in (x == 1, g')
  random g = randomR (minBound, maxBound) g

instance Random Double where
  randomR (l, h) g = if l == h then (l, g) else randomIvalDouble (l, h) g
  random g = randomR (0, 1) g

-- as GHC's random 1.1: enough calls of next for 1000 times the range
randomIvalInteger :: RandomGen g => (Integer, Integer) -> g -> (Integer, g)
randomIvalInteger (l, h) rng
  | l > h = randomIvalInteger (h, l) rng
  | otherwise = let (v, rng') = f 1 0 rng in (l + v `mod` k, rng')
  where
    (genlo, genhi) = genRange rng
    b = toInteger genhi - toInteger genlo + 1
    k = h - l + 1
    magtgt = k * 1000
    f mag v g
      | mag >= magtgt = (v, g)
      | otherwise = let (x, g') = next g
                        v' = v * b + (toInteger x - toInteger genlo)
                    in v' `seq` f (mag * b) v' g'

randomIvalDouble :: RandomGen g => (Double, Double) -> g -> (Double, g)
randomIvalDouble (l, h) rng
  | l > h = randomIvalDouble (h, l) rng
  | otherwise =
      -- no literal above 32 bits (a notebook links words of 4 bytes): -2^31 and 2^31
      let (x, rng') = randomIvalInteger (negate 2147483647 - 1, 2147483647) rng
          scaled = (0.5 * l + 0.5 * h) + ((0.5 * h - 0.5 * l) / (2147483647.0 + 1.0)) * fromInteger x
      in (scaled, rng')

-- == The global generator (slot 0 of the Prelude's global slots) ==

getStdGen :: IO StdGen
getStdGen = do
  mg <- globalGet_ 0 Nothing
  case mg of
    Just g -> return g
    Nothing -> do
      t <- sysClock_ 0
      c <- sysClock_ 1
      let g = mkStdGen (fromInteger ((toInteger t * 12345 + toInteger c) `mod` 2147483647))
      setStdGen g
      return g

setStdGen :: StdGen -> IO ()
setStdGen g = globalSet_ 0 (Just g)

newStdGen :: IO StdGen
newStdGen = do
  g <- getStdGen
  let (a, b) = split g
  setStdGen a
  return b

getStdRandom :: (StdGen -> (a, StdGen)) -> IO a
getStdRandom f = do
  g <- getStdGen
  let (x, g') = f g
  setStdGen g'
  return x
