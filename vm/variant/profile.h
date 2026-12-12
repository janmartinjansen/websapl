// Variant profile: switch with a profile per Sapl function (make rs-driver-prof).
// Chosen in the Makefile with -include vm/variant/profile.h; see
// docs/2026-10-11_vm_uit_leesbare_bronnen_plan.md, §2.5.
#define VM_VARIANT "profile"
#include "../dispatch_switch.h"
#define VM_COUNTS 1                       // main prints instr executed, calls and creates
#define VM_COUNT_INSTR instrCount++;
#define VM_COUNT_CALL callCount++;
#define VM_COUNT_CREATE createCount++;
#define VM_PROFILE 1                      // count per instruction address, per function at the end (profDump)
#define VM_HOOK_PROFILE if (g_pcHist) { long po = pc - program; if (po >= 0 && po < g_pcHistN) g_pcHist[po]++; }
#define VM_DEBUG 0
