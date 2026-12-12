// Part of vm.cpp: the global state (heap, stack, counters, parser, handlers) and the CAF table.
// Not a separate header: vm.cpp includes the parts in a fixed order (one
// translation unit), see vm.cpp and docs/2026-10-11_vm_uit_leesbare_bronnen_plan.md.

Cell *oldheap, *heap, *pheap, *end;
Cell* cur;
Cell* stack;
// Bumped from 6M to 24M cells (13 August 2026): sapl_compiler's own
// source grew past the old ceiling once try/catch was added, hitting
// "out of memory" when gen1 self-compiles it (see newparser/docs/
// parser_ama_sync_plan.md's Gat 2 section for the full diagnosis --
// confirmed a capacity limit, not a leak: with more headroom the same
// self-compile finishes in 6 GC cycles instead of exhausting the old
// heap). Still modest (24M cells * 8 bytes * 2 for the copying GC's
// heap+oldheap ~= 384MB).
//
// COUPLING (15 sep 2026): a single object can never legally need more
// cells than `heapsize` itself, so this must stay well under 2^28
// (268,435,455) -- simtypes.h's `Admin.size` bitfield is only 28 bits
// wide, and a value that overflows IT repeats today's exact bug
// (silent wraparound at allocation, then an unbounded copy loop in
// copyshift() once gcollect() touches the object). 24M has over 10x
// headroom; re-check this comment before any future bump gets
// anywhere close to 268M.
#ifndef HEAPSIZE_CELLS
#define HEAPSIZE_CELLS 24000000
#endif
#ifdef HEAP_GROW
int heapsize = HEAP_GROW;   // the initial size; grows up to HEAPSIZE_CELLS (heap.h, heapGrow)
#else
int heapsize = HEAPSIZE_CELLS;
#endif
int nrgc = 0;
// Aggregated execution stats, for comparing codegen from different
// compilers on the same source (parser.ama vs sapl_compiler/newparser) -
// see docs/sapl_compiler_gebruik.md. Reset/printed in main(), incremented
// via the `next` macro (instrCount, every dispatch) and at the
// call/tailcall/create/ccreate labels below.
long instrCount = 0;
long callCount = 0;
long createCount = 0;
// Profile per instruction address (make rs-driver-prof, 10 October 2026): how
// often each instruction ran, summed per function at the end via
// function_table (also for loaded chunks). A measure of the time per
// Sapl function, without costs in the ordinary builds.
uint32_t* g_pcHist = NULL;
long g_pcHistN = 0;
Parser parser;
int* calls;
char** functions;
const char** strings;
HandlerFrame hstack[100];
int hsp = 0;

// CAF table (7 October 2026, docs/2026-10-07_repl_in_sapl_plan.md §4.0): the
// shared thunks of `name =: expr`. The prologue puts them here with `setcaf k`,
// `pushcaf k` reads them; the GC copies them as roots. Until then they were
// at the bottom of the stack, which only works as long as every run starts afresh (in
// one run that never ends, the REPL in Sapl, the frames of the
// loop are there).
struct CafTable {
    Cell* cells = NULL;
    long count = 0;   // slots 0 .. count-1 are in use (GC roots)
    long cap = 0;
};
CafTable cafTab;

__attribute__((noinline)) void cafTableGrow(CafTable& t, long need) {
    long cap = t.cap ? t.cap : 64;
    while (cap < need) cap *= 2;
    Cell* c = new Cell[cap];
    for (long i = 0; i < t.count; i++) c[i] = t.cells[i];
    for (long i = t.count; i < cap; i++) c[i].n = 0;
    delete[] t.cells;
    t.cells = c;
    t.cap = cap;
}

inline void cafTableSet(CafTable& t, long k, Cell v) {
    if (k >= t.cap) cafTableGrow(t, k + 1);
    for (long i = t.count; i < k; i++) t.cells[i].n = 0;
    t.cells[k] = v;
    if (k >= t.count) t.count = k + 1;
}
