-- Data.Ix (Haskell 98 report ch. 15, module Ix), for Haskell lite: a library
-- module, read only when a program imports it (usermodules.spp).
module Data.Ix (Ix(range, index, inRange, rangeSize)) where

class Ord a => Ix a where
  range :: (a, a) -> [a]
  index :: (a, a) -> a -> Int
  inRange :: (a, a) -> a -> Bool
  rangeSize :: (a, a) -> Int
  rangeSize (l, h) = if inRange (l, h) h then index (l, h) h + 1 else 0

instance Ix Int where
  range (m, n) = [m .. n]
  index (m, n) i
    | m <= i && i <= n = i - m
    | otherwise = error "Ix.index: index out of range"
  inRange (m, n) i = m <= i && i <= n

instance Ix Integer where
  range (m, n) = [m .. n]
  index (m, n) i
    | m <= i && i <= n = fromInteger (i - m)
    | otherwise = error "Ix.index: index out of range"
  inRange (m, n) i = m <= i && i <= n

instance Ix Char where
  range (m, n) = [m .. n]
  index (m, n) i
    | m <= i && i <= n = fromEnum i - fromEnum m
    | otherwise = error "Ix.index: index out of range"
  inRange (m, n) i = m <= i && i <= n

instance Ix Bool where
  range (m, n) = [m .. n]
  index (m, n) i
    | m <= i && i <= n = fromEnum i - fromEnum m
    | otherwise = error "Ix.index: index out of range"
  inRange (m, n) i = m <= i && i <= n

instance (Ix a, Ix b) => Ix (a, b) where
  range ((l1, l2), (u1, u2)) = [(i1, i2) | i1 <- range (l1, u1), i2 <- range (l2, u2)]
  index ((l1, l2), (u1, u2)) (i1, i2) = index (l1, u1) i1 * rangeSize (l2, u2) + index (l2, u2) i2
  inRange ((l1, l2), (u1, u2)) (i1, i2) = inRange (l1, u1) i1 && inRange (l2, u2) i2

instance (Ix a, Ix b, Ix c) => Ix (a, b, c) where
  range ((l1, l2, l3), (u1, u2, u3)) = [(i1, i2, i3) | i1 <- range (l1, u1), i2 <- range (l2, u2), i3 <- range (l3, u3)]
  index ((l1, l2, l3), (u1, u2, u3)) (i1, i2, i3) = (index (l1, u1) i1 * rangeSize (l2, u2) + index (l2, u2) i2) * rangeSize (l3, u3) + index (l3, u3) i3
  inRange ((l1, l2, l3), (u1, u2, u3)) (i1, i2, i3) = inRange (l1, u1) i1 && inRange (l2, u2) i2 && inRange (l3, u3) i3
