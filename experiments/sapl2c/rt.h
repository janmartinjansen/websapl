/* rt.h -- runtime for the C code that sapl_naar_c.py writes (phase 1 of
   docs/2026-11-11_sapl_naar_c_plan.md). Grew out of experiments/sapl2c_proef/rt.h.

   Memory model of the VM (vm/simtypes.h, vm/values.h, vm/heap.h):
   - a cell is 64 bits, the low 2 bits are the tag (00 int, 01 pointer,
     10 float, 11 char); a pointer is (address << 2) | 1;
   - a heap object starts with an admin word (type:4, nrargs:8,
     type_id:16, aux:8, size:28; size includes the admin word);
   - thunk = CLOSURE [admin, arg..., function], partial application = CURRIED
     [admin, arg..., function], evaluated thunk = BOXED [admin, value]
     (size 2), constructor = CONSTR [admin(aux = constructor number), field...];
   - Cheney GC with two semispaces; roots = the shadow stack.
   Unlike the VM: the function cell of a node is a pointer to a static
   FnDesc (aligned, so tag 00: the GC skips it), behind FNCELL/FNDESC so that
   a table number (like Func{offset,nrargs}) is a single change later.

   Convention: every function is R f(cell* hp, cell* sp, arguments...). sp
   points to the first free slot of the shadow stack. A caller puts the live
   values that can be pointers on sp[0..k-1], passes sp+k and reads them
   back afterwards. R = {value, hp} comes back in two registers.

   Switches (-D...):
     HEAPCELLS=n   cells per semispace: the maximum (default 24M, like the VM)
     HEAP_START=n  the heap starts with n cells per semispace and grows after a
                   GC when more than 1/10 is live (x4, up to HEAPCELLS; HEAP_DREMPEL); a small
                   heap fits in the cache. Default 1M (8 MB); HEAP_START=0:
                   HEAPCELLS at once (the VM's fixed heap)
     COUNTERS      number of nodes made (comparable to `creates` of ./run)
     GC_STRESS=n   a GC at every n-th heap check, and after every GC fill the old
                   semispace with 0xEE (tag 10): a forgotten root then gives a
                   loud failure instead of a plausible value
     VM_RT         the VM's own runtime (vm_brug.cpp): heap, GC, strings,
                   packed arrays and the CAF table from vm/heap.h, vm/arrays.h and
                   vm/state.h, instead of the copies below (bouw.sh
                   with VM_RT=1). HEAPCELLS does not apply then (the VM: 24M cells).
     VM_SHIFT_PTR  shift pointers again ((address << 2) | 1 and >> 2) instead
                   of the default unshifted alignment tagging (ptr | 1, & ~3).
*/
#include <stdio.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#if !defined(__EMSCRIPTEN__) && !defined(__wasi__)
#include <pthread.h>
#endif
#include <math.h>
#if !defined(__wasi__) || defined(__wasm_exception_handling__)
#include <setjmp.h>
#endif

typedef int64_t cell;

enum { T_VALUE = 0, T_RECORD = 1, T_CLOSURE = 3, T_BOXED = 5, T_CURRIED = 7, T_FORWARD = 9, T_CONSTR = 11, T_STR = 13 };

#ifdef VM_SHIFT_PTR
#define PTR(v)   ((cell*)((uint64_t)(v) >> 2))
#define TAGP(p)  ((cell)(((uint64_t)(uintptr_t)(p) << 2) | 1))
#else
#define PTR(v)   ((cell*)((uintptr_t)(v) & ~(uintptr_t)3))
#define TAGP(p)  ((cell)((uintptr_t)(p) | 1))
#endif
#define ISP(v)   (((v) & 3) == 1)
#define SL(n)    ((cell)((uint64_t)(int64_t)(n) << 2))
#define NUM(v)   ((v) >> 2)
#define TYPE(a)  ((int)((a) & 15))
#define AUXF(a)  ((int)(((uint64_t)(a) >> 28) & 255))
#define SIZE(a)  ((int64_t)((uint64_t)(a) >> 36))
#define ADM(type, tid, aux, size) ((cell)(type) | ((cell)(tid) << 12) | ((cell)(aux) << 28) | ((cell)(size) << 36))
#define ADM_THUNK(n) ADM(T_CLOSURE, 0, 0, (n) + 2)   /* n argumenten */
#define ADM_CURR(n)  ADM(T_CURRIED, 0, 0, (n) + 2)
#define ADM_BOXED    ADM(T_BOXED, 0, 0, 2)
#define LIKELY(x)   __builtin_expect(!!(x), 1)
#define UNLIKELY(x) __builtin_expect(!!(x), 0)
#define NOINLINE __attribute__((noinline))
#define COLD __attribute__((noinline, cold))
/* keep small copy loops from being replaced by a call to memcpy/memmove */
#define NOBUILTIN __attribute__((no_builtin("memcpy"), no_builtin("memmove")))

#ifndef HEAP_START
#define HEAP_START 1000000
#endif
#ifndef HEAP_DREMPEL
#define HEAP_DREMPEL 10         /* grow when more than 1/HEAP_DREMPEL is live (3: gen1 18 GCs instead of 7) */
#endif
#ifndef HEAPCELLS
#define HEAPCELLS 24000000
#endif
#ifndef STACKCELLS
#define STACKCELLS 20000000
#endif

typedef struct { cell v; cell* hp; } R;
#define RET(x) return (R){ (x), hp }
#ifdef R2W_INCR
static R r2w_meta_type(cell* hp, cell* sp, const char* key);
#endif
static __attribute__((noreturn)) void vm_fault(cell* hp, const char* msg);
static __attribute__((noreturn)) void array_fault(cell* hp, const char* op, cell n);
#define CHECK_STR(v, op) do { if (UNLIKELY(!(ISP(v) && TYPE(*PTR(v)) == T_STR))) array_fault(hp, op, v); } while (0)
#define CALL(dst, call) do { R r_ = (call); (dst) = r_.v; hp = r_.hp; } while (0)

/* Fixed signature (default): every function and entry has the same
   parameters (hp, sp, a0..a5), so that every tail call can be `musttail`;
   unused arguments are 0. Without it (-DGEEN_UNIFORM, and
   sapl_naar_c.py --no-uniform) every function has its own arity and
   clang decides about tail calls. */
#ifndef GEEN_UNIFORM
#define KP cell* hp, cell* sp, cell a0, cell a1, cell a2, cell a3, cell a4, cell a5
#define K0 , 0, 0, 0, 0, 0, 0
#define K1 , 0, 0, 0, 0, 0
#define K2 , 0, 0, 0, 0
#if defined(__wasm__) && !defined(__wasm_tail_call__)
#define MUSTTAIL
#else
#define MUSTTAIL __attribute__((musttail))
#endif
typedef R (*KFN)(KP);
typedef struct FnDesc {
  int arity;
  KFN thunk;     /* a0 = the CLOSURE node: take the arguments out, evaluate, update the node */
  KFN aplast;    /* a0 = CURRIED node with arity-1 arguments, a1 = the last one */
  KFN stk;       /* all arguments on sp[-arity..-1] */
  const char* name;
} FnDesc;
#else
#define K0
#define K1
#define K2
#define MUSTTAIL
typedef struct FnDesc {
  int arity;
  R (*thunk)(cell* hp, cell* sp, cell self);
  R (*aplast)(cell* hp, cell* sp, cell fn, cell a);
  R (*stk)(cell* hp, cell* sp);
  const char* name;
} FnDesc;
#endif
#define FNCELL(d)  ((cell)(uintptr_t)&(d))
#define FNDESC(c)  ((FnDesc*)(uintptr_t)(c))
#define NODEFN(v)  FNDESC(PTR(v)[SIZE(*PTR(v)) - 1])   /* only for CURRIED nodes */
/* A thunk (CLOSURE) has two layouts. Native (sapl2c): the arguments and as the
   last cell FNCELL(d), size n+2. retag2wasm (R2W_THUNKIDX, since 27 Nov 2026):
   the table index of the thunk entry (relative to tbase) in bits 12..35 of the
   admin word, no FnDesc cell; size n+1, or 2 when n = 0 (a dummy cell, for a CAF
   the FnDesc). So read a thunk only through THUNK_FNDESC/THUNK_NARGS. In wasm the
   program gives the reverse table (index -> FnDesc) with rt_set_thunks; thunks are
   always saturated, so the number of arguments is the arity. */
#ifdef R2W_THUNKIDX
#ifdef R2W_INCR
static FnDesc** thunk_fnd;
#else
static FnDesc* const* thunk_fnd;
#endif
static int n_thunk_fnd;
static FnDesc* thunk_fndesc(cell* p) {
  int i = (int)((p[0] >> 12) & 0xFFFFFF);
  if (i >= n_thunk_fnd || !thunk_fnd[i]) { fprintf(stderr, "thunk met onbekende tabelindex %d\n", i); exit(1); }
  return thunk_fnd[i];
}
#define THUNK_FNDESC(p) thunk_fndesc(p)
#define THUNK_NARGS(p)  ((int64_t)thunk_fndesc(p)->arity)
/* make a thunk (unpack): the index is d->thunk - tbase; tbase is the function that
   rt_set_start gets (rt_wasm.c sets r2w_tbase) */
static KFN r2w_tbase;
#define THUNK_CELLEN(n) ((n) == 0 ? 2 : (n) + 1)
#define THUNK_MAKE(p, d, n) do { int64_t i_ = (int64_t)((uintptr_t)(d)->thunk - (uintptr_t)r2w_tbase); \
    (p)[0] = ADM(T_CLOSURE, i_ & 0xFFFF, (i_ >> 16) & 0xFF, THUNK_CELLEN(n)); if ((n) == 0) (p)[1] = SL(0); } while (0)
#else
#define THUNK_FNDESC(p) FNDESC((p)[SIZE((p)[0]) - 1])
#define THUNK_NARGS(p)  (SIZE((p)[0]) - 2)
#define THUNK_CELLEN(n) ((n) + 2)
#define THUNK_MAKE(p, d, n) do { (p)[0] = ADM_THUNK(n); (p)[(n) + 1] = FNCELL(*(d)); } while (0)
#endif
/* the FnDesc of a CLOSURE or CURRIED node */
#define NODEFN_ANY(v) (TYPE(*PTR(v)) == T_CLOSURE ? THUNK_FNDESC(PTR(v)) : NODEFN(v))

static cell *hend;                      /* changes only at a GC */
static cell *stack, *space[2], *gfree;
static int cur_space;
static long n_gc;
#ifdef R2W_GROW_STACK
#ifndef STACK_START
#define STACK_START 262144
#endif
static size_t stack_cap;
static cell* stack_lim;
static cell* stack_grow_to(cell* sp, size_t need);
static inline void update_stack_lim(void) {
  size_t margin = stack_cap > 131072 ? 65536 : stack_cap / 2;
  stack_lim = stack + stack_cap - margin;
}
static inline void init_stack_wasm(void) {
  if (!stack) {
    stack_cap = (STACK_START > 0 && STACK_START < STACKCELLS) ? STACK_START : STACKCELLS;
    stack = (cell*)malloc(sizeof(cell) * stack_cap);
  }
  update_stack_lim();
}
#endif
#ifdef COUNTERS
static long n_creates;
#define CNT_CREATE(n) (n_creates += (n))
/* the shape of every application of an unknown function (APSTATS):
   [path][number of arguments]; path: 0 ap1 fast (exact), 1 exact through the
   general path, 2 too few (new CURRIED), 3 too many (call, then the
   rest), 4 evaluate f first (a thunk) */
static long ap_stat[5][10];
#define CNT_AP(w, n) (ap_stat[w][(n) > 9 ? 9 : (n)]++)
#else
#define CNT_CREATE(n) ((void)0)
#define CNT_AP(w, n) ((void)0)
#endif

static COLD __attribute__((noreturn)) void rt_fail(const char* m) { fflush(stdout); fprintf(stderr, "error: %s\n", m); exit(1); }
#define SLC(n)   (SL(n) | 3)            /* a char: tag 11, payload like an int */

/* ---- slow path of arithmetic and comparison (like arithSlow in the VM):
   a char computes as its value, with an int as the result; a float
   (phase 2b) or a pointer gives an error ---- */
static COLD __attribute__((noreturn)) void fail_pointer_arith(cell a, cell b) {
  (void)a; (void)b; rt_fail("arithmetic on a pointer");
}
/* floats: 32 bits, shifted by 2, tag 10 (setflt/getflt in the VM) */
static inline cell setflt(float f) { union { float f; uint32_t u; } c; c.f = f; return (cell)(((uint64_t)c.u << 2) | 2); }
static inline float getflt(cell v) { union { float f; uint32_t u; } c; c.u = (uint32_t)((uint64_t)v >> 2); return c.f; }
#define ISFLT(v) (((v) & 3) == 2)
static inline float numflt(cell v) { return ISFLT(v) ? getflt(v) : (float)NUM(v); }
static NOINLINE cell arith_slow(char op, cell a, cell b) {
  if ((a & 3) == 1 || (b & 3) == 1) fail_pointer_arith(a, b);
  if (ISFLT(a) || ISFLT(b)) {          /* with a float: in float, like arithSlow */
    float x = numflt(a), y = numflt(b);
    switch (op) {
      case '+': return setflt(x + y);
      case '-': return setflt(x - y);
      case '*': return setflt(x * y);
      case '/': return setflt(x / y);
      default:  return setflt(fmodf(x, y));
    }
  }
  int64_t x = NUM(a), y = NUM(b);
  switch (op) {
    case '+': return SL(x + y);
    case '-': return SL(x - y);
    case '*': return SL(x * y);
    case '/': return SL(x / y);
    default:  return SL(x % y);
  }
}
static NOINLINE int cmp_slow2(char op, cell a, cell b) {   /* op: '<', '>', 'l' (<=), 'g' (>=) */
  if ((a & 3) == 1 || (b & 3) == 1) fail_pointer_arith(a, b);
  if (ISFLT(a) || ISFLT(b)) {
    float x = numflt(a), y = numflt(b);
    return op == '<' ? x < y : op == '>' ? x > y : op == 'l' ? x <= y : x >= y;
  }
  int64_t x = NUM(a), y = NUM(b);
  return op == '<' ? x < y : op == '>' ? x > y : op == 'l' ? x <= y : x >= y;
}
static NOINLINE int eq_slow2(cell a, cell b) {
  if (ISFLT(a) || ISFLT(b)) { if ((a & 3) == 1 || (b & 3) == 1) return 0; return numflt(a) == numflt(b); }
  return NUM(a) == NUM(b);
}
/* Two chars (both tag 11) compare directly on the cell: the same tag, the
   payload like an int. The generated code comes here for everything with bit 1
   (char or float); only the rest goes to the real slow path. */
#define BEIDE_CHAR(a, b) ((((a) & (b)) & 3) == 3)
static inline int eq_slow(cell a, cell b) {
  if (BEIDE_CHAR(a, b)) return a == b;
  return eq_slow2(a, b);
}
static inline int cmp_slow(char op, cell a, cell b) {
  if (BEIDE_CHAR(a, b)) {
    int64_t x = (int64_t)a, y = (int64_t)b;
    return op == '<' ? x < y : op == '>' ? x > y : op == 'l' ? x <= y : x >= y;
  }
  return cmp_slow2(op, a, b);
}
static inline int truth(cell c) {
  if (UNLIKELY(c & 2)) { if (ISFLT(c)) return getflt(c) != 0.0f; return NUM(c) != 0; }
  return c != SL(0);
}
static COLD __attribute__((noreturn)) void fail_nomatch(void) { rt_fail("nomatch"); }
/* like NoMatch in gen1 (debug 2): message with the function name, stop */
static COLD __attribute__((noreturn)) void nomatch_in(const char* f) {
  printf("nomatch for this case in function '%s'\n", f); fflush(stdout); exit(0);
}

/* ---- GC ---- */
#ifdef NCON
#ifdef R2W_INCR
static int r2w_is_con(cell* t);
#define IS_CON(t) r2w_is_con(t)
#else
/* The constructors without fields (Nil, ...): one shared instance per
   constructor outside the heap, instead of a new heap object at every
   use; the generator sets NCON and CON_INIT. The GC does not copy them (20 Nov
   2026: eval2 -7.8%, parsetest -5%; docs/2026-11-19_sapl2c_tegen_clean_profiel.md §11). */
static cell con_tab[NCON] = CON_INIT;
#define IS_CON(t) ((uint64_t)((t) - con_tab) < (uint64_t)NCON)
/* a use counts as a create, as in the VM (which makes one every time) */
#define CON(k) (CNT_CREATE(1), TAGP(con_tab + (k)))
#endif
#endif
static void copyshift(cell* c) {
  cell* t = PTR(*c); cell a = t[0];
#ifndef GC_HOUD_INDIRECTIES
  /* Skip an updated thunk (BOXED) instead of copying it: the reference then
     points straight at the value (which is already WHNF). For gen1t, 31% of
     the copied cells were such an indirection (docs/2026-11-19_sapl2c_tegen_clean_profiel.md §9). */
  while (TYPE(a) == T_BOXED) {
    cell v = t[1];
    if (!ISP(v)) { *c = v; return; }
    *c = v; t = PTR(v); a = t[0];
  }
#endif
#ifdef NCON
  if (IS_CON(t)) return;      /* after the loop: an indirection can also point into con_tab */
#endif
  if (TYPE(a) != T_FORWARD) {
    int64_t n = SIZE(a);
    for (int64_t i = 0; i < n; i++) gfree[i] = t[i];
    cell nv = TAGP(gfree);
    *c = nv; t[0] = (cell)(((uint64_t)nv << 8) + T_FORWARD);
    gfree += n;
  } else *c = (cell)((uint64_t)a >> 8);
}
/* the CAF table (name =: expr): roots of the GC, like cafTab in the VM;
   the generated program sets NCAFS before including rt.h */
#ifndef NCAFS
#define NCAFS 0
#endif
static cell g_payload;                  /* what throw/error gives a handler (also a root) */
#ifdef VM_RT
/* vm_brug.cpp: the VM runtime */
typedef long long cellv;
extern void* vmb_init(void);
extern void* vmb_heap(void);
extern void* vmb_end(void);
extern long vmb_nrgc(void);
extern void* vmb_gc(void* sp, void* hp, long need);
extern cellv* vmb_cafs(long n);
extern cellv vmb_mkstr(void* sp, void** hpp, const char* s, long len);
extern cellv vmb_append(void* sp, void** hpp, cellv a, cellv b);
extern cellv vmb_slice(void* sp, void** hpp, cellv s, cellv f, cellv t);
extern cellv vmb_copy(void* sp, void** hpp, cellv s);
extern cellv vmb_create(void* sp, void** hpp, cellv n);
extern cellv vmb_size(cellv s);
extern cellv vmb_get(cellv i, cellv s);
extern cellv vmb_set(cellv v, cellv i, cellv s);
extern cellv vmb_admin(int type, int type_id, int aux, long size);
static cell* caf_tab;                   /* = the VM's cafTab.cells (vmb_cafs) */
static NOINLINE cell* gcollect(cell* sp, cell* hp) {
  /* the VM's GC; a block of the generated code is smaller than 64K cells */
  cell* r = (cell*)vmb_gc(sp, hp, 1 << 16);
  hend = (cell*)vmb_end(); n_gc++;
#ifdef NCON
  /* the VM's GC does not know con_tab: it copies the shared constructors
     (the references then point to those copies, which is fine too) and puts a
     FORWARD in con_tab; restore it here */
  { static const cell init_[NCON] = CON_INIT; memcpy(con_tab, init_, sizeof init_); }
#endif
  return r;
}
#else
#ifdef R2W_INCR
static void r2w_gc_begin(void);
static void r2w_gc_scan_roots(void);
static void r2w_gc_scan_stack(cell* base, cell* top);
static void r2w_gc_mark_node(cell* h, cell a);
static void r2w_gc_end(void);
#else
static cell caf_tab[NCAFS + 1];
#endif
/* The growing heap ("soft limit", like HEAP_GROEI + HEAP_ZACHT in the VM):
   both semispaces are reserved at full size (malloc; a page costs memory
   only once it is touched), only the limit hend moves.
   After a GC: if more than 1/HEAP_DREMPEL of the current size is live (plus what a
   block of the generated code needs), then x4, at most HEAPCELLS. */
static int64_t heap_size = (HEAP_START > 0 && HEAP_START < HEAPCELLS) ? HEAP_START : HEAPCELLS;
static long n_groei;
#ifdef ALLOCWORDS
/* ALLOCWORDS: total allocated cells (words of 8 bytes), to compare with
   Clean's allocation: at each GC, what was added since the previous GC */
static int64_t n_alloc_w; static cell* alloc_mark;
#endif
static NOINLINE cell* gcollect(cell* sp, cell* hp) {   /* roots: stack .. sp-1; returns the new hp */
#ifdef R2W_INCR
  r2w_gc_begin();
#endif
#ifdef ALLOCWORDS
  n_alloc_w += hp - (alloc_mark ? alloc_mark : space[cur_space]);
#endif
  cell* from = space[cur_space];
  cur_space ^= 1; cell* to = space[cur_space]; gfree = to;
  for (cell* p = stack; p < sp; p++) if (ISP(*p)) copyshift(p);
#ifdef R2W_INCR
  r2w_gc_scan_stack(stack, sp);
  r2w_gc_scan_roots();
#else
  for (int k = 0; k < NCAFS; k++) if (ISP(caf_tab[k])) copyshift(caf_tab + k);
#endif
  if (ISP(g_payload)) copyshift(&g_payload);
  for (cell* h = to; h < gfree; ) {
    cell a = h[0]; cell* e = h + SIZE(a);
#ifdef R2W_INCR
    r2w_gc_mark_node(h, a);
#endif
    if (TYPE(a) != T_STR) for (cell* q = h + 1; q < e; q++) if (ISP(*q)) copyshift(q);
    h = e;
  }
#ifdef GC_STRESS
  memset(from, 0xEE, (size_t)(hp - from) * sizeof(cell));
#else
  (void)from; (void)hp;
#endif
  int64_t live = gfree - to, need = 1 << 16;
  while ((live + need) * HEAP_DREMPEL > heap_size && heap_size < HEAPCELLS) {
    heap_size = heap_size * 4 > HEAPCELLS ? HEAPCELLS : heap_size * 4;
    n_groei++;
  }
  hend = to + heap_size; n_gc++;
  /* A block of the generated code allocates up to `need` cells after its
     check without looking again: with less room than that it would write past
     hend (into whatever malloc put after the semispace: in r2w, the slab tables
     of con_tab and caf_tab, 13 Dec 2026). Stop here instead. */
  if (hend - gfree < need) rt_fail("out of memory (the heap is full)");
#ifdef ALLOCWORDS
  alloc_mark = gfree;
#endif
#ifdef R2W_INCR
  r2w_gc_end();
#endif
  return gfree;
}
#endif
#ifdef GC_STRESS
static long stress_tick;
#define HEAPFULL(n) (UNLIKELY(hp + (n) > hend) || UNLIKELY(++stress_tick % (GC_STRESS) == 0))
#else
#define HEAPFULL(n) UNLIKELY(hp + (n) > hend)
#endif
#define GC(k) (hp = gcollect(sp + (k), hp))

/* ---- strings: packed arrays (STR), like arrayCreateStatic/arraySize/arrayGet ---- */
#ifdef VM_RT
static NOINLINE R mkstr(cell* hp, cell* sp, const char* s, int64_t len) {
  void* h = hp; cell r = vmb_mkstr(sp, &h, s, len); hend = (cell*)vmb_end(); return (R){ r, (cell*)h };
}
#define IS_STR(v) (ISP(v) && TYPE(*PTR(v)) == T_STR)
static COLD __attribute__((noreturn)) void fail_array(const char* op) { rt_fail(op); }
static inline cell str_len(cell s) { return vmb_size(s); }
static inline cell str_at(cell i, cell s) { return vmb_get(i, s); }
#else
static NOINLINE R mkstr(cell* hp, cell* sp, const char* s, int64_t len) {
  int64_t size = 1 + (len + 1 + 7) / 8;          /* length + contents with a zero byte */
  if (HEAPFULL(size + 1)) { GC(0); if (hp + size + 1 > hend) rt_fail("out of memory (no room for a string)"); }
  cell* r = hp; hp += size + 1;
  r[0] = ADM(T_STR, 0, 1, size + 1);
  r[1] = len;
  memset(r + 2, 0, (size - 1) * 8);
  memcpy(r + 2, s, len);
  RET(TAGP(r));
}
static COLD __attribute__((noreturn)) void fail_array(const char* op) { rt_fail(op); }
#define IS_STR(v) (ISP(v) && TYPE(*PTR(v)) == T_STR)
static inline cell str_len(cell s) {
  if (UNLIKELY(!IS_STR(s))) fail_array("strlen: not a string");
  return SL(PTR(s)[1]);
}
static inline cell str_at(cell i, cell s) {
  if (UNLIKELY(!IS_STR(s))) fail_array("strat: not a string (order: strat index string)");
  cell* c = PTR(s); int es = AUXF(c[0]); int64_t k = NUM(i); unsigned char* d = (unsigned char*)(c + 2);
  if (es == 1) return SLC(d[k]);
  if (es == 2) return SL(((uint16_t*)d)[k]);
  if (es == 4) return SL(((uint32_t*)d)[k]);
  return SL(((int64_t*)d)[k]);
}
#endif

/* strcmp a b (14 november 2026, _AUX StrCmp in vm/arrays.h): -1/0/1,
   lexicographic; the same layout of a STR node in both variants. */
static inline int64_t str_elem(cell* c, int es, int64_t k) {
  unsigned char* d = (unsigned char*)(c + 2);
  if (es == 1) return d[k];
  if (es == 2) return ((uint16_t*)d)[k];
  if (es == 4) return ((uint32_t*)d)[k];
  return ((int64_t*)d)[k];
}
static inline cell str_cmp(cell a, cell b) {
  if (UNLIKELY(!IS_STR(a) || !IS_STR(b))) fail_array("strcmp: not a string");
  cell* x = PTR(a); cell* y = PTR(b);
  int64_t la = (int64_t)x[1], lb = (int64_t)y[1], n = la < lb ? la : lb;
  int ea = AUXF(x[0]), eb = AUXF(y[0]), r = 0;
  if (ea == 1 && eb == 1) r = memcmp((char*)(x + 2), (char*)(y + 2), (size_t)n);
  else for (int64_t i = 0; i < n && r == 0; i++) { int64_t p = str_elem(x, ea, i), q = str_elem(y, eb, i); r = p < q ? -1 : (p > q ? 1 : 0); }
  if (r == 0) r = la < lb ? -1 : (la > lb ? 1 : 0);
  return SL(r < 0 ? -1 : (r > 0 ? 1 : 0));
}

/* ---- the other packed-array operations (vm/arrays.h) and strcreate ---- */
#ifdef VM_RT
#define VMB_R(call) do { void* h = hp; cell r = (call); hend = (cell*)vmb_end(); return (R){ r, (cell*)h }; } while (0)
static NOINLINE R str_append(cell* hp, cell* sp, cell a, cell b) { CHECK_STR(a, "strappend"); CHECK_STR(b, "strappend"); VMB_R(vmb_append(sp, &h, a, b)); }
static NOINLINE R str_slice(cell* hp, cell* sp, cell s, cell f, cell t) { CHECK_STR(s, "strslice"); VMB_R(vmb_slice(sp, &h, s, f, t)); }
static NOINLINE R str_copy(cell* hp, cell* sp, cell s) { CHECK_STR(s, "strcpy"); VMB_R(vmb_copy(sp, &h, s)); }
static NOINLINE R str_create(cell* hp, cell* sp, cell n) { VMB_R(vmb_create(sp, &h, n)); }
static inline cell str_update(cell v, cell i, cell s) { return vmb_set(v, i, s); }
#else
static inline int64_t str_size_cells(int64_t len, int es) { return 1 + (len * es + (es == 1) + 7) / 8; }
static NOBUILTIN cell* palloc_(cell** hpp, cell* sp, int es, int64_t len, int k) {
  /* an empty array; the k live values are already on sp[0..k-1] */
  cell* hp = *hpp;
  int64_t size = str_size_cells(len, es);
  if (HEAPFULL(size + 1)) { GC(k); if (hp + size + 1 > hend) rt_fail("out of memory (no room for an array)"); }
  cell* r = hp; hp += size + 1;
  r[0] = ADM(T_STR, 0, es, size + 1);
  r[1] = len;
  memset(r + 2, 0, (size - 1) * 8);
  *hpp = hp;
  return r;
}
static NOINLINE R str_append(cell* hp, cell* sp, cell a, cell b) {   /* strappend a b: a gevolgd door b */
  CHECK_STR(a, "strappend"); CHECK_STR(b, "strappend");
  int es = AUXF(*PTR(a));
  if (AUXF(*PTR(b)) != es) rt_fail("strappend: arrays with different element sizes");
  int64_t la = PTR(a)[1], lb = PTR(b)[1];
  sp[0] = a; sp[1] = b;
  cell* r = palloc_(&hp, sp, es, la + lb, 2);
  a = sp[0]; b = sp[1];
  memcpy((char*)(r + 2), (char*)(PTR(a) + 2), la * es);
  memcpy((char*)(r + 2) + la * es, (char*)(PTR(b) + 2), lb * es);
  RET(TAGP(r));
}
static NOINLINE R str_slice(cell* hp, cell* sp, cell s, cell f, cell t) {   /* strslice s f t: f .. t-1, begrensd */
  CHECK_STR(s, "strslice");
  int64_t ff = NUM(f), tt = NUM(t), len = PTR(s)[1]; int es = AUXF(*PTR(s));
  if (ff < 0) ff = 0;
  int64_t n = (ff > tt || ff > len) ? 0 : ((tt > len ? len : tt) - ff);
  sp[0] = s;
  cell* r = palloc_(&hp, sp, es, n, 1);
  s = sp[0];
  memcpy((char*)(r + 2), (char*)(PTR(s) + 2) + ff * es, n * es);
  RET(TAGP(r));
}
static NOINLINE R str_copy(cell* hp, cell* sp, cell s) {
  CHECK_STR(s, "strcpy");
  int64_t len = PTR(s)[1]; int es = AUXF(*PTR(s));
  sp[0] = s;
  cell* r = palloc_(&hp, sp, es, len, 1);
  s = sp[0];
  memcpy((char*)(r + 2), (char*)(PTR(s) + 2), len * es);
  RET(TAGP(r));
}
static NOINLINE R str_create(cell* hp, cell* sp, cell n) {     /* strcreate n: n nulbytes */
  cell* r = palloc_(&hp, sp, 1, NUM(n), 0);
  RET(TAGP(r));
}
static inline cell str_update(cell v, cell i, cell s) {        /* update v i s: s[i] = v, returns s */
  if (UNLIKELY(!IS_STR(s))) fail_array("update: not an array (order: update value index array)");
  cell* c = PTR(s); int es = AUXF(c[0]); int64_t k = NUM(i), x = NUM(v); unsigned char* d = (unsigned char*)(c + 2);
  if (es == 1) d[k] = (unsigned char)x; else if (es == 2) ((uint16_t*)d)[k] = (uint16_t)x;
  else if (es == 4) ((uint32_t*)d)[k] = (uint32_t)x; else ((int64_t*)d)[k] = x;
  return s;
}
#endif
static R mkstr_n(cell* hp, cell* sp, const char* s, int64_t len) { return mkstr(hp, sp, s, len); }

/* ---- I/O (syscalls 0-7 of the VM) ---- */
#define MAX_OPEN_FILES 32
static FILE* open_files[MAX_OPEN_FILES];
static const char* cstr(cell s, const char* op) { if (!IS_STR(s)) fail_array(op); return (const char*)(PTR(s) + 2); }
static NOINLINE R sys_readfile(cell* hp, cell* sp, cell path) {
  CHECK_STR(path, "readFile");
  FILE* f = fopen(cstr(path, "readFile: not a string"), "rb");
  if (!f) return mkstr(hp, sp, "", 0);
  fseek(f, 0, SEEK_END); long size = ftell(f); fseek(f, 0, SEEK_SET);
  char* buf = (char*)malloc(size + 1);
  size_t n = fread(buf, 1, size, f); fclose(f);
  R r = mkstr(hp, sp, buf, (int64_t)n);
  free(buf);
  return r;
}
static NOINLINE cell sys_writefile(cell path, cell content) {
  const char* p = cstr(path, "writeFile: not a string"); cstr(content, "writeFile: not a string");
  cell* c = PTR(content);
  FILE* f = fopen(p, "wb");
  if (!f) return SL(0);
  fwrite((char*)(c + 2), 1, (size_t)c[1], f); fclose(f);
  return SL(1);
}
static NOINLINE R sys_readline(cell* hp, cell* sp) {
  char buf[4096]; const char* line = "";
  fflush(stdout);
  if (fgets(buf, sizeof(buf), stdin)) {
    int len = (int)strlen(buf);
    while (len > 0 && (buf[len - 1] == '\n' || buf[len - 1] == '\r')) buf[--len] = '\0';
    line = buf;
  }
  return mkstr(hp, sp, line, (int64_t)strlen(line));
}
static NOINLINE cell sys_printstring(cell s) { fputs(cstr(s, "printString: not a string"), stdout); return SL(0); }
static NOINLINE cell sys_openfile(cell path, cell mode) {
  const char* p = cstr(path, "openFile: not a string"); const char* m = cstr(mode, "openFile: not a string");
  for (int i = 0; i < MAX_OPEN_FILES; i++) if (!open_files[i]) {
    FILE* f = fopen(p, m);
    if (!f) return SL(-1);
    open_files[i] = f; return SL(i);
  }
  return SL(-1);
}
static NOINLINE cell sys_closefile(cell fd) {
  int64_t k = NUM(fd);
  if (k >= 0 && k < MAX_OPEN_FILES && open_files[k]) { fclose(open_files[k]); open_files[k] = NULL; return SL(1); }
  return SL(0);
}
static NOINLINE cell sys_readchar(cell fd) {
  int64_t k = NUM(fd);
  if (k >= 0 && k < MAX_OPEN_FILES && open_files[k]) { int c = fgetc(open_files[k]); if (c != EOF) return SL(c); }
  return SL(-1);
}
static NOINLINE cell sys_writechar(cell fd, cell c) {
  int64_t k = NUM(fd);
  if (k >= 0 && k < MAX_OPEN_FILES && open_files[k] && fputc((int)NUM(c), open_files[k]) != EOF) return SL(1);
  return SL(0);
}
/* sysClock k: the clock, as vmClock in vm/loop_support.h (syscall 9). */
static NOINLINE cell sys_clock(cell kc) {
  int64_t k = NUM(kc); struct timespec ts;
  if (k == 0) { if (clock_gettime(CLOCK_REALTIME, &ts) != 0) return SL(-1); }
#ifdef CLOCK_PROCESS_CPUTIME_ID
  else if (k == 1) { if (clock_gettime(CLOCK_PROCESS_CPUTIME_ID, &ts) != 0) return SL(-1); }
#else
  else if (k == 1) { if (clock_gettime(CLOCK_MONOTONIC, &ts) != 0) return SL(-1); }
#endif
  else if (k == 2) { if (clock_gettime(CLOCK_MONOTONIC, &ts) != 0) return SL(-1); }
#ifdef _WIN32
  else if (k == 3) { time_t t = time(NULL); struct tm lt; if (localtime_s(&lt, &t) != 0) return SL(0); return SL((int64_t)-_timezone + (lt.tm_isdst > 0 ? 3600 : 0)); }
#else
  else if (k == 3) { time_t t = time(NULL); struct tm lt; if (!localtime_r(&t, &lt)) return SL(0); return SL((int64_t)lt.tm_gmtoff); }
#endif
  else return SL(-1);
  return SL((int64_t)ts.tv_sec * 1000000 + ts.tv_nsec / 1000);
}
static int g_c_argc = 0;
static char** g_c_argv = NULL;
static int g_sapl_exit_code = 0;
static NOINLINE R r_sys_arg(cell* hp, cell* sp, cell idx_c) {
  int64_t idx = NUM(idx_c);
  if (idx < 0) RET(SL(g_c_argc));
  if (idx < g_c_argc && g_c_argv != NULL) {
    const char* s = g_c_argv[idx];
    return mkstr(hp, sp, s, (int64_t)strlen(s));
  }
  return mkstr(hp, sp, "", 0);
}
static void print_s(cell s) { printf("%s ", cstr(s, "printS: not a string")); }

/* ---- floatops (vm/instr/float.c) ---- */
#define FOP(name, fn) static inline cell name(cell v) { return setflt(fn(numflt(v))); }
FOP(f_sin, sinf) FOP(f_cos, cosf) FOP(f_tan, tanf) FOP(f_asin, asinf) FOP(f_acos, acosf) FOP(f_atan, atanf)
FOP(f_log, logf) FOP(f_log10, log10f) FOP(f_exp, expf) FOP(f_sqrt, sqrtf) FOP(f_floor, floorf)
FOP(f_ceil, ceilf) FOP(f_round, roundf) FOP(f_fabs, fabsf)
static inline cell f_itof(cell v) { return setflt((float)NUM(v)); }
static inline cell f_ftoi(cell v) { return SL((int64_t)numflt(v)); }
static inline cell f_atan2(cell a, cell b) { return setflt(atan2f(numflt(a), numflt(b))); }
static NOINLINE cell f_atof(cell s) { return setflt((float)atof(cstr(s, "atof: not a string"))); }
static NOINLINE R f_ftoa(cell* hp, cell* sp, cell v) {
  char buf[64]; snprintf(buf, sizeof(buf), "%g", numflt(v));
  return mkstr(hp, sp, buf, (int64_t)strlen(buf));
}

/* ---- try/throw/error (SetJMP/GoJMP/syscall 8 in the VM) ----
   A handler frame remembers the catch number, the shadow stack and a
   jmp_buf. throw looks for the top frame with the same number or 0 (catches
   everything); error only for a frame with 0. hp and the payload go through
   globals to the handler (the payload is a GC root). */
#ifdef R2W_WASM_EH
typedef struct { long catch_nr; cell* sp; int cont_tidx; uintptr_t c_sp; uint32_t id; } Handler;
static Handler hstack[100];
static int hsp;
static cell* g_hp;
static cell* g_exn_sp;
static uint32_t g_exn_target;
static uint32_t next_hid = 1;
static int g_exn_tidx;
static uintptr_t g_exn_c_sp;
static int push_handler_wasm(long nr, cell* sp, int cont_tidx) {
  if (hsp >= 99) rt_fail("handler stack overflow");
  Handler* h = &hstack[++hsp];
  h->catch_nr = nr; h->sp = sp; h->cont_tidx = cont_tidx;
  h->c_sp = emscripten_stack_get_current();
  uint32_t id = next_hid++;
  if (!id) id = next_hid++;
  h->id = id;
  return (int)id;
}
static COLD __attribute__((noreturn)) void throw_to(int h, cell* hp, cell payload) {
  g_payload = payload; g_hp = hp;
  g_exn_sp = hstack[h].sp;
  g_exn_target = hstack[h].id;
  g_exn_tidx = hstack[h].cont_tidx;
  g_exn_c_sp = hstack[h].c_sp;
  hsp = h - 1;
  r2w_raise_exn_nr();
}
#else
#if defined(__wasi__) && !defined(__wasm_exception_handling__)
typedef struct { long catch_nr; cell* sp; } Handler;
static Handler hstack[100];
static int hsp;
static cell* g_hp;
static Handler* push_handler(long nr, cell* sp) {
  if (hsp >= 99) rt_fail("handler stack overflow");
  Handler* h = &hstack[++hsp]; h->catch_nr = nr; h->sp = sp; return h;
}
static COLD __attribute__((noreturn)) void throw_to(int h, cell* hp, cell payload) {
  (void)h; (void)hp; (void)payload;
  rt_fail("try/throw/error under WASI needs -mllvm -wasm-enable-sjlj");
}
#define setjmp(jb) 0
#else
typedef struct { long catch_nr; cell* sp; jmp_buf jb; } Handler;
static Handler hstack[100];
static int hsp;
static cell* g_hp;
static Handler* push_handler(long nr, cell* sp) {
  if (hsp >= 99) rt_fail("handler stack overflow");
  Handler* h = &hstack[++hsp]; h->catch_nr = nr; h->sp = sp; return h;
}
static COLD __attribute__((noreturn)) void throw_to(int h, cell* hp, cell payload) {
  g_payload = payload; g_hp = hp; hsp = h - 1;
#ifdef _WIN32
  longjmp(hstack[h].jb, 1);
#else
  _longjmp(hstack[h].jb, 1);
#endif
}
#endif
#endif
#ifdef R2W_GROW_STACK
static COLD NOINLINE cell* stack_grow_to(cell* sp, size_t need) {
  size_t used = (size_t)(sp - stack);
  size_t ncap = stack_cap ? stack_cap : STACK_START;
  while (ncap < need && ncap < (size_t)STACKCELLS) {
    ncap = ncap > (size_t)STACKCELLS / 2 ? (size_t)STACKCELLS : ncap * 2;
  }
  if (ncap > (size_t)STACKCELLS) ncap = (size_t)STACKCELLS;
  if (ncap <= stack_cap || used + 65536 >= ncap) r2w_kover_nr();
  cell* old = stack;
  cell* nw = (cell*)realloc(old, ncap * sizeof(cell));
  if (!nw) r2w_kover_nr();
  stack = nw; stack_cap = ncap; update_stack_lim();
#ifdef R2W_WASM_EH
  for (int i = 1; i <= hsp; i++) hstack[i].sp = nw + (hstack[i].sp - old);
#endif
  return nw + used;
}
#endif
static COLD __attribute__((noreturn)) void sapl_throw(cell* hp, cell nr, cell payload) {
  for (int h = hsp; h > 0; h--)
    if (hstack[h].catch_nr == NUM(nr) || hstack[h].catch_nr == 0) throw_to(h, hp, payload);
  fflush(stdout); printf("Unhandled exception! catch_nr = %lld\n", (long long)NUM(nr)); exit(1);
}
/* a catchable VM fault (vmFault in vm/faults.h): with a catch-all handler
   the message becomes the payload, otherwise show it and stop. The message is
   a string outside the heap (malloc); the GC copies it if it is still live. */
static COLD void vm_fault(cell* hp, const char* msg) {
  for (int h = hsp; h > 0; h--) if (hstack[h].catch_nr == 0) {
    int64_t len = (int64_t)strlen(msg), size = 1 + (len + 1 + 7) / 8;
    cell* r = (cell*)calloc(size + 1, sizeof(cell));
    r[0] = ADM(T_STR, 0, 1, size + 1); r[1] = len; memcpy(r + 2, msg, len);
    throw_to(h, hp, TAGP(r));
  }
  fflush(stdout); printf("\n%s\n", msg); fflush(stdout); exit(1);
}
static COLD void array_fault(cell* hp, const char* op, cell n) {
  char m[256];
  snprintf(m, sizeof m, "runtime error: %s expects a string/array, got %s%s", op,
           (n & 3) == 1 ? "another heap object" : "a number or char",
           op[0] == 'u' ? " (order: update value index array)" : op[1] == 't' ? " (order: strat index string)" : "");
  vm_fault(hp, m);
}
static COLD __attribute__((noreturn)) void sapl_error(cell* hp, cell msg) {
  for (int h = hsp; h > 0; h--) if (hstack[h].catch_nr == 0) throw_to(h, hp, msg);
#ifdef SAPL_MAIN_ENTRY
  fflush(stdout);
  if (IS_STR(msg)) fprintf(stderr, "%s", (const char*)(PTR(msg) + 2));
  else fprintf(stderr, "%lld\n", (long long)NUM(msg));
  fflush(stderr);
  exit(1);
#else
  if (IS_STR(msg)) printf("%s", (const char*)(PTR(msg) + 2));
  else printf("%lld\n", (long long)NUM(msg));
  printf("stop\n"); fflush(stdout); exit(0);
#endif
}

/* ---- evaluation: test inline, call the thunk entry (which updates the node) ---- */
#define EVALK(v, k, save, restore) do { if (ISP(v)) { cell a_ = *PTR(v); \
    if (TYPE(a_) == T_CLOSURE) { save; CALL(v, THUNK_FNDESC(PTR(v))->thunk(hp, sp + (k), (v) K1)); restore; } \
    else if (TYPE(a_) == T_BOXED) (v) = PTR(v)[1]; } } while (0)
/* in a thunk entry the node itself is on sp[-1] */
#define UPDATE(self, val) do { cell* p_ = PTR(self); p_[1] = (val); p_[0] = ADM_BOXED; } while (0)

/* ---- applying an unknown function ---- */
/* f on sp[-n-1], arguments on sp[-n..-1]; f may still be a thunk */
#ifndef GEEN_UNIFORM
static NOINLINE NOBUILTIN R apply_n(KP) {
  int n = (int)a0; (void)a1; (void)a2; (void)a3; (void)a4; (void)a5;
#else
static NOINLINE NOBUILTIN R apply_n(cell* hp, cell* sp, int n) {
#endif
  cell* base = sp - n - 1;
  for (;;) {
    cell f = base[0];
    if (ISP(f) && TYPE(*PTR(f)) != T_CURRIED) CNT_AP(4, n);
    EVALK(f, 0, (void)0, (void)0);      /* base..sp-1 are roots during the evaluation */
    base[0] = f;
    if (!ISP(f) || TYPE(*PTR(f)) != T_CURRIED) rt_fail("apply: not a function (constructor as a function: phase 2)");
    cell* p = PTR(f); int64_t sz = SIZE(p[0]); FnDesc* d = FNDESC(p[sz - 1]);
    int k = (int)sz - 2, A = d->arity, need = A - k;
    if (n < need) CNT_AP(2, n); else if (n == need) CNT_AP(1, n); else CNT_AP(3, n);
    if (n < need) {                     /* too few: a new CURRIED node */
      int64_t nsz = k + n + 2;
      if (HEAPFULL(nsz)) { hp = gcollect(sp, hp); p = PTR(base[0]); }
      cell* r = hp; hp += nsz;
      r[0] = ADM_CURR(k + n);
      for (int i = 1; i <= k; i++) r[i] = p[i];
      for (int i = 0; i < n; i++) r[k + 1 + i] = base[1 + i];
      r[k + n + 1] = FNCELL(*d);
      RET(TAGP(r));
    }
    int rest = n - need;
    cell tmp[8];
    if (n > 8) rt_fail("apply with more than 8 arguments: phase 2");
    for (int i = 0; i < n; i++) tmp[i] = base[1 + i];
    cell* q = base;
    for (int i = need; i < n; i++) *q++ = tmp[i];    /* the remaining arguments stay roots */
    for (int i = 1; i <= k; i++) *q++ = p[i];
    for (int i = 0; i < need; i++) *q++ = tmp[i];
    if (rest == 0) MUSTTAIL return d->stk(hp, q K0);
    R r = d->stk(hp, q K0);
    hp = r.hp;
    for (int i = rest - 1; i >= 0; i--) base[1 + i] = base[i];
    base[0] = r.v; n = rest; sp = base + 1 + rest;
  }
}
#ifndef GEEN_UNIFORM
#define APPLY_N(hp, sp, n) apply_n(hp, sp, n, 0, 0, 0, 0, 0)
#else
#define APPLY_N(hp, sp, n) apply_n(hp, sp, n)
#endif
/* one more argument: evaluate, then exactly enough (aplast) or a new
   CURRIED node with one more argument (the partial application in `twice`) */
#ifndef GEEN_UNIFORM
static NOINLINE NOBUILTIN R ap1_slow(KP) {
  cell f = a0, a = a1; (void)a2; (void)a3; (void)a4; (void)a5;
#else
static NOINLINE NOBUILTIN R ap1_slow(cell* hp, cell* sp, cell f, cell a) {
#endif
  if (ISP(f) && TYPE(*PTR(f)) != T_CURRIED) {
    CNT_AP(4, 1);
    sp[0] = a;
    EVALK(f, 1, (void)0, (void)0);
    a = sp[0];
  }
  if (!ISP(f) || TYPE(*PTR(f)) != T_CURRIED) rt_fail("apply: not a function (constructor as a function: phase 2)");
  cell adm = *PTR(f); int64_t sz = SIZE(adm); FnDesc* d = FNDESC(PTR(f)[sz - 1]);
  int k = (int)sz - 2;
  if (k + 1 == d->arity) { CNT_AP(1, 1); return d->aplast(hp, sp, f, a K2); }
  CNT_AP(2, 1);
  if (HEAPFULL(sz + 1)) { sp[0] = f; sp[1] = a; GC(2); f = sp[0]; a = sp[1]; }
  cell* p = PTR(f); cell* r = hp; hp += sz + 1;
  r[0] = ADM_CURR(k + 1);
  for (int i = 1; i <= k; i++) r[i] = p[i];
  r[k + 1] = a; r[k + 2] = FNCELL(*d);
  RET(TAGP(r));
}
static inline R ap1(cell* hp, cell* sp, cell f, cell a) {
  if (LIKELY(ISP(f))) {
    cell* p = PTR(f); cell adm = p[0];
    if (LIKELY(TYPE(adm) == T_CURRIED)) {
      FnDesc* d = FNDESC(p[SIZE(adm) - 1]);
      if (LIKELY(SIZE(adm) - 1 == d->arity)) { CNT_AP(0, 1); return d->aplast(hp, sp, f, a K2); }
    }
  }
  return ap1_slow(hp, sp, f, a K2);
}
/* ap1 in tail position, with a guaranteed jump */
#define TAIL_AP1(f, a) do { cell f_ = (f), x_ = (a); \
  if (LIKELY(ISP(f_))) { cell adm_ = *PTR(f_); \
    if (LIKELY(TYPE(adm_) == T_CURRIED)) { FnDesc* d_ = FNDESC(PTR(f_)[SIZE(adm_) - 1]); \
      if (LIKELY(SIZE(adm_) - 1 == d_->arity)) { CNT_AP(0, 1); MUSTTAIL return d_->aplast(hp, sp, f_, x_ K2); } } } \
  MUSTTAIL return ap1_slow(hp, sp, f_, x_ K2); } while (0)

/* ---- reflection (vm/instr/aux_reflection.c, aux_constr.c, aux_meta.c,
   aux_marray.c), with the same results as the VM. Mind the order of the
   fields: the VM stores the fields of a node in reverse source order (gen1
   pushes the arguments in reverse), sapl2c in source order; getField
   gives the field with that source number in both, except for a closure, where
   the VM gives the stored field (so counted from the end). The generated
   program supplies the names: con_name_of and lookup_find. ---- */
static const char* con_name_of(int tid, int aux);
static int lookup_find(const char* name, FnDesc** d, int* tid, int* aux, int* ar);
static inline cell r_typeid(cell v) {
  switch (v & 3) {
    case 0: return SL(1);
    case 2: return SL(2);
    case 3: return SL(-1);
  }
  cell a = *PTR(v);
  if (TYPE(a) == T_CONSTR) return SL((a >> 12) & 0xFFFF);
  if (TYPE(a) == T_STR) return SL(3);
  if (TYPE(a) == T_CLOSURE || TYPE(a) == T_CURRIED) return SL(4);
  return SL(0);
}
static NOINLINE R r_name(cell* hp, cell* sp, cell v) {
  const char* n = NULL;
  if (ISP(v)) {
    cell a = *PTR(v);
    if (TYPE(a) == T_CONSTR) n = con_name_of((int)((a >> 12) & 0xFFFF), AUXF(a));
    else if (TYPE(a) == T_CLOSURE || TYPE(a) == T_CURRIED) n = NODEFN_ANY(v)->name;
  }
  if (!n) RET(v);
  return mkstr(hp, sp, n, (int64_t)strlen(n));
}
static inline cell r_arity(cell v) {
  if (!ISP(v)) return SL(0);
  cell a = *PTR(v);
  if (TYPE(a) == T_CLOSURE || TYPE(a) == T_CURRIED) return SL(NODEFN_ANY(v)->arity);
  return SL(0);                          /* a constructor: nrargs, and the VM does not set that */
}
static inline cell r_remaining(cell v) {
  if (!ISP(v)) return SL(0);
  cell a = *PTR(v);
  if (TYPE(a) == T_CLOSURE || TYPE(a) == T_CURRIED) {
    int64_t rem = NODEFN_ANY(v)->arity - (TYPE(a) == T_CLOSURE ? THUNK_NARGS(PTR(v)) : SIZE(a) - 2);
    return SL(rem < 0 ? 0 : rem);
  }
  return SL(0);
}
static inline cell* r_field(cell obj, cell idx, int strict) {
  if (!ISP(obj)) { if (strict) rt_fail("GetField called on non-pointer"); return NULL; }
  cell* p = PTR(obj); cell a = p[0]; int64_t i = NUM(idx);
  if (TYPE(a) == T_CONSTR) { if (i >= 0 && i < SIZE(a) - 1) return p + 1 + i; }
  else if (TYPE(a) == T_CURRIED || TYPE(a) == T_CLOSURE) {
    int64_t k = TYPE(a) == T_CLOSURE ? THUNK_NARGS(p) : SIZE(a) - 2;
    if (i >= 0 && i < k) return p + 1 + (k - 1 - i);
  }
  if (strict) rt_fail("GetField: index outside the node");
  return NULL;
}
static inline cell r_getfield(cell obj, cell idx) { return *r_field(obj, idx, 1); }
static inline cell r_setfield(cell obj, cell idx, cell val) {
  if (!ISP(obj)) rt_fail("SetField called on non-pointer");
  cell* p = PTR(obj); cell a = p[0]; int64_t i = NUM(idx);
  if (TYPE(a) == T_CONSTR && i >= 0 && i < SIZE(a) - 1) { p[1 + i] = val; return obj; }
  rt_fail("SetField: not a constructor or index outside the node");
  return obj;
}
static inline cell r_fieldisvalue(cell obj, cell idx) {
  cell* f = r_field(obj, idx, 0);
  if (!f) return SL(0);
  return SL(!ISP(*f) || TYPE(*PTR(*f)) != T_CLOSURE);
}
static NOINLINE R r_applydyn(cell* hp, cell* sp, cell f, cell list) {
  int n = 0;
  for (cell l = list; ISP(l) && TYPE(*PTR(l)) == T_CONSTR && AUXF(*PTR(l)) == 1; l = PTR(l)[2]) n++;
  if (n == 0) {
    if (ISP(f) && TYPE(*PTR(f)) == T_CLOSURE) { sp[0] = list; EVALK(f, 1, (void)0, (void)0); list = sp[0]; }
    else if (ISP(f) && TYPE(*PTR(f)) == T_BOXED) f = PTR(f)[1];
    if (ISP(f) && TYPE(*PTR(f)) == T_CURRIED) {
      cell* p = PTR(f); int k = (int)SIZE(p[0]) - 2; FnDesc* d = FNDESC(p[k + 1]);
      if (d->arity == 0 && k == 0 && d->thunk) return d->thunk(hp, sp, f K1);
      if (k == d->arity && d->stk) {
        for (int i = 0; i < k; i++) sp[i] = p[i + 1];
        return d->stk(hp, sp + k K0);
      }
    }
    RET(f);
  }
  if (!ISP(f) || (TYPE(*PTR(f)) != T_CURRIED && TYPE(*PTR(f)) != T_CLOSURE && TYPE(*PTR(f)) != T_BOXED))
    vm_fault(hp, ISP(f) ? "runtime error: applyDynamic expects a function, got another heap object"
                        : "runtime error: applyDynamic expects a function, got a number or char");
  if (n > 8) rt_fail("applyDynamic with more than 8 arguments");
  sp[0] = f;
  int i = 1;
  for (cell l = list; i <= n; l = PTR(l)[2]) sp[i++] = PTR(l)[1];
  return APPLY_N(hp, sp + n + 1, n);
}
static NOINLINE R r_lookup(cell* hp, cell* sp, cell name) {
  if (!IS_STR(name)) rt_fail("lookup: not a string");
  const char* s = (const char*)(PTR(name) + 2);
#ifdef R2W_INCR
  if (strncmp(s, "@meta:type:", 11) == 0) return r2w_meta_type(hp, sp, s + 11);
#endif
  if (s[0] == '@') rt_fail("lookup \"@...\" (metadata, loading code): not in native code");
  FnDesc* d; int tid, aux, ar;
  if (!lookup_find(s, &d, &tid, &aux, &ar)) RET(SL(0));
  if (HEAPFULL(2)) GC(0);
  cell* r = hp;
  if (!d) { hp += 1; r[0] = ADM(T_CONSTR, tid, aux, 1); RET(TAGP(r)); }   /* constructor without fields */
  hp += 2; r[0] = ADM_CURR(0); r[1] = FNCELL(*d);
  RET(TAGP(r));
}
/* ---- pack x, packMax max x, unpack s (27 November 2026): the same text as
   the VM (vm/dynamics.h), so that a value from a native program can be read
   back in the VM and the other way round. An own stack (a list of 100,000
   elements), no allocation while walking. The program supplies, for each
   function and constructor, name, type, arity and entry (dyn_tabel; empty if
   it does not use pack/unpack). `strikt`: the strict parameters (bit i). The
   VM picks the entry per node: a thunk with evaluated strict arguments
   points to the strict one (`S`), otherwise the lazy one (`L`; funcRefLabel in
   gen1). Here: `S` if the function has no strict parameters or if those
   arguments are not thunks (or were: BOXED); a partial application
   and a function value `L` for a strict parameter. A constructor as a
   function is the function __con_C, as in the VM. A constructor without
   fields is shared natively (con_tab), not in the VM: never `=k`. ---- */
typedef struct { const char* name; const char* tname; FnDesc* d; int tid, aux, arity; uint64_t strikt; } DynFn;
static int dyn_tabel(const DynFn** t);

/* a small hash table: key (64 bits, not 0) -> number */
typedef struct { uint64_t* k; int64_t* v; int64_t cap, n; } DynMap;
static uint64_t dyn_h(uint64_t x) { x ^= x >> 33; x *= 0xff51afd7ed558ccdULL; x ^= x >> 33; return x; }
static int64_t* dyn_slot(DynMap* m, uint64_t key, int create) {
  if (create && (m->n + 1) * 2 > m->cap) {
    DynMap o = *m;
    m->cap = o.cap ? o.cap * 2 : 1024; m->n = 0;
    m->k = (uint64_t*)calloc((size_t)m->cap, sizeof(uint64_t)); m->v = (int64_t*)calloc((size_t)m->cap, sizeof(int64_t));
    for (int64_t i = 0; i < o.cap; i++) if (o.k[i]) *dyn_slot(m, o.k[i], 1) = o.v[i];
    free(o.k); free(o.v);
  }
  if (!m->cap) return NULL;
  for (uint64_t i = dyn_h(key) & (uint64_t)(m->cap - 1);; i = (i + 1) & (uint64_t)(m->cap - 1)) {
    if (m->k[i] == key) return &m->v[i];
    if (!m->k[i]) { if (!create) return NULL; m->k[i] = key; m->v[i] = 0; m->n++; return &m->v[i]; }
  }
}
static void dyn_free(DynMap* m) { free(m->k); free(m->v); m->k = NULL; m->v = NULL; m->cap = m->n = 0; }

/* An alias (function, aux -1; 29 November 2026): in the module mode of retag2wasm a
   thunk of a function from another module `f a1..ak` becomes a thunk of an own stub
   `__extt_<f>_<k>` (sapl2c.cfp, s2addExtt). It is in the table under the name of f, with
   aux -1: pack then writes f (dyn_doel: the index + 1 of f, 0 if f is not there), and unpack
   by name skips aliases. Natively (no modules) there are none. */
#define DYN_IS_ALIAS(f) (!(f)->tname && (f)->aux == -1)
static uint64_t dyn_strh(const char* b, int64_t n);

/* the program's table, with indexes on FnDesc and on (type, constructor) */
static const DynFn* dyn_t; static int dyn_n = -1; static DynMap dyn_opdesc, dyn_opcon;
static int* dyn_doel; static int dyn_doel_cap;
static void dyn_init(void) {
  if (dyn_n >= 0) return;
  dyn_n = dyn_tabel(&dyn_t);
  for (int i = 0; i < dyn_n; i++) {
    if (dyn_t[i].d) { int64_t* v = dyn_slot(&dyn_opdesc, (uint64_t)(uintptr_t)dyn_t[i].d, 1); if (!*v) *v = i + 1; }
    if (dyn_t[i].tname) *dyn_slot(&dyn_opcon, ((uint64_t)dyn_t[i].tid << 8 | (uint64_t)dyn_t[i].aux) + 1, 1) = i + 1;
  }
  /* aliases: the first function (not an alias) with the same name; the table has the
     newest module first, the way unpack searches by name */
  if (dyn_n > dyn_doel_cap) { free(dyn_doel); dyn_doel_cap = dyn_n; dyn_doel = (int*)malloc((size_t)dyn_doel_cap * sizeof(int)); }
  DynMap byname = {0};
  int aliassen = 0;
  for (int i = 0; i < dyn_n; i++) {
    dyn_doel[i] = 0;
    if (DYN_IS_ALIAS(dyn_t + i)) { aliassen = 1; continue; }
    if (dyn_t[i].tname) continue;
    int64_t* v = dyn_slot(&byname, dyn_strh(dyn_t[i].name, (int64_t)strlen(dyn_t[i].name)), 1);
    if (!*v) *v = i + 1;
  }
  if (aliassen)
    for (int i = 0; i < dyn_n; i++) {
      if (!DYN_IS_ALIAS(dyn_t + i)) continue;
      const char* nm = dyn_t[i].name;
      int64_t* v = dyn_slot(&byname, dyn_strh(nm, (int64_t)strlen(nm)), 0);
      if (v && !strcmp(dyn_t[*v - 1].name, nm)) { dyn_doel[i] = (int)*v; continue; }
      for (int j = 0; j < dyn_n; j++)     /* a hash collision: linear */
        if (!dyn_t[j].tname && !DYN_IS_ALIAS(dyn_t + j) && !strcmp(dyn_t[j].name, nm)) { dyn_doel[i] = j + 1; break; }
    }
  dyn_free(&byname);
}
static const DynFn* dyn_vanDesc(FnDesc* d) { dyn_init(); int64_t* v = dyn_slot(&dyn_opdesc, (uint64_t)(uintptr_t)d, 0); return v ? dyn_t + *v - 1 : NULL; }
static const DynFn* dyn_vanCon(int tid, int aux) { dyn_init(); int64_t* v = dyn_slot(&dyn_opcon, ((uint64_t)tid << 8 | (uint64_t)aux) + 1, 0); return v ? dyn_t + *v - 1 : NULL; }

/* a growing text */
typedef struct { char* b; int64_t n, cap; } DynBuf;
static void dyn_put(DynBuf* o, const char* s, int64_t n) {
  if (o->n + n + 1 > o->cap) { o->cap = (o->n + n + 1) * 2; o->b = (char*)realloc(o->b, (size_t)o->cap); }
  memcpy(o->b + o->n, s, (size_t)n); o->n += n;
}
static void dyn_puts(DynBuf* o, const char* s) { dyn_put(o, s, (int64_t)strlen(s)); }

static cell dyn_deref(cell c) { while (ISP(c) && TYPE(*PTR(c)) == T_BOXED) c = PTR(c)[1]; return c; }
static int64_t dyn_nvelden(cell* p) {
  int t = TYPE(p[0]);
  return t == T_CONSTR ? SIZE(p[0]) - 1 : t == T_CLOSURE ? THUNK_NARGS(p) : t == T_CURRIED ? SIZE(p[0]) - 2 : 0;
}
/* field i in source order: sapl2c stores fields and arguments that way (the VM in reverse) */
#define DYN_VELD(p, i) ((p)[1 + (i)])

typedef struct { cell* b; int64_t n, cap; } DynStk;
static void dyn_push(DynStk* s, cell c) {
  if (s->n == s->cap) { s->cap = s->cap ? s->cap * 2 : 1024; s->b = (cell*)realloc(s->b, (size_t)s->cap * sizeof(cell)); }
  s->b[s->n++] = c;
}

/* round 1: how often each node is reached (limit >= 0: stop above limit nodes) */
static void dyn_tel(DynMap* gezien, cell root, int64_t limit) {
  DynStk st = {0};
  dyn_push(&st, root);
  while (st.n) {
    if (limit >= 0 && gezien->n > limit) break;
    cell c = dyn_deref(st.b[--st.n]);
    if (!ISP(c)) continue;
    cell* p = PTR(c);
    int64_t* v = dyn_slot(gezien, (uint64_t)(uintptr_t)p, 1);
    if ((*v)++ > 0) continue;
    for (int64_t i = dyn_nvelden(p) - 1; i >= 0; i--) dyn_push(&st, DYN_VELD(p, i));
  }
  free(st.b);
}

/* round 2: writing out. On the stack: a node, or 1 for " " (a cell with
   tag 00 is an int, and that needs no space: 1 is not a valid tagged value
   we push, because ints are written out at once). */
#define DYN_SPATIE ((cell)-1)
static const char* dyn_schrijf(DynBuf* o, DynMap* gezien, cell root) {
  DynMap ids = {0}; int64_t nextkid = 0; char b[96];
  DynStk st = {0};
  const char* errmsg = NULL;
  dyn_push(&st, root);
  while (st.n && !errmsg) {
    cell c0 = st.b[--st.n];
    if (c0 == DYN_SPATIE) { dyn_put(o, " ", 1); continue; }
    cell c = dyn_deref(c0);
    switch (c & 3) {
      case 0: snprintf(b, sizeof b, "i%lld", (long long)NUM(c)); dyn_puts(o, b); continue;
      case 2: snprintf(b, sizeof b, "f%08x", (unsigned)((uint64_t)c >> 2)); dyn_puts(o, b); continue;
      case 3: snprintf(b, sizeof b, "c%lld", (long long)NUM(c)); dyn_puts(o, b); continue;
    }
    cell* p = PTR(c); cell a = p[0];
    int64_t* gz = dyn_slot(gezien, (uint64_t)(uintptr_t)p, 0);
    if (gz && *gz > 1 && !(TYPE(a) == T_CONSTR && SIZE(a) == 1)) {
      int64_t* id = dyn_slot(&ids, (uint64_t)(uintptr_t)p, 0);
      if (id) { snprintf(b, sizeof b, "@%lld", (long long)(*id - 1)); dyn_puts(o, b); continue; }
      id = dyn_slot(&ids, (uint64_t)(uintptr_t)p, 1);
      *id = ++nextkid;
      snprintf(b, sizeof b, "=%lld ", (long long)(nextkid - 1)); dyn_puts(o, b);
    }
    int64_t n = dyn_nvelden(p);
    const DynFn* f = NULL;
    int asValue = 0;     /* a thunk (of a stub) that yields the function value f: P f, like the VM */
    switch (TYPE(a)) {
      case T_STR: {
        int es = AUXF(a); int64_t len = (int64_t)p[1];
        snprintf(b, sizeof b, "s%d:%lld:", es, (long long)len); dyn_puts(o, b);
        dyn_put(o, (const char*)(p + 2), len * es);
        continue;
      }
      case T_CONSTR:
        f = dyn_vanCon((int)((a >> 12) & 0xFFFF), AUXF(a));
        if (!f) { errmsg = "constructor without a name (no table)"; continue; }
        snprintf(b, sizeof b, " %lld", (long long)n);
        dyn_puts(o, "K "); dyn_puts(o, f->tname); dyn_puts(o, " "); dyn_puts(o, f->name); dyn_puts(o, b);
        break;
      case T_CLOSURE: case T_CURRIED:
        f = dyn_vanDesc(NODEFN_ANY(c));
        if (!f) { errmsg = "function without a name (no table)"; continue; }
        if (DYN_IS_ALIAS(f)) {     /* a stub __extt_<g>_<k>: write g */
          int g = dyn_doel[f - dyn_t];
          if (!g) { errmsg = "function from another module without a name (no table)"; continue; }
          f = dyn_t + g - 1;
          if (TYPE(a) != T_CLOSURE) { errmsg = "function value of a stub"; continue; }
          if (n == 0 && f->arity > 0) asValue = 1;
          else if (n != f->arity) { errmsg = "thunk with a different number of arguments than the function"; continue; }
        }
        if (f->tname) {
          if (TYPE(a) != T_CURRIED) { errmsg = "thunk of a constructor"; continue; }
          snprintf(b, sizeof b, " %lld", (long long)n);
          dyn_puts(o, "Q "); dyn_puts(o, f->tname); dyn_puts(o, " "); dyn_puts(o, f->name); dyn_puts(o, b);
          break;
        }
        dyn_puts(o, TYPE(a) == T_CLOSURE && !asValue ? "T " : "P ");     /* a function value: P f x 0, like the VM */
        dyn_puts(o, f->name);
        {
          int lui = f->strikt != 0;
          if (lui && TYPE(a) == T_CLOSURE && !asValue) {
            lui = 0;
            for (int64_t i = 0; i < n && i < 64; i++)
              if (((f->strikt >> i) & 1) && ISP(DYN_VELD(p, i)) && (TYPE(*PTR(DYN_VELD(p, i))) == T_CLOSURE || TYPE(*PTR(DYN_VELD(p, i))) == T_BOXED)) lui = 1;
          }
          dyn_puts(o, lui ? " L" : " S");
        }
        snprintf(b, sizeof b, " %lld", (long long)n); dyn_puts(o, b);
        break;
      default:
        errmsg = "unknown cell kind";
        continue;
    }
    for (int64_t i = n - 1; i >= 0; i--) { dyn_push(&st, DYN_VELD(p, i)); dyn_push(&st, DYN_SPATIE); }
  }
  free(st.b); dyn_free(&ids);
  return errmsg;
}

static NOINLINE R r_packmax(cell* hp, cell* sp, cell max, cell v) {
  DynMap gezien = {0}; DynBuf o = {0};
  int64_t m = NUM(max);
  if (m >= 0) {
    dyn_tel(&gezien, v, m);
    if (gezien.n > m) { dyn_free(&gezien); return mkstr(hp, sp, "", 0); }
    dyn_free(&gezien);
  }
  dyn_tel(&gezien, v, -1);
  const char* f = dyn_schrijf(&o, &gezien, v);
  dyn_free(&gezien);
  if (f) { char m_[160]; snprintf(m_, sizeof m_, "pack: %s", f); free(o.b); vm_fault(hp, m_); }
  R r = mkstr(hp, sp, o.n ? o.b : "", o.n);
  free(o.b);
  return r;
}
static R r_pack(cell* hp, cell* sp, cell v) { return r_packmax(hp, sp, SL(-1), v); }

/* unpack: first read the whole text (C memory), then make the nodes (each
   node made is on sp as a root, its fields 0 at first), then fill in the
   fields. A thunk as the root comes back as it is: the generator treats the
   result as lazy and evaluates it where needed (like `force` after unpack in
   gen1), also in retag2wasm, where the runtime cannot evaluate a thunk. */
typedef struct { char kind; cell val; const DynFn* f; int64_t n, kid0, strOff, strLen, cells; int es; } DynNode;
typedef struct {
  const char* t; int64_t len, pos;
  DynNode* k; int64_t nk, capk;
  int64_t* kids; int64_t nkids, capkids;
  DynMap shared; DynMap byname;
  char err[200];
  char missing[160];
} DynReader;
static int dyn_lerr(DynReader* L, const char* m, const char* x) {
  if (!L->err[0]) snprintf(L->err, sizeof L->err, "unpack: %s%s (at character %lld)", m, x ? x : "", (long long)L->pos);
  return 0;
}
static int dyn_token(DynReader* L, const char** b, int64_t* n) {
  while (L->pos < L->len && L->t[L->pos] == ' ') L->pos++;
  int64_t s = L->pos;
  while (L->pos < L->len && L->t[L->pos] != ' ') L->pos++;
  if (s == L->pos) return dyn_lerr(L, "text ends too early", NULL);
  *b = L->t + s; *n = L->pos - s;
  return 1;
}
static int dyn_number(DynReader* L, const char* b, int64_t n, int base, long long* v) {
  char tmp[64];
  if (n <= 0 || n >= (int64_t)sizeof tmp) return dyn_lerr(L, "no number", NULL);
  memcpy(tmp, b, (size_t)n); tmp[n] = 0;
  char* e; *v = strtoll(tmp, &e, base);
  if (*e || e == tmp) { snprintf(L->err, sizeof L->err, "unpack: no number in '%s' (at character %lld)", tmp, (long long)L->pos); return 0; }
  return 1;
}
static uint64_t dyn_strh(const char* b, int64_t n) {
  uint64_t h = 1469598103934665603ULL;
  for (int64_t i = 0; i < n; i++) { h ^= (unsigned char)b[i]; h *= 1099511628211ULL; }
  return h | 1;
}
/* a function (tname NULL) or constructor (tname given) by name */
static const DynFn* dyn_find(DynReader* L, const char* tn, int64_t tl, const char* nm, int64_t nl) {
  if (!L->byname.cap) {
    dyn_init();
    for (int i = 0; i < dyn_n; i++) {
      if (DYN_IS_ALIAS(dyn_t + i)) continue;     /* unpack makes the function itself, not the stub */
      uint64_t h = dyn_strh(dyn_t[i].name, (int64_t)strlen(dyn_t[i].name));
      if (dyn_t[i].tname) h = dyn_h(h ^ dyn_strh(dyn_t[i].tname, (int64_t)strlen(dyn_t[i].tname)));
      int64_t* v = dyn_slot(&L->byname, h, 1);
      if (!*v) *v = i + 1; else *v = -1;     /* botsing: lineair zoeken */
    }
  }
  uint64_t h = dyn_strh(nm, nl);
  if (tn) h = dyn_h(h ^ dyn_strh(tn, tl));
  int64_t* v = dyn_slot(&L->byname, h, 0);
  if (!v) return NULL;
  for (int i = *v > 0 ? (int)*v - 1 : 0; i < dyn_n; i++) {
    const DynFn* f = dyn_t + i;
    if (!DYN_IS_ALIAS(f) && (int64_t)strlen(f->name) == nl && !memcmp(f->name, nm, (size_t)nl) && (!tn) == (!f->tname)
        && (!tn || ((int64_t)strlen(f->tname) == tl && !memcmp(f->tname, tn, (size_t)tl)))) return f;
    if (*v > 0) break;
  }
  return NULL;
}
static int64_t dyn_read_node(DynReader* L) {
  const char* t; int64_t tn; long long x;
  if (!dyn_token(L, &t, &tn)) return -1;
  int64_t share = -1;
  if (t[0] == '=') { if (!dyn_number(L, t + 1, tn - 1, 10, &x)) return -1; share = x; if (!dyn_token(L, &t, &tn)) return -1; }
  DynNode k; memset(&k, 0, sizeof k);
  switch (t[0]) {
    case 'i':
      if (!dyn_number(L, t + 1, tn - 1, 10, &x)) return -1;
      if (NUM(SL(x)) != x) { char m[80]; snprintf(m, sizeof m, "number i%lld does not fit in a word", x); return dyn_lerr(L, m, NULL) - 1; }
      k.kind = 'v'; k.val = SL(x); break;
    case 'c': if (!dyn_number(L, t + 1, tn - 1, 10, &x)) return -1; k.kind = 'v'; k.val = SLC(x); break;
    case 'f':
      if (!dyn_number(L, t + 1, tn - 1, 16, &x)) return -1;
      if (x < 0 || x > 0xffffffffLL) return dyn_lerr(L, "verkeerde float", NULL) - 1;
      k.kind = 'v'; k.val = (cell)(((uint64_t)x << 2) | 2); break;
    case '@': if (!dyn_number(L, t + 1, tn - 1, 10, &x)) return -1; k.kind = '@'; k.val = x; break;
    case 's': {
      /* s<es>:<length>:<bytes>; the bytes can contain spaces */
      int64_t s0 = L->pos - tn, i = s0 + 1;
      int64_t c1 = i; while (c1 < L->len && L->t[c1] != ':') c1++;
      int64_t c2 = c1 + 1; while (c2 < L->len && L->t[c2] != ':') c2++;
      if (c1 >= L->len || c2 >= L->len) return dyn_lerr(L, "verkeerde string", NULL) - 1;
      long long es, ln;
      if (!dyn_number(L, L->t + i, c1 - i, 10, &es) || !dyn_number(L, L->t + c1 + 1, c2 - c1 - 1, 10, &ln)) return -1;
      if (es < 1 || es > 8 || ln < 0) return dyn_lerr(L, "verkeerde string", NULL) - 1;
      k.kind = 's'; k.es = (int)es; k.strLen = ln; k.strOff = c2 + 1;
      int64_t bytes = ln * es;
      if (k.strOff + bytes > L->len) return dyn_lerr(L, "string past the end", NULL) - 1;
      L->pos = k.strOff + bytes;
      if (L->pos < L->len && L->t[L->pos] != ' ') return dyn_lerr(L, "no space after a string", NULL) - 1;
      k.cells = 2 + (bytes + (es == 1 ? 1 : 0) + 7) / 8;
      break;
    }
    case 'K': case 'Q': {
      const char *a, *c, *nn; int64_t an, cn, nnn;
      if (!dyn_token(L, &a, &an) || !dyn_token(L, &c, &cn) || !dyn_token(L, &nn, &nnn) || !dyn_number(L, nn, nnn, 10, &x)) return -1;
      k.kind = t[0]; k.n = x;
      k.f = dyn_find(L, a, an, c, cn);
      if (!k.f) {
        snprintf(L->missing, sizeof L->missing, "C:%.*s.%.*s", (int)an, a, (int)cn, c);
        char m[160]; snprintf(m, sizeof m, "%.*s.%.*s", (int)an, a, (int)cn, c);
        return dyn_lerr(L, "unknown constructor ", m) - 1;
      }
      if (t[0] == 'K' ? k.n != k.f->arity : (k.n >= k.f->arity || !k.f->d)) {
        char m[160]; snprintf(m, sizeof m, "constructor %s has arity %d, not %lld", k.f->name, k.f->arity, (long long)k.n);
        return dyn_lerr(L, m, NULL) - 1;
      }
      k.cells = t[0] == 'K' ? k.n + 1 : k.n + 2;
      break;
    }
    case 'T': case 'P': case 'F': {
      const char *a, *ing, *nn; int64_t an, ingn, nnn;
      if (!dyn_token(L, &a, &an) || !dyn_token(L, &ing, &ingn)) return -1;
      if (ingn != 1 || (ing[0] != 'S' && ing[0] != 'L')) { char m[160]; snprintf(m, sizeof m, "%.*s", (int)an, a); return dyn_lerr(L, "expected S or L after ", m) - 1; }
      int64_t dp = 0; while (dp < an && a[dp] != ':') dp++;     /* name:address (codehash): only the name */
      k.kind = t[0];
      k.f = dyn_find(L, NULL, 0, a, dp);
      if (!k.f) {
        snprintf(L->missing, sizeof L->missing, "F:%.*s", (int)dp, a);
        char m[160]; snprintf(m, sizeof m, "%.*s", (int)dp, a);
        return dyn_lerr(L, "unknown function ", m) - 1;
      }
      if (t[0] != 'F') { if (!dyn_token(L, &nn, &nnn) || !dyn_number(L, nn, nnn, 10, &x)) return -1; k.n = x; }
      if (t[0] == 'T' && k.n != k.f->arity) {
        char m[200]; snprintf(m, sizeof m, "thunk of %s with %lld arguments, arity %d", k.f->name, (long long)k.n, k.f->arity);
        return dyn_lerr(L, m, NULL) - 1;
      }
      if (t[0] == 'P' && k.n >= k.f->arity) {
        char m[200]; snprintf(m, sizeof m, "partial application of %s with %lld arguments, arity %d", k.f->name, (long long)k.n, k.f->arity);
        return dyn_lerr(L, m, NULL) - 1;
      }
      if (!k.f->d || (t[0] == 'T' ? !k.f->d->thunk : !k.f->d->aplast && k.f->arity > 0)) return dyn_lerr(L, "function without an entry ", k.f->name) - 1;
      k.cells = t[0] == 'T' ? THUNK_CELLEN(k.n) : k.n + 2;
      break;
    }
    default: { char m[80]; snprintf(m, sizeof m, "%.*s", (int)(tn > 40 ? 40 : tn), t); return dyn_lerr(L, "unknown token ", m) - 1; }
  }
  if (k.n < 0 || k.n > 255) return dyn_lerr(L, "wrong number of fields", NULL) - 1;
  if (share >= 0) {
    int64_t* v = dyn_slot(&L->shared, (uint64_t)share + 1, 1);
    if (k.kind == '@' || *v) return dyn_lerr(L, "wrongly shared node", NULL) - 1;
    *v = L->nk + 1;
  }
  k.kid0 = L->nkids;
  if (L->nkids + k.n > L->capkids) { L->capkids = (L->nkids + k.n) * 2 + 64; L->kids = (int64_t*)realloc(L->kids, (size_t)L->capkids * sizeof(int64_t)); }
  L->nkids += k.n;
  if (L->nk == L->capk) { L->capk = L->capk ? L->capk * 2 : 256; L->k = (DynNode*)realloc(L->k, (size_t)L->capk * sizeof(DynNode)); }
  L->k[L->nk] = k;
  return L->nk++;
}
static int dyn_read(DynReader* L) {
  typedef struct { int64_t node, nextkid; } Open;
  Open* open = NULL; int64_t no = 0, cap = 0;
  int ok = 1;
  if (dyn_read_node(L) < 0) return 0;
  if (L->k[0].n > 0) { cap = 64; open = (Open*)malloc(cap * sizeof(Open)); open[no++] = (Open){ 0, 0 }; }
  while (no) {
    Open* o = &open[no - 1];
    if (o->nextkid == L->k[o->node].n) { no--; continue; }
    int64_t parent = o->node, kidpos = o->nextkid++;
    int64_t k = dyn_read_node(L);
    if (k < 0) { ok = 0; break; }
    L->kids[L->k[parent].kid0 + kidpos] = k;
    if (L->k[k].n > 0) {
      if (no == cap) { cap *= 2; open = (Open*)realloc(open, cap * sizeof(Open)); }
      open[no++] = (Open){ k, 0 };
    }
  }
  free(open);
  if (!ok) return 0;
  while (L->pos < L->len && L->t[L->pos] == ' ') L->pos++;
  if (L->pos != L->len) return dyn_lerr(L, "text after the end of the value", NULL);
  for (int64_t i = 0; i < L->nk; i++)
    if (L->k[i].kind == '@' && !dyn_slot(&L->shared, (uint64_t)L->k[i].val + 1, 0)) {
      char m[64]; snprintf(m, sizeof m, "@%lld without =", (long long)L->k[i].val); return dyn_lerr(L, m, NULL);
    }
  return 1;
}

/* the cell of node i (after making it): a word, a shared node or a heap node */
static cell dyn_cell(DynReader* L, int64_t* slot, cell* sp, int64_t i) {
  while (L->k[i].kind == '@') i = *dyn_slot(&L->shared, (uint64_t)L->k[i].val + 1, 0) - 1;
  return L->k[i].kind == 'v' ? L->k[i].val : sp[slot[i]];
}
static NOINLINE R dyn_build(DynReader* L, const char* text, cell* hp, cell* sp) {
  /* make the nodes; node i with cells is on sp[slot[i]] */
  int64_t nh = 0;
  for (int64_t i = 0; i < L->nk; i++) if (L->k[i].cells) nh++;
  int64_t* slot = (int64_t*)malloc((size_t)(L->nk + 1) * sizeof(int64_t));
#ifdef R2W_GROW_STACK
  if (sp + nh + 16 > stack + stack_cap) sp = stack_grow_to(sp, (size_t)(sp - stack) + (size_t)nh + 65536);
#else
  if (sp + nh + 16 > stack + STACKCELLS) rt_fail("unpack: too many nodes for the stack");
#endif
  int64_t j = 0;
  for (int64_t i = 0; i < L->nk; i++) {
    DynNode* k = &L->k[i];
    if (!k->cells) continue;
    if (HEAPFULL(k->cells)) { GC(j); if (hp + k->cells > hend) rt_fail("unpack: no room on the heap"); }
    cell* p = hp; hp += k->cells;
    switch (k->kind) {
      case 's':
        p[0] = ADM(T_STR, 0, k->es, k->cells); p[1] = k->strLen;
        memset(p + 2, 0, (size_t)(k->cells - 2) * 8);
        memcpy((char*)(p + 2), text + k->strOff, (size_t)(k->strLen * k->es));
        break;
      case 'K': p[0] = ADM(T_CONSTR, k->f->tid, k->f->aux, k->cells); break;
      case 'T': THUNK_MAKE(p, k->f->d, k->n); break;
      default:  p[0] = ADM_CURR(k->n); p[k->cells - 1] = FNCELL(*k->f->d); break;   /* P, F, Q */
    }
    if (k->kind != 's') for (int64_t f = 0; f < k->n; f++) p[1 + f] = SL(0);
    slot[i] = j;
    sp[j++] = TAGP(p);
  }
  for (int64_t i = 0; i < L->nk; i++) {
    DynNode* k = &L->k[i];
    if (!k->cells || k->kind == 's') continue;
    cell* p = PTR(sp[slot[i]]);
    for (int64_t f = 0; f < k->n; f++) p[1 + f] = dyn_cell(L, slot, sp, L->kids[k->kid0 + f]);
  }
  cell v = dyn_cell(L, slot, sp, 0);
  free(slot);
  RET(v);     /* can be a thunk: the program evaluates it (primitive "lazy") */
}

static NOINLINE R r_unpack(cell* hp, cell* sp, cell s) {
  if (!IS_STR(s) || AUXF(*PTR(s)) != 1) vm_fault(hp, "unpack: expects a string (not a list of chars)");
  DynReader L; memset(&L, 0, sizeof L);
  L.len = (int64_t)PTR(s)[1];
  char* text = (char*)malloc((size_t)L.len + 1);
  memcpy(text, (char*)(PTR(s) + 2), (size_t)L.len); text[L.len] = 0;
  L.t = text;
  if (!dyn_read(&L)) {
    char m[200]; memcpy(m, L.err, sizeof m);
    free(text); free(L.k); free(L.kids); dyn_free(&L.shared); dyn_free(&L.byname);
    vm_fault(hp, m);
  }
  R r = dyn_build(&L, text, hp, sp);
  free(text); free(L.k); free(L.kids); dyn_free(&L.shared); dyn_free(&L.byname);
  return r;
}

/* mutable arrays: a RECORD node [admin, x0 .. xn-1] (aux_marray.c) */
static NOINLINE R r_newmarr(cell* hp, cell* sp, cell n, cell x) {
  int64_t k = NUM(n);
  if (k < 0) rt_fail("newMArray: negative length");
  if (HEAPFULL(k + 1)) { sp[0] = x; GC(1); x = sp[0]; if (hp + k + 1 > hend) rt_fail("out of memory (no room for an array)"); }
  cell* r = hp; hp += k + 1;
  r[0] = ADM(T_RECORD, 0, 0, k + 1);
  for (int64_t i = 1; i <= k; i++) r[i] = x;
  RET(TAGP(r));
}
static inline cell* r_marr(cell a, cell i, const char* op) {
  int64_t k = NUM(i);
  if (k < 0 || k >= SIZE(*PTR(a)) - 1) rt_fail(op);
  return PTR(a) + 1 + k;
}
static inline cell r_readm(cell a, cell i) { return *r_marr(a, i, "readMArray: index outside the array"); }
static inline cell r_writem(cell a, cell i, cell x) { *r_marr(a, i, "writeMArray: index outside the array") = x; return a; }
static inline cell r_sizem(cell a) { return SL(SIZE(*PTR(a)) - 1); }

/* primitives with a catchable error check; hp is the caller's */
#define P_STRLEN(s) ({ cell s_ = (s); CHECK_STR(s_, "strlen"); str_len(s_); })
#define P_STRAT(i, s) ({ cell s_ = (s); CHECK_STR(s_, "strat"); str_at((i), s_); })
#define P_STRCMP(a, b) str_cmp((a), (b))
#define P_UPDATE(v, i, s) ({ cell s_ = (s); CHECK_STR(s_, "update"); str_update((v), (i), s_); })
#define P_PRINTSTRING(s) ({ cell s_ = (s); CHECK_STR(s_, "printString"); sys_printstring(s_); })
#define P_WRITEFILE(p, c) ({ cell p_ = (p), c_ = (c); CHECK_STR(p_, "writeFile"); CHECK_STR(c_, "writeFile"); sys_writefile(p_, c_); })
#define P_OPENFILE(p, m) ({ cell p_ = (p), m_ = (m); CHECK_STR(p_, "openFile"); CHECK_STR(m_, "openFile"); sys_openfile(p_, m_); })

/* show a value like printvalue in vm/printdebug.cpp (the result of
   start: "res: ..."). Fields in source order; the VM stores them in reverse and
   walks them from the end, so the same order on the screen. Function
   cells and heap addresses (box1_..) cannot be equal. */
static void print_value(cell v, int nl) {
  switch (v & 3) {
    case 0: if (nl) printf("%lld\n", (long long)NUM(v)); else printf(" %lld ", (long long)NUM(v)); return;
    case 2: if (nl) printf("%g\n", getflt(v)); else printf(" %g ", getflt(v)); return;
    case 3: {
      long long c = NUM(v);
      if (c == 39 || c == 92) printf("'\\%c'", (int)c);
      else if (c >= 32 && c < 127) printf("'%c'", (int)c);
      else if (c == 10) printf("'\\n'");
      else if (c == 9) printf("'\\t'");
      else printf("chr %lld", c);
      printf(nl ? "\n" : " ");
      return;
    }
  }
  cell* c = PTR(v); int64_t n = SIZE(c[0]);
  switch (TYPE(c[0])) {
    case T_CONSTR:
      if (n == 1) printf(" constr_%d", AUXF(c[0])); else printf("(constr_%d: ", AUXF(c[0]));
      for (int64_t i = 1; i < n; i++) print_value(c[i], 0);
      if (n > 1) printf(")");
      if (nl) printf("\n");
      return;
    case T_STR: printf("(string: %s", (char*)(c + 2)); printf(nl ? ")\n" : ")"); return;
    case T_RECORD:
      printf("(record: ");
      for (int64_t i = n - 1; i >= 1; i--) print_value(c[i], 0);
      printf(nl ? ")\n" : ")");
      return;
    case T_BOXED: print_value(c[1], nl); return;
    default:
      printf("[");
      for (int64_t i = TYPE(c[0]) == T_CLOSURE ? THUNK_NARGS(c) : n - 2; i >= 1; i--) print_value(c[i], 0);
      printf("]");
      if (nl) printf("\n");
  }
}

/* ---- start ---- */
#ifndef GEEN_UNIFORM
static R sapl_start(KP);
#else
static R sapl_start(cell* hp, cell* sp);
#endif
static void* run_thread(void* arg) {
  (void)arg;
  struct timespec t0, t1; clock_gettime(CLOCK_MONOTONIC, &t0);
#ifdef VM_RT
  hend = (cell*)vmb_end();
  cell r = sapl_start((cell*)vmb_heap(), stack K0).v;
  n_gc = vmb_nrgc();
#else
  hend = space[0] + heap_size;
#ifdef ALLOCWORDS
  R rr = sapl_start(space[0], stack K0); cell r = rr.v;
  n_alloc_w += rr.hp - (alloc_mark ? alloc_mark : space[0]);
#else
  cell r = sapl_start(space[0], stack K0).v;
#endif
#endif
  clock_gettime(CLOCK_MONOTONIC, &t1);
#ifdef SAPL_MAIN_ENTRY
  g_sapl_exit_code = ((r & 3) == 0) ? (int)NUM(r) : 0;
  fflush(stdout);
  if (getenv("JMVM_STATS") != NULL) {
    fprintf(stderr, "time %.1f ms, gc %ld", (t1.tv_sec - t0.tv_sec) * 1e3 + (t1.tv_nsec - t0.tv_nsec) / 1e6, n_gc);
#ifndef VM_RT
    fprintf(stderr, ", heap %lldM", (long long)(heap_size / 1000000));
#endif
    fprintf(stderr, "\n");
  }
#else
#ifndef SAPL_NO_RES_PREFIX
  printf("res: ");
#endif
  print_value(r, 1);
  fflush(stdout);
#ifdef SAPL_NO_RES_PREFIX
  if (getenv("JMVM_STATS") != NULL) {
#endif
  fprintf(stderr, "tijd %.1f ms, gc %ld", (t1.tv_sec - t0.tv_sec) * 1e3 + (t1.tv_nsec - t0.tv_nsec) / 1e6, n_gc);
#ifndef VM_RT
  fprintf(stderr, ", heap %lldM", (long long)(heap_size / 1000000));
#endif
#ifdef ALLOCWORDS
  fprintf(stderr, ", alloc_bytes %lld", (long long)n_alloc_w * 8);
#endif
#ifdef COUNTERS
  fprintf(stderr, ", creates %ld", n_creates);
  {
    static const char* weg[5] = { "ap1-snel", "precies", "te-weinig", "te-veel", "f-thunk" };
    for (int w = 0; w < 5; w++) for (int n = 0; n < 10; n++)
      if (ap_stat[w][n]) fprintf(stderr, ", ap %s/%d %ld", weg[w], n, ap_stat[w][n]);
  }
#endif
  fprintf(stderr, "\n");
#ifdef SAPL_NO_RES_PREFIX
  }
#endif
#endif
  return NULL;
}
#if defined(__EMSCRIPTEN__) || defined(__wasi__)
/* WebAssembly (trial, 20 Nov 2026, experiments/sapl2c/wasm/): no thread; the
   call stack is the wasm engine's (node --stack-size). Choose HEAPCELLS and
   STACKCELLS smaller: in wasm, malloc costs real memory at once. */
int main(void) {
#ifdef R2W_GROW_STACK
  init_stack_wasm();
#else
  if (!stack) stack = (cell*)malloc(sizeof(cell) * STACKCELLS);
#endif
#ifdef R2W_WASM_EH
  hsp = 0; g_payload = 0;
#endif
  if (!space[0]) {
    space[0] = (cell*)malloc(sizeof(cell) * HEAPCELLS);
    space[1] = (cell*)malloc(sizeof(cell) * HEAPCELLS);
  }
  open_files[0] = stdin; open_files[1] = stdout; open_files[2] = stderr;
  run_thread(NULL);
  return g_sapl_exit_code;
}
#else
int main(int argc, char** argv) {
  g_c_argc = argc > 1 ? argc - 1 : 0;
  g_c_argv = argc > 1 ? argv + 1 : NULL;
  /* the C stack is the call stack: an own thread with a large stack
     (only touched pages cost memory) */
  pthread_attr_t at; pthread_attr_init(&at);
#ifdef VM_RT
  stack = (cell*)vmb_init();
  caf_tab = (cell*)vmb_cafs(NCAFS);
  /* ADM must give the same word as the bit fields of Admin in vm/simtypes.h */
  if (ADM(T_CONSTR, 5, 3, 7) != vmb_admin(T_CONSTR, 5, 3, 7) || ADM_CURR(4) != vmb_admin(T_CURRIED, 0, 0, 6)
      || ADM(T_STR, 0, 1, 200000) != vmb_admin(T_STR, 0, 1, 200000)) rt_fail("ADM does not match the VM's Admin");
#else
  stack = (cell*)malloc(sizeof(cell) * STACKCELLS);
  space[0] = (cell*)malloc(sizeof(cell) * HEAPCELLS); space[1] = (cell*)malloc(sizeof(cell) * HEAPCELLS);
#endif
  open_files[0] = stdin; open_files[1] = stdout; open_files[2] = stderr;   /* like main_run.cpp */
  /* 4 GiB of stack where the system allows it. Linux refuses a reservation
     that does not fit in RAM plus swap (EAGAIN on a 4 GiB machine), so halve
     it until the thread starts; below 64 MiB give up with a message. */
  pthread_t th; int rc = -1;
  for (size_t sz = (size_t)1 << 32; sz >= ((size_t)1 << 26); sz >>= 1) {
    pthread_attr_setstacksize(&at, sz);
    if ((rc = pthread_create(&th, &at, run_thread, NULL)) == 0) break;
  }
  if (rc != 0) { fprintf(stderr, "error: cannot start the program thread (%s)\n", strerror(rc)); return 1; }
  pthread_join(th, NULL);
  return g_sapl_exit_code;
}
#endif
