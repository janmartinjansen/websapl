// Parser for jmvm
// October 2015
#include <string>
#include <utility>
#include <vector>

void gettoken();
int readfile(const char *ffile);
void closefile();

enum Token {Eq,Neq,Sel,
    Lpar,Rpar,LSpar,RSpar,BSlash,NewLine,SemCol,
    Com,Quote,String,Char,Iden,Num,Float,AnVar,Local,HashSign,Eof};

int getTokenType();
long long getNum();
char* getIden();

struct Parser {
    // See simtypes.h's MAX_METADATA_FUNCTIONS comment: was 500, silently
    // overflowed by a growing sapl_compiler/parser.cfp.
    // Per program, as long as the list of label names in the header (7 October
    // 2026: vectors instead of fixed arrays of MAX_METADATA_FUNCTIONS).
    std::vector<int> labels;
    std::vector<char*> functions;
    std::vector<char> isfunction;
    // labels[x], or -1 out of range (an unknown label).
    int lab(long x) { return (x >= 0 && x < (long)labels.size()) ? labels[x] : -1; }
    int progsize;
    CodeWord* program;
    long programCap = 0;   // the size of program in the text reader (parser_text.cpp)
    int debug;
    const char** strings;
    int no_strings;
    // Allow open labels (notebook plan §6.2 step 3): a call/pushfunc/
    // tailcall to a label without code stays -(label+1); the loader of
    // the REPL image fills it in by name. Normally 0: then an error, as
    // always.
    int allowExternal = 0;
    // The float literals in the program: (word position of the bits, the text
    // from the source). The .jvb keeps the text (section FLTS), so that a
    // producer without floats (gen1) can write it too; the reader converts it.
    std::vector<std::pair<int, std::string>> floatLits;
    
    Parser();
    char* getNameForLabel(int k);
    int getNumForLabel(int k);
    void readLabelNames();
	int getType(const char* name);
	void makeInstruction(int , int& , CodeWord*);
	CodeWord* readProgramLabels(const char* filename);
	// The text form (parser_text.cpp; in a VM without a text reader:
	// converted with ./jmvm2jvb, parser_convert.cpp; in the WebSapl wasm VM
	// an error, parser_no_text.cpp). Only via
	// readProgramLabels, if there is no matching .jvb.
	CodeWord* readProgramText(const char* filename);
	// A .jvb from memory (10 October 2026; now for `lookup "@install:..."`):
	// first check everything, only then fill. Returns NULL with *err on an
	// error (the state is then untouched). `buf` must stay alive:
	// strings and names point into it.
	CodeWord* readProgramBytes(unsigned char* buf, long size, const char** err);
	void error(const char* m) ;
    CodeWord* genCode(CodeWord* program, int progsize);
    void printCode(CodeWord* code, int length);
};
// The binary load format .jvb (laadformaat/ANALYSE.md, the reader is
// at the bottom of parser.cpp, the writer in laadformaat/jvb_write.cpp).
// readProgramLabels("x.jvb") reads it directly; readProgramLabels
// ("x.jmvm") uses an x.jvb next to it if it belongs to exactly this x.jmvm
// (stored hash and length of the text), otherwise the text. JMVM_NO_JVB=1
// in the environment: always the text.
enum JvbSection { JVB_CODE = 1, JVB_STRS = 2, JVB_POOL = 3, JVB_FUNCS = 4, JVB_TYPES = 5, JVB_LABELS = 6, JVB_SRC = 7, JVB_FLTS = 8 };
// Version 0: without float literals; version 1: with an FLTS section (in CODE
// there is 0 there, so a reader that does not know FLTS must refuse such a file).
const uint32_t JVB_VERSION = 1;
uint64_t jvbHash(const unsigned char* data, size_t n);   // of the bytes of the .jmvm (section SRC)
int jvbIsJvb(const char* path);                          // ends in .jvb
int jvbWrite(Parser& p, const char* path, uint64_t srcHash, uint64_t srcSize);   // laadformaat/jvb_write.cpp
