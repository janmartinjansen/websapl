// vm/instr/frame.c: local variables, call and return
// Bodies of the dispatch loop (docs/2026-10-11_vm_uit_leesbare_bronnen_plan.md, §2.4):
// each instruction starts with `//@ <c-label>` (or `//@ aux <Enum> ...`); the label
// itself, the case and the frame of _aux are made by vm/generate.cfp (vm/gen/dispatch_*.inc).

//@ load
     top = *(++sp) = *(hv-pc[1]) ;
     pc += 2;
     next;

//@ loadadd
     // Float test as in iadd (5 October 2026): until then this added SL(c)
     // to the bit pattern of a float (`x + 1` with x = 2.5 gave 2.5).
     {
     long long v = (hv-pc[1])->n;
     top.n = (++sp)->n = __builtin_expect(v & 2, 0) ? fltAddLit(v, pc[2]) : v + SL(pc[2]);
     }
     pc += 3;
     next;

//@ store
     (hv-pc[1])->n = sp->n;
     top.n = (--sp)->n;
     pc += 2;
     next;

//@ call
     VM_COUNT_CALL
     VM_STACK_CHECK
     (++csp)->n = (uintptr_t)(pc + 2);
     (++csp)->p = hv;
     hv   = mark    = sp;
     pc = (CodeWord*)pc[1];
     next;

//@ ireturn
     sp     = hv - pc[1] + 1;
     *sp    = top;
     hv     = mark = (csp--)->p;
     pc     = (CodeWord*)((csp--)->n);
     next;

//@ ireturn_const
     sp     = hv - pc[1] + 1;
     top.n   = sp->n = SL(pc[2]);
     hv     = mark = (csp--)->p;
     pc     = (CodeWord*)((csp--)->n);
     next;
