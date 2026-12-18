// The goto form of the dispatch loop (computed goto, direct threading): makeCode
// replaces each opcode with the address of its label, and `next` jumps there
// directly. Included by a variant (vm/variant/*.h); see
// docs/2026-10-11_vm_uit_leesbare_bronnen_plan.md, §2.5.
#define GOTO 1   // for debugger/ (which asks for the form)
#define VM_DISPATCH_TABLE "gen/dispatch_table_goto.inc"   // tmp[] and the jump table
#define VM_DISPATCH_LOOP "gen/dispatch_goto.inc"           // the bodies with their labels
#define VM_NEXT {VM_COUNT_INSTR goto *(void*)*pc;}   // `next` (vm/loop_support.h)
#define VM_MAKECODE_OPCODE(prog, i, table) prog[i] = (uintptr_t)(table[prog[i]]);
// Remember the table for the code hash (vm/dynamics.h); in the switch form
// the opcodes stay as they are and it is not needed.
#define VM_MAKECODE_REMEMBER(table) g_makeCodeTable = table;
