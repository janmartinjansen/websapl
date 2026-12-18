// The musttail form of the dispatch loop (tail-call direct threading): each
// instruction is a function of its own with the hot VM registers as parameters, and
// `next` ends with `[[clang::musttail]] return`. makeCode replaces each
// opcode with the function address from dispatch_table.
#define GOTO 1
#define MUSTTAIL 1
#ifndef VM_CC
#if !defined(__EMSCRIPTEN__) && defined(__has_attribute)
#if __has_attribute(preserve_none)
#define VM_CC __attribute__((preserve_none))
#endif
#endif
#ifndef VM_CC
#define VM_CC
#endif
#endif
#define VM_DISPATCH_PRE "gen/dispatch_pre_musttail.inc"
#define VM_DISPATCH_TABLE "gen/dispatch_table_musttail.inc"
#define VM_DISPATCH_LOOP "gen/dispatch_musttail.inc"
#define VM_NEXT {VM_COUNT_INSTR [[clang::musttail]] return ((InstrFn)(uintptr_t)(*pc))(pc, sp, csp, hv, mark, top.n);}
#define VM_MAKECODE_OPCODE(prog, i, table) prog[i] = (uintptr_t)(table[prog[i]]);
// Remember the table for the code hash (vm/dynamics.h); in the switch form
// the opcodes stay as they are and it is not needed.
#define VM_MAKECODE_REMEMBER(table) g_makeCodeTable = table;

#define VM_MUSTTAIL_HEAD \
    using InstrFn = VM_CC void(*)(CodeWord* pc, Cell* sp, Cell* csp, Cell* hv, Cell* mark, long long topn); \
    static CodeWord* program; \
    static Cell* cstack; \
    static Cell* cspLimit; \
    static Cell* spLimit; \
    static CodeWord* evalapChunk; \
    VM_CC __attribute__((noinline, cold)) static void op_stack_overflow(CodeWord* pc, Cell* sp, Cell* csp, Cell* hv, Cell* mark, long long topn) { \
        (void)pc; (void)hv; (void)mark; (void)topn; \
        if (csp > cspLimit) vmCallStackOverflow((long)(csp - cstack)); \
        vmStackOverflow(sp); \
    } \
    __attribute__((noinline, cold)) static void allocSlowMt(Cell* sp, int size) { \
        if (stack + stacksize - sp < stacksize / 10) vmStackOverflow(sp); \
        if (cur > end - size - 1) gcollect(sp, size + 1); \
    } \
    static inline long long createElemsMt(Cell* sp, int size, char type) { \
        if (__builtin_expect((sp > spLimit) | (cur > end - size - 1), 0)) allocSlowMt(sp, size); \
        Cell* res = cur; \
        cur = res + size + 1; \
        Cell hdr; hdr.n = 0; \
        hdr.admin.size = size + 1; \
        hdr.admin.type = type; \
        res[0].n = hdr.n; \
        for (int i = 0; i < size; i++) res[i + 1].n = (sp - size + i + 1)->n; \
        return setp(res); \
    } \
    static inline long long createCElemsMt(Cell* sp, int size, char type, unsigned short type_id, char constype) { \
        if (__builtin_expect((sp > spLimit) | (cur > end - size - 1), 0)) allocSlowMt(sp, size); \
        Cell* res = cur; \
        cur = res + size + 1; \
        Cell hdr; hdr.n = 0; \
        hdr.admin.size = size + 1; \
        hdr.admin.type_id = type_id; \
        hdr.admin.aux = constype; \
        hdr.admin.type = type; \
        res[0].n = hdr.n; \
        for (int i = 0; i < size; i++) res[i + 1].n = (sp - size + i + 1)->n; \
        return setp(res); \
    }

#define VM_STACK_CHECK \
    if (__builtin_expect((csp > cspLimit) | (sp > spLimit), 0)) { \
        [[clang::musttail]] return op_stack_overflow(pc, sp, csp, hv, mark, top.n); \
    }

#define VM_OP_DECL(name) \
    VM_CC static void op_##name(CodeWord* pc, Cell* sp, Cell* csp, Cell* hv, Cell* mark, long long topn);

#define VM_OP_BEGIN(name) \
    VM_CC static void op_##name(CodeWord* pc, Cell* sp, Cell* csp, Cell* hv, Cell* mark, long long topn) { \
        Cell top; top.n = topn; int na; Cell f; (void)na; (void)f;

#define VM_MUSTTAIL_AFTER_TABLE \
    VM_CC static void op_eval_closure(CodeWord* pc, Cell* sp, Cell* csp, Cell* hv, Cell* mark, long long topn) { \
        Cell top; top.n = topn; Cell f; \
        (++sp)->n = top.n; \
        getElems(top); \
        f.n = SR(top.n); \
        sp--; \
        VM_STACK_CHECK \
        (++csp)->n = (uintptr_t)(pc); \
        (++csp)->p = hv; \
        (++csp)->n = (uintptr_t)(tmp); \
        (++csp)->p = hv; \
        hv = mark = sp; \
        pc = (CodeWord*)(program + f.func.offset); \
        next; \
    }

#define VM_AFTER_PUSHFUNCNR \
    [[clang::musttail]] return op_create(pc, sp, csp, hv, mark, top.n);

#define VM_TO_EVAL_CLOSURE \
    [[clang::musttail]] return op_eval_closure(pc, sp, csp, hv, mark, top.n);

#define VM_START_MUSTTAIL \
    ::program = program; \
    ::cstack = cstack; \
    ::cspLimit = cspLimit; \
    ::spLimit = spLimit; \
    ::evalapChunk = evalapChunk; \
    VM_COUNT_INSTR \
    ((InstrFn)(uintptr_t)(*pc))(pc, sp, csp, hv, mark, top.n);
