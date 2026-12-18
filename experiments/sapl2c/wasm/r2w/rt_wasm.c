/* rt_wasm.c -- the runtime of sapl2c (rt.h) as a separate wasm module, for programs
   translated straight to wasm (retag2wasm, 20 Nov 2026; README.md). Supports both the
   classic one-module format (rt_set_*) and loading and cleaning up several modules
   incrementally on one shared heap and function table (R2W_INCR, 27 Nov 2026). */
#include <emscripten.h>
#define NCAFS 4096
#define NCON 4096
#define CON_INIT { 0 }
#define R2W_THUNKIDX     /* thunks with the table index in the admin word, see rt.h */
#define R2W_INCR         /* incremental slabs, session roots and module management */
#ifdef __EMSCRIPTEN__
#include <emscripten/stack.h>
extern void _emscripten_stack_restore(uintptr_t);
#define R2W_WASM_EH
#define R2W_GROW_STACK
EM_JS(void, r2w_raise_exn, (void), {
  if (Module._r2wRaiseExn) Module._r2wRaiseExn();
  throw new Error("r2w: no exception tag configured");
});
EM_JS(void, r2w_kover, (void), {
  if (Module._r2wKover) Module._r2wKover();
  throw new Error("the program's own stack is full");
});
static __attribute__((noreturn)) void r2w_raise_exn_nr(void) { r2w_raise_exn(); __builtin_unreachable(); }
static __attribute__((noreturn)) void r2w_kover_nr(void) { r2w_kover(); __builtin_unreachable(); }
#endif
#include "../../rt.h"

#define EX EMSCRIPTEN_KEEPALIVE

/* ---- growing slabs for con_tab and caf_tab (never moved by realloc) ---- */
typedef struct { cell* ptr; int cap, used; } Slab;
typedef struct { int slab, off, len; } SlabSlice;
typedef struct {
  Slab* slabs; int n_slabs, cap_slabs;
  SlabSlice* fl; int n_fl, cap_fl;
  int def_cap;
} SlabPool;

static cell con_slab0[NCON];
static cell caf_slab0[NCAFS + 1];
static SlabPool con_pool, caf_pool;
static int incr_session;

static void pool_init(SlabPool* p, cell* s0, int cap0, int def_cap) {
  for (int i = 1; i < p->n_slabs; i++) free(p->slabs[i].ptr);
  free(p->slabs); free(p->fl);
  memset(p, 0, sizeof *p);
  memset(s0, 0, (size_t)cap0 * sizeof(cell));
  p->cap_slabs = 4;
  p->slabs = (Slab*)calloc((size_t)p->cap_slabs, sizeof(Slab));
  p->slabs[0] = (Slab){ s0, cap0, 0 };
  p->n_slabs = 1;
  p->def_cap = def_cap;
}

static SlabSlice pool_alloc(SlabPool* p, int len) {
  if (len <= 0) return (SlabSlice){ 0, 0, 0 };
  for (int i = 0; i < p->n_fl; i++) {
    if (p->fl[i].len >= len) {
      SlabSlice r = { p->fl[i].slab, p->fl[i].off, len };
      p->fl[i].off += len; p->fl[i].len -= len;
      if (p->fl[i].len == 0) {
        memmove(p->fl + i, p->fl + i + 1, (size_t)(p->n_fl - i - 1) * sizeof(SlabSlice));
        p->n_fl--;
      }
      memset(p->slabs[r.slab].ptr + r.off, 0, (size_t)len * sizeof(cell));
      return r;
    }
  }
  for (int i = 0; i < p->n_slabs; i++) {
    if (p->slabs[i].used + len <= p->slabs[i].cap) {
      int off = p->slabs[i].used;
      p->slabs[i].used += len;
      memset(p->slabs[i].ptr + off, 0, (size_t)len * sizeof(cell));
      return (SlabSlice){ i, off, len };
    }
  }
  if (p->n_slabs == p->cap_slabs) {
    p->cap_slabs *= 2;
    p->slabs = (Slab*)realloc(p->slabs, (size_t)p->cap_slabs * sizeof(Slab));
  }
  int cap = len > p->def_cap ? len : p->def_cap;
  cell* mem = (cell*)calloc((size_t)cap, sizeof(cell));
  int idx = p->n_slabs++;
  p->slabs[idx] = (Slab){ mem, cap, len };
  return (SlabSlice){ idx, 0, len };
}

static int slice_cmp(const void* a, const void* b) {
  const SlabSlice *x = (const SlabSlice*)a, *y = (const SlabSlice*)b;
  if (x->slab != y->slab) return x->slab - y->slab;
  return x->off - y->off;
}

static void pool_free(SlabPool* p, int slab, int off, int len) {
  if (len <= 0) return;
  memset(p->slabs[slab].ptr + off, 0, (size_t)len * sizeof(cell));
  if (p->n_fl == p->cap_fl) {
    p->cap_fl = p->cap_fl ? p->cap_fl * 2 : 16;
    p->fl = (SlabSlice*)realloc(p->fl, (size_t)p->cap_fl * sizeof(SlabSlice));
  }
  p->fl[p->n_fl++] = (SlabSlice){ slab, off, len };
  qsort(p->fl, (size_t)p->n_fl, sizeof(SlabSlice), slice_cmp);
  int w = 0;
  for (int i = 0; i < p->n_fl; i++) {
    if (w > 0 && p->fl[w - 1].slab == p->fl[i].slab && p->fl[w - 1].off + p->fl[w - 1].len == p->fl[i].off) {
      p->fl[w - 1].len += p->fl[i].len;
    } else {
      p->fl[w++] = p->fl[i];
    }
  }
  p->n_fl = w;
}

/* ---- managing the tid range (from 100, above the built-in types) ---- */
typedef struct { int base, len; } TidRange;
static int tid_next = 100;
static TidRange* tid_fl; static int n_tid_fl, cap_tid_fl;

static int tid_alloc(int n) {
  if (n <= 0) return 0;
  for (int i = 0; i < n_tid_fl; i++) {
    if (tid_fl[i].len >= n) {
      int b = tid_fl[i].base;
      tid_fl[i].base += n; tid_fl[i].len -= n;
      if (tid_fl[i].len == 0) {
        memmove(tid_fl + i, tid_fl + i + 1, (size_t)(n_tid_fl - i - 1) * sizeof(TidRange));
        n_tid_fl--;
      }
      return b;
    }
  }
  int b = tid_next; tid_next += n;
  return b;
}

static int tid_cmp(const void* a, const void* b) {
  return ((const TidRange*)a)->base - ((const TidRange*)b)->base;
}

static void tid_free(int base, int len) {
  if (len <= 0) return;
  if (n_tid_fl == cap_tid_fl) {
    cap_tid_fl = cap_tid_fl ? cap_tid_fl * 2 : 16;
    tid_fl = (TidRange*)realloc(tid_fl, (size_t)cap_tid_fl * sizeof(TidRange));
  }
  tid_fl[n_tid_fl++] = (TidRange){ base, len };
  qsort(tid_fl, (size_t)n_tid_fl, sizeof(TidRange), tid_cmp);
  int w = 0;
  for (int i = 0; i < n_tid_fl; i++) {
    if (w > 0 && tid_fl[w - 1].base + tid_fl[w - 1].len == tid_fl[i].base) {
      tid_fl[w - 1].len += tid_fl[i].len;
    } else {
      tid_fl[w++] = tid_fl[i];
    }
  }
  n_tid_fl = w;
}

/* ---- moduletabel ---- */
enum { MOD_FREE = 0, MOD_ACTIVE = 1, MOD_RETIRED = 2 };
typedef struct {
  int state, live;
  uint64_t seq;
  uint64_t retired_gc_gen;
  uint32_t tbase, tlen;
  uint32_t dbase, dlen;
  int con_slab, con_off, con_len;
  int caf_slab, caf_off, caf_len;
  int tid_base, tid_len;
  const int32_t* names; int n_names;
  const int32_t* lookup; int n_lookup;
  DynFn* dyn; int n_dyn;
} Mod;

static Mod* mods; static int n_mods, cap_mods;
static uint64_t mod_seq;
static int n_retired;
static uint64_t gc_gen;
static int reaped_total;
static int thunk_fnd_cap;
static int thunk_fnd_owned;

static void ensure_mods(int need) {
  if (need <= cap_mods) return;
  int ncap = cap_mods ? cap_mods * 2 : 16;
  while (ncap < need) ncap *= 2;
  mods = (Mod*)realloc(mods, (size_t)ncap * sizeof(Mod));
  memset(mods + cap_mods, 0, (size_t)(ncap - cap_mods) * sizeof(Mod));
  cap_mods = ncap;
  if (n_mods == 0) n_mods = 1; /* slot 0 reserved for the classic rt_set_* */
}

static DynFn* parse_dyn_entries(const int32_t* t, int n) {
  DynFn* out = (DynFn*)calloc((size_t)(n > 0 ? n : 1), sizeof(DynFn));
  for (int i = 0; i < n; i++) {
    const int32_t* e = t + 8 * i;
    out[i].name = (const char*)(intptr_t)e[0];
    out[i].tname = e[1] ? (const char*)(intptr_t)e[1] : NULL;
    out[i].d = e[2] ? (FnDesc*)(intptr_t)e[2] : NULL;
    out[i].tid = e[3]; out[i].aux = e[4]; out[i].arity = e[5];
    memcpy(&out[i].strikt, e + 6, sizeof(uint64_t));
  }
  return out;
}

/* ---- sessie-wortels en heap-pointer ---- */
static cell* rt_hp;
static cell* rt_roots; static uint8_t* rt_roots_used;
static int* rt_root_fl; static int n_roots, cap_roots, n_root_fl, cap_root_fl;

/* ---- klassieke haken (en gedeelde helpers) ---- */
static KFN p_start;
EX void rt_set_start(KFN f) {
  ensure_mods(1);
  mods[0].state = MOD_ACTIVE;
  p_start = f; r2w_tbase = f;
}
EX void rt_set_names(const int32_t* t, int n) {
  ensure_mods(1);
  mods[0].state = MOD_ACTIVE;
  mods[0].names = t; mods[0].n_names = n;
}
EX void rt_set_lookup(const int32_t* t, int n) {
  ensure_mods(1);
  mods[0].state = MOD_ACTIVE;
  mods[0].lookup = t; mods[0].n_lookup = n;
}
EX void rt_set_thunks(FnDesc* const* t, int n) {
  if (thunk_fnd_owned) { free(thunk_fnd); thunk_fnd_owned = 0; thunk_fnd_cap = 0; }
  thunk_fnd = (FnDesc**)t; n_thunk_fnd = n;
}
EX void rt_set_dyn(const int32_t* t, int n) {
  ensure_mods(1);
  mods[0].state = MOD_ACTIVE;
  free(mods[0].dyn);
  mods[0].dyn = parse_dyn_entries(t, n);
  mods[0].n_dyn = n;
  dyn_n = -1; dyn_free(&dyn_opdesc); dyn_free(&dyn_opcon);
}

static DynFn* merged_dyn; static int n_merged_dyn;
static int cmp_mod_seq_desc(const void* a, const void* b) {
  uint64_t sa = mods[*(const int*)a].seq, sb = mods[*(const int*)b].seq;
  return sa > sb ? -1 : (sa < sb ? 1 : 0);
}
static int dyn_tabel(const DynFn** t) {
  int total = 0, n_act = 0, nr = 0;
  int* ord = (int*)malloc((size_t)(n_mods > 0 ? n_mods : 1) * sizeof(int));
  for (int i = 1; i < n_mods; i++) {
    if (mods[i].state == MOD_ACTIVE) { total += mods[i].n_dyn; ord[n_act++] = i; }
  }
  qsort(ord, (size_t)n_act, sizeof(int), cmp_mod_seq_desc);
  for (int i = 1; i < n_mods; i++) {
    if (mods[i].state == MOD_RETIRED) { total += mods[i].n_dyn; ord[n_act + nr++] = i; }
  }
  qsort(ord + n_act, (size_t)nr, sizeof(int), cmp_mod_seq_desc);
  if (n_mods > 0 && mods[0].state != MOD_FREE) total += mods[0].n_dyn;
  free(merged_dyn);
  merged_dyn = (DynFn*)calloc((size_t)(total > 0 ? total : 1), sizeof(DynFn));
  int pos = 0;
  for (int k = 0; k < n_act + nr; k++) {
    Mod* m = &mods[ord[k]];
    if (m->n_dyn > 0) { memcpy(merged_dyn + pos, m->dyn, (size_t)m->n_dyn * sizeof(DynFn)); pos += m->n_dyn; }
  }
  if (n_mods > 0 && mods[0].state != MOD_FREE && mods[0].n_dyn > 0) {
    memcpy(merged_dyn + pos, mods[0].dyn, (size_t)mods[0].n_dyn * sizeof(DynFn)); pos += mods[0].n_dyn;
  }
  free(ord);
  n_merged_dyn = pos;
  *t = merged_dyn;
  return n_merged_dyn;
}

static R sapl_start(KP) { MUSTTAIL return p_start(hp, sp, a0, a1, a2, a3, a4, a5); }

static const char* con_name_of(int tid, int aux) {
  int key = tid * 256 + aux;
  uint64_t best_seq = 0; const char* best = NULL;
  for (int i = 1; i < n_mods; i++) {
    if (mods[i].state == MOD_FREE || mods[i].seq <= best_seq) continue;
    for (int j = 0; j < mods[i].n_names; j++) {
      if (mods[i].names[2 * j] == key) { best_seq = mods[i].seq; best = (const char*)(intptr_t)mods[i].names[2 * j + 1]; break; }
    }
  }
  if (best) return best;
  if (n_mods > 0 && mods[0].state != MOD_FREE) {
    for (int j = 0; j < mods[0].n_names; j++)
      if (mods[0].names[2 * j] == key) return (const char*)(intptr_t)mods[0].names[2 * j + 1];
  }
  return "?";
}

static int lookup_find(const char* name, FnDesc** d, int* tid, int* aux, int* ar) {
  uint64_t best_seq = 0; int found = 0;
  for (int i = 1; i < n_mods; i++) {
    if (mods[i].state != MOD_ACTIVE || mods[i].seq <= best_seq) continue;
    for (int j = 0; j < mods[i].n_lookup; j++) {
      const int32_t* e = mods[i].lookup + 4 * j;
      if (!strcmp(name, (const char*)(intptr_t)e[0])) {
        best_seq = mods[i].seq;
        *d = (FnDesc*)(intptr_t)e[1]; *tid = e[2]; *aux = e[3]; *ar = 0; found = 1;
        break;
      }
    }
  }
  if (found) return 1;
  if (n_mods > 0 && mods[0].state != MOD_FREE) {
    for (int j = 0; j < mods[0].n_lookup; j++) {
      const int32_t* e = mods[0].lookup + 4 * j;
      if (!strcmp(name, (const char*)(intptr_t)e[0])) {
        *d = (FnDesc*)(intptr_t)e[1]; *tid = e[2]; *aux = e[3]; *ar = 0; return 1;
      }
    }
  }
  return 0;
}

/* ---- GC hooks for the shared con_tab, caf_tab, roots and liveness ---- */
static void mark_con_ptr(int slab, cell* t) {
  int off = (int)(t - con_pool.slabs[slab].ptr);
  for (int i = 1; i < n_mods; i++) {
    Mod* m = &mods[i];
    if (m->state == MOD_RETIRED && m->con_len > 0 && m->con_slab == slab
        && off >= m->con_off && off < m->con_off + m->con_len) {
      m->live = 1;
    }
  }
}

static int r2w_is_con(cell* t) {
  if (LIKELY((uint64_t)(t - con_slab0) < (uint64_t)NCON)) {
    if (UNLIKELY(n_retired > 0)) mark_con_ptr(0, t);
    return 1;
  }
  for (int i = 1; i < con_pool.n_slabs; i++) {
    Slab* s = &con_pool.slabs[i];
    if ((uint64_t)(t - s->ptr) < (uint64_t)s->cap) {
      if (UNLIKELY(n_retired > 0)) mark_con_ptr(i, t);
      return 1;
    }
  }
  return 0;
}

static void mark_tidx(uint32_t tidx) {
  for (int i = 1; i < n_mods; i++) {
    Mod* m = &mods[i];
    if (m->state == MOD_RETIRED && tidx >= m->tbase && tidx < m->tbase + m->tlen) m->live = 1;
  }
}

static void mark_fnd(uintptr_t ptr) {
  for (int i = 1; i < n_mods; i++) {
    Mod* m = &mods[i];
    if (m->state == MOD_RETIRED && ptr >= (uintptr_t)m->dbase && ptr < (uintptr_t)m->dbase + m->dlen) m->live = 1;
  }
}

static void mark_tid(int tid) {
  for (int i = 1; i < n_mods; i++) {
    Mod* m = &mods[i];
    if (m->state == MOD_RETIRED && m->tid_len > 0 && tid >= m->tid_base && tid < m->tid_base + m->tid_len) m->live = 1;
  }
}

static void r2w_gc_begin(void) {
  if (LIKELY(n_retired == 0)) return;
  for (int i = 1; i < n_mods; i++) if (mods[i].state == MOD_RETIRED) mods[i].live = 0;
}

static void r2w_gc_scan_stack(cell* base, cell* top) {
  if (LIKELY(n_retired == 0)) return;
  for (cell* p = base; p < top; p++) {
    cell c = *p;
    if ((c & 3) == 0) {
      uint64_t v = (uint64_t)c >> 2;
      if (v > 0 && v <= 0xFFFFFFULL) mark_tidx((uint32_t)v);
    }
  }
}

static void r2w_gc_scan_roots(void) {
  if (!incr_session) {
    for (int k = 0; k < NCAFS; k++) if (ISP(caf_slab0[k])) copyshift(caf_slab0 + k);
    return;
  }
  for (int s = 0; s < caf_pool.n_slabs; s++) {
    Slab* sl = &caf_pool.slabs[s];
    for (int k = 0; k < sl->used; k++) if (ISP(sl->ptr[k])) copyshift(sl->ptr + k);
  }
  for (int r = 0; r < n_roots; r++) {
    if (rt_roots_used[r] && ISP(rt_roots[r])) copyshift(rt_roots + r);
  }
#ifdef R2W_WASM_EH
  if (UNLIKELY(n_retired > 0)) {
    for (int i = 1; i <= hsp; i++) {
      if (hstack[i].cont_tidx > 0) mark_tidx((uint32_t)hstack[i].cont_tidx);
    }
  }
#endif
}

static void r2w_gc_mark_node(cell* h, cell a) {
  if (LIKELY(n_retired == 0)) return;
  int tp = TYPE(a);
  if (tp == T_CLOSURE) {
    mark_tidx((uint32_t)((a >> 12) & 0xFFFFFF));
  } else if (tp == T_CURRIED) {
    mark_fnd((uintptr_t)h[SIZE(a) - 1]);
  } else if (tp == T_CONSTR) {
    mark_tid((int)((a >> 12) & 0xFFFF));
  }
}

static void r2w_gc_end(void) { gc_gen++; }

/* ---- addresses for the program ---- */
EX cell** rt_hend_addr(void) { return &hend; }
EX cell* rt_contab(void) { return con_slab0; }
EX cell* rt_caftab(void) { return caf_slab0; }
EX cell* rt_stack_base(void) { return stack; }
/* the limit of the own stack for the continuation form (R2W_CPS): a margin below the end,
   because a frame is written only after the check, and ap1_slow/apply_n write unchecked */
#ifdef R2W_GROW_STACK
EX cell* rt_stack_lim(void) { return stack_lim; }
EX cell** rt_stack_lim_addr(void) { return &stack_lim; }
EX cell* rt_stack_grow(cell* sp) { return stack_grow_to(sp, stack_cap * 2); }
EX int rt_stats_stack_cap(void) { return (int)stack_cap; }
#else
EX cell* rt_stack_lim(void) { return stack + STACKCELLS - (STACKCELLS > 131072 ? 65536 : STACKCELLS / 2); }
#endif

/* ---- central trampoline (for Safari / iOS across module boundaries) ---- */
typedef struct { cell* hp; cell* sp; cell a0, a1, a2, a3, a4, a5; int next; } T9;
typedef T9 (*TFN)(cell*, cell*, cell, cell, cell, cell, cell, cell);
static int cur_mode = 0;

static NOINLINE T9 rt_tramp_stuk(cell* hp, cell* sp, cell a0, cell a1, cell a2, cell a3, cell a4, cell a5, int next) {
  T9 s = { hp, sp, a0, a1, a2, a3, a4, a5, next };
  for (int n = 1000; n > 0 && s.next >= 0; n--) {
    TFN g = (TFN)(uintptr_t)s.next;
    s = g(s.hp, s.sp, s.a0, s.a1, s.a2, s.a3, s.a4, s.a5);
  }
  return s;
}

static R rt_tramp_run(int start_idx, cell* hp, cell* sp, cell a0, cell a1, cell a2, cell a3, cell a4, cell a5) {
  T9 s = { hp, sp, a0, a1, a2, a3, a4, a5, start_idx };
  while (s.next >= 0) {
    s = rt_tramp_stuk(s.hp, s.sp, s.a0, s.a1, s.a2, s.a3, s.a4, s.a5, s.next);
  }
  return (R){ s.a0, s.hp };
}

static R rt_halt_k(KP) {
  (void)sp; (void)a1; (void)a2; (void)a3; (void)a4; (void)a5;
  return (R){ a0, hp };
}

static T9 rt_halt_t(KP) {
  (void)a1; (void)a2; (void)a3; (void)a4; (void)a5;
  return (T9){ hp, sp, a0, 0, 0, 0, 0, 0, -1 };
}

/* ---- incrementele sessie- en module-API ---- */
EX void rt_session_init(void) {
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
  cur_space = 0; n_gc = 0; gc_gen = 0; n_retired = 0; reaped_total = 0; mod_seq = 0;
  heap_size = (HEAP_START > 0 && HEAP_START < HEAPCELLS) ? HEAP_START : HEAPCELLS;
  hend = space[0] + heap_size;
  rt_hp = space[0];
  open_files[0] = stdin; open_files[1] = stdout; open_files[2] = stderr;
  r2w_tbase = (KFN)0;
  pool_init(&con_pool, con_slab0, NCON, 4096);
  pool_init(&caf_pool, caf_slab0, NCAFS + 1, 4096);
  free(tid_fl); tid_fl = NULL; n_tid_fl = cap_tid_fl = 0; tid_next = 100;
  if (thunk_fnd_owned) free(thunk_fnd);
  thunk_fnd = NULL; n_thunk_fnd = thunk_fnd_cap = thunk_fnd_owned = 0;
  for (int i = 0; i < n_mods; i++) free(mods[i].dyn);
  free(mods); mods = NULL; n_mods = cap_mods = 0;
  ensure_mods(1);
  free(merged_dyn); merged_dyn = NULL; n_merged_dyn = 0;
  dyn_n = -1; dyn_free(&dyn_opdesc); dyn_free(&dyn_opcon);
  free(rt_roots); free(rt_roots_used); free(rt_root_fl);
  rt_roots = NULL; rt_roots_used = NULL; rt_root_fl = NULL;
  n_roots = cap_roots = n_root_fl = cap_root_fl = 0;
  cur_mode = 0;
  incr_session = 1;
}

EX cell* rt_get_hp(void) { return rt_hp; }
EX void rt_set_hp(cell* hp) { rt_hp = hp; }

EX int rt_root_new(void) {
  int h;
  if (n_root_fl > 0) {
    h = rt_root_fl[--n_root_fl];
  } else {
    if (n_roots == cap_roots) {
      int ncap = cap_roots ? cap_roots * 2 : 64;
      rt_roots = (cell*)realloc(rt_roots, (size_t)ncap * sizeof(cell));
      rt_roots_used = (uint8_t*)realloc(rt_roots_used, (size_t)ncap * sizeof(uint8_t));
      cap_roots = ncap;
    }
    h = n_roots++;
  }
  rt_roots[h] = SL(0);
  rt_roots_used[h] = 1;
  return h;
}

EX void rt_root_free(int h) {
  if (h < 0 || h >= n_roots || !rt_roots_used[h]) return;
  rt_roots_used[h] = 0;
  rt_roots[h] = SL(0);
  if (n_root_fl == cap_root_fl) {
    cap_root_fl = cap_root_fl ? cap_root_fl * 2 : 64;
    rt_root_fl = (int*)realloc(rt_root_fl, (size_t)cap_root_fl * sizeof(int));
  }
  rt_root_fl[n_root_fl++] = h;
}

EX void rt_root_set_int(int h, int64_t n) {
  if (h >= 0 && h < n_roots && rt_roots_used[h]) rt_roots[h] = SL(n);
}

EX int rt_root_set_str(int h, const char* s, int len) {
  if (h < 0 || h >= n_roots || !rt_roots_used[h]) return -1;
  R r = mkstr(rt_hp, stack, s ? s : "", len < 0 ? 0 : len);
  rt_hp = r.hp;
  rt_roots[h] = r.v;
  return 0;
}

EX int64_t rt_root_get_int(int h) {
  if (h < 0 || h >= n_roots || !rt_roots_used[h]) return 0;
  cell v = rt_roots[h];
  while (ISP(v) && TYPE(*PTR(v)) == T_BOXED) v = PTR(v)[1];
  return NUM(v);
}

EX int rt_root_type(int h) {
  if (h < 0 || h >= n_roots || !rt_roots_used[h]) return -2;
  cell v = rt_roots[h];
  return ISP(v) ? TYPE(*PTR(v)) : -1;
}

EX int rt_root_field_type(int h, int idx) {
  if (h < 0 || h >= n_roots || !rt_roots_used[h]) return -2;
  cell v = rt_roots[h];
  while (ISP(v) && TYPE(*PTR(v)) == T_BOXED) v = PTR(v)[1];
  if (!ISP(v)) return -2;
  cell* p = PTR(v);
  if (idx < 0 || idx + 1 >= SIZE(p[0])) return -2;
  cell f = p[1 + idx];
  return ISP(f) ? TYPE(*PTR(f)) : -1;
}

EX int rt_mod_begin(uint32_t tbase, uint32_t tlen, uint32_t dbase, uint32_t dlen, int ncon, int ncaf, int ntid) {
  int id = 0;
  for (int i = 1; i < n_mods; i++) {
    if (mods[i].state == MOD_FREE) { id = i; break; }
  }
  if (!id) {
    ensure_mods(n_mods + 1);
    id = n_mods++;
  }
  Mod* m = &mods[id];
  memset(m, 0, sizeof *m);
  m->state = MOD_ACTIVE;
  m->seq = ++mod_seq;
  m->tbase = tbase; m->tlen = tlen;
  m->dbase = dbase; m->dlen = dlen;
  SlabSlice cs = pool_alloc(&con_pool, ncon);
  m->con_slab = cs.slab; m->con_off = cs.off; m->con_len = cs.len;
  SlabSlice fs = pool_alloc(&caf_pool, ncaf);
  m->caf_slab = fs.slab; m->caf_off = fs.off; m->caf_len = fs.len;
  m->tid_base = tid_alloc(ntid); m->tid_len = ntid;
  return id;
}

EX cell* rt_mod_contab(int id) {
  Mod* m = &mods[id];
  return con_pool.slabs[m->con_slab].ptr + m->con_off;
}

EX cell* rt_mod_caftab(int id) {
  Mod* m = &mods[id];
  return caf_pool.slabs[m->caf_slab].ptr + m->caf_off;
}

EX int rt_mod_tidbase(int id) { return mods[id].tid_base; }

EX void rt_add_names(int id, const int32_t* t, int n) {
  if (id <= 0 || id >= n_mods) return;
  mods[id].names = t; mods[id].n_names = n;
}

EX void rt_add_lookup(int id, const int32_t* t, int n) {
  if (id <= 0 || id >= n_mods) return;
  mods[id].lookup = t; mods[id].n_lookup = n;
}

EX void rt_add_thunks(int id, FnDesc* const* t, int n) {
  if (id <= 0 || id >= n_mods) return;
  int need = (int)mods[id].tbase + n;
  if (!thunk_fnd_owned) {
    thunk_fnd = NULL; thunk_fnd_cap = 0; n_thunk_fnd = 0; thunk_fnd_owned = 1;
  }
  if (need > thunk_fnd_cap) {
    int ncap = thunk_fnd_cap ? thunk_fnd_cap * 2 : 256;
    while (ncap < need) ncap *= 2;
    thunk_fnd = (FnDesc**)realloc(thunk_fnd, (size_t)ncap * sizeof(FnDesc*));
    memset(thunk_fnd + thunk_fnd_cap, 0, (size_t)(ncap - thunk_fnd_cap) * sizeof(FnDesc*));
    thunk_fnd_cap = ncap;
  }
  if (need > n_thunk_fnd) n_thunk_fnd = need;
  for (int i = 0; i < n; i++) thunk_fnd[mods[id].tbase + i] = t[i];
}

EX void rt_add_dyn(int id, const int32_t* t, int n) {
  if (id <= 0 || id >= n_mods) return;
  free(mods[id].dyn);
  mods[id].dyn = parse_dyn_entries(t, n);
  mods[id].n_dyn = n;
  dyn_n = -1; dyn_free(&dyn_opdesc); dyn_free(&dyn_opcon);
}

EX void rt_retire_mod(int id) {
  if (id <= 0 || id >= n_mods || mods[id].state != MOD_ACTIVE) return;
  Mod* m = &mods[id];
  m->state = MOD_RETIRED;
  m->retired_gc_gen = gc_gen;
  m->live = 1;
  n_retired++;
  if (m->caf_len > 0) memset(caf_pool.slabs[m->caf_slab].ptr + m->caf_off, 0, (size_t)m->caf_len * sizeof(cell));
  dyn_n = -1; dyn_free(&dyn_opdesc); dyn_free(&dyn_opcon);
}

EX int rt_mod_status(int id) {
  if (id <= 0 || id >= n_mods) return 3;
  Mod* m = &mods[id];
  if (m->state == MOD_ACTIVE) return 0;
  if (m->state == MOD_FREE) return 3;
  return (m->live == 0 && gc_gen > m->retired_gc_gen) ? 2 : 1;
}

EX int rt_reap_mod(int id) {
  if (id <= 0 || id >= n_mods) return 0;
  Mod* m = &mods[id];
  if (m->state != MOD_RETIRED || m->live != 0 || gc_gen <= m->retired_gc_gen) return 0;
  free((void*)(uintptr_t)m->dbase);
  free(m->dyn); m->dyn = NULL; m->n_dyn = 0;
  m->names = NULL; m->n_names = 0;
  m->lookup = NULL; m->n_lookup = 0;
  if (thunk_fnd_owned && (int)(m->tbase + m->tlen) <= thunk_fnd_cap) {
    memset(thunk_fnd + m->tbase, 0, (size_t)m->tlen * sizeof(FnDesc*));
  }
  pool_free(&con_pool, m->con_slab, m->con_off, m->con_len);
  pool_free(&caf_pool, m->caf_slab, m->caf_off, m->caf_len);
  tid_free(m->tid_base, m->tid_len);
  m->state = MOD_FREE;
  n_retired--;
  reaped_total++;
  dyn_n = -1; dyn_free(&dyn_opdesc); dyn_free(&dyn_opcon);
  return 1;
}

static R r2w_meta_type(cell* hp, cell* sp, const char* key) {
  if (!incr_session || !key || !*key) return mkstr(hp, sp, "", 0);
  int is_num = 1;
  for (const char* p = key; *p; p++) {
    if (*p < '0' || *p > '9') { is_num = 0; break; }
  }
  int key_tid = is_num ? atoi(key) : -1;
  int best_mod = -1;
  uint64_t best_seq = 0;
  const char* found_tname = NULL;
  for (int i = 1; i < n_mods; i++) {
    Mod* m = &mods[i];
    if (m->state != MOD_ACTIVE || !m->dyn) continue;
    for (int j = 0; j < m->n_dyn; j++) {
      DynFn* e = &m->dyn[j];
      if (!e->tname) continue;
      int match = is_num ? (e->tid == key_tid) : (strcmp(e->tname, key) == 0);
      if (match && (best_mod < 0 || m->seq > best_seq)) {
        best_mod = i;
        best_seq = m->seq;
        found_tname = e->tname;
        break;
      }
    }
  }
  if (best_mod < 0 || !found_tname) return mkstr(hp, sp, "", 0);
  Mod* bm = &mods[best_mod];
  int cnt = 0, cap = 16;
  DynFn** cs = (DynFn**)malloc((size_t)cap * sizeof(DynFn*));
  for (int j = 0; j < bm->n_dyn; j++) {
    DynFn* e = &bm->dyn[j];
    if (!e->tname) continue;
    int match = is_num ? (e->tid == key_tid) : (strcmp(e->tname, found_tname) == 0);
    if (match) {
      if (cnt == cap) { cap *= 2; cs = (DynFn**)realloc(cs, (size_t)cap * sizeof(DynFn*)); }
      cs[cnt++] = e;
    }
  }
  for (int a = 0; a < cnt; a++) {
    for (int b = a + 1; b < cnt; b++) {
      if (cs[b]->aux < cs[a]->aux) { DynFn* t = cs[a]; cs[a] = cs[b]; cs[b] = t; }
    }
  }
  size_t bcap = 256, blen = 0;
  char* buf = (char*)malloc(bcap);
  size_t tn_len = strlen(found_tname);
  while (blen + tn_len + 1 > bcap) { bcap *= 2; buf = (char*)realloc(buf, bcap); }
  memcpy(buf + blen, found_tname, tn_len);
  blen += tn_len;
  for (int k = 0; k < cnt; k++) {
    char num[24];
    int nlen = snprintf(num, sizeof num, "%d", cs[k]->arity);
    size_t clen = strlen(cs[k]->name);
    while (blen + 2 + clen + (size_t)nlen > bcap) { bcap *= 2; buf = (char*)realloc(buf, bcap); }
    buf[blen++] = '\t';
    memcpy(buf + blen, cs[k]->name, clen); blen += clen;
    buf[blen++] = '\t';
    memcpy(buf + blen, num, (size_t)nlen); blen += (size_t)nlen;
  }
  free(cs);
  R r = mkstr(hp, sp, buf, (int)blen);
  free(buf);
  return r;
}

static R r2w_invoke(int tidx, cell* hp, cell* call_sp, cell a0, int mode) {
  if (mode == 2) return rt_tramp_run(tidx, hp, call_sp, a0, 0, 0, 0, 0, 0);
  KFN f = (KFN)(uintptr_t)tidx;
  return f(hp, call_sp, a0, 0, 0, 0, 0, 0);
}

static NOINLINE R r2w_applydyn_cps(cell* hp, cell* sp, cell f, cell list, int mode) {
  cell halt_cell = (mode == 2)
    ? (cell)(((uint64_t)(uintptr_t)&rt_halt_t) << 2)
    : (cell)(((uint64_t)(uintptr_t)&rt_halt_k) << 2);
  int n = 0;
  for (cell l = list; ISP(l) && TYPE(*PTR(l)) == T_CONSTR && AUXF(*PTR(l)) == 1; l = PTR(l)[2]) n++;
  if (n == 0) {
    if (ISP(f) && TYPE(*PTR(f)) == T_CLOSURE) {
      int tidx = (int)((*PTR(f) >> 12) & 0xFFFFFF) + (int)(uintptr_t)r2w_tbase;
      sp[0] = halt_cell;
      R r = r2w_invoke(tidx, hp, sp + 1, f, mode);
      hp = r.hp; f = r.v;
    } else if (ISP(f) && TYPE(*PTR(f)) == T_BOXED) {
      f = PTR(f)[1];
    }
    if (ISP(f) && TYPE(*PTR(f)) == T_CURRIED) {
      cell* p = PTR(f); int k = (int)SIZE(p[0]) - 2; FnDesc* d = FNDESC(p[k + 1]);
      if (d->arity == 0 && k == 0 && d->thunk) {
        sp[0] = halt_cell;
        return r2w_invoke((int)(uintptr_t)d->thunk, hp, sp + 1, f, mode);
      }
      if (k == d->arity && d->stk) {
        sp[0] = halt_cell;
        for (int i = 0; i < k; i++) sp[1 + i] = p[1 + i];
        return r2w_invoke((int)(uintptr_t)d->stk, hp, sp + 1 + k, 0, mode);
      }
    }
    return (R){ f, hp };
  }
  if (n > 8) rt_fail("applyDynamic with more than 8 arguments");
  cell* base = sp;
  base[0] = f;
  int idx = 1;
  for (cell l = list; idx <= n; l = PTR(l)[2]) base[idx++] = PTR(l)[1];
  sp = base + 1 + n;
  for (;;) {
    f = base[0];
    if (ISP(f) && TYPE(*PTR(f)) == T_CLOSURE) {
      int tidx = (int)((*PTR(f) >> 12) & 0xFFFFFF) + (int)(uintptr_t)r2w_tbase;
      sp[0] = halt_cell;
      R r = r2w_invoke(tidx, hp, sp + 1, f, mode);
      hp = r.hp; f = r.v;
      base[0] = f;
    } else if (ISP(f) && TYPE(*PTR(f)) == T_BOXED) {
      f = PTR(f)[1];
      base[0] = f;
    }
    if (!ISP(f) || TYPE(*PTR(f)) != T_CURRIED)
      vm_fault(hp, ISP(f) ? "runtime error: applyDynamic expects a function, got another heap object"
                          : "runtime error: applyDynamic expects a function, got a number or char");
    cell* p = PTR(base[0]);
    cell adm = p[0]; int k = (int)SIZE(adm) - 2;
    FnDesc* d = FNDESC(p[k + 1]);
    int need = d->arity - k;
    if (n < need) {
      int64_t nsz = k + n + 2;
      if (HEAPFULL(nsz)) { hp = gcollect(sp, hp); p = PTR(base[0]); d = FNDESC(p[k + 1]); }
      cell* r = hp; hp += nsz;
      r[0] = ADM_CURR(k + n);
      for (int i = 1; i <= k; i++) r[i] = p[i];
      for (int i = 0; i < n; i++) r[k + 1 + i] = base[1 + i];
      r[k + n + 1] = FNCELL(*d);
      return (R){ TAGP(r), hp };
    }
    int rest = n - need;
    cell tmp[8];
    for (int i = 0; i < n; i++) tmp[i] = base[1 + i];
    for (int i = 0; i < rest; i++) base[i] = tmp[need + i];
    base[rest] = halt_cell;
    cell* q = base + rest + 1;
    for (int i = 1; i <= k; i++) *q++ = p[i];
    for (int i = 0; i < need; i++) *q++ = tmp[i];
    R r = r2w_invoke((int)(uintptr_t)d->stk, hp, q, 0, mode);
    if (rest == 0) return r;
    hp = r.hp;
    for (int i = rest - 1; i >= 0; i--) base[1 + i] = base[i];
    base[0] = r.v;
    n = rest;
    sp = base + 1 + rest;
  }
}

static int call_n(int fn_tidx, int mode, int n, const int* args_h) {
  int prev_mode = cur_mode;
  cur_mode = mode;
  cell a[6] = { 0, 0, 0, 0, 0, 0 };
  for (int i = 0; i < n && i < 6; i++) a[i] = rt_roots[args_h[i]];
  R r;
  if (mode == 2) {
    r = rt_tramp_run(fn_tidx, rt_hp, stack, a[0], a[1], a[2], a[3], a[4], a[5]);
  } else {
    KFN f = (KFN)(uintptr_t)fn_tidx;
    r = f(rt_hp, stack, a[0], a[1], a[2], a[3], a[4], a[5]);
  }
  cur_mode = prev_mode;
  rt_hp = r.hp;
  int h = rt_root_new();
  rt_roots[h] = r.v;
  fflush(stdout);
  return h;
}

EX int rt_call0(int fn_tidx, int mode) { return call_n(fn_tidx, mode, 0, NULL); }
EX int rt_call1(int fn_tidx, int mode, int a0_h) { int a[1] = { a0_h }; return call_n(fn_tidx, mode, 1, a); }
EX int rt_call2(int fn_tidx, int mode, int a0_h, int a1_h) { int a[2] = { a0_h, a1_h }; return call_n(fn_tidx, mode, 2, a); }

EX int rt_force_root(int h, int mode) {
  if (h < 0 || h >= n_roots || !rt_roots_used[h]) return -1;
  int prev_mode = cur_mode;
  cur_mode = mode;
  cell v = rt_roots[h];
  if (ISP(v)) {
    cell a = *PTR(v);
    if (TYPE(a) == T_CLOSURE) {
      int tidx = (int)((a >> 12) & 0xFFFFFF) + (int)(uintptr_t)r2w_tbase;
      R r;
      if (mode == 2) {
        stack[0] = (cell)(((uint64_t)(uintptr_t)&rt_halt_t) << 2);
        r = rt_tramp_run(tidx, rt_hp, stack + 1, v, 0, 0, 0, 0, 0);
      } else if (mode == 1) {
        stack[0] = (cell)(((uint64_t)(uintptr_t)&rt_halt_k) << 2);
        KFN f = (KFN)(uintptr_t)tidx;
        r = f(rt_hp, stack + 1, v, 0, 0, 0, 0, 0);
      } else {
        KFN f = (KFN)(uintptr_t)tidx;
        r = f(rt_hp, stack, v, 0, 0, 0, 0, 0);
      }
      rt_hp = r.hp;
      v = r.v;
      rt_roots[h] = v;
    } else if (TYPE(a) == T_BOXED) {
      v = PTR(v)[1];
      rt_roots[h] = v;
    }
  }
  cur_mode = prev_mode;
  fflush(stdout);
  return h;
}

EX void rt_print_root(int h) {
  if (h < 0 || h >= n_roots || !rt_roots_used[h]) return;
  printf("res: "); print_value(rt_roots[h], 1); fflush(stdout);
}

EX void rt_collect(void) { rt_hp = gcollect(stack, rt_hp); }

/* ---- pack / non-crashing unpack for incremental sessions ---- */
static char last_missing[160];
static char last_unpack_err[200];

EX int rt_pack_root(int h) {
  if (h < 0 || h >= n_roots || !rt_roots_used[h]) return -1;
  R r = r_pack(rt_hp, stack, rt_roots[h]);
  rt_hp = r.hp;
  int rh = rt_root_new();
  rt_roots[rh] = r.v;
  return rh;
}

EX const char* rt_str_data(int h) {
  if (h < 0 || h >= n_roots || !rt_roots_used[h]) return NULL;
  cell v = dyn_deref(rt_roots[h]);
  if (!IS_STR(v)) return NULL;
  return (const char*)(PTR(v) + 2);
}

EX int rt_str_len(int h) {
  if (h < 0 || h >= n_roots || !rt_roots_used[h]) return -1;
  cell v = dyn_deref(rt_roots[h]);
  if (!IS_STR(v)) return -1;
  return (int)PTR(v)[1];
}

EX int rt_unpack_try(const char* buf, int len) {
  last_missing[0] = 0;
  last_unpack_err[0] = 0;
  DynReader L; memset(&L, 0, sizeof L);
  L.len = (int64_t)len;
  L.t = buf;
  if (!dyn_read(&L)) {
    int had_missing = L.missing[0] != 0;
    if (had_missing) {
      snprintf(last_missing, sizeof last_missing, "%s", L.missing);
    } else {
      snprintf(last_unpack_err, sizeof last_unpack_err, "%s", L.err);
    }
    free(L.k); free(L.kids); dyn_free(&L.shared); dyn_free(&L.byname);
    return had_missing ? -2 : -1;
  }
  R r = dyn_build(&L, buf, rt_hp, stack);
  rt_hp = r.hp;
  free(L.k); free(L.kids); dyn_free(&L.shared); dyn_free(&L.byname);
  int rh = rt_root_new();
  rt_roots[rh] = r.v;
  return rh;
}

EX const char* rt_last_missing(void) { return last_missing; }
EX const char* rt_last_error(void) { return last_unpack_err; }

EX int rt_stats_active_mods(void) {
  int c = 0;
  for (int i = 1; i < n_mods; i++) if (mods[i].state == MOD_ACTIVE) c++;
  return c;
}
EX int rt_stats_retired_mods(void) { return n_retired; }
EX int rt_stats_reaped_total(void) { return reaped_total; }
EX int rt_stats_n_gc(void) { return (int)n_gc; }
EX int rt_stats_heap_live(void) { return (int)(rt_hp - space[cur_space]); }
EX int rt_stats_con_slabs(void) { return con_pool.n_slabs; }
EX int rt_stats_caf_slabs(void) { return caf_pool.n_slabs; }

/* ---- langzame paden en primitieven ---- */
EX cell* rt_gc(cell* sp, cell* hp) { return gcollect(sp, hp); }
EX cell rt_arith(int op, cell a, cell b) { return arith_slow((char)op, a, b); }
EX int rt_cmp(int op, cell a, cell b) { return cmp_slow((char)op, a, b); }
EX int rt_eq(cell a, cell b) { return eq_slow(a, b); }
EX int rt_truth(cell c) { return truth(c); }
EX R rt_ap1(KP) { (void)a2; (void)a3; (void)a4; (void)a5; TAIL_AP1(a0, a1); }
EX R rt_apply_n(KP) { MUSTTAIL return apply_n(hp, sp, a0, a1, a2, a3, a4, a5); }
EX R rt_mkstr(cell* hp, cell* sp, const char* s, int len) { return mkstr(hp, sp, s, len); }
EX R rt_str_append(cell* hp, cell* sp, cell a, cell b) { return str_append(hp, sp, a, b); }
EX R rt_str_slice(cell* hp, cell* sp, cell s, cell f, cell t) { return str_slice(hp, sp, s, f, t); }
EX R rt_str_copy(cell* hp, cell* sp, cell s) { return str_copy(hp, sp, s); }
EX R rt_str_create(cell* hp, cell* sp, cell n) { return str_create(hp, sp, n); }
EX R rt_readfile(cell* hp, cell* sp, cell p) { return sys_readfile(hp, sp, p); }
EX R rt_readline(cell* hp, cell* sp) { return sys_readline(hp, sp); }
EX R rt_ftoa(cell* hp, cell* sp, cell v) { return f_ftoa(hp, sp, v); }
EX R rt_name(cell* hp, cell* sp, cell v) { return r_name(hp, sp, v); }
EX R rt_applydyn(cell* hp, cell* sp, cell f, cell l) { return cur_mode != 0 ? r2w_applydyn_cps(hp, sp, f, l, cur_mode) : r_applydyn(hp, sp, f, l); }
EX R rt_lookup(cell* hp, cell* sp, cell n) { return r_lookup(hp, sp, n); }
EX R rt_newmarr(cell* hp, cell* sp, cell n, cell x) { return r_newmarr(hp, sp, n, x); }
EX R rt_pack(cell* hp, cell* sp, cell v) { return r_pack(hp, sp, v); }
EX R rt_packmax(cell* hp, cell* sp, cell m, cell v) { return r_packmax(hp, sp, m, v); }
EX R rt_unpack(cell* hp, cell* sp, cell s) { return r_unpack(hp, sp, s); }
EX cell rt_strlen(cell* hp, cell s) { return P_STRLEN(s); }
EX cell rt_strat(cell* hp, cell i, cell s) { return P_STRAT(i, s); }
EX cell rt_strcmp(cell a, cell b) { return P_STRCMP(a, b); }
EX cell rt_update(cell* hp, cell v, cell i, cell s) { return P_UPDATE(v, i, s); }
EX cell rt_printstring(cell* hp, cell s) { return P_PRINTSTRING(s); }
EX cell rt_writefile(cell* hp, cell p, cell c) { return P_WRITEFILE(p, c); }
EX cell rt_openfile(cell* hp, cell p, cell m) { return P_OPENFILE(p, m); }
EX cell rt_closefile(cell f) { return sys_closefile(f); }
EX cell rt_readchar(cell f) { return sys_readchar(f); }
EX cell rt_writechar(cell f, cell c) { return sys_writechar(f, c); }
EX cell rt_clock(cell k) { return sys_clock(k); }
EX cell rt_fop(int k, cell v) {
  switch (k) {
    case 0: return f_sin(v); case 1: return f_cos(v); case 2: return f_tan(v); case 3: return f_asin(v);
    case 4: return f_acos(v); case 5: return f_atan(v); case 6: return f_log(v); case 7: return f_log10(v);
    case 8: return f_exp(v); case 9: return f_sqrt(v); case 10: return f_floor(v); case 11: return f_ceil(v);
    case 12: return f_round(v); case 13: return f_fabs(v); case 14: return f_itof(v); case 15: return f_ftoi(v);
    default: return f_atof(v);
  }
}
EX cell rt_atan2(cell a, cell b) { return f_atan2(a, b); }
EX cell rt_typeid(cell v) { return r_typeid(v); }
EX cell rt_arity(cell v) { return r_arity(v); }
EX cell rt_remaining(cell v) { return r_remaining(v); }
EX cell rt_getfield(cell o, cell i) { return r_getfield(o, i); }
EX cell rt_fieldisvalue(cell o, cell i) { return r_fieldisvalue(o, i); }
EX cell rt_readm(cell a, cell i) { return r_readm(a, i); }
EX cell rt_writem(cell a, cell i, cell x) { return r_writem(a, i, x); }
EX cell rt_sizem(cell a) { return r_sizem(a); }
EX void rt_print_int(cell v) { printf("%lld ", (long long)NUM(v)); }
EX void rt_print_char(cell v) { putchar((int)(NUM(v) % 256)); }
EX void rt_print_s(cell s) { print_s(s); }
EX void rt_nomatch(const char* f) { nomatch_in(f); }
EX void rt_error(cell* hp, cell m) { sapl_error(hp, m); }
EX void rt_throw(cell* hp, cell nr, cell p) { sapl_throw(hp, nr, p); }
#ifdef R2W_WASM_EH
EX int rt_try_push(int nr, cell* sp, int cont_tidx) { return push_handler_wasm(nr, sp, cont_tidx); }
EX void rt_try_pop(void) { if (hsp > 0) hsp--; }
EX int rt_try_match(int hid) { return g_exn_target == (uint32_t)hid ? 1 : 0; }
EX cell* rt_exn_hp(void) { _emscripten_stack_restore(g_exn_c_sp); return g_hp; }
EX cell* rt_exn_sp(void) { return g_exn_sp; }
EX cell rt_exn_payload(void) { cell p = g_payload; g_payload = 0; return p; }
EX int rt_exn_tidx(void) { return g_exn_tidx; }
EX int rt_resume_exn(int mode) {
  int prev_mode = cur_mode;
  cur_mode = mode;
  cell* hp = rt_exn_hp();
  cell* sp = rt_exn_sp();
  cell a0 = rt_exn_payload();
  int tidx = rt_exn_tidx();
  R r;
  if (mode == 2) {
    r = rt_tramp_run(tidx, hp, sp, a0, 0, 0, 0, 0, 0);
  } else {
    KFN f = (KFN)(uintptr_t)tidx;
    r = f(hp, sp, a0, 0, 0, 0, 0, 0);
  }
  cur_mode = prev_mode;
  rt_hp = r.hp;
  int h = rt_root_new();
  rt_roots[h] = r.v;
  fflush(stdout);
  return h;
}
EX int rt_resume_force(int h, int mode) {
  if (h < 0 || h >= n_roots || !rt_roots_used[h]) return -1;
  int prev_mode = cur_mode;
  cur_mode = mode;
  cell* hp = rt_exn_hp();
  cell* sp = rt_exn_sp();
  cell a0 = rt_exn_payload();
  int tidx = rt_exn_tidx();
  R r;
  if (mode == 2) {
    r = rt_tramp_run(tidx, hp, sp, a0, 0, 0, 0, 0, 0);
  } else {
    KFN f = (KFN)(uintptr_t)tidx;
    r = f(hp, sp, a0, 0, 0, 0, 0, 0);
  }
  cur_mode = prev_mode;
  rt_hp = r.hp;
  rt_roots[h] = r.v;
  fflush(stdout);
  return h;
}
#endif
