// Part of vm.cpp: makeCode: opcodes to jump addresses, relative addresses to absolute ones.
// Not a separate header: vm.cpp includes the parts in a fixed order (one
// translation unit), see vm.cpp and docs/2026-10-11_vm_uit_leesbare_bronnen_plan.md.

#include "gen/lengths.inc"   // jmvmInstrLen, jmvmCodeOperand (from vm/instructions.tab)

// The table makeCode rewrote the opcodes with, for whoever wants the original
// opcode back: the code hash in vm/dynamics.h. NULL in the switch form (there
// the opcodes stay as they are; VM_MAKECODE_REMEMBER is empty there).
static void** g_makeCodeTable = NULL;

// Superinstructions (1 November 2026, vm/instr/super.c,
// docs/2026-10-31_proef_superinstructies.md): makeCode turns the first opcode
// of a fixed pattern into a superinstruction; the instructions after it
// stay (for whoever jumps there, and for the slow case). By default
// all seven are on. JMVM_FUSE=off (or the old uit) turns them off (when hunting for a
// bug, or to measure); JMVM_FUSE=<names> turns only those on
// (e.g. JMVM_FUSE=eval_local,load2). In wasm there is no environment: there
// JMVM_FUSE_DEFAULT applies, to be set when building.
enum { FUSE_JMPT_LV = 1, FUSE_LOAD_FORCE = 2, FUSE_LOAD_EVAL = 4, FUSE_LOAD2 = 8, FUSE_CCREATE_RETURN = 16, FUSE_LOAD_TAILCALL = 32, FUSE_EVAL_LOCAL = 64 };
#ifndef JMVM_FUSE_DEFAULT
#define JMVM_FUSE_DEFAULT 127
#endif
static int g_fuse = -1;
static int fuseFromEnv() {
    const char* s = getenv("JMVM_FUSE");
    if (!s) return JMVM_FUSE_DEFAULT;
    int m = 0;
    if (strstr(s, "jmpt_lv")) m |= FUSE_JMPT_LV;
    if (strstr(s, "load_force")) m |= FUSE_LOAD_FORCE;
    if (strstr(s, "load_eval")) m |= FUSE_LOAD_EVAL;
    if (strstr(s, "load2")) m |= FUSE_LOAD2;
    if (strstr(s, "ccreate_return")) m |= FUSE_CCREATE_RETURN;
    if (strstr(s, "load_tailcall")) m |= FUSE_LOAD_TAILCALL;
    if (strstr(s, "eval_local")) m |= FUSE_EVAL_LOCAL;
    return m;   // "off", "uit", "" or anything unknown: none
}

// The original opcode of a superinstruction (the code hash in
// vm/dynamics.h reads the code back as it was in the file).
static inline CodeWord jmvmWithoutSuper(CodeWord op) {
    switch (op) {
        case JMPT_LV: case LOAD_FORCE: case LOAD_EVAL: case LOAD2:
        case LOAD_TAILCALL: case EVAL_LOCAL: return LOAD;
        case CCREATE_RETURN: return CCREATE;
        default: return op;
    }
}

// Prepares a loaded program for the dispatch loop: every opcode becomes (in the
// goto build) the address of its label, and the operand of kind `code` (call,
// tailcall) turns from an index into prog into a pointer. `from`: start there (code loaded
// later at the end of a persistent array, notebook plan §6.2); the target addresses
// stay relative to `prog` itself. The length of each instruction comes from the
// table (until 12 October 2026 there was a length table of its own here). noinline: runs
// only at load time, and inlined into runLoop it shifts the
// register allocation of the whole dispatch loop.
__attribute__((noinline)) void makeCode(CodeWord* prog, void** dispatch_table, int from = 0) {
    VM_MAKECODE_REMEMBER(dispatch_table)
    int i = from;
    while (prog[i] != LAST) {
        long len = jmvmInstrLen(prog, i);
        if (len <= 0) {
            fprintf(stderr, "makeCode: unknown instruction %ld (next word %ld) at %d\n", (long)prog[i], (long)prog[i + 1], i);
            exit(1);
        }
        // pushfuncnr falls through into create (vm/instr/eval.c): require that create.
        if (prog[i] == PUSHFUNCNR && prog[i + len] != CREATE) {
            fprintf(stderr, "makeCode: pushfunc at %d is not followed by create\n", i);
            exit(1);
        }
        if (g_fuse < 0) g_fuse = fuseFromEnv();
        if (g_fuse && prog[i] == LOAD) {
            long nx = prog[i + len];
            if (nx == EVAL && prog[i + len + 1] == STORE && prog[i + len + 2] == prog[i + 1] && (g_fuse & FUSE_EVAL_LOCAL)) prog[i] = EVAL_LOCAL;
            else if (nx == JMPT && (g_fuse & FUSE_JMPT_LV)) prog[i] = JMPT_LV;
            else if (nx == FORCE && (g_fuse & FUSE_LOAD_FORCE)) prog[i] = LOAD_FORCE;
            else if (nx == EVAL && (g_fuse & FUSE_LOAD_EVAL)) prog[i] = LOAD_EVAL;
            else if (nx == TAILCALL && (g_fuse & FUSE_LOAD_TAILCALL)) prog[i] = LOAD_TAILCALL;
            else if (nx == LOAD && (g_fuse & FUSE_LOAD2)) prog[i] = LOAD2;
        }
        if ((g_fuse & FUSE_CCREATE_RETURN) && prog[i] == CCREATE && prog[i + len] == IRETURN) prog[i] = CCREATE_RETURN;
        int c = jmvmCodeOperand(prog[i]);
        if (c) prog[i + c] = (uintptr_t)(prog + prog[i + c]);
        VM_MAKECODE_OPCODE(prog, i, dispatch_table)   // goto: the address of the label
        i += len;
    }
}
