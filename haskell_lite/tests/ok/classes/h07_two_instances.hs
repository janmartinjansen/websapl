-- an overloaded function that uses a method at two instances
class Measure a where
  measure :: a -> Int
instance Measure Bool where
  measure b = if b then 1 else 0
instance Measure Char where
  measure c = fromEnum c
sum2 :: (Measure a, Measure b) => a -> b -> Int
sum2 x y = measure x + measure y
main = print (sum2 True 'A', sum2 'a' False, map measure "hi")
