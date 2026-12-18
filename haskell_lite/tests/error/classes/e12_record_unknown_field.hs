data Point = Point { px :: Int, py :: Int } deriving Show

main :: IO ()
main = print (Point { px = 1, pz = 2 })
