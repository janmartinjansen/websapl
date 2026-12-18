// Part of vm.cpp: the stack, the copying GC and creating heap objects and strings.
// Not a separate header: vm.cpp includes the parts in a fixed order (one
// translation unit), see vm.cpp and docs/2026-10-11_vm_uit_leesbare_bronnen_plan.md.

// Was 5000000: sapl_compiler's own source (flattened via
// sapl_compiler/tools/flatten_self_source.sh) grew past what fit in the
// default GOTO/switch dispatch's VM stack -- gen1 (sapl_compiler/saplcomp.jmvm)
// self-hosting-compiling its own current (~4478-line) source hit
// "stack overflow! sp-stack=4500003, stacksize=5000000" (11 sep 2026), where
// the same input compiled fine on 2 sep at ~4453 lines. Verified 20000000
// clears this specific input with room to spare; bumped here for all
// variants since sapl_compiler's source keeps growing and will hit this
// ceiling again -- revisit if it does.
// Overridable (-Dstacksize=...) for the experimental builds
// `runfast-big`/`run-loadcode` (repl_sapl/, 7 October 2026).
#ifndef stacksize
#define stacksize 20000000
#endif

char pstackon = 1;

// Forward address is now part of description field
inline void copyshift(Cell* p) {
  Cell *t = getp(p);
#ifndef GC_KEEP_INDIRECTIONS
	// Skip indirections (20 November 2026, like sapl2c's rt.h): an
	// evaluated thunk is a BOXED with its value in t[1] (_boxvalue).
	// The reference now points directly to that value (also an int or
	// char) and the BOXED itself is not copied. A BOXED thus never becomes
	// FORWARD. Everywhere a BOXED can be, an ordinary value can be as well
	// (eval, force, get). See docs/2026-11-19_sapl2c_tegen_clean_profiel.md §9-10.
	while (t->admin.type == BOXED) {
		p->n = t[1].n;
		if (!isp(p)) return;
		t = getp(p);
	}
#endif
	Cell *tmp = pheap, *tt = t;
	if (t->admin.type != FORWARD) {
		// `i` was `short` until 15 sep 2026 -- overflowed for any object
		// needing >32,767 cells, well within the now-widened admin.size's
		// range (see simtypes.h's Admin comment for the full story).
		for (int i=0;i < tt->admin.size;i++) {*(pheap++) = *(t++); }
    p->n  = setp(tmp);
		tt->n = ((p->n)<< 8) + FORWARD;
	}
	else {
		p->n = (t->n) >> 8;
	}
}

inline void copyheap() {
	Cell* h = heap;
	while (h < pheap) {
	    if (h->admin.type != STR) {
		    Cell *t =h;
            // Same `short i` overflow class as copyshift() above, not yet
            // empirically triggered (needs a >32,767-cell non-STR object)
            // but fixed alongside it on the same reasoning.
            for (int i=1;i < h->admin.size;i++) {
                t++;
                if (isp(t)) copy(t);
            }
        }
		h +=  h->admin.size;
	}
}

// The fault paths separate and not inline: gcollect and createElems are inlined
// everywhere in the dispatch loop, and extra code there cost measurably.
__attribute__((noinline, cold, noreturn)) void vmOutOfMemory() {
    cur = pheap;
    vmFault("out of memory");
    printf("out of memory\n");
    exit(0);
}

__attribute__((noinline, cold, noreturn)) void vmStackOverflow(Cell* sp) {
    vmFault("stack overflow");
    printf("stack overflow! sp-stack=%ld, stacksize=%ld\n", (long)(sp - stack), (long)stacksize);
    exit(0);
}

// One copying pass: from `heap` to `oldheap`, and the two swap.
inline void gcCopy(Cell *sp) {
	Cell* p = stack;
	Cell *tmpheap;
	tmpheap = oldheap;
	oldheap = heap;
	heap = tmpheap;
	end = heap + heapsize;
	pheap = heap;
	while (p <= sp) {
		if (isp(p)) copy(p);
		p++;
	}
	for (long k = 0; k < cafTab.count; k++)
		if (isp(cafTab.cells + k)) copy(cafTab.cells + k);
	copyheap();
}

#ifdef HEAP_GROW
// Growing heap (experiment, 31 October 2026, docs/2026-10-31_groeiende_heap_proef.md):
// the heap starts with HEAP_GROW cells per semispace. If after a GC more than
// 1/HEAP_THRESHOLD of the space is live (plus what the caller needs),
// it becomes HEAP_FACTOR times as large (at least double, at most
// HEAPSIZE_CELLS): create the empty semispace again in the new size,
// copy into it once more, and renew the other one too. Growing happens
// a few times per run (doubling), so that second copy costs little.
#ifndef HEAP_THRESHOLD
#define HEAP_THRESHOLD 3
#endif
#ifndef HEAP_FACTOR
#define HEAP_FACTOR 4
#endif
int nrGrow = 0;
// Native with mmap/munmap: with new[]/delete[] macOS did not return the freed
// semispaces (gen1: max RSS 847 MB against 474 MB with the fixed heap).
#if defined(__EMSCRIPTEN__) || defined(_WIN32)
static Cell* heapNew(long n) { return new Cell[n]; }
static void heapFree(Cell* p, long n) { (void)n; delete[] p; }
#else
#include <sys/mman.h>
static Cell* heapNew(long n) {
	void* p = mmap(NULL, n * sizeof(Cell), PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANON, -1, 0);
	if (p == MAP_FAILED) vmOutOfMemory();
	return (Cell*) p;
}
static void heapFree(Cell* p, long n) { munmap(p, n * sizeof(Cell)); }
#endif
__attribute__((noinline, cold)) void heapGrow(Cell *sp, long needed) {
	long n = needed * HEAP_FACTOR;
	if (n < 2L * heapsize) n = 2L * heapsize;
	if (n > HEAPSIZE_CELLS) n = HEAPSIZE_CELLS;
	if (n <= heapsize) return;
#ifdef HEAP_SOFT
	// Soft limit: both semispaces already have the full size (the OS provides
	// a page only on first touch), only `end` moves.
	(void)sp;
	heapsize = (int) n;
	end = heap + heapsize;
	nrGrow++;
	return;
#endif
	long old = heapsize;
	heapFree(oldheap, old);
	oldheap = heapNew(n);
	heapsize = (int) n;
	gcCopy(sp);
	heapFree(oldheap, old);
	oldheap = heapNew(n);
	nrGrow++;
}
#endif

// The first two semispaces (main, jmvm_rs_start): with a growing heap
// via heapNew, so that heapFree can return them later.
#if defined(HEAP_GROW) && defined(HEAP_SOFT)
static Cell* heapNewStart(long n) { (void)n; return heapNew(HEAPSIZE_CELLS); }
#elif defined(HEAP_GROW)
static Cell* heapNewStart(long n) { return heapNew(n); }
#else
static Cell* heapNewStart(long n) { return new Cell[n]; }
#endif

inline void gcollect(Cell *sp, long need = 0) {
	gcCopy(sp);
#ifdef HEAP_GROW
	if (((pheap - heap) + need) * HEAP_THRESHOLD > heapsize) heapGrow(sp, (pheap - heap) + need);
#endif
	if (end - pheap < need + 12) vmOutOfMemory();
	cur = pheap;
	nrgc++;
}

// Every allocator first sets the whole admin word to 0 (`->n = 0`) and only
// then the separate bit fields. Not so until 27 September 2026: fields that an
// allocator did not set itself (`nrargs` in createCElems, `type_id`/`aux` in
// createElems) kept whatever was at that heap location before. On a fresh
// heap that is 0, but not after a GC or in a resident process (./repl-host,
// which reused the heap per run): `funcArity (lookup "Nil")` gave
// 134 instead of 0 there, and `[1] == [1]` (via __deepEq) a segfault.
// What returns a tagged value is `long long`, not `long` (31 October
// 2026): on wasm32 a long is 32 bits, and a heap address from 512 MB up
// (0x20000000, shifted by SD = 2) then became negative and, when stored in
// a Cell (64 bits), sign-extended: a broken pointer
// (`jmpt` read outside memory). Found with the growing heap
// (docs/2026-10-31_groeiende_heap_proef.md); with the fixed heap the
// upper part of the second semispace was already above that limit too.
inline long long createElems(Cell* sp, int size, char type) {
    if (stack + stacksize - sp < stacksize / 10) vmStackOverflow(sp);  // check on stacksize
	  if (cur > end - size - 1) gcollect(sp, size + 1);
    Cell* res = cur;
    cur -> n = 0;
    cur -> admin.size = size + 1;
    cur++ -> admin.type = type;
    for (int i = 0; i < size;i++) {cur++ -> n = (sp - size + i + 1) -> n; }
    return setp(res);
}

inline long long createArray(Cell* sp,int size) {
	if (cur > end - size - 1) gcollect(sp, size + 1);
    Cell* res = cur;
    cur -> n = 0;
    cur -> admin.size = size + 1;
    cur++ -> admin.type = RECORD;
    return setp(res);
}

inline long long createCElems(Cell* sp, int size, char type, unsigned short type_id, char constype) {
    if (stack + stacksize - sp < stacksize / 10) vmStackOverflow(sp);  // check on stacksize
	if (cur > end - size - 1) gcollect(sp, size + 1);
    Cell* res = cur;
    cur -> n = 0;
    cur -> admin.size = size + 1;
    cur -> admin.type_id = type_id;
    cur -> admin.aux = constype;
    cur++ -> admin.type = type;
    for (int i = 0; i < size;i++) {cur++ -> n = (sp - size + i + 1)->n; }
    return setp(res);
}

// Generic Packed Array operations for JMVM
inline long long arrayCreateStatic(Cell* sp, int elem_size, long s) {
    const char* ss = strings[s];
    int len = strlen(ss);
    int payload_bytes = len * elem_size;
    // +1 reserved byte for elem_size==1 (char/string) arrays guarantees a
    // trailing zero even when payload_bytes is an exact multiple of 8 (no
    // slack left over from the cell-rounding below) -- same bug/fix as
    // arrayCreateDynamic below (see its comment for the full story) and
    // createString further down; this one had the identical missing
    // reservation until now.
    int reserved_bytes = payload_bytes + (elem_size == 1 ? 1 : 0);
    // We need 1 Cell for the length metadata, and then payload Cells:
    int size = 1 + (reserved_bytes + 7) / 8;
    if (cur > end - size - 1) gcollect(sp, size + 1);
    Cell* res = cur;
    res->n = 0;
    res->admin.size = size + 1;
    res->admin.type = STR; // Use STR tag for compatibility with existing GC and print code
    res->admin.aux = elem_size;
    
    // First cell stores the exact length of the array in elements
    res[1].n = len;
    
    char* to = (char*) (res + 2);
    memcpy(to, ss, payload_bytes);
    if (elem_size == 1) {
        to[payload_bytes] = '\0';
    }
    cur += (size + 1);
    return setp(res);
}

inline long long arrayCreateDynamic(Cell* sp, int elem_size) {
    long len = SR(sp->n); // size in elements is on top of stack
    int payload_bytes = len * elem_size;
    // +1 reserved byte for elem_size==1 (char/string) arrays guarantees a
    // trailing zero even when payload_bytes is an exact multiple of 8 (no
    // slack left over from the cell-rounding below). Without it, filling
    // every byte via `update` (as strcat/serialize-style string building
    // does) leaves the array with no null terminator at all, and anything
    // reading it as a C string (writeFile's strlen(), vm.cpp:1105) walks
    // into whatever adjacent heap memory follows -- found via
    // sapl_compiler/parser.cfp's Case/ADT bridge test (9 aug 2026): garbage
    // bytes appended past the real serialized text once it happened to hit
    // that alignment. arrayCreateStatic already reserves this byte
    // (`to[payload_bytes] = '\0'` below); this mirrors it for the dynamic
    // (strcreate/update-built) case.
    int reserved_bytes = payload_bytes + (elem_size == 1 ? 1 : 0);
    int size = 1 + (reserved_bytes + 7) / 8;
    if (cur > end - size - 1) gcollect(sp, size + 1);
    Cell* res = cur;
    res->n = 0;
    res->admin.size = size + 1;
    res->admin.type = STR;
    res->admin.aux = elem_size;

    // First cell stores the exact length of the array in elements
    res[1].n = len;

    char* to = (char*) (res + 2);
    memset(to, 0, (size - 1) * 8);
    cur += (size + 1);
    return setp(res);
}

// A string of exactly `len` bytes (may contain null bytes: readFile of
// a binary file, 9 October 2026). createString below for a
// C string.
inline long long createStringN(Cell* sp, const char* str, long len) {
    long payload_bytes = len * 1;
    // Reserved-terminator-byte fix, same bug as arrayCreateStatic/
    // arrayCreateDynamic above (see arrayCreateDynamic's comment) --
    // createString had the identical missing reservation, undiscovered
    // until now because it specifically needs a readLine'd string whose
    // length is an exact multiple of 8: found 18 August 2026 via
    // sapl_compiler's new --emit=<stage> flag, where an outfile path of
    // exactly that length (e.g. "sapl_compiler/voorbeeld_sort/
    // sort.cfp_strictness", 48 chars) got a stray '\r' byte appended to
    // its filename on disk. Root cause: `to[len] = '\0'` below landed one
    // byte past the allocated cell (no slack when payload_bytes is a
    // multiple of 8), silently overwritten by whatever got allocated
    // next before writeFile finally read the string back and passed it
    // to fopen() as a NUL-terminated C string, past the real length.
    long reserved_bytes = payload_bytes + 1;
    long size = 1 + (reserved_bytes + 7) / 8;
    if (cur > end - size - 1) gcollect(sp, size + 1);
    Cell* res = cur;
    res->n = 0;
    res->admin.size = size + 1;
    res->admin.type = STR;
    res->admin.aux = 1;
    res[1].n = len;
    char* to = (char*) (res + 2);
    memcpy(to, str, len);
    to[len] = '\0';
    cur += (size + 1);
    return setp(res);
}

inline long long createString(Cell* sp, const char* str) {
    return createStringN(sp, str, strlen(str));
}

// A packed array of `len` elements of `elem_size` bytes with contents
// `data` (9 October 2026, for lookup "@meta:...").
inline long long createPacked(Cell* sp, int elem_size, long len, const void* data) {
    long payload_bytes = len * elem_size;
    long reserved_bytes = payload_bytes + (elem_size == 1 ? 1 : 0);
    long size = 1 + (reserved_bytes + 7) / 8;
    if (cur > end - size - 1) gcollect(sp, size + 1);
    Cell* res = cur;
    res->n = 0;
    res->admin.size = size + 1;
    res->admin.type = STR;
    res->admin.aux = elem_size;
    res[1].n = len;
    char* to = (char*)(res + 2);
    memset(to, 0, (size - 1) * 8);
    memcpy(to, data, payload_bytes);
    cur += (size + 1);
    return setp(res);
}
