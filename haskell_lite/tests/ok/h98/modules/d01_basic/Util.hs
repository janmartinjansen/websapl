module Util (module Counter, (<+>), describe, helper, tally, lookup) where

import Prelude hiding (lookup)
import Counter
import Geometry.Shapes (Shape, HasArea(..))

infixl 5 <+>
(<+>) :: Int -> Int -> Int
a <+> b = a * 10 + b

helper :: Int -> Int
helper x = x + 1

describe :: Shape -> String
describe s = "a shape of area " ++ show (area s)

tally :: String -> [(Char, Int)]
tally s = [(c, length (filter (== c) s)) | c <- "abn"]

-- An own lookup that hides the Prelude's (it returns the default).
lookup :: Int -> [(Int, String)] -> String
lookup k [] = "none"
lookup k ((a, b) : rest) = if a == k then b ++ "!" else lookup k rest
