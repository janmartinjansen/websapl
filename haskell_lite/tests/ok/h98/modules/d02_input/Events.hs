module Events where

data Event = Click Int | Key Char deriving Show

describe :: Event -> String
describe (Click n) = "click " ++ show n
describe (Key c) = "key " ++ [c]

-- A set of Ints as a sorted list, with Data.Map-like names.
newtype Map = Map [Int]

empty :: Map
empty = Map []

insert :: Int -> Map -> Map
insert x (Map xs) = Map (filter (< x) xs ++ [x] ++ filter (> x) xs)

size :: Map -> Int
size (Map xs) = length xs
