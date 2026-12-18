-- an overloaded function at three types
display x = "<" ++ show x ++ ">"
main = putStrLn (display 1 ++ display 'c' ++ display [True])
