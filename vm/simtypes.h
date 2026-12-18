#include <stdint.h>
#include <vector>
// JM Jansen

// Pointer-sized bytecode/program word (identical to `long` on LP64 and ILP32,
// and 64-bit on Windows LLP64 so code pointers fit without truncation).
typedef intptr_t CodeWord;

enum MemType {VALUE = 0, RECORD = 1,FUNCTION = 2,CLOSURE = 3,BOXED = 5,CURRIED = 7,FORWARD = 9,CONSTR = 11,STR = 13};

const int LAST = 999999;

// The opcodes (enum InstructionType) and the subcodes of _AUX (enum _Aux) come
// since 12 October 2026 from the instruction table vm/instructions.tab, with their
// number explicit (the ABI of .jvb and .jmvm). See there for the operands of
// each instruction, and docs/2026-10-11_vm_uit_leesbare_bronnen_plan.md.
#include "gen/opcodes.h"


// `offset` was `short` (max 32767) until 10 August 2026, when
// sapl_compiler's self-hosting test (compiling its own ~3200-line
// combined source, progsize 36305) exposed it: vm.cpp's
// `fc.func.offset = (unsigned int)inst_offset` truncates any function's
// starting position past 32767 down into `short` range, silently
// wrapping to garbage (often negative) once referenced later as a
// first-class value via pushfunc/create -- the resulting jump lands on
// an arbitrary address, manifesting as a segfault (EXC_BAD_ACCESS at
// 0x0) with no diagnostic, only for programs large enough and only for
// whichever specific function happened to land past the boundary.
// Widened to `int`; full allrun/allrunswitch/allrun_annotated regression
// confirmed clean before and after.
struct Func{int offset; int nrargs;};

// `size` was `unsigned short` (max 65,535 cells) until 15 September
// 2026, when a deliberately oversized single-object benchmark (a
// ~1.4M-character packed string, needing 175,003 cells) exposed it:
// any object bigger than 65,535 cells silently wraps `admin.size` at
// allocation time (`arrayCreateDynamic`/`-Static`/`createElems`/
// `createCElems` below all do `res->admin.size = size + 1` with no
// upper-bound check) -- and if that object is still live when
// `gcollect()` fires, `copyshift()`'s own `short i` copy-loop counter
// (vm.cpp) ALSO overflows partway through copying it, so the loop
// condition `i < admin.size` never goes false again and the copy runs
// unboundedly through both heap semispaces -- confirmed via an
// AddressSanitizer heap-buffer-overflow, see
// archive/docs/2026-09-15_strings_vs_charlists_onderzoek.md's appendix for the
// full derivation. Exact same class of bug, and the same fix shape, as
// `Func::offset` above (10 August 2026): every one of the 12 core
// benchmarks and the whole self-hosting source stay well under this
// limit (they're built from many small linked cells, never one giant
// contiguous block), which is why 8 weeks of heavy use never hit it.
//
// Fixed by repacking as bitfields sharing one `unsigned long long`
// storage unit (verified via a standalone test on both g++/native and
// em++/wasm: sizeof(Admin)==8 either way, and -- the one thing this
// depends on -- `copyshift`'s manual forwarding-pointer trick
// (`tt->n = (newptr << 8) + FORWARD`, read back via plain
// `.admin.type`) still round-trips correctly, since `type` stays the
// first-declared field and so occupies the low bits of `.n` on both
// targets, same as it implicitly did as a plain `unsigned char`
// before). `type`/`aux` were shrunk from their old 8/16 bits to the 4/8
// bits their actual value ranges (the 9-value `MemType` enum; an
// `elem_size` of 1/2/4/8, or a `char`-sized `constype`/`_Aux` value --
// see the SetMeta/GetMeta opcode handlers and every other admin.type/
// admin.aux call site in vm.cpp, all audited before this change) ever
// need; `type_id` is left at 16 bits (a real per-program type count,
// unlike `size` which must track total cells); the reclaimed 12 bits
// all go to `size`, which goes from 65,535 to 268,435,455 -- over 10x
// today's 24,000,000-cell heapsize, i.e. this can't itself repeat the
// same silent-wraparound mistake at any size the current heap allows.
struct Admin {
    unsigned long long type    : 4;
    unsigned long long nrargs  : 8;
    unsigned long long type_id : 16;
    unsigned long long aux     : 8;
    unsigned long long size    : 28;
};

union Cell {long long n; float f; Cell* p; Admin admin; Func func;};

typedef Cell* PCell;

enum FloatOp {Sin,Cos,Tan,ASin,ACos,ATan,Log,Log10,Exp,Sqrt,Floor,Ceil,Round,AbsF,IToF,FToI,AToF,FToA,FCmp,FLt,FLe,FGt,FGe,FEq,FNEq,Atan2F,PushF};
// enum StringOp (StrAppend .. StrCpy, the old `strop k`) is gone since
// 14 November 2026: no longer used (the loader turns `strop k` into
// ArrAppend/ArrSlice/ArrCopy/array_*), and StrCmp is now _AUX 38.
enum Meta {Type,NrArgs,Aux,Size,TypeId};
// enum _Aux: see vm/gen/opcodes.h (included above).

struct ConstrDescriptor {
    unsigned short constr_id;
    const char* constr_name;
    unsigned short arity;
};

struct TypeDescriptor {
    unsigned short type_id;
    const char* type_name;
    unsigned short num_constructors;
    ConstrDescriptor* constructors;
};

// The number of types (ADTs) per program; type_table is indexed by type id.
// Was 100 (7 October 2026: a program with three compilers as
// modules has more, and the loader silently wrote past the array). A
// TypeDescriptor is ~24 bytes, so 1024 costs ~24 KB. Admin.type_id has 16
// bits.
#define MAX_TYPES 1024
extern TypeDescriptor type_table[MAX_TYPES];
extern int num_types;

const char* getTypeNameById(unsigned short type_id);
const char* getConstrNameById(unsigned short type_id, unsigned short constr_aux);

// `name` and `strictness` are separate strings (strdup) since 3 November 2026
// instead of char[64]/char[32]: programs translated from Haskell have
// names of well over 80 characters and functions with more than 31 parameters, and those
// were silently truncated (the REPL and `lookup` search by name).
struct FunctionDescriptor {
    int label_idx;
    const char* name;
    int arity;
    const char* strictness;
};

// Was 500: sapl_compiler/parser.cfp (a growing, self-hosted Sapl compiler
// front end) already produces well over 500 labels/functions on its own,
// silently overflowing these fixed C arrays (parser.cpp writes into them
// with no bounds check beyond readLabelNames' own loop) -- undefined-
// behavior heap corruption, not a clean error, manifesting as sporadic
// segfaults during .jmvm loading or later during execution depending on
// what got clobbered. Bumped generously; revisit if a program ever
// legitimately needs more.
// Since 7 October 2026 no fixed limit any more: function_table grows
// (ensureFunctionTable), global_labels and the parser's label tables are
// vectors. A small program thus uses little memory (also per
// wasm instance), and a large program (the REPL in Sapl: three compilers
// in one program, 21,159 labels) fits without a higher fixed limit.
extern FunctionDescriptor* function_table;
void ensureFunctionTable(int n);   // capacity for at least n entries
extern int num_functions;
extern std::vector<int> global_labels;
extern int parser_quiet;

const char* getFuncNameByLabelIdx(int label_idx);
FunctionDescriptor* getFunctionByLabelIdx(int label_idx);

struct HandlerFrame {
    long catch_nr;
    CodeWord* pc_handler;
    Cell* sp;
    Cell* csp;
    Cell* hv;
    Cell* mark;
};

struct FuncInfo {char* name;int label;};
// A closure can be built using create: function argument should be on top of the stack
