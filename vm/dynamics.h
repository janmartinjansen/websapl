// Part of vm.cpp: walking a value without evaluating it, for
// lookup "@meta:sprint:<k>" and "@meta:pack:<k>" (CAF k), and reading such a text
// back ("@meta:unpack:", "@meta:setcaf:", at the bottom). Not a separate
// header: vm.cpp includes the parts in a fixed order (one translation unit).
//
// Plan: docs/2026-10-23_waarden_bewaren_plan.md (phase F of the notebook).
// The GC copies (heap.h), so an address is valid only until the next
// allocation: the whole walk happens here, without allocating, and only at
// the end does the text become one string on the heap. No C recursion (a list
// of 100,000 elements), but a stack of its own.
//
// Two rounds: first count how often each node is reached (shared or
// a cycle: more than once), then write out, with `#k=` the first
// time and `#k` after that (sprint) or `=k`/`@k` (pack). A BOXED cell (an
// evaluated thunk) counts as its value.
//
// pack (§3.2 of the plan), tokens separated by a space, prefix with
// explicit arities:
//   i42  c97  f3fc00000 (the 32 bits of a float)
//   s<element size>:<length>:<bytes>
//   K <Type> <Con> <n> fields...        (a constructor, source order)
//   T <function> <S|L> <n> arguments... (a thunk; L: the lazy entry)
//   P <function> <S|L> <n> arguments... (a partial application)
//   F <function> <S|L>                   (a function value)
//   Q <Type> <Con> <n> arguments...    (a partial constructor)
//   =<k> node   (the first time, shared)    @<k>   (after that)
// sprint: the same nodes, readable: [2, 3, 5 | ⟨sieve (⟨filter ...⟩)⟩].

// Per address of a function entry: the item in function_table and whether it is the
// lazy entry (the label name ends in _lazy, as in buildMeta).
// Kept until the program changes (a REPL chunk added).
struct DynFuncInfo { int idx; bool lazy; };

static std::unordered_map<long, DynFuncInfo>& dynFuncInfo() {
    static std::unordered_map<long, DynFuncInfo> m;
    static size_t forLabels = (size_t)-1;
    static int forFuncs = -1;
    if (forLabels != parser.labels.size() || forFuncs != num_functions) {
        m.clear();
        std::unordered_map<long, bool> lazyAt;
        for (size_t k = 0; k < parser.labels.size(); k++) {
            const char* nm = k < parser.functions.size() ? parser.functions[k] : NULL;
            if (!nm) continue;
            size_t n = strlen(nm);
            if (n > 5 && strcmp(nm + n - 5, "_lazy") == 0) lazyAt[parser.labels[k]] = true;
        }
        for (int i = 0; i < num_functions; i++) {
            long a = function_table[i].label_idx;
            if (m.find(a) == m.end()) m[a] = { i, lazyAt.count(a) > 0 };
        }
        forLabels = parser.labels.size();
        forFuncs = num_functions;
    }
    return m;
}

// A cell without BOXED in front of it.
static inline Cell dynDeref(Cell c) {
    while (isptr(&c) && getp(&c)->admin.type == BOXED) c = getp(&c)[1];
    return c;
}

// The fields of a node in source order: fieldsOf(p, i) for i < n.
static inline int dynNumFields(PCell p) {
    switch (p->admin.type) {
        case CONSTR: return p->admin.size - 1;
        case CLOSURE: case CURRIED: return p->admin.size - 2;
        default: return 0;
    }
}

static inline Cell dynField(PCell p, int i) {
    // Constructor: field i at p + size - 1 - i (as getField); a thunk or
    // partial application: the first source argument just before the function.
    return p->admin.type == CONSTR ? *(p + p->admin.size - 1 - i) : *(p + p->admin.size - 2 - i);
}

// The function (offset) behind a CLOSURE/CURRIED/FUNCTION.
static inline long dynFuncOffset(PCell p) {
    if (p->admin.type == FUNCTION) return (p + 1)->func.offset;
    Cell fc;
    fc.n = SR((p + p->admin.size - 1)->n);
    return fc.func.offset;
}

struct DynWalk {
    bool pack;               // false: sprint (readable)
    bool addrs = false;      // pack: a function as `name:address` (lib/codehash.spp)
    long maxNodes;           // sprint: "…" after that
    std::unordered_map<PCell, int> seen;   // node -> number of times reached
    std::unordered_map<PCell, int> ids;    // shared node -> number
    int nextId = 0;
    long emitted = 0;
    std::string out;
    std::string err;

    // `limit`: stop as soon as there are more nodes (the size limit of pack;
    // do not first walk a list of 10 million elements all the way).
    void count(Cell root, long limit = -1) {
        std::vector<Cell> todo;
        todo.push_back(root);
        while (!todo.empty()) {
            if (limit >= 0 && (long)seen.size() > limit) return;
            Cell c = dynDeref(todo.back());
            todo.pop_back();
            if (!isptr(&c)) continue;
            PCell p = getp(&c);
            if (seen[p]++ > 0) continue;
            int n = dynNumFields(p);
            for (int i = n - 1; i >= 0; i--) todo.push_back(dynField(p, i));
        }
    }

    // A task: write out a node, or a fixed text. `paren`: a node
    // with fields between parentheses (sprint); `tail`: the tail of a list.
    struct Task { int kind; Cell c; const char* text; bool paren; };
    enum { NODE = 0, TEXT = 1, TAIL = 2 };

    std::vector<Task> st;

    void push(Cell c, bool paren) { st.push_back({ NODE, c, NULL, paren }); }
    void pushText(const char* t) { st.push_back({ TEXT, Cell(), t, false }); }
    void pushTail(Cell c) { st.push_back({ TAIL, c, NULL, false }); }

    // The fields 0..n-1 of p, each with a space before it (in reverse
    // order on the stack).
    void pushFields(PCell p, int n, bool paren) {
        for (int i = n - 1; i >= 0; i--) {
            push(dynField(p, i), paren);
            pushText(" ");
        }
    }

    const char* funcName(long off, bool* lazy) {
        auto& m = dynFuncInfo();
        auto it = m.find(off);
        if (it == m.end()) { *lazy = false; return NULL; }
        *lazy = it->second.lazy;
        return function_table[it->second.idx].name;
    }

    void emitInt(Cell c) {
        char b[48];
        if (isint(&c)) snprintf(b, sizeof b, pack ? "i%lld" : "%lld", (long long)getval(&c));
        else if (isflt(&c)) {
            if (pack) snprintf(b, sizeof b, "f%08x", (unsigned)(((uint64_t)c.n) >> SD));
            else snprintf(b, sizeof b, "%g", (double)getflt(&c));
        } else {
            long ch = getval(&c);
            if (pack) snprintf(b, sizeof b, "c%ld", ch);
            else if (ch >= 32 && ch < 127 && ch != '\'' && ch != '\\') snprintf(b, sizeof b, "'%c'", (char)ch);
            else snprintf(b, sizeof b, "'\\x%lx'", ch);
        }
        out += b;
    }

    void emitStr(PCell p) {
        long len = p[1].n;
        int es = p->admin.aux;
        const char* bytes = (const char*)(p + 2);
        if (pack) {
            out += "s" + std::to_string(es) + ":" + std::to_string(len) + ":";
            out.append(bytes, (size_t)(len * es));
            return;
        }
        if (es != 1) { out += "<array " + std::to_string(len) + "x" + std::to_string(es) + ">"; return; }
        out += '"';
        for (long i = 0; i < len && i < 200; i++) {
            char ch = bytes[i];
            if (ch == '"' || ch == '\\') { out += '\\'; out += ch; }
            else if (ch == '\n') out += "\\n";
            else out += ch;
        }
        if (len > 200) out += "…";
        out += '"';
    }

    bool isCon(Cell c, const char* name, int arity) {
        c = dynDeref(c);
        if (!isptr(&c)) return false;
        PCell p = getp(&c);
        return p->admin.type == CONSTR && p->admin.size - 1 == arity && strcmp(getConstrNameById(p->admin.type_id, p->admin.aux), name) == 0;
    }

    // A node: shared (#k= / #k), then by kind.
    void emitNode(Cell c0, bool paren) {
        Cell c = dynDeref(c0);
        if (!isptr(&c)) { emitInt(c); return; }
        PCell p = getp(&c);
        if (!pack && ++emitted > maxNodes) { out += "…"; return; }
        if (seen[p] > 1) {
            auto it = ids.find(p);
            if (it != ids.end()) { out += (pack ? "@" : "#") + std::to_string(it->second); return; }
            int k = nextId++;
            ids[p] = k;
            out += (pack ? "=" : "#") + std::to_string(k) + (pack ? " " : "=");
        }
        int n = dynNumFields(p);
        switch (p->admin.type) {
            case STR: emitStr(p); return;
            case CONSTR: {
                const char* con = getConstrNameById(p->admin.type_id, p->admin.aux);
                if (pack) {
                    out += std::string("K ") + getTypeNameById(p->admin.type_id) + " " + con + " " + std::to_string(n);
                    pushFields(p, n, false);
                    return;
                }
                if (n == 2 && strcmp(con, "Cons") == 0) {
                    out += "[";
                    pushTail(dynField(p, 1));
                    push(dynField(p, 0), false);
                    return;
                }
                if (n == 0 && strcmp(con, "Nil") == 0) { out += "[]"; return; }
                if (n > 0 && paren) { out += "("; pushText(")"); }
                out += con;
                pushFields(p, n, true);
                return;
            }
            case CLOSURE: case CURRIED: case FUNCTION: {
                long off = dynFuncOffset(p);
                if (off == -1 && p->admin.type != FUNCTION) {
                    // A partially applied constructor (Lookup, offset -1).
                    const char* con = getConstrNameById(p->admin.type_id, p->admin.aux);
                    if (pack) out += std::string("Q ") + getTypeNameById(p->admin.type_id) + " " + con + " " + std::to_string(n);
                    else { out += "<"; out += con; pushText(">"); }
                    pushFields(p, n, true);
                    return;
                }
                bool lazy = false;
                const char* fn = funcName(off, &lazy);
                if (!fn) {
                    if (err.empty()) err = "no function at address " + std::to_string(off);
                    out += "?";
                    return;
                }
                if (pack) {
                    const char* k = p->admin.type == CLOSURE ? "T " : p->admin.type == CURRIED ? "P " : "F ";
                    out += std::string(k) + fn;
                    if (addrs) out += ":" + std::to_string(off);
                    out += lazy ? " L" : " S";
                    if (p->admin.type != FUNCTION) out += " " + std::to_string(n);
                    pushFields(p, n, false);
                    return;
                }
                // A thunk as ⟨f a b⟩, a function value as <fn f a b>.
                out += p->admin.type == CLOSURE ? "⟨" : "<fn ";
                out += fn;
                pushText(p->admin.type == CLOSURE ? "⟩" : ">");
                pushFields(p, n, true);
                return;
            }
            default:
                if (err.empty()) err = "unknown cell kind " + std::to_string((int)p->admin.type);
                out += "?";
                return;
        }
    }

    // The tail of a list after an element: another Cons (not shared):
    // ", x"; Nil: "]"; anything else: " | rest]".
    void emitTail(Cell c0) {
        Cell c = dynDeref(c0);
        if (isptr(&c)) {
            PCell p = getp(&c);
            if (seen[p] <= 1 && isCon(c, "Cons", 2)) {
                if (++emitted > maxNodes) { out += ", …]"; return; }
                out += ", ";
                pushTail(dynField(p, 1));
                push(dynField(p, 0), false);
                return;
            }
            if (seen[p] <= 1 && isCon(c, "Nil", 0)) { out += "]"; return; }
        }
        out += " | ";
        pushText("]");
        push(c, false);
    }

    void run(Cell root) {
        count(root);
        push(root, false);
        while (!st.empty()) {
            Task t = st.back();
            st.pop_back();
            if (t.kind == TEXT) out += t.text;
            else if (t.kind == TAIL) emitTail(t.c);
            else emitNode(t.c, t.paren);
        }
    }
};

// An error in pack/unpack: catchable (vmFault throws to a catch-all
// handler, as in the REPL); without a handler a message and stop, no
// silent 0.
// dynAsPrimitive: the message of the primitives pack/packMax/unpack is
// "pack: ..." instead of "lookup @meta:pack: ...".
static bool dynAsPrimitive = false;
__attribute__((noinline, cold, noreturn)) static void dynFail(const char* what, const std::string& msg) {
    const char* prefix = dynAsPrimitive ? "" : "lookup @meta:";
    vmFault("%s%s: %s", prefix, what, msg.c_str());
    fprintf(stderr, "%s%s: %s\n", prefix, what, msg.c_str());
    exit(1);
}

// The number of a CAF from "<k>..." (k < cafTab.count); *rest points after it.
static long dynCafNr(const char* what, const char* num, const char** rest) {
    char* e;
    long k = strtol(num, &e, 10);
    if (*num < '0' || *num > '9' || k < 0 || k >= cafTab.count) dynFail(what, "no CAF " + std::string(num, strcspn(num, ":")));
    *rest = e;
    return k;
}

// lookup "@meta:sprint:<k>" / "@meta:pack:<k>": CAF k without evaluating
// it. noinline: kept out of lookupMeta, so that the loop (which
// uses createPacked etc. inline) does not change (seen with
// vm/tools/compare_variants.py).
__attribute__((noinline)) static long long dynLookupCaf(Cell* sp, const char* what) {
    bool pack = strncmp(what, "pack:", 5) == 0;
    dynAsPrimitive = false;
    const char* rest;
    long k = dynCafNr(what, what + (pack ? 5 : 7), &rest);
    DynWalk w;
    w.pack = pack;
    w.maxNodes = pack ? -1 : 2000;
    // "@meta:pack:<k>:<max>": "" if the value has more than max nodes (the
    // notebook does not keep giants; counting costs nothing on the heap).
    if (pack && *rest == ':') {
        long max = atol(rest + 1);
        w.count(cafTab.cells[k], max);
        if ((long)w.seen.size() > max) return createStringN(sp, "", 0);
        w.seen.clear();
    }
    w.run(cafTab.cells[k]);
    if (!w.err.empty()) dynFail(what, w.err);
    return createStringN(sp, w.out.data(), (long)w.out.size());
}

// lookup "@meta:hash:<text>": FNV-1a over the bytes, 31 bits (the same on
// native and wasm). For the notebook's cell hash: hashing in Sapl character by
// character cost ~20 instructions per character.
__attribute__((noinline)) static long long dynHashString(Cell* arg) {
    dynAsPrimitive = false;
    if (!isptr(arg) || getp(arg)->admin.type != STR || getp(arg)->admin.aux != 1) dynFail("hash", "expects a string");
    PCell s = getp(arg);
    const unsigned char* b = (const unsigned char*)(s + 2) + 11;   // after "@meta:hash:"
    long n = s[1].n - 11;
    uint32_t h = 2166136261u;
    for (long i = 0; i < n; i++) { h ^= b[i]; h *= 16777619u; }
    return SL((long long)(h & 0x7fffffff));
}

// ---------------------------------------------------------------------------
// For the code hash in Sapl (lib/codehash.spp, 28 October 2026,
// docs/2026-10-28_fase3_code_verhuizen_plan.md): the VM returns the loaded code
// and the string literals; the hashing itself happens in Sapl.

CodeWord* g_codeArr = NULL;   // the array the program runs in (main_run.cpp, rs_entry.h)
extern long g_progEnd;    // loading.h
extern int g_numStrings;  // loading.h

// The opcode of a word that makeCode may have rewritten, or -1.
static long dynOpcode(long w) {
    if (w >= 0 && w < JMVM_NUM_OPCODES) return w;
    if (g_makeCodeTable)
        for (long k = 0; k < JMVM_NUM_OPCODES; k++)
            if ((long)(uintptr_t)g_makeCodeTable[k] == w) return k;
    return -1;
}

// lookup "@meta:code:<a>" / "@meta:code:<a>:<b>": the words of the
// program from a to the next function entry (or to b), as an array of
// 4-byte words, with the opcodes and the targets of call/tailcall as
// before makeCode (as in a .jvb). a must be the start of an instruction.
__attribute__((noinline)) static long long dynCodeWords(Cell* sp, const char* what) {
    dynAsPrimitive = false;
    char* e;
    long a = strtol(what, &e, 10), b = -1;
    if (*e == ':') b = strtol(e + 1, &e, 10);
    if (!g_codeArr || a < 0 || a >= g_progEnd) dynFail("code", "no code at " + std::string(what));
    if (b < 0) {
        b = g_progEnd;
        for (int k = 0; k < num_functions; k++)
            if (function_table[k].label_idx > a && function_table[k].label_idx < b) b = function_table[k].label_idx;
    }
    if (b > g_progEnd) b = g_progEnd;
    std::vector<uint32_t> out;
    long i = a; CodeWord w[64];
    while (i < b) {
        w[0] = dynOpcode(g_codeArr[i]);
        if (w[0] >= 0) w[0] = jmvmWithoutSuper(w[0]);   // a superinstruction (vm/makecode.h)
        w[1] = g_codeArr[i + 1];
        w[2] = g_codeArr[i + 2];
        long len = w[0] < 0 ? -1 : jmvmInstrLen(w, 0);
        if (len <= 0 || len > 64) dynFail("code", "no instruction at " + std::to_string(i));
        for (long k = 1; k < len; k++) w[k] = g_codeArr[i + k];
        int c = jmvmCodeOperand(w[0]);
        if (c) w[c] = (CodeWord)((CodeWord*)(uintptr_t)w[c] - g_codeArr);
        for (long k = 0; k < len; k++) out.push_back((uint32_t)w[k]);
        i += len;
    }
    return createPacked(sp, 4, out.size(), out.data());
}

// lookup "@meta:string:<k>": string literal k of the program.
__attribute__((noinline)) static long long dynStringLit(Cell* sp, const char* what) {
    dynAsPrimitive = false;
    char* e;
    long k = strtol(what, &e, 10);
    if (*e || k < 0 || k >= g_numStrings) dynFail("string", "no string literal " + std::string(what));
    return createString(sp, strings[k]);
}

// ---------------------------------------------------------------------------
// Reading back (step 3, §3.4 of the plan): lookup "@meta:unpack:<text>" gives
// the value, "@meta:setcaf:<k>:<text>" also puts it in CAF k (before its
// first use: the notebook cell is compiled, its CAF not yet
// evaluated).
//
// Because of the copying GC in three rounds: (1) parse the whole text into a
// list of nodes (C memory, nothing on the heap yet); (2) make room for
// all cells together, with one gcollect if needed, and then create all nodes one after
// another (no GC until the end, so the addresses stay
// valid); (3) fill in the fields. A cycle works this way too: `@k` points to
// a node that already has an address but is not finished yet.
//
// Names: a function by name and entry (the newest version: the last
// item in function_table, as a redefinition in the REPL comes at the end),
// a constructor by type and constructor name (the newest version of the
// type, as Lookup). An unknown name or a different arity is an error.

// Per function name the addresses of the strict and the lazy entry and the arity.
struct DynFuncAddr { long strict = -1; long lazy = -1; int arity = 0; };

static std::unordered_map<std::string, DynFuncAddr>& dynFuncByName() {
    static std::unordered_map<std::string, DynFuncAddr> m;
    static size_t forLabels = (size_t)-1;
    static int forFuncs = -1;
    if (forLabels != parser.labels.size() || forFuncs != num_functions) {
        m.clear();
        auto& info = dynFuncInfo();
        for (int i = 0; i < num_functions; i++) {
            long a = function_table[i].label_idx;
            auto it = info.find(a);
            bool lazy = it != info.end() && it->second.lazy;
            DynFuncAddr& d = m[function_table[i].name];
            if (lazy) d.lazy = a; else d.strict = a;
            d.arity = function_table[i].arity;
        }
        forLabels = parser.labels.size();
        forFuncs = num_functions;
    }
    return m;
}

struct DynUnpack {
    // A node. kind: 'v' a word (int/char/float, `val`), '@' a
    // reference to shared node `ref`, 's' a string, and 'K' 'T' 'P'
    // 'F' 'Q' as in pack.
    struct Node {
        char kind;
        long long val;     // 'v': the tagged value; '@': the number
        long addr;         // T/P/F: the address; K/Q: -
        int typeId, conId, arity;
        int n;             // the number of fields
        long firstKid;     // the fields: kids[firstKid .. firstKid + n)
        long strOff, strLen; int es;   // 's': the bytes in `text`
        long cells;        // the number of heap cells (0 for 'v' and '@')
        PCell p;           // after round 2
    };
    const char* what;
    std::string text;
    size_t pos = 0;
    std::vector<Node> nodes;
    std::vector<long> kids;
    std::unordered_map<long, long> shared;   // =k -> node
    long totalCells = 0;

    [[noreturn]] void fail(const std::string& m) {
        dynFail(what, m + " (at character " + std::to_string(pos) + ")");
    }

    std::string token() {
        while (pos < text.size() && text[pos] == ' ') pos++;
        size_t b = pos;
        while (pos < text.size() && text[pos] != ' ') pos++;
        if (b == pos) fail("text ends too early");
        return text.substr(b, pos - b);
    }

    long long number(const std::string& t, size_t from, int base) {
        if (from >= t.size()) fail("no number in '" + t + "'");
        char* e;
        long long v = strtoll(t.c_str() + from, &e, base);
        if (*e) fail("no number in '" + t + "'");
        return v;
    }

    int count(const std::string& t) {
        long long v = number(t, 0, 10);
        if (v < 0 || v > 255) fail("wrong number of fields " + t);
        return (int)v;
    }

    // The newest version of type `tn` with constructor `cn`.
    void constr(const std::string& tn, const std::string& cn, Node& nd) {
        int tid = -1, cid = 0, ar = 0;
        for (int t = 0; t < MAX_TYPES; t++) {
            TypeDescriptor& td = type_table[t];
            if (!td.type_name || tn != td.type_name) continue;
            for (int c = 0; c < td.num_constructors; c++)
                if (cn == td.constructors[c].constr_name) { tid = t; cid = td.constructors[c].constr_id; ar = td.constructors[c].arity; }
        }
        if (tid < 0) fail("unknown constructor " + tn + "." + cn);
        nd.typeId = tid; nd.conId = cid; nd.arity = ar;
    }

    // `name:address` (lib/codehash.spp chose a version): exactly that entry, if
    // there is a function with that name at that address.
    void func(const std::string& fna, const std::string& entryKind, Node& nd) {
        size_t c = fna.find(':');
        std::string fn = fna.substr(0, c);
        if (entryKind != "S" && entryKind != "L") fail("expected S or L after " + fn);
        if (c != std::string::npos) {
            long a = (long)number(fna, c + 1, 10);
            for (int k = 0; k < num_functions; k++)
                if (function_table[k].label_idx == a && fn == function_table[k].name) {
                    nd.addr = a;
                    nd.arity = function_table[k].arity;
                    return;
                }
            fail("no function " + fn + " at address " + std::to_string(a));
        }
        auto& m = dynFuncByName();
        auto it = m.find(fn);
        if (it == m.end()) fail("unknown function " + fn);
        nd.addr = entryKind == "L" ? it->second.lazy : it->second.strict;
        if (nd.addr < 0) fail("function " + fn + " has no " + (entryKind == "L" ? "lazy" : "strict") + " entry");
        nd.arity = it->second.arity;
    }

    // Read one node (without its fields); returns its number.
    long readNode() {
        std::string t = token();
        long share = -1;
        if (t[0] == '=') { share = number(t, 1, 10); t = token(); }
        Node nd = {};
        nd.n = 0;
        nd.p = NULL;
        switch (t[0]) {
            case 'i': {
                long long v = number(t, 1, 10);
                // Does it fit in a tagged word (62 bits; also on wasm32, where
                // a Cell is 64 bits and the VM computes with long long)?
                if (SR(SL(v)) != v) fail("number " + t + " does not fit in a word");
                nd.kind = 'v'; nd.val = SL(v);
                break;
            }
            case 'c': nd.kind = 'v'; nd.val = SLC(number(t, 1, 10)); break;
            case 'f': {
                long long b = number(t, 1, 16);
                if (b < 0 || b > 0xffffffffLL) fail("verkeerde float " + t);
                nd.kind = 'v'; nd.val = (b << SD) | 2;
                break;
            }
            case '@': nd.kind = '@'; nd.val = number(t, 1, 10); break;
            case 's': {
                // s<es>:<len>:<bytes>, the bytes without a separator
                size_t c1 = t.find(':');
                if (c1 == std::string::npos) fail("verkeerde string");
                size_t start = pos - t.size();   // the start of this token
                nd.es = (int)number(t.substr(0, c1), 1, 10);
                size_t c2 = text.find(':', start + c1 + 1);
                if (c2 == std::string::npos) fail("verkeerde string");
                std::string len = text.substr(start + c1 + 1, c2 - start - c1 - 1);
                nd.strLen = number(len, 0, 10);
                if (nd.es < 1 || nd.es > 8 || nd.strLen < 0) fail("verkeerde string");
                nd.strOff = c2 + 1;
                long bytes = nd.strLen * nd.es;
                if (nd.strOff + bytes > (long)text.size()) fail("string past the end");
                pos = nd.strOff + bytes;
                if (pos < text.size() && text[pos] != ' ') fail("no space after a string");
                long reserved = bytes + (nd.es == 1 ? 1 : 0);
                nd.kind = 's';
                nd.cells = 2 + (reserved + 7) / 8;
                break;
            }
            case 'K': case 'Q': {
                std::string tn = token(), cn = token();
                nd.kind = t[0];
                nd.n = count(token());
                constr(tn, cn, nd);
                if (t[0] == 'K' ? nd.n != nd.arity : nd.n >= nd.arity)
                    fail("constructor " + cn + " has arity " + std::to_string(nd.arity) + ", not " + std::to_string(nd.n));
                nd.cells = t[0] == 'K' ? nd.n + 1 : nd.n + 2;
                break;
            }
            case 'T': case 'P': case 'F': {
                std::string fn = token(), entryTok = token();
                nd.kind = t[0];
                func(fn, entryTok, nd);
                nd.n = t[0] == 'F' ? 0 : count(token());
                if (t[0] == 'T' && nd.n != nd.arity) fail("thunk of " + fn + " with " + std::to_string(nd.n) + " arguments, arity " + std::to_string(nd.arity));
                if (t[0] == 'P' && nd.n >= nd.arity) fail("partial application of " + fn + " with " + std::to_string(nd.n) + " arguments, arity " + std::to_string(nd.arity));
                nd.cells = t[0] == 'F' ? 2 : nd.n + 2;
                break;
            }
            default: fail("unknown token '" + t + "'");
        }
        if (share >= 0) {
            if (nd.kind == '@' || shared.count(share)) fail("wrongly shared node =" + std::to_string(share));
            shared[share] = (long)nodes.size();
        }
        nd.firstKid = (long)kids.size();
        kids.resize(kids.size() + nd.n, -1);
        totalCells += nd.cells;
        nodes.push_back(nd);
        return (long)nodes.size() - 1;
    }

    // Round 1: the whole tree in prefix order, with a stack of its own (a
    // list of 100,000 elements).
    void parse() {
        struct Open { long node; int next; };
        std::vector<Open> open;
        readNode();
        if (nodes[0].n > 0) open.push_back({ 0, 0 });
        while (!open.empty()) {
            Open& o = open.back();
            if (o.next == nodes[o.node].n) { open.pop_back(); continue; }
            long parent = o.node;
            int slot = o.next++;
            long k = readNode();
            kids[nodes[parent].firstKid + slot] = k;
            if (nodes[k].n > 0) open.push_back({ k, 0 });
        }
        while (pos < text.size() && text[pos] == ' ') pos++;
        if (pos != text.size()) fail("text after the end of the value");
        for (auto& nd : nodes)
            if (nd.kind == '@' && !shared.count((long)nd.val)) fail("@" + std::to_string((long)nd.val) + " without =");
    }

    // The cell for node k (after round 2).
    long long cellOf(long k) {
        Node& nd = nodes[k];
        if (nd.kind == 'v') return nd.val;
        if (nd.kind == '@') return setp(nodes[shared[(long)nd.val]].p);
        return setp(nd.p);
    }

    // Rounds 2 and 3. After the last gcollect here no allocation until the
    // end, so the addresses in nodes[].p stay valid.
    long long build(Cell* sp) {
        if (cur > end - totalCells - 1) gcollect(sp, totalCells + 1);
        if (cur > end - totalCells - 1) dynFail(what, "no room for " + std::to_string(totalCells) + " cells");
        for (auto& nd : nodes) {
            if (!nd.cells) continue;
            nd.p = cur;
            cur += nd.cells;
            nd.p->n = 0;
            nd.p->admin.size = nd.cells;
        }
        for (auto& nd : nodes) {
            PCell p = nd.p;
            switch (nd.kind) {
                case 's': {
                    p->admin.type = STR;
                    p->admin.aux = nd.es;
                    p[1].n = nd.strLen;
                    char* to = (char*)(p + 2);
                    memset(to, 0, (nd.cells - 2) * sizeof(Cell));
                    memcpy(to, text.data() + nd.strOff, nd.strLen * nd.es);
                    break;
                }
                case 'K':
                    p->admin.type = CONSTR;
                    p->admin.type_id = nd.typeId;
                    p->admin.aux = nd.conId;
                    // field i at p + size - 1 - i (dynField)
                    for (int i = 0; i < nd.n; i++) p[nd.cells - 1 - i].n = cellOf(kids[nd.firstKid + i]);
                    break;
                case 'T': case 'P': case 'Q': {
                    p->admin.type = nd.kind == 'T' ? CLOSURE : CURRIED;
                    Cell fc;
                    fc.func.nrargs = nd.arity;
                    fc.func.offset = nd.kind == 'Q' ? -1 : (int)nd.addr;
                    if (nd.kind == 'Q') { p->admin.type_id = nd.typeId; p->admin.aux = nd.conId; }
                    // source argument i at p + size - 2 - i, the function last
                    for (int i = 0; i < nd.n; i++) p[nd.cells - 2 - i].n = cellOf(kids[nd.firstKid + i]);
                    p[nd.cells - 1].n = SL(fc.n);
                    break;
                }
                case 'F':
                    p->admin.type = FUNCTION;
                    p[1].func.offset = (int)nd.addr;
                    p[1].func.nrargs = nd.arity;
                    break;
                default: break;
            }
        }
        return cellOf(0);
    }
};

// lookup "@meta:unpack:<text>" / "@meta:setcaf:<k>:<text>". `arg` is the
// string of the lookup (on the stack, so updated by a GC); the text
// is copied first.
__attribute__((noinline)) static long long dynUnpack(Cell* sp, Cell* arg, const char* what) {
    bool setcaf = strncmp(what, "setcaf:", 7) == 0;
    dynAsPrimitive = false;
    DynUnpack u;
    u.what = setcaf ? "setcaf" : "unpack";
    if (!isptr(arg) || getp(arg)->admin.type != STR || getp(arg)->admin.aux != 1)
        dynFail(setcaf ? "setcaf" : "unpack", "expects a string (not a list of chars)");
    PCell s = getp(arg);
    const char* all = (const char*)(s + 2);
    long len = s[1].n;
    long skip = 13;   // "@meta:" + "setcaf:" or "unpack:"
    long k = -1;
    if (setcaf) {
        const char* rest;
        k = dynCafNr(u.what, all + skip, &rest);
        if (*rest != ':') dynFail(u.what, "expected @meta:setcaf:<k>:<text>");
        skip = rest + 1 - all;
    }
    u.text.assign(all + skip, len - skip);
    u.parse();
    Cell v;
    v.n = u.build(sp);
    if (setcaf) cafTab.cells[k] = v;
    return v.n;
}

// ---------------------------------------------------------------------------
// The primitives pack x, packMax max x and unpack s (_AUX Pack/PackMax/Unpack,
// 24 October 2026; docs/2026-10-23_waarden_bewaren_plan.md §3.3 b and §10):
// the same walk and the same construction as the lookups above, but with
// an arbitrary value (or string) on the stack as the entry instead of
// a CAF number. gen1 evaluates the argument first up to the outermost
// constructor; below that everything stays lazy (thunks as `T`/`P` in the text).

// pack: `val` points to the value on the stack. max >= 0: "" if the value
// has more than max nodes (like "@meta:pack:<k>:<max>").
// max == -2: no limit, and every function with its address (`name:address`), for
// the code hash in Sapl (lib/codehash.spp, 28 October 2026). unpack reads such a text
// back only in the same program.
__attribute__((noinline)) static long long dynPackValue(Cell* sp, Cell* val, long max) {
    dynAsPrimitive = true;
    DynWalk w;
    w.pack = true;
    w.maxNodes = -1;
    if (max == -2) { w.addrs = true; max = -1; }
    if (max >= 0) {
        w.count(*val, max);
        if ((long)w.seen.size() > max) return createStringN(sp, "", 0);
        w.seen.clear();
    }
    w.run(*val);
    if (!w.err.empty()) dynFail("pack", w.err);
    return createStringN(sp, w.out.data(), (long)w.out.size());
}

// unpack: `arg` points to the string on the stack; the text is copied
// first (build may do a GC).
__attribute__((noinline)) static long long dynUnpackValue(Cell* sp, Cell* arg) {
    dynAsPrimitive = true;
    if (!isptr(arg) || getp(arg)->admin.type != STR || getp(arg)->admin.aux != 1)
        dynFail("unpack", "expects a string (not a list of chars)");
    DynUnpack u;
    u.what = "unpack";
    PCell s = getp(arg);
    u.text.assign((const char*)(s + 2), s[1].n);
    u.parse();
    return u.build(sp);
}
