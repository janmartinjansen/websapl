// Implementation for debugger/debug_checks.h -- textually included from
// vm.cpp, only compiled in when DEBUG_CHECKS is defined (vm/variant/debug.h; self-guarded below,
// same pattern as the header). See
// docs/2026-09-09_vm_trace_debugger_en_ai_diagnose_plan.md.
//
// Two dump paths, deliberately different in what they're allowed to do:
//
//  - debug_dump_raw_from_signal(): runs INSIDE a SIGSEGV/SIGABRT/SIGBUS
//    handler. Only async-signal-safe-ish operations: no malloc, no stdio
//    (FILE* buffering takes locks), no heap dereference (the corrupt pointer
//    that caused the crash is exactly what we must not follow). snprintf()
//    into a fixed stack buffer + write() is the one pragmatic relaxation --
//    not POSIX-guaranteed async-signal-safe, but the common practical choice
//    for small crash handlers (see plan par.2.3). getNameForLabel() and
//    printvalue() are never called here.
//
//  - debug_dump_rich(): runs on the normal call stack (Layer-1 invariant
//    violation, or the SIGALRM hang flag checked synchronously in
//    debug_tick() -- never inside the SIGALRM handler itself). Free to use
//    stdio and parser.getNameForLabel(). Still never dereferences a heap
//    pointer from a ring-buffer record (those are historical raw values;
//    the heap may have moved under a GC since) -- tags are decoded, cells
//    are not followed. See plan par.3/par.9's finding table for why this
//    matters: a bad pointer is typically written long before the
//    instruction that dereferences (and crashes on) it.

#ifdef DEBUG_CHECKS

#include <csignal>
#include <unistd.h>
#include <fcntl.h>
#include <cstdio>
#include <cstdlib>
#include <cstring>

static TraceRecord trace_ring[TRACE_RING_SIZE];
static long trace_ring_write_pos = 0;
static long trace_ring_total = 0;

static volatile sig_atomic_t debug_hang_flag = 0;
static int debug_crash_fd = -1;   // pre-opened at install time -- never open() inside the handler's hot path if avoidable
static char debug_crash_trace_path[512] = "jmvm-crash-trace.txt";
static char debug_altstack[65536];

// The names of the opcodes and of the _AUX subcodes come from the
// instruction table (vm/instructions.tab). Until 12 October 2026 there was an
// own list aux_names here, with a fixed count and an exception for FORCE.
#include "../vm/gen/names.inc"

static const char* trace_opname(const TraceRecord& r) {
    if (r.opcode == _AUX) return (r.aux >= 0 && r.aux < JMVM_NUM_AUX) ? jmvm_aux_names[r.aux] : "?";
    return (r.opcode >= 0 && r.opcode < JMVM_NUM_OPCODES) ? jmvm_op_names[r.opcode] : "?";
}

// ---- full trace to disk (plan par.2.2/par.8: opt-in, JMVM_TRACE_JSON_PATH,
// for small targeted repros -- NOT the always-on ring buffer above, which
// stays bounded regardless of program size). Feeds the replay viewer in
// debugger/viewer/trace_viewer.html.
static FILE* debug_json_file = NULL;
static long  debug_json_max = 2000000;   // safety cap -- this path is not meant for full benchmark-scale runs, see plan par.2.2
static long  debug_json_written = 0;
static int   debug_json_capped_warned = 0;

static const char* debug_tag_name(long long n) {
    switch (n & 3) {
        case 0: return "int";
        case 1: return "ptr";
        case 2: return "flt";
        case 3: return "chr";  // char, tag 11 (5 oktober 2026)
        default: return "?";
    }
}

// Pure arithmetic, matches simtypes.h's getval/getp/getflt macros -- never
// dereferences the pointer it decodes.
// A "ptr"-tagged Cell's payload is a real process virtual address shifted
// left by SD (see simtypes.h's setp/getp: setp((Cell*)e) = ((uintptr_t)e <<
// SD) | 1), not a heap-relative index -- decode it the same way getp() does,
// then report it relative to the *current* heap/oldheap base for
// readability. That base can differ from the one in effect when the record
// was captured if a GC ran since (gcollect() swaps heap/oldheap) -- the
// offset shown is therefore a best-effort approximation at dump time, not a
// guaranteed-accurate historical value. Never dereferences p itself.
static Cell* debug_decode_ptr(long long n) {
    return (Cell*)(((uintptr_t)(unsigned long long)n) >> SD);
}

static void debug_format_top(char* buf, size_t bufsize, long long n) {
    switch (n & 3) {
        case 0:
            snprintf(buf, bufsize, "int %lld", (long long)(n >> SD));
            break;
        case 1: {
            Cell* p = debug_decode_ptr(n);
            if (p >= heap && p < heap + heapsize)
                snprintf(buf, bufsize, "ptr heap+%lld", (long long)(p - heap));
            else if (p >= oldheap && p < oldheap + heapsize)
                snprintf(buf, bufsize, "ptr oldheap+%lld", (long long)(p - oldheap));
            else
                snprintf(buf, bufsize, "ptr OUT-OF-RANGE %p", (void*)p);
            break;
        }
        case 2: {
            union { float f; uint32_t u; } conv;
            conv.u = (uint32_t)(((unsigned long long)n) >> SD);
            snprintf(buf, bufsize, "flt %g", conv.f);
            break;
        }
        case 3:
            snprintf(buf, bufsize, "chr %lld", (long long)(n >> SD));
            break;
        default:
            snprintf(buf, bufsize, "raw 0x%llx", (unsigned long long)n);
    }
}

// JSON-lines writer for the full-trace-to-disk path (opt-in,
// JMVM_TRACE_JSON_PATH). Not signal-context: normal stdio + name
// resolution allowed. Called from debug_tick() for every instruction while
// enabled, so kept cheap relative to what it buys (one fprintf, no per-field
// allocation); the debug_json_max cap exists specifically because
// getNameForLabel() is an up-to-20000-entry linear scan -- fine for a small
// repro's instruction count, not for a full benchmark run.
static void debug_json_close() {
    if (debug_json_file) { fclose(debug_json_file); debug_json_file = NULL; }
}

static void debug_json_write_record(long idx, const TraceRecord& r) {
    if (!debug_json_file) return;
    if (debug_json_written >= debug_json_max) {
        if (!debug_json_capped_warned) {
            fprintf(stderr, "jmvm trace: JMVM_TRACE_JSON_MAX (%ld) reached -- "
                             "no further JSON trace records written (ring buffer and crash/hang detection keep running normally)\n",
                    debug_json_max);
            debug_json_capped_warned = 1;
        }
        return;
    }
    const char* opname = trace_opname(r);
    char* fname = parser.getNameForLabel((int)r.pc_offset);
    fprintf(debug_json_file,
            "{\"i\":%ld,\"pc\":%ld,\"op\":\"%s\",\"sp\":%ld,\"hv\":%ld,\"csp\":%ld,\"mark\":%ld,\"nrgc\":%d,",
            idx, r.pc_offset, opname, r.sp_idx, r.hv_idx, r.csp_idx, r.mark_idx, r.nrgc);
    switch (r.top_raw & 3) {
        case 0:
            fprintf(debug_json_file, "\"top\":{\"tag\":\"int\",\"value\":%lld}", (long long)(r.top_raw >> SD));
            break;
        case 1: {
            Cell* p = debug_decode_ptr(r.top_raw);
            if (p >= heap && p < heap + heapsize)
                fprintf(debug_json_file, "\"top\":{\"tag\":\"ptr\",\"space\":\"heap\",\"offset\":%lld}", (long long)(p - heap));
            else if (p >= oldheap && p < oldheap + heapsize)
                fprintf(debug_json_file, "\"top\":{\"tag\":\"ptr\",\"space\":\"oldheap\",\"offset\":%lld}", (long long)(p - oldheap));
            else
                fprintf(debug_json_file, "\"top\":{\"tag\":\"ptr\",\"space\":\"out-of-range\",\"offset\":%lld}", (long long)(uintptr_t)p);
            break;
        }
        case 2: {
            union { float f; uint32_t u; } conv;
            conv.u = (uint32_t)(((unsigned long long)r.top_raw) >> SD);
            fprintf(debug_json_file, "\"top\":{\"tag\":\"flt\",\"value\":%g}", conv.f);
            break;
        }
        case 3: {
            fprintf(debug_json_file, "\"top\":{\"tag\":\"chr\",\"value\":%lld}", (long long)(r.top_raw >> SD));
            break;
        }
        default:
            fprintf(debug_json_file, "\"top\":{\"tag\":\"raw\",\"value\":%lld}", r.top_raw);
    }
    if (fname) fprintf(debug_json_file, ",\"fn\":\"%s\"}\n", fname);
    else fprintf(debug_json_file, ",\"fn\":null}\n");
    debug_json_written++;
}

// ---- raw, signal-context-safe dump ----

static void debug_write_all(int fd, const char* buf, size_t len) {
    size_t off = 0;
    while (off < len) {
        ssize_t w = write(fd, buf + off, len - off);
        if (w <= 0) return;
        off += (size_t)w;
    }
}

static void debug_dump_raw_from_signal(int sig) {
    char line[256];
    int n;

    n = snprintf(line, sizeof(line),
        "\n=== jmvm crash trace (signal %d) ===\n"
        "trace_ring_total=%ld (showing last %d)\n"
        "runswitch-debug build (variant debug) -- reproduce under runswitch-debug if this came from run/runfast\n",
        sig, trace_ring_total,
        (int)(trace_ring_total < TRACE_RING_SIZE ? trace_ring_total : TRACE_RING_SIZE));
    debug_write_all(2, line, (size_t)n);
    debug_write_all(debug_crash_fd, line, (size_t)n);

    long shown = trace_ring_total < TRACE_RING_SIZE ? trace_ring_total : TRACE_RING_SIZE;
    long start = trace_ring_total - shown;
    for (long i = 0; i < shown; i++) {
        long idx = (start + i) & TRACE_RING_MASK;
        TraceRecord& r = trace_ring[idx];
        char topbuf[64];
        debug_format_top(topbuf, sizeof(topbuf), r.top_raw);
        const char* opname = trace_opname(r);
        n = snprintf(line, sizeof(line),
            "[pc=%-7ld] %-12s sp=%-8ld hv=%-8ld csp=%-6ld mark=%-8ld nrgc=%-4d top: %s\n",
            r.pc_offset, opname, r.sp_idx, r.hv_idx, r.csp_idx, r.mark_idx, r.nrgc, topbuf);
        debug_write_all(2, line, (size_t)n);
        debug_write_all(debug_crash_fd, line, (size_t)n);
    }
    if (debug_json_file) {
        const char* json_note =
            "note: JMVM_TRACE_JSON_PATH was set, but its trace file is empty/truncated after "
            "this crash by design (this handler calls _exit(), which skips the atexit-based "
            "flush) -- the trace above, not the .jsonl file, is the crash record.\n";
        debug_write_all(2, json_note, strlen(json_note));
        debug_write_all(debug_crash_fd, json_note, strlen(json_note));
    }
    const char* footer = "=== end crash trace ===\n";
    debug_write_all(2, footer, strlen(footer));
    debug_write_all(debug_crash_fd, footer, strlen(footer));
}

static void debug_sigsegv_handler(int sig) {
    debug_dump_raw_from_signal(sig);
    _exit(128 + sig);
}

static void debug_sigalrm_handler(int sig) {
    (void)sig;
    debug_hang_flag = 1;   // no I/O here -- picked up synchronously in debug_tick()
}

// ---- rich, non-signal-context dump ----

static void debug_dump_rich(const char* reason, long* pc, long* program,
                             Cell* sp, Cell* hv, Cell* mark, Cell* csp, Cell* cstack) {
    FILE* f = fopen(debug_crash_trace_path, "w");
    FILE* outs[2] = { stderr, f };

    for (int oi = 0; oi < 2; oi++) {
        FILE* out = outs[oi];
        if (!out) continue;
        fprintf(out, "\n=== jmvm debug trace: %s ===\n", reason);
        fprintf(out, "current: pc_offset=%ld sp=%ld hv=%ld csp=%ld mark=%ld nrgc=%d\n",
                pc - program, (long)(sp - stack), (long)(hv - stack), (long)(csp - cstack), (long)(mark - stack), nrgc);
        char* fname = parser.getNameForLabel((int)(pc - program));
        fprintf(out, "current function: %s\n", fname ? fname : "?");
        fprintf(out, "trace_ring_total=%ld (showing last %d)\n",
                trace_ring_total, (int)(trace_ring_total < TRACE_RING_SIZE ? trace_ring_total : TRACE_RING_SIZE));

        long shown = trace_ring_total < TRACE_RING_SIZE ? trace_ring_total : TRACE_RING_SIZE;
        long start = trace_ring_total - shown;
        for (long i = 0; i < shown; i++) {
            long idx = (start + i) & TRACE_RING_MASK;
            TraceRecord& r = trace_ring[idx];
            char topbuf[64];
            debug_format_top(topbuf, sizeof(topbuf), r.top_raw);
            const char* opname = trace_opname(r);
            char* rfname = parser.getNameForLabel((int)r.pc_offset);
            fprintf(out, "[pc=%-7ld] %-12s sp=%-8ld hv=%-8ld csp=%-6ld mark=%-8ld nrgc=%-4d top: %-20s fn=%s\n",
                    r.pc_offset, opname, r.sp_idx, r.hv_idx, r.csp_idx, r.mark_idx, r.nrgc, topbuf,
                    rfname ? rfname : "?");
        }
        fprintf(out, "=== end debug trace (see also %s) ===\n", debug_crash_trace_path);
        fflush(out);
    }
    if (f) fclose(f);
}

// ---- per-instruction hook ----

void debug_tick(long* pc, long* program, Cell* sp, Cell* hv, Cell* mark, Cell* csp, Cell* cstack) {
    TraceRecord& r = trace_ring[trace_ring_write_pos & TRACE_RING_MASK];
    r.pc_offset = pc - program;
    r.opcode    = (int)*pc;
    r.aux       = (r.opcode == _AUX) ? (int)pc[1] : -1;
    r.sp_idx    = sp - stack;
    r.hv_idx    = hv - stack;
    r.mark_idx  = mark - stack;
    r.csp_idx   = csp - cstack;
    r.nrgc      = nrgc;
    r.top_raw   = (sp >= stack - 1) ? sp->n : 0;
    trace_ring_write_pos++;
    trace_ring_total++;

    if (debug_json_file) debug_json_write_record(trace_ring_total - 1, r);

    // Layer 1: stack-bounds invariant. stack-1 is the legitimate empty-stack
    // sentinel (run() starts sp there, see vm.cpp's "Cell* sp = stack-1") --
    // only underflow past that, or overflow past stacksize, is a violation.
    if (sp < stack - 1 || sp >= stack + stacksize) {
        debug_dump_rich("stack-bounds-violation", pc, program, sp, hv, mark, csp, cstack);
        exit(1);
    }

    // Write-time tag check (plan par.3): a corrupt heap pointer is typically
    // written many instructions (often across a GC cycle or more, see
    // par.4's nrgc field) before it is dereferenced and segfaults -- by then
    // the ring buffer's tail no longer contains the guilty instruction, only
    // the victim. Catching it here, the instruction after it first becomes
    // top-of-stack, turns that into an immediate, precise diagnosis instead.
    // Deliberately generalized to one hook (this tick) rather than a check
    // at every STORE/UPDATE/CCREATE case handler individually, matching
    // Fase 1's single-insertion-point approach: this doesn't catch a bad
    // pointer immediately if it is buried in a stack slot other than the
    // current top without ever being loaded back to top, but it is a
    // correspondingly smaller, lower-risk change than threading a check
    // through the dispatch switch (see the Fase 1 session notes for why
    // that was deferred past Fase 0+1 in the first place). Pure arithmetic,
    // no dereference -- matches debug_format_top()'s decoding, never follows
    // the pointer itself.
    if ((r.top_raw & 3) == 1) {
        Cell* p = debug_decode_ptr(r.top_raw);
        bool in_heap    = (p >= heap    && p < heap    + heapsize);
        bool in_oldheap = (p >= oldheap && p < oldheap + heapsize);   // mid-GC-cycle pointers can legitimately still point into from-space
        if (!in_heap && !in_oldheap) {
            debug_dump_rich("invalid-heap-pointer", pc, program, sp, hv, mark, csp, cstack);
            exit(1);
        }
    }

    if (debug_hang_flag) {
        debug_dump_rich("hang-timeout (SIGALRM)", pc, program, sp, hv, mark, csp, cstack);
        exit(1);
    }
}

void debug_install_signal_handlers() {
    const char* env_path = getenv("JMVM_CRASH_TRACE_PATH");
    if (env_path) snprintf(debug_crash_trace_path, sizeof(debug_crash_trace_path), "%s", env_path);
    debug_crash_fd = open(debug_crash_trace_path, O_WRONLY | O_CREAT | O_TRUNC, 0644);

    const char* json_path = getenv("JMVM_TRACE_JSON_PATH");
    if (json_path) {
        debug_json_file = fopen(json_path, "w");
        if (!debug_json_file) fprintf(stderr, "jmvm trace: could not open JMVM_TRACE_JSON_PATH=%s for writing\n", json_path);
        const char* max_env = getenv("JMVM_TRACE_JSON_MAX");
        if (max_env) debug_json_max = atol(max_env);
        atexit(debug_json_close);   // normal termination (STOP) doesn't go through debug_dump_*, so flush explicitly
    }

    stack_t ss;
    ss.ss_sp = debug_altstack;
    ss.ss_size = sizeof(debug_altstack);
    ss.ss_flags = 0;
    sigaltstack(&ss, NULL);

    struct sigaction sa;
    sa.sa_handler = debug_sigsegv_handler;
    sigemptyset(&sa.sa_mask);
    sa.sa_flags = SA_ONSTACK | SA_RESETHAND;  // reset to default after firing: a repeat crash inside the handler falls through instead of looping
    sigaction(SIGSEGV, &sa, NULL);
    sigaction(SIGABRT, &sa, NULL);
    sigaction(SIGBUS, &sa, NULL);   // macOS/BSD raise SIGBUS for some bad-access cases where Linux raises SIGSEGV

    struct sigaction sa_alrm;
    sa_alrm.sa_handler = debug_sigalrm_handler;
    sigemptyset(&sa_alrm.sa_mask);
    sa_alrm.sa_flags = 0;
    sigaction(SIGALRM, &sa_alrm, NULL);
}

void debug_arm_hang_timer(int seconds) {
    if (seconds > 0) alarm((unsigned int)seconds);
}

#endif
