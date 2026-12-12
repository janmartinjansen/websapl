-- deriving Show and instance Show
data T = T deriving Show
instance Show T where
  show _ = "t"
main = print T
