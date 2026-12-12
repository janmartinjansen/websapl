data Box a = Box a

instance Functor Box where
  fmap f (Box x) = Box (f x)

instance Monad Box where
  Box x >>= k = k x

main :: IO ()
main = print 1
