// Part of vm.cpp: metadata for Sapl (@meta:...), the helpers for @install, extractCString.
// Not a separate header: vm.cpp includes the parts in a fixed order (one
// translation unit), see vm.cpp and docs/2026-10-11_vm_uit_leesbare_bronnen_plan.md.

// The metadata of the running program as packed arrays, for Sapl
// (laadformaat/ANALYSE.md §13): `lookup "@meta:funcs"`, `"@meta:types"`
// and `"@meta:pool"`. The same shape as the sections FUNCS, TYPES and POOL of
// a .jvb: 32-bit numbers, names as an offset into the pool (each name once,
// with a \0). Built from function_table/type_table, so also for a
// program from text, and including chunks that loadcode loaded later.
static void buildMeta(std::vector<uint32_t>& funcs, std::vector<uint32_t>& types, std::string& pool) {
    std::map<std::string, uint32_t> at;
    auto add = [&](const char* name) -> uint32_t {
        auto it = at.find(name);
        if (it != at.end()) return it->second;
        uint32_t off = pool.size();
        pool += name;
        pool += '\0';
        at[name] = off;
        return off;
    };
    std::map<long, std::vector<int>> labelsAt;
    for (size_t k = 0; k < parser.labels.size(); k++) labelsAt[parser.labels[k]].push_back(k);
    funcs.push_back(num_functions);
    for (int k = 0; k < num_functions; k++) {
        FunctionDescriptor& f = function_table[k];
        uint32_t lazy = 0;
        std::string lazyName = std::string(f.name) + "_lazy";
        for (int l : labelsAt[f.label_idx]) if (parser.functions[l] && lazyName == parser.functions[l]) lazy = 1;
        funcs.push_back((uint32_t)f.label_idx);
        funcs.push_back(add(f.name));
        funcs.push_back(f.arity);
        funcs.push_back(add(f.strictness));
        funcs.push_back(lazy);
    }
    int nt = 0;
    for (int t = 0; t < MAX_TYPES; t++) if (type_table[t].type_name) nt++;
    types.push_back(num_types);
    types.push_back(nt);
    for (int t = 0; t < MAX_TYPES; t++) {
        TypeDescriptor& td = type_table[t];
        if (!td.type_name) continue;
        types.push_back(t);
        types.push_back(add(td.type_name));
        types.push_back(td.num_constructors);
        for (int c = 0; c < td.num_constructors; c++) {
            types.push_back(add(td.constructors[c].constr_name));
            types.push_back(td.constructors[c].arity);
        }
    }
}

long installLinked(CodeWord* program, void** dispatch_table, unsigned char* buf, long size);
extern long g_progEnd;
extern long g_codeHash;
extern int g_numStrings;

// The limits after which a linked chunk goes (laadformaat/link.cfp,
// 10 October 2026): lookup "@meta:codeend" / "nstrings" / "ncafs" /
// "nexttid", and "codehash" (loading.h). Returns 1 and sets *v, or 0 if `what`
// is none of these.
static int metaInt(const char* what, long* v) {
    if (strcmp(what, "codeend") == 0) { *v = g_progEnd; return 1; }
    if (strcmp(what, "nstrings") == 0) { *v = g_numStrings; return 1; }
    if (strcmp(what, "ncafs") == 0) { *v = cafTab.count; return 1; }
    if (strcmp(what, "codehash") == 0) { *v = g_codeHash; return 1; }
    if (strcmp(what, "nexttid") == 0) {
        long m = 5;
        for (int t = 0; t < MAX_TYPES; t++) if (type_table[t].type_name && t + 1 > m) m = t + 1;
        *v = m;
        return 1;
    }
    return 0;
}

// lookup "<prefix><bytes>": a string that starts with `pre`.
static inline int isBytesLookup(Cell* arg, const char* pre, long n) {
    if (!isptr(arg)) return 0;
    PCell p = getp(arg);
    return p->admin.type == STR && p->admin.aux == 1 && p[1].n >= n && memcmp((char*)(p + 2), pre, n) == 0;
}

// The bytes after the prefix, into fixed memory (a GC moves the
// string; names and strings of the chunk keep pointing into it).
static unsigned char* bytesAfter(Cell* arg, long n, long* len) {
    PCell p = getp(arg);
    *len = p[1].n - n;
    unsigned char* buf = (unsigned char*)malloc(*len + 1);
    memcpy(buf, (char*)(p + 2) + n, *len);
    buf[*len] = 0;
    return buf;
}

__attribute__((noinline)) static long installBytes(CodeWord* program, void** dispatch_table, Cell* arg) {
    long n;
    unsigned char* buf = bytesAfter(arg, 9, &n);
    return installLinked(program, dispatch_table, buf, n);
}


// lookup "@meta:funcs" / "@meta:types" / "@meta:pool" (outside the dispatch loop:
// local vectors are not allowed in a computed-goto case).
// long long, not long: on wasm32 a long is 32 bits, and then a number
// of 2^29 or more (e.g. @meta:unpack:i4000000000) was truncated (23 October 2026).
__attribute__((noinline)) static long long lookupMeta(Cell* sp, const char* target_name) {
    long iv;
    if (metaInt(target_name + 6, &iv)) return SL(iv);
    // lookup "@meta:faddrs:<name>" (10 October 2026): the addresses of all
    // function items with that name, in the order of function_table (per
    // function two: strict, then lazy). laadformaat/link.cfp's lkInitial thus asks
    // only for the names of the prelude, instead of hashing all names.
    if (strncmp(target_name + 6, "faddrs:", 7) == 0) {
        std::vector<uint32_t> addrs;
        for (int k = 0; k < num_functions; k++)
            if (strcmp(function_table[k].name, target_name + 13) == 0) addrs.push_back((uint32_t)function_table[k].label_idx);
        return createPacked(sp, 4, addrs.size(), addrs.data());
    }
    // lookup "@meta:sprint:<k>" / "@meta:pack:<k>" (23 October 2026): CAF k
    // without evaluating it, readable or as text to read back
    // (vm/dynamics.h, docs/2026-10-23_waarden_bewaren_plan.md).
    if (strncmp(target_name + 6, "sprint:", 7) == 0 || strncmp(target_name + 6, "pack:", 5) == 0)
        return dynLookupCaf(sp, target_name + 6);
    // lookup "@meta:unpack:<text>" / "@meta:setcaf:<k>:<text>": read such a text
    // back (and put it in CAF k). The text is longer than target_name:
    // from the string itself, which lies below the 0 on sp (see the call).
    if (strncmp(target_name + 6, "unpack:", 7) == 0 || strncmp(target_name + 6, "setcaf:", 7) == 0)
        return dynUnpack(sp, sp - 1, target_name + 6);
    if (strncmp(target_name + 6, "hash:", 5) == 0) return dynHashString(sp - 1);
    if (strncmp(target_name + 6, "code:", 5) == 0) return dynCodeWords(sp, target_name + 11);
    if (strncmp(target_name + 6, "string:", 7) == 0) return dynStringLit(sp, target_name + 13);
    // lookup "@meta:type:<id or name>" (23 October 2026, forms for
    // sum types in the notebook): one type as a string "Name\tCon\tarity\t...",
    // or "" if it is not there. By name the newest version (a redefinition in
    // the REPL gets a higher type id, as with Lookup). Cheap, unlike
    // "@meta:types", which also walks all functions.
    if (strncmp(target_name + 6, "type:", 5) == 0) {
        const char* key = target_name + 11;
        int tid = -1;
        if (*key >= '0' && *key <= '9') {
            int k = atoi(key);
            if (k >= 0 && k < MAX_TYPES && type_table[k].type_name) tid = k;
        } else {
            for (int t = 0; t < MAX_TYPES; t++)
                if (type_table[t].type_name && strcmp(type_table[t].type_name, key) == 0) tid = t;
        }
        std::string s;
        if (tid >= 0) {
            TypeDescriptor& td = type_table[tid];
            s = td.type_name;
            for (int c = 0; c < td.num_constructors; c++)
                s += std::string("\t") + td.constructors[c].constr_name + "\t" + std::to_string(td.constructors[c].arity);
        }
        return createString(sp, s.c_str());
    }
    std::vector<uint32_t> mfuncs, mtypes;
    std::string mpool;
    buildMeta(mfuncs, mtypes, mpool);
    const char* what = target_name + 6;
    if (strcmp(what, "funcs") == 0) return createPacked(sp, 4, mfuncs.size(), mfuncs.data());
    if (strcmp(what, "types") == 0) return createPacked(sp, 4, mtypes.size(), mtypes.data());
    if (strcmp(what, "pool") == 0) return createPacked(sp, 1, mpool.size(), mpool.data());
    vmFault("lookup: unknown %s (expected @meta:funcs, @meta:types or @meta:pool)", target_name);
    fprintf(stderr, "lookup: unknown %s\n", target_name);
    exit(1);
}

static void extractCString(Cell* cell_ptr, char* out_buf, int max_len, CodeWord* prog) {
    out_buf[0] = '\0';
    if (!isptr(cell_ptr)) return;
    PCell p = getp(cell_ptr);
    if (p->admin.type == STR) {
        char* pf = (char*)(p + 2);
        strncpy(out_buf, pf, max_len - 1);
        out_buf[max_len - 1] = '\0';
    } else if (p->admin.type == CLOSURE || p->admin.type == CURRIED) {
        Cell fc;
        fc.n = SR((p + p->admin.size - 1)->n);
        long offset = fc.func.offset;
        if (prog && offset >= 0 && prog[offset] == ARRAY_CREATE_STATIC) {
            char* str_ptr = (char*)prog[offset + 2];
            if (str_ptr) {
                strncpy(out_buf, str_ptr, max_len - 1);
                out_buf[max_len - 1] = '\0';
            }
        }
    } else if (p->admin.type == CONSTR && p->admin.aux == 1) {
        int idx = 0;
        Cell cur = *cell_ptr;
        while (isptr(&cur) && idx < max_len - 1) {
            PCell cp = getp(&cur);
            if (cp->admin.type == CONSTR && cp->admin.aux == 1) {
                Cell head = *(cp + 2);
                Cell tail = *(cp + 1);
                long char_code = SR(head.n);
                out_buf[idx++] = (char)char_code;
                cur = tail;
            } else {
                break;
            }
        }
        out_buf[idx] = '\0';
    }
}
