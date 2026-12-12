module Eval where
-- The same as benchmarks/eval.cfp: an interpreter for combinator-like
-- terms (start = getNum (smain 100), the 100th prime). Where the Sapl
-- version gives an error as a value (111, nomatch), this has error; those
-- places are not reached.
data Expr = App Expr Expr | Func !Int | Var !Int | Num !Int
          | Oper (Int -> Int -> Int) | Relop (Int -> Int -> Bool) | Boolean !Bool | Error

data Fn = Fn !Int !Expr

elf :: Int -> [Fn] -> Fn
elf n (f : fs) = if n == 0 then f else elf (n - 1) fs
elf _ [] = error "elf"

el :: Int -> [Expr] -> Expr
el n (x : xs) = if n == 0 then x else el (n - 1) xs
el _ [] = error "el"

subst :: Expr -> [Expr] -> Expr
subst (App l r) es = App (subst l es) (subst r es)
subst (Var n) es = el n es
subst x _ = x

arity :: Fn -> Int
arity (Fn a _) = a
body :: Fn -> Expr
body (Fn _ b) = b

evol :: Expr -> [Expr] -> [Fn] -> Expr
evol (App f r) es fs = evol f (evol r [] fs : es) fs
evol (Func f) es fs = if length es >= arity (elf f fs)
                        then evol (subst (body (elf f fs)) es) (drop (arity (elf f fs)) es) fs
                        else rebuild (Func f) es
evol (Var n) es _ = el n es
evol (Num n) _ _ = Num n
evol (Oper f) es _ = apply f (el 0 es) (el 1 es)
evol (Relop f) es fs = evol (apprel f (el 0 es) (el 1 es)) (drop 2 es) fs
evol p0@(Boolean b) es fs = if length es >= 2 then evol (dobool b (el 0 es) (el 1 es)) (drop 2 es) fs else p0
evol Error _ _ = error "evol"

rebuild :: Expr -> [Expr] -> Expr
rebuild e [] = e
rebuild e (x : xs) = rebuild (App e x) xs

apply :: (Int -> Int -> Int) -> Expr -> Expr -> Expr
apply op (Num n) (Num m) = Num (op n m)
apply _ _ _ = error "apply"

apprel :: (Int -> Int -> Bool) -> Expr -> Expr -> Expr
apprel op (Num n) (Num m) = Boolean (op n m)
apprel _ _ _ = error "apprel"

dobool :: Bool -> Expr -> Expr -> Expr
dobool b f s = if b then f else s

getNum :: Expr -> Int
getNum (Num n) = n
getNum (Boolean b) = if b then 1 else 0
getNum _ = error "getNum"

add, mult, sub, md :: Int -> Int -> Int
add a b = a + b
mult a b = a * b
sub a b = a - b
md a b = a `rem` b
eq :: Int -> Int -> Bool
eq a b = a == b

funcs :: [Fn]
funcs =
  [ Fn 2 Error, Fn 1 Error, Fn 1 Error, Fn 1 Error, Fn 1 Error              -- neq typeof nrargs nrapps stacksize
  , Fn 1 (Var 0)                                                             -- 5 Error
  , Fn 1 (App (App (Oper add) (Var 0)) (Num 1))                              -- 6 suc
  , Fn 1 (App (App (App (App (Relop eq) (Var 0)) (Num 0)) (Num 1)) (App (App (Oper mult) (Var 0)) (App (Func 7) (App (App (Oper sub) (Var 0)) (Num 1)))))  -- 7 fac
  , Fn 2 (Var 0)                                                             -- 8 Empty
  , Fn 4 (App (App (Var 3) (Var 0)) (Var 1))                                 -- 9 Cons
  , Fn 1 (App (App (Func 9) (Var 0)) (App (Func 10) (App (Func 6) (Var 0))))  -- 10 from
  , Fn 2 (App (App (Var 1) (Func 8)) (App (Func 20) (Var 0)))                -- 11 take
  , Fn 2 (App (App (Var 1) (Func 8)) (App (Func 21) (Var 0)))                -- 12 drp
  , Fn 2 (App (App (Var 1) (Func 8)) (App (Func 22) (Var 0)))                -- 13 filter
  , Fn 2 (App (App (Var 1) (Func 5)) (App (Func 23) (Var 0)))                -- 14 el
  , Fn 1 (App (App (Var 0) (Num 0)) (Func 24))                               -- 15 count
  , Fn 2 (App (App (Var 0) (Boolean False)) (App (Func 25) (Var 1)))         -- 16 member
  , Fn 2 (App (App (App (App (Relop eq) (App (App (Oper md) (Var 1)) (Var 0))) (Num 0)) (Boolean False)) (Boolean True))  -- 17 notmodzero
  , Fn 0 (App (Func 19) (App (Func 10) (Num 2)))                             -- 18 primes
  , Fn 1 (App (App (Var 0) (Func 5)) (Func 26))                              -- 19 sieve
  , Fn 3 (App (App (App (App (Relop eq) (Var 0)) (Num 0)) (Func 8)) (App (App (Func 9) (Var 1)) (App (App (Func 11) (App (App (Oper sub) (Var 0)) (Num 1))) (Var 2))))  -- 20 take0
  , Fn 3 (App (App (App (App (Relop eq) (Var 0)) (Num 0)) (App (App (Func 9) (Var 1)) (Var 2))) (App (App (Func 12) (App (App (Oper sub) (Var 0)) (Num 1))) (Var 2)))  -- 21 drp0
  , Fn 3 (App (App (App (Var 0) (Var 1)) (App (App (Func 9) (Var 1)) (App (App (Func 13) (Var 0)) (Var 2)))) (App (App (Func 13) (Var 0)) (Var 2)))  -- 22 filter0
  , Fn 3 (App (App (App (App (Relop eq) (Var 0)) (Num 0)) (Var 1)) (App (App (Func 14) (App (App (Oper sub) (Var 0)) (Num 1))) (Var 2)))  -- 23 el0
  , Fn 2 (App (Func 6) (App (Func 15) (Var 1)))                              -- 24 count0
  , Fn 3 (App (App (App (App (Relop eq) (Var 1)) (Var 0)) (Boolean True)) (App (App (Func 16) (Var 2)) (Var 0)))  -- 25 member0
  , Fn 2 (App (App (Func 9) (Var 0)) (App (Func 19) (App (App (Func 13) (App (Func 17) (Var 0))) (Var 1))))  -- 26 sieve0
  ]

smain :: Int -> Expr
smain a = evol (App (App (Func 14) (Num a)) (Func 18)) [] funcs

main :: IO ()
main = print (getNum (smain 100))
