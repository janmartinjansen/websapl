// vm/instr/super.c: superinstructions (1 November 2026)
// Bodies of the dispatch loop (docs/2026-10-11_vm_uit_leesbare_bronnen_plan.md, §2.4):
// each instruction starts with `//@ <c-label>` (or `//@ aux <Enum> ...`); the label
// itself, the case and the frame of _aux are made by vm/generate.cfp (vm/gen/dispatch_*.inc).
//
// No file contains these opcodes: makeCode (vm/makecode.h) puts them at load
// time in the place of the first instruction of a fixed pattern. The
// instructions after it stay, for whoever jumps there and for the
// slow case, which simply continues in the original code. In the table
// they have a c-label with `fu_` and no length (vm/instructions.tab).
// Report: docs/2026-10-31_proef_superinstructies.md.

//@ fu_jmpt_lv
     // `load k; jmpt ...`: the scrutinee does not go on the stack.
     {
     Cell* c = getnp(*(hv - pc[1]));
     pc += 2;
     CASE_JUMP(c->admin.aux);   // a real jump, see vm/values.h
     // The same loop as getElems (int, the size read each time): with a
     // long and the size up front clang vectorized it, with extra
     // checks that made primes and sort 11-13% slower.
     for (int i = 1; i < c->admin.size; i++) (++sp)->n = c[i].n;
     top.n = sp->n;
     hv = mark = sp;
     }
     next;

//@ fu_load_force
     // `load k; force`: a value skips the force; a BOXED is
     // unpacked, also in the local variable itself.
     top = *(++sp) = *(hv - pc[1]);
     if (!(top.n & 1)) pc += 3;
     else if (__builtin_expect(top.n & 2, 0)) pc += 3;
     else if (getnp(top)->admin.type == CLOSURE) pc += 2;   // the force after it evaluates
     else if (getnp(top)->admin.type == BOXED) {
       top.n = sp->n = get(sp,0);
       (hv - pc[1])->n = top.n;
       pc += 2;   // the force after it looks at the unpacked value again
     }
     else pc += 3;
     next;

//@ fu_load_eval
     // `load k; eval`: a value skips the eval, everything else goes to
     // the eval after it (a BOXED unpacked first, also in the local variable).
     top = *(++sp) = *(hv - pc[1]);
     if (!(top.n & 1) || (top.n & 2)) pc += 3;
     else switch (getnp(top)->admin.type) {
       case VALUE: case RECORD: case CONSTR: case STR: pc += 3; break;
       case BOXED:
         top.n = sp->n = get(sp,0);
         (hv - pc[1])->n = top.n;
         pc += 2; break;
       default: pc += 2;
     }
     next;

//@ fu_ccreate_return
     // `ccreate ...; return fs`: the result goes straight to the caller's
     // frame; ccreate does not need to update sp first.
     VM_COUNT_CREATE
     top.n = createCElems(sp,pc[1],pc[2],pc[3],pc[4]);
     sp     = hv - pc[6] + 1;
     *sp    = top;
     hv     = mark = (csp--)->p;
     pc     = (CodeWord*)((csp--)->n);
     next;

//@ fu_load_tailcall
     // `load k; tailcall old f`.
     VM_COUNT_CALL
     top = *(++sp) = *(hv - pc[1]);
     na = sp - hv;
     sp -= pc[3] + na;
     for (int i = 0; i < na; i++) {
        sp++;
        *sp = *(sp + pc[3]);
     }
     hv = mark = sp;
     pc = (CodeWord*)pc[4];
     next;

//@ fu_eval_local
     // `load k; eval; store k` (a strict argument that came in lazy): if
     // the local variable is already a value, all three do nothing. Otherwise
     // only the load; the eval and the store after it do the rest.
     {
       Cell v = *(hv - pc[1]);
       if (!(v.n & 1) || (v.n & 2)) { pc += 5; next; }
       switch (getnp(v)->admin.type) {
         case VALUE: case RECORD: case CONSTR: case STR: pc += 5; next;
         default: break;
       }
       top = *(++sp) = v;
       pc += 2;
     }
     next;

//@ fu_load2
     // `load a; load b`.
     sp[1] = *(hv - pc[1]);
     top = sp[2] = *(hv - pc[3]);
     sp += 2;
     pc += 4;
     next;
