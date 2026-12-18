// Part of vm.cpp: what the dispatch loop needs around it: debug, float macros, next, run state.
// Not a separate header: vm.cpp includes the parts in a fixed order (one
// translation unit), see vm.cpp and docs/2026-10-11_vm_uit_leesbare_bronnen_plan.md.

#include "printdebug.cpp"
#include "../debugger/debug_checks.h"
#include "../debugger/trace.cpp"

#define power(sp) {	        \
    float f2 = numflt(sp);  \
    sp--;                   \
    float f1 = numflt(sp);  \
    sp->n = setflt(powf(f1, f2)); \
    top = *sp;              \
}


#define opfloat(sp,op) {	\
    float f = numflt(sp);   \
    sp->n = setflt(op(f));  \
    top = *sp;              \
}


// showstack macro definition (empty by default for performance)

// `next`: to the next instruction, per the variant's form
// (VM_NEXT in vm/dispatch_goto.h or vm/dispatch_switch.h). Only
// defined here, after the system headers: `next` is also a name in <iterator>.
#define next VM_NEXT

// makeCode() rewrites CALL/TAILCALL targets in `program[]` from relative
// offsets to absolute pointers, in place, and is NOT idempotent (a second
// pass reinterprets the already-converted pointer as if it were still an
// offset -- garbage). This used to be guarded by a single global bool
// (`addressesSet`) that was set back to 0, not 1, after use, so the guard
// never actually fired -- dormant until run() was called more than once in
// the same process (previously never happened: exactly one program array,
// one run() call, one process, always). Track per-array instead, since a
// second DIFFERENT array (e.g. a freshly compiled program loaded while a
// resident compiler's array stays live) still needs its own one-time pass.
std::set<CodeWord*> codeAddressesSet;

// Continuing on a persistent image (notebook plan §6.2, repl-host): normally
// these are at their defaults and run() is exactly as always. With
// run_continue run() keeps the heap (cur/end) and uses run_stack
// (the CAFs are in a table of their own since 7 October 2026, cafTab); run_entry is
// the starting point and run_makecode_from the start of newly loaded code (those
// arrays are not in codeAddressesSet). Only read at the start.
// CLI & quiet mode state (toolchain v2, 3 December 2026)
int g_vmQuiet = 0;
int g_vmStatsStderr = 0;
int g_vmExitCode = 0;
int g_progArgc = 0;
char** g_progArgv = NULL;

struct RunContinue {
    int active = 0;
    Cell* stack = NULL;     // the image's own stack (stacksize + 1 cells)
    long entry = 0;         // start offset
    long makecode_from = 0; // newly loaded code starts here
};
RunContinue run_continue;

#define MAX_OPEN_FILES 32
FILE* open_files[MAX_OPEN_FILES] = { NULL };

// syscall 9, `sysClock k` (2 December 2026): the clock. k = 0: wall-clock
// time in microseconds since 1970-01-01 UTC; 1: CPU time of this process in
// microseconds; 2: a monotonic timer in microseconds (for measuring
// intervals, any starting point); 3: the local offset from UTC in seconds,
// now. Any other k: -1. In wasm Emscripten maps these to the browser's
// clock (Date.now, performance.now); CPU time there is the elapsed time.
static long long vmClock(long long k) {
    struct timespec ts;
    if (k == 0) {
        if (clock_gettime(CLOCK_REALTIME, &ts) != 0) return -1;
    } else if (k == 1) {
        if (clock_gettime(CLOCK_PROCESS_CPUTIME_ID, &ts) != 0) return -1;
    } else if (k == 2) {
        if (clock_gettime(CLOCK_MONOTONIC, &ts) != 0) return -1;
    } else if (k == 3) {
        time_t t = time(NULL);
        struct tm lt;
#ifdef _WIN32
        if (localtime_s(&lt, &t) != 0) return 0;
        return (long long)-_timezone + (lt.tm_isdst > 0 ? 3600 : 0);
#else
        if (localtime_r(&t, &lt) == NULL) return 0;
        return (long long)lt.tm_gmtoff;
#endif
    } else {
        return -1;
    }
    return (long long)ts.tv_sec * 1000000LL + ts.tv_nsec / 1000;
}

// The work directory of this REPL-in-Sapl session (`lookup "@workdir"`): where the
// program writes its files per line. Natively the VM makes a directory of its own per process
// on the first lookup "@workdir" (two sessions at once
// would otherwise overwrite each other's files); in wasm every
// instance has a file system of its own and it stays repl_sapl/gen. Until
// 11 October 2026 only with -DLOAD_CODE_EXPERIMENT (rs-driver,
// run-loadcode, wasm); now in every build.
std::string g_workDir = "repl_sapl/gen";
void rsMakeWorkDir();
// After a caught vmFault (see there) runLoop continues in this handler
// instead of starting a new run; -1: none.
static int vmResumeFrame = -1;

// Pausing at readLine (7 October 2026, step 6 of the REPL in Sapl,
// docs/2026-10-07_repl_in_sapl_plan.md): in a web worker a running
// wasm program cannot wait for input blocking. With g_pauseOnReadLine
// (only jmvm_rs_start turns it on) readLine without a ready
// line saves the registers and run() returns; jmvm_rs_feed prepares the line
// and resumes runLoop exactly there (the syscall is executed again).
int g_pauseOnReadLine = 0;
static char g_feedBuf[65536];
static int g_feedReady = 0;
struct VmPause { int active; CodeWord* pc; Cell* sp; Cell* csp; Cell* hv; Cell* mark; long long topn; };
static VmPause vmPause = {0, NULL, NULL, NULL, NULL, NULL, 0};

// Continuation code for `evalap n` in an oversaturated call (18 October 2026,
// docs/2026-10-17_vm_architectuur_en_instructieset_analyse.md, §3.1.C): chunk k
// is `evalap k; return 0`. After the call k arguments of its own are still
// below the result; evalap k counts exactly those. The return to this chunk
// sets hv to the base of the original evalap, so that `return 0` leaves the
// final result at base + 1 and then returns to the instruction after the
// original evalap. Prepared once, per form.
#define EVALAP_CHUNK_MAX 64
__attribute__((noinline)) CodeWord* makeEvalapChunks(void** dispatch_table) {
    CodeWord* s = new CodeWord[4 * EVALAP_CHUNK_MAX + 1];
    for (int k = 1; k <= EVALAP_CHUNK_MAX; k++) {
        CodeWord* d = s + 4 * (k - 1);
        d[0] = EVALAP; d[1] = k; d[2] = IRETURN; d[3] = 0;
    }
    s[4 * EVALAP_CHUNK_MAX] = LAST;
    makeCode(s, dispatch_table);
    return s;
}

__attribute__((noinline, cold)) void evalapTooMany(long k) {
    vmFault("evalap: %ld arguments left after an oversaturated call (max %d)", k, EVALAP_CHUNK_MAX);
    fprintf(stderr, "evalap: %ld arguments left after an oversaturated call (max %d)\n", k, EVALAP_CHUNK_MAX);
    exit(1);
}

// Check of the call stack (cstack) and the stack, before every place that puts a
// frame on the call stack (18 October 2026,
// docs/2026-10-17_vm_architectuur_en_instructieset_analyse.md, §3.1.E.1).
// Without this check a deep chain of thunks and deep recursion without
// allocation gave a segfault instead of a catchable stack overflow: sp was
// only checked at an allocation and when evaluating a thunk,
// csp nowhere.
__attribute__((noinline, cold, noreturn)) void vmCallStackOverflow(long depth) {
    vmFault("stack overflow");
    printf("stack overflow! csp-cstack=%ld, stacksize=%ld\n", depth, (long)stacksize);
    exit(0);
}
#ifndef VM_STACK_CHECK
#define VM_STACK_CHECK \
    if (__builtin_expect(csp > cspLimit, 0)) vmCallStackOverflow((long)(csp - cstack)); \
    if (__builtin_expect(sp > spLimit, 0)) vmStackOverflow(sp);
#endif
