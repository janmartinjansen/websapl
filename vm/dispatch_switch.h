// The switch form of the dispatch loop: a loop with a switch on the opcode, as
// in WebSapl (wasm has no computed goto) and in runswitch-debug. `next` jumps
// to the start of the loop (the label dispatch), not `break`: a break
// left only the innermost switch or loop of a body. VM_HOOK_INSTR runs
// before each instruction (profile, debug trace). Included by a variant
// (vm/variant/*.h); see docs/2026-10-11_vm_uit_leesbare_bronnen_plan.md, §2.5.
#define SWITCH_CASE 1   // for debugger/ (which asks for the form)
#define VM_DISPATCH_TABLE "gen/dispatch_table_switch.inc"
#define VM_DISPATCH_LOOP "gen/dispatch_switch.inc"
#define VM_NEXT {VM_COUNT_INSTR goto dispatch;}   // `next` (vm/loop_support.h)
#define VM_MAKECODE_OPCODE(prog, i, table)
// Remember the table for the code hash (vm/dynamics.h); in the switch form
// the opcodes stay as they are and it is not needed.
#define VM_MAKECODE_REMEMBER(table)
#define VM_HOOK_INSTR VM_HOOK_PROFILE DEBUG_TICK(pc, program, sp, hv, mark, csp, cstack);
