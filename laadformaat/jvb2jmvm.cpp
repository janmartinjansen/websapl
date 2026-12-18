// jvb2jmvm: the other direction, .jvb -> .jmvm text (a disassembler).
//
//   jvb2jmvm prog.jvb [out.jmvm]     (default: prog.jmvm; "-" is stdout)
//
// Writes the text in gen1's layout (sapl_compiler/stage5_codegen.cfp,
// renderProgramCafs/genMetadata): the header line with label names, on each line
// a column of 12 for the label number, instructions with a label operand
// aligned at 40 with "|| target name", "|| lbs" for jmpt, "|| own name" on
// the first line of a label, and the .metadata block.
//
// Where the text allows more than one spelling for the same words,
// jvb2jmvm picks gen1's: `push 97` (not `push 'a'`), `pushc 97`,
// `ccreate` for type id 0 and `ccreatet` otherwise, `strop 2/3/4` for array_size/set/get,
// `push "..."` for a string, `push 1.5` for a float. A .jmvm from
// gen1 therefore comes back byte for byte; another one (parser.ama, written by
// hand) comes back as equivalent text: the same words after reading.
#include <cstdint>
#include <vector>
#include <string>
#include <map>
#include <cstring>
#include <cstdlib>
#include <stdio.h>
#include "../vm/simtypes.h"
#include "../vm/parser.h"
#include "../vm/gen/lengths.inc"   // jmvmInstrLen

extern int parser_quiet;
extern const char* instructionnames[];

static std::string ljustify(size_t n, const std::string& s) { return s.size() >= n ? s : s + std::string(n - s.size(), ' '); }

static std::string escaped(const char* s) {
    std::string r = "\"";
    for (; *s; s++) {
        switch (*s) {
            case '\n': r += "\\n"; break;
            case '\t': r += "\\t"; break;
            case '\\': r += "\\\\"; break;
            case '"': r += "\\\""; break;
            case '\'': r += "\\'"; break;
            default: r += *s;
        }
    }
    return r + "\"";
}

// The shortest decimal form that gives the same bits through the loader (atof,
// then float), with a point in it (without a point the loader reads an int).
static std::string floatText(uint32_t bits) {
    float f;
    memcpy(&f, &bits, 4);
    char buf[64];
    for (int p = 1; p <= 9; p++) {
        snprintf(buf, sizeof buf, "%.*g", p, f);
        if ((float)atof(buf) == f && !strchr(buf, 'e') && !strchr(buf, 'n') && !strchr(buf, 'i')) {
            std::string s = buf;
            if (s.find('.') == std::string::npos) s += ".0";
            return s;
        }
    }
    snprintf(buf, sizeof buf, "%.9f", f);   // large or small: fixed notation
    return buf;
}

int main(int argc, char** argv) {
    if (argc < 2) { fprintf(stderr, "usage: jvb2jmvm prog.jvb [out.jmvm|-]\n"); return 2; }
    parser_quiet = 1;
    Parser p;
    if (!jvbIsJvb(argv[1])) { fprintf(stderr, "jvb2jmvm: %s is not a .jvb\n", argv[1]); return 2; }
    long* prog = p.readProgramLabels(argv[1]);
    long n = p.progsize;

    // Labels per address, in the order of the header.
    std::map<long, std::vector<int>> at;
    for (size_t k = 0; k < p.labels.size(); k++) if (p.labels[k] >= 0) at[p.labels[k]].push_back(k);
    auto labelAt = [&](long addr) -> int {
        auto it = at.find(addr);
        if (it == at.end()) { fprintf(stderr, "jvb2jmvm: no label at address %ld\n", addr); exit(1); }
        return it->second.front();
    };
    auto lname = [&](int k) -> std::string { return (k >= 0 && k < (int)p.functions.size()) ? p.functions[k] : "?"; };
    // A call target: an address, or an open label -(k+1) in a chunk.
    auto callTarget = [&](long w) -> int { return w < 0 ? (int)(-w - 1) : labelAt(w); };

    std::string out = "";
    for (size_t k = 0; k < p.functions.size(); k++) out += std::string(p.functions[k]) + " ";
    out += "#\n";

    long i = 0;
    while (i < n - 1) {
        long op = prog[i];
        std::string t;            // the instruction without label operand(s)
        std::vector<int> targets; // label numbers
        int multi = 0;            // jmpt/jmptable: "|| lbs"
        long len = jmvmInstrLen(prog, i);   // from the instruction table (vm/gen/lengths.inc)
        if (len <= 0) { fprintf(stderr, "jvb2jmvm: unknown opcode %ld at address %ld\n", op, i); return 1; }
        auto num = [](long v) { return std::to_string(v); };
        switch (op) {
            case BIPUSH: t = "push " + num(prog[i + 1]); break;
            case PUSHC: t = "pushc " + num(prog[i + 1]); break;
            case FORCE: t = "force"; break;
            case EVALAP: t = "evalap " + num(prog[i + 1]); break;
            case PRINT: case LOAD: case IRETURN: case STORE: case DEBUG: case UPDSP:
                t = std::string(instructionnames[op]) + " " + num(prog[i + 1]); break;
            case ARRAY_CREATE_DYNAMIC: t = "array_create_dynamic " + num(prog[i + 1]); break;
            case IFEQ: case IFNEQ: case IFLT: case IFLE: case IFCMP: case JMP:
                t = instructionnames[op]; targets.push_back(labelAt(i + prog[i + 1])); break;
            case CALL: t = "call"; targets.push_back(callTarget(prog[i + 1])); break;
            case PUSHFUNCNR: case TAILCALL:
                t = std::string(instructionnames[op]) + " " + num(prog[i + 1]); targets.push_back(callTarget(prog[i + 2])); break;
            case LOADADD: case CREATE: case IRETURN_CONST:
                t = std::string(instructionnames[op]) + " " + num(prog[i + 1]) + " " + num(prog[i + 2]); break;
            case ARRAY_CREATE_STATIC:
                if (prog[i + 1] == 1) t = "push " + escaped(p.strings[prog[i + 2]]);
                else t = "array_create_static " + num(prog[i + 1]) + " " + escaped(p.strings[prog[i + 2]]);
                break;
            case IFLTLV:
                t = "ifltlv " + num(prog[i + 1]) + " " + num(prog[i + 2]); targets.push_back(labelAt(i + prog[i + 3])); break;
            case CCREATE:
                if (prog[i + 3] == 0) t = "ccreate " + num(prog[i + 1]) + " " + num(prog[i + 2]) + " " + num(prog[i + 4]);   // without a type id
                else t = "ccreatet " + num(prog[i + 1]) + " " + num(prog[i + 2]) + " " + num(prog[i + 3]) + " " + num(prog[i + 4]);
                break;
            case FLOATOP:
                if (prog[i + 1] == PushF) {
                    // The text from the source (section FLTS) if there is one; with
                    // a point it is `push 1.5`, without one (`floatop 26 2`) it is not.
                    std::string ft;
                    for (auto& fl : p.floatLits) if (fl.first == i + 2) ft = fl.second;
                    if (ft.empty()) t = "push " + floatText((uint32_t)prog[i + 2]);
                    else if (ft.find('.') != std::string::npos) t = "push " + ft;
                    else t = "floatop " + num(PushF) + " " + ft;
                }
                else { t = "floatop " + num(prog[i + 1]); }
                break;
            case ARRAY_SIZE: t = "strop 2"; break;
            case ARRAY_GET: t = "strop 4"; break;
            case ARRAY_SET: t = "strop 3"; break;
            case JMPT:
                t = "jmpt " + num(prog[i + 1]); multi = 1;
                for (long j = 0; j < prog[i + 1]; j++) targets.push_back(labelAt(i + prog[i + 2 + j]));
                break;
            case _AUX: {
                long sub = prog[i + 1];
                const char* nm = sub <= Lookup ? instructionnames[_AUX + sub] : "";
                switch (sub) {
                    case IsValue: t = nm; targets.push_back(labelAt(i + prog[i + 2])); break;
                    case GetMeta: case NewArray: case SysCall: t = std::string(nm) + " " + num(prog[i + 2]); break;
                    case IsType: case SetJMP:
                        t = std::string(nm) + " " + num(prog[i + 2]); targets.push_back(labelAt(i + prog[i + 3])); break;
                    case SetMeta: t = std::string(nm) + " " + num(prog[i + 2]) + " " + num(prog[i + 3]); break;
                    case JMPTable:
                        t = std::string(nm) + " " + num(prog[i + 2]); multi = 1;
                        for (long j = 0; j < prog[i + 2]; j++) targets.push_back(labelAt(i + prog[i + 3 + j]));
                        break;
                    case PushCaf: t = "pushcaf " + num(prog[i + 2]); break;
                    case SetCaf: t = "setcaf " + num(prog[i + 2]); break;
                    case ArrAppend: t = "strop 0"; break;
                    case ArrSlice: t = "strop 1"; break;
                    case ArrCopy: t = "strop 5"; break;
                    case Ord: t = "ord"; break;
                    case FuncAddr: t = "funcaddr"; break;
                    case FieldIsValue: t = "fieldisvalue"; break;
                    case Pack: t = "pack"; break;
                    case PackMax: t = "packmax"; break;
                    case Unpack: t = "unpack"; break;
                    case MArrNew: t = "marrnew"; break;
                    case MArrRead: t = "marrread"; break;
                    case MArrWrite: t = "marrwrite"; break;
                    case MArrSize: t = "marrsize"; break;
                    case StrCmp: t = "strcmp"; break;
                    case SetField: t = "setfield"; break;
                    case Chr: t = "chr"; break;
                    case Pop: t = "pop"; break;
                    default: t = nm;   // Apply, GetType, GoJMP, PopJMP, GetTypeId, ...
                }
                break;
            }
            default:
                if (op >= 0 && op < _AUX) { t = instructionnames[op]; break; }
                fprintf(stderr, "jvb2jmvm: unknown opcode %ld at address %ld\n", op, i);
                return 1;
        }
        std::string core = t;
        if (multi) {
            for (int k : targets) core += " " + std::to_string(k);
            core = ljustify(40, core) + " || lbs";
        } else if (!targets.empty()) {
            core = ljustify(40, core + " " + std::to_string(targets[0])) + " || " + lname(targets[0]);
        }
        auto it = at.find(i);
        if (it == at.end()) out += std::string(12, ' ') + core + "\n";
        else {
            const std::vector<int>& ls = it->second;
            for (size_t k = 0; k + 1 < ls.size(); k++) out += std::to_string(ls[k]) + "\n";   // meer labels op één adres
            out += ljustify(12, std::to_string(ls.back())) + ljustify(40, core) + " || " + lname(ls.back()) + "\n";
        }
        i += len;
    }
    auto it = at.find(n - 1);   // labels after the last instruction
    if (it != at.end()) for (int k : it->second) out += std::to_string(k) + "\n";

    // -- .metadata (genMetadata) -----------------------------------------------
    int nt = 0;
    for (int t = 0; t < MAX_TYPES; t++) if (type_table[t].type_name) nt++;
    if (nt > 0 || num_functions > 0) {
        out += "\n.metadata\n";
        if (nt > 0) {
            out += "types " + std::to_string(num_types) + "\n";
            for (int t = 0; t < MAX_TYPES; t++) {
                TypeDescriptor& td = type_table[t];
                if (!td.type_name) continue;
                out += "type " + std::to_string(t) + " " + td.type_name + " " + std::to_string(td.num_constructors) + "\n";
                for (int c = 0; c < td.num_constructors; c++)
                    out += "  constr " + std::to_string(c) + " " + td.constructors[c].constr_name + " " + std::to_string(td.constructors[c].arity) + "\n";
            }
        }
        if (num_functions > 0) {
            out += "functions " + std::to_string(num_functions) + "\n";
            for (int k = 0; k < num_functions; k++) {
                FunctionDescriptor& f = function_table[k];
                // The label number: the label at this address with the name of the
                // function (or `name_lazy`); see jvb_write's lazy flag.
                int lbl = -1;
                auto a = at.find(f.label_idx);
                if (a != at.end()) {
                    for (int l : a->second) if (std::string(p.functions[l]) == std::string(f.name) + "_lazy") lbl = l;
                    if (lbl < 0) for (int l : a->second) if (std::string(p.functions[l]) == f.name) lbl = l;
                    if (lbl < 0) lbl = a->second.front();
                } else lbl = f.label_idx;   // not resolved in the source: the label number itself
                out += "  func " + std::to_string(lbl) + " " + f.name + " " + std::to_string(f.arity) + " " + f.strictness + "\n";
            }
        }
        out += ".endmetadata\n";
    }

    std::string path;
    if (argc > 2) path = argv[2];
    else { path = argv[1]; if (path.size() > 4) path.resize(path.size() - 4); path += ".jmvm"; }
    FILE* f = path == "-" ? stdout : fopen(path.c_str(), "w");
    if (!f) { perror(path.c_str()); return 1; }
    fwrite(out.data(), 1, out.size(), f);
    if (f != stdout) fclose(f);
    return 0;
}
