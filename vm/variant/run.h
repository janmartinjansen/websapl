// Variant run: musttail (otherwise computed goto), with counts (make run, make run-loadcode).
// Chosen in the Makefile with -include vm/variant/run.h; see
// docs/2026-10-11_vm_uit_leesbare_bronnen_plan.md, §2.5.
#define VM_VARIANT "run"
#include "../dispatch_default.h"   // musttail (Clang), otherwise goto
#define VM_COUNTS 1                       // main prints instr executed, calls and creates
#define VM_COUNT_INSTR instrCount++;
#define VM_COUNT_CALL callCount++;
#define VM_COUNT_CREATE createCount++;
#define VM_PROFILE 0
#define VM_HOOK_PROFILE
#define VM_DEBUG 0
