// Variant debug: switch with the debugger: crash, hang and stack trace (make runswitch-debug, with -O0 -g).
// Chosen in the Makefile with -include vm/variant/debug.h; see
// docs/2026-10-11_vm_uit_leesbare_bronnen_plan.md, §2.5.
#define VM_VARIANT "debug"
#include "../dispatch_switch.h"
#define VM_COUNTS 1                       // main prints instr executed, calls and creates
#define VM_COUNT_INSTR instrCount++;
#define VM_COUNT_CALL callCount++;
#define VM_COUNT_CREATE createCount++;
#define VM_PROFILE 0
#define VM_HOOK_PROFILE
#define VM_DEBUG 1                        // signal and hang handlers, trace (debugger/)
#define DEBUG_CHECKS 1
