// vm/instr/jump.c: conditional jumps
// Bodies of the dispatch loop (docs/2026-10-11_vm_uit_leesbare_bronnen_plan.md, §2.4):
// each instruction starts with `//@ <c-label>` (or `//@ aux <Enum> ...`); the label
// itself, the case and the frame of _aux are made by vm/generate.cfp (vm/gen/dispatch_*.inc).

//@ ifltlv
   {
     // Float test as in iadd/iflt (5 October 2026): until then this compared
     // the raw bit pattern of a float with SL(constant).
     // The float path has its own exit (24 October 2026): when it came back via
     // the same two jumps as the ordinary path, Clang set up a stack frame in the
     // musttail form for every ifltlv (for the call of
     // fltLtLit), see docs/2026-10-24_jmvm_tegen_de_fysieke_limiet.md §3.
     long long v = (hv - pc[1])->n;
     if (__builtin_expect(v & 2, 0)) {
       pc += fltLtLit(v, pc[2]) ? pc[3] : 4;
       next;
     }
     if (v < SL(pc[2]))  pc += pc[3];
     else pc += 4;
     }
     next;

//@ ifeq
     if (__builtin_expect(top.n & 2, 0) ? (isflt(&top) ? (getflt(&top) == 0.0f) : (getval(&top) == 0)) : (top.n == 0))  {
       pc += pc[1];
     }
     else pc += 2;
     top.n = (--sp)->n;
     next;

//@ ifneq
     if (__builtin_expect(top.n & 2, 0) ? (isflt(&top) ? (getflt(&top) != 0.0f) : (getval(&top) != 0)) : (top.n != 0))  {
       pc += pc[1];
     }
     else pc += 2;
     top.n = (--sp)->n;
     next;

//@ iflt
     if (__builtin_expect(sp->n & 2, 0) ? (isflt(sp) ? (getflt(sp) < 0.0f) : (getval(sp) < 0)) : (sp->n < 0))  {
       pc += pc[1];
     }
     else pc += 2;
     top.n = (--sp)->n;
     next;

//@ ifle
     if (__builtin_expect(sp->n & 2, 0) ? (isflt(sp) ? (getflt(sp) <= 0.0f) : (getval(sp) <= 0)) : (sp->n <= 0))  {
       pc += pc[1];
     }
     else pc += 2;
     top.n = (--sp)->n;
     next;

//@ ifcmp
     if (__builtin_expect((sp->n | (sp-1)->n) & 2, 0)
         ? ((isflt(sp) || isflt(sp-1))
            ? ((isflt(sp) ? getflt(sp) : (float)getval(sp)) == (isflt(sp-1) ? getflt(sp-1) : (float)getval(sp-1)))
            : (getval(sp) == getval(sp-1)))
         : (sp->n == (sp-1)->n))  {
       pc += pc[1];
     }
     else pc += 2;
     sp -= 2;
     top = *sp;
     next;
