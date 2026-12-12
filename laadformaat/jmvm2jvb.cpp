// jmvm2jvb: converts a .jmvm to .jvb (the format: at the bottom of parser.cpp).
//
//   jmvm2jvb prog.jmvm [out.jvb]     writes out.jvb (default: prog.jvb)
//   jmvm2jvb --nosrc ...             without a SRC section (no hash of the text;
//                                     for a .jvb without a .jmvm next to it, and to
//                                     compare two .jvb's on content)
//   jmvm2jvb --extern ...            allow open labels (a chunk of the
//                                     REPL, the way loadcode reads it)
//   jmvm2jvb --check prog.jmvm       converts to a temporary file, reads
//                                     that back with jvbRead and compares everything
//                                     the VM uses with what
//                                     readProgramLabels gets from the text;
//                                     prints OK or the first difference, plus
//                                     the size and the read time of both
//
// The .jvb gets a SRC section with the hash and length of the .jmvm; the loader
// uses a .jvb next to a .jmvm only if it still matches.
//
// The conversion uses the existing loader (parser.cpp), so the content is by
// definition what the VM gets from the text too.
#include <cstdint>
#include <vector>
#include <string>
#include <chrono>
#include <cstring>
#include <stdio.h>
#include <stdlib.h>
#include <unistd.h>
#include <sys/stat.h>
#include "../vm/simtypes.h"
#include "../vm/parser.h"

extern int parser_quiet;

// Everything the VM uses after loading, as a comparable value.
struct Snapshot {
    std::vector<long> program;
    std::vector<std::string> strings;
    std::vector<int> labels, isfunction, global;
    std::vector<std::string> functions;
    std::vector<std::string> funcs;   // per entry: label|name|arity|strictness
    int num_types;
    std::vector<std::string> types;   // per occupied slot: id|name|constr:arity...
};

static Snapshot take(Parser& p) {
    Snapshot s;
    s.program.assign(p.program, p.program + p.progsize);
    for (int k = 0; k < p.no_strings; k++) s.strings.push_back(p.strings[k]);
    for (size_t k = 0; k < p.labels.size(); k++) {
        s.labels.push_back(p.labels[k]);
        s.functions.push_back(p.functions[k]);
        s.isfunction.push_back(p.isfunction[k]);
    }
    s.global = global_labels;
    for (int k = 0; k < num_functions; k++) {
        FunctionDescriptor& f = function_table[k];
        s.funcs.push_back(std::to_string(f.label_idx) + "|" + f.name + "|" + std::to_string(f.arity) + "|" + f.strictness);
    }
    s.num_types = num_types;
    for (int t = 0; t < MAX_TYPES; t++) {
        TypeDescriptor& td = type_table[t];
        if (!td.type_name) continue;
        std::string d = std::to_string(t) + "|" + std::to_string(td.type_id) + "|" + td.type_name;
        for (int c = 0; c < td.num_constructors; c++)
            d += "|" + std::to_string(td.constructors[c].constr_id) + ":" + td.constructors[c].constr_name + ":" + std::to_string(td.constructors[c].arity);
        s.types.push_back(d);
    }
    return s;
}

// Returns a description of the first difference, or "" if everything is equal.
static std::string diff(const Snapshot& a, const Snapshot& b) {
    if (a.program.size() != b.program.size()) return "progsize " + std::to_string(a.program.size()) + " vs " + std::to_string(b.program.size());
    for (size_t i = 0; i < a.program.size(); i++)
        if (a.program[i] != b.program[i]) return "word " + std::to_string(i) + ": " + std::to_string(a.program[i]) + " vs " + std::to_string(b.program[i]);
    if (a.strings != b.strings) return "strings";
    if (a.labels != b.labels) return "labels";
    if (a.functions != b.functions) return "label names";
    if (a.isfunction != b.isfunction) return "isfunction";
    if (a.global != b.global) return "global_labels";
    if (a.funcs.size() != b.funcs.size()) return "number of function items";
    for (size_t i = 0; i < a.funcs.size(); i++) if (a.funcs[i] != b.funcs[i]) return "function item " + std::to_string(i) + ": " + a.funcs[i] + " vs " + b.funcs[i];
    if (a.num_types != b.num_types) return "num_types";
    if (a.types != b.types) return "types";
    return "";
}

static double now() { return std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now().time_since_epoch()).count(); }

int main(int argc, char** argv) {
    parser_quiet = 1;
    int nosrc = argc > 1 && strcmp(argv[1], "--nosrc") == 0;
    argv += nosrc; argc -= nosrc;
    int ext = argc > 1 && strcmp(argv[1], "--extern") == 0;
    argv += ext; argc -= ext;
    int check = argc > 1 && strcmp(argv[1], "--check") == 0;
    if (argc < 2 + check) { fprintf(stderr, "usage: jmvm2jvb [--check] prog.jmvm [out.jvb]\n"); return 2; }
    const char* in = argv[1 + check];
    std::string out;
    if (argc > 2 + check) out = argv[2 + check];
    else if (check) out = std::string("/tmp/jmvm2jvb_") + std::to_string(getpid()) + ".jvb";
    else { out = in; if (out.size() > 5 && out.compare(out.size() - 5, 5, ".jmvm") == 0) out.resize(out.size() - 5); out += ".jvb"; }

    // Always read the text, even if there is a .jvb next to it already
    // (readProgramText: the text reader, parser_text.cpp).
    long srcSize = 0;
    uint64_t srcHash = 0;
    {
        FILE* f = fopen(in, "rb");
        if (!f) { fprintf(stderr, "jmvm2jvb: cannot read %s\n", in); return 1; }
        std::vector<unsigned char> b;
        unsigned char chunk[65536];
        size_t r;
        while ((r = fread(chunk, 1, sizeof chunk, f)) > 0) b.insert(b.end(), chunk, chunk + r);
        fclose(f);
        srcSize = b.size();
        srcHash = jvbHash(b.data(), b.size());
    }
    Parser p;
    p.allowExternal = ext;
    double t0 = now();
    p.readProgramText(in);
    double tText = now() - t0;
    if (nosrc) srcHash = srcSize = 0;
    if (jvbWrite(p, out.c_str(), srcHash, srcSize) != 0) { fprintf(stderr, "jmvm2jvb: writing failed: %s\n", out.c_str()); return 1; }
    if (!check) return 0;

    Snapshot a = take(p);
    Parser q;
    t0 = now();
    q.program = NULL;
    q.readProgramLabels(out.c_str());
    double tJvb = now() - t0;
    Snapshot b = take(q);
    struct stat st1, st2;
    stat(in, &st1);
    stat(out.c_str(), &st2);
    std::string d = diff(a, b);
    unlink(out.c_str());
    printf("%s %s text %lld B %.2f ms, jvb %lld B %.3f ms\n", d.empty() ? "OK" : "DIFFERENT", in,
           (long long)st1.st_size, tText, (long long)st2.st_size, tJvb);
    if (!d.empty()) { printf("  first difference: %s\n", d.c_str()); return 1; }
    return 0;
}
