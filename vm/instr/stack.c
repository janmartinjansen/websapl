// vm/instr/stack.c: numbers and chars on the stack
// Bodies of the dispatch loop (docs/2026-10-11_vm_uit_leesbare_bronnen_plan.md, §2.4):
// each instruction starts with `//@ <c-label>` (or `//@ aux <Enum> ...`); the label
// itself, the case and the frame of _aux are made by vm/generate.cfp (vm/gen/dispatch_*.inc).

//@ bipush
     top.n = (++sp)->n = SL(pc[1]);
     pc += 2;
     next;

//@ pushc
     top.n = (++sp)->n = SLC(pc[1]);
     pc += 2;
     next;
