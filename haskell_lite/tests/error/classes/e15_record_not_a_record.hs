data Colour = Red Int | Green deriving Show

main :: IO ()
main = print (Red { colour = 1 })
