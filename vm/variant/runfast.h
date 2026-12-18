// Variant runfast: musttail (otherwise computed goto), without counts: the fastest (make runfast).
// Chosen in the Makefile with -include vm/variant/runfast.h; see
// docs/2026-10-11_vm_uit_leesbare_bronnen_plan.md, §2.5.
#define VM_VARIANT "runfast"
#include "../dispatch_default.h"   // musttail (Clang), otherwise goto
#define VM_COUNTS 0                       // no counts: no costs in the loop
#define VM_COUNT_INSTR
#define VM_COUNT_CALL
#define VM_COUNT_CREATE
#define VM_PROFILE 0
#define VM_HOOK_PROFILE
#define VM_DEBUG 0
