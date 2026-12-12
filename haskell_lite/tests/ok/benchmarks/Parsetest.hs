module Parsetest where
-- The same as benchmarks/parsetest.cfp (start = printlist (parsetest 20)).
-- Code shared by benchmarks/parsetest.cfp and benchmarks/prolog.cfp:
-- parser combinators for Prolog rules, unification and solving.
import Data.Char (ord)

data Term = Con !Int | Var !Int | Fun ![Char] ![Term]
data Rule = Rule !Term ![Term]
data ProTup a b = ProTup !a !b

type Parser a = [Char] -> [(a, [Char])]

pSymbol :: Char -> Parser Char
pSymbol a (x : xs) = if x == a then [(x, xs)] else []
pSymbol _ [] = []

pSatisfy :: (Char -> Bool) -> Parser Char
pSatisfy p (x : xs) = if p x then [(x, xs)] else []
pSatisfy _ [] = []

do1 :: (a -> b) -> (a, [Char]) -> (b, [Char])
do1 f (x, zs) = (f x, zs)

do2 :: Parser a -> (a -> b, [Char]) -> [(b, [Char])]
do2 q (f, ys) = map (do1 f) (q ys)

dt :: [a] -> [a]
dt [] = []
dt (r : _) = [r]

tag :: Int -> Term -> Term
tag _ (Con x) = Con x
tag n (Var x) = Var (n + 10 * x)
tag n (Fun x xs) = Fun x (map (tag n) xs)

tagRule :: Int -> Rule -> Rule
tagRule n (Rule c cs) = Rule (tag n c) (map (tag n) cs)

lookUp :: [ProTup Int Term] -> Term -> Term
lookUp _ t@(Con _) = t
lookUp bs (Var x) = look bs x
lookUp _ t@(Fun _ _) = t

look :: [ProTup Int Term] -> Int -> Term
look [] x = Var x
look (ProTup z t : bs) x = if x == z then lookUp bs t else look bs x

unify :: ProTup Term Term -> Maybe [ProTup Int Term] -> Maybe [ProTup Int Term]
unify (ProTup t u) (Just bs) = uni (lookUp bs t) (lookUp bs u) bs
unify _ Nothing = Nothing

uni :: Term -> Term -> [ProTup Int Term] -> Maybe [ProTup Int Term]
uni (Con x) (Con y) bs = if x /= y then Nothing else Just bs
uni p0@(Con _) (Var y) bs = Just (bind y p0 bs)
uni (Con _) (Fun _ _) _ = Nothing
uni (Var x) p1 bs = Just (bind x p1 bs)
uni (Fun _ _) (Con _) _ = Nothing
uni p0@(Fun _ _) (Var y) bs = Just (bind y p0 bs)
uni (Fun x xs) (Fun y ys) bs = if x == y && length xs == length ys then foldr unify (Just bs) (zipP xs ys) else Nothing

zipP :: [a] -> [b] -> [ProTup a b]
zipP (x : xs) (y : ys) = ProTup x y : zipP xs ys
zipP _ _ = []

solve :: [Rule] -> [Term] -> Maybe [ProTup Int Term] -> Int -> [Maybe [ProTup Int Term]]
solve _ [] e _ = [e]
solve rules (t : ts) e n = concat (map (ff e t rules ts n . tagRule n) rules)

ff :: Maybe [ProTup Int Term] -> Term -> [Rule] -> [Term] -> Int -> Rule -> [Maybe [ProTup Int Term]]
ff e t rules ts n (Rule c cs) = fh rules ts n cs (unify (ProTup t c) e)

fh :: [Rule] -> [Term] -> Int -> [Term] -> Maybe [ProTup Int Term] -> [Maybe [ProTup Int Term]]
fh rules ts n cs newenv = case newenv of
  Just _ -> solve rules (cs ++ ts) newenv (n + 1)
  Nothing -> []

isSingle :: Rule -> Bool
isSingle (Rule (Fun _ fs) cs) = length fs == 1 && length cs == 0
isSingle _ = error "isSingle"

list :: a -> [a] -> [a]
list x xs = x : xs

pFailp :: Parser a
pFailp _ = []

pSucceed :: a -> Parser a
pSucceed r xs = [(r, xs)]

choice :: Parser a -> Parser a -> Parser a
choice p q xs = p xs ++ q xs

pSeq :: Parser (a -> b) -> Parser a -> Parser b
pSeq p q xs = concat (map (do2 q) (p xs))

seqapply :: (a -> b) -> Parser a -> Parser b
seqapply f p = pSeq (pSucceed f) p

option :: Parser a -> a -> Parser a
option p d = choice p (pSucceed d)

konst :: a -> b -> a
konst f _ = f

seqleft :: Parser a -> Parser b -> Parser a
seqleft p q = pSeq (seqapply konst p) q

seqright :: Parser a -> Parser b -> Parser b
seqright p q = pSeq (seqapply (flip konst) p) q

seqapplyleft :: a -> Parser b -> Parser a
seqapplyleft f p = seqapply (konst f) p

pMany :: Parser a -> Parser [a]
pMany p = option (pSeq (seqapply list p) (pMany p)) []

pMany1 :: Parser a -> Parser [a]
pMany1 p = pSeq (seqapply list p) (pMany p)

pPack :: Parser a -> Parser b -> Parser c -> Parser b
pPack p r q = seqleft (seqright p r) q

pListSep :: Parser a -> Parser b -> Parser [a]
pListSep p s = pSeq (seqapply list p) (pMany (seqright s p))

determ :: Parser a -> Parser a
determ p xs = dt (p xs)

greedy :: Parser a -> Parser [a]
greedy p = determ (pMany p)

isDigit' :: Char -> Bool
isDigit' c = c >= '0' && c <= '9'

isAlpha' :: Char -> Bool
isAlpha' c = (c >= 'a' && c <= 'z') || (c >= 'A' && c <= 'Z')

isAlphaNum' :: Char -> Bool
isAlphaNum' c = isAlpha' c || isDigit' c

pDigAsInt :: Parser Int
pDigAsInt = seqapply (\ c -> ord c - ord '0') (pSatisfy isDigit')

pNatural :: Parser Int
pNatural = seqapply (foldl (\ a b -> a * 10 + b) 0) (pMany1 pDigAsInt)

pInteger :: Parser Int
pInteger = pSeq (option (seqapplyleft negate (pSymbol '-')) id) pNatural

pIdentifier :: Parser [Char]
pIdentifier = pSeq (seqapply list (pSatisfy isAlpha')) (greedy (pSatisfy isAlphaNum'))

pParens :: Parser a -> Parser a
pParens p = pPack (pSymbol '(') p (pSymbol ')')

pCon, pVar, pFun, pTerm :: Parser Term
pCon = seqapply Con pInteger
pVar = seqapply Var (seqright (pSymbol 'X') pInteger)
pFun = pSeq (seqapply Fun pIdentifier) (choice (pParens (pListSep pTerm pComma)) (pSucceed []))
pTerm = choice (choice pCon pVar) pFun

pRule :: Parser Rule
pRule = seqleft (pSeq (seqapply Rule pTerm) (option pRightHandSide [])) (pSymbol '.')

pRightHandSide :: Parser [Term]
pRightHandSide = seqright (seqright (pSymbol ':') (pSymbol '-')) (pListSep pTerm pComma)

pComma :: Parser Char
pComma = pSymbol ','

isSpace' :: Char -> Bool
isSpace' x = x == ' ' || x == '\n'

pStart :: Parser a -> [Char] -> a
pStart p xs = fst (head (p (filter (not . isSpace') xs)))

parseTerm :: [Char] -> Term
parseTerm = pStart pTerm

parseRules :: [Char] -> [Rule]
parseRules prog = pStart (pMany pRule) prog

prog, prog10, prog20, prog30, prog100 :: [Char]
prog = concat
  [ "man(jan).", "man(mark).", "vrouw(margriet).", "vrouw(marit).", "ouder(jan,mark).", "ouder(jan,marit)."
  , "ouder(margriet,marit).", "ouder(margriet,mark).", "moeder(X1,X2) :- ouder(X1,X2),vrouw(X1)."
  , "vader(X1,X2) :- ouder(X1,X2),man(X1).", "ouder(joop,jan).", "ouder(nel,jan)."
  , "grootouder(X1,X2) :- ouder(X1,X3),ouder(X3,X2).", "voorouder(X1,X2) :- ouder(X1,X2)."
  , "voorouder(X1,X2) :- ouder(X1,X3),voorouder(X3,X2).", "ouder(siem,nel).", "ouder(cornelia,nel)." ]
prog10 = concat (replicate 10 prog)
prog20 = concat [prog10, prog10]
prog30 = concat [prog10, prog10, prog10]
prog100 = concat (replicate 10 prog10)

emptyEnv :: Maybe [ProTup Int Term]
emptyEnv = Just []

bind :: Int -> Term -> [ProTup Int Term] -> [ProTup Int Term]
bind v t bs = ProTup v t : bs

parsetest :: Int -> [Int]
parsetest n = if n == 0 then [] else length (filter isSingle (parseRules prog100)) : parsetest (n - 1)

main :: IO ()
main = mapM_ print (parsetest 20)
