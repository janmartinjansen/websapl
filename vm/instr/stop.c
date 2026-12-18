// vm/instr/stop.c: stop
// Bodies of the dispatch loop (docs/2026-10-11_vm_uit_leesbare_bronnen_plan.md, §2.4):
// each instruction starts with `//@ <c-label>` (or `//@ aux <Enum> ...`); the label
// itself, the case and the frame of _aux are made by vm/generate.cfp (vm/gen/dispatch_*.inc).

//@ stop
     fflush(stdout);
     if (!g_vmQuiet) printf("stop\n");
     return;
