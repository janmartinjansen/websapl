// vm/instr/arith.c: arithmetic
// Bodies of the dispatch loop (docs/2026-10-11_vm_uit_leesbare_bronnen_plan.md, §2.4):
// each instruction starts with `//@ <c-label>` (or `//@ aux <Enum> ...`); the label
// itself, the case and the frame of _aux are made by vm/generate.cfp (vm/gen/dispatch_*.inc).

//@ iadd
   // Arithmetic (5 October 2026): the fast path loads both operands once
   // and tests only bit 1 (float or char); everything else goes to
   // arithSlow outside the dispatch loop (measured, see plan §2.7).
   {
     pc++;
     long long b = top.n, a = (--sp)->n;
     top.n = sp->n = __builtin_expect((a | b) & 2, 0) ? arithSlow('+', a, b) : a + b;
     }
     next;

//@ isub
   {
     pc++;
     long long b = top.n, a = (--sp)->n;
     top.n = sp->n = __builtin_expect((a | b) & 2, 0) ? arithSlow('-', a, b) : a - b;
     }
     next;

//@ imult
   {
     pc++;
     long long b = top.n, a = (--sp)->n;
     top.n = sp->n = __builtin_expect((a | b) & 2, 0) ? arithSlow('*', a, b) : a * SR(b);
     }
     next;

//@ idiv
   {
     pc++;
     long long b = top.n, a = (--sp)->n;
     top.n = sp->n = __builtin_expect((a | b) & 2, 0) ? arithSlow('/', a, b) : SL(a / b);
     }
     next;

//@ imod
   {
     pc++;
     long long b = top.n, a = (--sp)->n;
     top.n = sp->n = __builtin_expect((a | b) & 2, 0) ? arithSlow('%', a, b) : a % b;
     }
     next;
