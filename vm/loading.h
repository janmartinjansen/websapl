// Part of vm.cpp: installLinked: putting a linked chunk after the running program.
// Not a separate header: vm.cpp includes the parts in a fixed order (one
// translation unit), see vm.cpp and docs/2026-10-11_vm_uit_leesbare_bronnen_plan.md.

long g_progEnd = 0;          // index of the LAST sentinel in the running program
long g_progCap = 0;          // capacity of that array
int g_numStrings = 0;        // number of string literals in `strings`

// A fingerprint of the main program (the code before makeCode, and the
// strings), for lookup "@meta:codehash" (23 October 2026, phase F of the
// notebook: a saved value belongs to exactly this REPL and compiler).
// FNV-1a over the words as 32-bit numbers (as in a .jvb), so the same
// on native and wasm32. Set by the entry points (main_run.cpp, rs_entry.h).
long g_codeHash = 0;

static long codeHashOf(const CodeWord* prog, long n, const char** strs, int nstr) {
    uint32_t h = 2166136261u;
    auto mix = [&](uint32_t b) { h ^= b; h *= 16777619u; };
    for (long i = 0; i < n; i++) {
        uint32_t w = (uint32_t)prog[i];
        for (int k = 0; k < 4; k++) mix((w >> (8 * k)) & 0xff);
    }
    for (int s = 0; s < nstr; s++)
        for (const char* c = strs[s] ? strs[s] : ""; ; c++) { mix((unsigned char)*c); if (!*c) break; }
    return (long)(h & 0x7fffffff);
}

// JMVM_LOAD_DUMP=<path>: write per loaded chunk what is added to the program
// (words before makeCode, new strings, functions and types). Was
// there for the shadow comparison with the old loader in C (removed on
// 11 October 2026, docs/2026-10-10_samenvoegen_in_sapl_plan.md); stays as
// a diagnostic for linking in Sapl (@install).
static void dumpLoad(CodeWord* program, long base, long end, long entry, int str0, int fn0, const std::vector<int>& newTids) {
    const char* path = getenv("JMVM_LOAD_DUMP");
    if (!path) return;
    FILE* f = fopen(path, "a");
    if (!f) return;
    fprintf(f, "load base=%ld end=%ld entry=%ld\nw", base, end, entry);
    for (long i = base; i < end; i++) fprintf(f, " %lld", (long long)program[i]);
    fprintf(f, "\n");
    for (int k = str0; k < g_numStrings; k++) fprintf(f, "s %s\n", strings[k]);
    for (int k = fn0; k < num_functions; k++) fprintf(f, "f %d %s %d %s\n", function_table[k].label_idx, function_table[k].name, function_table[k].arity, function_table[k].strictness);
    for (int t : newTids) {
        fprintf(f, "t %d %s", t, type_table[t].type_name);
        for (int c = 0; c < type_table[t].num_constructors; c++) fprintf(f, " %s/%d", type_table[t].constructors[c].constr_name, type_table[t].constructors[c].arity);
        fprintf(f, "\n");
    }
    fprintf(f, "num_types %d\n", num_types);
    fclose(f);
}

// lookup "@install:<bytes>" (10 October 2026, docs/2026-10-10_samenvoegen_in_
// sapl_plan.md): a chunk that laadformaat/link.cfp has already linked (absolute
// addresses, final type ids and CAF slots, the entry in it; section 9
// LINK: base, entry, number of strings before it). No policy here any more: only
// check, copy, add strings/functions/types to the tables
// (for showing values and for diagnostics) and makeCode. A fault is
// catchable, and nothing has changed then.
long installLinked(CodeWord* program, void** dispatch_table, unsigned char* buf, long size) {
    auto u32 = [&](long at) { uint32_t v; memcpy(&v, buf + at, 4); return (long)v; };
    auto fault = [&](const char* m) -> long {
        vmFault("install: %s", m);
        fprintf(stderr, "install: %s\n", m);
        exit(1);
    };
    if (size < 16 || memcmp(buf, "JVB0", 4) != 0) return fault("not a .jvb");
    long ns = u32(12), link = -1;
    if (16 + 12 * ns > size) return fault("section table outside the chunk");
    for (long k = 0; k < ns; k++)
        if (u32(16 + 12 * k) == 9 && u32(24 + 12 * k) >= 12 && u32(20 + 12 * k) + 12 <= size) link = u32(20 + 12 * k);
    if (link < 0) return fault("no LINK section (not a linked chunk)");
    long base = u32(link), entry = u32(link + 4), nstr0 = u32(link + 8);
    if (base != g_progEnd) return fault("the chunk does not belong after the current code (a stale session?)");
    if (nstr0 != g_numStrings) return fault("the number of strings does not match (a stale session?)");

    std::vector<FunctionDescriptor> hostFuncs(function_table, function_table + num_functions);
    std::vector<TypeDescriptor> hostTypes(type_table, type_table + MAX_TYPES);
    int hostNumTypes = num_types;
    const char* err = NULL;
    CodeWord* tp = parser.readProgramBytes(buf, size, &err);
    if (!tp) return fault(err);
    std::vector<FunctionDescriptor> chunkFuncs(function_table, function_table + num_functions);
    std::vector<TypeDescriptor> chunkTypes(type_table, type_table + MAX_TYPES);
    num_functions = 0;
    ensureFunctionTable((int)(hostFuncs.size() + chunkFuncs.size()));
    for (auto& f : hostFuncs) function_table[num_functions++] = f;
    for (int t = 0; t < MAX_TYPES; t++) type_table[t] = hostTypes[t];
    num_types = hostNumTypes;
    auto failT = [&](const char* m) -> long { delete[] tp; return fault(m); };

    long n = parser.progsize - 1;
    if (base + n + 1 >= g_progCap) return failT("code-array vol");
    if (entry < base || entry >= base + n) return failT("entry outside the chunk");
    for (long i = 0; i < n; i += jmvmInstrLen(tp, i)) {
        long w = -1;
        if (tp[i] == CALL) w = tp[i + 1];
        else if (tp[i] == PUSHFUNCNR || tp[i] == TAILCALL) w = tp[i + 2];
        else continue;
        if (w < 0 || w >= base + n) return failT("a jump target outside the code (not linked?)");
    }
    std::vector<int> newTids;
    for (int t = 0; t < MAX_TYPES; t++) {
        if (!chunkTypes[t].type_name) continue;
        if (type_table[t].type_name && strcmp(type_table[t].type_name, chunkTypes[t].type_name) != 0)
            return failT("type id already taken by another type (a stale session?)");
        if (!type_table[t].type_name) newTids.push_back(t);
    }

    int str0 = g_numStrings, fn0 = num_functions;
    for (long i = 0; i < n; i++) program[base + i] = tp[i];
    const char** ns2 = new const char*[g_numStrings + parser.no_strings + 1];
    for (int k = 0; k < g_numStrings; k++) ns2[k] = strings[k];
    for (int k = 0; k < parser.no_strings; k++) ns2[g_numStrings + k] = parser.strings[k];
    // The old table and the chunk's table have been copied: free them (18 October
    // 2026; until then two tables were left behind per loaded chunk). Both
    // were made with new[] (readProgramBytes, or the text reader for the
    // main program); the strings themselves are elsewhere and stay.
    delete[] strings;
    delete[] parser.strings;
    parser.strings = NULL;
    strings = ns2;
    g_numStrings += parser.no_strings;
    for (auto& f : chunkFuncs) function_table[num_functions++] = f;
    for (int t : newTids) { type_table[t] = chunkTypes[t]; type_table[t].type_id = t; num_types++; }
    delete[] tp;
    g_progEnd = base + n;
    program[g_progEnd] = LAST;
    dumpLoad(program, base, g_progEnd, entry, str0, fn0, newTids);
    makeCode(program, dispatch_table, base);
    return entry;
}
