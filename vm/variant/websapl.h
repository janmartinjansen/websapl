// Variant websapl: switch, counts only calls and creates (the WebSapl wasm,
// websapl/tools/build_wasm.sh: websapl/engine/jmvm.wasm). Since 28 October
// 2026: counting every instruction (runswitch.h) cost a median of ~8% warm in Chrome
// (queens 25%), and counting calls and creates costs next to nothing. The counting
// version (runswitch.h) is next to it as jmvm_tel.wasm (`?tellen=1` on a
// WebSapl page). main_run.cpp does not print `instr
// executed` for VM_COUNTS 2. Chosen with -include vm/variant/websapl.h; see
// docs/2026-10-11_vm_uit_leesbare_bronnen_plan.md, §2.5.
#define VM_VARIANT "websapl"
#include "../dispatch_switch.h"
#define VM_COUNTS 2                       // main prints calls and creates (no instr executed)
#define VM_COUNT_INSTR
#define VM_COUNT_CALL callCount++;
#define VM_COUNT_CREATE createCount++;
#define VM_PROFILE 0
#define VM_HOOK_PROFILE
#define VM_DEBUG 0
