// Part of vm.cpp: the dispatch loop runLoop and the wrapper run().
// Not a separate header: vm.cpp includes the parts in a fixed order (one
// translation unit), see vm.cpp and docs/2026-10-11_vm_uit_leesbare_bronnen_plan.md.

#ifdef VM_DISPATCH_PRE
#define createElems createElemsMt
#define createCElems createCElemsMt
#include VM_DISPATCH_PRE
#endif

// The dispatch loop itself, without try: a try in here (first version, 7
// October 2026) cost up to 18% (queens), because the compiler then wrote the registers
// to memory around every call. The wrapper run() below
// catches the exception and calls runLoop again.
__attribute__((noinline)) static void runLoop(CodeWord* program) {
    // Every run() is a new program from a clean slate. Resident hosts
    // (REPL_HOST, and formerly REPL_CHAIN_EXPERIMENT/DUALLOAD_EXPERIMENT) call run()
    // many times in one process; without this reset all runs continued
    // on one heap (cur was only set in main()) and every run got two
    // new, never freed stacks of ~160MB -- repl-host segfaulted
    // because of that after a few heavier turns (25 Sep 2026). For an ordinary
    // ./run (one run()) this is a no-op: cur already points to heap then.
    static Cell* stck = new Cell[stacksize + 1];  // +1 guard slot: sp starts at stack-1 (empty stack sentinel)
    static Cell* cstack = new Cell[stacksize];
    // The limit for VM_STACK_CHECK (18 October 2026): as for sp, a 10%
    // margin. A chain of thunks pushes 4 cells per step on csp and ~2 on sp, and
    // thus ran into the end of cstack (a segfault) before the check on
    // sp fired.
    static Cell* cspLimit = cstack + stacksize - stacksize / 10;
    CodeWord* pc = program;
    Cell *sp, *csp, *mark, *hv;
    Cell top;
    int na;
    Cell f;

    #include VM_DISPATCH_TABLE   // tmp[] and the jump table (vm/gen/, per form)
    static CodeWord* evalapChunk = makeEvalapChunks(dispatch_table);   // vm/makecode.h

    if (__builtin_expect(vmPause.active, 0)) {
        // Resume after a pause at readLine (see g_pauseOnReadLine): all
        // state is still there; no initialisation, no makeCode.
        vmPause.active = 0;
        pc = vmPause.pc;
        sp = vmPause.sp;
        csp = vmPause.csp;
        hv = vmPause.hv;
        mark = vmPause.mark;
        top.n = vmPause.topn;
    } else if (__builtin_expect(vmResumeFrame > 0, 0)) {
        // Back to the state of the try block, the message as a string
        // on top, continue in the handler (as GoJMP).
        int h = vmResumeFrame;
        vmResumeFrame = -1;
        sp = hstack[h].sp;
        csp = hstack[h].csp;
        hv = hstack[h].hv;
        mark = hstack[h].mark;
        hsp = h - 1;
        (++sp)->n = SL(0);  // no old pointer for the GC
        sp->n = createString(sp, vmFaultMsg);
        top.n = sp->n;
        pc = hstack[h].pc_handler;
    } else {
    if (run_continue.active) {
        stack = run_continue.stack + 1;
        pc = program + run_continue.entry;
    } else {
        stack = stck + 1;
        end = heap + heapsize;
        cur = heap;
        cafTab.count = 0;   // a new program: no CAFs
    }

    if (run_continue.active) {
        makeCode(program, dispatch_table, run_continue.makecode_from);
    } else if (codeAddressesSet.find(program) == codeAddressesSet.end()) {
        makeCode(program,dispatch_table);
        codeAddressesSet.insert(program);
    }// fills in addresses of labels (once per distinct array, see codeAddressesSet's comment)

    sp  = stack-1;
    csp  = cstack-1;
    mark = stack; hv = stack;

    hsp = 0;
    hstack[0].catch_nr = 0;
    hstack[0].pc_handler = NULL;
    hstack[0].sp = sp;
    hstack[0].csp = csp;
    hstack[0].hv = hv;
    hstack[0].mark = mark;
    }

    // The stack limit for VM_STACK_CHECK: after initialisation, because
    // `stack` depends on the kind of start (run_continue).
    Cell* const spLimit = stack + (stacksize - stacksize / 10);

    #include VM_DISPATCH_LOOP   // the bodies from vm/instr/ with their labels (vm/gen/, per form)
}

void run(CodeWord* program) {
#ifdef VM_CATCHABLE_FAULTS
    for (;;) {
        try {
            runLoop(program);
            return;
        } catch (VmFault& fault) {
            vmResumeFrame = fault.frame;
        }
    }
#else
    runLoop(program);
#endif
}


void printTime(clock_t t) {
  if ((t / 10000) % 100 < 10)
     printf("Elapsed time: %ld.0%ld secs\n", t/1000000,(t/10000)%100);
  else
     printf("Elapsed time: %ld.%ld secs\n",t/1000000,(t/10000)%100);
}
