-- an own class with superclass Show; a default method that uses show
class Show a => Pretty a where
  pretty :: a -> String
  pretty x = "<" ++ show x ++ ">"
instance Pretty Int
instance Pretty Bool where
  pretty b = if b then "yes" else "no"
both :: Pretty a => a -> String
both x = show x ++ pretty x
main = putStrLn (both (3 :: Int) ++ " " ++ both True)
