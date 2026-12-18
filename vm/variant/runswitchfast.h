// Variant runswitchfast: switch, without counts (make runswitchfast).
// Chosen in the Makefile with -include vm/variant/runswitchfast.h; see
// docs/2026-10-11_vm_uit_leesbare_bronnen_plan.md, §2.5.
#define VM_VARIANT "runswitchfast"
#include "../dispatch_switch.h"
#define VM_COUNTS 0                       // no counts: no costs in the loop
#define VM_COUNT_INSTR
#define VM_COUNT_CALL
#define VM_COUNT_CREATE
#define VM_PROFILE 0
#define VM_HOOK_PROFILE
#define VM_DEBUG 0
