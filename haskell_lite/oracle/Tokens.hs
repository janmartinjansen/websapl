-- Oracle for the lexer of the Haskell lite front end: MicroHs' own lexer
-- (MicroHs.Lex.lex) on a file, one token per line:
--   line column kind text
-- Kinds: id (also qualified, M.x), spec (one of ()[]{},`;),
-- int, rat, str, chr, brace ({n}), indent (<n>), end, error.
--   bash haskell_lite/oracle/tokens.sh X.hs
module Tokens(main) where
import qualified MicroHs.Lex as L
import MicroHs.Lex(Token(..), showToken)
import MicroHs.Ident
import System.Environment

main :: IO ()
main = do
  [f] <- getArgs
  s <- readFile f
  mapM_ (putStrLn . render) (L.lex (SLoc f 1 1) s)

pos :: SLoc -> String
pos (SLoc _ l c) = show l ++ " " ++ show c

render :: Token -> String
render t = case t of
  TIdent l q n -> pos l ++ " id " ++ concatMap (++ ".") q ++ n
  TString l s -> pos l ++ " str " ++ show s
  TChar l c -> pos l ++ " chr " ++ show c
  TInt l i -> pos l ++ " int " ++ show i
  TRat l r -> pos l ++ " rat " ++ show r
  TSpec l c -> pos l ++ " spec " ++ [c]
  TBrace l -> pos l ++ " brace"
  TIndent l -> pos l ++ " indent"
  TEnd l -> pos l ++ " end"
  TError l m -> pos l ++ " error " ++ m
  _ -> "? " ++ showToken t
