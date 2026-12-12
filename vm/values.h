// Part of vm.cpp: values and tags (2-bit tagging, floats, chars), the arithmetic slow paths.
// Not a separate header: vm.cpp includes the parts in a fixed order (one
// translation unit), see vm.cpp and docs/2026-10-11_vm_uit_leesbare_bronnen_plan.md.

// The build chooses a variant (dispatch form, counts, profile, debug):
// -include vm/variant/<name>.h, see the Makefile.
#ifndef VM_VARIANT
#error "choose a variant: -include vm/variant/<name>.h (see the Makefile)"
#endif

// LSB Tagging Configuration:
// Tag bits in the lowest 2 bits (LSB):
//   00 = int (62-bit signed, arithmetic/comparison directly without a shift)
//   01 = pointer (heap objects are at least 4/8-byte aligned, so bits 00 are
//        already 0; pointer tagging uses bit 0 directly without shifting the pointer)
//   10 = float (32-bit single precision, shifted by SD=2)
//   11 = char (character code, shifted by SD=2)
#define SD 2
#define INCDECVAL 4
#define SL(a) (((long long)(a)) << SD)
#define SR(a) ((a) >> SD)

// Pointers: by default via shift tagging (SD = 2, LSB = 1).
// getp/getnp narrowed to uintptr_t (32 bits on wasm32) BEFORE shifting right
// until 17 sep 2026 -- setp widens to long long (always 64 bits) BEFORE
// shifting left, so any pointer needing more than SD fewer bits than
// uintptr_t's width (i.e. >= 2^30 on wasm32) round-trips through setp fine
// but comes back corrupted from getp/getnp, since the truncation happened
// before the shift made room for the tag bits instead of after. Fix: shift the
// full-width `.n` value right first (matching SR's own always-widened
// pattern), narrow to a pointer only in the final PCell() cast.
//
// Experimental option (-DVM_NO_SHIFT_PTR): do not shift pointers but align & mask.
// Native musttail gives ~1-3% fewer instructions with this, but on WebSapl WASM (switch)
// it leads, warm in Chrome V8/TurboFan, to suboptimal register allocation (fib +16%).
// Therefore off by default.
#ifdef VM_NO_SHIFT_PTR
#define setp(e) (((long long)(uintptr_t)(e)) | 1)
#define getp(e) PCell(((uintptr_t)((e)->n)) & ~(uintptr_t)3)
#define getnp(e) PCell(((uintptr_t)((e).n)) & ~(uintptr_t)3)
#else
#define setp(e) ((((long long)(uintptr_t)(e)) << SD) | 1)
#define getp(e) PCell(((unsigned long long)((e)->n)) >> SD)
#define getnp(e) PCell(((unsigned long long)((e).n)) >> SD)
#endif

// The jump of a case (jmpt, jmpt_lv) to the branch for constructor nr; pc
// is at the start of the instruction. Constructors 0 and 1 with a real
// conditional jump, the rest via the jump table. With the table
// (`pc += pc[nr + 2]`) the new pc depends on a chain of memory reads
// (local variable, node, constructor number, table), and every following
// instruction that reads its operands via pc waits for it; a jump is predicted by the
// CPU, and the new pc is then known immediately. gen1 -27% cycles on the M4 (see
// docs/2026-11-02_case_sprong.md). The empty asm keeps the branches apart:
// without it clang makes a csel of it, and then pc depends on the chain again.
#define VM_REAL_JUMP() __asm__ volatile("")
#define CASE_JUMP(nr) { unsigned nr_ = (nr); \
    if (nr_ == 0) { VM_REAL_JUMP(); pc += pc[2]; } \
    else if (nr_ == 1) { VM_REAL_JUMP(); pc += pc[3]; } \
    else pc += pc[nr_ + 2]; }
#define getval(e) (((e)->n) >> SD)
#define isp(e) (((e)->n & 1) && !((e)->n & 2))
#define isnp(e) (((e).n & 1) && !((e).n & 2))
#define isint(e) (((e)->n & 3) == 0)
#define isptr(e) (((e)->n & 3) == 1)
#define isflt(e) (((e)->n & 3) == 2)
// Tag 11: char (5 October 2026, docs/2026-09-29_lui_dynamisch_notebook_plan.md
// §2). Payload like an int: SR(c) is the code. Arithmetic with a char gives
// an int; comparison happens on the payload.
#define ischr(e) (((e)->n & 3) == 3)
#define SLC(code) ((((long long)(code)) << SD) | 3)
#define copy(v) copyshift(v)

inline long long setflt(float val) {
    union { float f; uint32_t u; } conv;
    conv.f = val;
    return (((long long)conv.u) << SD) | 2;
}

inline float getflt(const Cell* c) {
    union { float f; uint32_t u; } conv;
    conv.u = (uint32_t)(((uint64_t)c->n) >> SD);
    return conv.f;
}

// A number as a float, for the float primitives (sin, sqrt, ftoa, fcmp, ...;
// vm/instr/float.c and opfloat/power in loop_support.h): a float stays
// itself, an int or char counts as its value, as in arithSlow. Until
// 14 October 2026 those read getflt blindly, and `sqrt 16` gave the bit pattern
// of 16 as a float (1.49736e-223).
inline float numflt(const Cell* c) {
    return isflt(c) ? getflt(c) : (float)getval(c);
}

// Slow paths of loadadd/inc/dec/ifltlv (5 October 2026). The dispatch loop
// tests only bit 1 (`v & 2`: tag 10 = float, and the then unused tag 11,
// see docs/2026-09-29_lui_dynamisch_notebook_plan.md §2.3); int (00) and
// pointer (01) stay on the fast path. Deliberately not inline, so that that path
// stays as small as before the test (measured on fib, see
// docs/performance_bevindingen.md). Tag 11 (char) computes as an int: char +
// int gives an int, comparison on the payload.
__attribute__((noinline)) long long fltAddLit(long long v, long lit) {
    if ((v & 3) == 3) return SL((v >> SD) + lit);
    Cell c; c.n = v;
    return setflt(getflt(&c) + (float)lit);
}
__attribute__((noinline)) bool fltLtLit(long long v, long lit) {
    if ((v & 3) == 3) return (v >> SD) < lit;
    Cell c; c.n = v;
    return getflt(&c) < (float)lit;
}
// Slow path of iadd/isub/imult/idiv/imod: at least one operand has
// bit 1 set (float, tag 10, or char, tag 11). With a float it computes in
// float (an int or char then counts as its value); otherwise (char with int or
// char) on the payloads, with an int as the result.
__attribute__((noinline)) long long arithSlow(char op, long long a, long long b) {
    if ((a & 3) == 2 || (b & 3) == 2) {
        Cell ca, cb; ca.n = a; cb.n = b;
        float f1 = isflt(&ca) ? getflt(&ca) : (float)(a >> SD);
        float f2 = isflt(&cb) ? getflt(&cb) : (float)(b >> SD);
        switch (op) {
            case '+': return setflt(f1 + f2);
            case '-': return setflt(f1 - f2);
            case '*': return setflt(f1 * f2);
            case '/': return setflt(f1 / f2);
            default:  return setflt(fmodf(f1, f2));
        }
    }
    long long x = a >> SD, y = b >> SD;
    switch (op) {
        case '+': return SL(x + y);
        case '-': return SL(x - y);
        case '*': return SL(x * y);
        case '/': return SL(x / y);
        default:  return SL(x % y);
    }
}

inline void printstack(const char* instr,long *start, long * end);
inline void printvalue(long v, int nl);
