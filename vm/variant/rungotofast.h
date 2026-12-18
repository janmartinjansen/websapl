// Variant rungotofast: computed goto (the default until 24 October 2026), without counts: the fastest (make rungotofast).
// Chosen in the Makefile with -include vm/variant/rungotofast.h; see
// docs/2026-10-11_vm_uit_leesbare_bronnen_plan.md, §2.5.
#define VM_VARIANT "rungotofast"
#include "../dispatch_goto.h"
#define VM_COUNTS 0                       // no counts: no costs in the loop
#define VM_COUNT_INSTR
#define VM_COUNT_CALL
#define VM_COUNT_CREATE
#define VM_PROFILE 0
#define VM_HOOK_PROFILE
#define VM_DEBUG 0
