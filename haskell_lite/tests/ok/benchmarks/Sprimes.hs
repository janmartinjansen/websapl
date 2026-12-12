module Sprimes where
-- The same as benchmarks/sprimes.cfp: primes in Peano numbers.
data Nat = Zero | Suc !Nat

add :: Nat -> Nat -> Nat
add Zero m = m
add (Suc n) m = Suc (add n m)

tonum :: Nat -> Int
tonum Zero = 0
tonum (Suc n) = tonum n + 1

one, two, four, eight, five, ten, twenty, forty, eighty, h60, h200, h280 :: Nat
one = Suc Zero
two = add one one
four = add two two
eight = add four four
five = Suc (Suc (Suc (Suc (Suc Zero))))
ten = add five five
twenty = add ten ten
forty = add twenty twenty
eighty = add forty forty
h60 = add eighty eighty
h200 = add h60 forty
h280 = add h200 eighty

sub :: Nat -> Nat -> Nat
sub m Zero = m
sub Zero (Suc _) = Zero
sub (Suc m) (Suc n) = sub m n

gt :: Nat -> Nat -> Bool
gt Zero _ = False
gt (Suc _) Zero = True
gt (Suc n) (Suc k) = gt n k

neq :: Nat -> Nat -> Bool
neq Zero Zero = False
neq Zero (Suc _) = True
neq (Suc _) Zero = True
neq (Suc k) (Suc m) = neq k m

el :: Nat -> [Nat] -> Nat
el Zero (a : _) = a
el (Suc n) (_ : as) = el n as
el _ [] = Zero

modN :: Nat -> Nat -> Nat
modN n m = if gt m n then n else modN (sub n m) m

notmodzero :: Nat -> Nat -> Bool
notmodzero x y = neq (modN y x) Zero

from :: Nat -> [Nat]
from n = n : from (Suc n)

primes :: [Nat]
primes = sieve (from two)

sieve :: [Nat] -> [Nat]
sieve (x : xs) = x : sieve (filter (notmodzero x) xs)
sieve [] = []

main :: IO ()
main = print (tonum (el h280 primes))
