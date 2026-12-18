module Counter (Counter, start, step, count) where

newtype Counter = Counter Int

start :: Counter
start = Counter 0

step :: Counter -> Counter
step (Counter n) = Counter (n + 1)

count :: Counter -> Int
count (Counter n) = n
