// Part of vm.cpp: packed arrays (strappend/strslice/strcpy, get/set/size) and get/update/boxupdate.
// Not a separate header: vm.cpp includes the parts in a fixed order (one
// translation unit), see vm.cpp and docs/2026-10-11_vm_uit_leesbare_bronnen_plan.md.

// strappend/strslice/strcpy on packed arrays (27 September 2026). Until the
// switch to packed arrays (commit 773f7db, 17 July 2026) they were
// C string operations in old/stringops.cpp; after that the loader said
// "Unsupported strop operation". Same meaning as then, now for every
// element size. Arguments as gen1 pushes them (source order reversed, the
// first source argument on top).
//
// packedAlloc: an empty packed array of len elements; may call gcollect(sp),
// so read source arrays from the stack again only AFTER this call.
inline long long packedAlloc(Cell* sp, int elem_size, long len) {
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
    memset((char*)(res + 2), 0, (size - 1) * 8);
    cur += (size + 1);
    return setp(res);
}

inline PCell packedPtr(long v) { Cell c; c.n = v; return getp(&c); }

__attribute__((noinline, cold, noreturn)) void strappendError(int es, int esb) {
    vmFault("strappend: arrays with different element sizes (%d, %d)", es, esb);
    printf("strappend: arrays with different element sizes (%d, %d)\n", es, esb);
    exit(1);
}

// strappend a b (a on top, b below it): a followed by b.
inline long long arrAppend(Cell* sp) {
    PCell a = getp(sp), b = getp(sp - 1);
    int es = a->admin.aux;
    if (b->admin.aux != es) strappendError(es, b->admin.aux);
    long la = a[1].n, lb = b[1].n;
    long long r = packedAlloc(sp, es, la + lb);
    a = getp(sp); b = getp(sp - 1);
    char* to = (char*)(packedPtr(r) + 2);
    memcpy(to, (char*)(a + 2), la * es);
    memcpy(to + la * es, (char*)(b + 2), lb * es);
    return r;
}

// strslice s f t (s on top): the elements f .. t-1, clamped to the array
// (f > t or f past the end: empty; t past the end: up to the end).
inline long long arrSlice(Cell* sp) {
    PCell s = getp(sp);
    long f = SR((sp - 1)->n), t = SR((sp - 2)->n);
    long len = s[1].n;
    int es = s->admin.aux;
    if (f < 0) f = 0;
    long n = (f > t || f > len) ? 0 : ((t > len ? len : t) - f);
    long long r = packedAlloc(sp, es, n);
    s = getp(sp);
    memcpy((char*)(packedPtr(r) + 2), (char*)(s + 2) + f * es, n * es);
    return r;
}

// strcpy s: a fresh copy (update changes an array in place).
inline long long arrCopy(Cell* sp) {
    PCell s = getp(sp);
    long len = s[1].n;
    int es = s->admin.aux;
    long long r = packedAlloc(sp, es, len);
    s = getp(sp);
    memcpy((char*)(packedPtr(r) + 2), (char*)(s + 2), len * es);
    return r;
}

// A packed array (string) is a pointer (tag 01) to a STR object.
// With the arguments in the wrong order (`update s 0 120` instead of
// `update 120 0 s`, `strat s 0` instead of `strat 0 s`) an int or char
// came in here and a segfault followed; now a clear message (5 October
// 2026). The error path is outside the function, so the check itself is only
// one test with a jump.
__attribute__((noinline, noreturn)) void arrayArgError(const char* op, long long n) {
    vmFault("runtime error: %s expects a string/array, got %s%s", op,
            (n & 3) == 1 ? "another heap object" : "a number or char",
            op[0] == 'u' ? " (order: update value index array)" : op[1] == 't' ? " (order: strat index string)" : "");
    printf("\nruntime error: %s expects a string/array, got %s",
           op, (n & 3) == 1 ? "another heap object" : "a number or char");
    if (op[0] == 'u') printf(" (order: update value index array)");
    else if (op[1] == 't') printf(" (order: strat index string)");
    printf("\n");
    exit(1);
}
// applyDynamic with arguments on something that is not a function (18 October 2026):
// until then the stack was left without a result (applyDynamic 5 [1] silently gave 1).
__attribute__((noinline, noreturn)) void applyDynamicError(long long n) {
    const char* got = (n & 3) == 1 ? "another heap object" : "a number or char";
    vmFault("runtime error: applyDynamic expects a function, got %s", got);
    printf("\nruntime error: applyDynamic expects a function, got %s\n", got);
    exit(1);
}

#define checkArray(v, op) \
    if (__builtin_expect(((v)->n & 3) != 1 || getp(v)->admin.type != STR, 0)) arrayArgError(op, (v)->n)

// strcmp a b: lexicographic, -1/0/1 (vm/instr/aux_arrays.c). For
// element size 1 (strings) memcmp, otherwise element by element.
inline long elemAt(PCell c, int es, long i) {
    char* d = (char*)(c + 2);
    if (es == 1) return ((unsigned char*)d)[i];
    if (es == 2) return ((unsigned short*)d)[i];
    if (es == 4) return ((unsigned int*)d)[i];
    return (long)((long long*)d)[i];
}

inline long arrCompare(Cell* av, Cell* bv) {
    checkArray(av, "strcmp");
    checkArray(bv, "strcmp");
    PCell a = getp(av), b = getp(bv);
    long la = a[1].n, lb = b[1].n;
    long n = la < lb ? la : lb;
    int es = a->admin.aux, esb = b->admin.aux;
    int r = 0;
    if (es == 1 && esb == 1) {
        r = memcmp((char*)(a + 2), (char*)(b + 2), n);
    } else {
        for (long i = 0; i < n && r == 0; i++) {
            long x = elemAt(a, es, i), y = elemAt(b, esb, i);
            r = x < y ? -1 : (x > y ? 1 : 0);
        }
    }
    if (r == 0) r = la < lb ? -1 : (la > lb ? 1 : 0);
    return SL(r < 0 ? -1 : (r > 0 ? 1 : 0));
}

inline long arraySize(Cell* sp) {
    checkArray(sp, "strlen");
    Cell* c = getp(sp);
    return SL(c[1].n); // length is in the first cell of the payload
}

inline long long arrayGet(Cell* array_val, Cell* idx_val) {
    checkArray(array_val, "strat");
    Cell* c = getp(array_val);
    long idx = SR(idx_val->n);
    int elem_size = c->admin.aux;
    char* data = (char*)(c + 2); // data starts after length Cell
    long res = 0;
    if (elem_size == 1) {
        res = ((unsigned char*)data)[idx];
    } else if (elem_size == 2) {
        res = ((unsigned short*)data)[idx];
    } else if (elem_size == 4) {
        res = ((unsigned int*)data)[idx];
    } else if (elem_size == 8) {
        res = ((long long*)data)[idx];
    }
    // A character from a string (element size 1) is a char (tag 11,
    // notebook plan phase 1b, 5 October 2026); other element sizes give ints.
    return elem_size == 1 ? SLC(res) : SL(res);
}

inline void arraySet(Cell* array_val, Cell* idx_val, Cell* val_val) {
    checkArray(array_val, "update");
    Cell* c = getp(array_val);
    long idx = SR(idx_val->n);
    long val = SR(val_val->n);
    int elem_size = c->admin.aux;
    char* data = (char*)(c + 2);
    if (elem_size == 1) {
        ((unsigned char*)data)[idx] = val;
    } else if (elem_size == 2) {
        ((unsigned short*)data)[idx] = val;
    } else if (elem_size == 4) {
        ((unsigned int*)data)[idx] = val;
    } else if (elem_size == 8) {
        ((long long*)data)[idx] = val;
    }
}

// Fetches a generic boxed/record/closure FIELD -- may hold any tagged value
// (int, float, pointer, ...), not just a pointer. Must read/return the full
// 64-bit Cell.n: reading via Cell.p (a `Cell*`) is only 32 bits wide on
// wasm32/Emscripten (vs. 64 on native LP64), which silently drops the upper
// half of anything wider -- e.g. a boxed float's SD=2-shifted bit pattern
// reaches bit 33, so its sign bit (float bit 31) lives in that lost upper
// half. Caught via a minimal repro: a `let`-bound float re-forced through
// eval's BOXED case (which calls this) came back sign-flipped only under
// wasm32, never on native (goto or switch dispatch) -- traced with an
// instrumented build down to exactly this get()/`.p` narrowing.
inline long long get(Cell* p,long n) {
  return (getp(p) + n + 1)->n;
  }

inline void update(Cell* p,long i,long long n) {
   PCell c = getp(p);
   (c + c->admin.size - i-1) -> n = n;
  }

inline void boxupdate(Cell* p,long long n) {
   PCell c = getp(p);
   (c + 1) -> n = n;
  }

#define getElems(p) {						          \
     Cell* c = getnp(p); 			            \
     --sp;				                        \
     for(int i=1;i < c->admin.size;i++) 	\
          (++sp)->n = c[i].n; 		        \
      top.n = sp->n;						          \
  }
