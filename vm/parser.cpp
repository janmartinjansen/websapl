#include <cstdint>   // uint32_t; on macOS it comes in transitively, on Linux (g++) not
#include "simtypes.h"
#include "parser.h"
#include <stdio.h>
#include <string.h>
#include <stdlib.h>
#include <errno.h>
#include <string>

TypeDescriptor type_table[MAX_TYPES];
int num_types = 0;

const char* getTypeNameById(unsigned short type_id) {
    if (type_id > 0 && type_id < MAX_TYPES && type_table[type_id].type_name) {
        return type_table[type_id].type_name;
    }
    return "UnknownType";
}

const char* getConstrNameById(unsigned short type_id, unsigned short constr_aux) {
    if (type_id > 0 && type_id < MAX_TYPES && type_table[type_id].type_name) {
        TypeDescriptor& td = type_table[type_id];
        if (constr_aux < td.num_constructors && td.constructors[constr_aux].constr_name) {
            return td.constructors[constr_aux].constr_name;
        }
    }
    static char buf[32];
    snprintf(buf, sizeof(buf), "Constr_%d", constr_aux);
    return buf;
}

FunctionDescriptor* function_table = NULL;
static int function_table_cap = 0;
void ensureFunctionTable(int n) {
    if (n <= function_table_cap) return;
    int cap = function_table_cap ? function_table_cap : 256;
    while (cap < n) cap *= 2;
    FunctionDescriptor* t = new FunctionDescriptor[cap];
    for (int i = 0; i < function_table_cap; i++) t[i] = function_table[i];
    delete[] function_table;
    function_table = t;
    function_table_cap = cap;
}
int num_functions = 0;
std::vector<int> global_labels;
// 1: readfile/readProgramLabels report nothing (the REPL image in wasm, where
// those messages would otherwise end up in the notebook output).
int parser_quiet = 0;

// Like getFunctionByLabelIdx below, compare exactly only. Until 18
// October 2026 this still had `global_labels[lbl] == offset`, which was removed from
// getFunctionByLabelIdx on 27 September: it read an address as a
// label number and so gave the name of another function (funcName f2 gave
// "strls" in a program with 1500 functions).
const char* getFuncNameByLabelIdx(int offset) {
    static char buf[1024];
    for (int i = 0; i < num_functions; i++) {
        if (function_table[i].label_idx == offset) {
            strncpy(buf, function_table[i].name, sizeof(buf) - 1);
            buf[sizeof(buf) - 1] = '\0';
            char* p = strstr(buf, "_lazy");
            if (p) *p = '\0';
            return buf;
        }
    }
    snprintf(buf, sizeof(buf), "func_%d", offset);
    return buf;
}

// function_table[i].label_idx has already been converted by the loader to an
// instruction address (see vm.cpp's `case Lookup`), so compare exactly only.
// Until 27 September 2026 this also had `global_labels[lbl] == offset`: that
// reads an address as a label number, and could thus by accident yield ANOTHER, earlier
// function (funcArity (lookup "add") gave 3 in repl/test_expr_dyn.cfp
// as soon as the program layout shifted).
FunctionDescriptor* getFunctionByLabelIdx(int offset) {
    for (int i = 0; i < num_functions; i++) {
        if (function_table[i].label_idx == offset) return &function_table[i];
    }
    return NULL;
}


const char* instructionnames[]
   = {"push" ,"add", "sub", "mult", "div", "mod", "ifltlv", "ifeq", "ifneq", "iflt", "ifle", "ifcmp",
      "call"  ,  "return" , "return_const", "inc", "dec", "dup",
      "print",  "load", "store","loadadd", "swap",
      "updsp", "stop",  "create",  "pushfunc", 
      "jmpt_lv","load_force","update","load_eval", "eval", //"apply",   // superinstructions (vm/instr/super.c)
      "box",
	  "ccreate","debug","jmp","tailcall","jmpt",
	  "array_create_static","array_create_dynamic","array_get","array_set","array_size",
	  "ccreate_return","load_tailcall","eval_local","fdiv","floatop","load2","pushc",
 	  "jmpvalue","gettype","new","jmptypeof","jmptable","getmeta","setmeta","apply","setjmp","gojmp","popjmp","syscall","gettypeid","getconstrname","getfield","makeconstr","getfuncname","getfuncarity","getfuncremaining","applydynamic","lookup","eop","ccreatet"};
extern const int num_instructionnames = sizeof(instructionnames) / sizeof(instructionnames[0]);
    
   Parser::Parser() {
      debug = 0;
    }
    
    char* Parser::getNameForLabel(int k) {
            if (functions.empty()) return 0;
            char* curfunc = functions[0]; //printf("p\n");
            for(int i=0;i<(int)labels.size();i++) {
                if (labels[i] == k && (functions[i][0] != 'l' || functions[i][1] != 'b'))       
                   return functions[i];
                else if (labels[i] == -1 ) return curfunc;
                else if (labels[i] > k )   return curfunc;
                if (isfunction[i]) curfunc = functions[i];
            }
            printf("no func found for %d\n\n",k);return 0;
    }
    
    int Parser::getNumForLabel(int k) {
            int curfunc = 0;
            for(int i=0;i<(int)labels.size();i++) {
                if (labels[i] == k && (functions[i][0] != 'l' || functions[i][1] != 'b'))       
                   return i;
                else if (labels[i] == -1 ) return curfunc;
                else if (labels[i] > k )   return curfunc;
                if (isfunction[i]) curfunc = i;
            }
            printf("no func found for %d\n\n",k);return 0;
    }
    
  static CodeWord* jvbReadAuto(Parser& p, const char* filename);

  CodeWord* Parser::readProgramLabels(const char* filename) {
    // The binary format (at the bottom of this file): x.jvb directly, or an
    // x.jvb next to x.jmvm that belongs to exactly this text.
    if (CodeWord* prog = jvbReadAuto(*this, filename)) return prog;
    return readProgramText(filename);
  }


// ---------------------------------------------------------------------------
// The .jvb reader (9 October 2026, laadformaat/ANALYSE.md §10).
//
// One file, little-endian: a header ("JVB0", version, word width 4 or 8,
// number of sections), a section table (per section id, offset, length; each
// section at a multiple of 8) and the sections:
//   CODE    the words as program[] holds them after genCode, with LAST at the end
//   STRS    n, n offsets into the blob, the blob (each string with a \0)
//   POOL    names and strictness texts, each with a \0; referred to by an offset
//   FUNCS   n, then per item: address, name, arity, strictness, flags (bit 0: lazy)
//   TYPES   num_types, number of types, per type: id, name, number of constructors,
//           per constructor: name, arity
//   LABELS  n, per label (in the order of the header line): address (-1: none), name
//   SRC     (optional) hash and length of the .jmvm text this file was
//           made from (two u64)
//   FLTS    (optional) the float literals: n, n x {word position, offset into the
//           blob}, the blob (the text from the source, with \0). In CODE there is
//           0 there; the reader puts (float)atof(text) in, like the text loader.
//           This way a producer without floats (gen1, in Sapl) can write .jvb too.
// There is nothing to tokenize or resolve. jvbLoad runs twice: first
// only checking (apply = 0), and only if everything is right filling the
// VM's tables (apply = 1), so that a broken file leaves nothing half done.
// ---------------------------------------------------------------------------

// A simple 64-bit hash (FNV-1a per 8 bytes): ~1 ms for 6 MB.
uint64_t jvbHash(const unsigned char* data, size_t n) {
    uint64_t h = 1469598103934665603ULL;
    size_t i = 0;
    for (; i + 8 <= n; i += 8) {
        uint64_t w;
        memcpy(&w, data + i, 8);
        h = (h ^ w) * 1099511628211ULL;
        h ^= h >> 29;
    }
    for (; i < n; i++) h = (h ^ data[i]) * 1099511628211ULL;
    return h ^ n;
}

int jvbIsJvb(const char* path) {
    size_t n = strlen(path);
    return n > 4 && strcmp(path + n - 4, ".jvb") == 0;
}

static unsigned char* jvbSlurp(const char* path, long* size) {
    FILE* f = fopen(path, "rb");
    if (!f) return NULL;
    fseek(f, 0, SEEK_END);
    *size = ftell(f);
    fseek(f, 0, SEEK_SET);
    unsigned char* buf = (unsigned char*)malloc(*size + 1);
    if (!buf || fread(buf, 1, *size, f) != (size_t)*size) { fclose(f); free(buf); return NULL; }
    fclose(f);
    return buf;
}

// Checks (apply = 0) or fills (apply = 1). Returns NULL if everything is right,
// otherwise a message. `src` gets the SRC section (hash, length), or {0, 0}.
static const char* jvbLoad(Parser& p, unsigned char* buf, long size, int apply, uint64_t src[2]) {
    auto u32 = [&](long at) { uint32_t v; memcpy(&v, buf + at, 4); return v; };
    if (size < 16 || memcmp(buf, "JVB0", 4) != 0) return "not a .jvb file";
    if (u32(4) > JVB_VERSION) return "unknown version (a newer .jvb than this loader knows)";
    uint32_t ws = u32(8), ns = u32(12);
    if (ws != 4 && ws != 8) return "unknown word width";
    if (ws > sizeof(CodeWord)) return "8-byte words do not fit in a CodeWord here (wasm32)";
    if (16 + 12L * ns > size) return "section table outside the file";
    unsigned char* sec[16] = {0};
    uint32_t len[16] = {0};
    for (uint32_t s = 0; s < ns; s++) {
        uint32_t id = u32(16 + 12 * s), off = u32(20 + 12 * s), l = u32(24 + 12 * s);
        if ((long)off + l > size || off % 8) return "section outside the file";
        if (id < 16) { sec[id] = buf + off; len[id] = l; }
    }
    for (int id = JVB_CODE; id <= JVB_LABELS; id++) if (!sec[id]) return "section missing";
    src[0] = src[1] = 0;
    if (sec[JVB_SRC]) {
        if (len[JVB_SRC] < 16) return "SRC section too short";
        memcpy(&src[0], sec[JVB_SRC], 8);
        memcpy(&src[1], sec[JVB_SRC] + 8, 8);
    }
    const char* err = NULL;
    // A number from section `id` at index `i` (in u32s); outside the section: 0 and an error.
    auto at = [&](int id, uint64_t i) -> uint32_t {
        if (4 * i + 4 > len[id]) { err = "section too short"; return 0; }
        uint32_t v; memcpy(&v, sec[id] + 4 * i, 4); return v;
    };
    unsigned char* pool = sec[JVB_POOL];
    if (len[JVB_POOL] > 0 && pool[len[JVB_POOL] - 1] != 0) return "pool not terminated";
    static char empty[1] = "";
    auto name = [&](uint32_t o) -> char* {
        if (o >= len[JVB_POOL]) { err = "name outside the pool"; return empty; }
        return (char*)pool + o;
    };

    long n = len[JVB_CODE] / ws;
    if (n < 1 || (uint64_t)n * ws != len[JVB_CODE]) return "code section does not hold whole words";
    auto word = [&](long i) -> CodeWord {
        if (ws == 4) { int32_t w; memcpy(&w, sec[JVB_CODE] + 4 * i, 4); return w; }
        int64_t w; memcpy(&w, sec[JVB_CODE] + 8 * i, 8); return (CodeWord)w;
    };
    if (word(n - 1) != LAST) return "code does not end with LAST";

    uint32_t nflt = 0;
    uint64_t fblob = 0;
    if ((u32(4) >= 1) != (sec[JVB_FLTS] != NULL)) return "version and FLTS section go together (version 1 only with FLTS)";
    if (sec[JVB_FLTS]) {
        nflt = at(JVB_FLTS, 0);
        fblob = 4 + 8ULL * nflt;
        if (err || fblob > len[JVB_FLTS] || (nflt && sec[JVB_FLTS][len[JVB_FLTS] - 1] != 0)) return "float section is wrong";
        for (uint32_t k = 0; k < nflt; k++) {
            uint32_t pos = at(JVB_FLTS, 1 + 2ULL * k);
            if (pos < 2 || pos >= (uint64_t)n || word(pos - 2) != FLOATOP || word(pos - 1) != PushF) return "float literal not at a floatop PushF";
            if (fblob + at(JVB_FLTS, 2 + 2ULL * k) >= len[JVB_FLTS]) return "float text outside the section";
        }
    }

    uint32_t nstr = at(JVB_STRS, 0);
    uint64_t blob = 4 + 4ULL * nstr;
    if (err || blob > len[JVB_STRS] || (nstr && sec[JVB_STRS][len[JVB_STRS] - 1] != 0)) return "string section is wrong";
    for (uint32_t k = 0; k < nstr; k++) if (blob + at(JVB_STRS, 1 + k) >= len[JVB_STRS]) return "string outside the section";

    uint32_t nl = at(JVB_LABELS, 0);
    for (uint32_t k = 0; k < nl; k++) name(at(JVB_LABELS, 2 + 2ULL * k));
    uint32_t nf = at(JVB_FUNCS, 0);
    for (uint32_t k = 0; k < nf; k++) { name(at(JVB_FUNCS, 2 + 5ULL * k)); name(at(JVB_FUNCS, 4 + 5ULL * k)); }
    uint32_t ntypes = at(JVB_TYPES, 1);
    {
        uint64_t i = 2;
        for (uint32_t k = 0; k < ntypes && !err; k++) {
            if (at(JVB_TYPES, i++) >= MAX_TYPES) return "type id outside MAX_TYPES";
            name(at(JVB_TYPES, i++));
            uint32_t nc = at(JVB_TYPES, i++);
            if (nc > len[JVB_TYPES]) return "te veel constructors";
            for (uint32_t c = 0; c < nc; c++) { name(at(JVB_TYPES, i++)); at(JVB_TYPES, i++); }
        }
    }
    if (err) return err;
    if (!apply) return NULL;

    // -- fill: the same state as readProgramLabels from the text --------
    CodeWord* prog = new CodeWord[n];
    for (long i = 0; i < n; i++) prog[i] = word(i);
    p.floatLits.clear();
    for (uint32_t k = 0; k < nflt; k++) {
        uint32_t pos = at(JVB_FLTS, 1 + 2ULL * k);
        const char* text = (const char*)sec[JVB_FLTS] + fblob + at(JVB_FLTS, 2 + 2ULL * k);
        union { float f; uint32_t u; } conv;
        conv.f = atof(text);
        prog[pos] = conv.u;
        p.floatLits.push_back(std::make_pair((int)pos, std::string(text)));
    }
    p.program = prog;
    p.progsize = n;
    p.no_strings = nstr;
    p.strings = new const char*[nstr ? nstr : 1];
    for (uint32_t k = 0; k < nstr; k++) p.strings[k] = (const char*)sec[JVB_STRS] + blob + at(JVB_STRS, 1 + k);
    p.labels.assign(nl, -1);
    p.functions.assign(nl, nullptr);
    p.isfunction.assign(nl, 0);
    for (uint32_t k = 0; k < nl; k++) {
        p.labels[k] = (int32_t)at(JVB_LABELS, 1 + 2ULL * k);
        p.functions[k] = name(at(JVB_LABELS, 2 + 2ULL * k));
        p.isfunction[k] = (p.functions[k][0] != 'l' || p.functions[k][1] != 'b') ? 1 : 0;
    }
    global_labels = p.labels;
    num_functions = 0;
    ensureFunctionTable(nf);
    for (uint32_t k = 0; k < nf; k++) {
        FunctionDescriptor& fd = function_table[k];
        fd.label_idx = (int32_t)at(JVB_FUNCS, 1 + 5ULL * k);
        fd.name = strdup(name(at(JVB_FUNCS, 2 + 5ULL * k)));
        fd.arity = at(JVB_FUNCS, 3 + 5ULL * k);
        fd.strictness = strdup(name(at(JVB_FUNCS, 4 + 5ULL * k)));
    }
    num_functions = nf;
    for (int t = 0; t < MAX_TYPES; t++) type_table[t].type_name = NULL;
    num_types = at(JVB_TYPES, 0);
    uint64_t i = 2;
    for (uint32_t k = 0; k < ntypes; k++) {
        uint32_t tid = at(JVB_TYPES, i++);
        TypeDescriptor& td = type_table[tid];
        td.type_id = tid;
        td.type_name = name(at(JVB_TYPES, i++));
        td.num_constructors = at(JVB_TYPES, i++);
        td.constructors = new ConstrDescriptor[td.num_constructors];
        for (int c = 0; c < td.num_constructors; c++) {
            td.constructors[c].constr_id = c;
            td.constructors[c].constr_name = name(at(JVB_TYPES, i++));
            td.constructors[c].arity = at(JVB_TYPES, i++);
        }
    }
    return NULL;
}

CodeWord* Parser::readProgramBytes(unsigned char* buf, long size, const char** err) {
    uint64_t src[2];
    *err = jvbLoad(*this, buf, size, 0, src);
    if (*err) return NULL;
    jvbLoad(*this, buf, size, 1, src);
    return program;
}

// The .jmvm next to a .jvb (or the other way round): the same name, another extension.
static std::string jvbSibling(const char* path, const char* fromExt, const char* toExt) {
    std::string s = path;
    size_t k = strlen(fromExt);
    if (s.size() <= k || s.compare(s.size() - k, k, fromExt) != 0) return "";
    return s.substr(0, s.size() - k) + toExt;
}

// 1 if `src` (from the SRC section) matches the file `jmvmPath`, 0 if
// not, -1 if that file does not exist.
static int jvbMatches(const char* jmvmPath, const uint64_t src[2]) {
    long size;
    unsigned char* text = jvbSlurp(jmvmPath, &size);
    if (!text) return -1;
    int ok = (uint64_t)size == src[1] && jvbHash(text, size) == src[0];
    free(text);
    return ok;
}

// Returns the program, or NULL: then readProgramLabels reads the text.
static CodeWord* jvbReadAuto(Parser& p, const char* filename) {
    std::string jvb, jmvm;
    int explicitJvb = jvbIsJvb(filename);
    if (explicitJvb) { jvb = filename; jmvm = jvbSibling(filename, ".jvb", ".jmvm"); }
    else {
        if (getenv("JMVM_NO_JVB")) return NULL;
        jvb = jvbSibling(filename, ".jmvm", ".jvb");
        if (jvb.empty()) return NULL;
        jmvm = filename;
    }
    long size;
    unsigned char* buf = jvbSlurp(jvb.c_str(), &size);
    if (!buf) {
        if (explicitJvb) { printf("File doesn't exist: %s\n", filename); fflush(stdout); exit(1); }
        return NULL;   // no .jvb next to the .jmvm: just the text
    }
    uint64_t src[2];
    const char* err = jvbLoad(p, buf, size, 0, src);
    if (err) {
        if (explicitJvb) { fprintf(stderr, "%s: %s\n", filename, err); exit(1); }
        fprintf(stderr, "note: %s is unusable (%s); using the text %s\n", jvb.c_str(), err, filename);
        free(buf);
        return NULL;
    }
    // Does the .jvb belong to this .jmvm? Without an SRC section or without a .jmvm next to it
    // that cannot be checked: only allowed if the .jvb itself was asked for.
    int match = src[1] ? jvbMatches(jmvm.c_str(), src) : -1;
    if (explicitJvb && match == 0) {
        fprintf(stderr, "%s does not match %s (any more): rebuild it with ./jmvm2jvb %s\n", filename, jmvm.c_str(), jmvm.c_str());
        exit(1);
    }
    if (!explicitJvb && match != 1) {
        if (match == 0) fprintf(stderr, "note: %s does not match %s (any more); using the text (./jmvm2jvb %s)\n", jvb.c_str(), filename, filename);
        free(buf);
        return NULL;
    }
    // The same messages as the text loader (scripts filter on them).
    if (!parser_quiet) printf("Reading file %s\n", filename);
    fflush(stdout);
    jvbLoad(p, buf, size, 1, src);   // buf stays alive: strings and names point into it
    if (!parser_quiet) printf("%d instr read\n\n", p.progsize - 1);
    return p.program;
}
