// The .jvb writer (the format is described with the reader, at the bottom of
// parser.cpp). Works on what Parser::readProgramLabels has just read from the
// text; the converter jmvm2jvb uses it.
#include <cstdint>
#include <vector>
#include <string>
#include <map>
#include <cstring>
#include <stdio.h>
#include "../vm/simtypes.h"
#include "../vm/parser.h"

typedef std::vector<uint8_t> Bytes;

static void put32(Bytes& b, uint32_t v) { for (int k = 0; k < 4; k++) b.push_back((v >> (8 * k)) & 255); }
static void put64(Bytes& b, uint64_t v) { for (int k = 0; k < 8; k++) b.push_back((v >> (8 * k)) & 255); }

struct Pool {
    Bytes bytes;
    std::map<std::string, uint32_t> at;
    uint32_t add(const std::string& s) {
        auto it = at.find(s);
        if (it != at.end()) return it->second;
        uint32_t off = bytes.size();
        bytes.insert(bytes.end(), s.begin(), s.end());
        bytes.push_back(0);
        at[s] = off;
        return off;
    }
};

int jvbWrite(Parser& p, const char* path, uint64_t srcHash, uint64_t srcSize) {
    int n = p.progsize;
    CodeWord* prog = p.program;
    // Word width: 4 if every word fits in an int32, otherwise 8.
    uint32_t ws = 4;
    for (int i = 0; i < n; i++) if (prog[i] != (int32_t)prog[i]) ws = 8;
    // A float literal's place gets 0; its text is in FLTS.
    std::vector<char> isFloat(n, 0);
    for (auto& fl : p.floatLits) if (fl.first >= 0 && fl.first < n) isFloat[fl.first] = 1;
    Bytes code;
    for (int i = 0; i < n; i++) {
        long w = isFloat[i] ? 0 : prog[i];
        if (ws == 4) put32(code, (uint32_t)w); else put64(code, (uint64_t)w);
    }
    Bytes flts, fblob;
    put32(flts, p.floatLits.size());
    for (auto& fl : p.floatLits) {
        put32(flts, fl.first);
        put32(flts, fblob.size());
        fblob.insert(fblob.end(), fl.second.begin(), fl.second.end());
        fblob.push_back(0);
    }
    flts.insert(flts.end(), fblob.begin(), fblob.end());

    Bytes strs, blob;
    put32(strs, p.no_strings);
    for (int k = 0; k < p.no_strings; k++) {
        put32(strs, blob.size());
        blob.insert(blob.end(), p.strings[k], p.strings[k] + strlen(p.strings[k]) + 1);
    }
    strs.insert(strs.end(), blob.begin(), blob.end());

    Pool pool;
    // The lazy variant: a label named `<name>_lazy` at the same address.
    std::map<int, std::vector<int>> labelsAt;
    for (size_t k = 0; k < p.labels.size(); k++) labelsAt[p.labels[k]].push_back(k);
    Bytes funcs;
    put32(funcs, num_functions);
    for (int k = 0; k < num_functions; k++) {
        FunctionDescriptor& f = function_table[k];
        uint32_t lazy = 0;
        std::string lz = std::string(f.name) + "_lazy";
        for (int l : labelsAt[f.label_idx]) if (lz == p.functions[l]) lazy = 1;
        put32(funcs, (uint32_t)f.label_idx);
        put32(funcs, pool.add(f.name));
        put32(funcs, f.arity);
        put32(funcs, pool.add(f.strictness));
        put32(funcs, lazy);
    }

    Bytes types;
    int nt = 0;
    for (int t = 0; t < MAX_TYPES; t++) if (type_table[t].type_name) nt++;
    put32(types, num_types);
    put32(types, nt);
    for (int t = 0; t < MAX_TYPES; t++) {
        TypeDescriptor& td = type_table[t];
        if (!td.type_name) continue;
        put32(types, td.type_id);
        put32(types, pool.add(td.type_name));
        put32(types, td.num_constructors);
        for (int c = 0; c < td.num_constructors; c++) {
            put32(types, pool.add(td.constructors[c].constr_name));
            put32(types, td.constructors[c].arity);
        }
    }

    Bytes labels;
    put32(labels, p.labels.size());
    for (size_t k = 0; k < p.labels.size(); k++) {
        put32(labels, (uint32_t)p.labels[k]);
        put32(labels, pool.add(p.functions[k]));
    }

    Bytes src;
    put64(src, srcHash);
    put64(src, srcSize);

    // Order: the six fixed sections, then FLTS (only with float literals),
    // then SRC (only with a hash and length; not with jmvm2jvb --nosrc).
    struct Sec { uint32_t id; Bytes* b; };
    std::vector<Sec> secs = {
        {JVB_CODE, &code}, {JVB_STRS, &strs}, {JVB_POOL, &pool.bytes},
        {JVB_FUNCS, &funcs}, {JVB_TYPES, &types}, {JVB_LABELS, &labels}};
    if (!p.floatLits.empty()) secs.push_back({JVB_FLTS, &flts});
    if (srcHash != 0 || srcSize != 0) secs.push_back({JVB_SRC, &src});
    const uint32_t ns = secs.size();
    Bytes out;
    out.insert(out.end(), {'J', 'V', 'B', '0'});
    put32(out, p.floatLits.empty() ? 0 : 1);   // version 1 only with FLTS (parser.h)
    put32(out, ws);
    put32(out, ns);
    uint32_t off = 16 + 12 * ns;
    for (uint32_t s = 0; s < ns; s++) {
        off = (off + 7) & ~7u;
        put32(out, secs[s].id);
        put32(out, off);
        put32(out, secs[s].b->size());
        off += secs[s].b->size();
    }
    for (uint32_t s = 0; s < ns; s++) {
        while (out.size() % 8) out.push_back(0);
        out.insert(out.end(), secs[s].b->begin(), secs[s].b->end());
    }
    FILE* f = fopen(path, "wb");
    if (!f) { perror(path); return 1; }
    size_t w = fwrite(out.data(), 1, out.size(), f);
    fclose(f);
    return w == out.size() ? 0 : 1;
}
