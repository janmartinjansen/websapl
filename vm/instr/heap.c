// vm/instr/heap.c: fields of heap objects
// Bodies of the dispatch loop (docs/2026-10-11_vm_uit_leesbare_bronnen_plan.md, §2.4):
// each instruction starts with `//@ <c-label>` (or `//@ aux <Enum> ...`); the label
// itself, the case and the frame of _aux are made by vm/generate.cfp (vm/gen/dispatch_*.inc).

//@ _update
     update(sp-2,getval(sp-1),sp->n);
     sp -= 3;
     top.n = sp->n;
     pc++;
     next;
