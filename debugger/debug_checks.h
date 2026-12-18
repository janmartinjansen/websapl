// JMVM debug/trace instrumentation -- macros only, zero-cost unless
// DEBUG_CHECKS is defined (by the variant vm/variant/debug.h, make runswitch-debug).
//
// See docs/2026-09-09_vm_trace_debugger_en_ai_diagnose_plan.md for the full
// design and rationale. Implementation lives in debugger/trace.cpp, textually
// #include'd from vm/loop_support.h (same pattern as printdebug.cpp).
//
// DEBUG_CHECKS requires the switch form (SWITCH_CASE, vm/dispatch_switch.h):
// makeCode() rewrites every opcode to a &&label jump address in the goto form
// (VM_MAKECODE_OPCODE in vm/dispatch_goto.h),
// so *pc is no longer a valid opcode number once the program is loaded, and
// there is no single loop head to hook a per-instruction check into (GOTO's
// "next" is a bare goto, not a loop). SWITCH_CASE keeps *pc as the real
// opcode number for the whole run and has exactly one dispatch loop head
// (VM_HOOK_INSTR at the top of the generated switch loop) -- see
// archive/docs/2026-07-24_vm_debug_checks_plan.md for the original two-reasons
// writeup this restriction is taken from.
#if defined(DEBUG_CHECKS) && !defined(SWITCH_CASE)
#error "DEBUG_CHECKS requires the switch form, vm/dispatch_switch.h (see docs/2026-09-09_vm_trace_debugger_en_ai_diagnose_plan.md paragraaf 6)"
#endif

#ifdef DEBUG_CHECKS

// Ring buffer size: fixed, preallocated (not heap-allocated at crash time --
// nothing about servicing a crash may depend on malloc succeeding), power of
// two so masking replaces modulo. 4096 records is small next to the
// hundreds-of-millions-of-instructions benchmark runs measured in
// archive/docs/2026-09-05_sim_js_vm_cpp_pariteit_onderzoek.md par.12 -- this is
// intentional, see plan par.2.2: the ring buffer is the always-on,
// bounded-memory artifact, never a full-program trace.
#define TRACE_RING_BITS 12
#define TRACE_RING_SIZE (1 << TRACE_RING_BITS)
#define TRACE_RING_MASK (TRACE_RING_SIZE - 1)

struct TraceRecord {
    long      pc_offset;
    int       opcode;
    int       aux;       // _AUX subcode (pc[1]) if opcode == _AUX, otherwise -1
    long      sp_idx, hv_idx, csp_idx, mark_idx;
    int       nrgc;
    long long top_raw;   // raw Cell.n of *sp at record time -- decoded (int/ptr/float tag only, never dereferenced) at dump time
};

void debug_tick(long* pc, long* program, Cell* sp, Cell* hv, Cell* mark, Cell* csp, Cell* cstack);
void debug_install_signal_handlers();
void debug_arm_hang_timer(int seconds);

#define DEBUG_TICK(pcv, progv, spv, hvv, markv, cspv, cstackv) \
    debug_tick(pcv, progv, spv, hvv, markv, cspv, cstackv)
#define DEBUG_INSTALL_SIGNAL_HANDLERS() debug_install_signal_handlers()
#define DEBUG_ARM_HANG_TIMER(s) debug_arm_hang_timer(s)

#else

#define DEBUG_TICK(pcv, progv, spv, hvv, markv, cspv, cstackv) ((void)0)
#define DEBUG_INSTALL_SIGNAL_HANDLERS() ((void)0)
#define DEBUG_ARM_HANG_TIMER(s) ((void)0)

#endif
