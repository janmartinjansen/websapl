// vm/instr/arrays.c: packed arrays
// Bodies of the dispatch loop (docs/2026-10-11_vm_uit_leesbare_bronnen_plan.md, §2.4):
// each instruction starts with `//@ <c-label>` (or `//@ aux <Enum> ...`); the label
// itself, the case and the frame of _aux are made by vm/generate.cfp (vm/gen/dispatch_*.inc).

//@ array_create_static
    top.n = arrayCreateStatic(sp,pc[1],pc[2]);
    (++sp)->n = top.n;
  	pc += 3;
  	next;

//@ array_create_dynamic
    top.n = arrayCreateDynamic(sp,pc[1]);
    sp->n = top.n;
  	pc += 2;
  	next;

//@ array_get
    top.n = arrayGet(sp-1,sp);
    sp--;
    sp->n = top.n;
    pc++;
    next;

//@ array_set
    arraySet(sp-2,sp-1,sp);
    sp -= 2;
    top.n = sp->n;
    pc++;
    next;

//@ array_size
    top.n = arraySize(sp);
    sp->n = top.n;
    pc++;
    next;
