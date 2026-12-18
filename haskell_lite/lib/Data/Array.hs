-- Data.Array (Haskell 98 report ch. 16, module Array), for Haskell lite: an
-- immutable array with lazy elements on the Prelude's Vec_ (a VM array).
-- (//) and accum copy the array, as in the report; accumArray is strict in
-- each accumulated value, as GHC's.
module Data.Array (module Data.Ix, Array, array, listArray, accumArray, (!), bounds,
                   indices, elems, assocs, (//), accum, ixmap) where

import Data.Ix

infixl 9 !, //

data Array i e = MkArray (i, i) Int (Vec_ e)

array :: Ix i => (i, i) -> [(i, e)] -> Array i e
array b ies = let n = rangeSize b in MkArray b n (vecUpdate_ (vecFromList_ n []) [(index b i, e) | (i, e) <- ies])

listArray :: Ix i => (i, i) -> [e] -> Array i e
listArray b es = MkArray b (rangeSize b) (vecFromList_ (rangeSize b) es)

accumArray :: Ix i => (e -> a -> e) -> e -> (i, i) -> [(i, a)] -> Array i e
accumArray f z b ies = let n = rangeSize b in MkArray b n (vecAccum_ f (vecFromList_ n (replicate n z)) [(index b i, a) | (i, a) <- ies])

(!) :: Ix i => Array i e -> i -> e
MkArray b n v ! i = vecIndex_ v (index b i)

bounds :: Array i e -> (i, i)
bounds (MkArray b n v) = b

indices :: Ix i => Array i e -> [i]
indices a = range (bounds a)

elems :: Array i e -> [e]
elems (MkArray b n v) = vecToList_ v

assocs :: Ix i => Array i e -> [(i, e)]
assocs a = zip (indices a) (elems a)

(//) :: Ix i => Array i e -> [(i, e)] -> Array i e
MkArray b n v // ies = MkArray b n (vecUpdate_ v [(index b i, e) | (i, e) <- ies])

accum :: Ix i => (e -> a -> e) -> Array i e -> [(i, a)] -> Array i e
accum f (MkArray b n v) ies = MkArray b n (vecAccum_ f v [(index b i, a) | (i, a) <- ies])

ixmap :: (Ix i, Ix j) => (i, i) -> (i -> j) -> Array j e -> Array i e
ixmap b f a = array b [(i, a ! f i) | i <- range b]

instance Functor (Array i) where
  fmap f (MkArray b n v) = MkArray b n (vecFromList_ n (map f (vecToList_ v)))

instance (Ix i, Eq e) => Eq (Array i e) where
  a == a' = bounds a == bounds a' && elems a == elems a'

instance (Ix i, Ord e) => Ord (Array i e) where
  compare a a' = compare (assocs a) (assocs a')

instance (Ix i, Show i, Show e) => Show (Array i e) where
  showsPrec p a = showParen (p > 9) (showString "array " . showsPrec 10 (bounds a) . showChar ' ' . showsPrec 10 (assocs a))
