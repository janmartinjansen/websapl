-- Derived Read for records and constructor operators (1 December 2026).
module Main where

data P = P { px :: Int, py :: Double } deriving (Show, Read, Eq)

infixl 6 :+:
infixr 5 :*:
data E = Lit Int | E :+: E | E :*: E deriving (Show, Read, Eq)

data Q = Q { name :: String, pts :: [P], next :: Maybe Q } deriving (Show, Read)

main :: IO ()
main = do
  let p = P { px = 3, py = -1.5 }
  print p
  print (read (show p) :: P)
  print (read "P {px = 4, py = 2.0}" :: P)
  print (read " ( P { px = 5 , py = 0.5 } ) " :: P)
  print (reads "P {py = 1.0, px = 2}" :: [(P, String)])
  let e = Lit 1 :+: Lit 2 :*: Lit 3 :+: Lit 4
  print e
  print (read (show e) :: E)
  print (read (show e) == e)
  print (read "(Lit 1 :+: Lit 2) :*: Lit 3" :: E)
  let q = Q "a" [p, P 0 0.0] (Just (Q "b" [] Nothing))
  print q
  print (show (read (show q) :: Q) == show q)
