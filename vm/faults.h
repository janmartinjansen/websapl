// Part of vm.cpp: catchable faults: vmFault and the catch-all handler.
// Not a separate header: vm.cpp includes the parts in a fixed order (one
// translation unit), see vm.cpp and docs/2026-10-11_vm_uit_leesbare_bronnen_plan.md.

// Catchable faults (7 October 2026, docs/2026-10-07_repl_in_sapl_plan.md
// §4.3). `error` and the internal VM faults (heap or stack full, wrong
// array, GetField, handler stack full) go to the nearest
// `try` block with a catch-all handler (catch_nr 0); a numbered handler
// does not catch them. The handler gets the message as a string. Without such a
// handler everything stays as it was (message, then stop).
//
// A fault in a helper function (gcollect, createElems, ...) cannot set the registers
// of run(); vmFault therefore throws a C++ exception that run()
// catches itself (see the `try` around the dispatch loop). Costs only on the
// fault path. In a wasm build without -fwasm-exceptions the old behaviour stays.
#if !defined(__EMSCRIPTEN__) || defined(__wasm_exception_handling__)
#define VM_CATCHABLE_FAULTS 1
#define VM_CAN_CATCH 1
#else
#define VM_CAN_CATCH 0
#endif
static char vmFaultMsg[1024];
struct VmFault { int frame; };

inline int vmCatchAllFrame() {
    for (int h = hsp; h > 0; h--) if (hstack[h].catch_nr == 0) return h;
    return -1;
}

// Prepares the message and throws if there is a catch-all handler; otherwise
// vmFault returns and the caller follows its old path.
__attribute__((noinline, cold, format(printf, 1, 2))) void vmFault(const char* fmt, ...) {
#ifdef VM_CATCHABLE_FAULTS
    int h = vmCatchAllFrame();
    if (h <= 0) return;
    va_list ap;
    va_start(ap, fmt);
    vsnprintf(vmFaultMsg, sizeof vmFaultMsg, fmt, ap);
    va_end(ap);
    throw VmFault{h};
#else
    (void)fmt;
#endif
}
