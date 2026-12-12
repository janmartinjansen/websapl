-- Haskell 98 section D: input read in an imported module, and an own type
-- with the name of a Prelude type (Event) and an own Map in a module.
import Ask (askNumbers)
import qualified Events as E

main :: IO ()
main = do
  ns <- askNumbers
  print (sum ns, E.describe (E.Click 3), E.size (E.insert 1 (E.insert 2 E.empty)))
