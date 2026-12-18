-- Haskell 98 section E: the module Random (a library module, 2 December
-- 2026). GHC's random package is not installed here and its numbers differ
-- since version 1.2, so the expected output is e05_random.expected: what
-- this StdGen (L'Ecuyer, as GHC's random up to 1.1) gives.
import Random

data Coin = Heads | Tails deriving (Show, Eq, Enum, Bounded)

instance Random Coin where
  randomR (a, b) g = let (x, g') = randomR (fromEnum a, fromEnum b) g in (toEnum x, g')
  random g = randomR (minBound, maxBound) g

-- a generator of one's own
newtype Counter = Counter Int

instance RandomGen Counter where
  next (Counter n) = (n, Counter (n + 1))
  split (Counter n) = (Counter (2 * n), Counter (2 * n + 1))
  genRange _ = (0, 9)

dice :: RandomGen g => g -> [Int]
dice g = take 10 (randomRs (1, 6) g)

main :: IO ()
main = do
  let g = mkStdGen 42
  print g
  print (dice g)
  print (take 6 (randomRs ('a', 'z') g), take 6 (randomRs (False, True) g))
  print (take 3 (randoms g :: [Double]), fst (randomR (2.5, 3.5 :: Double) g))
  print (fst (randomR (100 :: Integer, 10 ^ 30) g))
  print (take 6 (randoms (mkStdGen 7) :: [Coin]))
  print (dice (Counter 3))
  print (read "17 4" :: StdGen, mkStdGen (-5), mkStdGen (3 * 1000000000))
  let (g1, g2) = split g
  print (fst (next g1), fst (next g2), genRange g)
  r <- randomRIO (1 :: Int, 10)
  x <- getStdRandom (randomR (1 :: Int, 10))
  ns <- newStdGen
  print (r >= 1 && r <= 10, x >= 1 && x <= 10, all (\d -> d >= 1 && d <= 6) (dice ns))
  setStdGen (mkStdGen 7)
  a <- randomRIO (1 :: Int, 1000)
  b <- randomIO :: IO Int
  setStdGen (mkStdGen 7)
  a' <- randomRIO (1 :: Int, 1000)
  b' <- randomIO :: IO Int
  print (a, a == a', b == b')
