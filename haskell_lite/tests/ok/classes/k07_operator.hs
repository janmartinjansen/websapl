(<+>) :: Num a => a -> a -> a
x <+> y = x + y * 2


data V = V Int Int deriving Show

main :: IO ()
main = do
  print (1 <+> 2 :: Int, 1.5 <+> 2.0 :: Double, foldr (<+>) 0 [1, 2, 3 :: Int])
