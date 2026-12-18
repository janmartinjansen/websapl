// vm/instr/jump_call.c: debug, jmp, tailcall and jmpt
// Bodies of the dispatch loop (docs/2026-10-11_vm_uit_leesbare_bronnen_plan.md, §2.4):
// each instruction starts with `//@ <c-label>` (or `//@ aux <Enum> ...`); the label
// itself, the case and the frame of _aux are made by vm/generate.cfp (vm/gen/dispatch_*.inc).

//@ debug
  	dodebug(pc[1],stack,sp,program);
  	pc += 2;
  	next;

//@ jmp
     pc += pc[1];
     next;

//@ tailcall
     VM_COUNT_CALL
     na = sp - hv;
     sp -= pc[1] + na;
     for (int i = 0; i < na;i++) {
        sp++;
        *sp = *(sp + pc[1]);
     }
     hv = mark = sp;
     pc = (CodeWord*)pc[2];
     next;

//@ jmpt
    CASE_JUMP(getnp(top)->admin.aux);   // a real jump, see vm/values.h
    getElems(top);
    // Also move `mark`, just like a call (`hv = mark = sp`): eval counts
    // the available extra arguments of a partial application from
    // `mark`. Until 27 September 2026 only `hv = sp` was here, and
    // the scrutinee and the unpacked fields counted as arguments: a function
    // from a constructor field that the caller applies only later
    // (`getF p = case p (Box f -> f)`, `getF (Box (add 1)) 5`) gave nonsense.
    // See docs/2026-09-27_case_veld_pap_overapplicatie_bug.md.
    hv = mark = sp;
  	next;
