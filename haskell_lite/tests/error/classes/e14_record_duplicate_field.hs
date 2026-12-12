data Point = Point { px :: Int, py :: Int } deriving Show

main :: IO ()
main = print (Point { px = 1, px = 2, py = 3 })
